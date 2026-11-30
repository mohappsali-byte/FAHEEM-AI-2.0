// إسناد النصوص من المعلم إلى الطلاب حسب المستوى
import { db } from './lib/db'
import { useLiveShared } from './lib/useLive'
import { CLASS_GROUP } from './attempts'
import { levelOf } from './curriculum'

export async function assignText({ studentId, studentName, text, note = '' }) {
  const level = levelOf(text.level)
  return db.insertShared(
    'assignments',
    {
      studentId,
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
    { groupId: CLASS_GROUP, visibleTo: `user:${studentId}` }
  )
}

export function useAssignments() {
  const { data, loading } = useLiveShared('assignments', { order: '-createdAt' })
  return { assignments: data || [], loading }
}

export async function removeAssignment(id) {
  return db.deleteShared('assignments', id)
}
