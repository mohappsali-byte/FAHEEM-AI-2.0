import { absorbSessionRenewal } from './_session-expiry.js'
import { sayFor } from './_say.js'

const CODE_BY_STATUS = {
  400: 'BAD_REQUEST',
  401: 'AUTH_REQUIRED',
  402: 'PAYMENT_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  410: 'GONE',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
  500: 'INTERNAL',
  502: 'UPSTREAM_UNAVAILABLE',
  503: 'UNAVAILABLE',
  504: 'TIMEOUT',
}

export function sdkError(message, { status, code, route, body, cause, say } = {}) {
  const e = new Error(message)
  if (typeof status === 'number') e.status = status
  if (code) e.code = code
  if (route) e.route = route
  if (body !== undefined) e.body = body
  if (cause) e.cause = cause
  try { e.say = sayFor({ status, code, body, say }) } catch { /* ignore */ }
  e.sdk = true
  return e
}

export async function readErrorBody(res) {
  try {
    const data = await res.json()
    return data && typeof data === 'object' ? data : {}
  } catch {
    return {}
  }
}

export function codeForResponse(res, body) {
  if (body && typeof body.code === 'string' && body.code) return body.code
  try {
    const h = res.headers && res.headers.get && res.headers.get('X-Faheem-Code')
    if (h) return h
  } catch { /* ignore */ }
  return CODE_BY_STATUS[res.status] || (res.status >= 500 ? 'INTERNAL' : 'REQUEST_FAILED')
}

export async function throwFromResponse(res, fallback, route) {
  const body = await readErrorBody(res)
  try { absorbSessionRenewal(res) } catch { /* ignore */ }
  const code = codeForResponse(res, body)
  const message = (body && typeof body.error === 'string' && body.error) || `${fallback} (${res.status})`
  throw sdkError(message, { status: res.status, code, route, body })
}

export function isWall(err) {
  return !!err && (err.status === 429 || err.code === 'CREDITS_EXHAUSTED' || err.code === 'QUOTA_EXCEEDED' || err.code === 'RATE_LIMITED' || err.code === 'DAILY_LIMIT')
}

const CODE_ARABIC_MESSAGES = {
  ALREADY_REQUESTED: 'طلبك مُرسل بالفعل وبانتظار مراجعة معلمك.',
  ALREADY_LINKED: 'أنت منضمّ إلى فصل معلمك بالفعل.',
  TEACHER_PREVIEW: 'أنت تتصفح بحساب المعلم. لإرسال طلب انضمام، استخدم حساب طالب.',
  NO_AUTH: 'سجّل الدخول أولاً للمتابعة.',
  AUTH_REQUIRED: 'سجّل الدخول أولاً للمتابعة.',
  PERMISSION_DENIED: 'ليست لديك صلاحية تنفيذ هذا الإجراء.',
  FORBIDDEN: 'ليست لديك صلاحية تنفيذ هذا الإجراء.',
  UNAVAILABLE: 'تعذّر الاتصال بالخادم. تحقّق من الاتصال بالإنترنت وحاول مرة أخرى.',
  NETWORK: 'تعذّر الاتصال بالخادم. تحقّق من الاتصال بالإنترنت وحاول مرة أخرى.',
  TIMEOUT: 'استغرق الاتصال وقتاً أطول من المعتاد. تحقّق من الإنترنت وحاول مرة أخرى.',
  OFFLINE: 'لا يوجد اتصال بالإنترنت حالياً. تحقّق من الشبكة وحاول مرة أخرى.',
  RATE: 'محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.',
  RATE_LIMITED: 'محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.',
  SECRET_ATTEMPTS: 'محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.',
  NOT_FOUND: 'السجل المطلوب غير موجود أو تم حذفه.',
  ALREADY_EXISTS: 'هذا السجل موجود بالفعل.',
  CONFLICT: 'تعذّر الحفظ لتعارض البيانات. حدّث الصفحة وحاول مرة أخرى.',
}

function isLeakyTechnicalString(text) {
  if (!text || typeof text !== 'string') return false
  const t = text.trim()
  if (!t) return true
  if (t.startsWith('{') || t.startsWith('[')) return true
  if (/(operationType|authInfo|providerInfo|firebase|firestore|Failed to get document|permission-denied|insufficient permissions|local cache|studentId|userId|collection:|Error:|Exception|stack)/i.test(t)) return true
  // Hide emails, student IDs, or URLs
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(t)) return true
  if (/\bstu_[a-f0-9]{6,}\b/i.test(t)) return true
  if (/https?:\/\//i.test(t)) return true
  // If string has no Arabic characters at all, never surface raw English technical errors
  if (!/[\u0600-\u06FF]/.test(t)) return true
  return false
}

export function toUserErrorMessage(err, fallback = 'تعذّرت العملية. تحقّق من الاتصال وحاول مرة أخرى.') {
  if (!err) return fallback
  const code = typeof err === 'object' ? String(err.code || '').toUpperCase() : ''
  const raw = typeof err === 'string' ? err : (err.message || '')
  const say = typeof err === 'object' ? err.say : ''

  if (code && CODE_ARABIC_MESSAGES[code]) {
    return CODE_ARABIC_MESSAGES[code]
  }
  if (/Failed to get document|offline|unavailable|network|timed?\s*out|failed to fetch|ERR_/i.test(raw)) {
    return CODE_ARABIC_MESSAGES.UNAVAILABLE
  }
  if (/permission[-_ ]?denied|insufficient permissions|forbidden/i.test(raw)) {
    return CODE_ARABIC_MESSAGES.PERMISSION_DENIED
  }
  if (say && !isLeakyTechnicalString(say)) {
    return say
  }
  if (raw && !isLeakyTechnicalString(raw)) {
    return raw
  }
  return fallback
}

