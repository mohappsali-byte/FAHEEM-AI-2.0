import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Router, type Request, type Response } from 'express'
import { getDb, getAudioStorageDir } from '../db.js'
import {
  checkCsrfIfCookieAuth,
  resolveActor,
  sendAuthRequired,
  verifyTeacherSessionToken,
  verifyStudentToken,
  type ActorUser,
} from '../auth.js'
import { cleanText, isValidId } from '../validation.js'

const MAX_AUDIO_BYTES = 7_500_000
const MIN_AUDIO_BYTES = 256
const MIN_DURATION_SEC = 0.5
const MAX_DURATION_SEC = 120

const ALLOWED_MIME_EXT: Record<string, { mime: string; ext: string }> = {
  'audio/webm': { mime: 'audio/webm', ext: 'webm' },
  'audio/webm;codecs=opus': { mime: 'audio/webm', ext: 'webm' },
  'audio/ogg': { mime: 'audio/ogg', ext: 'ogg' },
  'audio/ogg;codecs=opus': { mime: 'audio/ogg', ext: 'ogg' },
  'audio/mp4': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/mp4;codecs=mp4a.40.2': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/x-m4a': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/m4a': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/mp4a-latm': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/aac': { mime: 'audio/aac', ext: 'aac' },
  'audio/x-aac': { mime: 'audio/aac', ext: 'aac' },
  'audio/mpeg': { mime: 'audio/mpeg', ext: 'mp3' },
  'audio/mp3': { mime: 'audio/mpeg', ext: 'mp3' },
  'audio/wav': { mime: 'audio/wav', ext: 'wav' },
  'audio/x-wav': { mime: 'audio/wav', ext: 'wav' },
  'audio/3gpp': { mime: 'audio/3gpp', ext: '3gp' },
}

function normalizeMime(raw: unknown): { mime: string; ext: string } | null {
  const cleaned = cleanText(raw, 80).toLowerCase().replace(/\s+/g, '')
  if (!cleaned) return null
  if (ALLOWED_MIME_EXT[cleaned]) return ALLOWED_MIME_EXT[cleaned]
  const base = cleaned.split(';')[0]
  return ALLOWED_MIME_EXT[base] || null
}

function sniffAudioContainer(buf: Buffer, fallback: { mime: string; ext: string }): { mime: string; ext: string } {
  if (buf.length >= 4) {
    // EBML / WebM / Matroska
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
      return { mime: 'audio/webm', ext: 'webm' }
    }
    // Ogg container
    if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
      return { mime: 'audio/ogg', ext: 'ogg' }
    }
    // RIFF WAVE
    if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
      return { mime: 'audio/wav', ext: 'wav' }
    }
    // ISO Base Media File Format (MP4 / M4A / 3GPP)
    if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
      const majorBrand = buf.subarray(8, 12).toString('ascii').toLowerCase()
      if (majorBrand.startsWith('3gp')) {
        return { mime: 'audio/3gpp', ext: '3gp' }
      }
      return { mime: 'audio/mp4', ext: 'm4a' }
    }
    // ID3 MP3
    if (buf.subarray(0, 3).toString('ascii') === 'ID3') {
      return { mime: 'audio/mpeg', ext: 'mp3' }
    }
    // ADTS AAC frame sync (0xFFFx where layer bits == 00)
    if (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) {
      return { mime: 'audio/aac', ext: 'aac' }
    }
  }
  return fallback
}

function resolveConfinedAudioPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(filename)) return null
  const baseDir = getAudioStorageDir()
  const resolved = path.resolve(baseDir, filename)
  if (!resolved.startsWith(baseDir + path.sep)) return null
  return resolved
}

export function createAudioRouter(): Router {
  const router = Router()

  // رفع تسجيل صوتي محلي محمي بالجلسة وصلاحيات المستخدم
  router.post('/audio/upload', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    const actor = await resolveActor(req)
    if (!actor) {
      sendAuthRequired(req, res, 'Authentication required')
      return
    }
    if (actor.kind !== 'student') {
      res.status(403).json({
        error: 'وضع معاينة المعلم للقراءة فقط ولا يحفظ تسجيلات طلابية.',
        code: 'TEACHER_PREVIEW',
      })
      return
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const declaredMime = normalizeMime(body.mimeType)
    if (!declaredMime) {
      res.status(400).json({ error: 'Unsupported audio MIME type', code: 'INVALID_AUDIO_TYPE' })
      return
    }

    const durationSec = Number(body.durationSec)
    if (!Number.isFinite(durationSec) || durationSec < MIN_DURATION_SEC || durationSec > MAX_DURATION_SEC) {
      res.status(400).json({
        error: `Recording duration must be between ${MIN_DURATION_SEC}s and ${MAX_DURATION_SEC}s`,
        code: 'INVALID_AUDIO_DURATION',
      })
      return
    }

    const rawB64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : ''
    if (!rawB64) {
      res.status(400).json({ error: 'Audio payload is required', code: 'EMPTY_AUDIO' })
      return
    }

    const strippedB64 = rawB64.includes(',') ? rawB64.split(',').pop() || '' : rawB64
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(strippedB64)) {
      res.status(400).json({ error: 'Malformed audio encoding', code: 'INVALID_AUDIO_DATA' })
      return
    }

    const buf = Buffer.from(strippedB64, 'base64')
    if (buf.length < MIN_AUDIO_BYTES) {
      res.status(400).json({ error: 'Recording is empty or too short', code: 'AUDIO_TOO_SMALL' })
      return
    }
    if (buf.length > MAX_AUDIO_BYTES) {
      res.status(413).json({ error: 'Audio recording exceeds size limit', code: 'AUDIO_TOO_LARGE' })
      return
    }

    const mimeMeta = sniffAudioContainer(buf, declaredMime)

    const attemptId =
      typeof body.attemptId === 'string' && isValidId(body.attemptId)
        ? cleanText(body.attemptId, 128)
        : null

    const id = `aud_${crypto.randomBytes(12).toString('hex')}`
    const filename = `${id}.${mimeMeta.ext}`
    const targetPath = resolveConfinedAudioPath(filename)
    if (!targetPath) {
      res.status(500).json({ error: 'Failed to resolve audio storage path', code: 'INTERNAL' })
      return
    }

    fs.mkdirSync(getAudioStorageDir(), { recursive: true })
    fs.writeFileSync(targetPath, buf)

    const now = new Date().toISOString()
    const db = getDb()
    db.prepare(`
      INSERT INTO audio_recordings (id, student_id, attempt_id, filename, mime_type, size_bytes, duration_sec, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, actor.id, attemptId, filename, mimeMeta.mime, buf.length, Number(durationSec.toFixed(2)), now)

    res.json({
      ok: true,
      id,
      audioUrl: `/api/audio/${id}`,
      mimeType: mimeMeta.mime,
      sizeBytes: buf.length,
      durationSec: Number(durationSec.toFixed(2)),
      createdAt: now,
    })
  })

  // بث التسجيل المحفوظ حصرياً للطالب المالك أو المعلم المصرح له
  router.get('/audio/:id', async (req: Request, res: Response) => {
    let actor = await resolveActor(req)
    if (!actor) {
      const qToken =
        typeof req.query.auth === 'string'
          ? req.query.auth
          : typeof req.query.token === 'string'
            ? req.query.token
            : null
      if (qToken) {
        if (qToken.startsWith('faheem.')) {
          actor = verifyStudentToken(qToken)
        } else if (qToken.startsWith('faheem_t.')) {
          actor = verifyTeacherSessionToken(qToken)
        }
      }
    }

    if (!actor) {
      sendAuthRequired(req, res, 'Authentication required')
      return
    }

    const id = cleanText(req.params.id, 128)
    if (!isValidId(id) || !id.startsWith('aud_')) {
      res.status(400).json({ error: 'Invalid audio ID', code: 'BAD_REQUEST' })
      return
    }

    const db = getDb()
    const row = db.prepare(`
      SELECT id, student_id, filename, mime_type, size_bytes
      FROM audio_recordings
      WHERE id = ?
    `).get(id) as
      | { id: string; student_id: string; filename: string; mime_type: string; size_bytes: number }
      | undefined

    if (!row) {
      res.status(404).json({ error: 'Audio recording not found', code: 'NOT_FOUND' })
      return
    }

    if (actor.kind !== 'teacher' && row.student_id !== actor.id) {
      res.status(403).json({ error: 'Access denied to this recording', code: 'FORBIDDEN' })
      return
    }

    const filePath = resolveConfinedAudioPath(row.filename)
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Audio file missing on server', code: 'NOT_FOUND' })
      return
    }

    const stat = fs.statSync(filePath)
    const total = stat.size
    res.setHeader('Content-Type', row.mime_type)
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Accept-Ranges', 'bytes')

    const rangeHeader = req.headers.range
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const [rawStart, rawEnd] = rangeHeader.replace('bytes=', '').split('-')
      const start = Number.parseInt(rawStart, 10)
      const end = rawEnd ? Number.parseInt(rawEnd, 10) : total - 1
      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || end >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end()
        return
      }
      res.status(206)
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`)
      res.setHeader('Content-Length', String(end - start + 1))
      fs.createReadStream(filePath, { start, end }).pipe(res)
      return
    }

    res.setHeader('Content-Length', String(total))
    fs.createReadStream(filePath).pipe(res)
  })

  router.delete('/audio/:id', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    const actor = (await resolveActor(req)) as ActorUser | null
    if (!actor) {
      sendAuthRequired(req, res, 'Authentication required')
      return
    }

    const id = cleanText(req.params.id, 128)
    if (!isValidId(id) || !id.startsWith('aud_')) {
      res.status(400).json({ error: 'Invalid audio ID', code: 'BAD_REQUEST' })
      return
    }

    const db = getDb()
    const row = db.prepare('SELECT id, student_id, filename, attempt_id FROM audio_recordings WHERE id = ?').get(id) as
      | { id: string; student_id: string; filename: string; attempt_id: string | null }
      | undefined
    if (!row) {
      res.status(404).json({ error: 'Audio recording not found', code: 'NOT_FOUND' })
      return
    }

    if (actor.kind !== 'teacher' && row.student_id !== actor.id) {
      res.status(403).json({ error: 'Access denied', code: 'FORBIDDEN' })
      return
    }

    const filePath = resolveConfinedAudioPath(row.filename)
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
    db.prepare('DELETE FROM audio_recordings WHERE id = ?').run(id)
    res.json({ ok: true, deleted: true })
  })

  return router
}
