// محرك التقييم الصوتي-اللغوي المحلي (Arabic NLP + Acoustic API Client)
// يرسل audioId إلى الخادم لتحليل التسجيل الصوتي الأصلي عبر faster-whisper وDSP دون أي خدمات مدفوعة.

import { normalizeArabic, stripDiacritics, similarity } from './arabic'
import { diffWords, tokenizeArabicWords, detectPhoneticConfusionPair } from './textDiff'
import { getHeaders } from './lib/_headers'

const ARABIC = /[\u0621-\u064A]/
const LETTER_CAP = 64

export function verdictFor(score) {
  if (score === null || score === undefined) return 'تعذر التقييم الآلي، بانتظار مراجعة المعلم'
  if (score >= 85) return 'قراءة جيدة جداً (بانتظار مراجعة الحركات)'
  if (score >= 65) return 'جيد — مع ملاحظات في النطق أو الطلاقة'
  return 'يحتاج تدريب ومراجعة صوتية'
}

function clampScore(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

function lettersOnly(word) {
  return stripDiacritics(String(word || '')).split('').filter((ch) => ARABIC.test(ch))
}

export function generateRemedialExercises({
  target = '',
  transcript = '',
  ops = null,
  counts = null,
  badLetters = null,
  wcpm = null,
}) {
  const diff = Array.isArray(ops) && counts ? { ops, counts } : diffWords(target, transcript)
  const resolvedOps = diff.ops || []
  const refWords = tokenizeArabicWords(target).map((w) => w.raw)
  const computedBadLetters = badLetters instanceof Map ? badLetters : new Map()

  if (!(badLetters instanceof Map)) {
    for (const op of resolvedOps) {
      if (op.type === 'missing' && op.ref) {
        for (const ch of lettersOnly(op.ref)) {
          computedBadLetters.set(ch, (computedBadLetters.get(ch) || 0) + 1)
        }
      } else if (op.type === 'substituted' && op.ref) {
        const heardSet = new Set(lettersOnly(op.heard || ''))
        for (const ch of lettersOnly(op.ref)) {
          if (!heardSet.has(ch)) {
            computedBadLetters.set(ch, (computedBadLetters.get(ch) || 0) + 1)
          }
        }
      }
    }
  }

  const exercises = []
  const phoneticSubs = resolvedOps.filter((o) => o.type === 'substituted' && o.confusedPair && o.ref)
  const otherSubs = resolvedOps.filter((o) => o.type === 'substituted' && !o.confusedPair && o.ref)
  const missing = resolvedOps.filter((o) => o.type === 'missing' && o.ref).map((o) => String(o.ref))
  const repeated = resolvedOps.filter((o) => o.type === 'added' && o.repeated && o.heard).map((o) => String(o.heard))

  if (phoneticSubs.length > 0) {
    exercises.push({
      id: 'ex_phonetic_makhraj',
      type: 'phonetic_makhraj',
      title: `تمرين مخارج الحروف المتقاربة (${phoneticSubs[0].confusedPair.group})`,
      instruction: 'انطق الحروف المتقابلة ببطء ووضوح، ثم أعد نطق الكلمة ثلاث مرات:',
      items: phoneticSubs.slice(0, 4).map(
        (o) => `كلمة «${o.ref}» ← سُمعت «${o.heard}»: انتبه للفرق بين «${o.confusedPair.expected}» و«${o.confusedPair.observed}».`
      ),
    })
  }

  if (otherSubs.length > 0) {
    exercises.push({
      id: 'ex_substitution',
      type: 'substitution',
      title: 'تمرين تمييز الكلمات المتبدّلة',
      instruction: 'قارن الكلمة المكتوبة بما فُرّغ وأعد قراءتها بتمهّل:',
      items: otherSubs.slice(0, 4).map(
        (o) => `كلمة «${o.ref}» سُمعت «${o.heard}» — تهجّ حروفها قبل نطقها في الجملة.`
      ),
    })
  }

  if (missing.length > 0 || repeated.length > 0) {
    const items = []
    if (missing.length > 0) {
      items.push(`كلمات لم تظهر في التفريغ: ${missing.slice(0, 4).map((w) => `«${w}»`).join('، ')}.`)
    }
    if (repeated.length > 0) {
      items.push(`تتبّع السطر بالإصبع لتجنب تكرار الكلمات: ${Array.from(new Set(repeated)).slice(0, 3).map((w) => `«${w}»`).join('، ')}.`)
    }
    exercises.push({
      id: 'ex_omission_repetition',
      type: 'omission_repetition',
      title: 'تمرين التتبع البصري واكتمال الجملة',
      instruction: 'ضع إصبعك تحت كل كلمة أثناء القراءة لضمان عدم الحذف أو التكرار:',
      items,
    })
  }

  const topLetters = [...computedBadLetters.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([ch]) => ch)
  if (topLetters.length > 0 && exercises.length < 3) {
    exercises.push({
      id: 'ex_letter_focus',
      type: 'letter_focus',
      title: 'تمرين تثبيت الحروف المتأثرة',
      instruction: 'تدرّب على نطق الكلمات التي تحتوي على الحروف المتأثرة:',
      items: topLetters.map((ch) => {
        const exampleWord = refWords.find((w) => lettersOnly(w).includes(ch)) || ch
        return `تدرّب على حرف «${ch}» داخل كلمة «${exampleWord}» ثم أعد قراءة الجملة.`
      }),
    })
  }

  if (exercises.length < 3) {
    exercises.push({
      id: 'ex_harakat_review',
      type: 'harakat_review',
      title: 'تمرين ضبط الحركات وأواخر الكلمات مع المعلم',
      instruction: 'اقرأ الكلمات بالتشكيل الكامل مع مراعاة الوقف الصحيح:',
      items: [
        refWords.length
          ? `ركّز على التشكيل في: ${refWords.slice(0, 4).map((w) => `«${w}»`).join('، ')}.`
          : 'اقرأ النص بصوت واضح مع إظهار الحركات.',
        wcpm != null
          ? `سرعتك المقاسة ${wcpm} كلمة صحيحة/دقيقة.`
          : 'حافظ على سرعة متوازنة تسمح ببيان الحركات والشدة والتنوين.',
      ],
    })
  }

  return exercises.slice(0, 3)
}

/**
 * تحليل احتياطي محلي في المتصفح عند تعذّر الوصول لمحرك الصوت على الخادم:
 * لا يمنح درجات مجانية لالتباس المخارج، ولا يمنح 100/100 إطلاقاً.
 */
export function localEvaluation({ target, transcript, durationSec = null }) {
  const heard = String(transcript || '').trim()
  const refTokens = tokenizeArabicWords(target)
  const totalWords = Math.max(1, refTokens.length)
  const validDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec >= 1.0
      ? Number(durationSec.toFixed(1))
      : null

  const tashkeelVerification = {
    verified: false,
    status: 'unverified_needs_teacher_review',
    reason: 'التحليل النصي في المتصفح لا يتحقق من الحركات القصيرة أو المخارج صوتياً؛ مراجعة المعلم مطلوبة.',
    diacriticWordCount: refTokens.length,
  }

  if (!heard) {
    const emptyCounts = {
      correct: 0,
      substituted: 0,
      missing: refTokens.length,
      added: 0,
      repeated: 0,
      phoneticConfusions: 0,
      asrSuspected: 0,
      trueErrors: refTokens.length,
    }
    return {
      score: null,
      wordAccuracy: null,
      wcpm: null,
      durationSec: validDuration,
      verdict: 'تعذر التقييم الآلي، بانتظار مراجعة المعلم',
      hasTranscript: false,
      transcript: '',
      transcriptSource: 'none',
      audioAnalyzed: false,
      subScores: {
        wordAccuracy: null,
        letterAccuracy: null,
        fluencyScore: null,
        maddScore: null,
        tashkeelScore: null,
      },
      tashkeelVerification,
      scoreBreakdown: null,
      acousticMetrics: null,
      timelineErrors: [],
      phoneticConfusions: [],
      maddIssues: [],
      ops: refTokens.map((t) => ({ type: 'missing', ref: t.raw, errorCategory: 'missing' })),
      counts: emptyCounts,
      totalWords: refTokens.length,
      letters: [],
      notes: [
        'تعذّر استخراج نص مقروء من التعرف على الكلام — لم يتم اختلاق أي نص بديل.',
        'إذا كان التسجيل الصوتي محفوظاً، يمكن للمعلم الاستماع إليه مباشرة واعتماد التقييم.',
      ],
      tip: 'تأكد من السماح بالميكروفون والقراءة بوضوح، أو أرسل التسجيل الصوتي لمراجعة المعلم.',
      remedialExercises: generateRemedialExercises({
        target,
        transcript: '',
        ops: [],
        counts: emptyCounts,
        badLetters: new Map(),
        wcpm: null,
      }),
      limitations: {
        assessesAcousticMakharij: false,
        assessesMudud: false,
        assessesTashkeel: false,
        asrDistinguished: true,
        requiresTeacherReview: true,
      },
      privacyMode: 'minors-local-only',
      source: 'local',
      formula: 'no_transcript_awaiting_teacher_review',
    }
  }

  const diff = diffWords(target, heard)
  const allChars = lettersOnly(target)
  const statuses = new Array(allChars.length).fill('neutral')
  const letterNotes = new Array(allChars.length).fill('')
  const badLetters = new Map()
  const phoneticConfusions = []
  const timelineErrors = []

  let cursor = 0
  let wordCredit = 0
  let strictMatchedLetters = 0
  let letterPenaltyPoints = 0

  for (const op of diff.ops) {
    if (op.type === 'added') {
      timelineErrors.push({
        type: op.repeated ? 'repetition' : 'addition',
        word: op.heard || '',
        startSec: null,
        endSec: null,
        detail: op.repeated ? `تكرار كلمة «${op.heard}»` : `إضافة كلمة «${op.heard}»`,
        severity: 'medium',
      })
      continue
    }

    const wordChars = lettersOnly(op.ref)
    const start = cursor
    cursor += wordChars.length

    if (op.type === 'correct') {
      wordCredit += 1
      strictMatchedLetters += wordChars.length
      if (start < LETTER_CAP) {
        const end = Math.min(start + wordChars.length, LETTER_CAP)
        for (let i = start; i < end; i++) statuses[i] = 'good'
      }
      continue
    }

    if (op.type === 'missing') {
      letterPenaltyPoints += wordChars.length * 4
      timelineErrors.push({
        type: 'omission',
        word: op.ref || '',
        startSec: null,
        endSec: null,
        detail: `لم تظهر كلمة «${op.ref}» في التفريغ.`,
        severity: 'high',
      })
      if (start < LETTER_CAP) {
        const end = Math.min(start + wordChars.length, LETTER_CAP)
        for (let i = start; i < end; i++) {
          const letter = allChars[i]
          statuses[i] = 'bad'
          letterNotes[i] = `الحرف «${letter}» ضمن كلمة «${op.ref}» غير المسموعة.`
          badLetters.set(letter, (badLetters.get(letter) || 0) + 1)
        }
      }
      continue
    }

    const heardWord = String(op.heard || '')
    const confused = op.confusedPair || detectPhoneticConfusionPair(op.ref, heardWord)
    if (confused) {
      letterPenaltyPoints += 6
      phoneticConfusions.push({
        word: op.ref,
        heard: heardWord,
        expected: confused.expected,
        observed: confused.observed,
        group: confused.group,
        tip: `انتبه للتمييز بين «${confused.expected}» و«${confused.observed}».`,
        startSec: null,
        endSec: null,
      })
      timelineErrors.push({
        type: 'phonetic_confusion',
        word: op.ref || '',
        heard: heardWord,
        startSec: null,
        endSec: null,
        detail: `التباس صوتي في «${op.ref}» ← «${heardWord}» (${confused.expected} إلى ${confused.observed}).`,
        severity: 'high',
      })
    } else {
      letterPenaltyPoints += 4
      if ((op.similarity ?? 0) >= 0.72) wordCredit += 0.35
      timelineErrors.push({
        type: 'phonetic_confusion',
        word: op.ref || '',
        heard: heardWord,
        startSec: null,
        endSec: null,
        detail: `استبدال كلمة «${op.ref}» بـ «${heardWord}».`,
        severity: 'high',
      })
    }

    const heardChars = new Set(lettersOnly(heardWord))
    for (const ch of wordChars) {
      if (heardChars.has(ch)) strictMatchedLetters += 1
    }
    if (start < LETTER_CAP) {
      const end = Math.min(start + wordChars.length, LETTER_CAP)
      for (let i = start; i < end; i++) {
        const letter = allChars[i]
        if (!letter) continue
        if (confused && letter === confused.expected) {
          statuses[i] = 'bad'
          letterNotes[i] = `التباس مخرج (${confused.group}): سُمع «${confused.observed}» بدل «${letter}».`
          badLetters.set(letter, (badLetters.get(letter) || 0) + 1)
        } else if (heardChars.has(letter)) {
          statuses[i] = 'near'
          letterNotes[i] = `الحرف «${letter}» حاضر لكن الكلمة فُرّغت «${heardWord}» بدل «${op.ref}».`
        } else {
          statuses[i] = 'bad'
          letterNotes[i] = `الحرف «${letter}» تغيّر أو سقط في «${heardWord}».`
          badLetters.set(letter, (badLetters.get(letter) || 0) + 1)
        }
      }
    }
  }

  const nonRepeatedAdded = Math.max(0, diff.counts.added - diff.counts.repeated)
  const addRepPenalty = Math.min(20, nonRepeatedAdded * 4 + diff.counts.repeated * 3)
  const wordAccuracy = clampScore((wordCredit / totalWords) * 100 - addRepPenalty)
  const totalRefLetters = Math.max(1, allChars.length)
  const letterAccuracy = clampScore((strictMatchedLetters / totalRefLetters) * 100 - Math.min(48, letterPenaltyPoints * 1.1))
  const wcpm = validDuration != null ? Math.round((diff.counts.correct / validDuration) * 60) : null

  let fluencyScore = null
  if (wcpm !== null) {
    let f = 92
    if (wcpm < 40) f -= 20
    else if (wcpm > 160) f -= 12
    f -= Math.min(20, diff.counts.repeated * 7)
    fluencyScore = clampScore(f)
  }

  const effectiveFluency = fluencyScore ?? wordAccuracy
  const observablePenalty = Math.min(22, phoneticConfusions.length * 4 + diff.counts.missing * 3 + diff.counts.repeated * 2)
  const rawScore = Math.max(0, Math.round(0.55 * wordAccuracy + 0.25 * letterAccuracy + 0.2 * effectiveFluency - observablePenalty))
  const obsErrors = phoneticConfusions.length + diff.counts.substituted + diff.counts.missing + diff.counts.repeated
  const cap = obsErrors > 0 ? Math.max(40, 80 - 4 - Math.min(12, (obsErrors - 1) * 2)) : 80
  const score = Math.min(cap, rawScore)

  const letters = allChars.slice(0, LETTER_CAP).map((letter, i) => ({
    letter,
    status: statuses[i] || 'neutral',
    note: letterNotes[i] || '',
  }))

  const notes = []
  if (phoneticConfusions.length) {
    notes.push(`رُصد التباس في المخارج المتقاربة: ${phoneticConfusions.slice(0, 2).map((c) => `«${c.word}» (${c.expected} ← ${c.observed})`).join('، ')}.`)
  }
  const missingWords = diff.ops.filter((o) => o.type === 'missing').map((o) => String(o.ref))
  if (missingWords.length) {
    notes.push(
      missingWords.length === 1
        ? `كلمة «${missingWords[0]}» لم تظهر في التفريغ النصي.`
        : `${missingWords.length} كلمات لم تظهر في التفريغ: ${missingWords.slice(0, 3).map((w) => `«${w}»`).join('، ')}.`
    )
  }
  if (diff.counts.repeated > 0) notes.push(`تكررت ${diff.counts.repeated} كلمة أثناء القراءة.`)
  notes.push('لم يتوفر تحليل صوتي خام في هذا التقدير الاحتياطي — الحد الأقصى الآلي 80% حتى مراجعة المعلم.')

  const tip = phoneticConfusions.length
    ? `ركّز على التمييز بين «${phoneticConfusions[0].expected}» و«${phoneticConfusions[0].observed}» في كلمة «${phoneticConfusions[0].word}».`
    : missingWords.length
      ? `اقرأ النص كاملاً مع تتبّع السطر لضمان عدم سقوط كلمة «${missingWords[0]}».`
      : 'واصل القراءة الواضحة؛ يستمع المعلم للتسجيل لاعتماد النطق والتشكيل.'

  const remedialExercises = generateRemedialExercises({
    target,
    transcript: heard,
    ops: diff.ops,
    counts: diff.counts,
    badLetters,
    wcpm,
  })

  return {
    score,
    wordAccuracy,
    wcpm,
    durationSec: validDuration,
    verdict: verdictFor(score),
    hasTranscript: true,
    transcript: heard,
    transcriptSource: 'browser-stt',
    audioAnalyzed: false,
    subScores: {
      wordAccuracy,
      letterAccuracy,
      fluencyScore,
      maddScore: null,
      tashkeelScore: null,
    },
    tashkeelVerification,
    scoreBreakdown: {
      wordWeight: 0.55,
      letterWeight: 0.25,
      fluencyWeight: 0.2,
      maddWeight: 0,
      rawWeightedScore: rawScore,
      unclearArticulationPenalty: observablePenalty,
      capApplied: rawScore > cap ? cap : null,
      capReason: rawScore > cap ? 'السقف الاحتياطي للتقييم النصي فقط دون تحليل صوتي خام 80%' : null,
      finalProvisionalScore: score,
    },
    acousticMetrics: null,
    timelineErrors,
    phoneticConfusions,
    maddIssues: [],
    ops: diff.ops,
    counts: diff.counts,
    totalWords: diff.total,
    letters,
    notes: notes.slice(0, 4),
    tip,
    remedialExercises,
    limitations: {
      assessesAcousticMakharij: false,
      assessesMudud: false,
      assessesTashkeel: false,
      asrDistinguished: true,
      requiresTeacherReview: true,
    },
    privacyMode: 'minors-local-only',
    source: 'local',
    formula: 'min(cap_80, round(0.55*wordAccuracy + 0.25*letterAccuracy + 0.20*fluency - penalties))',
  }
}

/**
 * تقييم المحاولة عبر محرك فهيم الصوتي-اللغوي المحلي على الخادم (Whisper + DSP) مع احتياطي المتصفح.
 */
export async function evaluatePronunciation({ target, transcript, levelName, focus, durationSec = null, audioId = null }) {
  const local = localEvaluation({ target, transcript, durationSec })
  try {
    const res = await fetch('/api/evaluate-reading', {
      method: 'POST',
      credentials: 'include',
      headers: getHeaders(),
      body: JSON.stringify({
        target,
        transcript,
        level: levelName,
        focusTip: focus,
        durationSec,
        audioId: audioId || null,
      }),
    })
    const data = await res.json().catch(() => null)
    if (res.ok && data && data.ok && data.score !== null && data.score !== undefined && data.hasTranscript) {
      return {
        ...local,
        ok: true,
        analysisStatus: data.analysisStatus || 'completed',
        score: data.score,
        wordAccuracy: data.wordAccuracy !== undefined ? data.wordAccuracy : local.wordAccuracy,
        wcpm: data.wcpm !== undefined ? data.wcpm : local.wcpm,
        durationSec: data.durationSec !== undefined ? data.durationSec : local.durationSec,
        verdict: data.verdict || local.verdict,
        hasTranscript: true,
        transcript: data.transcript !== undefined ? data.transcript : local.transcript,
        browserTranscript: data.browserTranscript || transcript || '',
        transcriptSource: data.transcriptSource || local.transcriptSource,
        audioAnalyzed: typeof data.audioAnalyzed === 'boolean' ? data.audioAnalyzed : local.audioAnalyzed,
        subScores: data.subScores || local.subScores,
        tashkeelVerification: data.tashkeelVerification || local.tashkeelVerification,
        scoreBreakdown: data.scoreBreakdown || local.scoreBreakdown,
        acousticMetrics: data.acousticMetrics !== undefined ? data.acousticMetrics : local.acousticMetrics,
        timelineErrors: Array.isArray(data.timelineErrors) ? data.timelineErrors : local.timelineErrors,
        phoneticConfusions: Array.isArray(data.phoneticConfusions) ? data.phoneticConfusions : local.phoneticConfusions,
        maddIssues: Array.isArray(data.maddIssues) ? data.maddIssues : local.maddIssues,
        ops: Array.isArray(data.ops) ? data.ops : local.ops,
        counts: data.localMetrics?.counts || local.counts,
        letters: Array.isArray(data.letters) ? data.letters : local.letters,
        source: data.source || 'local',
        tip: data.tip || local.tip,
        notes: Array.isArray(data.notes) && data.notes.length ? data.notes : local.notes,
        remedialExercises: Array.isArray(data.remedialExercises) && data.remedialExercises.length
          ? data.remedialExercises
          : local.remedialExercises,
        limitations: data.limitations || local.limitations,
        privacyMode: data.privacyMode || 'minors-local-only',
        aiStatus: data.aiStatus || 'local_acoustic_only',
        formula: data.localMetrics?.formula || local.formula,
      }
    }

    if (audioId || !local.hasTranscript || !res.ok || data?.ok === false) {
      return {
        ...local,
        ok: false,
        analysisStatus: data?.analysisStatus || 'failed',
        errorCode: data?.errorCode || `HTTP_${res.status}`,
        errorMessage:
          (data && typeof data.error === 'string' && data.error) ||
          'تعذر إكمال التحليل الصوتي للتسجيل حالياً. تسجيلك محفوظ — اضغط «إعادة التحليل».',
        score: null,
        hasTranscript: false,
        audioId: data?.audioId || audioId || null,
        durationSec: data?.durationSec ?? local.durationSec,
        acousticMetrics: data?.acousticMetrics ?? null,
      }
    }
  } catch {
    if (audioId || !local.hasTranscript) {
      return {
        ...local,
        ok: false,
        analysisStatus: 'failed',
        errorCode: 'NETWORK_ERROR',
        errorMessage: 'تعذّر الاتصال بخادم التحليل الصوتي. تحقّق من الشبكة ثم اضغط «إعادة التحليل».',
        score: null,
        hasTranscript: false,
        audioId: audioId || null,
      }
    }
  }

  return {
    ...local,
    ok: Boolean(local.hasTranscript && local.score !== null),
    analysisStatus: local.hasTranscript && local.score !== null ? 'completed' : 'failed',
  }
}

export { normalizeArabic, stripDiacritics, similarity }
