// محرك التقييم الصوتي-اللغوي المحلي لفهيم (FAHEEM AI 2.0)
// يجمع بين:
//   1) التحليل الصوتي للإشارة (RMS، SNR، التوقفات، الطلاقة، مدة الأصوات المجهورة)
//   2) التفريغ الصوتي المحلي غير المصحَّح (faster-whisper CPU INT8 دون initial_prompt)
//   3) التحليل الفونيمي والصرفي المحافظ على التشكيل (المدود، الوقف والوصل، ومجموعات الالتباس الـ7)
// لا يرسل أي بيانات أو تسجيلات للأطفال إلى خدمات ذكاء اصطناعي مدفوعة أو خارجية.

import {
  alignWordLetters,
  coarseWordSkeleton,
  inspectWordMaddAndMorphology,
  PHONETIC_CONFUSION_FAMILIES,
  strictWordSkeleton,
  stripDiacriticsStrict,
  tokenizeDiacritizedReference,
  type WordPhonology,
} from './arabicPhonetics.js'
import type { AcousticPause, AcousticSummary, AcousticWordTiming } from './speechWorker.js'

const ARABIC_CHAR_RE = /[\u0621-\u064A]/
const LETTER_CAP = 64

export type WordErrorCategory =
  | 'correct'
  | 'phonetic_confusion'
  | 'madd_error'
  | 'haraka_morph'
  | 'lexical_substitution'
  | 'missing'
  | 'added'
  | 'repeated'
  | 'low_acoustic_clarity'

export interface TimelineEvent {
  type:
    | 'phonetic_confusion'
    | 'lexical_substitution'
    | 'madd_issue'
    | 'haraka_morph'
    | 'omission'
    | 'addition'
    | 'repetition'
    | 'hesitation_pause'
    | 'low_acoustic_clarity'
  word: string
  heard?: string
  startSec: number | null
  endSec: number | null
  detail: string
  severity: 'high' | 'medium' | 'low'
}

export interface WordDiffOp {
  type: 'correct' | 'substituted' | 'missing' | 'added'
  ref?: string
  heard?: string
  repeated?: boolean
  similarity?: number
  asrSuspected?: boolean
  errorCategory?: WordErrorCategory
  startSec?: number | null
  endSec?: number | null
  probability?: number | null
  confusedPair?: { expected: string; observed: string; group: string } | null
  acousticNote?: string | null
}

export interface LetterCheck {
  letter: string
  status: 'good' | 'near' | 'bad' | 'neutral'
  note: string
}

export interface RemedialExercise {
  id: string
  type: 'phonetic_makhraj' | 'madd_length' | 'substitution' | 'omission_repetition' | 'letter_focus' | 'fluency' | 'harakat_review'
  title: string
  instruction: string
  items: string[]
}

export interface SubScores {
  wordAccuracy: number | null
  letterAccuracy: number | null
  fluencyScore: number | null
  maddScore: number | null
  tashkeelScore: number | null
}

export interface TashkeelVerificationStatus {
  verified: false
  status: 'unverified_needs_teacher_review' | 'partial_errors_detected_needs_teacher_review'
  reason: string
  detectableFeatures: string[]
  unverifiedFeatures: string[]
  diacriticWordCount: number
}

export interface ScoreBreakdown {
  wordWeight: number
  letterWeight: number
  fluencyWeight: number
  maddWeight: number
  rawWeightedScore: number | null
  unclearArticulationPenalty: number
  capApplied: number | null
  capReason: string | null
  finalProvisionalScore: number | null
}

export interface LocalArabicEvaluation {
  score: number | null
  wordAccuracy: number | null
  wcpm: number | null
  durationSec: number | null
  verdict: string
  hasTranscript: boolean
  transcriptSource:
    | 'server-gemini-asr'
    | 'server-whisper-small'
    | 'server-whisper-base'
    | 'server-whisper-tiny'
    | 'browser-stt'
    | 'none'
  audioAnalyzed: boolean
  subScores: SubScores
  tashkeelVerification: TashkeelVerificationStatus
  scoreBreakdown: ScoreBreakdown
  acousticMetrics: AcousticSummary | null
  timelineErrors: TimelineEvent[]
  phoneticConfusions: Array<{
    word: string
    heard: string
    expected: string
    observed: string
    group: string
    tip: string
    startSec: number | null
    endSec: number | null
  }>
  maddIssues: Array<{
    word: string
    kind: string
    detail: string
    startSec: number | null
    endSec: number | null
  }>
  ops: WordDiffOp[]
  counts: {
    correct: number
    substituted: number
    missing: number
    added: number
    repeated: number
    phoneticConfusions: number
    maddErrors: number
    hesitations: number
    asrSuspected: number
    trueErrors: number
  }
  totalWords: number
  letters: LetterCheck[]
  notes: string[]
  tip: string
  remedialExercises: RemedialExercise[]
  limitations: {
    assessesAcousticMakharij: 'partial_confusion_and_clarity'
    assessesMudud: boolean
    assessesTashkeel: false
    asrDistinguished: true
    requiresTeacherReview: true
  }
  source: 'local-acoustic-asr' | 'local'
  formula: string
}

export function stripDiacritics(text = ''): string {
  return stripDiacriticsStrict(text)
}

export function normalizeArabic(text = ''): string {
  return coarseWordSkeleton(
    String(text || '').replace(/\s+/g, ' '),
  )
    ? String(text || '')
        .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[^\u0621-\u064A\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : ''
}

function tokenizeHeardWithTimings(
  heard: string,
  wordTimings: AcousticWordTiming[] = [],
): Array<{ raw: string; coarse: string; strict: string; timing: AcousticWordTiming | null }> {
  const out: Array<{ raw: string; coarse: string; strict: string; timing: AcousticWordTiming | null }> = []

  if (Array.isArray(wordTimings) && wordTimings.length > 0) {
    for (const wt of wordTimings) {
      const parts = String(wt.word || '')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .filter(Boolean)
      for (const p of parts) {
        const coarse = coarseWordSkeleton(p)
        if (!coarse) continue
        out.push({
          raw: p,
          coarse,
          strict: strictWordSkeleton(p, false),
          timing: wt,
        })
      }
    }
    if (out.length > 0) return out
  }

  const parts = String(heard || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  for (const p of parts) {
    const coarse = coarseWordSkeleton(p)
    if (!coarse) continue
    out.push({
      raw: p,
      coarse,
      strict: strictWordSkeleton(p, false),
      timing: null,
    })
  }
  return out
}

export function similarity(a: string, b: string): number {
  const s = coarseWordSkeleton(a)
  const t = coarseWordSkeleton(b)
  if (!s || !t) return 0
  if (s === t) return 1
  const m = s.length
  const n = t.length
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) => [i])
  for (let j = 1; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    }
  }
  return Math.max(0, 1 - dp[m][n] / Math.max(m, n))
}

function lettersOnly(word: string): string[] {
  return stripDiacriticsStrict(String(word || ''))
    .split('')
    .filter((ch) => ARABIC_CHAR_RE.test(ch))
}

export function verdictFor(score: number | null | undefined): string {
  if (score === null || score === undefined) return 'تعذر التقييم الآلي، بانتظار مراجعة المعلم'
  if (score >= 85) return 'قراءة جيدة جداً (بانتظار مراجعة الحركات)'
  if (score >= 65) return 'جيد — مع ملاحظات في النطق أو الطلاقة'
  return 'يحتاج تدريب ومراجعة صوتية'
}

export function diffWords(reference: string, heard: string, wordTimings: AcousticWordTiming[] = []) {
  const refTokens = tokenizeDiacritizedReference(reference)
  const heardTokens = tokenizeHeardWithTimings(heard, wordTimings)
  const a = refTokens.map((t) => t.coarse)
  const b = heardTokens.map((t) => t.coarse)
  const m = a.length
  const n = b.length

  const INS_DEL_COST = 10
  const CLOSE_SUB_COST = 8
  const FAR_SUB_COST = 14

  const subCostMatrix: number[][] = Array.from({ length: m }, () => new Array(n).fill(FAR_SUB_COST))
  const simMatrix: number[][] = Array.from({ length: m }, () => new Array(n).fill(0))
  const exactMatchMatrix: boolean[][] = Array.from({ length: m }, () => new Array(n).fill(false))

  for (let i = 0; i < m; i++) {
    const refHasHamzaKasraEnd = /ء[\u0650\u064D]/.test(refTokens[i].raw)
    for (let j = 0; j < n; j++) {
      const isHamzaKasraAsrSpelling =
        refHasHamzaKasraEnd &&
        a[i].endsWith('ء') &&
        b[j] === `${a[i].slice(0, -1)}يي`
      if (a[i] === b[j] || isHamzaKasraAsrSpelling) {
        exactMatchMatrix[i][j] = true
        subCostMatrix[i][j] = 0
        simMatrix[i][j] = 1
      } else {
        const sim = similarity(refTokens[i].raw, heardTokens[j].raw)
        simMatrix[i][j] = sim
        subCostMatrix[i][j] = sim >= 0.4 ? CLOSE_SUB_COST : FAR_SUB_COST
      }
    }
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i * INS_DEL_COST
  for (let j = 1; j <= n; j++) dp[0][j] = j * INS_DEL_COST

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + INS_DEL_COST,
        dp[i][j - 1] + INS_DEL_COST,
        dp[i - 1][j - 1] + subCostMatrix[i - 1][j - 1],
      )
    }
  }

  interface RawOp {
    type: 'correct' | 'substituted' | 'missing' | 'added'
    refPhon?: WordPhonology
    heardTok?: (typeof heardTokens)[number]
    similarity?: number
  }

  const rawOps: RawOp[] = []
  let i = m
  let j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && exactMatchMatrix[i - 1][j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      rawOps.push({ type: 'correct', refPhon: refTokens[i - 1], heardTok: heardTokens[j - 1], similarity: 1 })
      i--
      j--
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + subCostMatrix[i - 1][j - 1]) {
      rawOps.push({
        type: 'substituted',
        refPhon: refTokens[i - 1],
        heardTok: heardTokens[j - 1],
        similarity: Number(simMatrix[i - 1][j - 1].toFixed(2)),
      })
      i--
      j--
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + INS_DEL_COST) {
      rawOps.push({ type: 'added', heardTok: heardTokens[j - 1] })
      j--
    } else {
      rawOps.push({ type: 'missing', refPhon: refTokens[i - 1] })
      i--
    }
  }
  rawOps.reverse()

  const ops: WordDiffOp[] = []
  for (let k = 0; k < rawOps.length; k++) {
    const r = rawOps[k]
    if (r.type === 'correct') {
      ops.push({
        type: 'correct',
        ref: r.refPhon!.raw,
        heard: r.heardTok!.raw,
        similarity: 1,
        errorCategory: 'correct',
        startSec: r.heardTok?.timing?.startSec ?? null,
        endSec: r.heardTok?.timing?.endSec ?? null,
        probability: r.heardTok?.timing?.probability ?? null,
      })
    } else if (r.type === 'substituted') {
      ops.push({
        type: 'substituted',
        ref: r.refPhon!.raw,
        heard: r.heardTok!.raw,
        similarity: r.similarity,
        asrSuspected: false,
        startSec: r.heardTok?.timing?.startSec ?? null,
        endSec: r.heardTok?.timing?.endSec ?? null,
        probability: r.heardTok?.timing?.probability ?? null,
      })
    } else if (r.type === 'added') {
      const hCoarse = r.heardTok!.coarse
      const prev = k > 0 ? rawOps[k - 1] : null
      const next = k + 1 < rawOps.length ? rawOps[k + 1] : null
      const isRepeated =
        (prev?.refPhon && prev.refPhon.coarse === hCoarse) ||
        (prev?.heardTok && prev.heardTok.coarse === hCoarse) ||
        (next?.refPhon && next.refPhon.coarse === hCoarse)
      ops.push({
        type: 'added',
        heard: r.heardTok!.raw,
        repeated: isRepeated,
        errorCategory: isRepeated ? 'repeated' : 'added',
        startSec: r.heardTok?.timing?.startSec ?? null,
        endSec: r.heardTok?.timing?.endSec ?? null,
        probability: r.heardTok?.timing?.probability ?? null,
      })
    } else {
      ops.push({
        type: 'missing',
        ref: r.refPhon!.raw,
        errorCategory: 'missing',
        startSec: null,
        endSec: null,
        probability: null,
      })
    }
  }

  const counts = {
    correct: 0,
    substituted: 0,
    missing: 0,
    added: 0,
    repeated: 0,
    asrSuspected: 0,
    trueErrors: 0,
  }
  for (const op of ops) {
    counts[op.type] += 1
    if (op.type === 'added' && op.repeated) counts.repeated += 1
    if (op.type === 'substituted' || op.type === 'missing') counts.trueErrors += 1
  }

  return { ops, rawOps, counts, total: refTokens.length, refTokens, heardTokens }
}

function formatTimeTag(startSec: number | null | undefined, endSec: number | null | undefined): string {
  if (startSec == null || !Number.isFinite(startSec)) return ''
  if (endSec != null && Number.isFinite(endSec) && endSec > startSec) {
    return ` [${startSec.toFixed(1)}ث – ${endSec.toFixed(1)}ث]`
  }
  return ` [${startSec.toFixed(1)}ث]`
}

export function generateRemedialExercises(params: {
  target: string
  ops: WordDiffOp[]
  phoneticConfusions?: LocalArabicEvaluation['phoneticConfusions']
  maddIssues?: LocalArabicEvaluation['maddIssues']
  badLetters: Map<string, number>
  wcpm: number | null
  hesitationPauses?: AcousticPause[]
}): RemedialExercise[] {
  const {
    target,
    ops,
    phoneticConfusions = [],
    maddIssues = [],
    badLetters,
    wcpm,
    hesitationPauses = [],
  } = params

  const exercises: RemedialExercise[] = []
  const refWords = tokenizeDiacritizedReference(target)

  // 1. تمارين علاجية مخصصة لأخطاء الحروف المتقاربة صوتياً المكتشفة فعلياً
  if (phoneticConfusions.length > 0) {
    const uniqueFamilies = new Map<string, typeof phoneticConfusions[number]>()
    for (const c of phoneticConfusions) {
      if (!uniqueFamilies.has(c.group)) uniqueFamilies.set(c.group, c)
    }
    const items = phoneticConfusions.slice(0, 4).map((c) =>
      `في كلمة «${c.word}»${formatTimeTag(c.startSec, c.endSec)}: نُطق حرف «${c.expected}» قريباً من «${c.observed}». ${c.tip}`
    )
    exercises.push({
      id: 'ex_phonetic_makhraj',
      type: 'phonetic_makhraj',
      title: `تمرين مخارج الحروف المتقاربة (${Array.from(uniqueFamilies.keys()).slice(0, 2).join('، ')})`,
      instruction: 'انطق الحروف المتقابلة أمام المرآة ببطء، ثم أعد نطق الكلمة المستهدفة ثلاث مرات:',
      items,
    })
  }

  // 2. تمرين المدود إذا تم رصد تقصير أو سقوط في حرف المد
  if (maddIssues.length > 0) {
    exercises.push({
      id: 'ex_madd_length',
      type: 'madd_length',
      title: 'تمرين إطالة المد الطبيعي (بمقدار حركتين)',
      instruction: 'امدّ الصوت في حرف المد بقدر عدّتين دون خطفه أو تقطيعه:',
      items: maddIssues.slice(0, 4).map(
        (m) => `كلمة «${m.word}»${formatTimeTag(m.startSec, m.endSec)}: ${m.detail}`,
      ),
    })
  }

  // 3. تمرين الكلمات المستبدلة غير المصنفة كالتباس صوتي
  const otherSubs = ops.filter(
    (o) => o.type === 'substituted' && o.errorCategory !== 'phonetic_confusion' && o.ref,
  )
  if (otherSubs.length > 0) {
    exercises.push({
      id: 'ex_substitution',
      type: 'substitution',
      title: 'تمرين تصحيح الكلمات المتبدّلة',
      instruction: 'قارن الكلمة المكتوبة بالكلمة التي ظهرت في التسجيل وأعد قراءتها بتركيز:',
      items: otherSubs.slice(0, 4).map(
        (o) => `كلمة «${o.ref}»${formatTimeTag(o.startSec, o.endSec)} فُرّغت «${o.heard}» — تهجّ حروفها قبل النطق الكامل.`,
      ),
    })
  }

  // 4. تمرين الحذف والتكرار والتوقفات الزمنية
  const missing = ops.filter((o) => o.type === 'missing' && o.ref).map((o) => String(o.ref))
  const repeated = ops.filter((o) => o.type === 'added' && o.repeated && o.heard).map((o) => String(o.heard))
  if (missing.length > 0 || repeated.length > 0 || hesitationPauses.length > 0) {
    const items: string[] = []
    if (missing.length > 0) {
      items.push(`كلمات لم تُسمع في التسجيل: ${missing.slice(0, 4).map((w) => `«${w}»`).join('، ')} — تتبّع السطر بالإصبع.`)
    }
    if (repeated.length > 0) {
      items.push(`تكرار كلمات أثناء القراءة: ${Array.from(new Set(repeated)).slice(0, 3).map((w) => `«${w}»`).join('، ')}.`)
    }
    if (hesitationPauses.length > 0) {
      const pDesc = hesitationPauses.slice(0, 2).map((p) => `${p.durationSec}ث عند ${p.startSec}ث`).join('، ')
      items.push(`رُصدت وقفات تردد غير مرتبطة بنهاية جملة (${pDesc}) — تدرب على وصل الكلمتين بنَفَس واحد.`)
    }
    exercises.push({
      id: 'ex_omission_repetition',
      type: 'omission_repetition',
      title: 'تمرين الانسيابية والتتبع البصري',
      instruction: 'اقرأ الكلمات متصلة دون قفز سطر أو تردد وسط الجملة:',
      items,
    })
  }

  // 5. تمرين الحروف المفقودة أو المتضررة
  const topLetters = [...badLetters.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([ch]) => ch)
  if (topLetters.length > 0 && exercises.length < 3) {
    exercises.push({
      id: 'ex_letter_focus',
      type: 'letter_focus',
      title: 'تمرين تثبيت الحروف المتأثرة',
      instruction: 'انطق كل حرف بحركته ثم اقرأه داخل كلمته:',
      items: topLetters.map((ch) => {
        const example = refWords.find((w) => lettersOnly(w.raw).includes(ch))?.raw || ch
        return `حرف «${ch}» داخل كلمة «${example}» — كرّره بوضوح في جملته.`
      }),
    })
  }

  // 6. تمرين مراجعة التشكيل الواقعي مع المعلم (دائماً مرتبط بكلمات مشكولة من النص)
  if (exercises.length < 3) {
    const diacritizedSamples = refWords
      .filter((w) => w.shaddaCount > 0 || w.tanweenCount > 0 || w.shortVowelCount >= 2)
      .slice(0, 4)
      .map((w) => w.raw)
    const fallbackSamples = refWords.slice(0, 3).map((w) => w.raw)
    const chosen = diacritizedSamples.length ? diacritizedSamples : fallbackSamples
    exercises.push({
      id: 'ex_harakat_review',
      type: 'harakat_review',
      title: 'تمرين ضبط الحركات وأواخر الكلمات مع المعلم',
      instruction: 'اقرأ الكلمات التالية بالتشكيل الكامل مع مراعاة الوقف بالسكون عند الفاصلة أو نهاية الجملة:',
      items: [
        chosen.length
          ? `ركّز على حركات الكلمات: ${chosen.map((w) => `«${w}»`).join('، ')}.`
          : 'اقرأ الجملة مع إظهار الحركات القصيرة بوضوح.',
        wcpm != null
          ? `سرعتك المقاسة ${wcpm} كلمة صحيحة/دقيقة (المناسب للصفين 4 و5 بين 55 و115 كلمة/دقيقة).`
          : 'حافظ على سرعة متوازنة تسمح ببيان الحركات والشدة والتنوين.',
      ],
    })
  }

  return exercises.slice(0, 3)
}

export function evaluateReadingLocally(params: {
  target: string
  transcript: string
  browserTranscript?: string
  durationSec?: number | null
  wordTimings?: AcousticWordTiming[]
  acoustic?: AcousticSummary | null
  asrProvider?: string
  asrConfidence?: number | null
  audioAnalyzed?: boolean
}): LocalArabicEvaluation {
  const target = String(params.target || '').trim()
  const heard = String(params.transcript || '').trim()
  const wordTimings = Array.isArray(params.wordTimings) ? params.wordTimings : []
  const acoustic = params.acoustic || null
  const audioAnalyzed = Boolean(params.audioAnalyzed)

  const measuredDuration =
    acoustic && Number.isFinite(acoustic.durationSec) && acoustic.durationSec > 0
      ? acoustic.durationSec
      : typeof params.durationSec === 'number' && Number.isFinite(params.durationSec) && params.durationSec >= 0.5
        ? Number(params.durationSec.toFixed(1))
        : null

  const refWords = tokenizeDiacritizedReference(target)
  const totalWords = Math.max(1, refWords.length)
  const diacriticWordCount = refWords.filter((w) => w.shortVowelCount > 0 || w.shaddaCount > 0 || w.tanweenCount > 0).length

  const prov = String(params.asrProvider || '').toLowerCase()
  const transcriptSource: LocalArabicEvaluation['transcriptSource'] = !heard
    ? 'none'
    : prov.includes('gemini')
      ? 'server-gemini-asr'
      : prov.includes('small')
        ? 'server-whisper-small'
        : prov.includes('base')
          ? 'server-whisper-base'
          : prov.includes('tiny')
            ? 'server-whisper-tiny'
            : 'browser-stt'

  const baseTashkeelStatus: TashkeelVerificationStatus = {
    verified: false,
    status: 'unverified_needs_teacher_review',
    reason:
      'التفريغ الصوتي المحلي لا يستخرج الحركات القصيرة (الفتحة والضمة والكسرة والسكون والشدة) بدقة فونيمية كاملة؛ لذا تظل سلامة التشكيل غير مقيمة آلياً وتتطلب مراجعة المعلم.',
    detectableFeatures: ['المدود (الألف والواو والياء)', 'سقوط ألف تنوين الفتح في الوصل', 'التاء المربوطة في الوصل', 'التباس الحروف المتقاربة'],
    unverifiedFeatures: ['الفتحة والضمة والكسرة الداخلية', 'السكون والشدة بدقة صوتية كاملة', 'حركات الإعراب في الوصل'],
    diacriticWordCount,
  }

  // رفض صريح للتسجيل الصامت أو غياب النص المفرغ
  if (acoustic?.isSilentOrInaudible || !heard) {
    const reasonMsg = acoustic?.isSilentOrInaudible
      ? `التسجيل الصوتي صامت أو شديد الانخفاض (${acoustic.rmsDbfs} dBFS، زمن الكلام الفعلي ${acoustic.activeSpeechSec}ث) — لم يُمنح أي تقدير آلي.`
      : 'تعذّر استخراج نص مقروء من التسجيل — لم يتم اختلاق أي نص بديل.'

    const emptyCounts = {
      correct: 0,
      substituted: 0,
      missing: refWords.length,
      added: 0,
      repeated: 0,
      phoneticConfusions: 0,
      maddErrors: 0,
      hesitations: acoustic?.hesitationCount || 0,
      asrSuspected: 0,
      trueErrors: refWords.length,
    }

    return {
      score: null,
      wordAccuracy: null,
      wcpm: null,
      durationSec: measuredDuration,
      verdict: acoustic?.isSilentOrInaudible
        ? 'تسجيل صامت أو غير مسموع — بانتظار مراجعة المعلم'
        : 'تعذر التقييم الآلي، بانتظار مراجعة المعلم',
      hasTranscript: false,
      transcriptSource,
      audioAnalyzed,
      subScores: {
        wordAccuracy: null,
        letterAccuracy: null,
        fluencyScore: null,
        maddScore: null,
        tashkeelScore: null,
      },
      tashkeelVerification: baseTashkeelStatus,
      scoreBreakdown: {
        wordWeight: 0.45,
        letterWeight: 0.25,
        fluencyWeight: 0.2,
        maddWeight: 0.1,
        rawWeightedScore: null,
        unclearArticulationPenalty: 0,
        capApplied: null,
        capReason: null,
        finalProvisionalScore: null,
      },
      acousticMetrics: acoustic,
      timelineErrors: [],
      phoneticConfusions: [],
      maddIssues: [],
      ops: refWords.map((t) => ({ type: 'missing', ref: t.raw, errorCategory: 'missing' })),
      counts: emptyCounts,
      totalWords: refWords.length,
      letters: [],
      notes: [
        reasonMsg,
        'إذا كان التسجيل يحتوي قراءة مسموعة، يستمع المعلم مباشرة لاعتماد الدرجة.',
      ],
      tip: acoustic?.isSilentOrInaudible
        ? 'لم نلتقط صوتاً كافياً في التسجيل. اقترب من الميكروفون واقرأ بصوت مسموع ثم أعد المحاولة.'
        : 'تأكد من وضوح الصوت أو أرسل التسجيل لمراجعة المعلم.',
      remedialExercises: generateRemedialExercises({
        target,
        ops: [],
        badLetters: new Map(),
        wcpm: null,
      }),
      limitations: {
        assessesAcousticMakharij: 'partial_confusion_and_clarity',
        assessesMudud: audioAnalyzed,
        assessesTashkeel: false,
        asrDistinguished: true,
        requiresTeacherReview: true,
      },
      source: audioAnalyzed ? 'local-acoustic-asr' : 'local',
      formula: acoustic?.isSilentOrInaudible ? 'silent_audio_awaiting_teacher_review' : 'no_transcript_awaiting_teacher_review',
    }
  }

  const diff = diffWords(target, heard, wordTimings)
  const allChars = lettersOnly(target)
  const statuses: Array<'good' | 'near' | 'bad' | 'neutral'> = new Array(allChars.length).fill('neutral')
  const letterNotes: string[] = new Array(allChars.length).fill('')
  const badLetters = new Map<string, number>()

  const timelineErrors: TimelineEvent[] = []
  const phoneticConfusions: LocalArabicEvaluation['phoneticConfusions'] = []
  const maddIssues: LocalArabicEvaluation['maddIssues'] = []
  const morphErrors: string[] = []

  // متوسط مدة الصوت المجهور في الكلمات المرجعية كمرجع تناسبي للمدود
  const voicedDurations = wordTimings.map((w) => w.maxVoicedSegmentMs).filter((d) => d > 0)
  const medianVoicedMs = voicedDurations.length
    ? voicedDurations.slice().sort((x, y) => x - y)[Math.floor(voicedDurations.length / 2)]
    : 180

  let cursor = 0
  let wordCredit = 0
  let strictMatchedLetters = 0
  let letterPenaltyPoints = 0
  let unclearArticulationPenalty = 0
  let maddPenaltyPoints = 0
  let wordsWithMududCount = 0

  for (let opIdx = 0; opIdx < diff.ops.length; opIdx++) {
    const op = diff.ops[opIdx]
    const rawOp = diff.rawOps[opIdx]

    if (op.type === 'added') {
      const startSec = op.startSec ?? null
      const endSec = op.endSec ?? null
      timelineErrors.push({
        type: op.repeated ? 'repetition' : 'addition',
        word: op.heard || '',
        startSec,
        endSec,
        detail: op.repeated
          ? `تكرار كلمة «${op.heard}» أثناء القراءة.`
          : `إضافة كلمة «${op.heard}» غير موجودة في النص المرجعي.`,
        severity: op.repeated ? 'medium' : 'medium',
      })
      continue
    }

    const refPhon = rawOp.refPhon!
    const heardTok = rawOp.heardTok
    const wordChars = lettersOnly(refPhon.raw)
    const start = cursor
    cursor += wordChars.length

    if (refPhon.mudud.length > 0) wordsWithMududCount += 1

    const startSec = op.startSec ?? null
    const endSec = op.endSec ?? null
    const wordProb = heardTok?.timing?.probability ?? null

    if (op.type === 'correct') {
      const morphCheck = inspectWordMaddAndMorphology(refPhon, heardTok?.raw || '')
      let localCredit = 1.0
      let hasLocalIssue = false

      if (morphCheck.taMarbutaWaslIssue) {
        hasLocalIssue = true
        localCredit = Math.min(localCredit, 0.85)
        morphErrors.push(...morphCheck.morphOrEndingIssues)
        timelineErrors.push({
          type: 'haraka_morph',
          word: refPhon.raw,
          heard: heardTok?.raw,
          startSec,
          endSec,
          detail: morphCheck.morphOrEndingIssues[0],
          severity: 'low',
        })
      }

      if (morphCheck.hamzaMismatch) {
        hasLocalIssue = true
        localCredit = Math.min(localCredit, 0.9)
        letterPenaltyPoints += 2
      }

      // فحص المد الصوتي داخل الكلمة المطابقة نصياً
      if (refPhon.mudud.length > 0 && heardTok?.timing && heardTok.timing.maxVoicedSegmentMs > 0) {
        const expectedMinMaddMs = Math.max(70, Math.min(100, medianVoicedMs * 0.42))
        if (heardTok.timing.maxVoicedSegmentMs < expectedMinMaddMs && heardTok.timing.durationMs < 240) {
          hasLocalIssue = true
          maddPenaltyPoints += 12
          const detail = `مدة الصوت المجهور في المد قصيرة نسبياً (${heardTok.timing.maxVoicedSegmentMs} مللي ثانية) — قد يكون المدّ مخطوفاً.`
          maddIssues.push({
            word: refPhon.raw,
            kind: refPhon.mudud[0].kind,
            detail,
            startSec,
            endSec,
          })
          timelineErrors.push({
            type: 'madd_issue',
            word: refPhon.raw,
            heard: heardTok.raw,
            startSec,
            endSec,
            detail,
            severity: 'medium',
          })
        }
      }

      // فحص وضوح النطق الصوتي عبر ثقة النموذج الصوتي للكلمة
      if (wordProb !== null && wordProb < 0.62) {
        unclearArticulationPenalty += 2.5
        letterPenaltyPoints += 2.5
        op.errorCategory = 'low_acoustic_clarity'
        op.acousticNote = `انخفاض ثقة النطق الصوتي (${Math.round(wordProb * 100)}%) رغم التطابق الهجائي.`
        timelineErrors.push({
          type: 'low_acoustic_clarity',
          word: refPhon.raw,
          heard: heardTok?.raw,
          startSec,
          endSec,
          detail: `نطق غير واضح صوتياً للكلمة «${refPhon.raw}» (ثقة صوتية ${Math.round(wordProb * 100)}%).`,
          severity: 'low',
        })
      }

      wordCredit += localCredit
      strictMatchedLetters += wordChars.length

      if (start < LETTER_CAP) {
        const end = Math.min(start + wordChars.length, LETTER_CAP)
        for (let idx = start; idx < end; idx++) {
          statuses[idx] = hasLocalIssue || (wordProb !== null && wordProb < 0.62) ? 'near' : 'good'
          if (wordProb !== null && wordProb < 0.62) {
            letterNotes[idx] = `تطابقت الكلمة نصياً لكن وضوحها الصوتي منخفض (${Math.round(wordProb * 100)}%) — يُستحسن الاستماع للمخرج.`
          }
        }
      }
      continue
    }

    if (op.type === 'missing') {
      letterPenaltyPoints += wordChars.length * 4
      timelineErrors.push({
        type: 'omission',
        word: refPhon.raw,
        startSec: null,
        endSec: null,
        detail: `لم تظهر كلمة «${refPhon.raw}» في التسجيل المفرغ.`,
        severity: 'high',
      })
      if (start < LETTER_CAP) {
        const end = Math.min(start + wordChars.length, LETTER_CAP)
        for (let idx = start; idx < end; idx++) {
          const ch = allChars[idx]
          statuses[idx] = 'bad'
          letterNotes[idx] = `الحرف «${ch}» ضمن كلمة «${refPhon.raw}» غير المسموعة في التسجيل.`
          badLetters.set(ch, (badLetters.get(ch) || 0) + 1)
        }
      }
      continue
    }

    // الكلمة المستبدلة: تحليل الحروف والتباس المخارج والمدود دون منح درجات مجانية
    const heardLetters = lettersOnly(heardTok?.raw || '')
    const letterAlign = alignWordLetters(wordChars, heardLetters)
    const morphCheck = inspectWordMaddAndMorphology(refPhon, heardTok?.raw || '')

    strictMatchedLetters += letterAlign.matched
    letterPenaltyPoints +=
      letterAlign.phoneticConfusions.length * 6 +
      letterAlign.substitutions * 4 +
      letterAlign.missing * 4 +
      letterAlign.added * 2

    if (letterAlign.phoneticConfusions.length > 0) {
      const c = letterAlign.phoneticConfusions[0]
      op.errorCategory = 'phonetic_confusion'
      op.asrSuspected = false
      op.confusedPair = { expected: c.expected, observed: c.observed, group: c.family.label }
      wordCredit += 0 // لا نمنح درجة جزئية لالتباس المخارج!

      for (const pc of letterAlign.phoneticConfusions) {
        phoneticConfusions.push({
          word: refPhon.raw,
          heard: heardTok?.raw || '',
          expected: pc.expected,
          observed: pc.observed,
          group: pc.family.label,
          tip: pc.family.tip,
          startSec,
          endSec,
        })
        timelineErrors.push({
          type: 'phonetic_confusion',
          word: refPhon.raw,
          heard: heardTok?.raw,
          startSec,
          endSec,
          detail: `إبدال صوتي في «${refPhon.raw}» ← «${heardTok?.raw}» (${pc.expected} إلى ${pc.observed} ضمن مجموعة ${pc.family.label}).`,
          severity: 'high',
        })
      }
    } else if (morphCheck.missingMadd.length > 0) {
      op.errorCategory = 'madd_error'
      maddPenaltyPoints += 22 * morphCheck.missingMadd.length
      wordCredit += 0.2
      const detail = `سقوط حرف المد (${morphCheck.missingMadd.map((m) => m.letter).join('، ')}) في «${refPhon.raw}» ← «${heardTok?.raw}».`
      maddIssues.push({
        word: refPhon.raw,
        kind: morphCheck.missingMadd[0].kind,
        detail,
        startSec,
        endSec,
      })
      timelineErrors.push({
        type: 'madd_issue',
        word: refPhon.raw,
        heard: heardTok?.raw,
        startSec,
        endSec,
        detail,
        severity: 'high',
      })
    } else if (morphCheck.morphOrEndingIssues.length > 0) {
      op.errorCategory = 'haraka_morph'
      morphErrors.push(...morphCheck.morphOrEndingIssues)
      wordCredit += 0.35
      timelineErrors.push({
        type: 'haraka_morph',
        word: refPhon.raw,
        heard: heardTok?.raw,
        startSec,
        endSec,
        detail: morphCheck.morphOrEndingIssues[0],
        severity: 'medium',
      })
    } else {
      op.errorCategory = 'lexical_substitution'
      const sim = op.similarity ?? 0
      wordCredit += sim >= 0.72 ? 0.35 : 0
      timelineErrors.push({
        type: 'lexical_substitution',
        word: refPhon.raw,
        heard: heardTok?.raw,
        startSec,
        endSec,
        detail: `استبدال كلمة «${refPhon.raw}» بـ «${heardTok?.raw}».`,
        severity: 'high',
      })
    }

    if (start < LETTER_CAP) {
      const end = Math.min(start + wordChars.length, LETTER_CAP)
      const heardSet = new Set(heardLetters)
      const confusedExpected = new Set(letterAlign.phoneticConfusions.map((c) => c.expected))
      for (let idx = start; idx < end; idx++) {
        const ch = allChars[idx]
        if (!ch) continue
        if (confusedExpected.has(ch)) {
          const pc = letterAlign.phoneticConfusions.find((c) => c.expected === ch)!
          statuses[idx] = 'bad'
          letterNotes[idx] = `اشتباه مخرج (${pc.family.label}): سُمع «${pc.observed}» بدل «${ch}» في «${refPhon.raw}».`
          badLetters.set(ch, (badLetters.get(ch) || 0) + 1)
        } else if (heardSet.has(ch)) {
          statuses[idx] = 'near'
          letterNotes[idx] = `الحرف «${ch}» موجود لكن الكلمة سُمعت «${heardTok?.raw || ''}» بدل «${refPhon.raw}».`
        } else {
          statuses[idx] = 'bad'
          letterNotes[idx] = `الحرف «${ch}» فُقد أو تغيّر في «${heardTok?.raw || ''}».`
          badLetters.set(ch, (badLetters.get(ch) || 0) + 1)
        }
      }
    }
  }

  // تحليل توقفات التردد بناءً على قواعد الوقف والوصل
  const hesitationPauses: AcousticPause[] = []
  if (acoustic && Array.isArray(acoustic.pauses)) {
    for (const p of acoustic.pauses) {
      // استثناء التوقفات القصيرة جداً عند مواضع الوقف المسموحة
      const nearWaqfWord = diff.ops.some(
        (op, idx) =>
          diff.rawOps[idx]?.refPhon?.waqfAllowed &&
          op.endSec != null &&
          Math.abs(op.endSec - p.startSec) <= 0.35,
      )
      if (!nearWaqfWord && p.durationSec >= 0.45) {
        hesitationPauses.push(p)
        timelineErrors.push({
          type: 'hesitation_pause',
          word: 'توقف أثناء القراءة',
          startSec: p.startSec,
          endSec: p.endSec,
          detail: `توقف تردد لمدة ${p.durationSec} ثانية خارج موضع الوقف.`,
          severity: p.durationSec >= 1.1 ? 'high' : 'medium',
        })
      } else if (nearWaqfWord && p.durationSec >= 2.0) {
        hesitationPauses.push(p)
        timelineErrors.push({
          type: 'hesitation_pause',
          word: 'إطالة الوقف',
          startSec: p.startSec,
          endSec: p.endSec,
          detail: `وقف طويل جداً (${p.durationSec} ثانية) بعد علامة الوقف.`,
          severity: 'low',
        })
      }
    }
  }

  // 1) دقة الكلمات
  const nonRepeatedAdded = Math.max(0, diff.counts.added - diff.counts.repeated)
  const addRepPenalty = Math.min(20, nonRepeatedAdded * 4 + diff.counts.repeated * 3)
  const wordAccuracy = Math.max(
    0,
    Math.min(100, Math.round((wordCredit / totalWords) * 100 - addRepPenalty)),
  )

  // 2) دقة الحروف والمخارج
  const totalRefLetters = Math.max(1, allChars.length)
  const baseLetterPct = (strictMatchedLetters / totalRefLetters) * 100
  const letterAccuracy = Math.max(
    0,
    Math.min(100, Math.round(baseLetterPct - Math.min(48, letterPenaltyPoints * 1.1))),
  )

  // 3) المدود والتشكيل
  const maddScore =
    (wordsWithMududCount > 0 && (audioAnalyzed || maddPenaltyPoints > 0)) || audioAnalyzed
      ? Math.max(0, Math.min(100, Math.round(100 - maddPenaltyPoints)))
      : null

  const tashkeelVerification: TashkeelVerificationStatus = {
    ...baseTashkeelStatus,
    status: morphErrors.length > 0 ? 'partial_errors_detected_needs_teacher_review' : 'unverified_needs_teacher_review',
  }

  // 4) الطلاقة والسرعة المناسبة للمرحلة العمرية (الصفان 4 و5)
  const wcpm =
    measuredDuration != null && measuredDuration >= 1.0
      ? Math.round((diff.counts.correct / measuredDuration) * 60)
      : null

  let fluencyScore: number | null = null
  if (audioAnalyzed && acoustic) {
    let f = 100
    // نطاق WCPM المرجعي للصفين الرابع والخامس: 50 - 115 كلمة/دقيقة
    if (wcpm !== null) {
      if (wcpm < 30) f -= 28
      else if (wcpm < 45) f -= 16
      else if (wcpm < 55) f -= 8
      else if (wcpm > 165) f -= 18
      else if (wcpm > 140) f -= 8
    }
    f -= Math.min(32, hesitationPauses.length * 10)
    if (acoustic.silenceRatio > 0.35) {
      f -= Math.min(20, Math.round((acoustic.silenceRatio - 0.35) * 60))
    }
    f -= Math.min(20, diff.counts.repeated * 7)
    fluencyScore = Math.max(0, Math.min(100, Math.round(f)))
  } else if (wcpm !== null) {
    let f = 92
    if (wcpm < 40) f -= 20
    else if (wcpm > 160) f -= 12
    f -= Math.min(20, diff.counts.repeated * 7)
    fluencyScore = Math.max(0, Math.min(100, Math.round(f)))
  }

  // 5) الدرجة الإجمالية المبنية على أدلة + منع 100/100 عند غياب التحقق الصوتي من الحركات
  const unclearCapPenalty = Math.min(12, Math.round(unclearArticulationPenalty))
  const effectiveMadd = maddScore ?? wordAccuracy
  const effectiveFluency = fluencyScore ?? wordAccuracy
  const otherSubstituted = Math.max(0, diff.counts.substituted - phoneticConfusions.length)
  const observableErrorPenalty = Math.min(
    24,
    phoneticConfusions.length * 4 +
      otherSubstituted * 3 +
      morphErrors.length * 2 +
      diff.counts.missing * 3 +
      maddIssues.length * 3 +
      hesitationPauses.length * 2 +
      diff.counts.repeated * 2,
  )

  const rawWeightedScore = Math.max(
    0,
    Math.round(
      0.5 * wordAccuracy +
        0.25 * letterAccuracy +
        0.15 * effectiveFluency +
        0.1 * effectiveMadd -
        unclearCapPenalty -
        observableErrorPenalty,
    ),
  )

  const baseCap = audioAnalyzed ? 88 : 80
  const observableErrorCount =
    phoneticConfusions.length +
    diff.counts.substituted +
    diff.counts.missing +
    maddIssues.length +
    hesitationPauses.length +
    diff.counts.repeated
  const effectiveCap =
    observableErrorCount > 0
      ? Math.max(40, baseCap - 4 - Math.min(12, (observableErrorCount - 1) * 2))
      : baseCap

  const capReason = audioAnalyzed
    ? observableErrorCount > 0
      ? `رُصدت ملاحظات نطق أو طلاقة (${observableErrorCount})، كما أن الحركات القصيرة غير مقيمة آلياً — السقف الآلي ${effectiveCap}% بانتظار المعلم.`
      : 'التطابق النصي وحده لا يثبت سلامة الحركات القصيرة والمخارج الدقيقة صوتياً — الحد الأقصى للتقييم الآلي 88% حتى اعتماد المعلم.'
    : 'لم يتوفر تحليل صوتي خام للتسجيل — الحد الأقصى للتقييم النصي فقط 80% حتى مراجعة المعلم.'

  const finalScore = Math.max(0, Math.min(effectiveCap, rawWeightedScore))

  const letters: LetterCheck[] = allChars.slice(0, LETTER_CAP).map((letter, idx) => ({
    letter,
    status: statuses[idx] || 'neutral',
    note: letterNotes[idx] || '',
  }))

  const notes: string[] = []
  if (phoneticConfusions.length > 0) {
    notes.push(
      `رُصدت التباسات في الحروف المتقاربة صوتياً: ${phoneticConfusions
        .slice(0, 2)
        .map((c) => `«${c.word}» (${c.expected} ← ${c.observed})`)
        .join('، ')}.`,
    )
  }
  if (maddIssues.length > 0) {
    notes.push(`ملاحظة في المدود: ${maddIssues[0].detail}`)
  }
  if (morphErrors.length > 0) {
    notes.push(morphErrors[0])
  }
  const missingWords = diff.ops.filter((o) => o.type === 'missing').map((o) => String(o.ref))
  if (missingWords.length > 0) {
    notes.push(
      missingWords.length === 1
        ? `سقطت كلمة «${missingWords[0]}» من القراءة المفرغة.`
        : `سقطت ${missingWords.length} كلمات: ${missingWords.slice(0, 3).map((w) => `«${w}»`).join('، ')}.`,
    )
  }
  if (hesitationPauses.length > 0) {
    notes.push(`رُصدت ${hesitationPauses.length} وقفة تردد وسط الجملة (بمجموع ${hesitationPauses.reduce((s, p) => s + p.durationSec, 0).toFixed(1)} ثانية).`)
  }
  if (diff.counts.repeated > 0) {
    notes.push(`تكررت ${diff.counts.repeated} كلمة أثناء القراءة.`)
  }
  if (rawWeightedScore > effectiveCap) {
    notes.push(capReason)
  } else {
    notes.push('تنبيه علمي: الحركات القصيرة (الفتحة والضمة والكسرة والسكون والشدة) تحتاج مراجعة المعلم عبر الاستماع للتسجيل.')
  }

  const tip = phoneticConfusions.length > 0
    ? phoneticConfusions[0].tip
    : maddIssues.length > 0
      ? `أطِل الصوت في مدّ كلمة «${maddIssues[0].word}» بمقدار حركتين.`
      : missingWords.length > 0
        ? `تتبّع السطر بالإصبع حتى لا تسقط كلمة «${missingWords[0]}».`
        : hesitationPauses.length > 0
          ? 'اقرأ الجملة متصلةً دون توقف إلا عند الفواصل أو نهاية النص.'
          : 'قراءة واضحة أولياً — تبقى مراجعة الحركات والتشكيل مع معلمك لاعتماد الدرجة النهائية.'

  const remedialExercises = generateRemedialExercises({
    target,
    ops: diff.ops,
    phoneticConfusions,
    maddIssues,
    badLetters,
    wcpm,
    hesitationPauses,
  })

  return {
    score: finalScore,
    wordAccuracy,
    wcpm,
    durationSec: measuredDuration,
    verdict: verdictFor(finalScore),
    hasTranscript: true,
    transcriptSource,
    audioAnalyzed,
    subScores: {
      wordAccuracy,
      letterAccuracy,
      fluencyScore,
      maddScore,
      tashkeelScore: null,
    },
    tashkeelVerification,
    scoreBreakdown: {
      wordWeight: 0.5,
      letterWeight: 0.25,
      fluencyWeight: 0.15,
      maddWeight: 0.1,
      rawWeightedScore,
      unclearArticulationPenalty: unclearCapPenalty + observableErrorPenalty,
      capApplied: rawWeightedScore > effectiveCap ? effectiveCap : null,
      capReason: rawWeightedScore > effectiveCap ? capReason : null,
      finalProvisionalScore: finalScore,
    },
    acousticMetrics: acoustic,
    timelineErrors,
    phoneticConfusions,
    maddIssues,
    ops: diff.ops,
    counts: {
      ...diff.counts,
      phoneticConfusions: phoneticConfusions.length,
      maddErrors: maddIssues.length,
      hesitations: hesitationPauses.length,
    },
    totalWords: diff.total,
    letters,
    notes: notes.slice(0, 4),
    tip,
    remedialExercises,
    limitations: {
      assessesAcousticMakharij: 'partial_confusion_and_clarity',
      assessesMudud: audioAnalyzed,
      assessesTashkeel: false,
      asrDistinguished: true,
      requiresTeacherReview: true,
    },
    source: audioAnalyzed ? 'local-acoustic-asr' : 'local',
    formula:
      'min(cap(88_audio|80_text), round(0.50*wordAccuracy + 0.25*letterAccuracy + 0.15*fluency + 0.10*madd - penalties))',
  }
}

export { PHONETIC_CONFUSION_FAMILIES }
