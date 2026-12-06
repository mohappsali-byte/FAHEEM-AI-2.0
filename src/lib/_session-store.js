/**
 * Safe identity/device storage helper.
 * Sensitive session tokens and user auth payloads are kept STRICTLY in JS memory
 * (never written to localStorage or sessionStorage).
 */

const mem = new Map()
let denied = false
let memoryIdentity = null

export const PREVIEW_SCOPE = ''

export const SCOPED_KEYS = Object.freeze([
  '__faheem_user_id',
])

const SENSITIVE_STORAGE_KEYS = new Set([
  '__faheem_auth_token',
  '__faheem_auth_user',
  '__faheem_teacher_uid',
  '__whacka_auth_token',
  '__whacka_auth_user',
  '__whacka_supabase_token',
  '__whacka_gate_token',
  '__whacka_device_token',
  '__whacka_visitor_pass',
])

export function getMemoryIdentity() {
  return memoryIdentity
}

export function setMemoryIdentity(user) {
  memoryIdentity = user && typeof user === 'object' ? { ...user } : null
  return memoryIdentity
}

export function purgeSensitiveSessionStorage() {
  for (const key of SENSITIVE_STORAGE_KEYS) {
    mem.delete(key)
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key)
    } catch {
      denied = true
    }
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key)
    } catch {
      /* ignore */
    }
  }
}

// Immediately scrub any legacy sensitive tokens from localStorage/sessionStorage on boot
purgeSensitiveSessionStorage()

export function scopeKey(key, scope) {
  return scope && SCOPED_KEYS.includes(key) ? `${key}${scope}` : key
}

function k(key) {
  return scopeKey(key, PREVIEW_SCOPE)
}

export function storeGet(key) {
  if (SENSITIVE_STORAGE_KEYS.has(key)) return null
  const name = k(key)
  try {
    return localStorage.getItem(name)
  } catch {
    denied = true
    return mem.has(name) ? mem.get(name) : null
  }
}

export function storeSet(key, value) {
  if (SENSITIVE_STORAGE_KEYS.has(key)) return
  const name = k(key)
  mem.set(name, String(value))
  try {
    localStorage.setItem(name, value)
  } catch {
    denied = true
  }
}

export function storeRemove(key) {
  const name = k(key)
  mem.delete(name)
  try {
    localStorage.removeItem(name)
  } catch {
    denied = true
  }
}

export function storageDenied() {
  return denied
}

export function probeStorage() {
  try {
    localStorage.getItem('__faheem_storage_probe')
    return true
  } catch {
    denied = true
    return false
  }
}

export function _resetSessionStore() {
  mem.clear()
  memoryIdentity = null
  denied = false
}
