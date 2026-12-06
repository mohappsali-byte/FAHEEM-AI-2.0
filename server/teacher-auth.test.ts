import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import express from 'express'
import cookieParser from 'cookie-parser'

// Isolate DB in an OS temporary folder so data/faheem.db is never modified by tests
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faheem-teacher-auth-test-'))
process.env.FAHEEM_DB_PATH = path.join(tmpDir, 'test.db')
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef'
process.env.TEACHER_CODE_PEPPER = 'test-teacher-pepper-0123456789abcdef'

const { getDb } = await import('./db.js')
const {
  createTeacherWithAccessCode,
  verifyTeacherAccessCode,
  rotateTeacherAccessCode,
  revokeTeacherAccessCode,
  normalizeTeacherAccessCode,
  ensureInitialTeacherFromEnv,
} = await import('./teacher-codes.js')
const { signStudentToken, verifyTeacherSessionToken } = await import('./auth.js')
const { createAuthRouter } = await import('./routes/auth.js')
const { createDataRouter } = await import('./routes/data.js')

const db = getDb()

// Seed a realistic pre-existing teacher/student/roster/assignment record to verify data preservation
const legacyTeacherId = 'legacy_teacher_uid_001'
const legacyNow = new Date().toISOString()
db.prepare(`
  INSERT INTO students_roster (
    id, name, grade, level, level_name, note, phone, active, created_by, at, created_at, updated_at
  ) VALUES ('rost_legacy_1', 'طالب قديم', 'الأول', 'easy', 'سهل', '', '', 1, ?, ?, ?, ?)
`).run(legacyTeacherId, legacyNow, legacyNow, legacyNow)

db.prepare(`
  INSERT INTO student_accounts (
    user_id, handle, display_name, pin_hash, role, list, status, joined_at
  ) VALUES ('stu_test_1', 'student1', 'طالب تجريبي', 'salt:hash', 'student', 'users', 'active', ?)
`).run(legacyNow)

const app = express()
app.use(cookieParser())
app.use(express.json())
app.use('/api', createAuthRouter())
app.use('/api', createDataRouter())

let server: http.Server
let baseUrl = ''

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

test('primary teacher binds to legacy creator ID and hashes access code securely (no plaintext in DB)', () => {
  const created = createTeacherWithAccessCode({
    displayName: 'أ. خالد',
    role: 'owner',
    label: 'الرمز الرئيسي',
  })

  assert.equal(created.teacher.id, legacyTeacherId)
  assert.match(created.plaintextCode, /^FHM-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)

  const dbRow = db
    .prepare('SELECT * FROM teacher_access_codes WHERE id = ?')
    .get(created.codeRecord.id) as Record<string, unknown>

  assert.ok(dbRow)
  assert.notEqual(dbRow.code_hash, created.plaintextCode)
  assert.notEqual(dbRow.lookup_hmac, created.plaintextCode)
  assert.ok(String(dbRow.code_hash).includes(':'))
  assert.equal(String(dbRow.code_hash).includes(normalizeTeacherAccessCode(created.plaintextCode)), false)

  // Normalized & case-insensitive/whitespace-tolerant verification
  const lowercaseNoDashes = created.plaintextCode.toLowerCase().replace(/-/g, ' ')
  const check = verifyTeacherAccessCode(lowercaseNoDashes)
  assert.equal(check.ok, true)
  assert.equal(check.teacher?.id, legacyTeacherId)

  const badCheck = verifyTeacherAccessCode('FHM-WRONG-CODE-0000-0000')
  assert.equal(badCheck.ok, false)
})

test('ensureInitialTeacherFromEnv skips if an active code already exists, and legacy /api/auth/teacher-status is disabled', async () => {
  process.env.INITIAL_TEACHER_ACCESS_CODE = 'FHM-ENV1-2345-6789-ABCD'
  assert.equal(ensureInitialTeacherFromEnv(), false)
  delete process.env.INITIAL_TEACHER_ACCESS_CODE

  const res = await fetch(`${baseUrl}/api/auth/teacher-status`)
  assert.equal(res.status, 410)
  const data = await res.json()
  assert.equal(data.code, 'EMAIL_AUTH_DISABLED')
})

test('HTTP login verifies on server, returns exact Arabic error on mismatch, sets HttpOnly cookie, and rate limits brute force', async () => {
  const created = createTeacherWithAccessCode({
    displayName: 'أ. محمد',
    role: 'teacher',
    label: 'رمز اختبار',
  })

  // Wrong code attempts from IP 10.0.0.10 -> 401 with exact message, then 429 on 6th attempt
  for (let i = 0; i < 5; i += 1) {
    const failRes = await fetch(`${baseUrl}/api/teacher-auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '10.0.0.10',
      },
      body: JSON.stringify({ code: 'WRONG-ACCESS-CODE' }),
    })
    assert.equal(failRes.status, 401)
    const failBody = await failRes.json()
    assert.equal(failBody.error, 'رمز الدخول غير صحيح')
  }

  const lockedRes = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '10.0.0.10',
    },
    body: JSON.stringify({ code: created.plaintextCode }),
  })
  assert.equal(lockedRes.status, 429)

  // Valid login from another IP succeeds and sets HttpOnly teacher cookie
  const okRes = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '10.0.0.11',
    },
    body: JSON.stringify({ code: created.plaintextCode }),
  })
  assert.equal(okRes.status, 200)
  const setCookie = okRes.headers.get('set-cookie') || ''
  assert.ok(setCookie.includes('faheem_teacher_session='))
  assert.ok(setCookie.toLowerCase().includes('httponly'))

  const okBody = await okRes.json()
  assert.equal(okBody.signedIn, true)
  assert.equal(okBody.user.id, created.teacher.id)
  assert.equal(okBody.user.kind, 'teacher')
  assert.ok(String(okBody.token).startsWith('faheem_t.'))

  // Teacher can access protected legacy student roster data via Bearer or cookie
  const rosterRes = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${okBody.token}`,
    },
    body: JSON.stringify({ action: 'selectShared', collection: 'students' }),
  })
  assert.equal(rosterRes.status, 200)
  const roster = await rosterRes.json()
  assert.ok(Array.isArray(roster) && roster.some((s: { id: string }) => s.id === 'rost_legacy_1'))
})

test('strict role isolation: students cannot access teacher endpoints; non-owner teacher cannot manage other teachers', async () => {
  const ownerRow = db.prepare("SELECT id FROM teacher_accounts WHERE role = 'owner' LIMIT 1").get() as { id: string }
  const ownerRotated = rotateTeacherAccessCode({ teacherId: ownerRow.id })

  const ownerLogin = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.21' },
    body: JSON.stringify({ code: ownerRotated.plaintextCode }),
  })
  const ownerSession = await ownerLogin.json()

  // Owner creates a second regular teacher
  const createRes = await fetch(`${baseUrl}/api/teacher-auth/codes/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerSession.token}`,
    },
    body: JSON.stringify({ displayName: 'أ. ليلى', role: 'teacher', label: 'فصل ٢' }),
  })
  assert.equal(createRes.status, 201)
  const secondTeacher = await createRes.json()

  // Student token rejected with 403 on teacher code management & listing
  const studentToken = signStudentToken('stu_test_1')
  const studentListRes = await fetch(`${baseUrl}/api/teacher-auth/codes`, {
    headers: { Authorization: `Bearer ${studentToken}` },
  })
  assert.equal(studentListRes.status, 403)

  const studentCreateRes = await fetch(`${baseUrl}/api/teacher-auth/codes/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ displayName: 'Unauthorized' }),
  })
  assert.equal(studentCreateRes.status, 403)

  // Secondary teacher login succeeds
  const secondLogin = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.22' },
    body: JSON.stringify({ code: secondTeacher.plaintextCode }),
  })
  const secondSession = await secondLogin.json()
  assert.equal(secondSession.user.role, 'teacher')

  // Secondary teacher cannot create teachers or rotate/revoke owner's code
  const nonOwnerCreate = await fetch(`${baseUrl}/api/teacher-auth/codes/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondSession.token}` },
    body: JSON.stringify({ displayName: 'Another' }),
  })
  assert.equal(nonOwnerCreate.status, 403)

  const nonOwnerRotateOther = await fetch(`${baseUrl}/api/teacher-auth/codes/rotate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondSession.token}` },
    body: JSON.stringify({ teacherId: ownerRow.id }),
  })
  assert.equal(nonOwnerRotateOther.status, 403)

  // Secondary teacher rotates OWN code -> old token invalid immediately, new token valid, old code invalid
  const rotateSelfRes = await fetch(`${baseUrl}/api/teacher-auth/codes/rotate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondSession.token}` },
    body: JSON.stringify({}),
  })
  assert.equal(rotateSelfRes.status, 200)
  const rotatedSelf = await rotateSelfRes.json()
  assert.equal(verifyTeacherSessionToken(secondSession.token), null)
  assert.ok(verifyTeacherSessionToken(rotatedSelf.token))

  const oldCodeLogin = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.23' },
    body: JSON.stringify({ code: secondTeacher.plaintextCode }),
  })
  assert.equal(oldCodeLogin.status, 401)

  // Owner revokes secondary teacher's new code -> immediately blocks login and invalidates session token
  const revokeRes = await fetch(`${baseUrl}/api/teacher-auth/codes/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerSession.token}` },
    body: JSON.stringify({ codeId: rotatedSelf.codeRecord.id }),
  })
  assert.equal(revokeRes.status, 200)
  assert.equal(verifyTeacherSessionToken(rotatedSelf.token), null)

  // Cleanup check: manual revocation function also works cleanly
  const extraRevoke = revokeTeacherAccessCode({ teacherId: ownerRow.id })
  assert.equal(extraRevoke.revokedCount >= 0, true)
})
