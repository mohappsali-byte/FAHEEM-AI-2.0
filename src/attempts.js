// محاولات القراءة — تُحفظ في مجموعة مشتركة يراها صاحبها والمعلم فقط
import { db } from './lib/db'
import { auth } from './lib/auth'

// مجموعة الفصل: المعلم (مالك التطبيق) يقرأ كل المحاولات، وكل طالب يرى محاولاته فقط
export const CLASS_GROUP = 'key:faheem-class'

export function currentStudent() {
  const user = auth.getCurrentUser()
  if (!user) return null
  const name =
    user.displayName ||
    (user.email ? String(user.email).split('@')[0] : '') ||
    'طالب'
  return { id: user.id, name }
}

export async function saveAttempt({ text, level, evaluation, transcript, mode = 'test', stats = null }) {
  const student = currentStudent()
  if (!student) return null

  return db.insertShared(
    'attempts',
    {
      studentId: student.id,
      studentName: student.name,
      textId: text.id,
      title: text.title,
      target: text.text,
      topic: text.topic || '',
      level: level.id,
      levelName: level.name,
      unitId: level.id,
      unitName: level.name,
      difficulty: level.name,
      words: text.words || 0,
      mode,
      stats,
      transcript: String(transcript || ''),
      score: evaluation.score,
      verdict: evaluation.verdict,
      letters: evaluation.letters,
      notes: evaluation.notes,
      tip: evaluation.tip,
      source: evaluation.source,
      status: 'draft',
      at: new Date().toISOString(),
    },
    undefined,
    { groupId: CLASS_GROUP, visibleTo: 'creator-and-admin' }
  )
}

export async function reviewAttempt(id, patch) {
  return db.updateShared('attempts', id, {
    ...patch,
    reviewedAt: new Date().toISOString(),
  })
}

export function avgOf(list, field = 'score') {
  if (!Array.isArray(list) || !list.length) return 0
  const total = list.reduce((sum, row) => sum + (Number(row[field]) || 0), 0)
  return Math.round(total / list.length)
}

export function bestOf(list, field = 'score') {
  if (!Array.isArray(list) || !list.length) return 0
  return Math.max(...list.map((row) => Number(row[field]) || 0))
}

/** خريطة: textId → أفضل درجة محققة */
export function bestByText(attempts = []) {
  const map = new Map()
  for (const a of attempts || []) {
    const id = a.textId
    if (!id) continue
    const prev = map.get(id)
    if (prev == null || (Number(a.score) || 0) > prev) map.set(id, Number(a.score) || 0)
  }
  return map
}

/** أفضل درجة لكل مستوى */
export function statsByLevel(attempts = []) {
  const map = {}
  for (const a of attempts || []) {
    const key = a.level || 'easy'
    if (!map[key]) map[key] = { count: 0, sum: 0, best: 0, texts: new Set() }
    const row = map[key]
    const score = Number(a.score) || 0
    row.count += 1
    row.sum += score
    row.best = Math.max(row.best, score)
    if (a.textId) row.texts.add(a.textId)
  }
  const out = {}
  for (const [k, v] of Object.entries(map)) {
    out[k] = { count: v.count, avg: Math.round(v.sum / v.count), best: v.best, texts: v.texts.size }
  }
  return out
}

/** طلاب المعلم: تجميع المحاولات حسب الطالب */
export function groupByStudent(attempts = []) {
  const map = new Map()
  for (const a of attempts || []) {
    const id = a.studentId || a._createdBy || a.id
    if (!map.has(id)) {
      map.set(id, { id, name: a.studentName || 'طالب', attempts: [] })
    }
    map.get(id).attempts.push(a)
  }
  return Array.from(map.values())
    .map((s) => ({
      ...s,
      count: s.attempts.length,
      avg: avgOf(s.attempts),
      best: bestOf(s.attempts),
      last: s.attempts.reduce((acc, a) => {
        const at = a.at || a.createdAt
        return !acc || (at && at > acc) ? at : acc
      }, null),
      pending: s.attempts.filter((a) => a.status !== 'published').length,
    }))
    .sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')))
}
