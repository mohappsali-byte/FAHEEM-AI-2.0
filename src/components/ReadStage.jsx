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
  defaultScale = 1,
  onError,
}) {
  const words = useMemo(() => String(text).split(/\s+/).filter(Boolean), [text])
  const weights = useMemo(() => words.map(weight), [words])
  const total = useMemo(() => weights.reduce((s, w) => s + w, 0), [weights])

  const [scale, setScale] = useState(() => {
    const saved = typeof localStorage !== 'undefined' ? Number(localStorage.getItem(SCALE_KEY)) : NaN
    if (Number.isFinite(saved) && saved >= 0.8 && saved <= 1.6) return saved
    return Number.isFinite(defaultScale) && defaultScale >= 0.8 && defaultScale <= 1.6 ? defaultScale : 1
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
  const levelLabel = level?.id === 'hard' ? 'متقدم' : level?.name || 'سهل'

  return (
    <div>
      {/* شريط التحكم في حجم الخط وعدد الكلمات */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-[#4338E8] tabular-nums">
          مستوى {levelLabel} · {words.length} كلمة
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.8, Math.round((s - 0.1) * 10) / 10))}
            disabled={scale <= 0.8}
            className="tap-44 w-11 h-11 rounded-2xl bg-white border-2 border-[#E6E3FF] text-[#635BFF] flex items-center justify-center disabled:opacity-40 active:scale-95 transition"
            aria-label="تصغير النص"
            title="تصغير النص"
          >
            <ZoomOut size={18} />
          </button>
          <span className="text-xs font-bold text-[#475569] w-11 text-center tabular-nums">{pct}%</span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(1.6, Math.round((s + 0.1) * 10) / 10))}
            disabled={scale >= 1.6}
            className="tap-44 w-11 h-11 rounded-2xl bg-white border-2 border-[#E6E3FF] text-[#635BFF] flex items-center justify-center disabled:opacity-40 active:scale-95 transition"
            aria-label="تكبير النص"
            title="تكبير النص"
          >
            <ZoomIn size={18} />
          </button>
        </div>
      </div>

      {/* لوحة الاستماع في وضع التدريب الذاتي */}
      {practice ? (
        <div className="mt-3 rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={playAll}
              className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-4 py-2.5 text-sm font-bold active:scale-[0.98] transition whitespace-nowrap"
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {playing ? 'إيقاف مؤقت' : 'استمع للنص'}
            </button>

            <div className="inline-flex items-center gap-1 rounded-2xl bg-white border border-[#E6E3FF] px-2.5 py-1.5">
              <Gauge size={14} className="text-[#635BFF]" />
              <span className="text-xs font-bold text-[#64748B]">السرعة</span>
              {RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRate(r)}
                  className={`rounded-xl px-2.5 py-1 text-xs font-bold tabular-nums transition ${
                    rate === r ? 'bg-[#635BFF] text-white' : 'text-[#475569] hover:bg-[#EEF0FF]'
                  }`}
                >
                  {r}×
                </button>
              ))}
            </div>

            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] mr-auto">
              <Headphones size={14} className="text-[#635BFF]" /> اضغط أي كلمة لسماع نطقها
            </span>
          </div>

          {playing && (
            <div className="mt-2.5 h-2 rounded-full bg-[#EEF0FF] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-l from-[#635BFF] to-[#22C55E]"
                style={{ width: `${Math.round(progress * 100)}%`, transition: 'width 0.2s linear' }}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 flex items-center gap-2">
          <VolumeX size={16} className="text-[#B45309] shrink-0" />
          <p className="text-xs sm:text-sm font-bold text-[#92400E]">
            واجب رسمي — اقرأ النص بصوتك دون مساعدة صوتية ليقيّم معلمك قراءتك بدقة.
          </p>
        </div>
      )}

      {/* ساحة النص المشكول الكبير */}
      <div className="mt-4 rounded-3xl bg-white border-2 border-[#E6E3FF] p-5 md:p-7 shadow-soft">
        <div
          className="reading-stage flex flex-wrap gap-x-1.5 gap-y-2 justify-center text-center text-[#1E293B]"
          style={{ '--read-scale': scale }}
        >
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
        <p className="mt-2 text-center text-xs text-[#64748B] inline-flex items-center gap-1.5 w-full justify-center">
          <Volume2 size={13} className="text-[#635BFF]" /> اضغط على أي كلمة لتستمع إلى نطقها بوضوح.
        </p>
      )}
    </div>
  )
}
