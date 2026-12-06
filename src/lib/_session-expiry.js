/**
 * Client-side session expiry and renewal helper for FAHEEM AI.
 * Keeps no sensitive tokens in localStorage; notifies listeners when the server
 * signals SESSION_ENDED or session expiration.
 */

import { getMemoryIdentity, setMemoryIdentity, purgeSensitiveSessionStorage } from './_session-store.js'

export const SESSION_RENEW_HEADER = 'X-Faheem-Session-Renew'
export const EXPIRY_SKEW_SECONDS = 60

const expiredListeners = new Set()

export function onSessionExpired(fn) {
  expiredListeners.add(fn)
  return () => expiredListeners.delete(fn)
}

function decodeBase64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/')
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : ''
  if (typeof atob === 'function') return atob(b64 + pad)
  return Buffer.from(b64 + pad, 'base64').toString('binary')
}

export function decodeJwtExp(token) {
  try {
    const part = String(token || '').split('.')[1]
    if (!part) return 0
    const { exp } = JSON.parse(decodeBase64Url(part))
    return typeof exp === 'number' && Number.isFinite(exp) ? exp : 0
  } catch {
    return 0
  }
}

export function isJwtExpired(token, skewSeconds = EXPIRY_SKEW_SECONDS, nowSeconds = Math.floor(Date.now() / 1000)) {
  const exp = decodeJwtExp(token)
  if (!exp) return false
  return exp + skewSeconds <= nowSeconds
}

function dropSession(note, info) {
  setMemoryIdentity(null)
  purgeSensitiveSessionStorage()
  console.warn(note)
  for (const fn of expiredListeners) {
    try {
      fn(info)
    } catch (err) {
      console.error('[auth] expiry listener error:', err)
    }
  }
}

export function sweepExpiredSession() {
  // Student sessions are managed via HttpOnly cookies verified on the server;
  // teacher Firebase tokens are auto-refreshed by Firebase Auth SDK.
  return false
}

export function endSessionFor(arg) {
  const mem = getMemoryIdentity()
  if (!mem?.id) return false
  const opts = typeof arg === 'object' && arg ? arg : {}
  const wasTeacher = typeof opts.wasTeacher === 'boolean' ? opts.wasTeacher : mem.kind === 'teacher'
  const reason = typeof opts.reason === 'string' && opts.reason ? opts.reason : 'session_ended'
  dropSession('[auth] Session ended — signed out.', { ended: true, reason, wasTeacher })
  return true
}

export function absorbSessionRenewal() {
  // Server-managed HttpOnly cookies renew via Set-Cookie without client storage.
  return false
}
