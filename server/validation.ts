export type LevelId = 'easy' | 'medium' | 'hard'

export const LEVEL_META: Record<LevelId, { id: LevelId; name: string; min: number; max: number; collection: string }> = {
  easy: { id: 'easy', name: 'سهل', min: 1, max: 11, collection: 'texts_easy' },
  medium: { id: 'medium', name: 'متوسط', min: 12, max: 20, collection: 'texts_medium' },
  hard: { id: 'hard', name: 'صعب', min: 21, max: 30, collection: 'texts_hard' },
}

export function foldTypedDigits(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0))
}

export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_:\-]+$/.test(id)
}

export function normalizeHandle(raw: unknown, isPhone = false): string {
  const folded = foldTypedDigits(raw).trim()
  if (isPhone) return folded.replace(/[^0-9]/g, '').slice(0, 30)
  return folded.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30)
}

export function normalizeSecret(raw: unknown): string {
  return foldTypedDigits(raw ?? '').trim()
}

export function validateSecret(secret: string, pinMode: boolean): { ok: boolean; code?: string; message?: string } {
  if (pinMode) {
    if (!/^\d{6}$/.test(secret)) {
      return { ok: false, code: 'INVALID_PIN', message: 'PIN must be exactly 6 digits.' }
    }
    return { ok: true }
  }
  if (secret.length < 6 || secret.length > 128) {
    return { ok: false, code: 'INVALID_PASSWORD', message: 'Password must be 6 to 128 characters.' }
  }
  return { ok: true }
}

export function cleanText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen)
}

export function cleanDigits(value: unknown, maxLen = 16): string {
  return foldTypedDigits(value ?? '').replace(/[^\d]/g, '').slice(0, maxLen)
}

export function normalizeLevel(level: unknown): LevelId {
  if (level === 'medium' || level === 'hard' || level === 'easy') return level
  return 'easy'
}

export function collectionToLevel(collection: string): LevelId | null {
  if (collection === 'texts_easy') return 'easy'
  if (collection === 'texts_medium') return 'medium'
  if (collection === 'texts_hard') return 'hard'
  return null
}

export function countArabicWords(text = ''): number {
  return String(text)
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => /[\u0621-\u064A]/.test(w)).length
}

export function diacriticRatio(text = ''): number {
  const letters = String(text).replace(/[^\u0621-\u064A\u064B-\u0652]/g, '')
  const marks = String(text).match(/[\u064B-\u0652]/g) || []
  if (!letters.length) return 0
  return Math.min(1, marks.length / letters.length)
}

export function validateCurriculumText(text: string, levelId: LevelId): {
  ok: boolean
  words: number
  level: typeof LEVEL_META[LevelId]
  message: string
} {
  const lv = LEVEL_META[normalizeLevel(levelId)]
  const raw = String(text || '').trim()
  const words = countArabicWords(raw)

  if (!raw) {
    return { ok: false, words: 0, level: lv, message: 'النص فارغ. اكتب النص العربي أولاً.' }
  }
  if (!/[\u0621-\u064A]/.test(raw)) {
    return { ok: false, words, level: lv, message: 'لا يحتوي النص حروفاً عربية.' }
  }
  if (words < lv.min) {
    return { ok: false, words, level: lv, message: `«${lv.name}» يحتاج ${lv.min} كلمة على الأقل، وهذا النص ${words} كلمة.` }
  }
  if (words > lv.max) {
    return { ok: false, words, level: lv, message: `«${lv.name}» حتى ${lv.max} كلمة، وهذا النص ${words} كلمة.` }
  }
  if (diacriticRatio(raw) < 0.15) {
    return { ok: false, words, level: lv, message: 'النص غير مشكول. أضف التشكيل الكامل ليكون صالحاً للقراءة الجهرية.' }
  }
  return { ok: true, words, level: lv, message: '' }
}

export function clampNullableScore(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  const n = Math.round(Number(val))
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(100, n))
}

export function clampScore(val: unknown): number {
  const n = clampNullableScore(val)
  return n ?? 0
}
