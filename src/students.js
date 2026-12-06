// طلاب الفصل — كشف يسجّله المعلم، وينضمّ الطالب إليه بطلبه ثم رمزه
// كل طالب سجل في مجموعة الفصل يقرأه المعلم فقط، والرمز محفوظ كسرّ على السجل
import { db } from './lib/db'
import { auth } from './lib/auth'
import { team } from './lib/team'
import { useLiveShared } from './lib/useLive'
import { useAuth } from './hooks/useAuth'
import { CLASS_GROUP, currentStudent } from './attempts'
import { levelOf } from './curriculum'

export const ROSTER = 'students'
export const ENROLL = 'enrollments'

export const GRADES = [
  'الصف الأول', 'الصف الثاني', 'الصف الثالث',
  'الصف الرابع', 'الصف الخامس', 'الصف السادس',
]

// حروف وأرقام غير متشابهة حتى لا يخطئ الطفل في قراءة رمزه
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function makeCode(len = 6) {
  const bytes = new Uint8Array(len)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < len; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  let out = ''
  for (let i = 0; i < len; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length]
  return out
}

export function normaliseCode(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)
}

function cleanName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 60)
}

function cleanPhone(value) {
  const digits = String(value || '').replace(/[^\d]/g, '')
  return digits.slice(0, 16)
}

/**
 * الرقم بالصيغة الدولية (بلا +). رقم محلي بلا رمز دولة يُعاد فارغاً
 * حتى ننسخ الرسالة بدل فتح واتساب على رقم خاطئ.
 */
export function intlPhone(value) {
  const d = cleanPhone(value)
  if (!d) return ''
  const body = d.startsWith('00') ? d.slice(2) : d
  if (body.length < 10 || body.startsWith('0')) return ''
  return body
}

function rowPayload({ name, grade, level, note, phone }) {
  const lv = levelOf(level)
  return {
    name,
    grade: grade || GRADES[0],
    level: lv.id,
    levelName: lv.name,
    note: String(note || '').trim().slice(0, 160),
    phone: cleanPhone(phone),
    active: true,
    at: new Date().toISOString(),
  }
}

/** إضافة طالب واحد — يُنشأ له رمز انضمام فريد */
export async function addStudent({ name, grade, level = 'easy', note = '', phone = '' }) {
  const clean = cleanName(name)
  if (!clean) {
    const err = new Error('اكتب اسم الطالب أولاً.')
    err.code = 'BAD_NAME'
    throw err
  }

  const code = makeCode()
  const data = { ...rowPayload({ name: clean, grade, level, note, phone }), code }

  await db.insertShared(ROSTER, data, code, {
    groupId: CLASS_GROUP,
    visibleTo: 'creator-and-admin',
  })

  let ready = false
  let secretErr = null
  try {
    ready = await db.setSecret(ROSTER, code, 'code', code)
  } catch (err) {
    ready = false
    secretErr = err
  }
  if (!ready) {
    try { await db.deleteShared(ROSTER, code) } catch { /* لا شيء */ }
    if (
      secretErr &&
      (secretErr.status === 401 ||
        secretErr.status === 403 ||
        ['AUTH_REQUIRED', 'NO_AUTH', 'SESSION_ENDED', 'FORBIDDEN', 'PERMISSION_DENIED'].includes(
          String(secretErr.code || '').toUpperCase(),
        ))
    ) {
      throw secretErr
    }
    const err = new Error('تعذّر إنشاء رمز انضمام لهذا الطالب. حاول مرة أخرى.')
    err.code = 'NO_CODE'
    throw err
  }

  return { ...data, id: code }
}

/** إضافة مجموعة أسماء مرة واحدة — كل اسم في سطر */
export async function addStudents(list = []) {
  const rows = []
  const used = new Set()

  for (const item of list) {
    const clean = cleanName(item?.name)
    if (!clean) continue
    let code = makeCode()
    while (used.has(code)) code = makeCode()
    used.add(code)
    rows.push({ ...rowPayload({ name: clean, grade: item.grade, level: item.level, note: item.note, phone: item.phone }), code })
  }

  if (!rows.length) return { added: [], failed: 0 }

  await db.insertManyShared(ROSTER, rows, {
    idField: 'code',
    groupId: CLASS_GROUP,
    visibleTo: 'creator-and-admin',
  })

  const added = []
  let failed = 0
  let authErr = null
  for (const row of rows) {
    let ready = false
    try {
      ready = await db.setSecret(ROSTER, row.code, 'code', row.code)
    } catch (err) {
      ready = false
      if (
        err &&
        (err.status === 401 ||
          err.status === 403 ||
          ['AUTH_REQUIRED', 'NO_AUTH', 'SESSION_ENDED', 'FORBIDDEN', 'PERMISSION_DENIED'].includes(
            String(err.code || '').toUpperCase(),
          ))
      ) {
        authErr = err
      }
    }
    if (ready) {
      added.push(row)
    } else {
      failed += 1
      try { await db.deleteShared(ROSTER, row.code) } catch { /* لا شيء */ }
      if (authErr && added.length === 0) {
        for (const rem of rows) {
          if (rem.code !== row.code) {
            try { await db.deleteShared(ROSTER, rem.code) } catch { /* لا شيء */ }
          }
        }
        throw authErr
      }
    }
  }

  return { added, failed }
}

export async function updateStudent(id, patch = {}) {
  const data = { ...patch }
  if (patch.name != null) data.name = cleanName(patch.name)
  if (patch.phone != null) data.phone = cleanPhone(patch.phone)
  if (patch.level) {
    const lv = levelOf(patch.level)
    data.level = lv.id
    data.levelName = lv.name
  }
  return db.updateShared(ROSTER, id, data)
}

/** حذف طالب من الكشف مع روابط انضمامه */
export async function removeStudent({ rosterId, enrollmentIds = [] }) {
  for (const eid of enrollmentIds) {
    try { await db.deleteShared(ENROLL, eid) } catch { /* لا شيء */ }
  }
  await db.deleteShared(ROSTER, rosterId)
}

/** معرّف سجل انضمام الطالب الوحيد — سجل واحد لكل حساب */
function enrollmentId(studentId) {
  return `stu:${studentId}`
}

function requireStudentActor() {
  const user = auth.getCurrentUser()
  const me = currentStudent()
  if (!user || !me) {
    const err = new Error('سجّل الدخول أولاً بحسابك.')
    err.code = 'NO_AUTH'
    err.say = err.message
    throw err
  }
  if (user.kind === 'teacher' || auth.isAppOwner()) {
    const err = new Error('أنت تتصفح بحساب المعلم. لإرسال طلب انضمام، استخدم حساب طالب.')
    err.code = 'TEACHER_PREVIEW'
    err.say = err.message
    throw err
  }
  return { user, me }
}

/**
 * طلب الانضمام بلا رمز.
 * الطالب يدخل بحسابه الشخصي، يكتب اسمه وصفّه، ويُرسل طلباً يظهر عند المعلم.
 * لا يرى الطالب الكشف ولا أكواد أحد؛ ولا يُربط بالفصل إلا بعد تحقق المعلم.
 */
export async function requestJoinClass({ name, grade, phone = '' }) {
  const { user, me } = requireStudentActor()
  const clean = cleanName(name) || me.name
  const docId = enrollmentId(me.id)

  const existing = await db.getShared(ENROLL, docId).catch(() => null)
  if (existing?.status === 'linked') {
    const err = new Error('أنت منضمّ إلى فصل معلمك بالفعل.')
    err.code = 'ALREADY_LINKED'
    err.say = err.message
    throw err
  }
  if (existing?.status === 'requested' || existing?.status === 'pending') {
    const err = new Error('طلبك مُرسل بالفعل وبانتظار مراجعة معلمك.')
    err.code = 'ALREADY_REQUESTED'
    err.say = err.message
    throw err
  }

  const now = new Date().toISOString()
  const saved = await db.upsertShared(
    ENROLL,
    {
      status: 'requested',
      studentId: me.id,
      studentName: clean,
      studentGrade: grade || GRADES[0],
      studentAccount: user?.handle || '',
      phone: cleanPhone(phone),
      requestedAt: now,
      at: now,
    },
    docId,
    { groupId: CLASS_GROUP, visibleTo: 'creator-and-admin' }
  )

  if (!saved || !saved.id || saved.status !== 'requested') {
    const err = new Error('تعذّر تأكيد حفظ الطلب على الخادم. تحقّق من الاتصال وحاول مرة أخرى.')
    err.code = 'UNAVAILABLE'
    err.say = err.message
    throw err
  }

  return saved
}

/** إلغاء الطلب قبل التحقق */
export async function cancelRequest(id) {
  return db.deleteShared(ENROLL, id)
}

/**
 * انضمام الطالب برمز المعلم.
 * الرمز هو معرّف السجل نفسه، ويُتحقق منه على الخادم دون أن يقرأ الطالب الكشف.
 * إن لم يُتحقق الرمز تلقائياً يُسجَّل طلب ينتظر تأكيد المعلم.
 */
export async function joinClass(rawCode) {
  const { me } = requireStudentActor()
  const docId = enrollmentId(me.id)

  const existing = await db.getShared(ENROLL, docId).catch(() => null)
  if (existing?.status === 'linked') {
    const err = new Error('أنت منضمّ إلى فصل معلمك بالفعل.')
    err.code = 'ALREADY_LINKED'
    err.say = err.message
    throw err
  }

  const code = normaliseCode(rawCode)
  if (code.length < 6) {
    const err = new Error('الرمز ستّ خانات — تأكد منه من معلمك.')
    err.code = 'BAD_CODE'
    err.say = err.message
    throw err
  }

  let row = null
  try {
    row = await db.checkSecret(ROSTER, code, 'code', code)
  } catch (err) {
    if (err?.code === 'SECRET_ATTEMPTS') {
      const e = new Error('محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.')
      e.code = 'RATE'
      e.say = e.message
      throw e
    }
    row = null
  }

  if (row) {
    const now = new Date().toISOString()
    const saved = await db.upsertShared(
      ENROLL,
      {
        rosterId: row.id,
        code,
        status: 'linked',
        studentId: me.id,
        studentName: me.name,
        studentGrade: row.grade || '',
        approvedAt: now,
        at: now,
      },
      docId,
      { groupId: CLASS_GROUP, visibleTo: 'creator-and-admin' }
    )
    if (!saved || saved.status !== 'linked') {
      const err = new Error('تعذّر تأكيد الانضمام على الخادم. حاول مرة أخرى.')
      err.code = 'UNAVAILABLE'
      err.say = err.message
      throw err
    }
    return { status: 'linked', student: row, enrollment: saved }
  }

  if (existing?.status === 'requested' || existing?.status === 'pending') {
    const err = new Error('لديك طلب انضمام قائم بانتظار مراجعة معلمك.')
    err.code = 'ALREADY_REQUESTED'
    err.say = err.message
    throw err
  }

  // الرمز لم يُتحقق آلياً: نُسجّل طلباً يراجعه المعلم بنفسه
  const saved = await db.upsertShared(
    ENROLL,
    {
      code,
      status: 'pending',
      studentId: me.id,
      studentName: me.name,
      at: new Date().toISOString(),
    },
    docId,
    { groupId: CLASS_GROUP, visibleTo: 'creator-and-admin' }
  )
  if (!saved || !saved.id) {
    const err = new Error('تعذّر تأكيد إرسال الرمز إلى الخادم. حاول مرة أخرى.')
    err.code = 'UNAVAILABLE'
    err.say = err.message
    throw err
  }
  return { status: 'pending', student: null, enrollment: saved }
}

export async function approveEnrollment(enrollment, rosterId, rosterCode = '') {
  let finalRosterId = rosterId
  if (!finalRosterId) {
    try {
      const newRoster = await addStudent({
        name: enrollment.studentName || 'طالب',
        grade: enrollment.studentGrade || GRADES[0],
        level: 'easy',
        phone: enrollment.phone || '',
      })
      finalRosterId = newRoster.id
      rosterCode = newRoster.code
    } catch (err) {
      console.error('[students] Failed to create roster record on approval:', err)
    }
  }

  const patch = {
    status: 'linked',
    rosterId: finalRosterId || enrollment.id,
    linkedBy: 'request',
    approvedAt: new Date().toISOString(),
  }
  if (rosterCode || enrollment?.code) {
    patch.code = normaliseCode(rosterCode || enrollment.code)
  }
  const updated = await db.updateShared(ENROLL, enrollment.id, patch)
  if (enrollment?.studentId && finalRosterId) {
    try {
      await db.updateShared(ROSTER, finalRosterId, { accountId: enrollment.studentId })
    } catch {
      /* optional roster accountId backlink */
    }
  }
  return updated
}

export async function rejectEnrollment(id) {
  return db.deleteShared(ENROLL, id)
}

/** كشف المعلم + روابط الانضمام، محدَّثان تلقائياً */
export function useRoster(enabled = true) {
  const { signedIn, isOwner } = useAuth()
  const active = Boolean(enabled && signedIn && isOwner)
  const roster = useLiveShared(ROSTER, { order: 'createdAt', enabled: active })
  const enrollments = useLiveShared(ENROLL, { enabled: active })
  if (!active) return { roster: [], enrollments: [], loading: false }
  return {
    roster: roster.data || [],
    enrollments: enrollments.data || [],
    loading: roster.loading || enrollments.loading,
  }
}

/**
 * سجلّ الطالب الحالي — قد يمرّ بثلاث حالات: طلب (requested)، رمز لم يُتحقق
 * منه (pending)، أو منضمّ (linked). نُظهر الأقوى: منضمّ ثم طلب ثم معلّق.
 */
export function useMyEnrollment(studentId) {
  const { signedIn, user } = useAuth()
  const active = Boolean(
    signedIn &&
    user?.kind !== 'teacher' &&
    typeof studentId === 'string' &&
    studentId.trim()
  )
  const { data, loading, error, refetch } = useLiveShared(ENROLL, { enabled: active })
  const mine = active ? (data || []).filter((r) => r.studentId === studentId) : []
  const rank = { linked: 3, requested: 2, pending: 1 }
  const best = mine.slice().sort(
    (a, b) => (rank[b.status] || 0) - (rank[a.status] || 0)
  )[0] || null
  return { enrollment: best, mine, loading: active ? loading : false, error, refetch }
}

/**
 * حسابات الطلاب بلا بريد إلكتروني
 * الطالب يدخل من أي جوال باسم دخول ورمز من ستة أرقام يرسلهما له المعلم —
 * لا يحتاج بريداً ولا حساب Google. الحساب من قائمة «المستخدمين» فلا يُحسب من مقاعد الفريق.
 */
export function makePin(len = 6) {
  const bytes = new Uint8Array(len)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < len; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  let out = ''
  for (let i = 0; i < len; i += 1) out += String(bytes[i] % 10)
  return out
}

export function handleForCode(code) {
  return String(code || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 12)
}

/**
 * إنشاء حساب دخول للطالب من سجله في الكشف.
 * يُربط حسابه بسجله فوراً، فتصل محاولاته إلى المعلم دون خطوة إضافية.
 * الرمز يُعرض مرة واحدة ولا يُخزَّن في أي سجل — يمكن للمعلم إعادة تعيينه من إدارة الحسابات.
 */
export async function createStudentAccount(row) {
  if (!row?.id) {
    const err = new Error('اختر طالباً من الكشف أولاً.')
    err.code = 'NO_STUDENT'
    throw err
  }

  const handle = row.handle || handleForCode(row.code)
  if (!handle || handle.length < 3) {
    const err = new Error('رمز هذا الطالب غير صالح لاسم الدخول.')
    err.code = 'BAD_HANDLE'
    throw err
  }

  const pin = makePin()
  const res = await team.createMember({
    handle,
    password: pin,
    displayName: row.name,
    list: 'users',
  })

  const userId = res?.userId
  if (!userId) {
    const err = new Error('تعذّر إنشاء الحساب. حاول مرة أخرى.')
    err.code = 'NO_ACCOUNT'
    throw err
  }

  try {
    await db.updateShared(ROSTER, row.id, { handle, accountId: userId })
  } catch { /* الاسم محفوظ في الحساب نفسه */ }

  await db.upsertShared(
    ENROLL,
    {
      rosterId: row.id,
      code: row.code,
      status: 'linked',
      studentId: userId,
      studentName: row.name,
      studentGrade: row.grade || '',
      approvedAt: new Date().toISOString(),
      at: new Date().toISOString(),
      linkedBy: 'teacher',
    },
    enrollmentId(userId),
    { groupId: CLASS_GROUP, visibleTo: `user:${userId}` }
  )

  return { handle, pin, userId }
}

/** رابط شاشة دخول الطلاب */
export function loginUrl() {
  const base =
    import.meta.env.VITE_APP_URL ||
    (typeof window !== 'undefined' ? window.location.href.split('#')[0] : '')
  return `${String(base).replace(/\/$/, '')}/#/login`
}

/** رسالة بيانات الدخول التي يرسلها المعلم للطالب */
export function accountMessage({ name, handle, pin, appUrl }) {
  const who = name ? `مرحباً ${name}،` : 'مرحباً،'
  return [
    who,
    'هذا حسابك في منصة فهيم للقراءة الجهرية.',
    `اسم الدخول: ${handle}`,
    `رمز الدخول (ستة أرقام): ${pin}`,
    `افتح: ${appUrl || loginUrl()}`,
    'اضغط «دخول الطلاب» ثم أدخل اسم الدخول والرمز — يعمل من أي جوال.',
  ].join('\n')
}

/** الرسالة الجاهزة التي يرسلها المعلم للطالب مع رمزه */
export function inviteMessage({ name, code, appUrl }) {
  const who = name ? `مرحباً ${name}،` : 'مرحباً،'
  return [
    who,
    `تم التحقق من حسابك في منصة فهيم للقراءة الجهرية.`,
    `رمز انضمامك: ${code}`,
    `افتح التطبيق ${appUrl || ''}`.trim(),
    `ثم «انضم إلى فصل معلمك» وأدخل الرمز مرة واحدة.`,
  ].filter(Boolean).join('\n')
}
