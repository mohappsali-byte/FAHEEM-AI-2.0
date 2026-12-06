import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import express from 'express'
import cookieParser from 'cookie-parser'

// Isolate DB in an OS temporary folder so data/faheem.db is never modified by tests
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faheem-teacher-session-test-'))
process.env.FAHEEM_DB_PATH = path.join(tmpDir, 'test.db')
process.env.SESSION_SECRET = 'test-session-secret-continuity-0123456789'
process.env.TEACHER_CODE_PEPPER = 'test-teacher-pepper-continuity-0123456789'

const { getDb, getOrCreateSessionSecret } = await import('./db.js')
const { createTeacherWithAccessCode } = await import('./teacher-codes.js')
const { signStudentToken, TEACHER_COOKIE_NAME, STUDENT_COOKIE_NAME } = await import('./auth.js')
const { createAuthRouter } = await import('./routes/auth.js')
const { createDataRouter } = await import('./routes/data.js')
const { createReportsRouter } = await import('./routes/reports.js')

const db = getDb()

const app = express()
app.use(cookieParser())
app.use(express.json({ limit: '5mb' }))
app.use('/api', createAuthRouter())
app.use('/api', createDataRouter())
app.use('/api', createReportsRouter())

let server: http.Server
let baseUrl = ''

function extractCookieValue(setCookieHeaders: string[], name: string): string {
  for (const raw of setCookieHeaders) {
    const prefix = `${name}=`
    if (raw.startsWith(prefix)) {
      const semi = raw.indexOf(';')
      const val = semi === -1 ? raw.slice(prefix.length) : raw.slice(prefix.length, semi)
      if (val) return decodeURIComponent(val)
    }
  }
  return ''
}

function getSetCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] }
  if (typeof h.getSetCookie === 'function') {
    return h.getSetCookie()
  }
  const single = res.headers.get('set-cookie')
  return single ? [single] : []
}

function mintCustomTeacherToken(opts: {
  teacherId: string
  displayName: string
  role: 'owner' | 'teacher'
  sessionVersion: number
  expMsFromNow: number
}): string {
  const secret = getOrCreateSessionSecret()
  const now = Date.now()
  const payload = {
    sub: opts.teacherId,
    name: opts.displayName,
    role: opts.role,
    ver: opts.sessionVersion,
    kind: 'teacher',
    iat: now,
    exp: now + opts.expMsFromNow,
    jti: crypto.randomBytes(12).toString('hex'),
  }
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'FAHEEM_TEACHER' })).toString('base64url')
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest('base64url')
  return `faheem_t.${headerB64}.${payloadB64}.${sig}`
}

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

test('teacher login with access code enables immediate and consecutive addStudent operations without re-login', async () => {
  const owner = createTeacherWithAccessCode({
    displayName: 'أ. نورة',
    role: 'owner',
    label: 'الرمز الأساسي',
  })

  const loginRes = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.10.0.1' },
    body: JSON.stringify({ code: owner.plaintextCode }),
  })
  assert.equal(loginRes.status, 200)
  const loginBody = await loginRes.json()
  assert.equal(loginBody.signedIn, true)
  assert.equal(loginBody.user.kind, 'teacher')

  const teacherCookie = extractCookieValue(getSetCookies(loginRes), TEACHER_COOKIE_NAME)
  assert.ok(teacherCookie.startsWith('faheem_t.'))

  // Helper calling /api/data with cookie + CSRF-safe Origin header (simulating browser without Bearer token)
  const dataCall = async (payload: Record<string, unknown>) => {
    const host = new URL(baseUrl).host
    return fetch(`${baseUrl}/api/data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: `http://${host}`,
        Cookie: `${TEACHER_COOKIE_NAME}=${encodeURIComponent(teacherCookie)}`,
      },
      body: JSON.stringify(payload),
    })
  }

  // 1) Immediate addStudent (insertShared + setSecret) right after login
  const code1 = 'K9M2P4'
  const ins1 = await dataCall({
    action: 'insertShared',
    collection: 'students',
    id: code1,
    data: { name: 'سارة أحمد', grade: 'الصف الثالث', level: 'easy', levelName: 'سهل', code: code1, active: true },
  })
  assert.equal(ins1.status, 200)
  const sec1 = await dataCall({
    action: 'setSecret',
    collection: 'students',
    id: code1,
    secret: 'code',
    value: code1,
    ownerCanRead: true,
  })
  assert.equal(sec1.status, 200)
  assert.deepEqual(await sec1.json(), { set: true })

  // 2) Immediate second student addition + bulk insert + update + delete
  const code2 = 'R7T3W8'
  const ins2 = await dataCall({
    action: 'insertShared',
    collection: 'students',
    id: code2,
    data: { name: 'خالد سعد', grade: 'الصف الرابع', level: 'medium', levelName: 'متوسط', code: code2, active: true },
  })
  assert.equal(ins2.status, 200)
  const sec2 = await dataCall({
    action: 'setSecret',
    collection: 'students',
    id: code2,
    secret: 'code',
    value: code2,
    ownerCanRead: true,
  })
  assert.equal(sec2.status, 200)
  assert.deepEqual(await sec2.json(), { set: true })

  const bulk = await dataCall({
    action: 'insertManyShared',
    collection: 'students',
    idField: 'code',
    rows: [
      { name: 'مها علي', grade: 'الصف الأول', level: 'easy', levelName: 'سهل', code: 'B2C4D6', active: true },
      { name: 'عمر فهد', grade: 'الصف الثاني', level: 'hard', levelName: 'صعب', code: 'H5J7K9', active: true },
    ],
  })
  assert.equal(bulk.status, 200)
  for (const c of ['B2C4D6', 'H5J7K9']) {
    const s = await dataCall({
      action: 'setSecret',
      collection: 'students',
      id: c,
      secret: 'code',
      value: c,
      ownerCanRead: true,
    })
    assert.equal(s.status, 200)
    assert.deepEqual(await s.json(), { set: true })
  }

  const upd1 = await dataCall({
    action: 'updateShared',
    collection: 'students',
    id: code1,
    data: { grade: 'الصف الخامس' },
  })
  assert.equal(upd1.status, 200)
  assert.equal((await upd1.json()).grade, 'الصف الخامس')

  const del2 = await dataCall({ action: 'deleteShared', collection: 'students', id: 'H5J7K9' })
  assert.equal(del2.status, 200)
  assert.deepEqual(await del2.json(), { deleted: true })

  const listRes = await dataCall({ action: 'selectShared', collection: 'students' })
  assert.equal(listRes.status, 200)
  const list = (await listRes.json()) as Array<{ id: string }>
  assert.equal(list.some((r) => r.id === code1), true)
  assert.equal(list.some((r) => r.id === code2), true)
  assert.equal(list.some((r) => r.id === 'B2C4D6'), true)
  assert.equal(list.some((r) => r.id === 'H5J7K9'), false)
})

test('session probe ignores stale student Bearer/cookie, clears student cookie, and slides renewal under 4h remaining', async () => {
  const row = db.prepare("SELECT id, display_name, role, session_version FROM teacher_accounts WHERE role = 'owner' LIMIT 1").get() as {
    id: string
    display_name: string
    role: 'owner' | 'teacher'
    session_version: number
  }

  // Mint near-expiry token (2 hours remaining, well below the 4-hour renewal threshold)
  const nearExpiryToken = mintCustomTeacherToken({
    teacherId: row.id,
    displayName: row.display_name,
    role: row.role,
    sessionVersion: row.session_version,
    expMsFromNow: 2 * 60 * 60 * 1000,
  })

  // Simulate page reload where a stale student Bearer token & student cookie happen to linger
  const sessionRes = await fetch(`${baseUrl}/api/teacher-auth/session`, {
    headers: {
      Authorization: 'Bearer faheem.stale.student.token',
      Cookie: `${TEACHER_COOKIE_NAME}=${encodeURIComponent(nearExpiryToken)}; ${STUDENT_COOKIE_NAME}=faheem.old.cookie`,
    },
  })
  assert.equal(sessionRes.status, 200)
  const body = await sessionRes.json()
  assert.equal(body.signedIn, true)
  assert.equal(body.user.id, row.id)
  assert.ok(String(body.token).startsWith('faheem_t.'))
  // Token must have been rotated/renewed because < 4h remained
  assert.notEqual(body.token, nearExpiryToken)

  const cookies = getSetCookies(sessionRes)
  const renewedCookie = extractCookieValue(cookies, TEACHER_COOKIE_NAME)
  assert.equal(renewedCookie, body.token)
  // Student cookie should be explicitly cleared
  assert.equal(cookies.some((c) => c.startsWith(`${STUDENT_COOKIE_NAME}=;`) || c.includes(`${STUDENT_COOKIE_NAME}=;`)), true)
})

test('all teacher operations work seamlessly on same session: accounts, enrollments, assignments, texts, reports, PDF, settings', async () => {
  const teacherRow = db.prepare("SELECT id FROM teacher_accounts WHERE role = 'owner' LIMIT 1").get() as { id: string }
  const created = createTeacherWithAccessCode({
    displayName: 'أ. فيصل',
    role: 'teacher',
    label: 'رمز القسم',
  })

  const loginRes = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.10.0.2' },
    body: JSON.stringify({ code: created.plaintextCode }),
  })
  assert.equal(loginRes.status, 200)
  const { token } = await loginRes.json()

  // 1) Create student account via /api/student-auth/action (used by team.createMember)
  const createStuRes = await fetch(`${baseUrl}/api/student-auth/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      action: 'createMember',
      handle: 'k9m2p4',
      password: '123456',
      displayName: 'سارة أحمد',
      list: 'users',
    }),
  })
  assert.equal(createStuRes.status, 200)
  const stuCreated = await createStuRes.json()
  assert.ok(stuCreated.userId)

  // 2) Approve / upsert enrollment linking student account to roster
  const enrRes = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      action: 'upsertShared',
      collection: 'enrollments',
      id: `stu:${stuCreated.userId}`,
      data: {
        rosterId: 'K9M2P4',
        code: 'K9M2P4',
        status: 'linked',
        studentId: stuCreated.userId,
        studentName: 'سارة أحمد',
        linkedBy: 'teacher',
      },
    }),
  })
  assert.equal(enrRes.status, 200)

  // 3) Create custom curriculum text
  const textRes = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      action: 'upsertShared',
      collection: 'texts_easy',
      id: 'txt_teacher_continuity_1',
      data: {
        title: 'الشَّمْسُ وَالْبَحْرُ',
        text: 'تُشْرِقُ الشَّمْسُ صَبَاحاً فَوْقَ الْبَحْرِ الْهَادِئِ الْجَمِيلِ',
        topic: 'الطَّبِيعَةُ',
        active: true,
      },
    }),
  })
  assert.equal(textRes.status, 200)

  // 4) Assign homework to student account
  const asgRes = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      action: 'insertShared',
      collection: 'assignments',
      id: 'asg_continuity_1',
      data: {
        studentId: stuCreated.userId,
        studentName: 'سارة أحمد',
        textId: 'txt_teacher_continuity_1',
        title: 'الشَّمْسُ وَالْبَحْرُ',
        text: 'تُشْرِقُ الشَّمْسُ صَبَاحاً فَوْقَ الْبَحْرِ الْهَادِئِ الْجَمِيلِ',
        level: 'easy',
      },
    }),
  })
  assert.equal(asgRes.status, 200)

  // 5) Student submits an evaluation attempt + permanent report, then teacher reads & exports PDF
  const stuToken = signStudentToken(stuCreated.userId)
  const attId = 'att_continuity_1'
  const attRes = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
    body: JSON.stringify({
      action: 'upsertShared',
      collection: 'attempts',
      id: attId,
      data: {
        studentId: stuCreated.userId,
        studentName: 'سارة أحمد',
        textId: 'txt_teacher_continuity_1',
        title: 'الشمس والبحر',
        target: 'تشرق الشمس صباحاً فوق البحر الهادئ وتنشر الدفء في المكان',
        transcript: 'تشرق الشمس صباحاً فوق البحر الهادئ',
        level: 'easy',
        mode: 'test',
        score: 88,
        assignmentId: 'asg_continuity_1',
      },
    }),
  })
  assert.equal(attRes.status, 200)

  const rptCreate = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
    body: JSON.stringify({
      attemptId: attId,
      studentId: stuCreated.userId,
      studentName: 'سارة أحمد',
      textId: 'txt_teacher_continuity_1',
      title: 'الشمس والبحر',
      target: 'تشرق الشمس صباحاً فوق البحر الهادئ وتنشر الدفء في المكان',
      transcript: 'تشرق الشمس صباحاً فوق البحر الهادئ',
      level: 'easy',
      mode: 'test',
      score: 88,
      durationSec: 6.4,
      wcpm: 65,
      hasTranscript: true,
      assignmentId: 'asg_continuity_1',
    }),
  })
  assert.equal(rptCreate.status, 201)
  const rptId = (await rptCreate.json()).report.id as string

  const teacherReports = await fetch(`${baseUrl}/api/reports`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(teacherReports.status, 200)
  const reportsList = await teacherReports.json()
  assert.equal(reportsList.reports.some((r: { id: string }) => r.id === rptId), true)

  const pdfRes = await fetch(`${baseUrl}/api/reports/${rptId}/pdf`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(pdfRes.status, 200)
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf')
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer())
  assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-')

  // 6) Teacher updates display profile & lists access codes
  const profRes = await fetch(`${baseUrl}/api/teacher-auth/profile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: 'أ. فيصل المحمد' }),
  })
  assert.equal(profRes.status, 200)
  const profBody = await profRes.json()
  assert.equal(profBody.user.displayName, 'أ. فيصل المحمد')

  const codesRes = await fetch(`${baseUrl}/api/teacher-auth/codes`, {
    headers: { Authorization: `Bearer ${profBody.token}` },
  })
  assert.equal(codesRes.status, 200)
  assert.ok(teacherRow.id)
})

test('expired/revoked teacher session returns 401 AUTH_REQUIRED with X-Faheem-Code: SESSION_ENDED across endpoints, while student role is blocked from teacher endpoints', async () => {
  const tempTeacher = createTeacherWithAccessCode({
    displayName: 'أ. مازن',
    role: 'teacher',
    label: 'مؤقت',
  })
  const loginRes = await fetch(`${baseUrl}/api/teacher-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.10.0.3' },
    body: JSON.stringify({ code: tempTeacher.plaintextCode }),
  })
  assert.equal(loginRes.status, 200)
  const { token } = await loginRes.json()

  // Logout immediately revokes token JTI -> subsequent calls must emit 401 + X-Faheem-Code: SESSION_ENDED
  const logoutRes = await fetch(`${baseUrl}/api/teacher-auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(logoutRes.status, 200)

  const staleData = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'selectShared', collection: 'students' }),
  })
  assert.equal(staleData.status, 401)
  assert.equal(staleData.headers.get('x-faheem-code'), 'SESSION_ENDED')
  assert.equal((await staleData.json()).code, 'AUTH_REQUIRED')

  const staleReports = await fetch(`${baseUrl}/api/reports`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(staleReports.status, 401)
  assert.equal(staleReports.headers.get('x-faheem-code'), 'SESSION_ENDED')

  const staleAction = await fetch(`${baseUrl}/api/student-auth/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'listMembers' }),
  })
  assert.equal(staleAction.status, 401)
  assert.equal(staleAction.headers.get('x-faheem-code'), 'SESSION_ENDED')

  const staleCodes = await fetch(`${baseUrl}/api/teacher-auth/codes`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(staleCodes.status, 401)
  assert.equal(staleCodes.headers.get('x-faheem-code'), 'SESSION_ENDED')

  // Role isolation check using an isolated active student account
  const nowIso = new Date().toISOString()
  db.prepare(`
    INSERT OR IGNORE INTO student_accounts (user_id, handle, display_name, pin_hash, role, list, status, joined_at)
    VALUES ('stu_isolation_1', 'stu_iso_1', 'طالب اختبار', 'salt:hash', 'student', 'users', 'active', ?)
  `).run(nowIso)
  const stuToken = signStudentToken('stu_isolation_1')

  const stuRoster = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
    body: JSON.stringify({ action: 'selectShared', collection: 'students' }),
  })
  assert.equal(stuRoster.status, 403)

  const stuProfile = await fetch(`${baseUrl}/api/teacher-auth/profile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
    body: JSON.stringify({ name: 'Hacker' }),
  })
  assert.equal(stuProfile.status, 403)

  const stuCreateMember = await fetch(`${baseUrl}/api/student-auth/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` },
    body: JSON.stringify({ action: 'listMembers' }),
  })
  assert.equal(stuCreateMember.status, 403)
})
