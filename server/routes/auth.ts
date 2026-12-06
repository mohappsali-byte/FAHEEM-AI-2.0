import crypto from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { getDb, getTeamConfig, saveTeamConfig, checkRateLimit, recordRateLimitFailure, clearRateLimit } from '../db.js'
import {
  resolveActor,
  resolveTeacherSessionWithMeta,
  resolveStudentActor,
  hasRequestAuthCredentials,
  hashPin,
  verifyPin,
  signStudentToken,
  setStudentCookie,
  clearStudentCookie,
  signTeacherSessionToken,
  setTeacherCookie,
  clearTeacherCookie,
  revokeRequestTokens,
  checkCsrfIfCookieAuth,
  getClientIp,
  requireTeacher,
  requireTeacherOwner,
  teacherActorFromAccount,
  STUDENT_COOKIE_NAME,
  type ActorUser,
} from '../auth.js'
import {
  verifyTeacherAccessCode,
  createTeacherWithAccessCode,
  rotateTeacherAccessCode,
  revokeTeacherAccessCode,
  listTeacherAccessCodes,
  updateTeacherDisplayName,
  getActiveTeacherAccount,
} from '../teacher-codes.js'
import {
  cleanText,
  normalizeHandle,
  normalizeSecret,
  validateSecret,
  isValidId,
} from '../validation.js'

const RATE_WINDOW_MS = 15 * 60 * 1000
const LOCK_MS = 5 * 60 * 1000
const TEACHER_LOGIN_IP_MAX = 5
const TEACHER_LOGIN_IP_LOCK_MS = 10 * 60 * 1000
const TEACHER_LOGIN_GLOBAL_MAX = 30
const TEACHER_LOGIN_GLOBAL_LOCK_MS = 5 * 60 * 1000

const RESERVED_HANDLES = new Set(['admin', 'owner', 'teacher', 'system', 'root', 'faheem'])

interface StudentRow {
  user_id: string
  handle: string
  display_name: string
  pin_hash: string
  role: string
  disabled_role: string | null
  list: string
  status: string
  avatar_url: string | null
  joined_at: string
  last_login_at: string | null
}

function publicMember(row: StudentRow | undefined | null) {
  if (!row) return null
  return {
    userId: row.user_id,
    handle: row.handle,
    displayName: row.display_name,
    role: row.role,
    disabledRole: row.disabled_role || undefined,
    list: row.list === 'team' ? 'team' : 'users',
    status: row.status,
    avatarUrl: row.avatar_url || null,
    joinedAt: row.joined_at,
    lastLoginAt: row.last_login_at,
  }
}

function userFromRow(row: StudentRow) {
  return {
    id: row.user_id,
    kind: 'student' as const,
    email: null,
    displayName: row.display_name || row.handle,
    avatarUrl: row.avatar_url || null,
    teamLogin: row.list !== 'users',
    role: row.role || 'student',
    list: row.list === 'team' ? 'team' : 'users',
    isOwner: false,
    handle: row.handle,
  }
}

function generateTempSecret(pinMode: boolean): string {
  if (pinMode) {
    let out = ''
    for (let i = 0; i < 6; i += 1) {
      out += String(crypto.randomInt(0, 10))
    }
    return out
  }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  let out = ''
  for (let i = 0; i < 8; i += 1) {
    out += alphabet[crypto.randomInt(0, alphabet.length)]
  }
  return out
}

function generateUserId(): string {
  return `stu_${crypto.randomBytes(8).toString('hex')}`
}

function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < 8; i += 1) {
    out += alphabet[crypto.randomInt(0, alphabet.length)]
  }
  return out
}

function buildInviteUrl(req: Request, code: string): string {
  const host = req.headers.host
  const proto = String(req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http')).split(',')[0].trim()
  if (host) return `${proto}://${host}/#/?join=${encodeURIComponent(code)}`
  return `#/?join=${encodeURIComponent(code)}`
}

function httpError(status: number, code: string, error: string, extra?: Record<string, unknown>) {
  const err = new Error(error) as Error & { status: number; code: string; extra?: Record<string, unknown> }
  err.status = status
  err.code = code
  err.extra = extra
  return err
}

function ensureTeacher(actor: ActorUser | null): ActorUser {
  if (!actor) throw httpError(401, 'AUTH_REQUIRED', 'Authentication required')
  if (actor.kind !== 'teacher') throw httpError(403, 'FORBIDDEN', 'Teacher authorization required')
  return actor
}

function sanitizeSafeRole(raw: unknown, list: 'team' | 'users', defaultRole: string): string {
  const r = cleanText(raw, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '')
  if (!r || r === 'owner' || r === 'admin' || r === 'teacher') {
    return list === 'users' ? (defaultRole || 'student') : 'member'
  }
  return r
}

async function runTeamAction(action: string, params: Record<string, unknown>, req: Request, res: Response): Promise<unknown> {
  const db = getDb()
  const cfg = getTeamConfig()
  const actor = await resolveActor(req)
  const ip = getClientIp(req)
  const now = new Date().toISOString()

  switch (action) {
    case 'config': {
      return {
        selfSignup: !!cfg.selfSignup,
        loginConfig: { ...cfg.loginConfig },
        signup: { ...cfg.signup },
        usersList: true,
        lists: true,
      }
    }

    case 'session': {
      const studentActor = await resolveStudentActor(req)
      if (!studentActor || studentActor.kind !== 'student') {
        return { signedIn: false, user: null, member: null }
      }
      const row = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(studentActor.id) as StudentRow | undefined
      const token = signStudentToken(studentActor.id)
      return { signedIn: true, user: { ...studentActor, token }, member: publicMember(row), token }
    }

    case 'canManage': {
      return { canManage: actor?.kind === 'teacher' }
    }

    case 'currentMember': {
      if (!actor || actor.kind !== 'student') return { member: null }
      const row = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(actor.id) as StudentRow | undefined
      return { member: publicMember(row) }
    }

    case 'teamGroupId': {
      return { groupId: 'faheem-class' }
    }

    case 'usersGroupId': {
      return { groupId: 'faheem-class' }
    }

    case 'seatUsage': {
      ensureTeacher(actor)
      const row = db.prepare("SELECT COUNT(*) as cnt FROM student_accounts WHERE list = 'team' AND status != 'pending'").get() as { cnt: number }
      return { used: row?.cnt || 0, limit: null }
    }

    case 'login': {
      const isPhone = cfg.loginConfig.loginName === 'phone'
      const handle = normalizeHandle(params.handle, isPhone)
      const secret = normalizeSecret(params.password ?? params.pin ?? params.secret)

      const ipBucket = `login:ip:${ip}`
      const acctBucket = `login:acct:${ip}:${handle || 'empty'}`

      const ipGate = checkRateLimit(ipBucket, 20, RATE_WINDOW_MS)
      if (!ipGate.allowed) {
        res.setHeader('Retry-After', String(ipGate.retryAfterSec))
        throw httpError(429, 'RATE_LIMITED', 'Too many login attempts. Please wait and try again.', {
          retryAfterSec: ipGate.retryAfterSec,
        })
      }
      const acctGate = checkRateLimit(acctBucket, 5, RATE_WINDOW_MS)
      if (!acctGate.allowed) {
        res.setHeader('Retry-After', String(acctGate.retryAfterSec))
        throw httpError(429, 'RATE_LIMITED', 'Too many failed attempts for this account.', {
          retryAfterSec: acctGate.retryAfterSec,
        })
      }

      if (!handle || !secret) {
        recordRateLimitFailure(ipBucket, 20, RATE_WINDOW_MS, LOCK_MS)
        recordRateLimitFailure(acctBucket, 5, RATE_WINDOW_MS, LOCK_MS)
        throw httpError(401, 'INVALID_CREDENTIALS', 'Invalid username or password')
      }

      const row = db.prepare('SELECT * FROM student_accounts WHERE handle = ?').get(handle) as StudentRow | undefined
      if (!row || !verifyPin(secret, row.pin_hash)) {
        recordRateLimitFailure(ipBucket, 20, RATE_WINDOW_MS, LOCK_MS)
        recordRateLimitFailure(acctBucket, 5, RATE_WINDOW_MS, LOCK_MS)
        throw httpError(401, 'INVALID_CREDENTIALS', 'Invalid username or password')
      }

      if (row.status === 'pending') {
        throw httpError(403, 'PENDING_APPROVAL', 'Account is waiting for teacher approval')
      }
      if (row.status !== 'active') {
        throw httpError(403, 'ACCOUNT_DISABLED', 'Account is disabled')
      }

      clearRateLimit(acctBucket)
      revokeRequestTokens(req)
      db.prepare('UPDATE student_accounts SET last_login_at = ? WHERE user_id = ?').run(now, row.user_id)
      const fresh = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(row.user_id) as unknown as StudentRow
      const token = signStudentToken(fresh.user_id)
      clearTeacherCookie(res, req)
      setStudentCookie(res, req, token)
      const u = userFromRow(fresh)
      return { user: { ...u, token }, member: publicMember(fresh), token }
    }

    case 'signUp':
    case 'signup': {
      const ipBucket = `signup:ip:${ip}`
      const ipGate = checkRateLimit(ipBucket, 12, RATE_WINDOW_MS)
      if (!ipGate.allowed) {
        res.setHeader('Retry-After', String(ipGate.retryAfterSec))
        throw httpError(429, 'RATE_LIMITED', 'Too many sign-ups. Please wait and try again.')
      }
      if (cfg.signup.signup === 'invite') {
        throw httpError(403, 'SIGNUPS_CLOSED', 'Sign-up is currently closed')
      }

      const isPhone = cfg.loginConfig.loginName === 'phone'
      const pinMode = !!cfg.loginConfig.pin
      const handle = normalizeHandle(params.handle, isPhone)
      if (isPhone) {
        if (handle.length < 6) throw httpError(400, 'INVALID_HANDLE', 'Phone number is too short')
      } else {
        if (handle.length < 3 || handle.length > 30) throw httpError(400, 'INVALID_HANDLE', 'Username must be 3-30 characters')
      }
      if (RESERVED_HANDLES.has(handle)) {
        throw httpError(409, 'HANDLE_TAKEN', 'Username already exists')
      }

      const secret = normalizeSecret(params.password ?? params.pin ?? params.secret)
      const secCheck = validateSecret(secret, pinMode)
      if (!secCheck.ok) {
        throw httpError(400, secCheck.code || 'INVALID_PASSWORD', secCheck.message || 'Invalid PIN or password')
      }

      const existing = db.prepare('SELECT 1 FROM student_accounts WHERE handle = ?').get(handle)
      const existingInvite = db.prepare('SELECT 1 FROM student_invites WHERE active = 1 AND handle = ?').get(handle)
      if (existing || existingInvite) {
        throw httpError(409, 'HANDLE_TAKEN', 'Username already exists')
      }

      recordRateLimitFailure(ipBucket, 12, RATE_WINDOW_MS, LOCK_MS)

      const allowedRoles = (cfg.signup.signupRoles || ['student']).filter(
        (r) => !['owner', 'admin', 'teacher'].includes(String(r).toLowerCase()),
      )
      const requestedRole = cleanText(params.role, 30)
      const role = allowedRoles.includes(requestedRole) ? requestedRole : 'student'
      const displayName = cleanText(params.displayName ?? params.name, 60) || handle
      const status = cfg.signup.signup === 'approval' ? 'pending' : 'active'
      const userId = generateUserId()

      db.prepare(`
        INSERT INTO student_accounts (user_id, handle, display_name, pin_hash, role, list, status, joined_at, last_login_at)
        VALUES (?, ?, ?, ?, ?, 'users', ?, ?, ?)
      `).run(userId, handle, displayName, hashPin(secret), role, status, now, status === 'active' ? now : null)

      const row = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as unknown as StudentRow
      if (status === 'pending') {
        return { status: 'pending', pending: true, member: publicMember(row) }
      }

      revokeRequestTokens(req)
      const token = signStudentToken(row.user_id)
      clearTeacherCookie(res, req)
      setStudentCookie(res, req, token)
      const u = userFromRow(row)
      return { status: 'active', user: { ...u, token }, member: publicMember(row), token }
    }

    case 'logout': {
      revokeRequestTokens(req)
      clearStudentCookie(res, req)
      clearTeacherCookie(res, req)
      return { ok: true }
    }

    case 'changePassword':
    case 'changePin': {
      if (!actor || actor.kind !== 'student') {
        throw httpError(401, 'AUTH_REQUIRED', 'Student sign-in required')
      }
      const row = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(actor.id) as StudentRow | undefined
      if (!row || row.status !== 'active') throw httpError(403, 'FORBIDDEN', 'Account unavailable')

      const curSecret = normalizeSecret(params.currentPassword ?? params.currentPin)
      if (!curSecret || !verifyPin(curSecret, row.pin_hash)) {
        throw httpError(401, 'INVALID_CREDENTIALS', 'Current PIN/password is incorrect')
      }
      const nextSecret = normalizeSecret(params.newPassword ?? params.newPin ?? params.password ?? params.pin)
      const secCheck = validateSecret(nextSecret, !!cfg.loginConfig.pin)
      if (!secCheck.ok) {
        throw httpError(400, secCheck.code || 'INVALID_PASSWORD', secCheck.message || 'Invalid new PIN/password')
      }
      db.prepare('UPDATE student_accounts SET pin_hash = ? WHERE user_id = ?').run(hashPin(nextSecret), row.user_id)
      return { ok: true }
    }

    case 'requestAccess': {
      if (!cfg.selfSignup) throw httpError(403, 'REQUESTS_CLOSED', 'Requests are currently closed')
      const isPhone = cfg.loginConfig.loginName === 'phone'
      const handle = normalizeHandle(params.handle, isPhone)
      if (handle.length < 3 || handle.length > 30) throw httpError(400, 'INVALID_HANDLE', 'Invalid username')
      if (RESERVED_HANDLES.has(handle)) throw httpError(409, 'HANDLE_TAKEN', 'Username already exists')

      const existing = db.prepare('SELECT 1 FROM student_accounts WHERE handle = ?').get(handle)
      if (existing) throw httpError(409, 'HANDLE_TAKEN', 'Username already exists')

      const secret = normalizeSecret(params.password ?? params.pin)
      const secCheck = validateSecret(secret, !!cfg.loginConfig.pin)
      if (!secCheck.ok) {
        throw httpError(400, secCheck.code || 'INVALID_PASSWORD', secCheck.message || 'Invalid PIN/password')
      }

      const displayName = cleanText(params.displayName, 60) || handle
      const userId = generateUserId()
      db.prepare(`
        INSERT INTO student_accounts (user_id, handle, display_name, pin_hash, role, list, status, joined_at)
        VALUES (?, ?, ?, ?, 'student', 'users', 'pending', ?)
      `).run(userId, handle, displayName, hashPin(secret), now)
      return { status: 'pending' }
    }

    case 'loginRoster': {
      if (!cfg.loginConfig.memberPicker && actor?.kind !== 'teacher') {
        throw httpError(403, 'FORBIDDEN', 'Member picker is disabled')
      }
      const rows = db.prepare(`
        SELECT user_id, handle, display_name
        FROM student_accounts
        WHERE status = 'active'
        ORDER BY display_name ASC
        LIMIT 80
      `).all() as Array<{ user_id: string; handle: string; display_name: string }>
      return {
        members: rows.map((r) => ({ userId: r.user_id, handle: r.handle, displayName: r.display_name })),
      }
    }

    case 'inviteInfo': {
      const code = cleanText(params.code, 32).toUpperCase()
      const inv = db.prepare('SELECT * FROM student_invites WHERE code = ? AND active = 1').get(code) as
        | { code: string; handle: string; role: string; list: string; label: string; expires_at: string | null }
        | undefined
      if (!inv) throw httpError(404, 'INVALID_INVITE', 'Invite code is invalid or expired')
      if (inv.expires_at && Date.parse(inv.expires_at) <= Date.now()) {
        throw httpError(410, 'INVALID_INVITE', 'Invite code has expired')
      }
      return {
        code: inv.code,
        handle: inv.handle,
        role: inv.role,
        list: inv.list,
        label: inv.label,
        assignedHandle: inv.handle,
      }
    }

    case 'acceptInvite': {
      const code = cleanText(params.code, 32).toUpperCase()
      const inv = db.prepare('SELECT * FROM student_invites WHERE code = ? AND active = 1').get(code) as
        | { code: string; handle: string; role: string; list: string; expires_at: string | null }
        | undefined
      if (!inv || (inv.expires_at && Date.parse(inv.expires_at) <= Date.now())) {
        throw httpError(404, 'INVALID_INVITE', 'Invite code is invalid or expired')
      }

      const isPhone = cfg.loginConfig.loginName === 'phone'
      const handle = inv.handle || normalizeHandle(params.handle, isPhone)
      if (!handle || handle.length < 3 || RESERVED_HANDLES.has(handle)) {
        throw httpError(400, 'INVALID_HANDLE', 'Invalid username')
      }
      const secret = normalizeSecret(params.password ?? params.pin)
      const secCheck = validateSecret(secret, !!cfg.loginConfig.pin)
      if (!secCheck.ok) {
        throw httpError(400, secCheck.code || 'INVALID_PASSWORD', secCheck.message || 'Invalid PIN/password')
      }
      const existing = db.prepare('SELECT 1 FROM student_accounts WHERE handle = ?').get(handle)
      if (existing) throw httpError(409, 'HANDLE_TAKEN', 'Username already exists')

      const displayName = cleanText(params.displayName, 60) || handle
      const userId = generateUserId()
      const safeList = inv.list === 'team' ? 'team' : 'users'
      const safeRole = sanitizeSafeRole(inv.role, safeList, cfg.signup.defaultRole)

      db.prepare(`
        INSERT INTO student_accounts (user_id, handle, display_name, pin_hash, role, list, status, joined_at, last_login_at)
        VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(userId, handle, displayName, hashPin(secret), safeRole, safeList, now, now)

      db.prepare('UPDATE student_invites SET active = 0 WHERE code = ?').run(code)
      const fresh = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as unknown as StudentRow
      revokeRequestTokens(req)
      const token = signStudentToken(fresh.user_id)
      clearTeacherCookie(res, req)
      setStudentCookie(res, req, token)
      const u = userFromRow(fresh)
      return { user: { ...u, token }, member: publicMember(fresh), token }
    }

    // ── Teacher-only management actions ──
    case 'setLoginConfig': {
      ensureTeacher(actor)
      if (params.pin !== undefined) cfg.loginConfig.pin = !!params.pin
      if (params.memberPicker !== undefined) cfg.loginConfig.memberPicker = !!params.memberPicker
      if (params.loginName === 'phone' || params.loginName === 'username') {
        cfg.loginConfig.loginName = params.loginName
      }
      saveTeamConfig(cfg)
      return { ok: true, loginConfig: { ...cfg.loginConfig } }
    }

    case 'setSignup': {
      ensureTeacher(actor)
      if (params.keep && cfg.signupConfigured) {
        return { ok: true, signup: { ...cfg.signup } }
      }
      if (params.signup === 'invite' || params.signup === 'approval' || params.signup === 'anyone') {
        cfg.signup.signup = params.signup
      }
      if (Array.isArray(params.signupRoles)) {
        const cleanRoles = params.signupRoles
          .map((r) => cleanText(r, 30))
          .filter((r) => r && !['owner', 'admin', 'teacher'].includes(r.toLowerCase()))
        cfg.signup.signupRoles = cleanRoles.length ? cleanRoles : ['student']
      }
      if (params.defaultRole !== undefined) {
        cfg.signup.defaultRole = sanitizeSafeRole(params.defaultRole, 'users', 'student')
      }
      cfg.signupConfigured = true
      saveTeamConfig(cfg)
      return { ok: true, signup: { ...cfg.signup } }
    }

    case 'setSelfSignup': {
      ensureTeacher(actor)
      cfg.selfSignup = !!params.enabled
      saveTeamConfig(cfg)
      return { ok: true, selfSignup: cfg.selfSignup }
    }

    case 'createMember': {
      ensureTeacher(actor)
      const list: 'team' | 'users' = params.list === 'team' ? 'team' : 'users'
      const isPhone = cfg.loginConfig.loginName === 'phone'
      const handle = normalizeHandle(params.handle, isPhone)
      if (handle.length < 3 || handle.length > 30 || RESERVED_HANDLES.has(handle)) {
        throw httpError(400, 'INVALID_HANDLE', 'Invalid username')
      }
      const exists = db.prepare('SELECT 1 FROM student_accounts WHERE handle = ?').get(handle)
      const invExists = db.prepare('SELECT 1 FROM student_invites WHERE active = 1 AND handle = ?').get(handle)
      if (exists || invExists) {
        throw httpError(409, 'HANDLE_TAKEN', 'Username already exists')
      }

      const rawSecret = params.password ?? params.pin
      const generated = !rawSecret
      const secret = generated ? generateTempSecret(!!cfg.loginConfig.pin) : normalizeSecret(rawSecret)
      const secCheck = validateSecret(secret, !!cfg.loginConfig.pin)
      if (!secCheck.ok) {
        throw httpError(400, secCheck.code || 'INVALID_PASSWORD', secCheck.message || 'Invalid PIN/password')
      }

      const role = sanitizeSafeRole(params.role, list, cfg.signup.defaultRole)
      const displayName = cleanText(params.displayName, 60) || handle
      const userId = generateUserId()
      db.prepare(`
        INSERT INTO student_accounts (user_id, handle, display_name, pin_hash, role, list, status, joined_at)
        VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
      `).run(userId, handle, displayName, hashPin(secret), role, list, now)

      const created = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as unknown as StudentRow
      return {
        userId: created.user_id,
        handle: created.handle,
        role: created.role,
        list: created.list,
        ...(generated ? { password: secret, tempPassword: secret } : {}),
        member: publicMember(created),
      }
    }

    case 'bulkCreateMembers': {
      ensureTeacher(actor)
      const rowsInput = Array.isArray(params.rows) ? params.rows.slice(0, 100) : []
      const list: 'team' | 'users' = params.list === 'team' ? 'team' : 'users'
      const isPhone = cfg.loginConfig.loginName === 'phone'
      const createdList: Array<Record<string, unknown>> = []
      const failed: Array<Record<string, unknown>> = []

      for (const item of rowsInput) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const handle = normalizeHandle(rec.handle, isPhone)
        if (handle.length < 3 || handle.length > 30 || RESERVED_HANDLES.has(handle)) {
          failed.push({ handle: rec.handle, reason: 'INVALID_HANDLE' })
          continue
        }
        const exists = db.prepare('SELECT 1 FROM student_accounts WHERE handle = ?').get(handle)
        if (exists) {
          failed.push({ handle, reason: 'HANDLE_TAKEN' })
          continue
        }
        const rawSecret = rec.password ?? rec.pin
        const secret = rawSecret ? normalizeSecret(rawSecret) : generateTempSecret(!!cfg.loginConfig.pin)
        const secCheck = validateSecret(secret, !!cfg.loginConfig.pin)
        if (!secCheck.ok) {
          failed.push({ handle, reason: secCheck.code || 'INVALID_PASSWORD' })
          continue
        }
        const role = sanitizeSafeRole(rec.role, list, cfg.signup.defaultRole)
        const displayName = cleanText(rec.displayName, 60) || handle
        const userId = generateUserId()
        db.prepare(`
          INSERT INTO student_accounts (user_id, handle, display_name, pin_hash, role, list, status, joined_at)
          VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
        `).run(userId, handle, displayName, hashPin(secret), role, list, now)

        createdList.push({
          userId,
          handle,
          displayName,
          role,
          list,
          password: secret,
        })
      }

      return { created: createdList, failed }
    }

    case 'listMembers': {
      ensureTeacher(actor)
      const listFilter = params.list === 'team' || params.list === 'users' ? params.list : null
      const rows = (
        listFilter
          ? db.prepare("SELECT * FROM student_accounts WHERE status != 'pending' AND list = ? ORDER BY joined_at DESC").all(listFilter)
          : db.prepare("SELECT * FROM student_accounts WHERE status != 'pending' ORDER BY joined_at DESC").all()
      ) as unknown as StudentRow[]
      return {
        members: rows.map(publicMember),
        nextCursor: null,
        hasMore: false,
      }
    }

    case 'listPending': {
      ensureTeacher(actor)
      const listFilter = params.list === 'team' || params.list === 'users' ? params.list : null
      const rows = (
        listFilter
          ? db.prepare("SELECT * FROM student_accounts WHERE status = 'pending' AND list = ? ORDER BY joined_at DESC").all(listFilter)
          : db.prepare("SELECT * FROM student_accounts WHERE status = 'pending' ORDER BY joined_at DESC").all()
      ) as unknown as StudentRow[]
      return {
        pending: rows.map(publicMember),
      }
    }

    case 'approveMember': {
      ensureTeacher(actor)
      const userId = cleanText(params.userId, 128)
      if (!isValidId(userId)) throw httpError(400, 'BAD_REQUEST', 'Invalid userId')
      const targetList: 'team' | 'users' = params.list === 'team' ? 'team' : 'users'
      const role = sanitizeSafeRole(params.role, targetList, cfg.signup.defaultRole)
      db.prepare("UPDATE student_accounts SET status = 'active', role = ?, list = ? WHERE user_id = ?").run(role, targetList, userId)
      const updated = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as StudentRow | undefined
      return { member: publicMember(updated) }
    }

    case 'rejectMember': {
      ensureTeacher(actor)
      const userId = cleanText(params.userId, 128)
      if (!isValidId(userId)) throw httpError(400, 'BAD_REQUEST', 'Invalid userId')
      db.prepare("DELETE FROM student_accounts WHERE user_id = ? AND status = 'pending'").run(userId)
      return { ok: true }
    }

    case 'rejectAllPending': {
      ensureTeacher(actor)
      db.prepare("DELETE FROM student_accounts WHERE status = 'pending'").run()
      return { ok: true }
    }

    case 'createInvite': {
      ensureTeacher(actor)
      const list: 'team' | 'users' = params.list === 'team' ? 'team' : 'users'
      const isPhone = cfg.loginConfig.loginName === 'phone'
      const handle = normalizeHandle(params.handle, isPhone)
      if (handle.length < 3 || handle.length > 30 || RESERVED_HANDLES.has(handle)) {
        throw httpError(400, 'INVALID_HANDLE', 'Invalid username')
      }
      const exists = db.prepare('SELECT 1 FROM student_accounts WHERE handle = ?').get(handle)
      const invExists = db.prepare('SELECT 1 FROM student_invites WHERE active = 1 AND handle = ?').get(handle)
      if (exists || invExists) {
        throw httpError(409, 'HANDLE_TAKEN', 'Username already exists')
      }

      const code = generateInviteCode()
      const role = sanitizeSafeRole(params.role, list, cfg.signup.defaultRole)
      const label = cleanText(params.label, 80)
      const expiresIn = typeof params.expiresIn === 'number' && params.expiresIn > 0 ? params.expiresIn : 0
      const expiresAt = expiresIn ? new Date(Date.now() + expiresIn).toISOString() : null

      db.prepare(`
        INSERT INTO student_invites (code, handle, role, list, label, active, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      `).run(code, handle, role, list, label, now, expiresAt)

      return {
        code,
        handle,
        role,
        list,
        label,
        active: true,
        createdAt: now,
        expiresAt,
        url: buildInviteUrl(req, code),
      }
    }

    case 'listInvites': {
      ensureTeacher(actor)
      const listFilter = params.list === 'team' || params.list === 'users' ? params.list : null
      const rows = (
        listFilter
          ? db.prepare('SELECT * FROM student_invites WHERE active = 1 AND list = ? ORDER BY created_at DESC').all(listFilter)
          : db.prepare('SELECT * FROM student_invites WHERE active = 1 ORDER BY created_at DESC').all()
      ) as Array<{ code: string; handle: string; role: string; list: string; label: string; created_at: string; expires_at: string | null }>

      return {
        invites: rows.map((r) => ({
          code: r.code,
          handle: r.handle,
          role: r.role,
          list: r.list,
          label: r.label,
          active: true,
          createdAt: r.created_at,
          expiresAt: r.expires_at,
          url: buildInviteUrl(req, r.code),
        })),
        nextCursor: null,
        hasMore: false,
      }
    }

    case 'revokeInvite': {
      ensureTeacher(actor)
      const code = cleanText(params.code, 32).toUpperCase()
      db.prepare('UPDATE student_invites SET active = 0 WHERE code = ?').run(code)
      return { ok: true }
    }

    case 'setRole': {
      ensureTeacher(actor)
      const userId = cleanText(params.userId, 128)
      if (!isValidId(userId)) throw httpError(400, 'BAD_REQUEST', 'Invalid userId')
      const existing = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as StudentRow | undefined
      if (!existing) throw httpError(404, 'NOT_FOUND', 'Member not found')
      const list: 'team' | 'users' = existing.list === 'team' ? 'team' : 'users'
      const role = sanitizeSafeRole(params.role, list, cfg.signup.defaultRole)
      db.prepare('UPDATE student_accounts SET role = ? WHERE user_id = ?').run(role, userId)
      const updated = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as unknown as StudentRow
      return { member: publicMember(updated) }
    }

    case 'setStatus': {
      ensureTeacher(actor)
      const userId = cleanText(params.userId, 128)
      if (!isValidId(userId)) throw httpError(400, 'BAD_REQUEST', 'Invalid userId')
      const existing = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as StudentRow | undefined
      if (!existing) throw httpError(404, 'NOT_FOUND', 'Member not found')
      const status = params.status === 'disabled' ? 'disabled' : 'active'
      db.prepare('UPDATE student_accounts SET status = ? WHERE user_id = ?').run(status, userId)
      const updated = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as unknown as StudentRow
      return { member: publicMember(updated) }
    }

    case 'resetPassword': {
      ensureTeacher(actor)
      const userId = cleanText(params.userId, 128)
      if (!isValidId(userId)) throw httpError(400, 'BAD_REQUEST', 'Invalid userId')
      const existing = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as StudentRow | undefined
      if (!existing) throw httpError(404, 'NOT_FOUND', 'Member not found')
      const rawSecret = params.newPassword ?? params.password ?? params.pin
      const secret = rawSecret ? normalizeSecret(rawSecret) : generateTempSecret(!!cfg.loginConfig.pin)
      const secCheck = validateSecret(secret, !!cfg.loginConfig.pin)
      if (!secCheck.ok) {
        throw httpError(400, secCheck.code || 'INVALID_PASSWORD', secCheck.message || 'Invalid PIN/password')
      }
      db.prepare('UPDATE student_accounts SET pin_hash = ? WHERE user_id = ?').run(hashPin(secret), userId)
      return { ok: true, password: secret, tempPassword: secret }
    }

    case 'deleteMember': {
      ensureTeacher(actor)
      const userId = cleanText(params.userId, 128)
      if (!isValidId(userId)) throw httpError(400, 'BAD_REQUEST', 'Invalid userId')
      db.prepare('DELETE FROM student_accounts WHERE user_id = ?').run(userId)
      return { ok: true }
    }

    case 'moveToList': {
      ensureTeacher(actor)
      const userId = cleanText(params.userId, 128)
      const targetList: 'team' | 'users' = params.list === 'team' ? 'team' : 'users'
      const role = sanitizeSafeRole(params.role, targetList, cfg.signup.defaultRole)
      db.prepare('UPDATE student_accounts SET list = ?, role = ? WHERE user_id = ?').run(targetList, role, userId)
      const updated = db.prepare('SELECT * FROM student_accounts WHERE user_id = ?').get(userId) as StudentRow | undefined
      return { member: publicMember(updated) }
    }

    case 'getRoleAccess': {
      ensureTeacher(actor)
      return {
        adminRoles: cfg.roleAccess.adminRoles || [],
        powers: cfg.roleAccess.powers || {},
        codePowers: cfg.roleAccess.codePowers || {},
        teamPowers: cfg.roleAccess.teamPowers || {},
      }
    }

    case 'setRoleAccess': {
      ensureTeacher(actor)
      if (Array.isArray(params.adminRoles)) cfg.roleAccess.adminRoles = params.adminRoles.map((r) => cleanText(r, 40)).filter(Boolean)
      if (params.powers && typeof params.powers === 'object') cfg.roleAccess.powers = params.powers as Record<string, string[]>
      if (params.codePowers && typeof params.codePowers === 'object') cfg.roleAccess.codePowers = params.codePowers as Record<string, string[]>
      if (params.teamPowers && typeof params.teamPowers === 'object') cfg.roleAccess.teamPowers = params.teamPowers as Record<string, string[]>
      saveTeamConfig(cfg)
      return { ok: true, ...cfg.roleAccess }
    }

    case 'setRolePowers': {
      ensureTeacher(actor)
      const role = cleanText(params.role, 40)
      if (role) {
        const list = Array.isArray(params.powers) ? params.powers.map((p) => cleanText(p, 40)).filter(Boolean) : []
        if (params.target === 'users' || params.list === 'users') {
          cfg.roleAccess.teamPowers[role] = list
        } else {
          cfg.roleAccess.powers[role] = list
        }
        saveTeamConfig(cfg)
      }
      return { ok: true, ...cfg.roleAccess }
    }

    case 'syncRoles': {
      ensureTeacher(actor)
      return { ok: true }
    }

    default:
      throw httpError(400, 'BAD_ACTION', `Unsupported auth action: ${action}`)
  }
}

export function createAuthRouter(): Router {
  const router = Router()

  router.get('/auth/teacher-status', (_req: Request, res: Response) => {
    res.status(410).json({
      isTeacher: false,
      error: 'تم استبدال تسجيل الدخول بالبريد الإلكتروني بنظام رمز دخول المعلم.',
      code: 'EMAIL_AUTH_DISABLED',
    })
  })

  router.post('/teacher-auth/login', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    const ip = getClientIp(req)
    const ipBucket = `teacher_login:ip:${ip}`
    const globalBucket = 'teacher_login:global'

    const ipGate = checkRateLimit(ipBucket, TEACHER_LOGIN_IP_MAX, RATE_WINDOW_MS)
    if (!ipGate.allowed) {
      res.setHeader('Retry-After', String(ipGate.retryAfterSec))
      res.status(429).json({
        error: `تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار ${Math.max(1, Math.ceil(ipGate.retryAfterSec / 60))} دقيقة ثم المحاولة مرة أخرى.`,
        code: 'RATE_LIMITED',
        retryAfterSec: ipGate.retryAfterSec,
      })
      return
    }

    const globalGate = checkRateLimit(globalBucket, TEACHER_LOGIN_GLOBAL_MAX, RATE_WINDOW_MS)
    if (!globalGate.allowed) {
      res.setHeader('Retry-After', String(globalGate.retryAfterSec))
      res.status(429).json({
        error: 'تم قفل محاولات دخول المعلم مؤقتاً لكثرة الطلبات. يرجى المحاولة لاحقاً.',
        code: 'RATE_LIMITED',
        retryAfterSec: globalGate.retryAfterSec,
      })
      return
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const rawCode = typeof body.code === 'string' ? body.code : ''

    const verification = verifyTeacherAccessCode(rawCode)
    if (!verification.ok || !verification.teacher) {
      recordRateLimitFailure(ipBucket, TEACHER_LOGIN_IP_MAX, RATE_WINDOW_MS, TEACHER_LOGIN_IP_LOCK_MS)
      recordRateLimitFailure(globalBucket, TEACHER_LOGIN_GLOBAL_MAX, RATE_WINDOW_MS, TEACHER_LOGIN_GLOBAL_LOCK_MS)
      res.status(401).json({
        error: 'رمز الدخول غير صحيح',
        code: 'INVALID_TEACHER_CODE',
      })
      return
    }

    clearRateLimit(ipBucket)
    clearRateLimit(globalBucket)
    revokeRequestTokens(req)
    clearStudentCookie(res, req)

    const teacherActor = teacherActorFromAccount(verification.teacher)
    const token = signTeacherSessionToken(teacherActor, verification.teacher.session_version)
    setTeacherCookie(res, req, token)

    res.json({
      signedIn: true,
      user: teacherActor,
      token,
    })
  })

  router.get('/teacher-auth/session', (req: Request, res: Response) => {
    const resolved = resolveTeacherSessionWithMeta(req)
    if (!resolved || resolved.actor.kind !== 'teacher') {
      res.json({ signedIn: false, user: null })
      return
    }
    const account = getActiveTeacherAccount(resolved.actor.id)
    if (!account) {
      clearTeacherCookie(res, req)
      res.json({ signedIn: false, user: null })
      return
    }
    if (req.cookies?.[STUDENT_COOKIE_NAME]) {
      clearStudentCookie(res, req)
    }

    const RENEW_THRESHOLD_MS = 4 * 60 * 60 * 1000
    let activeToken = resolved.token
    if (resolved.exp - Date.now() < RENEW_THRESHOLD_MS) {
      activeToken = signTeacherSessionToken(resolved.actor, account.session_version)
      setTeacherCookie(res, req, activeToken)
    }

    res.json({
      signedIn: true,
      user: resolved.actor,
      token: activeToken,
    })
  })

  router.post('/teacher-auth/logout', (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    revokeRequestTokens(req)
    clearTeacherCookie(res, req)
    clearStudentCookie(res, req)
    res.json({ ok: true })
  })

  router.patch('/teacher-auth/profile', requireTeacher, (req: Request, res: Response) => {
    const actor = (req as Request & { actor: ActorUser }).actor
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    try {
      const updated = updateTeacherDisplayName(actor.id, String(body.name ?? body.displayName ?? ''))
      const refreshed = teacherActorFromAccount(updated)
      const token = signTeacherSessionToken(refreshed, updated.session_version)
      setTeacherCookie(res, req, token)
      res.json({ ok: true, user: refreshed, token })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحديث الملف الشخصي'
      res.status(400).json({ error: msg, code: 'BAD_REQUEST' })
    }
  })

  router.get('/teacher-auth/codes', requireTeacher, (req: Request, res: Response) => {
    const actor = (req as Request & { actor: ActorUser }).actor
    const list = listTeacherAccessCodes({ viewerId: actor.id, isOwner: actor.isOwner })
    res.json(list)
  })

  router.post('/teacher-auth/codes/create', requireTeacherOwner, (req: Request, res: Response) => {
    const actor = (req as Request & { actor: ActorUser }).actor
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const displayName = cleanText(body.displayName ?? body.name, 60)
    if (!displayName) {
      res.status(400).json({ error: 'اسم المعلم مطلوب', code: 'BAD_REQUEST' })
      return
    }
    const role: 'owner' | 'teacher' = body.role === 'owner' ? 'owner' : 'teacher'
    const teacherId = body.teacherId ? cleanText(body.teacherId, 128) : undefined
    if (teacherId && !isValidId(teacherId)) {
      res.status(400).json({ error: 'معرّف المعلم غير صالح', code: 'BAD_REQUEST' })
      return
    }
    const label = cleanText(body.label, 80) || 'رمز دخول'
    try {
      const created = createTeacherWithAccessCode({
        displayName,
        role,
        teacherId,
        label,
        createdBy: actor.id,
      })
      res.status(201).json({
        teacher: {
          id: created.teacher.id,
          displayName: created.teacher.display_name,
          role: created.teacher.role === 'owner' ? 'owner' : 'teacher',
          status: created.teacher.status,
          createdAt: created.teacher.created_at,
        },
        codeRecord: created.codeRecord,
        plaintextCode: created.plaintextCode,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إنشاء رمز المعلم'
      res.status(400).json({ error: msg, code: 'BAD_REQUEST' })
    }
  })

  router.post('/teacher-auth/codes/rotate', requireTeacher, (req: Request, res: Response) => {
    const actor = (req as Request & { actor: ActorUser }).actor
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const targetTeacherId = cleanText(body.teacherId, 128) || actor.id
    if (!isValidId(targetTeacherId)) {
      res.status(400).json({ error: 'معرّف المعلم غير صالح', code: 'BAD_REQUEST' })
      return
    }
    if (targetTeacherId !== actor.id && !actor.isOwner) {
      res.status(403).json({ error: 'غير مصرح لك بتغيير رمز معلم آخر', code: 'FORBIDDEN' })
      return
    }
    const label = cleanText(body.label, 80) || undefined
    try {
      const rotated = rotateTeacherAccessCode({
        teacherId: targetTeacherId,
        label,
        actorId: actor.id,
      })
      if (targetTeacherId === actor.id) {
        revokeRequestTokens(req)
        const refreshed = teacherActorFromAccount(rotated.teacher)
        const token = signTeacherSessionToken(refreshed, rotated.teacher.session_version)
        setTeacherCookie(res, req, token)
        res.json({
          codeRecord: rotated.codeRecord,
          plaintextCode: rotated.plaintextCode,
          user: refreshed,
          token,
        })
        return
      }
      res.json({
        codeRecord: rotated.codeRecord,
        plaintextCode: rotated.plaintextCode,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تجديد رمز المعلم'
      res.status(400).json({ error: msg, code: 'BAD_REQUEST' })
    }
  })

  router.post('/teacher-auth/codes/revoke', requireTeacher, (req: Request, res: Response) => {
    const actor = (req as Request & { actor: ActorUser }).actor
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const codeId = body.codeId ? cleanText(body.codeId, 128) : undefined
    const teacherId = body.teacherId ? cleanText(body.teacherId, 128) : undefined
    const db = getDb()

    if (!codeId && !teacherId) {
      res.status(400).json({ error: 'يجب تحديد الرمز أو المعلم المراد إلغاؤه', code: 'BAD_REQUEST' })
      return
    }

    let resolvedTeacherId = teacherId || ''
    if (codeId) {
      const codeRow = db.prepare('SELECT teacher_id FROM teacher_access_codes WHERE id = ?').get(codeId) as
        | { teacher_id: string }
        | undefined
      if (!codeRow) {
        res.status(404).json({ error: 'الرمز غير موجود', code: 'NOT_FOUND' })
        return
      }
      resolvedTeacherId = codeRow.teacher_id
    }

    if (resolvedTeacherId !== actor.id && !actor.isOwner) {
      res.status(403).json({ error: 'غير مصرح لك بإلغاء رمز معلم آخر', code: 'FORBIDDEN' })
      return
    }

    if (resolvedTeacherId === actor.id && !body.confirmSelfRevoke) {
      const activeCntRow = db
        .prepare("SELECT COUNT(*) as cnt FROM teacher_access_codes WHERE teacher_id = ? AND status = 'active'")
        .get(actor.id) as { cnt: number }
      const revokingAllOwn = !codeId || (activeCntRow?.cnt || 0) <= 1
      if (revokingAllOwn) {
        res.status(400).json({
          error: 'لا يمكن إلغاء رمزك النشط الوحيد حتى لا تفقد الوصول. استخدم «تغيير الرمز» بدلاً من ذلك.',
          code: 'SELF_LOCKOUT_PREVENTED',
        })
        return
      }
    }

    try {
      const result = revokeTeacherAccessCode({ codeId, teacherId: resolvedTeacherId })
      const stillActive = db
        .prepare("SELECT 1 FROM teacher_access_codes WHERE teacher_id = ? AND status = 'active' LIMIT 1")
        .get(result.teacherId)
      if (!stillActive && result.teacherId === actor.id) {
        revokeRequestTokens(req)
        clearTeacherCookie(res, req)
      }
      res.json({ ok: true, revokedCount: result.revokedCount, teacherId: result.teacherId })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إلغاء الرمز'
      res.status(400).json({ error: msg, code: 'BAD_REQUEST' })
    }
  })

  router.get('/student-auth/config', async (req: Request, res: Response) => {
    try {
      const data = await runTeamAction('config', {}, req, res)
      res.json(data)
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      res.status(e.status || 500).json({ error: e.message || 'Server error', code: e.code || 'INTERNAL' })
    }
  })

  router.get('/student-auth/session', async (req: Request, res: Response) => {
    try {
      const data = await runTeamAction('session', {}, req, res)
      res.json(data)
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      res.status(e.status || 500).json({ error: e.message || 'Server error', code: e.code || 'INTERNAL' })
    }
  })

  router.get('/student-auth/login-roster', async (req: Request, res: Response) => {
    try {
      const data = await runTeamAction('loginRoster', {}, req, res)
      res.json(data)
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string }
      res.status(e.status || 500).json({ error: e.message || 'Server error', code: e.code || 'INTERNAL' })
    }
  })

  const restMap: Array<{ method: 'post' | 'get'; path: string; action: string }> = [
    { method: 'post', path: '/student-auth/login', action: 'login' },
    { method: 'post', path: '/student-auth/signup', action: 'signUp' },
    { method: 'post', path: '/student-auth/logout', action: 'logout' },
    { method: 'post', path: '/student-auth/change-pin', action: 'changePin' },
    { method: 'post', path: '/student-auth/request-access', action: 'requestAccess' },
    { method: 'post', path: '/student-auth/set-login-config', action: 'setLoginConfig' },
    { method: 'post', path: '/student-auth/set-signup', action: 'setSignup' },
    { method: 'post', path: '/student-auth/set-self-signup', action: 'setSelfSignup' },
  ]

  for (const route of restMap) {
    router[route.method](route.path, async (req: Request, res: Response) => {
      if (!checkCsrfIfCookieAuth(req, res)) return
      try {
        const params = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
        const data = await runTeamAction(route.action, params, req, res)
        res.json(data)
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
  }

  router.post('/student-auth/action', async (req: Request, res: Response) => {
    if (!checkCsrfIfCookieAuth(req, res)) return
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const action = typeof body.action === 'string' ? body.action : ''
    if (!action) {
      res.status(400).json({ error: 'Action is required', code: 'BAD_REQUEST' })
      return
    }
    try {
      const data = await runTeamAction(action, body, req, res)
      res.json(data)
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

  return router
}
