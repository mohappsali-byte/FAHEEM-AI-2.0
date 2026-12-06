// مقارنة كلمة بكلمة بين النص المرجعي والنص المستخرج من تسجيل الطالب
import { normalizeArabic, stripDiacritics, similarity } from './arabic'

const HAMZA_SET = new Set(['أ', 'إ', 'آ', 'ا', 'ء', 'ؤ', 'ئ'])

export const PHONETIC_CONFUSION_GROUPS = [
  { id: 'sin_sad_tha', label: 'س / ص / ث', match: (a, b) => a !== b && new Set(['س', 'ص', 'ث']).has(a) && new Set(['س', 'ص', 'ث']).has(b) },
  { id: 'ta_taa', label: 'ت / ط', match: (a, b) => a !== b && new Set(['ت', 'ط']).has(a) && new Set(['ت', 'ط']).has(b) },
  { id: 'dal_dad', label: 'د / ض', match: (a, b) => a !== b && new Set(['د', 'ض']).has(a) && new Set(['د', 'ض']).has(b) },
  { id: 'dhal_zha_zay', label: 'ذ / ظ / ز', match: (a, b) => a !== b && new Set(['ذ', 'ظ', 'ز']).has(a) && new Set(['ذ', 'ظ', 'ز']).has(b) },
  { id: 'ha_haa', label: 'ح / ه', match: (a, b) => a !== b && new Set(['ح', 'ه']).has(a) && new Set(['ح', 'ه']).has(b) },
  { id: 'ayn_hamza', label: 'ع / أ', match: (a, b) => (a === 'ع' && HAMZA_SET.has(b)) || (b === 'ع' && HAMZA_SET.has(a)) },
  { id: 'qaf_kaf', label: 'ق / ك', match: (a, b) => a !== b && new Set(['ق', 'ك']).has(a) && new Set(['ق', 'ك']).has(b) },
]

export function detectPhoneticConfusionPair(refRaw, heardRaw) {
  const r = Array.from(stripDiacritics(String(refRaw || '')).replace(/[^\u0621-\u064A]/g, ''))
  const h = Array.from(stripDiacritics(String(heardRaw || '')).replace(/[^\u0621-\u064A]/g, ''))
  if (!r.length || !h.length) return null
  const minLen = Math.min(r.length, h.length)
  for (let k = 0; k < minLen; k++) {
    if (r[k] === h[k]) continue
    const fam = PHONETIC_CONFUSION_GROUPS.find((g) => g.match(r[k], h[k]))
    if (fam) {
      return { expected: r[k], observed: h[k], group: fam.label }
    }
  }
  return null
}

function tokenizeArabicWords(text) {
  const parts = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  const out = []
  for (const part of parts) {
    const norm = normalizeArabic(part)
    if (norm.length > 0) out.push({ raw: part, norm })
  }
  return out
}

/**
 * يحاذي كلمات النص المرجعي بكلمات ما فُرّغ نصياً ويعيد سلسلة عمليات:
 * correct     — الكلمة تطابق المرجع هيكلياً
 * substituted — كلمة مختلفة مع تحديد التباس المخارج إن وُجد دون تبرير
 * missing     — كلمة مرجعية لم تظهر في التفريغ
 * added       — كلمة زائدة أو مكررة (repeated)
 */
export function diffWords(reference, heard) {
  const refTokens = tokenizeArabicWords(reference)
  const heardTokens = tokenizeArabicWords(heard)
  const a = refTokens.map((t) => t.norm)
  const b = heardTokens.map((t) => t.norm)
  const m = a.length
  const n = b.length

  const INS_DEL_COST = 10
  const CLOSE_SUB_COST = 8
  const FAR_SUB_COST = 14

  const subCostMatrix = Array.from({ length: m }, () => new Array(n).fill(FAR_SUB_COST))
  const simMatrix = Array.from({ length: m }, () => new Array(n).fill(0))

  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      if (a[i] === b[j]) {
        subCostMatrix[i][j] = 0
        simMatrix[i][j] = 1
      } else {
        const sim = similarity(refTokens[i].raw, heardTokens[j].raw)
        simMatrix[i][j] = sim
        subCostMatrix[i][j] = sim >= 0.4 ? CLOSE_SUB_COST : FAR_SUB_COST
      }
    }
  }

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i * INS_DEL_COST
  for (let j = 1; j <= n; j++) dp[0][j] = j * INS_DEL_COST

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + INS_DEL_COST,
        dp[i][j - 1] + INS_DEL_COST,
        dp[i - 1][j - 1] + subCostMatrix[i - 1][j - 1]
      )
    }
  }

  const ops = []
  let i = m
  let j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      ops.push({ type: 'correct', ref: refTokens[i - 1].raw, heard: heardTokens[j - 1].raw, errorCategory: 'correct' })
      i--
      j--
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + subCostMatrix[i - 1][j - 1]) {
      const sim = simMatrix[i - 1][j - 1]
      const confusedPair = detectPhoneticConfusionPair(refTokens[i - 1].raw, heardTokens[j - 1].raw)
      ops.push({
        type: 'substituted',
        ref: refTokens[i - 1].raw,
        heard: heardTokens[j - 1].raw,
        similarity: Number(sim.toFixed(2)),
        asrSuspected: false,
        confusedPair,
        errorCategory: confusedPair ? 'phonetic_confusion' : 'lexical_substitution',
      })
      i--
      j--
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + INS_DEL_COST) {
      ops.push({ type: 'added', heard: heardTokens[j - 1].raw })
      j--
    } else {
      ops.push({ type: 'missing', ref: refTokens[i - 1].raw, errorCategory: 'missing' })
      i--
    }
  }
  ops.reverse()

  for (let k = 0; k < ops.length; k++) {
    const op = ops[k]
    if (op.type !== 'added' || !op.heard) continue
    const hNorm = normalizeArabic(op.heard)
    const prev = k > 0 ? ops[k - 1] : null
    const next = k + 1 < ops.length ? ops[k + 1] : null
    if (
      (prev?.ref && normalizeArabic(prev.ref) === hNorm) ||
      (prev?.heard && normalizeArabic(prev.heard) === hNorm) ||
      (next?.ref && normalizeArabic(next.ref) === hNorm)
    ) {
      op.repeated = true
      op.errorCategory = 'repeated'
    } else {
      op.errorCategory = 'added'
    }
  }

  const counts = {
    correct: 0,
    substituted: 0,
    missing: 0,
    added: 0,
    repeated: 0,
    phoneticConfusions: 0,
    asrSuspected: 0,
    trueErrors: 0,
  }
  for (const op of ops) {
    counts[op.type] += 1
    if (op.type === 'added' && op.repeated) counts.repeated += 1
    if (op.type === 'substituted') {
      counts.trueErrors += 1
      if (op.confusedPair) counts.phoneticConfusions += 1
    } else if (op.type === 'missing') {
      counts.trueErrors += 1
    }
  }

  return { ops, counts, total: refTokens.length }
}

/** نسبة الكلمات التي نُطقت صحيحة */
export function wordAccuracy(diff) {
  if (!diff || !diff.total) return 0
  return Math.round((diff.counts.correct / diff.total) * 100)
}

/** الحروف التي وقع فيها خطأ أو كانت قريبة */
export function problemLetters(letters = []) {
  return (Array.isArray(letters) ? letters : []).filter((l) => l && (l.status === 'bad' || l.status === 'near'))
}

export { stripDiacritics, tokenizeArabicWords }
