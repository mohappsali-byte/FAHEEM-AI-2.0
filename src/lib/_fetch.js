import { sdkError } from './_errors.js'
import { endSessionFor } from './_session-expiry.js'
import { getMemoryIdentity } from './_session-store.js'
import { HOLD_RETRIES, holdRetryMs, neverRan } from './_hold-codes.js'

export const DEFAULT_TIMEOUT_MS = 30_000

export function routeOf(url) {
  const m = String(url).match(/\/api\/([^?]+)/)
  return m ? m[1] : String(url).slice(0, 80)
}

function isAuthLifecycleProbe(url) {
  return /\/api\/(?:teacher-auth|student-auth)\/(?:login|session|logout|signup|config)(?:\?|$)/.test(String(url || ''))
}

function noteEndedSession(res, init, url) {
  if (!res || res.status !== 401 || !res.headers || typeof res.headers.get !== 'function') return
  if (isAuthLifecycleProbe(url)) return
  const mem = getMemoryIdentity()
  if (!mem?.id) return
  const code = res.headers.get('X-Faheem-Code')
  const h = init && init.headers
  const auth = h && (typeof h.get === 'function' ? h.get('Authorization') : (h.Authorization || h.authorization))
  const hasBearer = typeof auth === 'string' && auth.startsWith('Bearer ')
  if (code === 'SESSION_ENDED' || hasBearer) {
    endSessionFor({ reason: 'session_expired', wasTeacher: mem.kind === 'teacher' })
  }
}

function canSendAgain(init) {
  const b = init && init.body
  return !(typeof ReadableStream === 'function' && b instanceof ReadableStream)
}

function saidNothingRan(res) {
  if (!res || res.status !== 503 || !res.headers || typeof res.headers.get !== 'function') return false
  return neverRan(res.headers.get('X-Faheem-Code'))
}

function pause(ms, signal) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) { resolve(); return }
    const done = () => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, ms)
    if (signal) signal.addEventListener('abort', done, { once: true })
  })
}

export async function sdkFetch(url, init = {}, opts = {}) {
  for (let tries = 0; ; tries++) {
    const res = await fetchOnce(url, init, opts)
    if (tries >= HOLD_RETRIES || !saidNothingRan(res) || !canSendAgain(init)) return res
    try { if (res.body) res.body.cancel().catch(() => {}) } catch { /* ignore */ }
    await pause(holdRetryMs(res.headers.get('Retry-After')), init && init.signal)
  }
}

async function fetchOnce(url, init = {}, opts = {}) {
  const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : DEFAULT_TIMEOUT_MS
  const route = opts.route || routeOf(url)
  const outer = init && init.signal
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  let timedOut = false
  let timer = null
  const onOuterAbort = () => { if (ctrl) ctrl.abort() }
  if (ctrl) {
    if (outer) {
      if (outer.aborted) ctrl.abort()
      else outer.addEventListener('abort', onOuterAbort, { once: true })
    }
    if (timeoutMs > 0) timer = setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs)
  }
  try {
    const res = await fetch(url, ctrl ? { ...init, signal: ctrl.signal } : init)
    try { noteEndedSession(res, init, url) } catch { /* ignore */ }
    return res
  } catch (err) {
    if (outer && outer.aborted && !timedOut) throw err
    if (timedOut) {
      throw sdkError(`Request timed out after ${Math.round(timeoutMs / 1000)}s`, { code: 'TIMEOUT', route, cause: err })
    }
    throw sdkError('Network error — check your connection and try again', { code: 'NETWORK', route, cause: err })
  } finally {
    if (timer) clearTimeout(timer)
    if (outer && typeof outer.removeEventListener === 'function') outer.removeEventListener('abort', onOuterAbort)
  }
}
