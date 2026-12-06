import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../hooks/useAuth'
import { auth, refreshTeacherSession } from './auth'
import { getTeacherAuthHeaders } from './_headers'
import { sdkFetch } from './_fetch'
import { throwFromResponse } from './_errors'

const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE) || ''
const LOCAL_KEY = 'faheem_teacher_custom_name'

export function getStoredTeacherName() {
  if (typeof window === 'undefined') return ''
  try {
    return localStorage.getItem(LOCAL_KEY) || ''
  } catch {
    return ''
  }
}

export function clearStoredTeacherName() {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(LOCAL_KEY)
  } catch { /* ignore */ }
}

export async function saveTeacherProfile({ name }) {
  const clean = String(name || '').trim()
  if (!clean) throw new Error('الاسم مطلوب')
  if (!auth.isTeacher()) {
    throw new Error('صلاحية المعلم مطلوبة لتحديث الملف الشخصي')
  }

  const res = await sdkFetch(`${API_BASE}/api/teacher-auth/profile`, {
    method: 'PATCH',
    headers: getTeacherAuthHeaders({ 'Content-Type': 'application/json' }),
    credentials: 'include',
    body: JSON.stringify({ name: clean }),
  }, { route: 'teacher-auth/profile' })
  if (!res.ok) {
    await throwFromResponse(res, 'تعذر حفظ اسم المعلم', 'teacher-auth/profile')
  }
  const data = await res.json().catch(() => ({}))
  if (!data?.ok) {
    throw new Error(data?.error || 'تعذر حفظ اسم المعلم')
  }

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_KEY, clean)
    } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('teacher-profile-updated', { detail: { name: clean } }))
  }

  if (data.user) {
    refreshTeacherSession(data.user, data.token)
  }

  return clean
}

export function useTeacherProfile() {
  const { user, signedIn, isTeacher } = useAuth()
  const canLoad = Boolean(signedIn && isTeacher && user?.kind === 'teacher' && user?.id)
  const fallbackName = canLoad ? (user?.displayName || user?.name || 'معلم الفصل') : 'معلم الفصل'
  const [name, setName] = useState(() => (canLoad ? (user?.displayName || getStoredTeacherName() || fallbackName) : 'معلم الفصل'))

  useEffect(() => {
    if (!canLoad) {
      setName('معلم الفصل')
      return undefined
    }

    let alive = true
    setName(user?.displayName || getStoredTeacherName() || user?.name || 'معلم الفصل')

    function handleUpdate(e) {
      if (e?.detail?.name && alive) {
        setName(e.detail.name)
      }
    }
    window.addEventListener('teacher-profile-updated', handleUpdate)
    return () => {
      alive = false
      window.removeEventListener('teacher-profile-updated', handleUpdate)
    }
  }, [canLoad, user?.id, user?.displayName, user?.name])

  const save = useCallback((payload) => saveTeacherProfile(payload), [])

  return { name: canLoad ? (name || fallbackName) : 'معلم الفصل', save }
}
