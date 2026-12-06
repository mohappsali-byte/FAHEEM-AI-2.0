import crypto from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import { getDb, getOrCreateSessionSecret, revokeTokenJti, isTokenRevoked } from './db.js'
import { getActiveTeacherAccount } from './teacher-codes.js'

export const STUDENT_COOKIE_NAME = 'faheem_student_session'
export const TEACHER_COOKIE_NAME = 'faheem_teacher_session'
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000
const TEACHER_COOKIE_TTL_MS = 8 * 60 * 60 * 1000

export interface ActorUser {
  id: string
  kind: 'teacher' | 'student'
  email: string | null
  displayName: string
  role: string
  list: 'team' | 'users'
  isOwner: boolean
  handle?: string
}

export function teacherActorFromAccount(account: {
  id: string
  display_name: string
  role: string
}): ActorUser {
  const role = account.role === 'owner' ? 'owner' : 'teacher'
  return {
    id: account.id,
    kind: 'teacher',
    email: null,
    displayName: account.display_name || (role === 'owner' ? 'معلم الفصل' : 'معلم'),
    role,
    list: 'team',
    isOwner: role === 'owner',
  }
}

export function signTeacherSessionToken(teacher: ActorUser, sessionVersion = 1): string {
  const secret = getOrCreateSessionSecret()
  const now = Date.now()
  const payload = {
    sub: teacher.id,
    name: teacher.displayName,
    role: teacher.role === 'owner' ? 'owner' : 'teacher',
    ver: sessionVersion,
    kind: 'teacher',
    iat: now,
    exp: now + TEACHER_COOKIE_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  }
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'FAHEEM_TEACHER' })).toString('base64url')
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest('base64url')
  return `faheem_t.${headerB64}.${payloadB64}.${sig}`
}

export function verifyTeacherSessionTokenWithMeta(
  token: string,
): { actor: ActorUser; exp: number; ver: number } | null {
  if (!token || !token.startsWith('faheem_t.')) return null
  const parts = token.split('.')
  if (parts.length !== 4) return null
  const [, headerB64, payloadB64, sig] = parts
  try {
    const secret = getOrCreateSessionSecret()
    const expectedSig = crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest()
    const actualSig = Buffer.from(sig, 'base64url')
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
      return null
    }
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: string
      name?: string
      role?: string
      ver?: number
      kind?: string
      exp?: number
      jti?: string
    }
    if (
      !payload?.sub ||
      !payload?.jti ||
      payload.kind !== 'teacher' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now() ||
      isTokenRevoked(payload.jti)
    ) {
      return null
    }

    const account = getActiveTeacherAccount(payload.sub)
    if (!account) {
      return null
    }
    const tokenVer = typeof payload.ver === 'number' ? payload.ver : 1
    if (account.session_version !== tokenVer) {
      return null
    }
    return {
      actor: teacherActorFromAccount(account),
      exp: payload.exp,
      ver: account.session_version,
    }
  } catch {
    return null
  }
}

export function verifyTeacherSessionToken(token: string): ActorUser | null {
  return verifyTeacherSessionTokenWithMeta(token)?.actor ?? null
}

export function hashPin(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPin(secret: string, stored: string): boolean {
  const parts = String(stored || '').split(':')
  if (parts.length !== 2) return false
  const [salt, hexHash] = parts
  if (!salt || !hexHash) return false
  try {
    const expected = Buffer.from(hexHash, 'hex')
    const actual = crypto.scryptSync(secret, salt, 64)
    if (expected.length !== actual.length) return false
    return crypto.timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

export function hashRosterCode(code: string): string {
  const secret = getOrCreateSessionSecret()
  return crypto.createHmac('sha256', secret).update(`roster:${code}`).digest('hex')
}

export function verifyRosterCode(code: string, storedHash: string): boolean {
  if (!code || !storedHash) return false
  try {
    const expected = Buffer.from(storedHash, 'hex')
    const actual = Buffer.from(hashRosterCode(code), 'hex')
    if (expected.length !== actual.length) return false
    return crypto.timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

export function signStudentToken(userId: string): string {
  const secret = getOrCreateSessionSecret()
  const now = Date.now()
  const payload = {
    sub: userId,
    iat: now,
    exp: now + TOKEN_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  }
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'FAHEEM' })).toString('base64url')
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest('base64url')
  return `faheem.${headerB64}.${payloadB64}.${sig}`
}

export function verifyStudentToken(token: string): ActorUser | null {
  if (!token || !token.startsWith('faheem.')) return null
  const parts = token.split('.')
  if (parts.length !== 4) return null
  const [, headerB64, payloadB64, sig] = parts
  try {
    const secret = getOrCreateSessionSecret()
    const expectedSig = crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest()
    const actualSig = Buffer.from(sig, 'base64url')
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
      return null
    }
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: string
      exp?: number
      jti?: string
    }
    if (
      !payload?.sub ||
      !payload?.jti ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now() ||
      isTokenRevoked(payload.jti)
    ) {
      return null
    }

    const db = getDb()
    const row = db.prepare(`
      SELECT user_id, handle, display_name, role, list, status
      FROM student_accounts
      WHERE user_id = ?
    `).get(payload.sub) as
      | { user_id: string; handle: string; display_name: string; role: string | null; list: string; status: string }
      | undefined

    if (!row || row.status !== 'active') return null

    return {
      id: row.user_id,
      kind: 'student',
      email: null,
      displayName: row.display_name || row.handle,
      role: row.role || 'student',
      list: row.list === 'team' ? 'team' : 'users',
      isOwner: false,
      handle: row.handle,
    }
  } catch {
    return null
  }
}

function revokeSignedToken(token: unknown): void {
  if (typeof token !== 'string' || (!token.startsWith('faheem.') && !token.startsWith('faheem_t.'))) return
  const parts = token.split('.')
  if (parts.length !== 4) return
  const [, headerB64, payloadB64, sig] = parts
  try {
    const secret = getOrCreateSessionSecret()
    const expectedSig = crypto.createHmac('sha256', secret).update(`${headerB64}.${payloadB64}`).digest()
    const actualSig = Buffer.from(sig, 'base64url')
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) return
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as { jti?: string; exp?: number }
    if (payload?.jti && typeof payload.exp === 'number' && payload.exp > Date.now()) {
      revokeTokenJti(payload.jti, payload.exp)
    }
  } catch { /* ignore malformed */ }
}

export function revokeRequestTokens(req: Request): void {
  revokeSignedToken(req.cookies?.[STUDENT_COOKIE_NAME])
  revokeSignedToken(req.cookies?.[TEACHER_COOKIE_NAME])
  revokeSignedToken(extractBearerToken(req))
}

export function revokeStudentRequestToken(req: Request): void {
  revokeSignedToken(req.cookies?.[STUDENT_COOKIE_NAME])
}

function isHttpsRequest(req: Request): boolean {
  const firstProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
  return req.secure || firstProto === 'https'
}

export function setStudentCookie(res: Response, req: Request, token: string): void {
  const secure = isHttpsRequest(req)
  res.cookie(STUDENT_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: TOKEN_TTL_MS,
    sameSite: secure ? 'none' : 'lax',
    secure,
    ...(secure ? { partitioned: true } : {}),
  } as Record<string, unknown>)
}

export function clearStudentCookie(res: Response, req: Request): void {
  const secure = isHttpsRequest(req)
  res.clearCookie(STUDENT_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
    ...(secure ? { partitioned: true } : {}),
  } as Record<string, unknown>)
}

export function setTeacherCookie(res: Response, req: Request, token: string): void {
  const secure = isHttpsRequest(req)
  res.cookie(TEACHER_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: TEACHER_COOKIE_TTL_MS,
    sameSite: secure ? 'none' : 'lax',
    secure,
    ...(secure ? { partitioned: true } : {}),
  } as Record<string, unknown>)
}

export function clearTeacherCookie(res: Response, req: Request): void {
  const secure = isHttpsRequest(req)
  res.clearCookie(TEACHER_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
    ...(secure ? { partitioned: true } : {}),
  } as Record<string, unknown>)
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '')
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const t = authHeader.slice(7).trim()
    return t || null
  }
  return null
}

export function hasRequestAuthCredentials(req: Request): boolean {
  return Boolean(
    extractBearerToken(req) ||
    req.cookies?.[TEACHER_COOKIE_NAME] ||
    req.cookies?.[STUDENT_COOKIE_NAME],
  )
}

export function resolveTeacherSessionWithMeta(
  req: Request,
): { actor: ActorUser; exp: number; ver: number; token: string } | null {
  const bearer = extractBearerToken(req)
  if (bearer && bearer.startsWith('faheem_t.')) {
    const verified = verifyTeacherSessionTokenWithMeta(bearer)
    return verified ? { ...verified, token: bearer } : null
  }

  const teacherCookie = req.cookies?.[TEACHER_COOKIE_NAME]
  if (typeof teacherCookie === 'string' && teacherCookie) {
    const verified = verifyTeacherSessionTokenWithMeta(teacherCookie)
    return verified ? { ...verified, token: teacherCookie } : null
  }

  return null
}

export async function resolveTeacherActor(req: Request): Promise<ActorUser | null> {
  return resolveTeacherSessionWithMeta(req)?.actor ?? null
}

export async function resolveStudentActor(req: Request): Promise<ActorUser | null> {
  const bearer = extractBearerToken(req)
  if (bearer) {
    if (bearer.startsWith('faheem.')) {
      return verifyStudentToken(bearer)
    }
    if (bearer.startsWith('faheem_t.')) {
      return null
    }
    return null
  }

  const cookieToken = req.cookies?.[STUDENT_COOKIE_NAME]
  if (typeof cookieToken === 'string' && cookieToken) {
    return verifyStudentToken(cookieToken)
  }

  return null
}

export async function resolveActor(req: Request): Promise<ActorUser | null> {
  const bearer = extractBearerToken(req)
  if (bearer) {
    if (bearer.startsWith('faheem.')) {
      return verifyStudentToken(bearer)
    }
    if (bearer.startsWith('faheem_t.')) {
      return verifyTeacherSessionToken(bearer)
    }
    return null
  }

  const teacherCookie = req.cookies?.[TEACHER_COOKIE_NAME]
  if (typeof teacherCookie === 'string' && teacherCookie) {
    const teacher = verifyTeacherSessionToken(teacherCookie)
    if (teacher) return teacher
  }

  const cookieToken = req.cookies?.[STUDENT_COOKIE_NAME]
  if (typeof cookieToken === 'string' && cookieToken) {
    return verifyStudentToken(cookieToken)
  }

  return null
}

const VALID_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/

function configuredTrustedHosts(): Set<string> {
  const trusted = new Set<string>()
  for (const rawUrl of [process.env.APP_URL, process.env.VITE_APP_URL]) {
    if (!rawUrl || typeof rawUrl !== 'string') continue
    try {
      const host = new URL(rawUrl.trim()).host.toLowerCase()
      if (VALID_HOST_RE.test(host)) trusted.add(host)
    } catch { /* ignore invalid env URL */ }
  }
  const extra = process.env.ALLOWED_HOSTS || ''
  for (const part of extra.split(',')) {
    const clean = part.trim().toLowerCase()
    if (VALID_HOST_RE.test(clean)) trusted.add(clean)
  }
  return trusted
}

function isTrustedForwardedHost(candidate: string, directHost: string | null, configured: Set<string>): boolean {
  if (!VALID_HOST_RE.test(candidate)) return false
  if (directHost && candidate === directHost) return true
  if (configured.has(candidate)) return true
  const hostname = candidate.split(':')[0]
  return (
    hostname.endsWith('.run.app') ||
    hostname.endsWith('.firebaseapp.com') ||
    hostname.endsWith('.web.app')
  )
}

function requestHosts(req: Request): string[] {
  const hosts = new Set<string>()
  const configured = configuredTrustedHosts()
  for (const h of configured) hosts.add(h)

  const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : ''
  const directHost = VALID_HOST_RE.test(rawHost) ? rawHost : null
  if (directHost) hosts.add(directHost)

  const fwdRaw = req.headers['x-forwarded-host']
  if (typeof fwdRaw === 'string' && fwdRaw.trim() && !fwdRaw.includes(',')) {
    const fwdHost = fwdRaw.trim().toLowerCase()
    if (isTrustedForwardedHost(fwdHost, directHost, configured)) {
      hosts.add(fwdHost)
    }
  }

  return Array.from(hosts)
}

export function checkCsrfIfCookieAuth(req: Request, res: Response): boolean {
  if (extractBearerToken(req)) return true
  const hasCookie = !!(req.cookies?.[STUDENT_COOKIE_NAME] || req.cookies?.[TEACHER_COOKIE_NAME])
  if (!hasCookie) return true
  const method = req.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true

  const origin = req.headers.origin
  const referer = req.headers.referer
  const allowedHosts = requestHosts(req)

  if (origin || referer) {
    try {
      if (origin && allowedHosts.includes(new URL(origin).host.toLowerCase())) return true
      if (referer && allowedHosts.includes(new URL(referer).host.toLowerCase())) return true
    } catch { /* fall through */ }
    res.status(403).json({ error: 'Cross-site request blocked', code: 'CSRF_FORBIDDEN' })
    return false
  }

  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase()
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'same-site' && secFetchSite !== 'none') {
    res.status(403).json({ error: 'Cross-site request blocked', code: 'CSRF_FORBIDDEN' })
    return false
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase()
  const hasCustomHeader = Boolean(req.headers['x-requested-with'])
  if (hasCustomHeader || contentType.includes('application/json')) return true

  res.status(403).json({ error: 'Missing origin verification for cookie request', code: 'CSRF_FORBIDDEN' })
  return false
}

export function getClientIp(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  return forwarded || req.ip || 'unknown'
}

export function sendAuthRequired(req: Request, res: Response, message = 'Authentication required'): void {
  if (hasRequestAuthCredentials(req)) {
    res.setHeader('X-Faheem-Code', 'SESSION_ENDED')
  }
  res.status(401).json({ error: message, code: 'AUTH_REQUIRED' })
}

export async function requireActor(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!checkCsrfIfCookieAuth(req, res)) return
  const actor = await resolveActor(req)
  if (!actor) {
    sendAuthRequired(req, res, 'Authentication required')
    return
  }
  ;(req as Request & { actor?: ActorUser }).actor = actor
  next()
}

export async function requireTeacher(req: Request, res: Response, next: NextFunction): Promise<void> {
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
  ;(req as Request & { actor?: ActorUser }).actor = actor
  next()
}

export async function requireTeacherOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!checkCsrfIfCookieAuth(req, res)) return
  const actor = await resolveActor(req)
  if (!actor) {
    sendAuthRequired(req, res, 'Authentication required')
    return
  }
  if (actor.kind !== 'teacher' || !actor.isOwner) {
    res.status(403).json({ error: 'Owner teacher authorization required', code: 'FORBIDDEN' })
    return
  }
  ;(req as Request & { actor?: ActorUser }).actor = actor
  next()
}
