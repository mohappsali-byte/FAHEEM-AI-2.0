import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Play, Pause, Volume2, VolumeX, ZoomIn, ZoomOut, Gauge, Headphones } from 'lucide-react'
import { audio } from '../lib/audio'
import { speech } from '../speech'
import { stripDiacritics } from '../arabic'

const SCALE_KEY = 'faheem:read-scale'
const RATES = [1, 0.8, 0.6]

function weight(word) {
  return stripDiacritics(word).replace(/[^\u0621-\u064A]/g, '').length + 1.6
}

export default function ReadStage({
  text = '',
  level,
  practice = true,
  flagWords = [],
  onError,
}) {
  const words = useMemo(() => String(text).split(/\s+/).filter(Boolean), [text])
  const weights = useMemo(() => words.map(weight), [words])
  const total = useMemo(() => weights.reduce((s, w) => s + w, 0), [weights])

  const [scale, setScale] = useState(() => {
    const saved = typeof localStorage !== 'undefined' ? Number(localStorage.getItem(SCALE_KEY)) : NaN
    return Number.isFinite(saved) && saved >= 0.8 && saved <= 1.6 ? saved : 1
  })
  const [rate, setRate] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [active, setActive] = useState(-1)
  const [progress, setProgress] = useState(0)

  const audioRef = useRef(null)
  const cache = useRef(new Map())
  const estTimer = useRef(null)
  const voiceReady = useRef(null)

  const flagSet = useMemo(
    () => new Set((flagWords || []).map((w) => stripDiacritics(String(w)).replace(/[^\u0621-\u064A]/g, ''))),
    [flagWords]
  )

  useEffect(() => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SCALE_KEY, String(scale))
  }, [scale])

  // نجهّز أصوات الجهاز مرة واحدة عند فتح الصفحة
  useEffect(() => {
    voiceReady.current = speech.hasArabicVoice()
  }, [])

  useEffect(() => () => {
    if (estTimer.current) clearInterval(estTimer.current)
    speech.stopSpeaking()
    if (audioRef.current) {
      try { audioRef.current.pause() } catch {}
      audioRef.current.src = ''
    }
  }, [])

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      const a = new Audio()
      a.preload = 'auto'
      audioRef.current = a
    }
    return audioRef.current
  }, [])

  const clearEstimate = useCallback(() => {
    if (estTimer.current) {
      clearInterval(estTimer.current)
      estTimer.current = null
    }
  }, [])

  const resetProgress = useCallback(() => {
    clearEstimate()
    setPlaying(false)
    setActive(-1)
    setProgress(0)
  }, [clearEstimate])

  const stop = useCallback(() => {
    const a = audioRef.current
    if (a) { try { a.pause() } catch {} }
    speech.stopSpeaking()
    resetProgress()
  }, [resetProgress])

  // تمييز الكلمة أثناء التشغيل — تقديري بحسب عدد حروف كل كلمة
  const startEstimate = useCallback(() => {
    clearEstimate()
    const perUnit = 120 / (Number(rate) || 1)
    const totalMs = Math.max(900, total * perUnit)
    const startedAt = Date.now()
    setProgress(0)
    setActive(0)
    estTimer.current = setInterval(() => {
      const ratio = Math.min(1, (Date.now() - startedAt) / totalMs)
      setProgress(ratio)
      const target = ratio * total
      let acc = 0
      let idx = words.length - 1
      for (let i = 0; i < weights.length; i++) {
        acc += weights[i]
        if (target <= acc) { idx = i; break }
      }
      setActive(idx)
    }, 120)
  }, [clearEstimate, rate, total, weights, words.length])

  async function urlFor(str) {
    const key = str.trim()
    if (cache.current.has(key)) return cache.current.get(key)
    const res = await audio.speak(key, { voice: 'ghizlane' })
    cache.current.set(key, res.url)
    return res.url
  }

  async function playWord(index) {
    if (!practice) return
    const word = words[index]
    if (!word) return
    try {
      stop()
      const local = speech.hasArabicVoiceSync() || (await (voiceReady.current || speech.hasArabicVoice()))
      if (local) {
        setActive(index)
        speech.speak(word, { rate, onStart: () => setActive(index), onEnd: () => setActive(-1) })
        return
      }
      const a = ensureAudio()
      const url = await urlFor(word)
      a.src = url
      a.playbackRate = rate
      setActive(index)
      a.onended = () => setActive(-1)
      await a.play()
    } catch {
      onError?.('تعذّر تشغيل نطق هذه الكلمة.')
    }
  }

  async function playAll() {
    if (!practice) return
    if (playing) { stop(); return }
    try {
      stop()
      const local = speech.hasArabicVoiceSync() || (await (voiceReady.current || speech.hasArabicVoice()))
      if (local) {
        speech.speak(text, {
          rate,
          onStart: () => { setPlaying(true); startEstimate() },
          onEnd: resetProgress,
        })
        return
      }
      const a = ensureAudio()
      const url = await urlFor(text)
      a.src = url
      a.playbackRate = rate
      a.onended = resetProgress
      await a.play()
      setPlaying(true)
      startEstimate()
    } catch {
      onError?.('تعذّر تشغيل النطق المرجعي. تحقق من مستوى الصوت.')
      resetProgress()
    }
  }

  const pct = Math.round(scale * 100)

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
            style={{ background: level?.tint, color: level?.color }}
          >
            {level?.name} · {level?.en}
          </span>
          <span className="rounded-full bg-white/80 border border-[#E9EDF9] px-2.5 py-1 text-[11px] font-bold text-[#64748B]">
            {words.length} كلمة
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.8, Math.round((s - 0.1) * 10) / 10))}
            disabled={scale <= 0.8}
            className="tap-44 w-10 h-10 rounded-xl bg-white border border-[#E2E7F6] text-[#4338CA] flex items-center justify-center disabled:opacity-40 active:scale-95 transition"
            aria-label="تصغير النص"
          >
            <ZoomOut size={17} />
          </button>
          <span className="text-[10px] font-bold text-[#94A3B8] w-8 text-center">{pct}%</span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(1.6, Math.round((s + 0.1) * 10) / 10))}
            disabled={scale >= 1.6}
            className="tap-44 w-10 h-10 rounded-xl bg-white border border-[#E2E7F6] text-[#4338CA] flex items-center justify-center disabled:opacity-40 active:scale-95 transition"
            aria-label="تكبير النص"
          >
            <ZoomIn size={17} />
          </button>
        </div>
      </div>

      {/* لوحة الاستماع — التدريب فقط */}
      {practice ? (
        <div className="mt-3 rounded-2xl bg-white/85 border border-[#E9EDF9] p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={playAll}
              className="tap-44 inline-flex items-center gap-2 rounded-xl bg-[#4338CA] text-white px-3.5 py-2 t-small font-bold active:scale-[0.98] transition"
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
              {playing ? 'إيقاف مؤقت' : 'استمع للنص كاملاً'}
            </button>

            <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F7FF] border border-[#E9EDF9] px-2 py-1.5">
              <Gauge size={13} className="text-[#0D9488]" />
              <span className="text-[11px] text-[#64748B]">السرعة</span>
              {RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRate(r)}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                    rate === r ? 'bg-[#0D9488] text-white' : 'text-[#64748B] hover:bg-white'
                  }`}
                >
                  {r}×
                </button>
              ))}
            </div>

            <span className="inline-flex items-center gap-1 text-[10px] text-[#94A3B8] mr-auto">
              <Headphones size={12} /> اضغط أي كلمة لسماعها
            </span>
          </div>

          {playing && (
            <div className="mt-2 h-1.5 rounded-full bg-[#EEF1FA] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-l from-[#4338CA] to-[#14B8A6]"
                style={{ width: `${Math.round(progress * 100)}%`, transition: 'width 0.25s linear' }}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 flex items-center gap-2">
          <VolumeX size={14} className="text-[#B91C1C] shrink-0" />
          <p className="text-[11px] font-bold text-[#B91C1C]">
            الاختبار الرسمي — المساعدة الصوتية معطّلة حتى تكون النتيجة صادقة.
          </p>
        </div>
      )}

      {/* ساحة النص */}
      <div className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-6">
        <div className="reading-stage flex flex-wrap gap-x-1 gap-y-1 justify-center text-center text-[#172554]" style={{ '--read-scale': scale }}>
          {words.map((w, i) => {
            const clean = stripDiacritics(w).replace(/[^\u0621-\u064A]/g, '')
            const flagged = flagSet.size > 0 && clean && flagSet.has(clean)
            return (
              <button
                key={`${w}-${i}`}
                type="button"
                className="reading-word"
                data-tap={practice ? '1' : '0'}
                data-active={active === i ? '1' : '0'}
                data-flag={flagged ? '1' : '0'}
                onClick={() => playWord(i)}
                disabled={!practice}
                style={{ cursor: practice ? 'pointer' : 'default' }}
              >
                {w}
              </button>
            )
          })}
        </div>
      </div>

      {practice && (
        <p className="mt-2 text-center text-[10px] text-[#94A3B8] inline-flex items-center gap-1 w-full justify-center">
          <Volume2 size={11} /> تمييز الكلمة أثناء التشغيل تقديري بحسب طول الكلمة في الصوت.
        </p>
      )}
    </div>
  )
}
