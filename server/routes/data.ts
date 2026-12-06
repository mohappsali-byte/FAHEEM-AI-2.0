import crypto from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { getDb, checkRateLimit, recordRateLimitFailure, clearRateLimit } from '../db.js'
import {
  resolveActor,
  requireActor,
  requireTeacher,
  checkCsrfIfCookieAuth,
  hasRequestAuthCredentials,
  sendAuthRequired,
  hashRosterCode,
  verifyRosterCode,
  getClientIp,
  type ActorUser,
} from '../auth.js'
import { emitDbEvent } from '../events.js'
import {
  LEVEL_META,
  cleanText,
  cleanDigits,
  normalizeLevel,
  collectionToLevel,
  validateCurriculumText,
  countArabicWords,
  clampScore,
  clampNullableScore,
  isValidId,
  type LevelId,
} from '../validation.js'

const TEXT_COLLECTIONS = new Set(['texts_easy', 'texts_medium', 'texts_hard'])
const SECRET_WINDOW_MS = 60 * 1000
const SECRET_LOCK_MS = 60 * 1000
const FORBIDDEN_STUDENT_TARGETS = new Set([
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

function isValidStudentTarget(id: string): boolean {
  return !!id && isValidId(id) && !FORBIDDEN_STUDENT_TARGETS.has(id.toLowerCase())
}

function httpError(status: number, code: string, error: string, extra?: Record<string, unknown>) {
  const err = new Error(error) as Error & { status: number; code: string; extra?: Record<string, unknown> }
  err.status = status
  err.code = code
  err.extra = extra
  return err
}

function genId(prefix = 'doc'): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function getPath(obj: Record<string, unknown>, fieldPath: string): unknown {
  if (!obj || !fieldPath) return undefined
  if (fieldPath in obj) return obj[fieldPath]
  const parts = fieldPath.split('.')
  let cur: unknown = obj
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[p]
  }
  return cur
}

function matchesFilters(row: Record<string, unknown>, filters: Record<string, unknown> | undefined): boolean {
  if (!filters || typeof filters !== 'object') return true
  for (const [field, cond] of Object.entries(filters)) {
    const val = getPath(row, field)
    if (cond !== null && typeof cond === 'object' && !Array.isArray(cond)) {
      const c = cond as Record<string, unknown>
      if ('gte' in c && (val == null || (val as number | string) < (c.gte as number | string))) return false
      if ('gt' in c && (val == null || (val as number | string) <= (c.gt as number | string))) return false
      if ('lte' in c && (val == null || (val as number | string) > (c.lte as number | string))) return false
      if ('lt' in c && (val == null || (val as number | string) >= (c.lt as number | string))) return false
      if ('ne' in c && val === c.ne) return false
      if ('in' in c && (!Array.isArray(c.in) || !c.in.includes(val))) return false
      if ('between' in c) {
        const b = c.between
        if (!Array.isArray(b) || b.length < 2 || val == null || (val as number | string) < b[0] || (val as number | string) > b[1]) {
          return false
        }
      }
    } else if (cond === null) {
      if (val !== null && val !== undefined) return false
    } else if (val !== cond) {
      return false
    }
  }
  return true
}

function sortRows(rows: Array<Record<string, unknown>>, order?: string): Array<Record<string, unknown>> {
  if (!order) return rows
  const desc = String(order).startsWith('-')
  const field = desc ? String(order).slice(1) : String(order)
  return rows.slice().sort((a, b) => {
    const va = getPath(a, field)
    const vb = getPath(b, field)
    if (va == null && vb == null) return 0
    if (va == null) return 1
    if (vb == null) return -1
    let cmp = 0
    if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb
    else cmp = String(va).localeCompare(String(vb))
    return desc ? -cmp : cmp
  })
}

function formatDateInTz(val: unknown, tz?: string): { y: number; m: number; d: number } | null {
  if (!val) return null
  const dt = new Date(String(val))
  if (Number.isNaN(dt.getTime())) return null
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt)
    const map: Record<string, string> = {}
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value
    }
    return { y: Number(map.year), m: Number(map.month), d: Number(map.day) }
  } catch {
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }
  }
}

function dateBucket(val: unknown, kind: 'day' | 'week' | 'month', tz?: string, weekStart = 1): string | null {
  const parts = formatDateInTz(val, tz)
  if (!parts) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  if (kind === 'month') return `${parts.y}-${pad(parts.m)}`
  if (kind === 'day') return `${parts.y}-${pad(parts.m)}-${pad(parts.d)}`
  const utc = new Date(Date.UTC(parts.y, parts.m - 1, parts.d))
  const dow = utc.getUTCDay()
  const diff = (dow - weekStart + 7) % 7
  utc.setUTCDate(utc.getUTCDate() - diff)
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`
}

function groupTermValue(row: Record<string, unknown>, term: unknown, tz?: string, weekStart = 1): unknown {
  if (typeof term === 'string') return getPath(row, term) ?? null
  if (term && typeof term === 'object') {
    const t = term as Record<string, string>
    if ('day' in t) return dateBucket(getPath(row, t.day), 'day', tz, weekStart)
    if ('week' in t) return dateBucket(getPath(row, t.week), 'week', tz, weekStart)
    if ('month' in t) return dateBucket(getPath(row, t.month), 'month', tz, weekStart)
  }
  return null
}

// ── Row Mappers ──
function mapTextRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    title: String(row.title || ''),
    text: String(row.text || ''),
    level: String(row.level || 'easy'),
    levelName: String(row.level_name || 'سهل'),
    topic: String(row.topic || 'عام'),
    tip: String(row.tip || ''),
    words: Number(row.words || 0),
    active: Number(row.active) !== 0,
    _createdBy: String(row.created_by || 'curriculum'),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function mapStudentRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    grade: String(row.grade || ''),
    level: String(row.level || 'easy'),
    levelName: String(row.level_name || 'سهل'),
    note: String(row.note || ''),
    phone: String(row.phone || ''),
    active: Number(row.active) !== 0,
    ...(row.handle ? { handle: String(row.handle) } : {}),
    ...(row.account_id ? { accountId: String(row.account_id) } : {}),
    ...(row.secret_code_plain ? { code: String(row.secret_code_plain) } : {}),
    at: String(row.at || row.created_at),
    _createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function mapEnrollmentRow(row: Record<string, unknown>, actor: ActorUser | null) {
  const isTeacher = actor?.kind === 'teacher'
  return {
    id: String(row.id),
    ...(row.roster_id ? { rosterId: String(row.roster_id) } : {}),
    ...(isTeacher && row.code ? { code: String(row.code) } : {}),
    status: String(row.status || 'requested'),
    studentId: String(row.student_id),
    studentName: String(row.student_name || ''),
    studentGrade: String(row.student_grade || ''),
    studentAccount: String(row.student_account || ''),
    phone: String(row.phone || ''),
    ...(row.linked_by ? { linkedBy: String(row.linked_by) } : {}),
    ...(row.requested_at ? { requestedAt: String(row.requested_at) } : {}),
    ...(row.approved_at ? { approvedAt: String(row.approved_at) } : {}),
    at: String(row.at || row.created_at),
    _createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function mapAttemptRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    studentId: String(row.student_id),
    studentName: String(row.student_name || ''),
    textId: String(row.text_id),
    title: String(row.title || ''),
    target: String(row.target || ''),
    topic: String(row.topic || ''),
    level: String(row.level || 'easy'),
    levelName: String(row.level_name || 'سهل'),
    unitId: String(row.unit_id || row.level || 'easy'),
    unitName: String(row.unit_name || row.level_name || 'سهل'),
    difficulty: String(row.difficulty || row.level_name || 'سهل'),
    words: Number(row.words || 0),
    mode: String(row.mode || 'test'),
    stats: parseJsonSafe(row.stats_json as string | null, null),
    transcript: String(row.transcript || ''),
    score: row.score !== null && row.score !== undefined ? Number(row.score) : null,
    verdict: parseJsonSafe(row.verdict_json as string | null, null),
    letters: parseJsonSafe(row.letters_json as string | null, null),
    notes: parseJsonSafe(row.notes_json as string | null, []),
    tip: String(row.tip || ''),
    source: String(row.source || 'local'),
    status: String(row.status || 'draft'),
    syncState: row.firestore_synced_at ? 'synced' : 'pending_cloud_sync',
    ...(row.firestore_synced_at ? { syncedAt: String(row.firestore_synced_at) } : {}),
    ...(row.audio_url ? { audioUrl: String(row.audio_url) } : {}),
    ...(row.ai_evaluation_json ? { aiEvaluation: parseJsonSafe(row.ai_evaluation_json as string | null, null) } : {}),
    ...(row.assignment_id ? { assignmentId: String(row.assignment_id) } : {}),
    ...(row.teacher_note != null ? { teacherNote: String(row.teacher_note) } : {}),
    at: String(row.at || row.created_at),
    ...(row.reviewed_at ? { reviewedAt: String(row.reviewed_at) } : {}),
    ...(row.reviewed_by ? { reviewedBy: String(row.reviewed_by) } : {}),
    _createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function mapAssignmentRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    studentId: String(row.student_id),
    studentName: String(row.student_name || ''),
    textId: String(row.text_id),
    title: String(row.title || ''),
    text: String(row.text || ''),
    words: Number(row.words || 0),
    level: String(row.level || 'easy'),
    levelName: String(row.level_name || 'سهل'),
    topic: String(row.topic || ''),
    note: String(row.note || ''),
    at: String(row.at || row.created_at),
    _createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function requireAuth(actor: ActorUser | null): ActorUser {
  if (!actor) throw httpError(401, 'AUTH_REQUIRED', 'Authentication required')
  return actor
}

function requireTeacherActor(actor: ActorUser | null): ActorUser {
  const a = requireAuth(actor)
  if (a.kind !== 'teacher') throw httpError(403, 'FORBIDDEN', 'Teacher authorization required')
  return a
}

// ── Collection Read Helpers (Strict RBAC) ──
function readCollectionRows(collection: string, actor: ActorUser | null): Array<Record<string, unknown>> {
  const db = getDb()

  if (TEXT_COLLECTIONS.has(collection)) {
    const isTeacher = actor?.kind === 'teacher'
    const rows = (
      isTeacher
        ? db.prepare('SELECT * FROM custom_texts WHERE collection = ? ORDER BY created_at ASC').all(collection)
        : db.prepare('SELECT * FROM custom_texts WHERE collection = ? AND active = 1 ORDER BY created_at ASC').all(collection)
    ) as Array<Record<string, unknown>>
    return rows.map(mapTextRow)
  }

  if (collection === 'students') {
    requireTeacherActor(actor)
    const rows = db.prepare('SELECT * FROM students_roster ORDER BY created_at ASC').all() as Array<Record<string, unknown>>
    return rows.map(mapStudentRow)
  }

  if (collection === 'enrollments') {
    const a = requireAuth(actor)
    const rows = (
      a.kind === 'teacher'
        ? db.prepare('SELECT * FROM enrollments ORDER BY created_at DESC').all()
        : db.prepare('SELECT * FROM enrollments WHERE student_id = ? ORDER BY created_at DESC').all(a.id)
    ) as Array<Record<string, unknown>>
    return rows.map((r) => mapEnrollmentRow(r, a))
  }

  if (collection === 'attempts') {
    const a = requireAuth(actor)
    const rows = (
      a.kind === 'teacher'
        ? db.prepare("SELECT * FROM attempts WHERE mode != 'practice' ORDER BY created_at DESC").all()
        : db.prepare('SELECT * FROM attempts WHERE student_id = ? ORDER BY created_at DESC').all(a.id)
    ) as Array<Record<string, unknown>>
    return rows.map(mapAttemptRow)
  }

  if (collection === 'assignments') {
    const a = requireAuth(actor)
    const rows = (
      a.kind === 'teacher'
        ? db.prepare('SELECT * FROM assignments ORDER BY created_at DESC').all()
        : db.prepare(`
            SELECT * FROM assignments
            WHERE student_id = ?
              AND LOWER(student_id) NOT IN ('all', 'student', 'students', 'null', 'undefined', 'none', 'teacher', 'admin', 'owner')
            ORDER BY created_at DESC
          `).all(a.id)
    ) as Array<Record<string, unknown>>
    return rows.map(mapAssignmentRow)
  }

  throw httpError(403, 'FORBIDDEN', `Unsupported collection: ${collection}`)
}

function getCollectionRow(collection: string, id: string, actor: ActorUser | null): Record<string, unknown> | null {
  if (!isValidId(id)) throw httpError(400, 'BAD_REQUEST', 'Invalid document ID')
  const db = getDb()

  if (TEXT_COLLECTIONS.has(collection)) {
    const isTeacher = actor?.kind === 'teacher'
    const row = db.prepare('SELECT * FROM custom_texts WHERE id = ? AND collection = ?').get(id, collection) as
      | Record<string, unknown>
      | undefined
    if (!row) return null
    if (!isTeacher && Number(row.active) === 0) return null
    return mapTextRow(row)
  }

  if (collection === 'students') {
    requireTeacherActor(actor)
    const row = db.prepare('SELECT * FROM students_roster WHERE id = ?').get(id) as Record<string, unknown> | undefined
    return row ? mapStudentRow(row) : null
  }

  if (collection === 'enrollments') {
    const a = requireAuth(actor)
    const row = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!row) return null
    if (a.kind !== 'teacher' && String(row.student_id) !== a.id) {
      throw httpError(403, 'FORBIDDEN', 'Access denied')
    }
    return mapEnrollmentRow(row, a)
  }

  if (collection === 'attempts') {
    const a = requireAuth(actor)
    const row = db.prepare('SELECT * FROM attempts WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!row) return null
    if (a.kind === 'teacher' && String(row.mode || 'test') === 'practice') {
      throw httpError(403, 'FORBIDDEN', 'التدريب الذاتي خاص بالطالب ولا يمكن للمعلم الاطلاع عليه')
    }
    if (a.kind !== 'teacher' && String(row.student_id) !== a.id) {
      throw httpError(403, 'FORBIDDEN', 'Access denied')
    }
    return mapAttemptRow(row)
  }

  if (collection === 'assignments') {
    const a = requireAuth(actor)
    const row = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!row) return null
    if (a.kind !== 'teacher' && String(row.student_id) !== a.id) {
      throw httpError(403, 'FORBIDDEN', 'Access denied')
    }
    return mapAssignmentRow(row)
  }

  throw httpError(403, 'FORBIDDEN', `Unsupported collection: ${collection}`)
}

// ── Collection Write Helpers (Strict RBAC + Validation) ──
function writeText(
  collection: string,
  mode: 'insert' | 'upsert' | 'update',
  rawId: string | undefined,
  data: Record<string, unknown>,
  actor: ActorUser | null,
) {
  const teacher = requireTeacherActor(actor)
  const db = getDb()
  const id = rawId || genId('txt')
  if (!isValidId(id)) throw httpError(400, 'BAD_REQUEST', 'Invalid text ID')

  const existing = db.prepare('SELECT * FROM custom_texts WHERE id = ? AND collection = ?').get(id, collection) as
    | Record<string, unknown>
    | undefined

  if (mode === 'insert' && existing) {
    throw httpError(409, 'ALREADY_EXISTS', 'Text already exists')
  }
  if (mode === 'update' && !existing) {
    throw httpError(404, 'NOT_FOUND', 'Text not found')
  }

  const expectedLevel = collectionToLevel(collection) as LevelId
  const meta = LEVEL_META[expectedLevel]

  const mergedText = data.text !== undefined ? cleanText(data.text, 5000) : String(existing?.text || '')
  const check = validateCurriculumText(mergedText, expectedLevel)
  if (!check.ok) {
    throw httpError(400, 'INVALID_TEXT', check.message)
  }

  const title = data.title !== undefined
    ? (cleanText(data.title, 120) || mergedText.slice(0, 24) || 'نص')
    : String(existing?.title || mergedText.slice(0, 24) || 'نص')
  const topic = data.topic !== undefined ? (cleanText(data.topic, 80) || 'عام') : String(existing?.topic || 'عام')
  const tip = data.tip !== undefined ? cleanText(data.tip, 400) : String(existing?.tip || '')
  const active = data.active !== undefined ? (data.active !== false ? 1 : 0) : (existing ? Number(existing.active) : 1)
  const now = new Date().toISOString()

  if (existing) {
    db.prepare(`
      UPDATE custom_texts
      SET title = ?, text = ?, level = ?, level_name = ?, topic = ?, tip = ?, words = ?, active = ?, updated_at = ?
      WHERE id = ? AND collection = ?
    `).run(title, mergedText, meta.id, meta.name, topic, tip, check.words, active, now, id, collection)
  } else {
    db.prepare(`
      INSERT INTO custom_texts (
        id, collection, title, text, level, level_name, topic, tip, words, active, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, collection, title, mergedText, meta.id, meta.name, topic, tip, check.words, active, teacher.id, now, now)
  }

  const saved = db.prepare('SELECT * FROM custom_texts WHERE id = ? AND collection = ?').get(id, collection) as Record<string, unknown>
  const out = mapTextRow(saved)
  emitDbEvent({ collection, type: existing ? 'UPDATE' : 'INSERT', data: out })
  return out
}

function writeStudentRoster(
  mode: 'insert' | 'upsert' | 'update',
  rawId: string | undefined,
  data: Record<string, unknown>,
  actor: ActorUser | null,
) {
  const teacher = requireTeacherActor(actor)
  const db = getDb()
  const id = rawId || cleanText(data.code, 32).toUpperCase() || genId('rost')
  if (!isValidId(id)) throw httpError(400, 'BAD_REQUEST', 'Invalid student roster ID')

  const existing = db.prepare('SELECT * FROM students_roster WHERE id = ?').get(id) as Record<string, unknown> | undefined
  if (mode === 'insert' && existing) throw httpError(409, 'ALREADY_EXISTS', 'Roster student already exists')
  if (mode === 'update' && !existing) throw httpError(404, 'NOT_FOUND', 'Roster student not found')

  const name = data.name !== undefined ? cleanText(data.name, 60) : String(existing?.name || '')
  if (!name) throw httpError(400, 'BAD_REQUEST', 'Student name is required')

  const grade = data.grade !== undefined ? cleanText(data.grade, 40) : String(existing?.grade || 'الصف الأول')
  const level = normalizeLevel(data.level !== undefined ? data.level : existing?.level)
  const levelName = LEVEL_META[level].name
  const note = data.note !== undefined ? cleanText(data.note, 200) : String(existing?.note || '')
  const phone = data.phone !== undefined ? cleanDigits(data.phone, 16) : String(existing?.phone || '')
  const active = data.active !== undefined ? (data.active !== false ? 1 : 0) : (existing ? Number(existing.active) : 1)
  const handle = data.handle !== undefined ? cleanText(data.handle, 30) : (existing?.handle as string | null) || null
  const accountId = data.accountId !== undefined ? cleanText(data.accountId, 128) : (existing?.account_id as string | null) || null
  const codePlain = data.code !== undefined
    ? cleanText(data.code, 16).toUpperCase()
    : (existing?.secret_code_plain as string | null) || null
  const codeHash = codePlain ? hashRosterCode(codePlain) : (existing?.secret_code_hash as string | null) || null
  const now = new Date().toISOString()
  const at = cleanText(data.at, 40) || String(existing?.at || now)

  if (existing) {
    db.prepare(`
      UPDATE students_roster
      SET name = ?, grade = ?, level = ?, level_name = ?, note = ?, phone = ?, active = ?,
          handle = ?, account_id = ?, secret_code_hash = ?, secret_code_plain = ?, updated_at = ?
      WHERE id = ?
    `).run(name, grade, level, levelName, note, phone, active, handle, accountId, codeHash, codePlain, now, id)
  } else {
    db.prepare(`
      INSERT INTO students_roster (
        id, name, grade, level, level_name, note, phone, active, handle, account_id,
        secret_code_hash, secret_code_plain, secret_owner_can_read, created_by, at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(id, name, grade, level, levelName, note, phone, active, handle, accountId, codeHash, codePlain, teacher.id, at, now, now)
  }

  const saved = db.prepare('SELECT * FROM students_roster WHERE id = ?').get(id) as Record<string, unknown>
  const out = mapStudentRow(saved)
  emitDbEvent({ collection: 'students', type: existing ? 'UPDATE' : 'INSERT', data: out })
  return out
}

function recordSyncTombstone(db: ReturnType<typeof getDb>, collection: string, id: string) {
  const safeDocId = id.replace(/[^a-zA-Z0-9_-]/g, '_')
  const now = new Date().toISOString()
  const stmt = db.prepare(`
    INSERT INTO sync_tombstones (collection, doc_id, deleted_at)
    VALUES (?, ?, ?)
    ON CONFLICT(collection, doc_id) DO UPDATE SET deleted_at = excluded.deleted_at
  `)
  stmt.run(collection, id, now)
  if (safeDocId !== id) {
    stmt.run(collection, safeDocId, now)
  }
}

function clearSyncTombstone(db: ReturnType<typeof getDb>, collection: string, id: string) {
  const safeDocId = id.replace(/[^a-zA-Z0-9_-]/g, '_')
  db.prepare('DELETE FROM sync_tombstones WHERE collection = ? AND doc_id IN (?, ?)').run(collection, id, safeDocId)
}

function hasSyncTombstone(db: ReturnType<typeof getDb>, collection: string, id: string): boolean {
  const safeDocId = id.replace(/[^a-zA-Z0-9_-]/g, '_')
  const row = db
    .prepare('SELECT 1 FROM sync_tombstones WHERE collection = ? AND doc_id IN (?, ?) LIMIT 1')
    .get(collection, id, safeDocId)
  return !!row
}

function writeEnrollment(
  mode: 'insert' | 'upsert' | 'update',
  rawId: string | undefined,
  data: Record<string, unknown>,
  actor: ActorUser | null,
) {
  const a = requireAuth(actor)
  const db = getDb()
  const now = new Date().toISOString()
  const isTeacher = a.kind === 'teacher'

  const id = rawId || (isTeacher ? genId('enr') : `stu:${a.id}`)
  if (!isValidId(id)) throw httpError(400, 'BAD_REQUEST', 'Invalid enrollment ID')

  if (!isTeacher) {
    if (mode === 'update') {
      throw httpError(403, 'FORBIDDEN', 'Students cannot approve or modify enrollment status directly')
    }
    if (id !== `stu:${a.id}`) {
      throw httpError(403, 'FORBIDDEN', 'Enrollment ID must match current student')
    }
    if (data.studentId !== undefined && String(data.studentId) !== a.id) {
      throw httpError(403, 'FORBIDDEN', 'Cannot create enrollment for another student')
    }
  }

  const existingById = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(id) as Record<string, unknown> | undefined
  const studentId = isTeacher
    ? cleanText(data.studentId ?? existingById?.student_id, 128)
    : a.id
  if (isTeacher && studentId === a.id) {
    throw httpError(403, 'TEACHER_PREVIEW', 'لا يمكن إنشاء سجل انضمام طالب باسم حساب المعلم')
  }
  if (!studentId || !isValidId(studentId) || (isTeacher && !isValidStudentTarget(studentId))) {
    throw httpError(400, 'BAD_REQUEST', 'Valid studentId is required')
  }

  const existing = existingById || (
    !isTeacher
      ? (db.prepare('SELECT * FROM enrollments WHERE student_id = ? LIMIT 1').get(studentId) as Record<string, unknown> | undefined)
      : undefined
  )
  if (mode === 'insert' && existing) throw httpError(409, 'ALREADY_EXISTS', 'Enrollment already exists')
  if (mode === 'update' && !existing) throw httpError(404, 'NOT_FOUND', 'Enrollment not found')

  let status = cleanText(data.status ?? existing?.status ?? 'requested', 24)
  let rosterId = data.rosterId !== undefined ? cleanText(data.rosterId, 128) : (existing?.roster_id as string | null) || null
  const code = data.code !== undefined ? cleanText(data.code, 16).toUpperCase() : (existing?.code as string | null) || null
  let approvedAt = data.approvedAt !== undefined ? cleanText(data.approvedAt, 40) : (existing?.approved_at as string | null) || null

  if (!isTeacher) {
    if (existing) {
      const prevStatus = String(existing.status || '')
      if (prevStatus === 'linked') {
        throw httpError(409, 'ALREADY_LINKED', 'أنت منضمّ إلى فصل معلمك بالفعل.')
      }
      if ((prevStatus === 'requested' || prevStatus === 'pending') && status !== 'linked') {
        throw httpError(409, 'ALREADY_REQUESTED', 'طلبك مُرسل بالفعل وبانتظار مراجعة معلمك.')
      }
    }

    if (status === 'linked') {
      // Server MUST independently verify the join code before permitting 'linked' status!
      if (!rosterId || !code) {
        throw httpError(403, 'FORBIDDEN', 'Valid join code verification is required to link enrollment')
      }
      const roster = db.prepare('SELECT id, secret_code_hash, active FROM students_roster WHERE id = ?').get(rosterId) as
        | { id: string; secret_code_hash: string | null; active: number }
        | undefined
      if (!roster || Number(roster.active) === 0 || !roster.secret_code_hash || !verifyRosterCode(code, roster.secret_code_hash)) {
        throw httpError(403, 'FORBIDDEN', 'Invalid join code for class linking')
      }
      approvedAt = now
    } else {
      status = status === 'pending' ? 'pending' : 'requested'
      rosterId = null
      approvedAt = null
    }
  } else {
    if (!['requested', 'pending', 'linked'].includes(status)) status = 'requested'
  }

  const studentName = data.studentName !== undefined
    ? cleanText(data.studentName, 60)
    : String(existing?.student_name || a.displayName || 'طالب')
  const studentGrade = data.studentGrade !== undefined
    ? cleanText(data.studentGrade, 40)
    : String(existing?.student_grade || '')
  const studentAccount = isTeacher && data.studentAccount !== undefined
    ? cleanText(data.studentAccount, 120)
    : String(existing?.student_account || (isTeacher ? '' : (a.handle || '')))
  const phone = data.phone !== undefined ? cleanDigits(data.phone, 16) : String(existing?.phone || '')
  const linkedBy = isTeacher
    ? cleanText(data.linkedBy ?? existing?.linked_by, 40) || null
    : (status === 'linked' ? 'code' : null)
  const requestedAt = status === 'requested' ? (cleanText(data.requestedAt, 40) || String(existing?.requested_at || now)) : (existing?.requested_at as string | null) || null
  const at = cleanText(data.at, 40) || String(existing?.at || now)
  const targetId = existing ? String(existing.id) : id

  if (existing) {
    db.prepare(`
      UPDATE enrollments
      SET roster_id = ?, code = ?, status = ?, student_id = ?, student_name = ?, student_grade = ?,
          student_account = ?, phone = ?, linked_by = ?, requested_at = ?, approved_at = ?, updated_at = ?
      WHERE id = ?
    `).run(rosterId, code, status, studentId, studentName, studentGrade, studentAccount, phone, linkedBy, requestedAt, approvedAt, now, targetId)
  } else {
    db.prepare(`
      INSERT INTO enrollments (
        id, roster_id, code, status, student_id, student_name, student_grade, student_account,
        phone, linked_by, requested_at, approved_at, at, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(targetId, rosterId, code, status, studentId, studentName, studentGrade, studentAccount, phone, linkedBy, requestedAt, approvedAt, at, a.id, now, now)
  }

  clearSyncTombstone(db, 'enrollments', targetId)
  const saved = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(targetId) as Record<string, unknown>
  const out = mapEnrollmentRow(saved, a)
  emitDbEvent({ collection: 'enrollments', type: existing ? 'UPDATE' : 'INSERT', data: out, ownerId: studentId })
  return out
}

function validateAttemptAudioUrl(
  db: ReturnType<typeof getDb>,
  rawAudioUrl: unknown,
  actor: ActorUser,
): { audioUrl: string | null; audioId: string | null } {
  if (rawAudioUrl === undefined || rawAudioUrl === null || rawAudioUrl === '') {
    return { audioUrl: null, audioId: null }
  }
  const cleaned = cleanText(rawAudioUrl, 256)
  const match = cleaned.match(/^\/api\/audio\/(aud_[a-f0-9]{16,64})$/)
  if (!match) {
    throw httpError(400, 'INVALID_AUDIO_URL', 'Invalid audio recording reference')
  }
  const audioId = match[1]
  const rec = db.prepare('SELECT id, student_id FROM audio_recordings WHERE id = ?').get(audioId) as
    | { id: string; student_id: string }
    | undefined
  if (!rec) {
    throw httpError(404, 'NOT_FOUND', 'Referenced audio recording does not exist')
  }
  if (actor.kind !== 'teacher' && rec.student_id !== actor.id) {
    throw httpError(403, 'FORBIDDEN', 'Cannot attach another student audio recording')
  }
  return { audioUrl: `/api/audio/${audioId}`, audioId }
}

function resolveVerifiedAssignmentId(
  db: ReturnType<typeof getDb>,
  rawAssignmentId: unknown,
  actorId: string,
  isTeacher: boolean,
): string | null {
  if (rawAssignmentId === undefined || rawAssignmentId === null || rawAssignmentId === '') {
    return null
  }
  const clean = cleanText(rawAssignmentId, 128)
  if (!clean) return null
  if (!isValidId(clean)) {
    throw httpError(400, 'BAD_REQUEST', 'Invalid assignment ID')
  }
  if (!isTeacher) {
    const row = db.prepare('SELECT id, student_id FROM assignments WHERE id = ?').get(clean) as
      | { id: string; student_id: string }
      | undefined
    if (!row) {
      throw httpError(404, 'ASSIGNMENT_NOT_FOUND', 'الواجب المحدد غير موجود أو تم حذفه')
    }
    if (String(row.student_id) !== actorId) {
      throw httpError(403, 'FORBIDDEN', 'لا يمكنك إرسال محاولة لواجب لا يخص حسابك')
    }
  }
  return clean
}

function writeAttempt(
  mode: 'insert' | 'upsert' | 'update',
  rawId: string | undefined,
  data: Record<string, unknown>,
  actor: ActorUser | null,
) {
  const a = requireAuth(actor)
  const db = getDb()
  const now = new Date().toISOString()
  const isTeacher = a.kind === 'teacher'

  if (mode === 'update') {
    const teacher = requireTeacherActor(a)
    if (!rawId || !isValidId(rawId)) throw httpError(400, 'BAD_REQUEST', 'Invalid attempt ID')
    const existing = db.prepare('SELECT * FROM attempts WHERE id = ?').get(rawId) as Record<string, unknown> | undefined
    if (!existing) throw httpError(404, 'NOT_FOUND', 'Attempt not found')
    if (String(existing.mode || 'test') === 'practice') {
      throw httpError(403, 'FORBIDDEN', 'التدريب الذاتي خاص بالطالب ولا يمكن للمعلم تعديله')
    }

    const status = data.status === 'published' || data.status === 'draft'
      ? String(data.status)
      : String(existing.status)
    const score = data.score !== undefined ? clampNullableScore(data.score) : (existing.score !== null && existing.score !== undefined ? Number(existing.score) : null)
    const teacherNote = data.teacherNote !== undefined
      ? cleanText(data.teacherNote, 1000)
      : (existing.teacher_note as string | null)
    const reviewedAt = cleanText(data.reviewedAt, 40) || now
    const firestoreSyncedAt = typeof data._firestoreSyncedAt === 'string' && data._firestoreSyncedAt
      ? cleanText(data._firestoreSyncedAt, 40)
      : null

    db.prepare(`
      UPDATE attempts
      SET status = ?, score = ?, teacher_note = ?, reviewed_at = ?, reviewed_by = ?,
          firestore_synced_at = COALESCE(?, firestore_synced_at), updated_at = ?
      WHERE id = ?
    `).run(status, score, teacherNote, reviewedAt, teacher.id, firestoreSyncedAt, now, rawId)

    const isApproved = status === 'published' ? 1 : 0
    const teacherScore = isApproved ? score : null
    const linkedReport = db.prepare('SELECT id FROM reports WHERE attempt_id = ?').get(rawId) as { id: string } | undefined
    if (linkedReport) {
      db.prepare(`
        UPDATE reports
        SET status = ?, is_teacher_approved = ?, teacher_score = ?, score = COALESCE(?, score),
            teacher_note = ?, reviewed_at = ?, reviewed_by = ?,
            firestore_synced_at = COALESCE(?, firestore_synced_at), updated_at = ?
        WHERE attempt_id = ?
      `).run(status, isApproved, teacherScore, score, teacherNote, reviewedAt, teacher.id, firestoreSyncedAt, now, rawId)
      emitDbEvent({
        collection: 'reports',
        type: 'UPDATE',
        data: { id: linkedReport.id, attemptId: rawId, status, isTeacherApproved: isApproved === 1, score, teacherScore, teacherNote, reviewedAt },
        ownerId: String(existing.student_id),
      })
    }

    const saved = db.prepare('SELECT * FROM attempts WHERE id = ?').get(rawId) as Record<string, unknown>
    const out = mapAttemptRow(saved)
    emitDbEvent({ collection: 'attempts', type: 'UPDATE', data: out, ownerId: String(saved.student_id) })
    return out
  }

  if (!isTeacher && data.studentId !== undefined && String(data.studentId) !== a.id) {
    throw httpError(403, 'FORBIDDEN', 'Cannot save attempt for another student')
  }
  if (isTeacher && mode === 'insert') {
    throw httpError(403, 'TEACHER_PREVIEW', 'وضع معاينة المعلم للقراءة فقط ولا ينشئ محاولات طالب.')
  }

  const id = rawId || genId('att')
  if (!isValidId(id)) throw httpError(400, 'BAD_REQUEST', 'Invalid attempt ID')
  const existing = db.prepare('SELECT * FROM attempts WHERE id = ?').get(id) as Record<string, unknown> | undefined
  if (existing && mode === 'insert') throw httpError(409, 'ALREADY_EXISTS', 'Attempt already exists')
  if (existing && mode === 'upsert') {
    if (isTeacher && String(existing.student_id) === a.id) {
      throw httpError(403, 'TEACHER_PREVIEW', 'لا يمكن تعديل محاولات باسم حساب المعلم.')
    }
    if (isTeacher && String(existing.mode || 'test') === 'practice') {
      throw httpError(403, 'FORBIDDEN', 'التدريب الذاتي خاص بالطالب ولا يمكن للمعلم تعديله')
    }
    if (!isTeacher && (String(existing.student_id) !== a.id || String(existing.status) !== 'draft')) {
      throw httpError(403, 'FORBIDDEN', 'Cannot overwrite finalized or another student attempt')
    }
    const nextStatus = isTeacher && (data.status === 'published' || data.status === 'draft')
      ? String(data.status)
      : String(existing.status || 'draft')
    const nextScore = data.score !== undefined ? clampNullableScore(data.score) : (existing.score !== null && existing.score !== undefined ? Number(existing.score) : null)
    const nextTranscript = data.transcript !== undefined ? cleanText(data.transcript, 5000) : String(existing.transcript || '')
    const nextNote = isTeacher && data.teacherNote !== undefined ? cleanText(data.teacherNote, 1000) : (existing.teacher_note as string | null)
    const nextReviewedAt = isTeacher && data.reviewedAt !== undefined ? cleanText(data.reviewedAt, 40) : (existing.reviewed_at as string | null)
    const nextReviewedBy = isTeacher && nextStatus === 'published' ? a.id : (existing.reviewed_by as string | null)
    const nextSyncedAt = isTeacher && typeof data._firestoreSyncedAt === 'string' && data._firestoreSyncedAt
      ? cleanText(data._firestoreSyncedAt, 40)
      : null
    const checkedAudio = data.audioUrl !== undefined
      ? validateAttemptAudioUrl(db, data.audioUrl, a)
      : { audioUrl: (existing.audio_url as string | null) || null, audioId: null }
    const nextAiEvalJson = data.aiEvaluation !== undefined
      ? (data.aiEvaluation ? JSON.stringify(data.aiEvaluation) : null)
      : ((existing.ai_evaluation_json as string | null) || null)
    const verifiedIncomingAsg = resolveVerifiedAssignmentId(db, data.assignmentId, a.id, isTeacher)
    const assignmentId = verifiedIncomingAsg ?? ((existing.assignment_id as string | null) || null)

    db.prepare(`
      UPDATE attempts
      SET transcript = ?, score = ?, status = ?, teacher_note = ?, audio_url = ?, ai_evaluation_json = ?,
          assignment_id = COALESCE(?, assignment_id), reviewed_at = ?, reviewed_by = ?, firestore_synced_at = COALESCE(?, firestore_synced_at), updated_at = ?
      WHERE id = ?
    `).run(
      nextTranscript,
      nextScore,
      nextStatus,
      nextNote,
      checkedAudio.audioUrl,
      nextAiEvalJson,
      assignmentId,
      nextReviewedAt,
      nextReviewedBy,
      nextSyncedAt,
      now,
      id,
    )
    if (checkedAudio.audioId) {
      db.prepare('UPDATE audio_recordings SET attempt_id = ? WHERE id = ?').run(id, checkedAudio.audioId)
    }
    if (isTeacher) {
      const isApproved = nextStatus === 'published' ? 1 : 0
      const teacherScore = isApproved ? nextScore : null
      db.prepare(`
        UPDATE reports
        SET status = ?, is_teacher_approved = ?, teacher_score = ?, score = COALESCE(?, score),
            teacher_note = ?, reviewed_at = ?, reviewed_by = ?,
            firestore_synced_at = COALESCE(?, firestore_synced_at), updated_at = ?
        WHERE attempt_id = ?
      `).run(nextStatus, isApproved, teacherScore, nextScore, nextNote, nextReviewedAt, nextReviewedBy, nextSyncedAt, now, id)
    }
    const saved = db.prepare('SELECT * FROM attempts WHERE id = ?').get(id) as Record<string, unknown>
    const out = mapAttemptRow(saved)
    emitDbEvent({
      collection: 'attempts',
      type: 'UPDATE',
      data: out,
      ownerId: String(saved.student_id),
      isPrivatePractice: String(saved.mode) === 'practice',
    })
    return out
  }

  const rawStudentId = cleanText(data.studentId, 128)
  if (isTeacher && (!rawStudentId || rawStudentId === a.id || !isValidStudentTarget(rawStudentId))) {
    throw httpError(403, 'TEACHER_PREVIEW', 'وضع معاينة المعلم للقراءة فقط ولا يحفظ محاولات باسم المعلم.')
  }
  const studentId = isTeacher ? rawStudentId : a.id
  const studentName = cleanText(data.studentName || a.displayName, 60) || 'طالب'
  const textId = cleanText(data.textId, 128) || 'custom'
  const title = cleanText(data.title, 120) || 'نص'
  const target = cleanText(data.target, 5000)
  const topic = cleanText(data.topic, 80)
  const level = normalizeLevel(data.level)
  const levelName = cleanText(data.levelName, 40) || LEVEL_META[level].name
  const unitId = cleanText(data.unitId, 40) || level
  const unitName = cleanText(data.unitName, 40) || levelName
  const difficulty = cleanText(data.difficulty, 40) || levelName
  const words = Math.max(0, Math.min(500, Math.round(Number(data.words ?? countArabicWords(target)) || 0)))
  const attemptMode = data.mode === 'practice' ? 'practice' : 'test'
  const transcript = cleanText(data.transcript, 5000)
  const score = clampNullableScore(data.score)
  const tip = cleanText(data.tip, 400)
  const source = cleanText(data.source, 32) || 'local'
  const status = isTeacher && (data.status === 'published' || data.status === 'draft')
    ? String(data.status)
    : 'draft'
  const teacherNote = isTeacher && data.teacherNote !== undefined ? cleanText(data.teacherNote, 1000) : null
  const reviewedAt = isTeacher && data.reviewedAt ? cleanText(data.reviewedAt, 40) : null
  const reviewedBy = isTeacher && status === 'published' ? a.id : null
  const at = cleanText(data.at, 40) || now
  const assignmentId = resolveVerifiedAssignmentId(db, data.assignmentId, a.id, isTeacher)

  const checkedAudio = validateAttemptAudioUrl(db, data.audioUrl, a)
  const audioUrl = checkedAudio.audioUrl
  const aiEvaluationJson = data.aiEvaluation ? JSON.stringify(data.aiEvaluation) : null
  const firestoreSyncedAt = isTeacher && typeof data._firestoreSyncedAt === 'string' && data._firestoreSyncedAt
    ? cleanText(data._firestoreSyncedAt, 40)
    : null

  db.prepare(`
    INSERT INTO attempts (
      id, student_id, student_name, text_id, title, target, topic, level, level_name,
      unit_id, unit_name, difficulty, words, mode, stats_json, transcript, score,
      verdict_json, letters_json, notes_json, tip, source, status, teacher_note,
      audio_url, ai_evaluation_json, firestore_synced_at, assignment_id,
      at, reviewed_at, reviewed_by, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    studentId,
    studentName,
    textId,
    title,
    target,
    topic,
    level,
    levelName,
    unitId,
    unitName,
    difficulty,
    words,
    attemptMode,
    data.stats ? JSON.stringify(data.stats) : null,
    transcript,
    score,
    data.verdict ? JSON.stringify(data.verdict) : null,
    data.letters ? JSON.stringify(data.letters) : null,
    data.notes ? JSON.stringify(data.notes) : '[]',
    tip,
    source,
    status,
    teacherNote,
    audioUrl,
    aiEvaluationJson,
    firestoreSyncedAt,
    assignmentId,
    at,
    reviewedAt,
    reviewedBy,
    a.id,
    now,
    now,
  )

  if (checkedAudio.audioId) {
    db.prepare('UPDATE audio_recordings SET attempt_id = ? WHERE id = ?').run(id, checkedAudio.audioId)
  }

  const saved = db.prepare('SELECT * FROM attempts WHERE id = ?').get(id) as Record<string, unknown>
  const out = mapAttemptRow(saved)
  emitDbEvent({
    collection: 'attempts',
    type: 'INSERT',
    data: out,
    ownerId: studentId,
    isPrivatePractice: attemptMode === 'practice',
  })
  return out
}

function writeAssignment(
  mode: 'insert' | 'upsert' | 'update',
  rawId: string | undefined,
  data: Record<string, unknown>,
  actor: ActorUser | null,
) {
  const teacher = requireTeacherActor(actor)
  const db = getDb()
  const now = new Date().toISOString()
  const id = rawId || genId('asg')
  if (!isValidId(id)) throw httpError(400, 'BAD_REQUEST', 'Invalid assignment ID')
  if (mode === 'update') throw httpError(400, 'BAD_REQUEST', 'Assignments cannot be updated in place')

  const studentId = cleanText(data.studentId, 128)
  if (!isValidStudentTarget(studentId)) {
    throw httpError(400, 'BAD_REQUEST', 'Valid individual studentId is required')
  }
  if (studentId === teacher.id) {
    throw httpError(400, 'BAD_REQUEST', 'Cannot assign student homework to teacher account ID')
  }
  const rosterCollision = db.prepare('SELECT id FROM students_roster WHERE id = ?').get(studentId) as { id: string } | undefined
  const accountExists = db.prepare('SELECT 1 FROM student_accounts WHERE user_id = ?').get(studentId)
  if (rosterCollision && !accountExists) {
    throw httpError(400, 'INVALID_STUDENT_TARGET', 'لا يمكن إسناد واجب برمز الكشف؛ استخدم معرف حساب الطالب الفعلي')
  }

  const studentName = cleanText(data.studentName, 60)
  const textId = cleanText(data.textId, 128)
  const title = cleanText(data.title, 120)
  const text = cleanText(data.text, 5000)
  if (!textId || !text) throw httpError(400, 'BAD_REQUEST', 'Assignment text is required')

  const level = normalizeLevel(data.level)
  const levelName = cleanText(data.levelName, 40) || LEVEL_META[level].name
  const words = Math.max(0, Math.round(Number(data.words ?? countArabicWords(text)) || 0))
  const topic = cleanText(data.topic, 80)
  const note = cleanText(data.note, 400)
  const at = cleanText(data.at, 40) || now

  const existing = db.prepare('SELECT id FROM assignments WHERE id = ?').get(id) as { id: string } | undefined
  if (existing && mode === 'insert') throw httpError(409, 'ALREADY_EXISTS', 'Assignment already exists')

  if (existing) {
    db.prepare(`
      UPDATE assignments
      SET student_id = ?, student_name = ?, text_id = ?, title = ?, text = ?, words = ?,
          level = ?, level_name = ?, topic = ?, note = ?, updated_at = ?
      WHERE id = ?
    `).run(studentId, studentName, textId, title, text, words, level, levelName, topic, note, now, id)
  } else {
    db.prepare(`
      INSERT INTO assignments (
        id, student_id, student_name, text_id, title, text, words, level, level_name,
        topic, note, at, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, studentId, studentName, textId, title, text, words, level, levelName, topic, note, at, teacher.id, now, now)
  }

  const saved = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id) as Record<string, unknown>
  const out = mapAssignmentRow(saved)
  emitDbEvent({ collection: 'assignments', type: existing ? 'UPDATE' : 'INSERT', data: out, ownerId: studentId })
  return out
}

function deleteRow(collection: string, id: string, actor: ActorUser | null): { deleted: boolean } {
  if (!isValidId(id)) throw httpError(400, 'BAD_REQUEST', 'Invalid ID')
  const db = getDb()

  if (TEXT_COLLECTIONS.has(collection)) {
    requireTeacherActor(actor)
    const info = db.prepare('DELETE FROM custom_texts WHERE id = ? AND collection = ?').run(id, collection)
    const deleted = info.changes > 0
    if (deleted) {
      recordSyncTombstone(db, collection, id)
      emitDbEvent({ collection, type: 'DELETE', data: { id } })
    }
    return { deleted }
  }

  if (collection === 'students') {
    requireTeacherActor(actor)
    const info = db.prepare('DELETE FROM students_roster WHERE id = ?').run(id)
    const deleted = info.changes > 0
    if (deleted) {
      recordSyncTombstone(db, collection, id)
      emitDbEvent({ collection, type: 'DELETE', data: { id } })
    }
    return { deleted }
  }

  if (collection === 'enrollments') {
    const a = requireAuth(actor)
    const existing = db.prepare('SELECT student_id FROM enrollments WHERE id = ?').get(id) as
      | { student_id: string }
      | undefined
    if (!existing) return { deleted: false }
    if (a.kind !== 'teacher' && existing.student_id !== a.id) {
      throw httpError(403, 'FORBIDDEN', 'Cannot delete another student enrollment')
    }
    const info = db.prepare('DELETE FROM enrollments WHERE id = ?').run(id)
    const deleted = info.changes > 0
    if (deleted) {
      recordSyncTombstone(db, collection, id)
      emitDbEvent({ collection, type: 'DELETE', data: { id }, ownerId: existing.student_id })
    }
    return { deleted }
  }

  if (collection === 'attempts') {
    requireTeacherActor(actor)
    const existing = db.prepare('SELECT student_id, mode FROM attempts WHERE id = ?').get(id) as
      | { student_id: string; mode: string }
      | undefined
    if (!existing) return { deleted: false }
    if (existing.mode === 'practice') {
      throw httpError(403, 'FORBIDDEN', 'التدريب الذاتي خاص بالطالب ولا يمكن للمعلم حذفه')
    }
    const info = db.prepare('DELETE FROM attempts WHERE id = ?').run(id)
    const deleted = info.changes > 0
    if (deleted) {
      recordSyncTombstone(db, collection, id)
      emitDbEvent({ collection, type: 'DELETE', data: { id }, ownerId: existing.student_id })
    }
    return { deleted }
  }

  if (collection === 'assignments') {
    requireTeacherActor(actor)
    const existing = db.prepare('SELECT student_id FROM assignments WHERE id = ?').get(id) as
      | { student_id: string }
      | undefined
    if (!existing) return { deleted: false }
    const info = db.prepare('DELETE FROM assignments WHERE id = ?').run(id)
    const deleted = info.changes > 0
    if (deleted) {
      recordSyncTombstone(db, collection, id)
      emitDbEvent({ collection, type: 'DELETE', data: { id }, ownerId: existing.student_id })
    }
    return { deleted }
  }

  throw httpError(403, 'FORBIDDEN', `Unsupported collection: ${collection}`)
}

function writeRow(
  collection: string,
  mode: 'insert' | 'upsert' | 'update',
  id: string | undefined,
  data: Record<string, unknown>,
  actor: ActorUser | null,
) {
  if (TEXT_COLLECTIONS.has(collection)) return writeText(collection, mode, id, data, actor)
  if (collection === 'students') return writeStudentRoster(mode, id, data, actor)
  if (collection === 'enrollments') return writeEnrollment(mode, id, data, actor)
  if (collection === 'attempts') return writeAttempt(mode, id, data, actor)
  if (collection === 'assignments') return writeAssignment(mode, id, data, actor)
  throw httpError(403, 'FORBIDDEN', `Unsupported collection: ${collection}`)
}

function handleGroupBy(rows: Array<Record<string, unknown>>, params: Record<string, unknown>) {
  const groupField = params.groupField
  const agg = params.agg as 'sum' | 'avg' | 'min' | 'max' | undefined
  const field = typeof params.field === 'string' ? params.field : undefined
  const tz = typeof params.tz === 'string' ? params.tz : 'UTC'
  const weekStart = typeof params.weekStart === 'number' ? params.weekStart : 1
  const order = typeof params.order === 'string' ? params.order : '-count'
  const limit = Math.max(1, Math.min(20_000, Math.floor(Number(params.limit) || 100)))
  const offset = Math.max(0, Math.floor(Number(params.offset) || 0))

  const groups = new Map<string, { key: unknown; count: number; values: unknown[] }>()
  for (const row of rows) {
    const keyVal = Array.isArray(groupField)
      ? groupField.map((t) => groupTermValue(row, t, tz, weekStart))
      : groupTermValue(row, groupField, tz, weekStart)
    if (keyVal == null || (Array.isArray(keyVal) && keyVal.some((v) => v == null))) continue
    const kStr = JSON.stringify(keyVal)
    let bucket = groups.get(kStr)
    if (!bucket) {
      bucket = { key: keyVal, count: 0, values: [] }
      groups.set(kStr, bucket)
    }
    bucket.count += 1
    if (agg && field) {
      const v = getPath(row, field)
      if (v !== undefined && v !== null) bucket.values.push(v)
    }
  }

  const result = Array.from(groups.values()).map((g) => {
    const item: { key: unknown; count: number; value?: number | string | null } = { key: g.key, count: g.count }
    if (agg && field) {
      if (!g.values.length) {
        item.value = null
      } else if (agg === 'sum' || agg === 'avg') {
        const nums = g.values.map(Number).filter(Number.isFinite)
        if (!nums.length) item.value = null
        else {
          const s = nums.reduce((a, b) => a + b, 0)
          item.value = agg === 'avg' ? s / nums.length : s
        }
      } else if (agg === 'min' || agg === 'max') {
        const allNum = g.values.every((v) => typeof v === 'number' && Number.isFinite(v))
        if (allNum) {
          const nums = g.values as number[]
          item.value = agg === 'min' ? Math.min(...nums) : Math.max(...nums)
        } else {
          const strs = g.values.map(String).sort()
          item.value = agg === 'min' ? strs[0] : strs[strs.length - 1]
        }
      }
    }
    return item
  })

  result.sort((a, b) => {
    if (order === 'count') return a.count - b.count
    if (order === '-count') return b.count - a.count
    if (order === 'value') return Number(a.value ?? 0) - Number(b.value ?? 0)
    if (order === '-value') return Number(b.value ?? 0) - Number(a.value ?? 0)
    if (order === 'key') return String(a.key).localeCompare(String(b.key))
    if (order === '-key') return String(b.key).localeCompare(String(a.key))
    return b.count - a.count
  })

  return result.slice(offset, offset + limit)
}

async function runDataAction(action: string, params: Record<string, unknown>, req: Request): Promise<unknown> {
  const actor = await resolveActor(req)
  const collection = typeof params.collection === 'string' ? params.collection : ''
  const db = getDb()
  const ip = getClientIp(req)

  switch (action) {
    case 'selectShared': {
      const all = readCollectionRows(collection, actor)
      const filtered = all.filter((r) => matchesFilters(r, params.filters as Record<string, unknown> | undefined))
      const sorted = sortRows(filtered, typeof params.order === 'string' ? params.order : undefined)
      const limit = Math.max(1, Math.min(1000, Math.floor(Number(params.limit) || 1000)))
      const offset = Math.max(0, Math.floor(Number(params.offset) || 0))
      const sliced = sorted.slice(offset, offset + limit)
      if (params.after && typeof params.after === 'object') {
        const last = sliced[sliced.length - 1]
        return {
          rows: sliced,
          nextCursor: sliced.length === limit && last ? { createdAt: last.createdAt, id: last.id } : null,
        }
      }
      return sliced
    }

    case 'getShared': {
      const id = typeof params.id === 'string' ? params.id : ''
      return getCollectionRow(collection, id, actor)
    }

    case 'insertShared': {
      const data = (params.data && typeof params.data === 'object' ? params.data : {}) as Record<string, unknown>
      const id = typeof params.id === 'string' ? params.id : undefined
      return writeRow(collection, 'insert', id, data, actor)
    }

    case 'insertManyShared': {
      const rows = Array.isArray(params.rows) ? params.rows.slice(0, 500) : []
      const idField = typeof params.idField === 'string' ? params.idField : undefined
      const inserted: Array<Record<string, unknown>> = []
      db.exec('BEGIN')
      try {
        for (const r of rows) {
          if (!r || typeof r !== 'object') continue
          const rec = r as Record<string, unknown>
          const customId = idField && typeof rec[idField] === 'string' ? String(rec[idField]) : undefined
          inserted.push(writeRow(collection, 'upsert', customId, rec, actor))
        }
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      return inserted
    }

    case 'upsertShared': {
      const data = (params.data && typeof params.data === 'object' ? params.data : {}) as Record<string, unknown>
      const id = typeof params.id === 'string' ? params.id : undefined
      if (!id) throw httpError(400, 'BAD_REQUEST', 'upsertShared requires id')
      return writeRow(collection, 'upsert', id, data, actor)
    }

    case 'updateShared': {
      const data = (params.data && typeof params.data === 'object' ? params.data : {}) as Record<string, unknown>
      const id = typeof params.id === 'string' ? params.id : undefined
      if (!id) throw httpError(400, 'BAD_REQUEST', 'updateShared requires id')
      return writeRow(collection, 'update', id, data, actor)
    }

    case 'deleteShared': {
      const id = typeof params.id === 'string' ? params.id : ''
      return deleteRow(collection, id, actor)
    }

    case 'countShared': {
      const all = readCollectionRows(collection, actor)
      const count = all.filter((r) => matchesFilters(r, params.filters as Record<string, unknown> | undefined)).length
      return { count }
    }

    case 'sumShared':
    case 'avgShared': {
      const field = typeof params.field === 'string' ? params.field : ''
      if (!field) throw httpError(400, 'BAD_REQUEST', 'field is required')
      const all = readCollectionRows(collection, actor)
      const filtered = all.filter((r) => matchesFilters(r, params.filters as Record<string, unknown> | undefined))
      const nums = filtered.map((r) => {
        const val = getPath(r, field)
        return val !== null && val !== undefined && val !== '' ? Number(val) : NaN
      }).filter(Number.isFinite)
      if (!nums.length) return { value: action === 'avgShared' ? null : 0 }
      const total = nums.reduce((a, b) => a + b, 0)
      return { value: action === 'avgShared' ? total / nums.length : total }
    }

    case 'groupByShared': {
      const all = readCollectionRows(collection, actor)
      const filtered = all.filter((r) => matchesFilters(r, params.filters as Record<string, unknown> | undefined))
      return handleGroupBy(filtered, params)
    }

    case 'searchShared': {
      const q = String(params.query || '').trim().toLowerCase()
      const all = readCollectionRows(collection, actor)
      if (!q) return all.slice(0, Math.max(1, Math.min(1000, Number(params.limit) || 100)))
      const fields = Array.isArray(params.fields) ? params.fields.map(String) : null
      const hits = all.filter((row) => {
        if (fields && fields.length) {
          return fields.some((f) => String(getPath(row, f) ?? '').toLowerCase().includes(q))
        }
        return JSON.stringify(row).toLowerCase().includes(q)
      })
      const sorted = sortRows(hits, typeof params.order === 'string' ? params.order : undefined)
      const limit = Math.max(1, Math.min(1000, Number(params.limit) || 100))
      const offset = Math.max(0, Number(params.offset) || 0)
      return sorted.slice(offset, offset + limit)
    }

    case 'setSecret': {
      requireTeacherActor(actor)
      if (collection !== 'students') throw httpError(403, 'FORBIDDEN', 'Secrets only supported on students roster')
      const id = cleanText(params.id, 128)
      const secretName = cleanText(params.secret, 40)
      const value = cleanText(params.value, 64).toUpperCase()
      if (!isValidId(id) || secretName !== 'code' || !value) {
        throw httpError(400, 'BAD_REQUEST', 'Invalid secret parameters')
      }
      const existing = db.prepare('SELECT id FROM students_roster WHERE id = ?').get(id)
      if (!existing) return { set: false }
      const hash = hashRosterCode(value)
      db.prepare(`
        UPDATE students_roster
        SET secret_code_hash = ?, secret_code_plain = ?, secret_owner_can_read = ?, updated_at = ?
        WHERE id = ?
      `).run(hash, value, params.ownerCanRead ? 1 : 0, new Date().toISOString(), id)
      return { set: true }
    }

    case 'checkSecret': {
      const a = requireAuth(actor)
      if (collection !== 'students') throw httpError(403, 'FORBIDDEN', 'Unsupported secret collection')
      const bucket = `secret:${a.id}:${ip}`
      const gate = checkRateLimit(bucket, 5, SECRET_WINDOW_MS)
      if (!gate.allowed) {
        throw httpError(429, 'SECRET_ATTEMPTS', 'Too many code attempts. Wait one minute.')
      }

      const id = typeof params.where === 'string'
        ? cleanText(params.where, 128).toUpperCase()
        : (params.where && typeof params.where === 'object' ? cleanText((params.where as Record<string, unknown>).id ?? (params.where as Record<string, unknown>).code, 128).toUpperCase() : '')
      const secretName = cleanText(params.secret, 40)
      const value = cleanText(params.value, 64).toUpperCase()

      if (!id || !isValidId(id) || secretName !== 'code' || !value) {
        const fail = recordRateLimitFailure(bucket, 5, SECRET_WINDOW_MS, SECRET_LOCK_MS)
        if (fail.locked) throw httpError(429, 'SECRET_ATTEMPTS', 'Too many code attempts. Wait one minute.')
        return null
      }

      const row = db.prepare(`
        SELECT id, grade, level, level_name, active, secret_code_hash
        FROM students_roster
        WHERE id = ?
      `).get(id) as
        | { id: string; grade: string; level: string; level_name: string; active: number; secret_code_hash: string | null }
        | undefined

      if (!row || Number(row.active) === 0 || !row.secret_code_hash || !verifyRosterCode(value, row.secret_code_hash)) {
        const fail = recordRateLimitFailure(bucket, 5, SECRET_WINDOW_MS, SECRET_LOCK_MS)
        if (fail.locked) throw httpError(429, 'SECRET_ATTEMPTS', 'Too many code attempts. Wait one minute.')
        return null
      }

      clearRateLimit(bucket)
      return {
        id: row.id,
        grade: row.grade,
        level: row.level,
        levelName: row.level_name,
      }
    }

    case 'readSecret': {
      requireTeacherActor(actor)
      if (collection !== 'students') throw httpError(403, 'FORBIDDEN', 'Unsupported secret collection')
      const id = cleanText(params.id, 128)
      const row = db.prepare('SELECT secret_code_plain, secret_owner_can_read FROM students_roster WHERE id = ?').get(id) as
        | { secret_code_plain: string | null; secret_owner_can_read: number }
        | undefined
      if (!row || Number(row.secret_owner_can_read) !== 1) return { value: null }
      return { value: row.secret_code_plain || null }
    }

    case 'clearSecret': {
      requireTeacherActor(actor)
      if (collection !== 'students') throw httpError(403, 'FORBIDDEN', 'Unsupported secret collection')
      const id = cleanText(params.id, 128)
      const info = db.prepare('UPDATE students_roster SET secret_code_hash = NULL, secret_code_plain = NULL WHERE id = ?').run(id)
      return { cleared: info.changes > 0 }
    }

    case 'batch': {
      const ops = Array.isArray(params.ops) ? params.ops.slice(0, 20) : []
      const results: unknown[] = []
      db.exec('BEGIN')
      try {
        for (let i = 0; i < ops.length; i += 1) {
          const op = ops[i] as Record<string, unknown>
          try {
            const subAction = String(op.action || '')
            if (!['insertShared', 'upsertShared', 'updateShared', 'deleteShared'].includes(subAction)) {
              throw httpError(400, 'BAD_ACTION', `Unsupported batch action: ${subAction}`)
            }
            results.push(await runDataAction(subAction, op, req))
          } catch (err) {
            const e = err as Error & { status?: number; code?: string }
            throw httpError(e.status || 400, e.code || 'BATCH_FAILED', e.message, { index: i })
          }
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return { results }
    }

    default:
      throw httpError(400, 'BAD_ACTION', `Unsupported data action: ${action}`)
  }
}

export function createDataRouter(): Router {
  const router = Router()

  router.get('/health', (_req: Request, res: Response) => {
    getDb()
    res.json({ ok: true, service: 'faheem-api', timestamp: new Date().toISOString() })
  })

  router.get('/texts', async (req: Request, res: Response) => {
    try {
      const actor = await resolveActor(req)
      const easy = readCollectionRows('texts_easy', actor)
      const medium = readCollectionRows('texts_medium', actor)
      const hard = readCollectionRows('texts_hard', actor)
      res.json({ texts: [...easy, ...medium, ...hard] })
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      res.status(e.status || 500).json({ error: e.message || 'Server error', code: e.code || 'INTERNAL' })
    }
  })

  router.get('/stats/progress', requireActor, async (req: Request, res: Response) => {
    const actor = (req as Request & { actor: ActorUser }).actor
    if (actor.kind !== 'student') {
      res.json({ count: 0, ratedCount: 0, avg: 0, best: 0, published: 0 })
      return
    }
    const db = getDb()
    const rows = db
      .prepare('SELECT level_name, score, status, at FROM attempts WHERE student_id = ? ORDER BY created_at DESC')
      .all(actor.id) as Array<{ level_name: string; score: number | null; status: string; at: string }>

    const count = rows.length
    const rated = rows.filter((r) => r.score !== null && r.score !== undefined && Number.isFinite(Number(r.score)))
    const avg = rated.length ? rated.reduce((s, r) => s + Number(r.score), 0) / rated.length : 0
    const best = rated.length ? Math.max(...rated.map((r) => Number(r.score))) : 0
    const published = rows.filter((r) => r.status === 'published').length
    res.json({ count, ratedCount: rated.length, avg: Math.round(avg), best, published })
  })

  router.get('/stats/teacher', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    const actor = await resolveActor(req)
    if (!actor) {
      sendAuthRequired(req, res, 'Authentication required')
      return
    }
    if (actor.kind !== 'teacher') {
      res.status(403).json({ error: 'Teacher authorization required', code: 'FORBIDDEN' })
      return
    }
    const db = getDb()
    const agg = db.prepare("SELECT COUNT(*) as count, AVG(score) as avg FROM attempts WHERE score IS NOT NULL AND mode != 'practice'").get() as { count: number; avg: number | null }
    const totalRow = db.prepare("SELECT COUNT(*) as total FROM attempts WHERE mode != 'practice'").get() as { total: number }
    const pend = db.prepare("SELECT COUNT(*) as pending FROM attempts WHERE status = 'draft' AND mode != 'practice'").get() as { pending: number }
    res.json({ count: totalRow?.total || 0, ratedCount: agg?.count || 0, avg: Math.round(agg?.avg || 0), pending: pend?.pending || 0 })
  })

  router.post('/enrollments/join-code', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    try {
      const actor = requireAuth(await resolveActor(req))
      if (actor.kind === 'teacher') {
        throw httpError(403, 'TEACHER_PREVIEW', 'Teacher account cannot join as a student')
      }
      const code = cleanText(req.body?.code, 16).toUpperCase()
      const matched = await runDataAction('checkSecret', {
        collection: 'students',
        where: code,
        secret: 'code',
        value: code,
      }, req) as { id: string; grade: string; level: string; levelName: string } | null

      if (!matched) {
        const pending = await runDataAction('upsertShared', {
          collection: 'enrollments',
          id: `stu:${actor.id}`,
          data: { code, status: 'pending' },
        }, req)
        res.json({ status: 'pending', enrollment: pending })
        return
      }

      const linked = await runDataAction('upsertShared', {
        collection: 'enrollments',
        id: `stu:${actor.id}`,
        data: {
          rosterId: matched.id,
          code,
          status: 'linked',
          studentGrade: matched.grade,
        },
      }, req)
      res.json({ status: 'linked', student: matched, enrollment: linked })
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      res.status(e.status || 500).json({ error: e.message || 'Server error', code: e.code || 'INTERNAL' })
    }
  })

  router.post('/data', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const action = typeof body.action === 'string' ? body.action : ''
    if (!action) {
      res.status(400).json({ error: 'Action is required', code: 'BAD_REQUEST' })
      return
    }
    try {
      const result = await runDataAction(action, body, req)
      res.json(result)
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string; extra?: Record<string, unknown> }
      if (e.status === 401 && hasRequestAuthCredentials(req)) {
        res.setHeader('X-Faheem-Code', 'SESSION_ENDED')
      }
      res.status(e.status || 500).json({
        error: e.message || 'Server error',
        code: e.code || 'INTERNAL',
        ...(e.extra || {}),
      })
    }
  })

  router.get('/sync/local-snapshot', requireTeacher, async (req: Request, res: Response) => {
    try {
      const actor = (req as Request & { actor: ActorUser }).actor
      const db = getDb()
      const tombRows = db.prepare('SELECT collection, doc_id FROM sync_tombstones').all() as Array<{
        collection: string
        doc_id: string
      }>
      const deletedIds: Record<string, string[]> = {}
      for (const r of tombRows) {
        if (!deletedIds[r.collection]) deletedIds[r.collection] = []
        deletedIds[r.collection].push(r.doc_id)
      }
      res.json({
        texts_easy: readCollectionRows('texts_easy', actor),
        texts_medium: readCollectionRows('texts_medium', actor),
        texts_hard: readCollectionRows('texts_hard', actor),
        students: readCollectionRows('students', actor),
        enrollments: readCollectionRows('enrollments', actor),
        attempts: readCollectionRows('attempts', actor),
        assignments: readCollectionRows('assignments', actor),
        deletedIds,
      })
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      res.status(e.status || 500).json({ error: e.message || 'Snapshot failed', code: e.code || 'INTERNAL' })
    }
  })

  router.post('/sync/cache', requireTeacher, async (req: Request, res: Response) => {
    const actor = (req as Request & { actor: ActorUser }).actor
    const collections = (req.body?.collections && typeof req.body.collections === 'object'
      ? req.body.collections
      : {}) as Record<string, unknown>
    const db = getDb()
    const synced: Record<string, number> = {}
    const nowIso = new Date().toISOString()

    db.exec('BEGIN')
    try {
      for (const col of ['texts_easy', 'texts_medium', 'texts_hard']) {
        const list = Array.isArray(collections[col]) ? (collections[col] as Array<Record<string, unknown>>) : []
        let count = 0
        for (const doc of list) {
          const id = cleanText(doc?.id, 128)
          if (!id || !isValidId(id)) continue
          const text = cleanText(doc.text, 5000)
          if (!text) continue
          const level = collectionToLevel(col) as LevelId
          const meta = LEVEL_META[level]
          const words = Math.max(meta.min, Math.min(meta.max, Math.round(Number(doc.words ?? countArabicWords(text)) || meta.min)))
          const title = cleanText(doc.title, 120) || text.slice(0, 24) || 'نص'
          const topic = cleanText(doc.topic, 80) || 'عام'
          const tip = cleanText(doc.tip, 400)
          const active = doc.active !== false ? 1 : 0
          const createdAt = cleanText(doc.createdAt, 40) || nowIso
          const updatedAt = cleanText(doc.updatedAt, 40) || createdAt
          const createdBy = cleanText(doc._createdBy ?? doc.createdBy, 128) || actor.id

          const existing = db.prepare('SELECT updated_at FROM custom_texts WHERE id = ? AND collection = ?').get(id, col) as { updated_at: string } | undefined
          if (!existing) {
            db.prepare(`
              INSERT INTO custom_texts (id, collection, title, text, level, level_name, topic, tip, words, active, created_by, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(id, col, title, text, meta.id, meta.name, topic, tip, words, active, createdBy, createdAt, updatedAt)
            count += 1
          } else if (updatedAt > String(existing.updated_at || '')) {
            db.prepare(`
              UPDATE custom_texts SET title = ?, text = ?, level = ?, level_name = ?, topic = ?, tip = ?, words = ?, active = ?, updated_at = ?
              WHERE id = ? AND collection = ?
            `).run(title, text, meta.id, meta.name, topic, tip, words, active, updatedAt, id, col)
            count += 1
          }
        }
        synced[col] = count
      }

      const students = Array.isArray(collections.students) ? (collections.students as Array<Record<string, unknown>>) : []
      let stuCount = 0
      for (const doc of students) {
        const id = cleanText(doc?.id, 128)
        if (!id || !isValidId(id)) continue
        const name = cleanText(doc.name, 60)
        if (!name) continue
        const grade = cleanText(doc.grade, 40) || 'الصف الأول'
        const level = normalizeLevel(doc.level)
        const levelName = LEVEL_META[level].name
        const note = cleanText(doc.note, 200)
        const phone = cleanDigits(doc.phone, 16)
        const active = doc.active !== false ? 1 : 0
        const handle = doc.handle ? cleanText(doc.handle, 30) : null
        const accountId = doc.accountId ? cleanText(doc.accountId, 128) : null
        const rawCode = doc.code ? cleanText(doc.code, 16).toUpperCase() : (/^[A-Z0-9]{6,8}$/.test(id) ? id : '')
        const codePlain = rawCode || null
        const codeHash = codePlain ? hashRosterCode(codePlain) : null
        const createdAt = cleanText(doc.createdAt, 40) || nowIso
        const updatedAt = cleanText(doc.updatedAt, 40) || createdAt
        const at = cleanText(doc.at, 40) || createdAt
        const createdBy = cleanText(doc._createdBy ?? doc.createdBy, 128) || actor.id

        const existing = db.prepare('SELECT updated_at, secret_code_hash, secret_code_plain FROM students_roster WHERE id = ?').get(id) as
          | { updated_at: string; secret_code_hash: string | null; secret_code_plain: string | null }
          | undefined
        if (!existing) {
          db.prepare(`
            INSERT INTO students_roster (
              id, name, grade, level, level_name, note, phone, active, handle, account_id,
              secret_code_hash, secret_code_plain, secret_owner_can_read, created_by, at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
          `).run(id, name, grade, level, levelName, note, phone, active, handle, accountId, codeHash, codePlain, createdBy, at, createdAt, updatedAt)
          stuCount += 1
        } else if (updatedAt > String(existing.updated_at || '')) {
          db.prepare(`
            UPDATE students_roster
            SET name = ?, grade = ?, level = ?, level_name = ?, note = ?, phone = ?, active = ?, handle = ?, account_id = ?,
                secret_code_hash = COALESCE(?, secret_code_hash), secret_code_plain = COALESCE(?, secret_code_plain), updated_at = ?
            WHERE id = ?
          `).run(name, grade, level, levelName, note, phone, active, handle, accountId, codeHash, codePlain, updatedAt, id)
          stuCount += 1
        }
      }
      synced.students = stuCount

      const enrollments = Array.isArray(collections.enrollments) ? (collections.enrollments as Array<Record<string, unknown>>) : []
      let enrCount = 0
      for (const doc of enrollments) {
        let id = cleanText(doc?.id, 128)
        const studentId = cleanText(doc?.studentId, 128)
        if (!id || !studentId || !isValidStudentTarget(studentId) || studentId === actor.id) continue
        if (id === `stu_${studentId.replace(/[^a-zA-Z0-9_-]/g, '_')}`) {
          id = `stu:${studentId}`
        }
        if (!isValidId(id)) continue
        if (hasSyncTombstone(db, 'enrollments', id)) continue
        const status = ['requested', 'pending', 'linked'].includes(String(doc.status)) ? String(doc.status) : 'requested'
        const studentName = cleanText(doc.studentName, 60) || 'طالب'
        const studentGrade = cleanText(doc.studentGrade, 40)
        const studentAccount = cleanText(doc.studentAccount, 120)
        const phone = cleanDigits(doc.phone, 16)
        const rosterId = doc.rosterId ? cleanText(doc.rosterId, 128) : null
        const code = doc.code ? cleanText(doc.code, 16).toUpperCase() : null
        const linkedBy = doc.linkedBy ? cleanText(doc.linkedBy, 40) : null
        const requestedAt = doc.requestedAt ? cleanText(doc.requestedAt, 40) : null
        const approvedAt = doc.approvedAt ? cleanText(doc.approvedAt, 40) : null
        const createdAt = cleanText(doc.createdAt, 40) || nowIso
        const updatedAt = cleanText(doc.updatedAt, 40) || createdAt
        const at = cleanText(doc.at, 40) || createdAt
        const createdBy = cleanText(doc._createdBy ?? doc.createdBy, 128) || actor.id

        const existing = db.prepare('SELECT updated_at FROM enrollments WHERE id = ?').get(id) as { updated_at: string } | undefined
        if (!existing) {
          db.prepare(`
            INSERT INTO enrollments (
              id, roster_id, code, status, student_id, student_name, student_grade, student_account,
              phone, linked_by, requested_at, approved_at, at, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(id, rosterId, code, status, studentId, studentName, studentGrade, studentAccount, phone, linkedBy, requestedAt, approvedAt, at, createdBy, createdAt, updatedAt)
          enrCount += 1
        } else if (updatedAt > String(existing.updated_at || '')) {
          db.prepare(`
            UPDATE enrollments
            SET roster_id = ?, code = ?, status = ?, student_name = ?, student_grade = ?, student_account = ?,
                phone = ?, linked_by = ?, requested_at = COALESCE(?, requested_at), approved_at = COALESCE(?, approved_at), updated_at = ?
            WHERE id = ?
          `).run(rosterId, code, status, studentName, studentGrade, studentAccount, phone, linkedBy, requestedAt, approvedAt, updatedAt, id)
          enrCount += 1
        }
      }
      synced.enrollments = enrCount

      const attempts = Array.isArray(collections.attempts) ? (collections.attempts as Array<Record<string, unknown>>) : []
      let attCount = 0
      for (const doc of attempts) {
        const id = cleanText(doc?.id, 128)
        const studentId = cleanText(doc?.studentId, 128)
        if (!id || !isValidId(id) || !studentId || !isValidStudentTarget(studentId) || studentId === actor.id) continue
        const studentName = cleanText(doc.studentName, 60) || 'طالب'
        const textId = cleanText(doc.textId, 128) || 'custom'
        const title = cleanText(doc.title, 120) || 'نص'
        const target = cleanText(doc.target, 5000) || title
        const topic = cleanText(doc.topic, 80)
        const level = normalizeLevel(doc.level)
        const levelName = cleanText(doc.levelName, 40) || LEVEL_META[level].name
        const unitId = cleanText(doc.unitId, 40) || level
        const unitName = cleanText(doc.unitName, 40) || levelName
        const difficulty = cleanText(doc.difficulty, 40) || levelName
        const words = Math.max(0, Math.min(500, Math.round(Number(doc.words ?? countArabicWords(target)) || 0)))
        const mode = doc.mode === 'practice' ? 'practice' : 'test'
        if (mode === 'practice') continue
        const transcript = cleanText(doc.transcript, 5000)
        const score = clampNullableScore(doc.score)
        const tip = cleanText(doc.tip, 400)
        const source = cleanText(doc.source, 32) || 'local'
        const status = doc.status === 'published' ? 'published' : 'draft'
        const teacherNote = doc.teacherNote != null ? cleanText(doc.teacherNote, 1000) : null
        const audioUrl = doc.audioUrl ? cleanText(doc.audioUrl, 256) : null
        const reviewedAt = doc.reviewedAt ? cleanText(doc.reviewedAt, 40) : null
        const reviewedBy = doc.reviewedBy ? cleanText(doc.reviewedBy, 128) : null
        const rawAssignmentId = typeof doc.assignmentId === 'string' ? cleanText(doc.assignmentId, 128) : ''
        const assignmentId = rawAssignmentId && isValidId(rawAssignmentId) ? rawAssignmentId : null
        const createdAt = cleanText(doc.createdAt, 40) || nowIso
        const updatedAt = cleanText(doc.updatedAt, 40) || createdAt
        const at = cleanText(doc.at, 40) || createdAt
        const createdBy = cleanText(doc._createdBy ?? doc.createdBy, 128) || studentId
        const firestoreSyncedAt = cleanText(doc.syncedAt ?? updatedAt, 40) || updatedAt || nowIso

        const existing = db.prepare('SELECT updated_at, firestore_synced_at, assignment_id FROM attempts WHERE id = ?').get(id) as
          | { updated_at: string; firestore_synced_at: string | null; assignment_id: string | null }
          | undefined
        if (!existing) {
          db.prepare(`
            INSERT INTO attempts (
              id, student_id, student_name, text_id, title, target, topic, level, level_name,
              unit_id, unit_name, difficulty, words, mode, stats_json, transcript, score,
              verdict_json, letters_json, notes_json, tip, source, status, teacher_note,
              audio_url, ai_evaluation_json, firestore_synced_at, assignment_id, at, reviewed_at, reviewed_by, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            id, studentId, studentName, textId, title, target, topic, level, levelName,
            unitId, unitName, difficulty, words, mode,
            doc.stats ? JSON.stringify(doc.stats) : null,
            transcript, score,
            doc.verdict ? JSON.stringify(doc.verdict) : null,
            doc.letters ? JSON.stringify(doc.letters) : null,
            doc.notes ? JSON.stringify(doc.notes) : '[]',
            tip, source, status, teacherNote, audioUrl, firestoreSyncedAt, assignmentId, at, reviewedAt, reviewedBy, createdBy, createdAt, updatedAt,
          )
          attCount += 1
        } else if (updatedAt > String(existing.updated_at || '')) {
          db.prepare(`
            UPDATE attempts
            SET status = ?, teacher_note = ?, score = ?, assignment_id = COALESCE(?, assignment_id),
                reviewed_at = COALESCE(?, reviewed_at), reviewed_by = COALESCE(?, reviewed_by),
                firestore_synced_at = COALESCE(firestore_synced_at, ?), updated_at = ?
            WHERE id = ?
          `).run(status, teacherNote, score, assignmentId, reviewedAt, reviewedBy, firestoreSyncedAt, updatedAt, id)
          attCount += 1
        } else if (!existing.firestore_synced_at || (!existing.assignment_id && assignmentId)) {
          db.prepare(`
            UPDATE attempts
            SET firestore_synced_at = COALESCE(firestore_synced_at, ?),
                assignment_id = COALESCE(assignment_id, ?)
            WHERE id = ?
          `).run(firestoreSyncedAt, assignmentId, id)
          attCount += 1
        }
      }
      synced.attempts = attCount

      const assignments = Array.isArray(collections.assignments) ? (collections.assignments as Array<Record<string, unknown>>) : []
      let asgCount = 0
      for (const doc of assignments) {
        const id = cleanText(doc?.id, 128)
        const studentId = cleanText(doc?.studentId, 128)
        const textId = cleanText(doc?.textId, 128)
        const text = cleanText(doc?.text, 5000)
        if (!id || !isValidId(id) || !isValidStudentTarget(studentId) || studentId === actor.id || !textId || !text) continue
        const studentName = cleanText(doc.studentName, 60)
        const title = cleanText(doc.title, 120) || 'نص'
        const level = normalizeLevel(doc.level)
        const levelName = cleanText(doc.levelName, 40) || LEVEL_META[level].name
        const words = Math.max(0, Math.round(Number(doc.words ?? countArabicWords(text)) || 0))
        const topic = cleanText(doc.topic, 80)
        const note = cleanText(doc.note, 400)
        const createdAt = cleanText(doc.createdAt, 40) || nowIso
        const updatedAt = cleanText(doc.updatedAt, 40) || createdAt
        const at = cleanText(doc.at, 40) || createdAt
        const createdBy = cleanText(doc._createdBy ?? doc.createdBy, 128) || actor.id

        const existing = db.prepare('SELECT updated_at FROM assignments WHERE id = ?').get(id) as { updated_at: string } | undefined
        if (!existing) {
          db.prepare(`
            INSERT INTO assignments (
              id, student_id, student_name, text_id, title, text, words, level, level_name,
              topic, note, at, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(id, studentId, studentName, textId, title, text, words, level, levelName, topic, note, at, createdBy, createdAt, updatedAt)
          asgCount += 1
        } else if (updatedAt > String(existing.updated_at || '')) {
          db.prepare(`
            UPDATE assignments SET note = ?, student_name = ?, title = ?, text = ?, words = ?, level = ?, level_name = ?, topic = ?, updated_at = ?
            WHERE id = ?
          `).run(note, studentName, title, text, words, level, levelName, topic, updatedAt, id)
          asgCount += 1
        }
      }
      synced.assignments = asgCount

      db.exec('COMMIT')
      res.json({ ok: true, synced })
    } catch (err) {
      db.exec('ROLLBACK')
      const e = err as { status?: number; code?: string; message?: string }
      res.status(e.status || 500).json({ error: e.message || 'Cache sync failed', code: e.code || 'INTERNAL' })
    }
  })

  return router
}
