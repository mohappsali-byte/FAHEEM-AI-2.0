/**
 * Authentication helper for FAHEEM AI.
 * - Teachers authenticate exclusively via unique server-verified Teacher Access Codes
 *   backed by HttpOnly, server-signed cookies (`faheem_teacher_session`) + in-memory Bearer token.
 * - Students authenticate with username/handle + 6-digit PIN verified on Express
 *   via HttpOnly, server-signed cookies.
 */

import { showAuthModal } from './auth-modal'
import {
  setMemoryIdentity,
  purgeSensitiveSessionStorage,
} from './_session-store'
import { clearIdentityCaches } from './_identity-cache'
import { noteIdentityChange } from './_identity-change'
import { getAuthHeaders, getTeacherAuthHeaders, getStudentAuthHeaders } from './_headers'
import { onSessionExpired } from './_session-expiry'
import {
  signOutFirebase,
  cancelBackgroundReconcile,
  firebaseAuth,
} from './firebase'

const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE) || ''
const TEACHER_EXPIRED_KEY = '__faheem_teacher_expired'

const listeners = new Set()
let currentUser = null
let authReady = false
let initPromise = null
let authEpoch = 0
let signingOut = false
let signOutPromise = null

purgeSensitiveSessionStorage()

function updateMemoryUser(user) {
  currentUser = user || null
  setMemoryIdentity(currentUser)
}

function clearSessionState({ keepTeacherExpiredFlag = false } = {}) {
  updateMemoryUser(null)
  purgeSensitiveSessionStorage()
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('__faheem_sess_token')
      sessionStorage.removeItem('__faheem_teacher_preview')
      if (!keepTeacherExpiredFlag) {
        sessionStorage.removeItem(TEACHER_EXPIRED_KEY)
      }
    }
  } catch { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('faheem_teacher_custom_name')
    }
  } catch { /* ignore */ }
}

function notifyListeners(user) {
  for (const fn of [...listeners]) {
    try {
      fn(user)
    } catch (err) {
      console.error('[auth] Listener error:', err)
    }
  }
}

function scopeOf(user) {
  if (!user?.id) return null
  const kind = user.kind === 'teacher' ? 'teacher' : 'student'
  return `${kind}:${user.id}`
}

function purgeIdentityCaches(user) {
  const scope = scopeOf(user)
  if (scope) clearIdentityCaches(scope)
  if (user?.id) clearIdentityCaches(user.id)
}

function identityChanged() {
  noteIdentityChange()
}

function clearLogoutFlags() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('__faheem_logged_out')
      sessionStorage.removeItem('__faheem_teacher_logged_out')
      sessionStorage.removeItem('__faheem_student_logged_out')
      sessionStorage.removeItem(TEACHER_EXPIRED_KEY)
    }
  } catch { /* ignore */ }
}

async function ensureFirebaseSignedOut() {
  try {
    if (firebaseAuth.currentUser) {
      await signOutFirebase()
    }
  } catch {
    /* ignore */
  }
}

async function fetchTeacherSession() {
  try {
    const res = await fetch(`${API_BASE}/api/teacher-auth/session`, {
      method: 'GET',
      headers: getTeacherAuthHeaders(),
      credentials: 'include',
    })
    if (!res.ok) return { reachable: false, user: null }
    const data = await res.json()
    if (data?.signedIn && data.user && data.user.kind === 'teacher') {
      return {
        reachable: true,
        user: {
          ...data.user,
          token: data.token || null,
          kind: 'teacher',
        },
      }
    }
    return { reachable: true, user: null }
  } catch {
    return { reachable: false, user: null }
  }
}

async function fetchStudentSession() {
  try {
    const res = await fetch(`${API_BASE}/api/student-auth/session`, {
      method: 'GET',
      headers: getStudentAuthHeaders(),
      credentials: 'include',
    })
    if (!res.ok) return { reachable: false, user: null }
    const data = await res.json()
    if (data?.signedIn && data.user && data.user.kind === 'student') {
      if (data.token) {
        data.user.token = data.token
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('__faheem_sess_token', data.token)
          }
        } catch { /* ignore */ }
      }
      return { reachable: true, user: data.user }
    }
    return { reachable: true, user: null }
  } catch {
    return { reachable: false, user: null }
  }
}

onSessionExpired((info) => {
  const prevUser = currentUser
  const wasTeacher = Boolean(info?.wasTeacher || prevUser?.kind === 'teacher')
  authEpoch += 1
  initPromise = null
  cancelBackgroundReconcile()
  updateMemoryUser(null)
  purgeSensitiveSessionStorage()
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('__faheem_sess_token')
      sessionStorage.removeItem('__faheem_teacher_preview')
      if (wasTeacher) {
        sessionStorage.setItem(TEACHER_EXPIRED_KEY, '1')
      }
    }
  } catch { /* ignore */ }
  authReady = true
  notifyListeners(null)
  purgeIdentityCaches(prevUser)
  identityChanged()
})

if (typeof window !== 'undefined') {
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return
    let loggedOut = false
    try {
      loggedOut =
        typeof sessionStorage !== 'undefined' &&
        (sessionStorage.getItem('__faheem_logged_out') === '1' ||
          sessionStorage.getItem('__faheem_teacher_logged_out') === '1' ||
          sessionStorage.getItem('__faheem_student_logged_out') === '1')
    } catch { /* ignore */ }

    if (loggedOut) {
      authEpoch += 1
      initPromise = null
      clearSessionState()
      authReady = true
      notifyListeners(null)
      try {
        const hash = window.location.hash || ''
        if (
          hash.startsWith('#/teacher') ||
          hash.startsWith('#/teacher-login') ||
          hash.startsWith('#/student')
        ) {
          window.location.replace(`${window.location.pathname}${window.location.search}#/`)
        }
      } catch { /* ignore */ }
      return
    }

    if (authReady) {
      void auth.initAuth({ force: true })
    }
  })
}

export const auth = {
  initAuth({ force = false } = {}) {
    if (!force && authReady && currentUser?.kind) {
      return Promise.resolve(currentUser)
    }
    if (!force && initPromise) return initPromise
    if (force) {
      initPromise = null
    }

    const myEpoch = authEpoch
    const promise = (async () => {
      const prevUser = currentUser
      const prevScope = scopeOf(prevUser)

      const [teacherRes, studentRes] = await Promise.all([
        fetchTeacherSession(),
        fetchStudentSession(),
      ])

      if (myEpoch !== authEpoch || signingOut) {
        authReady = true
        return currentUser
      }

      const teacher = teacherRes.user
      const student = studentRes.user

      if (teacher) {
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem('__faheem_sess_token')
          }
        } catch { /* ignore */ }
        purgeSensitiveSessionStorage()
        await ensureFirebaseSignedOut()
        if (myEpoch !== authEpoch || signingOut) return currentUser
        clearLogoutFlags()
        updateMemoryUser(teacher)
      } else if (student) {
        await ensureFirebaseSignedOut()
        if (myEpoch !== authEpoch || signingOut) return currentUser
        clearLogoutFlags()
        updateMemoryUser(student)
      } else if (teacherRes.reachable && studentRes.reachable) {
        const wasTeacher = prevUser?.kind === 'teacher'
        clearSessionState({ keepTeacherExpiredFlag: wasTeacher })
        if (wasTeacher) {
          try {
            if (typeof sessionStorage !== 'undefined') {
              sessionStorage.setItem(TEACHER_EXPIRED_KEY, '1')
            }
          } catch { /* ignore */ }
        }
      }

      if (myEpoch !== authEpoch) return currentUser
      authReady = true
      notifyListeners(currentUser)
      if (prevScope !== scopeOf(currentUser)) {
        purgeIdentityCaches(prevUser)
        identityChanged()
      }
      return currentUser
    })()

    initPromise = promise
    return promise
  },

  async signInTeacher(code) {
    if (signOutPromise) {
      await signOutPromise.catch(() => {})
    }
    const rawCode = typeof code === 'string' ? code.trim() : ''
    if (!rawCode) {
      const err = new Error('رمز الدخول غير صحيح')
      err.status = 401
      err.code = 'INVALID_TEACHER_CODE'
      throw err
    }

    const res = await fetch(`${API_BASE}/api/teacher-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ code: rawCode }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body?.signedIn || !body.user) {
      const err = new Error(body?.error || 'رمز الدخول غير صحيح')
      err.status = res.status || 401
      err.code = body?.code || 'INVALID_TEACHER_CODE'
      err.retryAfterSec = body?.retryAfterSec
      throw err
    }

    authEpoch += 1
    initPromise = null

    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('__faheem_sess_token')
        sessionStorage.removeItem('__faheem_teacher_preview')
      }
    } catch { /* ignore */ }

    clearLogoutFlags()
    purgeSensitiveSessionStorage()
    await ensureFirebaseSignedOut()

    const teacher = {
      ...body.user,
      token: body.token || null,
      kind: 'teacher',
    }
    const prevUser = currentUser
    const prevScope = scopeOf(prevUser)
    updateMemoryUser(teacher)
    authReady = true
    notifyListeners(currentUser)
    if (prevScope !== scopeOf(currentUser)) {
      purgeIdentityCaches(prevUser)
      identityChanged()
    }
    try {
      if (typeof window !== 'undefined' && !window.location.hash.startsWith('#/teacher')) {
        window.location.hash = '#/teacher'
      }
    } catch { /* ignore */ }
    return currentUser
  },

  async signIn(options = {}) {
    const before = currentUser
    const beforeScope = scopeOf(before)
    const result = await showAuthModal(options)
    if (!result) return null

    if (result.signedOut) {
      await auth.signOut()
      purgeIdentityCaches(before)
      return null
    }

    authEpoch += 1
    initPromise = null
    if (result.user) clearLogoutFlags()
    updateMemoryUser(result.user || null)
    authReady = true
    notifyListeners(currentUser)
    if (beforeScope && beforeScope !== scopeOf(currentUser)) {
      purgeIdentityCaches(before)
    }
    identityChanged()
    return currentUser
  },

  async signOut() {
    if (signOutPromise) return signOutPromise

    signOutPromise = (async () => {
      signingOut = true
      authEpoch += 1
      initPromise = null
      const prevUser = currentUser
      const wasTeacher = prevUser?.kind === 'teacher'
      const wasStudent = prevUser?.kind === 'student'
      const logoutHeaders = getAuthHeaders({ 'Content-Type': 'application/json' })

      cancelBackgroundReconcile()
      clearSessionState()
      authReady = true
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('__faheem_logged_out', '1')
          if (wasTeacher) {
            sessionStorage.setItem('__faheem_teacher_logged_out', '1')
          } else if (wasStudent) {
            sessionStorage.setItem('__faheem_student_logged_out', '1')
          }
        }
      } catch { /* ignore */ }
      notifyListeners(null)
      purgeIdentityCaches(prevUser)
      identityChanged()

      try {
        await fetch(`${API_BASE}/api/teacher-auth/logout`, {
          method: 'POST',
          headers: logoutHeaders,
          credentials: 'include',
          keepalive: true,
        })
      } catch {
        /* ignore */
      }
      try {
        await ensureFirebaseSignedOut()
      } finally {
        signingOut = false
        signOutPromise = null
        try {
          if (typeof window !== 'undefined' && window.location.hash !== '#/' && window.location.hash !== '') {
            window.location.replace(`${window.location.pathname}${window.location.search}#/`)
          }
        } catch { /* ignore */ }
      }
    })()

    return signOutPromise
  },

  getCurrentUser() {
    return currentUser
  },

  isAuthenticated() {
    if (!currentUser) return false
    return currentUser.kind === 'teacher' || currentUser.kind === 'student'
  },

  isAuthReady() {
    return authReady
  },

  isTeacher() {
    return !!currentUser && currentUser.kind === 'teacher'
  },

  isAdminOwner() {
    return !!currentUser && currentUser.kind === 'teacher' && (currentUser.isOwner === true || currentUser.role === 'owner')
  },

  isAppOwner() {
    return !!currentUser && currentUser.kind === 'teacher'
  },

  getToken() {
    return null
  },

  getAuthHeaders(extra = {}) {
    return getAuthHeaders(extra)
  },

  onAuthChange(callback) {
    listeners.add(callback)
    try {
      callback(currentUser)
    } catch (err) {
      console.error('[auth] onAuthChange initial callback error:', err)
    }
    return () => listeners.delete(callback)
  },
}

export function isTeacherSessionExpiredFlag() {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(TEACHER_EXPIRED_KEY) === '1'
  } catch {
    return false
  }
}

export function refreshTeacherSession(user, token) {
  if (!user || user.kind !== 'teacher') return
  authEpoch += 1
  initPromise = null
  const nextUser = {
    ...user,
    token: token || currentUser?.token || null,
    kind: 'teacher',
  }
  clearLogoutFlags()
  updateMemoryUser(nextUser)
  authReady = true
  notifyListeners(currentUser)
}

export function adoptSession(user) {
  const prevUser = currentUser
  const prevScope = scopeOf(prevUser)
  authEpoch += 1
  initPromise = null
  if (user) clearLogoutFlags()
  purgeSensitiveSessionStorage()
  if (!user || user.kind !== 'student') {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('__faheem_sess_token')
      }
    } catch { /* ignore */ }
  }
  void ensureFirebaseSignedOut()
  updateMemoryUser(user || null)
  authReady = true
  notifyListeners(currentUser)
  if (prevScope && prevScope !== scopeOf(currentUser)) {
    purgeIdentityCaches(prevUser)
  }
  identityChanged()
}
