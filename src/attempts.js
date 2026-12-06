// محاولات القراءة — تُحفظ في مجموعة مشتركة يراها صاحبها والمعلم فقط
import { db } from './lib/db'
import { auth } from './lib/auth'

// مجموعة الفصل: المعلم (مالك التطبيق) يقرأ كل المحاولات، وكل طالب يرى محاولاته فقط
export const CLASS_GROUP = 'key:faheem-class'

export function currentStudent() {
  const user = auth.getCurrentUser()
  if (!user || user.kind !== 'student' || auth.isAppOwner()) return null
  const name =
    user.displayName ||
    (user.email ? String(user.email).split('@')[0] : '') ||
    'طالب'
  return { id: user.id, name }
}

export async function saveAttempt({
  id = undefined,
  upsert = false,
  text,
  level,
  evaluation,
  transcript,
  mode = 'test',
  stats = null,
  audioUrl = null,
  assignmentId = null,
}) {
  const student = currentStudent()
  if (!student) {
    const cur = auth.getCurrentUser()
    if (cur && (cur.kind === 'teacher' || auth.isAppOwner())) {
      const err = new Error('وضع معاينة المعلم للقراءة فقط ولا يحفظ محاولات طالب.')
      err.code = 'TEACHER_PREVIEW'
      err.status = 403
      throw err
    }
    return null
  }

  const cleanAssignmentId =
    typeof assignmentId === 'string' && assignmentId.trim() ? assignmentId.trim() : null

  const payload = {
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
    score: evaluation.score ?? null,
    verdict: evaluation.verdict || (evaluation.score === null ? 'تعذر التقييم الآلي، بانتظار مراجعة المعلم' : '—'),
    letters: evaluation.letters,
    notes: evaluation.notes,
    tip: evaluation.tip,
    source: evaluation.source,
    audioUrl: audioUrl || null,
    assignmentId: cleanAssignmentId,
    aiEvaluation: {
      wordAccuracy: evaluation.wordAccuracy ?? null,
      wcpm: evaluation.wcpm ?? null,
      durationSec: evaluation.durationSec ?? null,
      hasTranscript: evaluation.hasTranscript ?? !!String(transcript || '').trim(),
      transcriptSource: evaluation.transcriptSource || null,
      audioAnalyzed: Boolean(evaluation.audioAnalyzed),
      subScores: evaluation.subScores || null,
      tashkeelVerification: evaluation.tashkeelVerification || null,
      scoreBreakdown: evaluation.scoreBreakdown || null,
      acousticMetrics: evaluation.acousticMetrics || null,
      timelineErrors: Array.isArray(evaluation.timelineErrors) ? evaluation.timelineErrors.slice(0, 40) : [],
      phoneticConfusions: Array.isArray(evaluation.phoneticConfusions) ? evaluation.phoneticConfusions.slice(0, 20) : [],
      maddIssues: Array.isArray(evaluation.maddIssues) ? evaluation.maddIssues.slice(0, 20) : [],
      ops: Array.isArray(evaluation.ops) ? evaluation.ops.slice(0, 120) : null,
      counts: evaluation.counts || stats || null,
      remedialExercises: Array.isArray(evaluation.remedialExercises) ? evaluation.remedialExercises : [],
      limitations: evaluation.limitations || null,
      privacyMode: evaluation.privacyMode || 'minors-local-only',
      formula: evaluation.formula || null,
    },
    status: 'draft',
    at: new Date().toISOString(),
  }

  const opts = { groupId: CLASS_GROUP, visibleTo: 'creator-and-admin' }
  if (upsert && id) {
    return db.upsertShared('attempts', payload, id, opts)
  }
  return db.insertShared('attempts', payload, id, opts)
}

export async function reviewAttempt(id, patch) {
  return db.updateShared('attempts', id, {
    ...patch,
    reviewedAt: new Date().toISOString(),
  })
}

export function avgOf(list, field = 'score') {
  if (!Array.isArray(list) || !list.length) return 0
  const valid = list.filter((row) => row && row[field] !== null && row[field] !== undefined && Number.isFinite(Number(row[field])))
  if (!valid.length) return 0
  const total = valid.reduce((sum, row) => sum + Number(row[field]), 0)
  return Math.round(total / valid.length)
}

export function bestOf(list, field = 'score') {
  if (!Array.isArray(list) || !list.length) return 0
  const valid = list.filter((row) => row && row[field] !== null && row[field] !== undefined && Number.isFinite(Number(row[field])))
  if (!valid.length) return 0
  return Math.max(...valid.map((row) => Number(row[field])))
}

/** خريطة: textId → أفضل درجة محققة */
export function bestByText(attempts = []) {
  const map = new Map()
  for (const a of attempts || []) {
    const id = a.textId
    if (!id || a.score === null || a.score === undefined || !Number.isFinite(Number(a.score))) continue
    const sc = Number(a.score)
    const prev = map.get(id)
    if (prev == null || sc > prev) map.set(id, sc)
  }
  return map
}

/** أفضل درجة لكل مستوى */
export function statsByLevel(attempts = []) {
  const map = {}
  for (const a of attempts || []) {
    const key = a.level || 'easy'
    if (!map[key]) map[key] = { count: 0, ratedCount: 0, sum: 0, best: 0, texts: new Set() }
    const row = map[key]
    row.count += 1
    if (a.score !== null && a.score !== undefined && Number.isFinite(Number(a.score))) {
      const score = Number(a.score)
      row.ratedCount += 1
      row.sum += score
      row.best = Math.max(row.best, score)
    }
    if (a.textId) row.texts.add(a.textId)
  }
  const out = {}
  for (const [k, v] of Object.entries(map)) {
    out[k] = {
      count: v.count,
      ratedCount: v.ratedCount,
      avg: v.ratedCount > 0 ? Math.round(v.sum / v.ratedCount) : 0,
      best: v.best,
      texts: v.texts.size,
    }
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
