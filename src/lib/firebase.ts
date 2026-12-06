import { initializeApp, getApps } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
  onIdTokenChanged,
  type User as FirebaseUser,
} from 'firebase/auth'
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  type Firestore,
  type DocumentData,
  type DocumentSnapshot,
} from 'firebase/firestore'
import firebaseConfig from '../../firebase-applet-config.json'

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig)
export const firebaseAuth = getAuth(app)

let firestoreDbInstance: Firestore
try {
  firestoreDbInstance = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      localCache: memoryLocalCache(),
    },
    firebaseConfig.firestoreDatabaseId,
  )
} catch {
  firestoreDbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId)
}
export const firestoreDb = firestoreDbInstance

let cachedFirebaseToken: string | null = null
const FIRESTORE_OP_TIMEOUT_MS = 12_000

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string
  operationType: OperationType
  path: string | null
  authInfo: {
    userId: string | undefined
    email: string | null | undefined
    emailVerified: boolean | undefined
    isAnonymous: boolean | undefined
    tenantId: string | null | undefined
    providerInfo: Array<{
      providerId: string
      displayName: string | null
      email: string | null
      photoUrl: string | null
    }>
  }
}

function classifyFirestoreError(rawMessage: string, rawCode?: string): { code: string; say: string } {
  const msg = String(rawMessage || '').toLowerCase()
  const c = String(rawCode || '').toLowerCase()
  if (
    c === 'unavailable' ||
    c === 'deadline-exceeded' ||
    c === 'timeout' ||
    msg.includes('failed to get document') ||
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('timed out') ||
    msg.includes('network')
  ) {
    return {
      code: 'UNAVAILABLE',
      say: 'تعذّر الاتصال بالخادم. تحقّق من الاتصال بالإنترنت وحاول مرة أخرى.',
    }
  }
  if (c === 'permission-denied' || msg.includes('permission') || msg.includes('insufficient')) {
    return {
      code: 'PERMISSION_DENIED',
      say: 'ليست لديك صلاحية تنفيذ هذا الإجراء.',
    }
  }
  if (c === 'unauthenticated' || msg.includes('auth session required')) {
    return {
      code: 'AUTH_REQUIRED',
      say: 'سجّل الدخول أولاً للمتابعة.',
    }
  }
  return {
    code: 'FIRESTORE_ERROR',
    say: 'حدث خطأ أثناء الاتصال بالخادم. حاول مرة أخرى.',
  }
}

function createCleanError(say: string, code: string, cause?: unknown): Error {
  const e = new Error(say) as Error & { code?: string; say?: string; cause?: unknown }
  e.code = code
  e.say = say
  if (cause) e.cause = cause
  return e
}

function assertOnline(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw createCleanError(
      'لا يوجد اتصال بالإنترنت حالياً. تحقّق من الشبكة وحاول مرة أخرى.',
      'OFFLINE',
    )
  }
}

async function withTimeout<T>(promise: Promise<T>, ms = FIRESTORE_OP_TIMEOUT_MS): Promise<T> {
  assertOnline()
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            createCleanError(
              'تعذّر الوصول إلى الخادم في الوقت المناسب. تحقّق من الاتصال وحاول مرة أخرى.',
              'TIMEOUT',
            ),
          )
        }, ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function getServerDocWithRetry(ref: ReturnType<typeof doc>): Promise<DocumentSnapshot<DocumentData>> {
  let lastErr: unknown = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    assertOnline()
    try {
      const snap = await withTimeout(getDocFromServer(ref), FIRESTORE_OP_TIMEOUT_MS)
      if (snap.metadata?.fromCache) {
        throw createCleanError(
          'تعذّر تأكيد الاتصال بالخادم. تحقّق من الاتصال وحاول مرة أخرى.',
          'UNAVAILABLE',
        )
      }
      return snap
    } catch (err) {
      lastErr = err
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase()
      const code = typeof err === 'object' && err ? String((err as { code?: string }).code || '').toLowerCase() : ''
      const transient =
        code === 'unavailable' ||
        code === 'timeout' ||
        msg.includes('failed to get document') ||
        msg.includes('unavailable') ||
        msg.includes('timed out')
      if (!transient || attempt === 1) break
      await new Promise((r) => setTimeout(r, 350))
    }
  }
  throw lastErr
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const rawMessage = error instanceof Error ? error.message : String(error)
  const rawCode = typeof error === 'object' && error ? (error as { code?: string }).code : undefined
  const classified = classifyFirestoreError(rawMessage, rawCode)
  const safePath = path ? String(path).split('/')[0] : null
  console.error('[Firestore Error]', {
    operationType,
    collection: safePath,
    code: rawCode || classified.code,
  })
  throw createCleanError(classified.say, classified.code, error)
}

export async function testConnection(): Promise<boolean> {
  try {
    await withTimeout(getDocFromServer(doc(firestoreDb, 'test', 'connection')), 8_000)
    return true
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore client is offline.')
    }
    return false
  }
}

if (typeof window !== 'undefined') {
  void testConnection()
}

export function getCachedFirebaseToken(): string | null {
  return cachedFirebaseToken
}

export async function refreshFirebaseToken(force = false): Promise<string | null> {
  const u = firebaseAuth.currentUser
  if (!u) {
    cachedFirebaseToken = null
    return null
  }
  try {
    const token = await u.getIdToken(force)
    cachedFirebaseToken = token
    return token
  } catch {
    return cachedFirebaseToken
  }
}

export async function signInWithGooglePopup(): Promise<{ user: FirebaseUser; idToken: string }> {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const cred = await signInWithPopup(firebaseAuth, provider)
  const idToken = await cred.user.getIdToken(true)
  cachedFirebaseToken = idToken
  return { user: cred.user, idToken }
}

export async function signOutFirebase(): Promise<void> {
  cachedFirebaseToken = null
  try {
    await fbSignOut(firebaseAuth)
  } catch {
    /* ignore */
  }
}

export function subscribeFirebaseAuth(cb: (user: FirebaseUser | null) => void): () => void {
  const unsubToken = onIdTokenChanged(firebaseAuth, async (user) => {
    if (user) {
      cachedFirebaseToken = await user.getIdToken(false).catch(() => cachedFirebaseToken)
    } else {
      cachedFirebaseToken = null
    }
  })

  const unsubAuth = onAuthStateChanged(firebaseAuth, async (user) => {
    if (user) {
      await refreshFirebaseToken(false)
    } else {
      cachedFirebaseToken = null
    }
    cb(user)
  })

  return () => {
    unsubToken()
    unsubAuth()
  }
}

export async function bootstrapTeacherAdminDoc(user: FirebaseUser): Promise<void> {
  if (!user?.uid || !user.email) return
  const path = `admins/${user.uid}`
  const email = String(user.email).trim().toLowerCase()
  const fallbackName = String(user.displayName || email.split('@')[0] || 'المعلم').trim()
  try {
    const ref = doc(firestoreDb, 'admins', user.uid)
    const snap = await getDocFromServer(ref).catch(() => null)
    if (snap?.exists()) {
      const existingName = String(snap.data()?.displayName || '').trim()
      await setDoc(
        ref,
        {
          displayName: existingName || fallbackName,
          role: 'owner',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      )
    } else {
      await setDoc(ref, {
        email,
        role: 'owner',
        displayName: fallbackName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    }
  } catch (err) {
    console.warn('[firebase] Could not sync admin doc:', path, err)
  }
}

export async function getTeacherAdminDisplayName(uid: string): Promise<string | null> {
  if (!uid || !firebaseAuth.currentUser || firebaseAuth.currentUser.uid !== uid) return null
  try {
    const ref = doc(firestoreDb, 'admins', safeIdStr(uid))
    const snap = await withTimeout(getDocFromServer(ref), FIRESTORE_OP_TIMEOUT_MS)
    if (!snap.exists()) return null
    const val = snap.data()?.displayName
    return typeof val === 'string' && val.trim() ? val.trim() : null
  } catch {
    return null
  }
}

export async function updateTeacherAdminDisplayName(uid: string, name: string): Promise<void> {
  const user = firebaseAuth.currentUser
  const clean = String(name || '').trim().slice(0, 120)
  if (!user || user.uid !== uid || !clean) return
  const safeUid = safeIdStr(uid)
  const ref = doc(firestoreDb, 'admins', safeUid)
  const snap = await getServerDocWithRetry(ref)
  if (snap.exists()) {
    await withTimeout(
      setDoc(
        ref,
        {
          displayName: clean,
          role: snap.data()?.role === 'teacher' ? 'teacher' : 'owner',
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      ),
      FIRESTORE_OP_TIMEOUT_MS,
    )
  } else {
    const email = String(user.email || '').trim().toLowerCase()
    if (!email) return
    await withTimeout(
      setDoc(ref, {
        email,
        role: 'owner',
        displayName: clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      FIRESTORE_OP_TIMEOUT_MS,
    )
  }
}

export const SYNCED_COLLECTIONS = [
  'texts_easy',
  'texts_medium',
  'texts_hard',
  'students',
  'enrollments',
  'attempts',
  'assignments',
] as const

const SYNCED_COLLECTION_SET = new Set<string>(SYNCED_COLLECTIONS)

const LEVEL_NAMES: Record<string, string> = {
  easy: 'سهل',
  medium: 'متوسط',
  hard: 'صعب',
}

export function isSyncedCollection(name: string): boolean {
  return SYNCED_COLLECTION_SET.has(name)
}

const INVALID_ASSIGNMENT_TARGET_IDS = new Set([
  'all',
  'student',
  'students',
  'null',
  'undefined',
  'none',
  'teacher',
  'admin',
  'owner',
])

export function safeIdStr(v: unknown, fallback = 'doc'): string {
  const s = String(v || fallback).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
  return s || fallback
}

function countArabicWordsLocal(text: string): number {
  const clean = String(text || '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return 0
  return clean.split(' ').filter((w) => /[\u0621-\u064A]/.test(w)).length
}

function stripUndefined<T>(val: T): T {
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T
  }
  if (val && typeof val === 'object' && Object.getPrototypeOf(val) === Object.prototype) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v)
    }
    return out as T
  }
  return val
}

function tsToIso(val: unknown, fallback?: string): string {
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString()
    } catch {
      /* ignore */
    }
  }
  if (val instanceof Date) return val.toISOString()
  if (typeof val === 'string' && val) return val
  return fallback || new Date().toISOString()
}

export function fromFirestoreDoc(
  collectionName: string,
  snap: DocumentSnapshot<DocumentData>,
): Record<string, unknown> {
  const raw = snap.data() || {}
  const createdAt = tsToIso(raw.createdAt)
  const updatedAt = tsToIso(raw.updatedAt, createdAt)
  let id = snap.id
  if (
    collectionName === 'enrollments' &&
    typeof raw.studentId === 'string' &&
    id === `stu_${safeIdStr(raw.studentId)}`
  ) {
    id = `stu:${raw.studentId}`
  }
  const out: Record<string, unknown> = {
    ...raw,
    id,
    createdAt,
    updatedAt,
  }
  if (raw.createdBy !== undefined) {
    out._createdBy = String(raw.createdBy)
  }
  if ((collectionName === 'students' || collectionName === 'enrollments' || collectionName === 'attempts' || collectionName === 'assignments') && !out.at) {
    out.at = createdAt
  }
  if (collectionName === 'attempts') {
    out.syncState = 'synced'
    out.syncedAt = updatedAt
  }
  return out
}

function buildSchemaCreatePayload(
  collectionName: string,
  payload: Record<string, unknown>,
  uid: string,
): Record<string, unknown> {
  const now = serverTimestamp()
  const safeUid = safeIdStr(uid, 'teacher')

  if (collectionName.startsWith('texts_')) {
    const level = collectionName === 'texts_hard' ? 'hard' : collectionName === 'texts_medium' ? 'medium' : 'easy'
    const text = String(payload.text || '').trim().slice(0, 2000) || 'نص'
    const rawWords =
      typeof payload.words === 'number' && Number.isFinite(payload.words)
        ? Math.round(payload.words)
        : countArabicWordsLocal(text)
    const [minW, maxW] = level === 'hard' ? [21, 30] : level === 'medium' ? [12, 20] : [1, 11]
    const words = Math.max(minW, Math.min(maxW, rawWords))
    return {
      title: String(payload.title || text.slice(0, 24) || 'نص').slice(0, 120) || 'نص',
      text,
      level,
      levelName: LEVEL_NAMES[level],
      topic: String(payload.topic || 'عام').slice(0, 80) || 'عام',
      tip: String(payload.tip || '').slice(0, 400),
      words,
      active: payload.active !== false,
      createdBy: safeUid,
      createdAt: now,
      updatedAt: now,
    }
  }

  if (collectionName === 'students') {
    const level = payload.level === 'hard' || payload.level === 'medium' ? payload.level : 'easy'
    const out: Record<string, unknown> = {
      name: String(payload.name || 'طالب').slice(0, 60) || 'طالب',
      grade: String(payload.grade || 'الصف الأول').slice(0, 40) || 'الصف الأول',
      level,
      levelName: LEVEL_NAMES[level],
      note: String(payload.note || '').slice(0, 160),
      phone: String(payload.phone || '').replace(/[^0-9]/g, '').slice(0, 16),
      active: payload.active !== false,
      createdBy: safeUid,
      createdAt: now,
      updatedAt: now,
    }
    if (typeof payload.handle === 'string' && payload.handle) {
      const handle = payload.handle.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30)
      if (handle) out.handle = handle
    }
    if (typeof payload.accountId === 'string' && payload.accountId) {
      out.accountId = safeIdStr(payload.accountId)
    }
    if (typeof payload.code === 'string' && payload.code) {
      const code = payload.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
      if (code) out.code = code
    }
    if (typeof payload.at === 'string' && payload.at) {
      out.at = payload.at.slice(0, 40)
    }
    return out
  }

  if (collectionName === 'enrollments') {
    const status = payload.status === 'linked' || payload.status === 'pending' ? payload.status : 'requested'
    const out: Record<string, unknown> = {
      status,
      studentId: safeIdStr(payload.studentId || 'student'),
      studentName: String(payload.studentName || 'طالب').slice(0, 60) || 'طالب',
      createdBy: safeUid,
      createdAt: now,
      updatedAt: now,
    }
    if (typeof payload.rosterId === 'string' && payload.rosterId) out.rosterId = safeIdStr(payload.rosterId)
    if (typeof payload.code === 'string' && payload.code) {
      const code = payload.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
      if (code) out.code = code
    }
    if (typeof payload.studentGrade === 'string' && payload.studentGrade) {
      out.studentGrade = payload.studentGrade.slice(0, 40)
    }
    if (typeof payload.studentAccount === 'string' && payload.studentAccount) {
      out.studentAccount = payload.studentAccount.slice(0, 120)
    }
    if (typeof payload.phone === 'string' && payload.phone) {
      out.phone = payload.phone.replace(/[^0-9]/g, '').slice(0, 16)
    }
    if (payload.linkedBy === 'teacher' || payload.linkedBy === 'code' || payload.linkedBy === 'request') {
      out.linkedBy = payload.linkedBy
    }
    if (typeof payload.requestedAt === 'string' && payload.requestedAt) {
      out.requestedAt = payload.requestedAt.slice(0, 40)
    }
    if (typeof payload.approvedAt === 'string' && payload.approvedAt) {
      out.approvedAt = payload.approvedAt.slice(0, 40)
    }
    if (typeof payload.at === 'string' && payload.at) {
      out.at = payload.at.slice(0, 40)
    }
    return out
  }

  if (collectionName === 'attempts') {
    const level = payload.level === 'hard' || payload.level === 'medium' ? payload.level : 'easy'
    const rawTitle = String(payload.title || 'قراءة').slice(0, 120) || 'قراءة'
    const target = String(payload.target || rawTitle || 'نص').slice(0, 2000) || 'نص'
    const words = Math.max(0, Math.min(500, Math.round(Number(payload.words ?? countArabicWordsLocal(target)) || 0)))
    const rawScore = payload.score
    const normalizedScore =
      rawScore === null || rawScore === undefined || rawScore === '' || !Number.isFinite(Number(rawScore))
        ? null
        : Math.max(0, Math.min(100, Math.round(Number(rawScore))))
    const out: Record<string, unknown> = {
      studentId: safeIdStr(payload.studentId || 'student'),
      studentName: String(payload.studentName || 'طالب').slice(0, 60) || 'طالب',
      textId: safeIdStr(payload.textId || 'text'),
      title: rawTitle,
      target,
      level,
      levelName: LEVEL_NAMES[level],
      words,
      mode: payload.mode === 'practice' ? 'practice' : 'test',
      transcript: String(payload.transcript || '').slice(0, 4000),
      score: normalizedScore,
      status: payload.status === 'published' ? 'published' : 'draft',
      createdBy: safeUid,
      createdAt: now,
      updatedAt: now,
    }
    if (typeof payload.topic === 'string' && payload.topic) out.topic = payload.topic.slice(0, 80)
    if (typeof payload.unitId === 'string' && payload.unitId) out.unitId = payload.unitId.slice(0, 40)
    if (typeof payload.unitName === 'string' && payload.unitName) out.unitName = payload.unitName.slice(0, 40)
    if (typeof payload.difficulty === 'string' && payload.difficulty) out.difficulty = payload.difficulty.slice(0, 40)
    if (payload.stats && typeof payload.stats === 'object' && !Array.isArray(payload.stats)) {
      const pruned: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(payload.stats as Record<string, unknown>).slice(0, 16)) {
        if (v !== undefined) pruned[k] = stripUndefined(v)
      }
      out.stats = pruned
    }
    if (typeof payload.verdict === 'string' && payload.verdict) out.verdict = payload.verdict.slice(0, 200)
    if (Array.isArray(payload.letters)) {
      out.letters = stripUndefined(payload.letters.slice(0, 64))
    }
    if (Array.isArray(payload.notes)) {
      out.notes = stripUndefined(payload.notes.slice(0, 20))
    }
    if (typeof payload.tip === 'string' && payload.tip) out.tip = payload.tip.slice(0, 400)
    if (typeof payload.source === 'string' && payload.source) out.source = payload.source.slice(0, 32)
    if (typeof payload.teacherNote === 'string') out.teacherNote = payload.teacherNote.slice(0, 1000)
    if (typeof payload.audioUrl === 'string' && payload.audioUrl) out.audioUrl = payload.audioUrl.slice(0, 256)
    if (typeof payload.assignmentId === 'string' && payload.assignmentId.trim()) {
      out.assignmentId = safeIdStr(payload.assignmentId.trim())
    }
    if (typeof payload.at === 'string' && payload.at) out.at = payload.at.slice(0, 40)
    if (typeof payload.reviewedAt === 'string' && payload.reviewedAt) out.reviewedAt = payload.reviewedAt.slice(0, 40)
    if (typeof payload.reviewedBy === 'string' && payload.reviewedBy) {
      out.reviewedBy = payload.reviewedBy.slice(0, 128)
    } else if (out.status === 'published') {
      out.reviewedBy = safeUid
    }
    return out
  }

  // assignments
  const rawTargetStudentId = typeof payload.studentId === 'string' ? payload.studentId.trim() : ''
  const targetStudentId = safeIdStr(rawTargetStudentId, '')
  if (
    !rawTargetStudentId ||
    !targetStudentId ||
    INVALID_ASSIGNMENT_TARGET_IDS.has(targetStudentId.toLowerCase()) ||
    targetStudentId === safeUid
  ) {
    throw createCleanError('معرف حساب الطالب الحقيقي مطلوب ولا يمكن إسناد واجب بدون تحديد طالب.', 'NO_STUDENT_ID')
  }
  const level = payload.level === 'hard' || payload.level === 'medium' ? payload.level : 'easy'
  const rawTitle = String(payload.title || 'واجب').slice(0, 120) || 'واجب'
  const text = String(payload.text || rawTitle || 'نص').slice(0, 2000) || 'نص'
  const words = Math.max(0, Math.min(100, Math.round(Number(payload.words ?? countArabicWordsLocal(text)) || 0)))
  const out: Record<string, unknown> = {
    studentId: targetStudentId,
    textId: safeIdStr(payload.textId || 'text'),
    title: rawTitle,
    text,
    words,
    level,
    levelName: LEVEL_NAMES[level],
    createdBy: safeUid,
    createdAt: now,
    updatedAt: now,
  }
  if (typeof payload.studentName === 'string' && payload.studentName) out.studentName = payload.studentName.slice(0, 60)
  if (typeof payload.topic === 'string' && payload.topic) out.topic = payload.topic.slice(0, 80)
  if (typeof payload.note === 'string') out.note = payload.note.slice(0, 400)
  if (typeof payload.at === 'string' && payload.at) out.at = payload.at.slice(0, 40)
  return out
}

function buildSchemaUpdatePayload(
  collectionName: string,
  clean: Record<string, unknown>,
  raw: Record<string, unknown>,
  uid: string,
): Record<string, unknown> {
  const mutableByCol: Record<string, string[]> = {
    texts_easy: ['title', 'text', 'topic', 'tip', 'words', 'active'],
    texts_medium: ['title', 'text', 'topic', 'tip', 'words', 'active'],
    texts_hard: ['title', 'text', 'topic', 'tip', 'words', 'active'],
    students: ['name', 'grade', 'level', 'levelName', 'note', 'phone', 'active', 'handle', 'accountId', 'code'],
    enrollments: ['status', 'rosterId', 'code', 'studentName', 'studentGrade', 'studentAccount', 'phone', 'linkedBy', 'requestedAt', 'approvedAt'],
    attempts: ['status', 'teacherNote', 'score', 'reviewedAt', 'reviewedBy', 'assignmentId'],
    assignments: ['note', 'studentName', 'title', 'text', 'words', 'level', 'levelName', 'topic'],
  }
  const allowed = mutableByCol[collectionName] || []
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() }
  for (const key of allowed) {
    if (key in raw && clean[key] !== undefined) {
      patch[key] = clean[key]
    }
  }
  if (collectionName === 'texts_easy' || collectionName === 'texts_medium' || collectionName === 'texts_hard') {
    if ('text' in raw && clean.words !== undefined) patch.words = clean.words
  }
  if (collectionName === 'attempts' && (raw.status === 'published' || 'reviewedAt' in raw) && !('reviewedBy' in patch)) {
    patch.reviewedBy = safeIdStr(uid, 'teacher')
  }
  return patch
}

export async function readCollectionFromFirestore(
  collectionName: string,
  options: { onlyActive?: boolean; suppressIfCancelled?: () => boolean } = {},
): Promise<Array<Record<string, unknown>>> {
  if (!SYNCED_COLLECTION_SET.has(collectionName)) {
    throw new Error(`Unsupported Firestore collection: ${collectionName}`)
  }
  if (options.suppressIfCancelled?.()) {
    return []
  }
  try {
    const colRef = collection(firestoreDb, collectionName)
    const q =
      options.onlyActive && collectionName.startsWith('texts_')
        ? query(colRef, where('active', '==', true))
        : colRef
    const snap = await withTimeout(getDocsFromServer(q), FIRESTORE_OP_TIMEOUT_MS)
    return snap.docs.map((d) => fromFirestoreDoc(collectionName, d))
  } catch (err) {
    if (options.suppressIfCancelled?.()) {
      return []
    }
    handleFirestoreError(err, OperationType.LIST, collectionName)
  }
}

export async function getDocFromFirestore(
  collectionName: string,
  docId: string,
): Promise<Record<string, unknown> | null> {
  if (!SYNCED_COLLECTION_SET.has(collectionName) || !docId) {
    return null
  }
  const safeId = safeIdStr(docId)
  const path = `${collectionName}/${safeId}`
  try {
    const snap = await getServerDocWithRetry(doc(firestoreDb, collectionName, safeId))
    return snap.exists() ? fromFirestoreDoc(collectionName, snap) : null
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path)
  }
}

export async function writeDocToFirestore(
  collectionName: string,
  action: 'insert' | 'upsert' | 'update' | 'delete',
  docId: string,
  payload?: Record<string, unknown>,
  fallbackLoadExisting?: () => Promise<Record<string, unknown> | null>,
): Promise<Record<string, unknown> | { deleted: boolean }> {
  const user = firebaseAuth.currentUser
  const safeId = safeIdStr(docId)
  const path = `${collectionName}/${safeId}`
  if (!user) {
    handleFirestoreError(new Error('Teacher Firebase Auth session required for Firestore write'), OperationType.WRITE, path)
  }
  if (!SYNCED_COLLECTION_SET.has(collectionName) || !docId) {
    throw new Error(`Invalid Firestore write target: ${path}`)
  }

  const ref = doc(firestoreDb, collectionName, safeId)
  const opType =
    action === 'delete'
      ? OperationType.DELETE
      : action === 'update'
        ? OperationType.UPDATE
        : OperationType.WRITE

  try {
    if (action === 'delete') {
      await withTimeout(deleteDoc(ref), FIRESTORE_OP_TIMEOUT_MS)
      return { deleted: true }
    }

    const raw = payload && typeof payload === 'object' ? { ...payload } : {}
    const existingSnap = await getServerDocWithRetry(ref)

    if (action === 'insert') {
      if (existingSnap.exists()) {
        const err = new Error('هذا السجل موجود بالفعل.') as Error & { status?: number; code?: string; say?: string }
        err.status = 409
        err.code = 'ALREADY_EXISTS'
        err.say = 'هذا السجل موجود بالفعل.'
        throw err
      }
      const clean = buildSchemaCreatePayload(collectionName, raw, user.uid)
      await withTimeout(setDoc(ref, clean), FIRESTORE_OP_TIMEOUT_MS)
      const fresh = await getServerDocWithRetry(ref)
      if (!fresh.exists() || fresh.metadata?.fromCache) {
        throw createCleanError(
          'تعذّر تأكيد حفظ البيانات على الخادم. تحقّق من الاتصال وحاول مرة أخرى.',
          'UNAVAILABLE',
        )
      }
      return fromFirestoreDoc(collectionName, fresh)
    }

    if (existingSnap.exists()) {
      const existingData = fromFirestoreDoc(collectionName, existingSnap)
      const merged = { ...existingData, ...raw }
      const clean = buildSchemaCreatePayload(collectionName, merged, String(existingData.createdBy || user.uid))
      const patch = buildSchemaUpdatePayload(collectionName, clean, raw, user.uid)
      await withTimeout(updateDoc(ref, patch), FIRESTORE_OP_TIMEOUT_MS)
      const fresh = await getServerDocWithRetry(ref)
      if (!fresh.exists() || fresh.metadata?.fromCache) {
        throw createCleanError(
          'تعذّر تأكيد تحديث البيانات على الخادم. تحقّق من الاتصال وحاول مرة أخرى.',
          'UNAVAILABLE',
        )
      }
      return fromFirestoreDoc(collectionName, fresh)
    }

    // Document is not yet in Firestore (e.g., updating a local SQLite row created by a PIN student)
    const fallbackExisting =
      typeof fallbackLoadExisting === 'function' ? await fallbackLoadExisting().catch(() => null) : null
    if (action === 'update' && !fallbackExisting) {
      const err = new Error('السجل المطلوب غير موجود.') as Error & { status?: number; code?: string; say?: string }
      err.status = 404
      err.code = 'NOT_FOUND'
      err.say = 'السجل المطلوب غير موجود أو تم حذفه.'
      throw err
    }

    const merged = { ...(fallbackExisting || {}), ...raw }
    const clean = buildSchemaCreatePayload(collectionName, merged, user.uid)
    await withTimeout(setDoc(ref, clean), FIRESTORE_OP_TIMEOUT_MS)
    const fresh = await getServerDocWithRetry(ref)
    if (!fresh.exists() || fresh.metadata?.fromCache) {
      throw createCleanError(
        'تعذّر تأكيد حفظ البيانات على الخادم. تحقّق من الاتصال وحاول مرة أخرى.',
        'UNAVAILABLE',
      )
    }
    return fromFirestoreDoc(collectionName, fresh)
  } catch (err) {
    if (
      err instanceof Error &&
      ((err as { code?: string }).code === 'ALREADY_EXISTS' || (err as { code?: string }).code === 'NOT_FOUND')
    ) {
      throw err
    }
    handleFirestoreError(err, opType, path)
  }
}

let reconcilePromise: Promise<{ ok: boolean; pushedToFirestore: number; syncedToCache?: Record<string, number> }> | null = null
let lastReconcileAt = 0
let reconcileEpoch = 0
let reconcileAbortCtrl: AbortController | null = null
const RECONCILE_COOLDOWN_MS = 15_000

export function cancelBackgroundReconcile(): void {
  reconcileEpoch += 1
  lastReconcileAt = 0
  if (reconcileAbortCtrl) {
    try { reconcileAbortCtrl.abort() } catch { /* ignore */ }
    reconcileAbortCtrl = null
  }
  reconcilePromise = null
}

export async function reconcileTeacherFirestoreAndCache(
  options: { force?: boolean; apiBase?: string } = {},
): Promise<{ ok: boolean; pushedToFirestore: number; syncedToCache?: Record<string, number> }> {
  const user = firebaseAuth.currentUser
  const token = cachedFirebaseToken || (user ? await refreshFirebaseToken(false) : null)
  if (!user || !token) {
    return { ok: false, pushedToFirestore: 0 }
  }

  const now = Date.now()
  if (!options.force && lastReconcileAt > 0 && now - lastReconcileAt < RECONCILE_COOLDOWN_MS && !reconcilePromise) {
    return { ok: true, pushedToFirestore: 0 }
  }
  if (reconcilePromise) return reconcilePromise

  const myEpoch = reconcileEpoch
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  reconcileAbortCtrl = ctrl
  const isStale = () => myEpoch !== reconcileEpoch || !firebaseAuth.currentUser || !cachedFirebaseToken

  const apiBase = options.apiBase ?? ''
  reconcilePromise = (async () => {
    let pushedToFirestore = 0
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      }

      const [snapRes, ...fsLists] = await Promise.all([
        fetch(`${apiBase}/api/sync/local-snapshot`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
          ...(ctrl ? { signal: ctrl.signal } : {}),
        }),
        ...SYNCED_COLLECTIONS.map((col) =>
          readCollectionFromFirestore(col, { suppressIfCancelled: isStale }),
        ),
      ])

      if (isStale()) {
        return { ok: false, pushedToFirestore: 0 }
      }

      const localSnapshot = snapRes.ok
        ? ((await snapRes.json()) as Record<string, unknown>)
        : {}
      const deletedByCol =
        localSnapshot.deletedIds && typeof localSnapshot.deletedIds === 'object'
          ? (localSnapshot.deletedIds as Record<string, string[]>)
          : {}

      const allFirestoreDocs: Record<string, Array<Record<string, unknown>>> = {}

      for (let i = 0; i < SYNCED_COLLECTIONS.length; i += 1) {
        if (isStale()) return { ok: false, pushedToFirestore }
        const col = SYNCED_COLLECTIONS[i]
        const fsRows = fsLists[i] || []
        const deletedSet = new Set(
          (Array.isArray(deletedByCol[col]) ? deletedByCol[col] : []).map((id) => safeIdStr(id)),
        )
        const fsBySafeId = new Map<string, Record<string, unknown>>()
        for (const docItem of fsRows) {
          const safeId = safeIdStr(docItem.id)
          if (deletedSet.has(safeId)) {
            if (isStale()) return { ok: false, pushedToFirestore }
            await withTimeout(deleteDoc(doc(firestoreDb, col, safeId)), FIRESTORE_OP_TIMEOUT_MS).catch(() => {})
            continue
          }
          fsBySafeId.set(safeId, docItem)
        }

        const localRows = Array.isArray(localSnapshot[col]) ? (localSnapshot[col] as Array<Record<string, unknown>>) : []
        for (const localRow of localRows) {
          if (isStale()) return { ok: false, pushedToFirestore }
          const safeId = safeIdStr(localRow.id)
          if (col === 'assignments' || col === 'enrollments' || col === 'attempts') {
            const sid = typeof localRow.studentId === 'string' ? localRow.studentId.trim() : ''
            if (!sid || INVALID_ASSIGNMENT_TARGET_IDS.has(sid.toLowerCase()) || sid === user.uid) {
              continue
            }
          }
          if (!fsBySafeId.has(safeId)) {
            const clean = buildSchemaCreatePayload(col, localRow, user.uid)
            const ref = doc(firestoreDb, col, safeId)
            await withTimeout(setDoc(ref, clean), FIRESTORE_OP_TIMEOUT_MS)
            const savedSnap = await getServerDocWithRetry(ref)
            const mapped = savedSnap.exists()
              ? fromFirestoreDoc(col, savedSnap)
              : { ...localRow, id: localRow.id }
            fsBySafeId.set(safeId, mapped)
            pushedToFirestore += 1
          }
        }

        allFirestoreDocs[col] = Array.from(fsBySafeId.values())
      }

      if (isStale()) {
        return { ok: false, pushedToFirestore }
      }

      let syncedToCache: Record<string, number> | undefined
      try {
        const cacheRes = await fetch(`${apiBase}/api/sync/cache`, {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ collections: allFirestoreDocs }),
          ...(ctrl ? { signal: ctrl.signal } : {}),
        })
        if (cacheRes.ok) {
          const body = (await cacheRes.json()) as { synced?: Record<string, number> }
          syncedToCache = body.synced
        }
      } catch (err) {
        if (!isStale()) {
          console.warn('[firebase] Cache reconciliation write failed:', err)
        }
      }

      if (!isStale()) {
        lastReconcileAt = Date.now()
      }
      return { ok: !isStale(), pushedToFirestore, syncedToCache }
    } catch (err) {
      if (isStale() || (err instanceof Error && err.name === 'AbortError')) {
        return { ok: false, pushedToFirestore }
      }
      throw err
    } finally {
      if (reconcileAbortCtrl === ctrl) reconcileAbortCtrl = null
      if (myEpoch === reconcileEpoch) reconcilePromise = null
    }
  })()

  return reconcilePromise
}
