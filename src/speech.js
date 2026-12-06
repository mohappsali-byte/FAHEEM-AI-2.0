// التعرف على الكلام والنطق الصوتي داخل المتصفح
// ملاحظة خصوصية وتقنية صادقة:
// في متصفحات Chrome وEdge يعتمد Web Speech API غالباً على خدمة التعرف السحابية التابعة لمزود المتصفح (وليس محلياً 100%).
// وإذا لم يتوفر أو فشل، لا يتم اختلاق أي نص، ويُحفظ التسجيل الصوتي للمعلم للاستماع المباشر.

const RecognitionCtor =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null

function synth() {
  return typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis : null
}

let voicesPromise = null

function pickArabic(voices) {
  const list = Array.isArray(voices) ? voices : []
  const arabic = list.filter((v) => /^ar/i.test(v.lang || ''))
  if (!arabic.length) return null
  return (
    arabic.find((v) => /^ar[-_]SA/i.test(v.lang)) ||
    arabic.find((v) => /^ar[-_]EG/i.test(v.lang)) ||
    arabic[0]
  )
}

function readyVoices(timeout = 1500) {
  const s = synth()
  if (!s) return Promise.resolve([])
  if (voicesPromise) return voicesPromise
  voicesPromise = new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      try { s.onvoiceschanged = null } catch {}
      resolve(s.getVoices() || [])
    }
    if ((s.getVoices() || []).length) {
      finish()
      return
    }
    try { s.onvoiceschanged = finish } catch {}
    setTimeout(finish, timeout)
  })
  return voicesPromise
}

export async function speak(text, { rate = 1, onStart, onEnd } = {}) {
  const s = synth()
  const t = String(text || '').trim()
  if (!s || !t) return false

  let voices = s.getVoices() || []
  if (!voices.length) voices = await readyVoices()
  const voice = pickArabic(voices)
  if (!voice) return false

  const utterance = new SpeechSynthesisUtterance(t)
  utterance.lang = voice.lang || 'ar-SA'
  utterance.voice = voice
  utterance.rate = Math.min(1.5, Math.max(0.5, Number(rate) || 1))
  utterance.pitch = 1

  const guardMs = Math.min(90_000, 700 + ((t.length * 190) / utterance.rate))

  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      try { onEnd?.() } catch {}
      resolve(true)
    }
    utterance.onend = finish
    utterance.onerror = finish
    try { onStart?.() } catch {}
    try {
      s.speak(utterance)
    } catch {
      finish()
      return
    }
    setTimeout(finish, guardMs)
  })
}

export function stopSpeaking() {
  const s = synth()
  if (!s) return
  try { s.cancel() } catch {}
}

export async function hasArabicVoice() {
  const voices = await readyVoices()
  return !!pickArabic(voices)
}

export function hasArabicVoiceSync() {
  const s = synth()
  if (!s) return false
  const voices = s.getVoices() || []
  if (!voices.length) return false
  return !!pickArabic(voices)
}

export function recognitionSupported() {
  return !!RecognitionCtor
}

export function sttCapabilities() {
  return {
    recognitionSupported: !!RecognitionCtor,
    isGuaranteedLocal: false,
    privacyNotice: RecognitionCtor
      ? 'التعرف التلقائي على الكلام يعتمد على محرك المتصفح (في Chrome/Edge قد يرسل الصوت لخادم المتصفح، ولا نرسل أي بيانات لـ Gemini).'
      : 'التعرف التلقائي على الكلام غير مدعوم في هذا المتصفح — يُحفظ التسجيل الصوتي ليراجعه المعلم مباشرة.',
  }
}

export function listen({ lang = 'ar-SA', onPartial, onError } = {}) {
  if (!RecognitionCtor) throw new Error('speech-unsupported')

  let finalText = ''
  let interim = ''
  let stopped = false
  let finished = false
  let restarts = 0
  let lastError = ''

  let resolveDone
  const donePromise = new Promise((resolve) => { resolveDone = resolve })

  const rec = new RecognitionCtor()
  rec.lang = lang
  rec.continuous = true
  rec.interimResults = true
  rec.maxAlternatives = 1

  function finalize() {
    if (finished) return
    finished = true
    resolveDone()
  }

  function current() {
    return `${finalText} ${interim}`.replace(/\s+/g, ' ').trim()
  }

  rec.onresult = (event) => {
    let fresh = ''
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]
      const chunk = result[0]?.transcript || ''
      if (result.isFinal) finalText = `${finalText} ${chunk}`.trim()
      else fresh += chunk
    }
    interim = fresh
    try { onPartial?.({ final: finalText, interim }) } catch {}
  }

  rec.onerror = (event) => {
    const code = String(event?.error || '')
    lastError = code
    if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture' || code === 'network') {
      stopped = true
      try { onError?.(code) } catch {}
      setTimeout(finalize, 200)
    }
  }

  rec.onend = () => {
    interim = ''
    if (stopped || restarts > 40) {
      finalize()
      return
    }
    restarts += 1
    try {
      rec.start()
    } catch {
      finalize()
    }
  }

  try {
    rec.start()
  } catch {
    try { rec.abort() } catch {}
    setTimeout(() => {
      try { rec.start() } catch { finalize() }
    }, 120)
  }

  return {
    get transcript() { return current() },
    get error() { return lastError },
    async stop() {
      stopped = true
      const text = current()
      try { rec.stop() } catch {}
      await Promise.race([donePromise, new Promise((r) => setTimeout(r, 1400))])
      return { text: current() || text, error: lastError }
    },
    cancel() {
      stopped = true
      try { rec.abort() } catch {}
      finalize()
    },
  }
}

export const speech = {
  speak,
  stopSpeaking,
  hasArabicVoice,
  hasArabicVoiceSync,
  listen,
  recognitionSupported,
  sttCapabilities,
  synthesisSupported: () => !!synth(),
}
