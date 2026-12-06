// وحدة التحليل الصوتي-اللغوي والتشكيل والمدود والوقف والوصل للغة العربية
// تحافظ على التشكيل الكامل للنص المرجعي، وتكشف التباسات الحروف المتقاربة صوتياً دون تبريرها أو إخفائها.

export const FATHA = '\u064E'
export const DAMMA = '\u064F'
export const KASRA = '\u0650'
export const SUKUN = '\u0652'
export const SHADDA = '\u0651'
export const FATHATAN = '\u064B'
export const DAMMATAN = '\u064C'
export const KASRATAN = '\u064D'
export const DAGGER_ALIF = '\u0670'

const ALL_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g
const ARABIC_LETTER_RE = /^[\u0621-\u064A]$/
const CLAUSE_END_PUNCT_RE = /[.،؟!؛:\n]$/

export interface PhoneticFamily {
  id: string
  label: string
  tip: string
  match: (a: string, b: string) => boolean
}

const HAMZA_SET = new Set(['أ', 'إ', 'آ', 'ا', 'ء', 'ؤ', 'ئ'])

export const PHONETIC_CONFUSION_FAMILIES: PhoneticFamily[] = [
  {
    id: 'sin_sad_tha',
    label: 'س / ص / ث',
    tip: 'ميّز بين صفير السين المرققة، وتفخيم الصاد وإطباقها، وإخراج طرف اللسان في الثاء.',
    match: (a, b) => a !== b && new Set(['س', 'ص', 'ث']).has(a) && new Set(['س', 'ص', 'ث']).has(b),
  },
  {
    id: 'ta_taa',
    label: 'ت / ط',
    tip: 'ميّز بين التاء المرققة والطاء المفخمة المطبقة مع عدم إبدال أحدهما بالآخر.',
    match: (a, b) => a !== b && new Set(['ت', 'ط']).has(a) && new Set(['ت', 'ط']).has(b),
  },
  {
    id: 'dal_dad',
    label: 'د / ض',
    tip: 'ميّز بين الدال المرققة والضاد المفخمة من حافة اللسان.',
    match: (a, b) => a !== b && new Set(['د', 'ض']).has(a) && new Set(['د', 'ض']).has(b),
  },
  {
    id: 'dhal_zha_zay',
    label: 'ذ / ظ / ز',
    tip: 'ميّز بين الذال اللثوية والظاء المفخمة والزاي ذات الصفير.',
    match: (a, b) => a !== b && new Set(['ذ', 'ظ', 'ز']).has(a) && new Set(['ذ', 'ظ', 'ز']).has(b),
  },
  {
    id: 'ha_haa',
    label: 'ح / ه',
    tip: 'أخرج الحاء من وسط الحلق بوضوح والهاء من أقصى الحلق برفق دون خلط.',
    match: (a, b) => a !== b && new Set(['ح', 'ه']).has(a) && new Set(['ح', 'ه']).has(b),
  },
  {
    id: 'ayn_hamza',
    label: 'ع / أ',
    tip: 'أخرج حرف العين من وسط الحلق بوضوح وتجنّب إبداله همزةً أو ألفاً.',
    match: (a, b) => (a === 'ع' && HAMZA_SET.has(b)) || (b === 'ع' && HAMZA_SET.has(a)),
  },
  {
    id: 'qaf_kaf',
    label: 'ق / ك',
    tip: 'أخرج القاف من أقصى اللسان مع الحنك اللحمي، والكاف من الحنك العظمي للأمام.',
    match: (a, b) => a !== b && new Set(['ق', 'ك']).has(a) && new Set(['ق', 'ك']).has(b),
  },
]

export function findPhoneticConfusion(expectedChar: string, observedChar: string): PhoneticFamily | null {
  if (!expectedChar || !observedChar || expectedChar === observedChar) return null
  for (const fam of PHONETIC_CONFUSION_FAMILIES) {
    if (fam.match(expectedChar, observedChar)) return fam
  }
  return null
}

export function stripDiacriticsStrict(text = ''): string {
  return String(text || '').replace(ALL_DIACRITICS_RE, '')
}

/**
 * هيكل حرفي صارم يحافظ على الهمزات والتاء المربوطة والألف المقصورة،
 * ولا يسمح بـ ة -> ه إلا في سياق الوقف المشروع.
 */
export function strictWordSkeleton(rawWord = '', allowWaqfTaMarbuta = false): string {
  let clean = stripDiacriticsStrict(rawWord)
    .replace(/[^\u0621-\u064A]/g, '')
    .trim()
  if (allowWaqfTaMarbuta && clean.endsWith('ة')) {
    clean = clean.slice(0, -1) + 'ه'
  }
  return clean
}

/**
 * هيكل تقريبي يُستخدم فقط لمحاذاة الكلمات عبر البرمجة الديناميكية
 * حتى لا تضيع المحاذاة عند التباس الهمزة أو التاء المربوطة،
 * لكن المطابقة النهائية والخصم يعتمدان على strictWordSkeleton والتحليل الصوتي.
 */
export function coarseWordSkeleton(rawWord = ''): string {
  return stripDiacriticsStrict(rawWord)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0621-\u064A]/g, '')
    .trim()
}

export interface LetterUnit {
  letter: string
  diacritics: string
  hasFatha: boolean
  hasDamma: boolean
  hasKasra: boolean
  hasSukun: boolean
  hasShadda: boolean
  hasTanween: boolean
  tanweenKind: 'fath' | 'damm' | 'kasr' | null
  isMadd: boolean
  maddKind: 'alif' | 'waw' | 'ya' | null
}

export interface WordPhonology {
  raw: string
  strict: string
  coarse: string
  waqfAllowed: boolean
  units: LetterUnit[]
  mudud: Array<{ letterIndex: number; letter: string; kind: 'alif' | 'waw' | 'ya' }>
  shaddaCount: number
  tanweenCount: number
  shortVowelCount: number
  sukunCount: number
  hasTaMarbutaEnd: boolean
  hasFathTanweenEnd: boolean
}

export function parseWordPhonology(rawToken: string, waqfAllowed = false): WordPhonology {
  const units: LetterUnit[] = []
  const chars = Array.from(String(rawToken || ''))

  for (let idx = 0; idx < chars.length; idx++) {
    const ch = chars[idx]
    if (!ARABIC_LETTER_RE.test(ch)) continue
    let d = ''
    let j = idx + 1
    while (j < chars.length && ALL_DIACRITICS_RE.test(chars[j])) {
      d += chars[j]
      j++
    }
    ALL_DIACRITICS_RE.lastIndex = 0
    idx = j - 1

    const hasFatha = d.includes(FATHA) || d.includes(DAGGER_ALIF)
    const hasDamma = d.includes(DAMMA)
    const hasKasra = d.includes(KASRA)
    const hasSukun = d.includes(SUKUN)
    const hasShadda = d.includes(SHADDA)
    const tanweenKind = d.includes(FATHATAN)
      ? 'fath'
      : d.includes(DAMMATAN)
        ? 'damm'
        : d.includes(KASRATAN)
          ? 'kasr'
          : null

    units.push({
      letter: ch,
      diacritics: d,
      hasFatha,
      hasDamma,
      hasKasra,
      hasSukun,
      hasShadda,
      hasTanween: tanweenKind !== null,
      tanweenKind,
      isMadd: false,
      maddKind: null,
    })
  }

  const mudud: WordPhonology['mudud'] = []
  let shaddaCount = 0
  let tanweenCount = 0
  let shortVowelCount = 0
  let sukunCount = 0

  for (let uIdx = 0; uIdx < units.length; uIdx++) {
    const u = units[uIdx]
    const prev = uIdx > 0 ? units[uIdx - 1] : null

    if (u.hasShadda) shaddaCount += 1
    if (u.hasTanween) tanweenCount += 1
    if (u.hasSukun) sukunCount += 1
    if (u.hasFatha || u.hasDamma || u.hasKasra) shortVowelCount += 1

    const hasNoVowelMark = !u.hasFatha && !u.hasDamma && !u.hasKasra && !u.hasShadda && !u.hasTanween
    if (u.letter === 'آ' || (u.letter === 'ا' && uIdx > 0 && hasNoVowelMark && (!prev || prev.hasFatha || !prev.diacritics))) {
      // استثناء همزة الوصل في «الـ» وألف تنوين الفتح في نهاية الكلمة
      const isAlPrefix = uIdx === 0
      const isTanweenCarrier = uIdx === units.length - 1 && prev?.tanweenKind === 'fath'
      if (!isAlPrefix && !isTanweenCarrier) {
        u.isMadd = true
        u.maddKind = 'alif'
        mudud.push({ letterIndex: uIdx, letter: u.letter, kind: 'alif' })
      }
    } else if (u.letter === 'و' && uIdx > 0 && hasNoVowelMark && !u.hasSukun && prev?.hasDamma) {
      u.isMadd = true
      u.maddKind = 'waw'
      mudud.push({ letterIndex: uIdx, letter: 'و', kind: 'waw' })
    } else if (u.letter === 'ي' && uIdx > 0 && hasNoVowelMark && !u.hasSukun && prev?.hasKasra) {
      u.isMadd = true
      u.maddKind = 'ya'
      mudud.push({ letterIndex: uIdx, letter: 'ي', kind: 'ya' })
    } else if (u.letter === 'ى' && uIdx === units.length - 1 && prev?.hasFatha) {
      u.isMadd = true
      u.maddKind = 'alif'
      mudud.push({ letterIndex: uIdx, letter: 'ى', kind: 'alif' })
    }
  }

  const lastUnit = units[units.length - 1]
  const prevUnit = units.length >= 2 ? units[units.length - 2] : null
  const hasTaMarbutaEnd = lastUnit?.letter === 'ة'
  const hasFathTanweenEnd = Boolean(lastUnit?.tanweenKind === 'fath' || (lastUnit?.letter === 'ا' && prevUnit?.tanweenKind === 'fath'))

  return {
    raw: rawToken,
    strict: strictWordSkeleton(rawToken, waqfAllowed),
    coarse: coarseWordSkeleton(rawToken),
    waqfAllowed,
    units,
    mudud,
    shaddaCount,
    tanweenCount,
    shortVowelCount,
    sukunCount,
    hasTaMarbutaEnd,
    hasFathTanweenEnd,
  }
}

export function tokenizeDiacritizedReference(target: string): WordPhonology[] {
  const rawParts = String(target || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)

  const parsed: WordPhonology[] = []
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i]
    const coarse = coarseWordSkeleton(part)
    if (!coarse) continue
    const isLast = i === rawParts.length - 1
    const hasClausePunct = CLAUSE_END_PUNCT_RE.test(part)
    parsed.push(parseWordPhonology(part, isLast || hasClausePunct))
  }
  return parsed
}

export interface LetterAlignmentOp {
  type: 'match' | 'phonetic_confusion' | 'letter_sub' | 'letter_missing' | 'letter_added'
  expected?: string
  observed?: string
  family?: PhoneticFamily
}

export function alignWordLetters(
  refLetters: string[],
  heardLetters: string[],
): {
  ops: LetterAlignmentOp[]
  matched: number
  phoneticConfusions: Array<{ expected: string; observed: string; family: PhoneticFamily }>
  substitutions: number
  missing: number
  added: number
} {
  const m = refLetters.length
  const n = heardLetters.length
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i * 2
  for (let j = 1; j <= n; j++) dp[0][j] = j * 2

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const a = refLetters[i - 1]
      const b = heardLetters[j - 1]
      let subCost = 3
      if (a === b) subCost = 0
      else if (findPhoneticConfusion(a, b)) subCost = 2
      dp[i][j] = Math.min(dp[i - 1][j] + 2, dp[i][j - 1] + 2, dp[i - 1][j - 1] + subCost)
    }
  }

  const ops: LetterAlignmentOp[] = []
  let i = m
  let j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const a = refLetters[i - 1]
      const b = heardLetters[j - 1]
      const subCost = a === b ? 0 : findPhoneticConfusion(a, b) ? 2 : 3
      if (dp[i][j] === dp[i - 1][j - 1] + subCost) {
        if (a === b) {
          ops.push({ type: 'match', expected: a, observed: b })
        } else {
          const fam = findPhoneticConfusion(a, b)
          if (fam) {
            ops.push({ type: 'phonetic_confusion', expected: a, observed: b, family: fam })
          } else {
            ops.push({ type: 'letter_sub', expected: a, observed: b })
          }
        }
        i--
        j--
        continue
      }
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + 2) {
      ops.push({ type: 'letter_missing', expected: refLetters[i - 1] })
      i--
    } else {
      ops.push({ type: 'letter_added', observed: heardLetters[j - 1] })
      j--
    }
  }
  ops.reverse()

  let matched = 0
  let substitutions = 0
  let missing = 0
  let added = 0
  const phoneticConfusions: Array<{ expected: string; observed: string; family: PhoneticFamily }> = []

  for (const op of ops) {
    if (op.type === 'match') matched += 1
    else if (op.type === 'phonetic_confusion' && op.family && op.expected && op.observed) {
      phoneticConfusions.push({ expected: op.expected, observed: op.observed, family: op.family })
    } else if (op.type === 'letter_sub') substitutions += 1
    else if (op.type === 'letter_missing') missing += 1
    else if (op.type === 'letter_added') added += 1
  }

  return { ops, matched, phoneticConfusions, substitutions, missing, added }
}

/**
 * كشف فقدان حرف مدّ واضح أو تغيّر في التاء المربوطة/الهمزة/التنوين بين المرجع وما فُرّغ آلياً.
 */
export function inspectWordMaddAndMorphology(
  refWord: WordPhonology,
  heardRaw: string,
): {
  missingMadd: Array<{ letter: string; kind: 'alif' | 'waw' | 'ya' }>
  morphOrEndingIssues: string[]
  hamzaMismatch: boolean
  taMarbutaWaslIssue: boolean
} {
  const heardLetters = Array.from(strictWordSkeleton(heardRaw, false))
  const refLetters = refWord.units.map((u) => u.letter)

  const missingMadd: Array<{ letter: string; kind: 'alif' | 'waw' | 'ya' }> = []
  const morphOrEndingIssues: string[] = []

  // فحص المدود المتوقعة داخل الكلمة المرجعية
  if (refWord.mudud.length > 0 && heardLetters.length > 0) {
    for (const madd of refWord.mudud) {
      const targetChar = madd.letter === 'آ' ? 'ا' : madd.letter
      const refCount = refLetters.filter((c) => (c === 'آ' ? 'ا' : c) === targetChar).length
      const heardCount = heardLetters.filter((c) => (c === 'آ' ? 'ا' : c) === targetChar).length
      if (heardCount < refCount) {
        missingMadd.push({ letter: madd.letter, kind: madd.kind })
      }
    }
  }

  // فحص التاء المربوطة في الوصل مقابل الوقف
  let taMarbutaWaslIssue = false
  if (refWord.hasTaMarbutaEnd && !refWord.waqfAllowed) {
    const hStrict = strictWordSkeleton(heardRaw, false)
    if (hStrict.endsWith('ه') && !hStrict.endsWith('ة')) {
      taMarbutaWaslIssue = true
      morphOrEndingIssues.push(`نُطقت التاء المربوطة هاءً في موضع الوصل في كلمة «${refWord.raw}».`)
    }
  }

  // فحص ألف تنوين الفتح في الوصل أو غيابها
  if (refWord.hasFathTanweenEnd && !refWord.waqfAllowed) {
    const lastRef = refLetters[refLetters.length - 1]
    if (lastRef === 'ا' && heardLetters[heardLetters.length - 1] !== 'ا') {
      morphOrEndingIssues.push(`سقوط ألف تنوين الفتح في كلمة «${refWord.raw}».`)
    }
  }

  // فحص اختلاف الهمزات الصريح (أ/إ/آ/ء مقابل حذفها أو تغيرها)
  let hamzaMismatch = false
  const endsWithHamza = refLetters[refLetters.length - 1] === 'ء'
  if (endsWithHamza && heardLetters[heardLetters.length - 1] !== 'ء') {
    hamzaMismatch = true
    morphOrEndingIssues.push(`سقوط الهمزة المتطرفة أو حركتها في نهاية كلمة «${refWord.raw}».`)
  } else {
    const refHamzas = refLetters.filter((c) => c === 'أ' || c === 'إ' || c === 'آ' || c === 'ؤ' || c === 'ئ')
    if (refHamzas.length > 0) {
      const hStrict = strictWordSkeleton(heardRaw, refWord.waqfAllowed)
      if (
        hStrict !== refWord.strict &&
        coarseWordSkeleton(heardRaw) === refWord.coarse &&
        !taMarbutaWaslIssue
      ) {
        hamzaMismatch = true
        morphOrEndingIssues.push(`اختلاف في تحقيق الهمزة أو رسمها الصوتي في كلمة «${refWord.raw}».`)
      }
    }
  }

  return {
    missingMadd,
    morphOrEndingIssues,
    hamzaMismatch,
    taMarbutaWaslIssue,
  }
}
