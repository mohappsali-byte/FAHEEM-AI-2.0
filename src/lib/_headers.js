/**
 * Shared HTTP headers for FAHEEM AI API requests.
 * Teachers and students authenticate via server-signed HttpOnly cookies (credentials: 'include')
 * paired with in-memory Bearer session tokens (`faheem_t.*` for teachers, `faheem.*` for students).
 */

import { getMemoryIdentity } from './_session-store'

function isStudentLogoutMarked() {
  try {
    if (typeof sessionStorage === 'undefined') return false
    return (
      sessionStorage.getItem('__faheem_logged_out') === '1' ||
      sessionStorage.getItem('__faheem_student_logged_out') === '1'
    )
  } catch {
    return false
  }
}

function isOnTeacherHashRoute() {
  try {
    if (typeof window === 'undefined') return false
    const h = window.location.hash || ''
    return h.startsWith('#/teacher') || h.startsWith('#/teacher-login')
  } catch {
    return false
  }
}

function readStudentStorageToken() {
  if (isStudentLogoutMarked() || isOnTeacherHashRoute()) return null
  try {
    if (typeof sessionStorage === 'undefined') return null
    const tok = sessionStorage.getItem('__faheem_sess_token')
    return tok && tok.startsWith('faheem.') ? tok : null
  } catch {
    return null
  }
}

export function getActiveSessionToken() {
  const memUser = getMemoryIdentity()
  if (memUser?.token) return memUser.token
  if (memUser?.kind === 'teacher') return null
  return readStudentStorageToken()
}

export function getTeacherAuthHeaders(extra = {}) {
  const headers = { ...extra }
  const memUser = getMemoryIdentity()
  if (memUser?.kind === 'teacher' && typeof memUser.token === 'string' && memUser.token.startsWith('faheem_t.')) {
    headers['Authorization'] = `Bearer ${memUser.token}`
  }
  return headers
}

export function getStudentAuthHeaders(extra = {}) {
  const headers = { ...extra }
  const memUser = getMemoryIdentity()
  const sessionToken =
    memUser?.kind === 'student' && typeof memUser.token === 'string' && memUser.token.startsWith('faheem.')
      ? memUser.token
      : !memUser
        ? readStudentStorageToken()
        : null

  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`
  }
  return headers
}

export function getAuthHeaders(extra = {}) {
  const headers = { ...extra }
  const sessionToken = getActiveSessionToken()

  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`
  }

  return headers
}

export function getHeaders() {
  return getAuthHeaders({ 'Content-Type': 'application/json' })
}
