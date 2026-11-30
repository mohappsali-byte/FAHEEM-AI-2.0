import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ChevronRight, Mic, Square, RotateCcw, Loader2, AlertCircle, CheckCircle2,
  Lightbulb, ArrowLeft, LogIn, Ear, Target, GraduationCap, BookOpenText, Sparkles,
  Headphones, ShieldCheck, Hash, Library,
} from 'lucide-react'
import { audio } from '../lib/audio'
import { speech } from '../speech'
import { levelOf, countWords, textsOfLevel, nextTextIn } from '../curriculum'
import { useTextLibrary } from '../texts'
import { evaluatePronunciation } from '../evaluator'
import { saveAttempt } from '../attempts'
import { useAuth } from '../hooks/useAuth'
import ScoreRing from '../components/ScoreRing'
import LetterChips from '../components/LetterChips'
import WordDiff from '../components/WordDiff'
import ReadStage from '../components/ReadStage'
import { StatusBadge } from '../components/AttemptCard'
import { diffWords } from '../textDiff'

export default function Read() {
  const { textId } = useParams()
  const navigate = useNavigate()
  const { texts, loading } = useTextLibrary()
  const text = useMemo(() => texts.find((t) => t.id === textId) || null, [texts, textId])
  const level = text ? levelOf(text.level) : levelOf('easy')
  const list = useMemo(() => (text ? textsOfLevel(texts, text.level) : []), [texts, text])
  const indexInLevel = text ? list.findIndex((t) => t.id === text.id) : 0
  const { signedIn } = useAuth()

  const [mode, setMode] = useState(null)          // null | practice | test
  const [status, setStatus] = useState('idle')    // idle | recording | analyzing | result
  const [seconds, setSeconds] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [audioError, setAudioError] = useState('')
  const [saveState, setSaveState] = useState(null)
  const [session, setSession] = useState([])
  const [finished, setFinished] = useState(false)
  const [liveHeard, setLiveHeard] = useState('')
  const [engine, setEngine] = useState('browser')

  const recorderRef = useRef(null)
  const speechRef = useRef(null)
  const wordCache = useRef(new Map())
  const playerRef = useRef(null)

  const maxSeconds = useMemo(() => {
    const words = countWords(text?.text || '')
    return Math.min(50, Math.max(14, words * 2.4))
  }, [text])

  useEffect(() => () => {
    try { speechRef.current?.cancel() } catch {}
    try { recorderRef.current?.cancel() } catch {}
    try { playerRef.current?.pause() } catch {}
    speech.stopSpeaking()
  }, [])

  useEffect(() => {
    setMode(null)
    setStatus('idle')
    setResult(null)
    setError('')
    setAudioError('')
    setSaveState(null)
    setSeconds(0)
    setLiveHeard('')
  }, [textId])

  useEffect(() => {
    if (status !== 'recording') return
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [status])

  const finishWithTranscript = useCallback(async (transcript) => {
    if (!text) return
    setStatus('analyzing')
    const heard = String(transcript || '').trim()
    const evaluation = await evaluatePronunciation({
      target: text.text,
      transcript: heard,
      focus: text.tip,
      levelName: level.name,
    })
    const diff = diffWords(text.text, heard)
    setResult({ ...evaluation, transcript: heard })
    setStatus('result')
    setSession((prev) => [...prev, { id: text.id, title: text.title, score: evaluation.score, level: text.level }])

    if (signedIn) {
      setSaveState('saving')
      try {
        await saveAttempt({
          text,
          level,
          evaluation,
          transcript: heard,
          mode: mode || 'test',
          stats: { ...diff.counts, total: diff.total },
        })
        setSaveState('saved')
      } catch {
        setSaveState('failed')
      }
    }
  }, [text, level, signedIn, mode])

  const stopRecording = useCallback(async () => {
    const live = speechRef.current
    const rec = recorderRef.current
    if (!live && !rec) return
    speechRef.current = null
    recorderRef.current = null
    setStatus('analyzing')
    try {
      let heard = ''
      let failure = ''
      if (live) {
        const res = await live.stop()
        heard = res?.text || ''
        failure = live.error || ''
      } else {
        const res = await rec.stop()
        heard = res?.text || ''
      }

      if (!String(heard).trim()) {
        setStatus('idle')
        if (failure === 'not-allowed' || failure === 'service-not-allowed' || failure === 'audio-capture') {
          setError('لم نتمكن من فتح الميكروفون. اسمح للموقع باستخدامه من إعدادات المتصفح ثم أعد المحاولة.')
        } else {
          setError('لم نسمع صوتاً واضحاً. اقترب من الميكروفون واقرأ بصوت أعلى قليلاً.')
        }
        return
      }

      await finishWithTranscript(heard)
    } catch (err) {
      setStatus('idle')
      if (err?.code === 'CREDITS_EXHAUSTED' || err?.status === 402 || err?.status === 429) {
        setError('تعذّر إكمال التحليل الآن — انتهت الحصة المتاحة للتحليل الصوتي لهذا الحساب. أعد المحاولة بعد قليل، أو اطلب من معلمك متابعة الحصة.')
      } else {
        setError(err?.say || 'لم نسمع تسجيلاً واضحاً. اقرأ النص بصوتك ثم اضغط الإنهاء.')
      }
    }
  }, [finishWithTranscript])

  useEffect(() => {
    if (status === 'recording' && seconds >= maxSeconds) stopRecording()
  }, [seconds, status, maxSeconds, stopRecording])

  async function startRecording() {
    setError('')
    setResult(null)
    setSaveState(null)
    setLiveHeard('')

    // المسار الأساسي: التعرف على الكلام داخل الجهاز — بلا استهلاك رصيد
    if (speech.recognitionSupported) {
      try {
        const live = speech.listen({
          onPartial: ({ final, interim }) => setLiveHeard(`${final} ${interim}`.replace(/\s+/g, ' ').trim()),
          onError: (code) => {
            if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
              try { speechRef.current?.cancel() } catch {}
              speechRef.current = null
              setStatus('idle')
              setError('لم نتمكن من فتح الميكروفون. اسمح للموقع باستخدامه من إعدادات المتصفح ثم أعد المحاولة.')
            }
          },
        })
        speechRef.current = live
        setEngine('browser')
        setSeconds(0)
        setStatus('recording')
        return
      } catch {
        // نكمل بالمسار الاحتياطي أدناه
      }
    }

    if (!audio.isSupported) {
      setError('التسجيل غير مدعوم في هذا المتصفح. جرّب Chrome أو Safari حديثاً.')
      return
    }
    try {
      const rec = await audio.record()
      recorderRef.current = rec
      setEngine('cloud')
      setSeconds(0)
      setStatus('recording')
    } catch {
      setError('لم نتمكن من فتح الميكروفون. تأكد من السماح باستخدامه لهذا الموقع.')
    }
  }

  const speakWord = useCallback(async (word) => {
    const key = String(word).trim()
    try {
      // صوت الجهاز أولاً — فوري وبلا استهلاك
      const local = speech.hasArabicVoiceSync() || (await speech.hasArabicVoice())
      if (local) {
        speech.speak(key, { rate: 0.85 }).then((played) => {
          if (!played) setAudioError('تعذّر تشغيل نطق هذه الكلمة على هذا الجهاز.')
        })
        return
      }
      if (!playerRef.current) playerRef.current = new Audio()
      const player = playerRef.current
      let url = wordCache.current.get(key)
      if (!url) {
        const res = await audio.speak(key, { voice: 'ghizlane' })
        url = res.url
        wordCache.current.set(key, url)
      }
      player.src = url
      player.currentTime = 0
      await player.play()
    } catch {
      setAudioError('تعذّر تشغيل نطق هذه الكلمة. تحقق من مستوى الصوت.')
    }
  }, [])

  function retry() {
    setResult(null)
    setError('')
    setSaveState(null)
    setSeconds(0)
    setStatus('idle')
  }

  function next() {
    const nextText = nextTextIn(texts, text)
    if (nextText) navigate(`/student/read/${nextText.id}`)
    else setFinished(true)
  }

  function restartLevel() {
    setSession([])
    setFinished(false)
    setMode(null)
    setStatus('idle')
    setResult(null)
    if (list[0]) navigate(`/student/read/${list[0].id}`)
  }

  if (loading && !text) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-8">
          <div className="h-64 rounded-3xl shimmer" />
        </div>
      </div>
    )
  }

  if (!text) {
    return (
      <div className="h-full overflow-y-auto flex items-center justify-center p-6">
        <div className="text-center">
          <p className="font-display t-title text-[#172554]">لم نجد هذا النص</p>
          <Link to="/student/texts" className="mt-3 inline-block t-small font-bold text-primary underline">العودة إلى المكتبة</Link>
        </div>
      </div>
    )
  }

  // ── خلاصة المستوى ──
  if (finished) {
    const done = session.filter((r) => r.level === text.level).slice(-list.length)
    const avg = done.length ? Math.round(done.reduce((s, r) => s + r.score, 0) / done.length) : 0
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 md:px-6 py-6 md:py-10 pb-[calc(2rem+env(safe-area-inset-bottom))]">
          <div className="anim-pop rounded-[2rem] bg-white border border-[#E9EDF9] p-6 md:p-8 text-center shadow-lift">
            <span className="inline-flex w-16 h-16 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#10B981]">
              <CheckCircle2 size={30} />
            </span>
            <h1 className="font-display t-title text-[#172554] mt-3">أتممت مستوى {level.name}!</h1>
            <p className="t-small text-[#64748B] mt-1">{list.length} نصاً في هذا المستوى</p>
            <div className="flex justify-center my-6">
              <ScoreRing score={avg} size={150} label="متوسط المستوى" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-right">
              {done.map((r, i) => (
                <div key={`${r.id}-${i}`} className="rounded-2xl border border-[#EEF1FA] bg-[#FAFBFE] p-2.5">
                  <p className="font-display font-bold t-small text-[#172554] truncate">{r.title}</p>
                  <p className="text-[11px] text-[#64748B]">{r.score}/100</p>
                </div>
              ))}
            </div>
            <div className="mt-6 flex flex-col sm:flex-row gap-2 justify-center">
              <button type="button" onClick={restartLevel} className="tap-44 inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-5 py-2.5 t-small font-bold">
                <RotateCcw size={15} /> أعد المستوى
              </button>
              <Link to="/student/progress" className="tap-44 inline-flex items-center justify-center gap-2 rounded-full border border-[#E2E7F6] px-5 py-2.5 t-small font-bold text-[#172554]">
                تقاريري
              </Link>
              <Link to="/student/texts" className="tap-44 inline-flex items-center justify-center gap-2 rounded-full border border-[#E2E7F6] px-5 py-2.5 t-small font-bold text-[#172554]">
                المكتبة <ArrowLeft size={15} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const total = list.length
  const pct = Math.round(((indexInLevel + (status === 'result' ? 1 : 0)) / Math.max(1, total)) * 100)

  // كلمات تحتاج تدريباً — من نتيجة المحاولة
  const problemWords = result
    ? diffWords(text.text, result.transcript).ops
        .filter((o) => o.type !== 'added' && o.type !== 'correct')
        .map((o) => o.ref)
    : []

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 md:px-6 py-4 md:py-8 pb-[calc(2rem+env(safe-area-inset-bottom))]">

        {/* شريط علوي */}
        <div className="flex items-center justify-between gap-3">
          <Link to="/student/texts" className="tap-44 inline-flex items-center gap-1.5 t-small font-bold text-[#64748B] hover:text-primary transition">
            <ChevronRight size={18} /> المكتبة
          </Link>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[#64748B]">{indexInLevel + 1} من {total}</span>
            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: level.tint, color: level.color }}>
              {level.name}
            </span>
          </div>
        </div>

        <div className="mt-2.5 h-2 rounded-full bg-[#E7ECFA] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${Math.max(6, pct)}%`, background: `linear-gradient(90deg, ${level.color}, #14B8A6)` }}
          />
        </div>

        {/* بطاقة النص */}
        <div
          className="anim-up mt-4 rounded-[2rem] border border-[#E9EDF9] p-5 md:p-7 shadow-soft"
          style={{ background: `linear-gradient(165deg, ${level.tint}, #FFFFFF 74%)` }}
        >
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold" style={{ color: level.color }}>
            <span>{text.title}</span>
            <span className="w-1 h-1 rounded-full bg-current opacity-40" />
            <span className="inline-flex items-center gap-1"><Hash size={11} /> {countWords(text.text)} كلمة</span>
            <span className="w-1 h-1 rounded-full bg-current opacity-40" />
            <span>مستوى {level.name} · {level.en}</span>
            {text.topic && (<>
              <span className="w-1 h-1 rounded-full bg-current opacity-40" />
              <span>{text.topic}</span>
            </>)}
          </div>

          {/* اختيار الوضع قبل البدء — عدد الكلمات والمستوى ظاهران قبل الاختبار */}
          {mode === null ? (
            <div className="mt-4">
              <div className="rounded-2xl bg-white/80 border border-[#E9EDF9] p-3 mb-4">
                <p className="t-small text-[#64748B] leading-relaxed">
                  هذا النص من مستوى <span className="font-bold" style={{ color: level.color }}>{level.name}</span> ({level.range})،
                  وفيه <span className="font-bold text-[#172554]">{countWords(text.text)}</span> كلمة.
                  ابدأ بتدريب مع الاستماع، أو اذهب مباشرة إلى الاختبار الرسمي بلا مساعدة صوتية.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode('practice')}
                  className="tap-44 rounded-2xl bg-white border-2 border-[#C7D2FE] p-4 text-right hover:border-[#4338CA] hover:shadow-soft transition active:scale-[0.99]"
                >
                  <span className="inline-flex w-9 h-9 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4338CA]">
                    <Headphones size={17} />
                  </span>
                  <p className="font-display t-sub text-[#172554] mt-2">تدريب مع الاستماع</p>
                  <p className="t-small text-[#64748B] mt-1">اسمع النص والكلمات، وجرّب قراءتك بحرّية. لا يُحسب تقريراً رسمياً.</p>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('test')}
                  className="tap-44 rounded-2xl bg-white border-2 border-[#FDE68A] p-4 text-right hover:border-[#F59E0B] hover:shadow-soft transition active:scale-[0.99]"
                >
                  <span className="inline-flex w-9 h-9 items-center justify-center rounded-xl bg-[#FFFBEB] text-[#B45309]">
                    <ShieldCheck size={17} />
                  </span>
                  <p className="font-display t-sub text-[#172554] mt-2">اختبار رسمي</p>
                  <p className="t-small text-[#64748B] mt-1">بلا مساعدة صوتية. تُحفظ النتيجة ويظهر التقرير لمعلمك.</p>
                </button>
              </div>

              <div className="mt-3 rounded-2xl bg-white/80 border border-[#E9EDF9] p-3 flex items-start gap-2">
                <Target size={14} className="text-[#0D9488] mt-0.5 shrink-0" />
                <p className="t-small text-[#64748B] leading-relaxed">{text.tip || 'اقرأ بهدوء وقرباً من الميكروفون.'}</p>
              </div>
            </div>
          ) : (
            <>
              <div className="mt-3 flex items-center justify-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                    mode === 'test' ? 'bg-[#FEF2F2] text-[#B91C1C]' : 'bg-[#EEF0FF] text-[#4338CA]'
                  }`}
                >
                  {mode === 'test' ? 'اختبار رسمي' : 'وضع التدريب'}
                </span>
                <button
                  type="button"
                  onClick={() => { setMode(null); retry() }}
                  className="text-[10px] font-bold text-[#64748B] underline"
                >
                  تغيير الوضع
                </button>
              </div>

              <div className="mt-4">
                <ReadStage
                  text={text.text}
                  level={level}
                  practice={mode === 'practice'}
                  flagWords={problemWords}
                  onError={setAudioError}
                />
              </div>

              {audioError && <p className="mt-2 text-[11px] text-[#B91C1C] text-center">{audioError}</p>}
            </>
          )}
        </div>

        {/* التسجيل */}
        {mode !== null && (
          <div className="mt-6">
            {status === 'idle' && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={startRecording}
                  className="relative inline-flex w-24 h-24 md:w-28 md:h-28 items-center justify-center rounded-full text-white shadow-glow transition active:scale-95"
                  style={{ background: `linear-gradient(145deg, ${level.color}, #4338CA)` }}
                  aria-label="ابدأ التسجيل"
                >
                  <Mic size={34} />
                </button>
                <p className="mt-3 t-sub font-bold text-[#172554]">اضغط ثم اقرأ النص بصوتك</p>
                <p className="t-small text-[#94A3B8] mt-0.5">تسجيل حتى {maxSeconds} ثانية · اقرأ بهدوء وقرباً من الميكروفون</p>
                <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[10px] font-bold text-[#047857]">
                  <ShieldCheck size={11} />
                  {speech.recognitionSupported
                    ? 'التحليل يعمل على جهازك — بلا استهلاك رصيد'
                    : 'التعرف على الكلام عبر خدمة سحابية على هذا المتصفح'}
                </p>
              </div>
            )}

            {status === 'recording' && (
              <div className="text-center">
                <div className="relative inline-flex items-center justify-center">
                  <span className="rec-ring absolute w-24 h-24 md:w-28 md:h-28 rounded-full bg-[#EF4444]/25" />
                  <span className="rec-ring-2 absolute w-24 h-24 md:w-28 md:h-28 rounded-full bg-[#EF4444]/20" />
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="relative inline-flex w-24 h-24 md:w-28 md:h-28 items-center justify-center rounded-full bg-[#EF4444] text-white shadow-[0_24px_45px_-22px_rgba(239,68,68,0.9)] active:scale-95 transition"
                    aria-label="أنهِ التسجيل"
                  >
                    <Square size={28} fill="currentColor" />
                  </button>
                </div>
                <div className="mt-3 flex items-center justify-center gap-1.5">
                  {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <span key={i} className="wave-bar w-1.5 rounded-full bg-[#EF4444]" style={{ height: 12 + (i % 4) * 6, animationDelay: `${i * 0.08}s` }} />
                  ))}
                </div>
                <p className="mt-2 t-sub font-bold text-[#B91C1C]">جارٍ التسجيل… {seconds} ثانية</p>
                <p className="t-small text-[#94A3B8] mt-0.5">اضغط المربع عند الانتهاء</p>
                {liveHeard && (
                  <p className="mx-auto mt-2 max-w-sm rounded-xl bg-white border border-[#E9EDF9] px-3 py-2 t-small text-[#172554]">
                    <span className="text-[#94A3B8]">نسمع الآن: </span>«{liveHeard}»
                  </p>
                )}
                {engine === 'cloud' && (
                  <p className="mt-1 text-[10px] text-[#B45309]">
                    التعرف على الكلام غير متاح في هذا المتصفح — يُستخدم المسار السحابي.
                  </p>
                )}
              </div>
            )}

            {status === 'analyzing' && (
              <div className="text-center">
                <span className="relative inline-flex w-24 h-24 md:w-28 md:h-28 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Loader2 size={34} className="soft-spin" />
                </span>
                <p className="mt-3 t-sub font-bold text-[#172554]">نسمع صوتك ونقارنه بالنص…</p>
                <p className="t-small text-[#94A3B8] mt-0.5">قد يستغرق التحليل بضع ثوانٍ</p>
              </div>
            )}

            {status === 'result' && result && (
              <div className="anim-up rounded-[2rem] bg-white border border-[#E9EDF9] p-5 md:p-6 shadow-soft">
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <ScoreRing score={result.score} size={124} label="درجة الدقة" />
                  <div className="flex-1 min-w-0 text-center sm:text-right">
                    <p className="text-[11px] text-[#94A3B8]">النتيجة · مستوى {level.name}</p>
                    <p className="font-display t-section text-[#172554]">{result.verdict}</p>
                    <p className="t-small text-[#64748B] mt-1">
                      ما سمعه فهيم: {result.transcript ? <span className="font-bold">«{result.transcript}»</span> : 'لم يصل صوت واضح'}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold text-[#047857]">
                        <Sparkles size={11} /> تحليل آلي فوري
                      </span>
                      {mode === 'practice' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-bold text-[#4338CA]">
                          <Headphones size={11} /> تدريب
                        </span>
                      )}
                      {saveState === 'saved' && <StatusBadge status="draft" />}
                      {saveState === 'failed' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-bold text-[#B91C1C]">
                          <AlertCircle size={11} /> لم يُحفظ التقرير
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-[#EEF1FA]">
                  <div className="flex items-center gap-2 mb-2">
                    <Ear size={15} className="text-[#0D9488]" />
                    <p className="t-small font-bold text-[#172554]">مراجعة القراءة كلمة بكلمة</p>
                  </div>
                  <WordDiff
                    reference={text.text}
                    heard={result.transcript}
                    letters={result.letters}
                    practice={mode === 'practice'}
                    onListen={speakWord}
                  />
                </div>

                {problemWords.length > 0 && (
                  <div className="mt-4 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3">
                    <p className="t-small font-bold text-[#78350F] inline-flex items-center gap-1.5">
                      <Sparkles size={13} /> كلمات تحتاج تدريباً
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {Array.from(new Set(problemWords)).slice(0, 10).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => (mode === 'practice' ? speakWord(w) : null)}
                          disabled={mode !== 'practice'}
                          className="font-reading text-xl rounded-lg bg-white border border-[#FDE68A] px-2.5 py-0.5 text-[#78350F] active:scale-95 transition disabled:opacity-70"
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-[#92400E] mt-1.5">
                      {mode === 'practice' ? 'اضغط الكلمة لسماع نطقها الصحيح.' : 'في وضع التدريب يمكنك سماع نطق كل كلمة.'}
                    </p>
                  </div>
                )}

                {result.letters?.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-[#EEF1FA]">
                    <p className="t-small font-bold text-[#172554] mb-3 text-center">الحروف ومخارجها</p>
                    <LetterChips target={text.text} letters={result.letters} />
                  </div>
                )}

                {result.notes?.length > 0 && (
                  <ul className="mt-4 space-y-1.5">
                    {result.notes.map((n, i) => (
                      <li key={i} className="flex gap-2 t-small text-[#172554]">
                        <span className="text-primary/50 mt-0.5">•</span>
                        <span>{n}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {result.tip && (
                  <div className="mt-4 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3 flex items-start gap-2">
                    <Lightbulb size={16} className="text-[#B45309] mt-0.5 shrink-0" />
                    <p className="t-small text-[#78350F]">{result.tip}</p>
                  </div>
                )}

                {!signedIn && (
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="tap-44 mt-4 w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/35 bg-primary/[0.04] px-3 py-2.5 t-small font-bold text-primary"
                  >
                    <LogIn size={14} /> ادخل باسمك ورمز معلمك ليُحفظ التقرير ويصل إليه
                  </button>
                )}

                <div className="mt-5 flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={retry}
                    className="tap-44 flex-1 inline-flex items-center justify-center gap-2 rounded-full border border-[#E2E7F6] px-5 py-3 t-btn font-bold text-[#172554] hover:bg-[#F7F9FF] transition"
                  >
                    <RotateCcw size={15} /> أعد المحاولة
                  </button>
                  <button
                    type="button"
                    onClick={next}
                    className="tap-44 flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-5 py-3 t-btn font-bold hover:bg-[#3A30B4] transition"
                  >
                    {indexInLevel + 1 >= total ? 'إنهاء المستوى' : 'النص التالي'}
                    <ChevronRight size={16} className="rotate-180" />
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p className="mt-3 text-center t-small font-semibold text-[#B91C1C] flex items-center justify-center gap-1.5">
                <AlertCircle size={13} /> {error}
              </p>
            )}
          </div>
        )}

        <div className="mt-8 rounded-2xl bg-white/60 border border-[#E9EDF9] p-3 flex items-start gap-2">
          <GraduationCap size={15} className="text-[#4338CA] mt-0.5 shrink-0" />
          <p className="text-[11px] text-[#64748B] leading-relaxed">
            التقييم آلي فوري: يتعرف جهازك على ما تقرأه ثم يقارنه بالنص كلمة بكلمة وحرفاً بحرف.
            مراجعة المعلم هي التي تعتمد التقرير نهائياً. اقرأ في مكان هادئ وقريب من الميكروفون.
          </p>
        </div>
      </div>
    </div>
  )
}
