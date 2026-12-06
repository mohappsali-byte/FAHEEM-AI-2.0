import crypto from 'node:crypto'
import { getDb, getOrCreateTeacherCodePepper } from './db.js'
import { cleanText, isValidId } from './validation.js'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_GROUPS = 4
const CODE_GROUP_LEN = 4

export interface TeacherAccountRow {
  id: string
  display_name: string
  role: string
  status: string
  session_version: number
  created_at: string
  updated_at: string
  last_login_at: string | null
}

export interface TeacherAccessCodeRow {
  id: string
  teacher_id: string
  code_prefix: string
  lookup_hmac: string
  code_hash: string
  label: string
  status: string
  created_by: string | null
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
  rotated_from_id: string | null
}

export interface PublicTeacherCodeInfo {
  id: string
  teacherId: string
  teacherName: string
  teacherRole: 'owner' | 'teacher'
  teacherStatus: string
  codePrefix: string
  label: string
  status: 'active' | 'revoked'
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  rotatedFromId: string | null
}

const DIGIT_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
}

export function normalizeTeacherAccessCode(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const folded = raw.replace(/[٠-٩۰-۹]/g, (ch) => DIGIT_MAP[ch] || ch)
  return folded.trim().replace(/[\s\-_]+/g, '').toUpperCase()
}

export function generateStrongTeacherCode(): { plaintext: string; normalized: string; prefix: string } {
  const groups: string[] = []
  for (let g = 0; g < CODE_GROUPS; g += 1) {
    let chunk = ''
    for (let i = 0; i < CODE_GROUP_LEN; i += 1) {
      chunk += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)]
    }
    groups.push(chunk)
  }
  const plaintext = `FHM-${groups.join('-')}`
  const normalized = normalizeTeacherAccessCode(plaintext)
  const prefix = `FHM-${groups[0].slice(0, 2)}••-••••-${groups[3].slice(-2)}`
  return { plaintext, normalized, prefix }
}

export function buildCodePrefix(rawDisplay: string): string {
  const norm = normalizeTeacherAccessCode(rawDisplay)
  if (!norm) return 'FHM-••••'
  const head = norm.startsWith('FHM') ? norm.slice(3, 5) : norm.slice(0, 2)
  const tail = norm.slice(-2)
  return `FHM-${head || '••'}••-••••-${tail || '••'}`
}

function computeCodeLookupHmac(normalizedCode: string): string {
  const pepper = getOrCreateTeacherCodePepper()
  return crypto.createHmac('sha256', pepper).update(`teacher_code:${normalizedCode}`).digest('hex')
}

function hashTeacherCode(normalizedCode: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(normalizedCode, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

function verifyTeacherCodeHash(normalizedCode: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split(':')
  if (parts.length !== 2) return false
  const [salt, hexHash] = parts
  if (!salt || !hexHash) return false
  try {
    const expected = Buffer.from(hexHash, 'hex')
    const actual = crypto.scryptSync(normalizedCode, salt, 64)
    if (expected.length !== actual.length) return false
    return crypto.timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

// Constant-time work equalizer when lookup HMAC misses
const DUMMY_SALT = '00112233445566778899aabbccddeeff'
const DUMMY_HASH = `${DUMMY_SALT}:${'00'.repeat(64)}`

export function findPreferredPrimaryTeacherId(): string {
  const db = getDb()
  const existingOwner = db
    .prepare("SELECT id FROM teacher_accounts WHERE role = 'owner' ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string } | undefined
  if (existingOwner?.id) return existingOwner.id

  const existingAny = db
    .prepare('SELECT id FROM teacher_accounts ORDER BY created_at ASC LIMIT 1')
    .get() as { id: string } | undefined
  if (existingAny?.id) return existingAny.id

  for (const sql of [
    "SELECT created_by FROM students_roster WHERE created_by NOT IN ('', 'local', 'system', 'curriculum') LIMIT 1",
    "SELECT created_by FROM assignments WHERE created_by NOT IN ('', 'local', 'system', 'curriculum') LIMIT 1",
    "SELECT created_by FROM custom_texts WHERE created_by NOT IN ('', 'local', 'system', 'curriculum') LIMIT 1",
  ]) {
    const row = db.prepare(sql).get() as { created_by: string } | undefined
    if (row?.created_by && isValidId(row.created_by)) {
      return row.created_by
    }
  }

  return 'tea_primary'
}

export function getActiveTeacherAccount(teacherId: string): TeacherAccountRow | null {
  if (!teacherId) return null
  const db = getDb()
  const row = db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(teacherId) as
    | TeacherAccountRow
    | undefined
  if (!row || row.status !== 'active') return null

  const activeCode = db
    .prepare("SELECT 1 FROM teacher_access_codes WHERE teacher_id = ? AND status = 'active' LIMIT 1")
    .get(teacherId)
  if (!activeCode) return null
  return row
}

export function ensureTeacherAccount(options: {
  teacherId?: string
  displayName?: string
  role?: 'owner' | 'teacher'
}): TeacherAccountRow {
  const db = getDb()
  const now = new Date().toISOString()
  const role: 'owner' | 'teacher' = options.role === 'owner' ? 'owner' : 'teacher'
  const id = options.teacherId?.trim() || (role === 'owner' ? findPreferredPrimaryTeacherId() : `tea_${crypto.randomBytes(8).toString('hex')}`)
  if (!isValidId(id)) {
    throw new Error('معرّف المعلم غير صالح')
  }

  const existing = db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(id) as TeacherAccountRow | undefined
  if (existing) {
    return existing
  }

  const displayName = cleanText(options.displayName, 60) || (role === 'owner' ? 'معلم الفصل' : 'معلم')
  db.prepare(`
    INSERT INTO teacher_accounts (id, display_name, role, status, session_version, created_at, updated_at)
    VALUES (?, ?, ?, 'active', 1, ?, ?)
  `).run(id, displayName, role, now, now)

  return db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(id) as unknown as TeacherAccountRow
}

export function createTeacherWithAccessCode(options: {
  displayName?: string
  role?: 'owner' | 'teacher'
  teacherId?: string
  label?: string
  createdBy?: string | null
  customPlaintextCode?: string
}): {
  teacher: TeacherAccountRow
  codeRecord: PublicTeacherCodeInfo
  plaintextCode: string
} {
  const db = getDb()
  const now = new Date().toISOString()
  const hasAnyOwner = !!db.prepare("SELECT 1 FROM teacher_accounts WHERE role = 'owner' LIMIT 1").get()
  const role: 'owner' | 'teacher' = options.role || (hasAnyOwner ? 'teacher' : 'owner')
  const teacher = ensureTeacherAccount({
    teacherId: options.teacherId,
    displayName: options.displayName,
    role,
  })

  if (options.displayName) {
    const cleanName = cleanText(options.displayName, 60)
    if (cleanName && cleanName !== teacher.display_name) {
      db.prepare('UPDATE teacher_accounts SET display_name = ?, updated_at = ? WHERE id = ?').run(cleanName, now, teacher.id)
      teacher.display_name = cleanName
    }
  }

  let plaintext: string
  let normalized: string
  let prefix: string
  if (options.customPlaintextCode) {
    normalized = normalizeTeacherAccessCode(options.customPlaintextCode)
    if (normalized.length < 8) {
      throw new Error('رمز دخول المعلم يجب أن لا يقل عن 8 أحرف أو أرقام')
    }
    plaintext = options.customPlaintextCode.trim()
    prefix = buildCodePrefix(plaintext)
  } else {
    const gen = generateStrongTeacherCode()
    plaintext = gen.plaintext
    normalized = gen.normalized
    prefix = gen.prefix
  }

  const codeId = `tac_${crypto.randomBytes(8).toString('hex')}`
  const lookupHmac = computeCodeLookupHmac(normalized)
  const codeHash = hashTeacherCode(normalized)
  const label = cleanText(options.label, 80) || 'الرمز الأساسي'

  db.prepare(`
    INSERT INTO teacher_access_codes (
      id, teacher_id, code_prefix, lookup_hmac, code_hash, label, status, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(codeId, teacher.id, prefix, lookupHmac, codeHash, label, options.createdBy || null, now)

  if (teacher.status !== 'active') {
    db.prepare("UPDATE teacher_accounts SET status = 'active', updated_at = ? WHERE id = ?").run(now, teacher.id)
    teacher.status = 'active'
  }

  return {
    teacher,
    plaintextCode: plaintext,
    codeRecord: {
      id: codeId,
      teacherId: teacher.id,
      teacherName: teacher.display_name,
      teacherRole: teacher.role === 'owner' ? 'owner' : 'teacher',
      teacherStatus: teacher.status,
      codePrefix: prefix,
      label,
      status: 'active',
      createdAt: now,
      lastUsedAt: null,
      revokedAt: null,
      rotatedFromId: null,
    },
  }
}

export function rotateTeacherAccessCode(options: {
  teacherId: string
  label?: string
  actorId?: string | null
}): {
  teacher: TeacherAccountRow
  codeRecord: PublicTeacherCodeInfo
  plaintextCode: string
} {
  const db = getDb()
  const now = new Date().toISOString()
  const teacher = db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(options.teacherId) as
    | TeacherAccountRow
    | undefined
  if (!teacher) {
    throw new Error('حساب المعلم غير موجود')
  }

  const prevActive = db
    .prepare("SELECT id, label FROM teacher_access_codes WHERE teacher_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1")
    .get(teacher.id) as { id: string; label: string } | undefined

  const gen = generateStrongTeacherCode()
  const codeId = `tac_${crypto.randomBytes(8).toString('hex')}`
  const lookupHmac = computeCodeLookupHmac(gen.normalized)
  const codeHash = hashTeacherCode(gen.normalized)
  const label = cleanText(options.label, 80) || prevActive?.label || 'رمز محدث'

  db.exec('BEGIN')
  try {
    db.prepare(`
      UPDATE teacher_access_codes
      SET status = 'revoked', revoked_at = ?
      WHERE teacher_id = ? AND status = 'active'
    `).run(now, teacher.id)

    db.prepare(`
      INSERT INTO teacher_access_codes (
        id, teacher_id, code_prefix, lookup_hmac, code_hash, label, status, created_by, created_at, rotated_from_id
      ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(codeId, teacher.id, gen.prefix, lookupHmac, codeHash, label, options.actorId || null, now, prevActive?.id || null)

    db.prepare(`
      UPDATE teacher_accounts
      SET session_version = session_version + 1, status = 'active', updated_at = ?
      WHERE id = ?
    `).run(now, teacher.id)

    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }

  const updatedTeacher = db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(teacher.id) as unknown as TeacherAccountRow
  return {
    teacher: updatedTeacher,
    plaintextCode: gen.plaintext,
    codeRecord: {
      id: codeId,
      teacherId: updatedTeacher.id,
      teacherName: updatedTeacher.display_name,
      teacherRole: updatedTeacher.role === 'owner' ? 'owner' : 'teacher',
      teacherStatus: updatedTeacher.status,
      codePrefix: gen.prefix,
      label,
      status: 'active',
      createdAt: now,
      lastUsedAt: null,
      revokedAt: null,
      rotatedFromId: prevActive?.id || null,
    },
  }
}

export function revokeTeacherAccessCode(options: {
  codeId?: string
  teacherId?: string
}): { revokedCount: number; teacherId: string } {
  const db = getDb()
  const now = new Date().toISOString()

  let targetTeacherId = options.teacherId || ''
  let revokedCount = 0

  if (options.codeId) {
    const row = db.prepare('SELECT * FROM teacher_access_codes WHERE id = ?').get(options.codeId) as
      | TeacherAccessCodeRow
      | undefined
    if (!row) {
      throw new Error('الرمز غير موجود')
    }
    targetTeacherId = row.teacher_id
    if (row.status === 'active') {
      db.prepare("UPDATE teacher_access_codes SET status = 'revoked', revoked_at = ? WHERE id = ?").run(now, row.id)
      revokedCount = 1
    }
  } else if (targetTeacherId) {
    const res = db
      .prepare("UPDATE teacher_access_codes SET status = 'revoked', revoked_at = ? WHERE teacher_id = ? AND status = 'active'")
      .run(now, targetTeacherId)
    revokedCount = Number(res.changes || 0)
  } else {
    throw new Error('يجب تحديد معرّف الرمز أو المعلم')
  }

  if (targetTeacherId) {
    db.prepare('UPDATE teacher_accounts SET session_version = session_version + 1, updated_at = ? WHERE id = ?').run(
      now,
      targetTeacherId,
    )
  }

  return { revokedCount, teacherId: targetTeacherId }
}

export function verifyTeacherAccessCode(rawCode: unknown): {
  ok: boolean
  teacher?: TeacherAccountRow
  codeId?: string
  reason?: string
} {
  const normalized = normalizeTeacherAccessCode(rawCode)
  if (!normalized || normalized.length < 6 || normalized.length > 128) {
    verifyTeacherCodeHash('invalid-code', DUMMY_HASH)
    return { ok: false, reason: 'INVALID_TEACHER_CODE' }
  }

  const db = getDb()
  const lookupHmac = computeCodeLookupHmac(normalized)
  let match = db
    .prepare("SELECT * FROM teacher_access_codes WHERE lookup_hmac = ? AND status = 'active' LIMIT 1")
    .get(lookupHmac) as TeacherAccessCodeRow | undefined

  if (!match) {
    // Fallback scrypt check if pepper was changed externally (bounded to active codes)
    const activeCodes = db
      .prepare("SELECT * FROM teacher_access_codes WHERE status = 'active' ORDER BY created_at DESC LIMIT 50")
      .all() as unknown as TeacherAccessCodeRow[]
    let found: TeacherAccessCodeRow | undefined
    for (const candidate of activeCodes) {
      if (verifyTeacherCodeHash(normalized, candidate.code_hash)) {
        found = candidate
        break
      }
    }
    if (!found) {
      if (activeCodes.length === 0) verifyTeacherCodeHash(normalized, DUMMY_HASH)
      return { ok: false, reason: 'INVALID_TEACHER_CODE' }
    }
    match = found
  } else if (!verifyTeacherCodeHash(normalized, match.code_hash)) {
    return { ok: false, reason: 'INVALID_TEACHER_CODE' }
  }

  const teacher = db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(match.teacher_id) as
    | TeacherAccountRow
    | undefined
  if (!teacher || teacher.status !== 'active') {
    return { ok: false, reason: 'ACCOUNT_DISABLED' }
  }

  const now = new Date().toISOString()
  db.prepare('UPDATE teacher_access_codes SET last_used_at = ? WHERE id = ?').run(now, match.id)
  db.prepare('UPDATE teacher_accounts SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, teacher.id)

  const freshTeacher = db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(teacher.id) as unknown as TeacherAccountRow
  return { ok: true, teacher: freshTeacher, codeId: match.id }
}

export function listTeacherAccessCodes(options: {
  viewerId: string
  isOwner: boolean
}): {
  teachers: Array<{
    id: string
    displayName: string
    role: 'owner' | 'teacher'
    status: string
    createdAt: string
    lastLoginAt: string | null
  }>
  codes: PublicTeacherCodeInfo[]
} {
  const db = getDb()
  const teachersRows = (
    options.isOwner
      ? db.prepare('SELECT * FROM teacher_accounts ORDER BY created_at ASC').all()
      : db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').all(options.viewerId)
  ) as unknown as TeacherAccountRow[]

  const codeRows = (
    options.isOwner
      ? db.prepare(`
          SELECT c.*, t.display_name AS teacher_name, t.role AS teacher_role, t.status AS teacher_status
          FROM teacher_access_codes c
          JOIN teacher_accounts t ON t.id = c.teacher_id
          ORDER BY c.created_at DESC
        `).all()
      : db.prepare(`
          SELECT c.*, t.display_name AS teacher_name, t.role AS teacher_role, t.status AS teacher_status
          FROM teacher_access_codes c
          JOIN teacher_accounts t ON t.id = c.teacher_id
          WHERE c.teacher_id = ?
          ORDER BY c.created_at DESC
        `).all(options.viewerId)
  ) as unknown as Array<
    TeacherAccessCodeRow & { teacher_name: string; teacher_role: string; teacher_status: string }
  >

  return {
    teachers: teachersRows.map((t) => ({
      id: t.id,
      displayName: t.display_name,
      role: t.role === 'owner' ? 'owner' : 'teacher',
      status: t.status,
      createdAt: t.created_at,
      lastLoginAt: t.last_login_at,
    })),
    codes: codeRows.map((r) => ({
      id: r.id,
      teacherId: r.teacher_id,
      teacherName: r.teacher_name,
      teacherRole: r.teacher_role === 'owner' ? 'owner' : 'teacher',
      teacherStatus: r.teacher_status,
      codePrefix: r.code_prefix,
      label: r.label,
      status: r.status === 'active' ? 'active' : 'revoked',
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
      revokedAt: r.revoked_at,
      rotatedFromId: r.rotated_from_id,
    })),
  }
}

export function updateTeacherDisplayName(teacherId: string, displayName: string): TeacherAccountRow {
  const db = getDb()
  const clean = cleanText(displayName, 60)
  if (!clean) {
    throw new Error('اسم المعلم مطلوب')
  }
  const now = new Date().toISOString()
  db.prepare('UPDATE teacher_accounts SET display_name = ?, updated_at = ? WHERE id = ?').run(clean, now, teacherId)
  const row = db.prepare('SELECT * FROM teacher_accounts WHERE id = ?').get(teacherId) as TeacherAccountRow | undefined
  if (!row) {
    throw new Error('حساب المعلم غير موجود')
  }
  return row
}

export function ensureInitialTeacherFromEnv(): boolean {
  const envCode = process.env.INITIAL_TEACHER_ACCESS_CODE?.trim()
  if (!envCode) return false

  const db = getDb()
  const hasActive = db.prepare("SELECT 1 FROM teacher_access_codes WHERE status = 'active' LIMIT 1").get()
  if (hasActive) return false

  const normalized = normalizeTeacherAccessCode(envCode)
  if (normalized.length < 8) {
    console.warn('[auth] INITIAL_TEACHER_ACCESS_CODE ignored because it is shorter than 8 characters.')
    return false
  }

  createTeacherWithAccessCode({
    displayName: cleanText(process.env.INITIAL_TEACHER_NAME, 60) || 'معلم الفصل',
    role: 'owner',
    label: 'الرمز الأساسي الأولي',
    customPlaintextCode: envCode,
  })
  console.log('[auth] Initialized primary teacher access code from INITIAL_TEACHER_ACCESS_CODE environment variable.')
  return true
}
