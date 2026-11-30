// تحليل القراءة الجهرية — محلي وفوري بالكامل
// يقارن ما نُطق بما هو مطلوب: كلمة بكلمة وحرفاً بحرف، ثم يكتب تقريراً تعليمياً.
// لا يستدعي أي خدمة ذكاء اصطناعي، فلا يستهلك رصيداً ولا يتوقف عند حدّه.

import { normalizeArabic, stripDiacritics, similarity } from './arabic'
import { diffWords } from './textDiff'

const ARABIC = /[\u0621-\u064A]/
const LETTER_CAP = 64

// مخرج كل حرف — لصياغة ملاحظة تعليمية عند الخطأ
const MUKHRAJ = {
  'ا': 'أقصى الحلق',
  'ه': 'أقصى الحلق',
  'ع': 'وسط الحلق',
  'ح': 'وسط الحلق',
  'غ': 'أدنى الحلق',
  'خ': 'أدنى الحلق',
  'ق': 'أقصى اللسان',
  'ك': 'أقصى اللسان',
  'ج': 'وسط اللسان',
  'ش': 'وسط اللسان',
  'ي': 'وسط اللسان',
  'ض': 'حافة اللسان',
  'ل': 'حافة اللسان',
  'ن': 'طرف اللسان',
  'ر': 'طرف اللسان',
  'ط': 'طرف اللسان',
  'د': 'طرف اللسان',
  'ت': 'طرف اللسان',
  'ص': 'طرف اللسان',
  'ز': 'طرف اللسان',
  'س': 'طرف اللسان',
  'ث': 'طرف اللسان وأطراف الثنايا',
  'ذ': 'طرف اللسان وأطراف الثنايا',
  'ظ': 'طرف اللسان وأطراف الثنايا',
  'ف': 'باطن الشفة السفلى',
  'ب': 'الشفتان',
  'م': 'الشفتان',
  'و': 'الشفتان',
}

export function verdictFor(score) {
  if (score >= 85) return 'ممتاز'
  if (score >= 60) return 'جيد'
  return 'يحتاج تدريب'
}

function clampScore(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

function lettersOnly(word) {
  return stripDiacritics(String(word || '')).split('').filter((ch) => ARABIC.test(ch))
}

function noteForLetter(letter) {
  const place = MUKHRAJ[letter]
  return place
    ? `الحرف «${letter}» لم يُسمع بوضوح — مخرجه من ${place}.`
    : `الحرف «${letter}» لم يُسمع بوضوح — راجعه مع معلمك.`
}

/**
 * تحليل محلي: يبني الدرجة والحروف والملاحظات من مقارنة النص بالنص المسموع.
 */
export function localEvaluation({ target, transcript }) {
  const heard = String(transcript || '').trim()
  const refWords = String(target || '').split(/\s+/).filter(Boolean)

  if (!heard) {
    return {
      score: 0,
      verdict: 'لم نسمعك',
      letters: [],
      notes: ['لم يصلنا صوت واضح. اقترب من الميكروفون واقرأ بصوت أوضح قليلاً.'],
      tip: 'خذ نَفَساً واقرأ على مهل، جملة بعد جملة.',
      source: 'local',
    }
  }

  const diff = diffWords(target, heard)

  // حالة كل حرف في النص المرجعي، مرتبة بنفس ترتيب حروف النص
  const allChars = lettersOnly(target)
  const statuses = new Array(allChars.length).fill('neutral')
  const letterNotes = new Array(allChars.length).fill('')

  let cursor = 0
  let gained = 0
  const substitutedWords = []
  const missingWords = []
  const addedWords = []
  const badLetters = new Map() // حرف → عدّ

  for (const op of diff.ops) {
    if (op.type === 'added') {
      addedWords.push(op.heard)
      continue
    }

    const wordChars = lettersOnly(op.ref)
    const start = cursor
    cursor += wordChars.length

    // نتوقف عن وسم الحروف بعد حدّ معين حتى لا يزدحم التقرير
    if (start >= LETTER_CAP) continue
    const end = Math.min(start + wordChars.length, LETTER_CAP)

    if (op.type === 'correct') {
      gained += 1
      for (let i = start; i < end; i++) statuses[i] = 'good'
      continue
    }

    if (op.type === 'missing') {
      missingWords.push(op.ref)
      for (let i = start; i < end; i++) {
        const letter = allChars[i]
        statuses[i] = 'bad'
        letterNotes[i] = noteForLetter(letter)
        badLetters.set(letter, (badLetters.get(letter) || 0) + 1)
      }
      continue
    }

    // كلمة مُستبدلة — نقارن حروفها بما سُمع
    const heardWord = String(op.heard || '')
    const heardChars = new Set(lettersOnly(heardWord))
    gained += Math.max(0, Math.min(1, similarity(op.ref, heardWord)))
    substitutedWords.push({ ref: op.ref, heard: heardWord })

    for (let i = start; i < end; i++) {
      const letter = allChars[i]
      if (!letter) continue
      if (heardChars.has(letter)) {
        statuses[i] = 'near'
        letterNotes[i] = `الحرف «${letter}» سُمع لكن الكلمة نُطقت «${heardWord}» بدل «${op.ref}».`
      } else {
        statuses[i] = 'bad'
        letterNotes[i] = noteForLetter(letter)
        badLetters.set(letter, (badLetters.get(letter) || 0) + 1)
      }
    }
  }

  // الدرجة: وزن الكلمات الصحيحة، مع خصم بسيط للكلمات الزائدة
  const base = (gained / Math.max(1, refWords.length)) * 100
  const penalty = Math.min(15, addedWords.length * 4)
  const score = clampScore(base - penalty)

  const letters = allChars.slice(0, LETTER_CAP).map((letter, i) => ({
    letter,
    status: statuses[i] || 'neutral',
    note: letterNotes[i] || '',
  }))

  // الملاحظات
  const notes = []
  if (substitutedWords.length) {
    const sample = substitutedWords
      .slice(0, 2)
      .map((w) => `«${w.ref}» سُمعت «${w.heard}»`)
      .join('، ')
    notes.push(`كلمات تحتاج تصحيحاً: ${sample}.`)
  }
  if (missingWords.length) {
    notes.push(
      missingWords.length === 1
        ? `كلمة «${missingWords[0]}» لم تُسمع — اقرأ كل كلمات النص.`
        : `${missingWords.length} كلمات لم تُسمع: ${missingWords.slice(0, 3).map((w) => `«${w}»`).join('، ')}.`
    )
  }
  if (addedWords.length) {
    notes.push(`${addedWords.length} كلمة زائدة ليست في النص — اقرأ النص كما هو.`)
  }
  if (score >= 85) {
    notes.unshift('نطقك واضح وقريب جداً من النص. أحسنت!')
  } else if (!notes.length) {
    notes.push('بعض الكلمات لم تُسمع كما هي — أعد المحاولة ببطء أكبر.')
  }

  // النصيحة: أبرز حرف يحتاج تدريباً
  let tip = 'اقرأ الكلمة حرفاً حرفاً ثم صِلها في نَفَس واحد.'
  if (score < 60 && missingWords.length) {
    tip = 'اقرأ بصوت أعلى وقريباً من الميكروفون، ولا تستعجل.'
  }
  const worst = [...badLetters.entries()].sort((a, b) => b[1] - a[1])[0]
  if (worst) {
    const place = MUKHRAJ[worst[0]]
    tip = place
      ? `تدرّب على حرف «${worst[0]}» ومخرجه من ${place}، ثم أعد قراءة الكلمة التي ورد فيه.`
      : `تدرّب على حرف «${worst[0]}» ثم أعد قراءة الكلمة التي ورد فيه.`
  }

  return {
    score,
    verdict: verdictFor(score),
    letters,
    notes: notes.slice(0, 4),
    tip,
    source: 'local',
  }
}

/**
 * تقييم المحاولة — متاح باسم موحّد لبقية الصفحات، ويعمل فوراً بلا شبكة.
 */
export async function evaluatePronunciation({ target, transcript }) {
  return localEvaluation({ target, transcript })
}

export { normalizeArabic, stripDiacritics, similarity }
