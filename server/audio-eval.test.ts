import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import express from 'express'
import cookieParser from 'cookie-parser'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faheem-audio-eval-test-'))
process.env.FAHEEM_DB_PATH = path.join(tmpDir, 'eval.db')
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef'
process.env.TEACHER_CODE_PEPPER = 'test-teacher-pepper-0123456789abcdef'

const { getDb } = await import('./db.js')
const { createTeacherWithAccessCode } = await import('./teacher-codes.js')
const { signStudentToken, signTeacherSessionToken, teacherActorFromAccount } = await import('./auth.js')
const { createAudioRouter } = await import('./routes/audio.js')
const { createEvaluateRouter } = await import('./routes/evaluate.js')
const { createReportsRouter } = await import('./routes/reports.js')
const { starsForAttempt, computeRealGamification } = await import('../src/gamification.js')

const db = getDb()
const now = new Date().toISOString()

db.prepare(`
  INSERT INTO student_accounts (
    user_id, handle, display_name, pin_hash, role, list, status, joined_at
  ) VALUES
    ('stu_mob_1', 'mob1', 'أحمد السبيعي', 'salt:hash', 'student', 'users', 'active', ?),
    ('stu_mob_2', 'mob2', 'لينا الشمري', 'salt:hash', 'student', 'users', 'active', ?)
`).run(now, now)

const createdTeacher = createTeacherWithAccessCode({
  displayName: 'أ. خالد العتيبي',
  role: 'owner',
  label: 'رمز اختبار الصوت',
})
const teacherActor = teacherActorFromAccount({
  id: createdTeacher.teacher.id,
  display_name: createdTeacher.teacher.display_name,
  role: createdTeacher.teacher.role,
})
const teacherToken = signTeacherSessionToken(teacherActor, createdTeacher.teacher.session_version)
const student1Token = signStudentToken('stu_mob_1')
const student2Token = signStudentToken('stu_mob_2')

let geminiShouldFailTransiently = false
let geminiConfiguredFlag = true

const targetSentence = 'أَبِي يَعْمَلُ نَجَّاراً مَاهِراً فِي وَرْشَتِهِ الصَّغِيرَةِ.'
const spokenTranscript = 'أبي يعمل نجاراً ماهراً في ورشته الصغيرة'

const app = express()
app.use(cookieParser())
app.use(express.json({ limit: '12mb' }))
app.use('/api', createAudioRouter())
app.use(
  '/api',
  createEvaluateRouter({
    isGeminiConfigured: () => geminiConfiguredFlag,
    transcribeWithGemini: async () => {
      if (geminiShouldFailTransiently) {
        return {
          ok: false,
          transcript: '',
          emptySpeech: false,
          provider: 'gemini',
          errorCode: 'GEMINI_RATE_LIMITED',
          error: '429 RESOURCE_EXHAUSTED',
        }
      }
      return {
        ok: true,
        transcript: spokenTranscript,
        emptySpeech: false,
        provider: 'gemini:gemini-3.5-transcribe',
      }
    },
    isWhisperInstalled: () => false,
  }),
)
app.use('/api', createReportsRouter())

let server: http.Server
let baseUrl = ''

function createToneFile(outFile: string, args: string[]): Buffer {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args, outFile])
  return fs.readFileSync(outFile)
}

const voicedWavBuf = createToneFile(path.join(tmpDir, 'voiced.wav'), [
  '-f',
  'lavfi',
  '-i',
  'aevalsrc=0.45*sin(2*PI*220*t)*gt(mod(t\\,0.65)\\,0.18):d=2.8:s=16000',
  '-ac',
  '1',
  '-ar',
  '16000',
])

const voicedM4aBuf = createToneFile(path.join(tmpDir, 'voiced.m4a'), [
  '-i',
  path.join(tmpDir, 'voiced.wav'),
  '-c:a',
  'aac',
  '-b:a',
  '64k',
])

const voicedWebmBuf = createToneFile(path.join(tmpDir, 'voiced.webm'), [
  '-i',
  path.join(tmpDir, 'voiced.wav'),
  '-c:a',
  'libopus',
  '-b:a',
  '48k',
])

const silentWavBuf = createToneFile(path.join(tmpDir, 'silent.wav'), [
  '-f',
  'lavfi',
  '-i',
  'anullsrc=r=16000:cl=mono',
  '-t',
  '2.0',
])

test.before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      baseUrl = `http://127.0.0.1:${addr.port}`
      resolve()
    })
  })
})

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

test('mobile container upload (iOS m4a even mislabeled as webm & Android webm/opus) sniffs magic bytes and supports range playback + RBAC', async () => {
  // Simulate iOS Safari mislabeling ftyp m4a bytes as audio/webm
  const iosRes = await fetch(`${baseUrl}/api/audio/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      audioBase64: voicedM4aBuf.toString('base64'),
      mimeType: 'audio/webm',
      durationSec: 2.8,
      attemptId: 'att_ios_sniff_1',
    }),
  })
  assert.equal(iosRes.status, 200)
  const iosData = await iosRes.json()
  assert.equal(iosData.mimeType, 'audio/mp4')
  assert.ok(iosData.audioUrl.startsWith('/api/audio/aud_'))

  // Android Chrome WebM/Opus upload
  const androidRes = await fetch(`${baseUrl}/api/audio/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      audioBase64: voicedWebmBuf.toString('base64'),
      mimeType: 'audio/webm;codecs=opus',
      durationSec: 2.8,
    }),
  })
  assert.equal(androidRes.status, 200)
  const androidData = await androidRes.json()
  assert.equal(androidData.mimeType, 'audio/webm')

  // Playback full + Range 206 by owner and teacher; 403 for student2
  const rangePlay = await fetch(`${baseUrl}${iosData.audioUrl}`, {
    headers: { Authorization: `Bearer ${teacherToken}`, Range: 'bytes=0-255' },
  })
  assert.equal(rangePlay.status, 206)
  assert.equal(rangePlay.headers.get('content-type'), 'audio/mp4')
  assert.match(rangePlay.headers.get('content-range') || '', /^bytes 0-255\//)

  const forbiddenPlay = await fetch(`${baseUrl}${iosData.audioUrl}`, {
    headers: { Authorization: `Bearer ${student2Token}` },
  })
  assert.equal(forbiddenPlay.status, 403)
})

test('silent audio fails honestly with 422 SILENT_AUDIO without returning 200 or fake null scores', async () => {
  const up = await fetch(`${baseUrl}/api/audio/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      audioBase64: silentWavBuf.toString('base64'),
      mimeType: 'audio/wav',
      durationSec: 2.0,
    }),
  })
  assert.equal(up.status, 200)
  const { id: audioId } = await up.json()

  const evalRes = await fetch(`${baseUrl}/api/evaluate-reading`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      target: targetSentence,
      transcript: '',
      audioId,
      durationSec: 2.0,
    }),
  })
  assert.equal(evalRes.status, 422)
  const evalData = await evalRes.json()
  assert.equal(evalData.ok, false)
  assert.equal(evalData.analysisStatus, 'silent_audio')
  assert.equal(evalData.errorCode, 'SILENT_AUDIO')
})

test('mobile audio analysis handles transient ASR failure honestly and succeeds on re-analysis using same saved audioId', async () => {
  const up = await fetch(`${baseUrl}/api/audio/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      audioBase64: voicedM4aBuf.toString('base64'),
      mimeType: 'audio/mp4',
      durationSec: 2.8,
      attemptId: 'att_reanalyze_1',
    }),
  })
  assert.equal(up.status, 200)
  const { id: audioId, audioUrl } = await up.json()

  // 1) Transient ASR error (mobile browser sends empty browserTranscript)
  geminiShouldFailTransiently = true
  const failRes = await fetch(`${baseUrl}/api/evaluate-reading`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      target: targetSentence,
      transcript: '',
      audioId,
      durationSec: 2.8,
    }),
  })
  assert.equal(failRes.status, 503)
  const failData = await failRes.json()
  assert.equal(failData.ok, false)
  assert.equal(failData.analysisStatus, 'failed')
  assert.equal(failData.errorCode, 'GEMINI_RATE_LIMITED')
  assert.equal(failData.audioId, audioId)

  // Reject saving incomplete unscored report in POST /reports
  const badRpt = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      attemptId: 'att_reanalyze_1',
      textId: 't_1',
      title: 'أبي يعمل نجاراً',
      target: targetSentence,
      transcript: '',
      score: null,
      hasTranscript: false,
      mode: 'test',
      audioUrl,
    }),
  })
  assert.equal(badRpt.status, 422)

  // 2) Re-analyze using SAME audioId (without re-recording!)
  geminiShouldFailTransiently = false
  const okRes = await fetch(`${baseUrl}/api/evaluate-reading`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      target: targetSentence,
      transcript: '',
      audioId,
      durationSec: 2.8,
    }),
  })
  assert.equal(okRes.status, 200)
  const okData = await okRes.json()
  assert.equal(okData.ok, true)
  assert.equal(okData.analysisStatus, 'completed')
  assert.equal(okData.audioAnalyzed, true)
  assert.equal(okData.transcriptSource, 'server-gemini-asr')
  assert.equal(typeof okData.score, 'number')
  assert.ok(okData.score > 0 && okData.score <= 100)
  assert.equal(typeof okData.subScores.wordAccuracy, 'number')
  assert.equal(typeof okData.subScores.letterAccuracy, 'number')
  assert.equal(typeof okData.subScores.fluencyScore, 'number')
  assert.equal(typeof okData.subScores.maddScore, 'number')
  assert.ok(okData.wcpm > 0)

  // 3) Persist complete report & verify non-null subScores in SQLite + report endpoint
  const saveRpt = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      attemptId: 'att_reanalyze_1',
      textId: 't_1',
      title: 'أبي يعمل نجاراً',
      target: targetSentence,
      transcript: okData.transcript,
      level: 'easy',
      levelName: 'سهل',
      mode: 'test',
      score: okData.score,
      autoScore: okData.score,
      durationSec: okData.durationSec,
      wcpm: okData.wcpm,
      hasTranscript: true,
      transcriptSource: okData.transcriptSource,
      audioAnalyzed: okData.audioAnalyzed,
      subScores: okData.subScores,
      errorStats: okData.localMetrics.counts,
      ops: okData.ops,
      letters: okData.letters,
      tip: okData.tip,
      audioUrl,
    }),
  })
  assert.equal(saveRpt.status, 201)
  const savedJson = await saveRpt.json()
  assert.equal(savedJson.report.score, okData.score)
  assert.equal(savedJson.report.subScores.wordAccuracy, okData.subScores.wordAccuracy)
  assert.equal(savedJson.report.subScores.maddScore, okData.subScores.maddScore)
  assert.equal(savedJson.report.audioUrl, audioUrl)
})

test('when Gemini key is unconfigured and browserTranscript is empty (mobile), server rejects instead of returning fake scores', async () => {
  geminiConfiguredFlag = false
  const up = await fetch(`${baseUrl}/api/audio/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      audioBase64: voicedWavBuf.toString('base64'),
      mimeType: 'audio/wav',
      durationSec: 2.8,
    }),
  })
  assert.equal(up.status, 200)
  const { id: audioId } = await up.json()

  const res = await fetch(`${baseUrl}/api/evaluate-reading`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
    body: JSON.stringify({
      target: targetSentence,
      transcript: '',
      audioId,
      durationSec: 2.8,
    }),
  })
  assert.equal(res.status, 503)
  const data = await res.json()
  assert.equal(data.ok, false)
  assert.equal(data.analysisStatus, 'failed')
  assert.equal(data.errorCode, 'GEMINI_API_KEY_NOT_CONFIGURED')
  geminiConfiguredFlag = true
})

test('gamification never awards stars or points for unscored evaluations', () => {
  assert.equal(starsForAttempt(null, true), 0)
  assert.equal(starsForAttempt(undefined, true), 0)
  assert.equal(starsForAttempt(92, true), 3)
  const g = (computeRealGamification as (opts: unknown) => { stars: number; points: number })({
    attempts: [{ id: 'a1', score: null, status: 'draft', textId: 't1' }],
    practiceLog: [{ id: 'p1', score: null, textId: 't2' }],
  })
  assert.equal(g.stars, 0)
  assert.equal(g.points, 0)
})
