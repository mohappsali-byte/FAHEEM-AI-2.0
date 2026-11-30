// مقارنة كلمة بكلمة بين النص المرجعي والنص المستخرج من تسجيل الطالب
import { normalizeArabic, stripDiacritics } from './arabic'

function words(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

/**
 * يحاذي كلمات النص المرجعي بكلمات ما سمعه فهيم ويعيد سلسلة عمليات:
 * correct     — الكلمة نُطقت صحيحة
 * substituted — كلمة مختلفة نُطقت مكانها
 * missing     — كلمة محذوفة (لم تُسمع)
 * added       — كلمة زائدة لم تكن في النص
 */
export function diffWords(reference, heard) {
  const refWords = words(reference)
  const heardWords = words(heard)
  const a = refWords.map(normalizeArabic)
  const b = heardWords.map(normalizeArabic)
  const m = a.length
  const n = b.length

  // مسافة التحرير مع السماح بالإبدال
  const dp = Array.from({ length: m + 1 }, (_, i) => {
    const row = new Array(n + 1).fill(0)
    row[0] = i
    return row
  })
  for (let j = 1; j <= n; j++) dp[0][j] = j

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const same = a[i - 1] === b[j - 1]
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (same ? 0 : 1)
      )
    }
  }

  const ops = []
  let i = m
  let j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      ops.push({ type: 'correct', ref: refWords[i - 1] })
      i--
      j--
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.push({ type: 'substituted', ref: refWords[i - 1], heard: heardWords[j - 1] })
      i--
      j--
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      ops.push({ type: 'added', heard: heardWords[j - 1] })
      j--
    } else {
      ops.push({ type: 'missing', ref: refWords[i - 1] })
      i--
    }
  }
  ops.reverse()

  const counts = { correct: 0, substituted: 0, missing: 0, added: 0 }
  for (const op of ops) counts[op.type] += 1

  return { ops, counts, total: refWords.length }
}

/** نسبة الكلمات التي نُطقت صحيحة */
export function wordAccuracy(diff) {
  if (!diff || !diff.total) return 0
  return Math.round((diff.counts.correct / diff.total) * 100)
}

/** الحروف التي وقع فيها خطأ أو كانت قريبة، مستخرجة من تحليل الذكاء الاصطناعي */
export function problemLetters(letters = []) {
  return (Array.isArray(letters) ? letters : []).filter((l) => l && (l.status === 'bad' || l.status === 'near'))
}

export { stripDiacritics }
