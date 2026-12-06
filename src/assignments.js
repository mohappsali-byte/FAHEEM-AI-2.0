import { db } from './lib/db'
import { useLiveShared } from './lib/useLive'
import { CLASS_GROUP } from './attempts'
import { levelOf } from './curriculum'
import { useMemo } from 'react'
import { useAuth } from './hooks/useAuth'
import { auth } from './lib/auth'

const INVALID_TARGET_IDS = new Set([
  'all',
  'student',
  'students',
  'null',
  'undefined',
  'none',
  'teacher',
  'admin',
  'owner',
])

export function isValidTargetStudentId(id) {
  if (!id || typeof id !== 'string') return false
  const clean = id.trim()
  if (!clean || INVALID_TARGET_IDS.has(clean.toLowerCase())) return false
  return /^[a-zA-Z0-9_-]{1,128}$/.test(clean)
}

export function resolveTargetStudentId(rosterRow, enrollments = [], currentTeacherId = null) {
  if (!rosterRow?.id) return ''
  const linkedEnrs = (Array.isArray(enrollments) ? enrollments : [])
    .filter(
      (e) =>
        e &&
        e.status === 'linked' &&
        e.rosterId === rosterRow.id &&
        isValidTargetStudentId(e.studentId) &&
        (!currentTeacherId || e.studentId !== currentTeacherId)
    )
    .slice()
    .sort((a, b) =>
      String(b.approvedAt || b.at || b.updatedAt || b.createdAt || '').localeCompare(
        String(a.approvedAt || a.at || a.updatedAt || a.createdAt || '')
      )
    )

  if (linkedEnrs.length > 0) {
    return String(linkedEnrs[0].studentId).trim()
  }

  if (
    isValidTargetStudentId(rosterRow.accountId) &&
    (!currentTeacherId || rosterRow.accountId.trim() !== currentTeacherId)
  ) {
    return rosterRow.accountId.trim()
  }

  return ''
}

export async function assignText({ studentId, studentName, text, note = '' }) {
  const currentUser = auth.getCurrentUser()
  if (!isValidTargetStudentId(studentId) || (currentUser?.id && studentId.trim() === currentUser.id)) {
    const err = new Error('معرف حساب الطالب الحقيقي مطلوب ولا يمكن إرسال واجب بدون تحديد طالب منضم.')
    err.code = 'NO_STUDENT_ID'
    err.say = err.message
    throw err
  }
  const cleanId = studentId.trim()
  const level = levelOf(text.level)
  return db.insertShared(
    'assignments',
    {
      studentId: cleanId,
      studentName: studentName || '',
      textId: text.id,
      title: text.title,
      text: text.text,
      words: text.words || 0,
      level: level.id,
      levelName: level.name,
      topic: text.topic || '',
      note: String(note || '').trim(),
      at: new Date().toISOString(),
    },
    undefined,
    { groupId: CLASS_GROUP, visibleTo: `user:${cleanId}` }
  )
}

export function useAssignments(studentId) {
  const { user, signedIn } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const enabled = Boolean(
    signedIn &&
      studentId !== null &&
      (isTeacher ||
        (typeof studentId === 'string'
          ? isValidTargetStudentId(studentId)
          : isValidTargetStudentId(user?.id)))
  )
  const { data, loading } = useLiveShared('assignments', { order: '-createdAt', enabled })

  const assignments = useMemo(() => {
    const list = Array.isArray(data) ? data : []

    if (studentId === null) return []

    if (typeof studentId === 'string') {
      const target = studentId.trim()
      if (!isValidTargetStudentId(target)) return []
      return list.filter((a) => a.studentId === target)
    }

    if (signedIn && isTeacher) {
      return list.filter((a) => isValidTargetStudentId(a.studentId))
    }

    if (!signedIn || !isValidTargetStudentId(user?.id)) return []
    return list.filter((a) => a.studentId === user.id)
  }, [data, studentId, signedIn, isTeacher, user?.id])

  return { assignments, loading }
}

export async function removeAssignment(id) {
  return db.deleteShared('assignments', id)
}
