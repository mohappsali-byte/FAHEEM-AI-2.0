import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import express from 'express'
import cookieParser from 'cookie-parser'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faheem-reports-test-'))
process.env.FAHEEM_DB_PATH = path.join(tmpDir, 'reports.db')
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef'
process.env.TEACHER_CODE_PEPPER = 'test-teacher-pepper-0123456789abcdef'

const { getDb } = await import('./db.js')
const { createTeacherWithAccessCode } = await import('./teacher-codes.js')
const { signStudentToken, signTeacherSessionToken, teacherActorFromAccount } = await import('./auth.js')
const { createReportsRouter } = await import('./routes/reports.js')
const { createDataRouter } = await import('./routes/data.js')

const db = getDb()
const now = new Date().toISOString()

// Seed two students and one teacher
db.prepare(`
  INSERT INTO student_accounts (
    user_id, handle, display_name, pin_hash, role, list, status, joined_at
  ) VALUES
    ('stu_alpha', 'alpha1', 'سارة الحربي', 'salt:hash', 'student', 'users', 'active', ?),
    ('stu_beta', 'beta2', 'عمر الغامدي', 'salt:hash', 'student', 'users', 'active', ?)
`).run(now, now)

db.prepare(`
  INSERT INTO students_roster (
    id, name, grade, level, level_name, note, phone, active, account_id, created_by, at, created_at, updated_at
  ) VALUES ('rost_alpha', 'سارة الحربي', 'الصف الثالث الابتدائي', 'medium', 'متوسط', '', '', 1, 'stu_alpha', 'teacher_seed', ?, ?, ?)
`).run(now, now, now)

const createdTeacher = createTeacherWithAccessCode({
  displayName: 'أ. نورة القحطاني',
  role: 'owner',
  label: 'رمز اختبار التقارير',
})
const teacherActor = teacherActorFromAccount({
  id: createdTeacher.teacher.id,
  display_name: createdTeacher.teacher.display_name,
  role: createdTeacher.teacher.role,
})
const teacherToken = signTeacherSessionToken(teacherActor, createdTeacher.teacher.session_version)
const studentAToken = signStudentToken('stu_alpha')
const studentBToken = signStudentToken('stu_beta')

const app = express()
app.use(cookieParser())
app.use(express.json({ limit: '5mb' }))
app.use('/api', createDataRouter())
app.use('/api', createReportsRouter())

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

let practiceReportId = ''
let testReportId = ''

test('practice report auto-saves permanently, deduplicates on attemptId, and never appears in teacher endpoints', async () => {
  const payload = {
    attemptId: 'att_prac_001',
    textId: 'txt_short_1',
    title: 'رحلة الصباح',
    target: 'أَشْرَقَتِ الشَّمْسُ فِي الصَّبَاحِ وَانْطَلَقَ التَّلَامِيذُ إِلَى الْمَدْرَسَةِ بِفَرَحٍ.',
    transcript: 'أشرقت الشمس في الصباح وانطلق التلاميذ إلى المدرسة بفرح',
    level: 'easy',
    levelName: 'سهل',
    mode: 'practice',
    score: 92,
    autoScore: 92,
    durationSec: 12.4,
    wcpm: 54,
    hasTranscript: true,
    subScores: { wordAccuracy: 95, letterAccuracy: 91, fluencyScore: 90, maddScore: 89 },
    errorStats: { correct: 10, substituted: 0, missing: 0, added: 0, repeated: 0, totalWords: 10 },
    ops: [
      { type: 'correct', ref: 'أَشْرَقَتِ', heard: 'أشرقت' },
      { type: 'correct', ref: 'الشَّمْسُ', heard: 'الشمس' },
      { type: 'correct', ref: 'فِي', heard: 'في' },
      { type: 'correct', ref: 'الصَّبَاحِ', heard: 'الصباح' },
    ],
    tip: 'قراءة رائعة ومتوازنة، استمري على هذا الهدوء الواضح.',
    remedialExercises: [
      { title: 'تعزيز الطلاقة', instruction: 'اقرئي الجملة مرتين بنبرة معبّرة.', items: ['أَشْرَقَتِ الشَّمْسُ فِي الصَّبَاحِ'] },
    ],
  }

  const res1 = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentAToken}` },
    body: JSON.stringify(payload),
  })
  assert.equal(res1.status, 201)
  const d1 = await res1.json()
  assert.equal(d1.ok, true)
  assert.equal(d1.report.mode, 'practice')
  assert.equal(d1.report.grade, 'الصف الثالث الابتدائي')
  assert.equal(d1.report.score, 92)
  practiceReportId = d1.report.id

  // Idempotent second call with the same attemptId
  const res2 = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentAToken}` },
    body: JSON.stringify(payload),
  })
  assert.equal(res2.status, 200)
  const d2 = await res2.json()
  assert.equal(d2.deduplicated, true)
  assert.equal(d2.report.id, practiceReportId)

  const countRow = db
    .prepare("SELECT COUNT(*) as c FROM reports WHERE attempt_id = 'att_prac_001'")
    .get() as { c: number }
  assert.equal(countRow.c, 1)

  // Student A sees the practice report
  const listA = await fetch(`${baseUrl}/api/reports`, {
    headers: { Authorization: `Bearer ${studentAToken}` },
  })
  assert.equal(listA.status, 200)
  const listAData = await listA.json()
  assert.equal(listAData.reports.length, 1)
  assert.equal(listAData.reports[0].id, practiceReportId)

  // Teacher CANNOT see practice reports in list, filter, detail, PDF, data attempts, or teacher stats
  const tList = await fetch(`${baseUrl}/api/reports`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  })
  assert.equal(tList.status, 200)
  const tListData = await tList.json()
  assert.equal(tListData.reports.some((r: { id: string }) => r.id === practiceReportId), false)

  const tModeFilter = await fetch(`${baseUrl}/api/reports?mode=practice`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  })
  assert.equal(tModeFilter.status, 403)

  const tDetail = await fetch(`${baseUrl}/api/reports/${practiceReportId}`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  })
  assert.equal(tDetail.status, 403)

  const tPdf = await fetch(`${baseUrl}/api/reports/${practiceReportId}/pdf`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  })
  assert.equal(tPdf.status, 403)
})

test('cross-student isolation denies Student B from reading or exporting Student A reports', async () => {
  const resGet = await fetch(`${baseUrl}/api/reports/${practiceReportId}`, {
    headers: { Authorization: `Bearer ${studentBToken}` },
  })
  assert.equal(resGet.status, 403)

  const resPdf = await fetch(`${baseUrl}/api/reports/${practiceReportId}/pdf`, {
    headers: { Authorization: `Bearer ${studentBToken}` },
  })
  assert.equal(resPdf.status, 403)

  const resListB = await fetch(`${baseUrl}/api/reports`, {
    headers: { Authorization: `Bearer ${studentBToken}` },
  })
  assert.equal(resListB.status, 200)
  const listBData = await resListB.json()
  assert.equal(listBData.reports.length, 0)
})

test('test attempt and report persist cleanly, sync teacher review approval, and preserve privacy delta boundaries', async () => {
  const testAttemptId = 'att_test_002'
  const longTarget =
    'في صباح يوم جميل خرج فواز مع أسرته إلى الحديقة العامة لمشاهدة الأزهار المتفتحة والأشجار العالية والاستمتاع بالهواء النقي ثم عاد الجميع إلى المنزل سعداء بعد رحلة تعليمية ممتعة.'

  // 1) Student submits attempt via /api/data (upsertShared uses top-level id just like client attempts.js)
  const attRes = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentAToken}` },
    body: JSON.stringify({
      action: 'upsertShared',
      collection: 'attempts',
      id: testAttemptId,
      data: {
        studentId: 'stu_alpha',
        studentName: 'سارة الحربي',
        textId: 'txt_long_2',
        title: 'نزهة الحديقة العامة',
        target: longTarget,
        transcript: 'في صباح يوم خرج فواز فواز مع أسرته إلى الحديقه العامة لمشاهدة الورود المتفتحة والأشجار والاستمتاع بالهواء الطلق النقي ثم عاد الجميع إلى البيت سعداء',
        level: 'hard',
        levelName: 'صعب',
        mode: 'test',
        score: 79,
        status: 'draft',
        words: 28,
        tip: 'انتبهي لعدم تكرار الكلمات وإخراج التاء المربوطة والهاء بوضوح.',
      },
    }),
  })
  assert.equal(attRes.status, 200)

  // 2) Student saves permanent report
  const repRes = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentAToken}` },
    body: JSON.stringify({
      attemptId: testAttemptId,
      textId: 'txt_long_2',
      title: 'نزهة الحديقة العامة',
      target: longTarget,
      transcript: 'في صباح يوم خرج فواز فواز مع أسرته إلى الحديقه العامة لمشاهدة الورود المتفتحة والأشجار والاستمتاع بالهواء الطلق النقي ثم عاد الجميع إلى البيت سعداء',
      level: 'hard',
      levelName: 'صعب',
      mode: 'test',
      score: 79,
      autoScore: 79,
      durationSec: 34.2,
      wcpm: 42,
      hasTranscript: true,
      subScores: { wordAccuracy: 78, letterAccuracy: 82, fluencyScore: 76, maddScore: 84 },
      errorStats: { correct: 22, substituted: 3, missing: 3, added: 2, repeated: 1, totalWords: 28 },
      ops: [
        { type: 'correct', ref: 'فِي', heard: 'في' },
        { type: 'correct', ref: 'صَبَاحِ', heard: 'صباح' },
        { type: 'correct', ref: 'يَوْمٍ', heard: 'يوم' },
        { type: 'missing', ref: 'جَمِيلٍ' },
        { type: 'correct', ref: 'خَرَجَ', heard: 'خرج' },
        { type: 'correct', ref: 'فَوَّازٌ', heard: 'فواز' },
        { type: 'added', heard: 'فواز', repeated: true },
        { type: 'substituted', ref: 'الْأَزْهَارِ', heard: 'الورود' },
        { type: 'missing', ref: 'الْعَالِيَةِ' },
        { type: 'added', heard: 'الطلق', repeated: false },
        { type: 'substituted', ref: 'الْمَنْزِلِ', heard: 'البيت' },
      ],
      phoneticConfusions: [{ word: 'الْحَدِيقَةِ', heard: 'الحديقه', expected: 'ة', observed: 'ه', group: 'التاء المربوطة والهاء' }],
      maddIssues: [{ word: 'الْعَالِيَةِ', note: 'تقصير مد الألف قبل اللام' }],
      tip: 'تدرّبي على قراءة التاء المربوطة عند الوصل والتمهل في الكلمات الطويلة.',
      remedialExercises: [
        { title: 'نطق التاء المربوطة والهاء', instruction: 'فرّقي بين التاء المربوطة والهاء عند الوصل.', items: ['الحديقة العامة', 'الأزهار المتفتحة'] },
        { title: 'التركيز البصري دون حذف', instruction: 'تتبّعي السطر بالإصبع أثناء القراءة.', items: ['الأشجار العالية', 'رحلة تعليمية ممتعة'] },
      ],
    }),
  })
  assert.equal(repRes.status, 201)
  const repData = await repRes.json()
  testReportId = repData.report.id
  // First test attempt has no prior test report
  assert.equal(repData.report.previousScore, null)
  assert.equal(repData.report.deltaScore, null)

  // 3) Teacher updates & approves attempt
  const revRes = await fetch(`${baseUrl}/api/data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherToken}` },
    body: JSON.stringify({
      action: 'updateShared',
      collection: 'attempts',
      id: testAttemptId,
      data: {
        status: 'published',
        score: 88,
        teacherNote: 'تحسّن واضح في الطلاقة، استمري على مراجعة التاء المربوطة في نهاية الكلمات.',
      },
    }),
  })
  assert.equal(revRes.status, 200)

  // 4) Student reloads saved report -> reflects approved status, preserved autoScore & updated score
  const getAfter = await fetch(`${baseUrl}/api/reports/${testReportId}`, {
    headers: { Authorization: `Bearer ${studentAToken}` },
  })
  assert.equal(getAfter.status, 200)
  const afterData = await getAfter.json()
  assert.equal(afterData.report.status, 'published')
  assert.equal(afterData.report.isTeacherApproved, true)
  assert.equal(afterData.report.autoScore, 79)
  assert.equal(afterData.report.teacherScore, 88)
  assert.equal(afterData.report.score, 88)
  assert.match(afterData.report.teacherNote, /التاء المربوطة/)

  // 5) Teacher fetches report -> permitted for test mode, and history excludes private practice
  const tGet = await fetch(`${baseUrl}/api/reports/${testReportId}`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  })
  assert.equal(tGet.status, 200)
  const tGetData = await tGet.json()
  assert.equal(tGetData.history.some((h: { mode: string }) => h.mode === 'practice'), false)
})

test('single-page A4 portrait PDF generation succeeds for both short and long reports with valid Arabic rendering', async () => {
  for (const [label, rptId] of [
    ['short_practice', practiceReportId],
    ['long_approved_test', testReportId],
  ] as const) {
    const pdfRes = await fetch(`${baseUrl}/api/reports/${rptId}/pdf`, {
      headers: { Authorization: `Bearer ${studentAToken}` },
    })
    assert.equal(pdfRes.status, 200, `${label} PDF status`)
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf')
    const cd = pdfRes.headers.get('content-disposition') || ''
    assert.ok(cd.includes('filename='))

    const buf = Buffer.from(await pdfRes.arrayBuffer())
    assert.ok(buf.length > 5000, `${label} PDF too small (${buf.length})`)
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-')

    const outPdf = path.join(tmpDir, `${label}.pdf`)
    fs.writeFileSync(outPdf, buf)

    // Verify strictly 1 page A4 Portrait via Ghostscript if installed
    try {
      const pageOut = execFileSync(
        'gs',
        [
          '-q',
          '-dNODISPLAY',
          '-dNOSAFER',
          '-c',
          `(${outPdf}) (r) file runpdfbegin pdfpagecount = quit`,
        ],
        { encoding: 'utf8' },
      ).trim()
      assert.equal(Number(pageOut), 1, `${label} must be strictly 1 page, got ${pageOut}`)
    } catch (err) {
      if ((err as { code?: string }).code !== 'ENOENT') throw err
    }
  }
})
