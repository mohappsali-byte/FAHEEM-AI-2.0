import crypto from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { getDb } from '../db.js'
import { resolveActor, checkCsrfIfCookieAuth, hasRequestAuthCredentials, type ActorUser } from '../auth.js'
import { emitDbEvent } from '../events.js'
import {
  LEVEL_META,
  cleanText,
  clampNullableScore,
  isValidId,
  normalizeLevel,
} from '../validation.js'
import { generateReadingReportPdf, type PdfHistoryPoint, type PdfReportRecord } from '../services/reportPdf.js'

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function httpError(status: number, code: string, message: string) {
  const err = new Error(message) as Error & { status: number; code: string }
  err.status = status
  err.code = code
  return err
}

function resolveStudentGrade(db: ReturnType<typeof getDb>, studentId: string, providedGrade: unknown): string {
  const direct = cleanText(providedGrade, 40)
  if (direct) return direct
  const roster = db.prepare('SELECT grade FROM students_roster WHERE account_id = ? OR id = ? LIMIT 1').get(studentId, studentId) as
    | { grade?: string }
    | undefined
  if (roster?.grade) return cleanText(roster.grade, 40)
  const enr = db.prepare('SELECT student_grade FROM enrollments WHERE student_id = ? LIMIT 1').get(studentId) as
    | { student_grade?: string }
    | undefined
  if (enr?.student_grade) return cleanText(enr.student_grade, 40)
  return ''
}

export function mapReportRow(row: Record<string, unknown>): PdfReportRecord & {
  tashkeelVerification: unknown
  scoreBreakdown: unknown
  acousticMetrics: unknown
  timelineErrors: unknown[]
  letters: unknown[] | null
  audioUrl: string | null
  syncState: string
  firestoreSyncedAt: string | null
  reviewedBy: string | null
  updatedAt: string
} {
  return {
    id: String(row.id),
    attemptId: String(row.attempt_id),
    reportNumber: String(row.report_number),
    studentId: String(row.student_id),
    studentName: String(row.student_name || 'طالب'),
    grade: String(row.grade || ''),
    textId: String(row.text_id || 'custom'),
    title: String(row.title || 'نص'),
    target: String(row.target || ''),
    transcript: String(row.transcript || ''),
    level: String(row.level || 'easy'),
    levelName: String(row.level_name || 'سهل'),
    mode: String(row.mode || 'test') === 'practice' ? 'practice' : 'test',
    assignmentId: row.assignment_id ? String(row.assignment_id) : null,
    score: row.score !== null && row.score !== undefined ? Number(row.score) : null,
    autoScore: row.auto_score !== null && row.auto_score !== undefined ? Number(row.auto_score) : null,
    teacherScore: row.teacher_score !== null && row.teacher_score !== undefined ? Number(row.teacher_score) : null,
    teacherNote: row.teacher_note != null ? String(row.teacher_note) : null,
    status: String(row.status || 'draft') === 'published' ? 'published' : 'draft',
    isTeacherApproved: Number(row.is_teacher_approved) === 1 || String(row.status) === 'published',
    durationSec: row.duration_sec !== null && row.duration_sec !== undefined ? Number(row.duration_sec) : null,
    wcpm: row.wcpm !== null && row.wcpm !== undefined ? Number(row.wcpm) : null,
    hasTranscript: Number(row.has_transcript) === 1,
    transcriptSource: row.transcript_source ? String(row.transcript_source) : null,
    audioAnalyzed: Number(row.audio_analyzed) === 1,
    subScores: parseJsonSafe(row.sub_scores_json as string | null, null),
    errorStats: parseJsonSafe(row.error_stats_json as string | null, null),
    ops: parseJsonSafe(row.ops_json as string | null, null),
    letters: parseJsonSafe(row.letters_json as string | null, null),
    phoneticConfusions: parseJsonSafe(row.phonetic_confusions_json as string | null, []),
    maddIssues: parseJsonSafe(row.madd_issues_json as string | null, []),
    timelineErrors: parseJsonSafe(row.timeline_errors_json as string | null, []),
    notes: parseJsonSafe(row.notes_json as string | null, []),
    tip: String(row.tip || ''),
    remedialExercises: parseJsonSafe(row.remedial_exercises_json as string | null, []),
    tashkeelVerification: parseJsonSafe(row.tashkeel_verification_json as string | null, null),
    scoreBreakdown: parseJsonSafe(row.score_breakdown_json as string | null, null),
    acousticMetrics: parseJsonSafe(row.acoustic_metrics_json as string | null, null),
    audioUrl: row.audio_url ? String(row.audio_url) : null,
    previousReportId: row.previous_report_id ? String(row.previous_report_id) : null,
    previousScore: row.previous_score !== null && row.previous_score !== undefined ? Number(row.previous_score) : null,
    deltaScore: row.delta_score !== null && row.delta_score !== undefined ? Number(row.delta_score) : null,
    syncState: String(row.sync_state || 'saved_server'),
    firestoreSyncedAt: row.firestore_synced_at ? String(row.firestore_synced_at) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    at: String(row.at || row.created_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function getScopedReportOrThrow(idOrAttemptId: string, actor: ActorUser): Record<string, unknown> {
  if (!isValidId(idOrAttemptId)) {
    throw httpError(400, 'BAD_REQUEST', 'معرف التقرير غير صالح')
  }
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM reports WHERE id = ? OR attempt_id = ? LIMIT 1')
    .get(idOrAttemptId, idOrAttemptId) as Record<string, unknown> | undefined
  if (!row) {
    throw httpError(404, 'NOT_FOUND', 'التقرير غير موجود')
  }
  if (actor.kind === 'teacher') {
    if (String(row.mode || 'test') === 'practice') {
      throw httpError(403, 'FORBIDDEN', 'تقارير التدريب الذاتي خاصة بالطالب ولا يمكن للمعلم الاطلاع عليها')
    }
  } else if (String(row.student_id) !== actor.id) {
    throw httpError(403, 'FORBIDDEN', 'غير مصرح لك بالوصول إلى تقرير طالب آخر')
  }
  return row
}

function readStudentHistory(studentId: string, actor: ActorUser): PdfHistoryPoint[] {
  const db = getDb()
  const rows = (
    actor.kind === 'teacher'
      ? db
          .prepare(`
            SELECT id, report_number, title, score, mode, at, created_at
            FROM reports
            WHERE student_id = ? AND mode != 'practice'
            ORDER BY created_at DESC
            LIMIT 8
          `)
          .all(studentId)
      : db
          .prepare(`
            SELECT id, report_number, title, score, mode, at, created_at
            FROM reports
            WHERE student_id = ?
            ORDER BY created_at DESC
            LIMIT 8
          `)
          .all(studentId)
  ) as Array<Record<string, unknown>>

  return rows.reverse().map((r) => ({
    id: String(r.id),
    reportNumber: String(r.report_number),
    title: String(r.title || ''),
    score: r.score !== null && r.score !== undefined ? Number(r.score) : null,
    mode: String(r.mode || 'test'),
    at: String(r.at || r.created_at),
  }))
}

function safeDownloadFilename(studentName: string, isoDate: string, reportNumber: string): {
  ascii: string
  utf8: string
} {
  const datePart = String(isoDate || new Date().toISOString()).slice(0, 10)
  const cleanName = cleanText(studentName, 40)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
  const utf8 = `تقرير_فهيم_${cleanName || 'طالب'}_${datePart}.pdf`
  const ascii = `faheem-report-${reportNumber}-${datePart}.pdf`.replace(/[^A-Za-z0-9._-]/g, '_')
  return { ascii, utf8 }
}

export function createReportsRouter(): Router {
  const router = Router()

  router.post('/reports', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    try {
      const actor = await resolveActor(req)
      if (!actor) throw httpError(401, 'AUTH_REQUIRED', 'يجب تسجيل الدخول أولاً')
      if (actor.kind === 'teacher') {
        throw httpError(403, 'TEACHER_PREVIEW', 'حساب المعلم للمعاينة والمراجعة ولا ينشئ تقارير قراءة كطالب.')
      }

      const body = (req.body || {}) as Record<string, unknown>
      if (body.studentId !== undefined && String(body.studentId) !== actor.id) {
        throw httpError(403, 'FORBIDDEN', 'لا يمكن حفظ تقرير لحساب طالب آخر')
      }

      const rawAttemptId = cleanText(body.attemptId, 128)
      if (!rawAttemptId || !isValidId(rawAttemptId)) {
        throw httpError(400, 'BAD_REQUEST', 'معرف المحاولة (attemptId) مطلوب وصالح')
      }

      const db = getDb()
      // Idempotent deduplication by attempt_id
      const existing = db.prepare('SELECT * FROM reports WHERE attempt_id = ? LIMIT 1').get(rawAttemptId) as
        | Record<string, unknown>
        | undefined
      if (existing) {
        if (String(existing.student_id) !== actor.id) {
          throw httpError(403, 'FORBIDDEN', 'لا يمكن الوصول إلى تقرير مرتبط بطالب آخر')
        }
        res.status(200).json({ ok: true, report: mapReportRow(existing), deduplicated: true })
        return
      }

      const mode: 'practice' | 'test' = body.mode === 'practice' ? 'practice' : 'test'
      const studentName = cleanText(body.studentName || actor.displayName, 60) || 'طالب'
      const grade = resolveStudentGrade(db, actor.id, body.grade)
      const textId = cleanText(body.textId, 128) || 'custom'
      const title = cleanText(body.title, 120) || 'نص قرائي'
      const target = cleanText(body.target, 5000)
      if (!target) throw httpError(400, 'BAD_REQUEST', 'النص المقروء مطلوب لحفظ التقرير')
      const transcript = cleanText(body.transcript, 5000)
      const level = normalizeLevel(body.level)
      const levelName = cleanText(body.levelName, 40) || LEVEL_META[level].name

      let assignmentId: string | null = null
      if (body.assignmentId) {
        const cleanAsg = cleanText(body.assignmentId, 128)
        if (!isValidId(cleanAsg)) throw httpError(400, 'BAD_REQUEST', 'معرف الواجب غير صالح')
        const asgRow = db.prepare('SELECT student_id FROM assignments WHERE id = ?').get(cleanAsg) as
          | { student_id: string }
          | undefined
        if (!asgRow) throw httpError(404, 'ASSIGNMENT_NOT_FOUND', 'الواجب المحدد غير موجود')
        if (asgRow.student_id !== actor.id) throw httpError(403, 'FORBIDDEN', 'الواجب لا يخص هذا الطالب')
        assignmentId = cleanAsg
      }

      let audioUrl: string | null = null
      if (body.audioUrl) {
        const cleanAudio = cleanText(body.audioUrl, 256)
        const m = cleanAudio.match(/^\/api\/audio\/(aud_[a-f0-9]{16,64})$/)
        if (!m) throw httpError(400, 'INVALID_AUDIO_URL', 'رابط الصوت غير صالح')
        const rec = db.prepare('SELECT student_id FROM audio_recordings WHERE id = ?').get(m[1]) as
          | { student_id: string }
          | undefined
        if (!rec) throw httpError(404, 'NOT_FOUND', 'التسجيل الصوتي غير موجود')
        if (rec.student_id !== actor.id) throw httpError(403, 'FORBIDDEN', 'التسجيل الصوتي يخص طالباً آخر')
        audioUrl = cleanAudio
      }

      const now = new Date().toISOString()
      const at = cleanText(body.at, 40) || now
      const score = clampNullableScore(body.score)
      const autoScore = body.autoScore !== undefined ? clampNullableScore(body.autoScore) : score
      const hasTranscript = Boolean(body.hasTranscript ?? transcript.length > 0)
      if (score === null && !hasTranscript) {
        throw httpError(
          422,
          'INCOMPLETE_ANALYSIS',
          'لا يمكن حفظ التقرير وإرساله قبل اكتمال التحليل الصوتي واستخراج النتيجة.',
        )
      }
      const durationSec =
        body.durationSec !== null && body.durationSec !== undefined && Number.isFinite(Number(body.durationSec))
          ? Number(Number(body.durationSec).toFixed(1))
          : null
      const wcpm =
        body.wcpm !== null && body.wcpm !== undefined && Number.isFinite(Number(body.wcpm))
          ? Math.max(0, Math.round(Number(body.wcpm)))
          : null
      const transcriptSource = body.transcriptSource ? cleanText(body.transcriptSource, 48) : null
      const audioAnalyzed = Boolean(body.audioAnalyzed)
      const tip = cleanText(body.tip, 400)

      // Compute delta strictly within the same privacy boundary (test vs test, practice vs all student's prior)
      const prevRow = (
        mode === 'test'
          ? db
              .prepare(`
                SELECT id, score FROM reports
                WHERE student_id = ? AND mode = 'test' AND score IS NOT NULL
                ORDER BY created_at DESC LIMIT 1
              `)
              .get(actor.id)
          : db
              .prepare(`
                SELECT id, score FROM reports
                WHERE student_id = ? AND score IS NOT NULL
                ORDER BY created_at DESC LIMIT 1
              `)
              .get(actor.id)
      ) as { id: string; score: number } | undefined

      const previousReportId = prevRow ? String(prevRow.id) : null
      const previousScore = prevRow ? Number(prevRow.score) : null
      const deltaScore = score !== null && previousScore !== null ? score - previousScore : null

      // If linked test attempt already exists and was published by a teacher, carry status cleanly
      let status: 'draft' | 'published' = 'draft'
      let isTeacherApproved = 0
      let teacherScore: number | null = null
      let teacherNote: string | null = null
      let reviewedAt: string | null = null
      let reviewedBy: string | null = null

      if (mode === 'test') {
        const attRow = db.prepare('SELECT status, score, teacher_note, reviewed_at, reviewed_by FROM attempts WHERE id = ?').get(rawAttemptId) as
          | { status: string; score: number | null; teacher_note: string | null; reviewed_at: string | null; reviewed_by: string | null }
          | undefined
        if (attRow && attRow.status === 'published') {
          status = 'published'
          isTeacherApproved = 1
          teacherScore = attRow.score !== null && attRow.score !== undefined ? Number(attRow.score) : score
          teacherNote = attRow.teacher_note
          reviewedAt = attRow.reviewed_at
          reviewedBy = attRow.reviewed_by
        }
      }

      const id = `rpt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
      const datePart = at.slice(0, 10).replace(/-/g, '') || now.slice(0, 10).replace(/-/g, '')
      const reportNumber = `FHM-${datePart}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`

      db.prepare(`
        INSERT INTO reports (
          id, attempt_id, report_number, student_id, student_name, grade, text_id, title, target, transcript,
          level, level_name, mode, assignment_id, score, auto_score, teacher_score, teacher_note, status, is_teacher_approved,
          duration_sec, wcpm, has_transcript, transcript_source, audio_analyzed,
          sub_scores_json, error_stats_json, ops_json, letters_json, phonetic_confusions_json, madd_issues_json,
          timeline_errors_json, notes_json, tip, remedial_exercises_json, tashkeel_verification_json,
          score_breakdown_json, acoustic_metrics_json, audio_url, previous_report_id, previous_score, delta_score,
          sync_state, reviewed_at, reviewed_by, at, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          'saved_server', ?, ?, ?, ?, ?
        )
      `).run(
        id,
        rawAttemptId,
        reportNumber,
        actor.id,
        studentName,
        grade,
        textId,
        title,
        target,
        transcript,
        level,
        levelName,
        mode,
        assignmentId,
        teacherScore ?? score,
        autoScore,
        teacherScore,
        teacherNote,
        status,
        isTeacherApproved,
        durationSec,
        wcpm,
        hasTranscript ? 1 : 0,
        transcriptSource,
        audioAnalyzed ? 1 : 0,
        body.subScores ? JSON.stringify(body.subScores) : null,
        body.errorStats ? JSON.stringify(body.errorStats) : null,
        body.ops ? JSON.stringify(body.ops) : null,
        body.letters ? JSON.stringify(body.letters) : null,
        body.phoneticConfusions ? JSON.stringify(body.phoneticConfusions) : '[]',
        body.maddIssues ? JSON.stringify(body.maddIssues) : '[]',
        body.timelineErrors ? JSON.stringify(body.timelineErrors) : '[]',
        body.notes ? JSON.stringify(body.notes) : '[]',
        tip,
        body.remedialExercises ? JSON.stringify(body.remedialExercises) : '[]',
        body.tashkeelVerification ? JSON.stringify(body.tashkeelVerification) : null,
        body.scoreBreakdown ? JSON.stringify(body.scoreBreakdown) : null,
        body.acousticMetrics ? JSON.stringify(body.acousticMetrics) : null,
        audioUrl,
        previousReportId,
        previousScore,
        deltaScore,
        reviewedAt,
        reviewedBy,
        at,
        now,
        now,
      )

      const saved = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as Record<string, unknown>
      const mapped = mapReportRow(saved)
      emitDbEvent({
        collection: 'reports',
        type: 'INSERT',
        data: {
          id: mapped.id,
          attemptId: mapped.attemptId,
          reportNumber: mapped.reportNumber,
          studentId: mapped.studentId,
          mode: mapped.mode,
          score: mapped.score,
          status: mapped.status,
          at: mapped.at,
        },
        ownerId: actor.id,
        isPrivatePractice: mode === 'practice',
      })
      res.status(201).json({ ok: true, report: mapped })
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      if (e.status === 401 && hasRequestAuthCredentials(req)) res.setHeader('X-Faheem-Code', 'SESSION_ENDED')
      res.status(e.status || 500).json({ error: e.message || 'تعذر حفظ التقرير', code: e.code || 'INTERNAL' })
    }
  })

  router.get('/reports', async (req: Request, res: Response) => {
    try {
      const actor = await resolveActor(req)
      if (!actor) throw httpError(401, 'AUTH_REQUIRED', 'يجب تسجيل الدخول أولاً')

      const reqMode = req.query.mode ? String(req.query.mode) : ''
      if (actor.kind === 'teacher' && reqMode === 'practice') {
        throw httpError(403, 'FORBIDDEN', 'تقارير التدريب الذاتي خاصة بالطالب ولا يمكن للمعلم الاطلاع عليها')
      }

      const db = getDb()
      const clauses: string[] = []
      const params: Array<string | number> = []

      if (actor.kind === 'teacher') {
        clauses.push("mode != 'practice'")
        if (req.query.studentId) {
          const sid = cleanText(req.query.studentId, 128)
          if (!isValidId(sid)) throw httpError(400, 'BAD_REQUEST', 'Invalid studentId filter')
          clauses.push('student_id = ?')
          params.push(sid)
        }
      } else {
        clauses.push('student_id = ?')
        params.push(actor.id)
        if (reqMode === 'practice' || reqMode === 'test') {
          clauses.push('mode = ?')
          params.push(reqMode)
        }
      }

      const status = req.query.status ? String(req.query.status) : ''
      if (status === 'draft' || status === 'published') {
        clauses.push('status = ?')
        params.push(status)
      }

      const level = req.query.level ? String(req.query.level) : ''
      if (level === 'easy' || level === 'medium' || level === 'hard') {
        clauses.push('level = ?')
        params.push(level)
      }

      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
      const orderSql = req.query.sort === 'oldest' ? 'ORDER BY created_at ASC' : 'ORDER BY created_at DESC'
      const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 200))

      const rawRows = db
        .prepare(`SELECT * FROM reports ${whereSql} ${orderSql} LIMIT ?`)
        .all(...params, limit) as Array<Record<string, unknown>>

      const q = cleanText(req.query.q, 100).toLowerCase()
      let reports = rawRows.map(mapReportRow)
      if (q) {
        reports = reports.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.reportNumber.toLowerCase().includes(q) ||
            r.studentName.toLowerCase().includes(q) ||
            r.levelName.toLowerCase().includes(q),
        )
      }

      const scored = reports.filter((r) => r.score !== null && Number.isFinite(r.score))
      const avgScore = scored.length
        ? Math.round(scored.reduce((s, r) => s + Number(r.score || 0), 0) / scored.length)
        : null
      const bestScore = scored.length ? Math.max(...scored.map((r) => Number(r.score || 0))) : null

      res.json({
        ok: true,
        reports,
        summary: {
          total: reports.length,
          practiceCount: reports.filter((r) => r.mode === 'practice').length,
          testCount: reports.filter((r) => r.mode === 'test').length,
          approvedCount: reports.filter((r) => r.isTeacherApproved).length,
          pendingCount: reports.filter((r) => !r.isTeacherApproved).length,
          avgScore,
          bestScore,
        },
      })
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      if (e.status === 401 && hasRequestAuthCredentials(req)) res.setHeader('X-Faheem-Code', 'SESSION_ENDED')
      res.status(e.status || 500).json({ error: e.message || 'تعذر جلب التقارير', code: e.code || 'INTERNAL' })
    }
  })

  router.get('/reports/:id', async (req: Request, res: Response) => {
    try {
      const actor = await resolveActor(req)
      if (!actor) throw httpError(401, 'AUTH_REQUIRED', 'يجب تسجيل الدخول أولاً')

      const row = getScopedReportOrThrow(String(req.params.id || ''), actor)
      const mapped = mapReportRow(row)
      const history = readStudentHistory(mapped.studentId, actor)

      // Guard against teacher seeing a previousScore derived from a private practice attempt
      if (actor.kind === 'teacher' && mapped.previousReportId) {
        const db = getDb()
        const prevRow = db.prepare('SELECT mode FROM reports WHERE id = ?').get(mapped.previousReportId) as
          | { mode?: string }
          | undefined
        if (prevRow?.mode === 'practice') {
          mapped.previousReportId = null
          mapped.previousScore = null
          mapped.deltaScore = null
        }
      }

      res.json({ ok: true, report: mapped, history })
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      if (e.status === 401 && hasRequestAuthCredentials(req)) res.setHeader('X-Faheem-Code', 'SESSION_ENDED')
      res.status(e.status || 500).json({ error: e.message || 'تعذر جلب التقرير', code: e.code || 'INTERNAL' })
    }
  })

  router.get('/reports/:id/pdf', async (req: Request, res: Response) => {
    try {
      const actor = await resolveActor(req)
      if (!actor) throw httpError(401, 'AUTH_REQUIRED', 'يجب تسجيل الدخول أولاً')

      const row = getScopedReportOrThrow(String(req.params.id || ''), actor)
      const mapped = mapReportRow(row)
      const history = readStudentHistory(mapped.studentId, actor)

      if (actor.kind === 'teacher' && mapped.previousReportId) {
        const db = getDb()
        const prevRow = db.prepare('SELECT mode FROM reports WHERE id = ?').get(mapped.previousReportId) as
          | { mode?: string }
          | undefined
        if (prevRow?.mode === 'practice') {
          mapped.previousReportId = null
          mapped.previousScore = null
          mapped.deltaScore = null
        }
      }

      const pdfBuffer = await generateReadingReportPdf(mapped, history)
      const { ascii, utf8 } = safeDownloadFilename(mapped.studentName, mapped.at || mapped.createdAt, mapped.reportNumber)

      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`,
      )
      res.setHeader('Content-Length', String(pdfBuffer.length))
      res.send(pdfBuffer)
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      if (e.status === 401 && hasRequestAuthCredentials(req)) res.setHeader('X-Faheem-Code', 'SESSION_ENDED')
      res.status(e.status || 500).json({ error: e.message || 'تعذر إنشاء ملف PDF', code: e.code || 'PDF_ERROR' })
    }
  })

  return router
}
