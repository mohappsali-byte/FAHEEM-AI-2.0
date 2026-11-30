// أدوات نصية عربية: تنظيف الحركات، تفكيك الحروف، نسبة التشابه
const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g

export function stripDiacritics(text = '') {
  return String(text).replace(DIACRITICS, '')
}

export function normalizeArabic(text = '') {
  return stripDiacritics(text)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0621-\u064A\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function splitLetters(text = '') {
  return stripDiacritics(text)
    .split('')
    .filter((ch) => /[\u0621-\u064A]/.test(ch))
}

// نسبة تشابه 0..1 بين نصّين عربيين (مسافة ليفنشتاين)
export function similarity(a, b) {
  const s = normalizeArabic(a)
  const t = normalizeArabic(b)
  if (!s || !t) return 0
  if (s === t) return 1
  const m = s.length
  const n = t.length
  const dp = Array.from({ length: m + 1 }, (_, i) => [i])
  for (let j = 1; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    }
  }
  return Math.max(0, 1 - dp[m][n] / Math.max(m, n))
}
