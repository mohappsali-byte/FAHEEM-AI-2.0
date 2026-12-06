import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ChevronRight, Ear, Lightbulb, Sparkles, CheckCircle2, RotateCcw,
  Loader2, AlertCircle, Save, Send, Users, Volume2, BookOpenText, Gauge, FileDown,
} from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import ScoreRing from '../components/ScoreRing'
import LetterChips from '../components/LetterChips'
import WordDiff, { DiffLegend } from '../components/WordDiff'
import { StatusBadge, SyncStatusLabel, shortDate } from '../components/AttemptCard'
import { reviewAttempt } from '../attempts'
import { generateRemedialExercises } from '../evaluator'
import { getPlayableAudioUrl } from '../lib/localAudio'
import { downloadReportPdf } from '../reports'
import { toUserErrorMessage } from '../lib/_errors'

export default function TeacherReview() {
  const { attemptId } = useParams()
  const { signedIn, isOwner } = useAuth()
  const { data: attempts, loading } = useLiveShared('attempts', {
    order: '-createdAt',
    enabled: Boolean(signedIn && isOwner),
  })
  const attempt = useMemo(() => (attempts || []).find((a) => a.id === attemptId), [attempts, attemptId])

  const [note, setNote] = useState('')
  const [scoreInput, setScoreInput] = useState('0')
  const [busy, setBusy] = useState('')
  const [pdfBusy, setPdfBusy] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    setNote(attempt?.teacherNote || '')
    setScoreInput(attempt?.score != null ? String(attempt.score) : '')
    setMessage(null)
  }, [attempt?.id, attempt?.teacherNote, attempt?.score])

  const parsedScore = useMemo(() => {
    if (scoreInput === '' || scoreInput == null) return attempt?.score != null ? Number(attempt.score) : null
    const n = Number(scoreInput)
    if (!Number.isFinite(n)) return attempt?.score != null ? Number(attempt.score) : null
    return Math.max(0, Math.min(100, Math.round(n)))
  }, [scoreInput, attempt?.score])

  const exercises = useMemo(() => {
    if (!attempt) return []
    const saved = attempt.aiEvaluation?.remedialExercises
    if (Array.isArray(saved) && saved.length > 0) return saved
    return generateRemedialExercises({
      target: attempt.target || '',
      transcript: attempt.transcript || '',
      wcpm: attempt.aiEvaluation?.wcpm ?? null,
    })
  }, [attempt])

  async function saveEvaluationDraft() {
    setBusy('note')
    setMessage(null)
    try {
      await reviewAttempt(attempt.id, { score: parsedScore, teacherNote: note.trim() })
      try { window.dispatchEvent(new CustomEvent('faheem:reports-updated')) } catch {}
      setMessage({ kind: 'ok', text: 'حُفظت الدرجة والملاحظة في مسودة التقرير.' })
    } catch (err) {
      setMessage({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر حفظ التعديلات. حاول مرة أخرى.') })
    } finally {
      setBusy('')
    }
  }

  async function setStatus(status) {
    setBusy(status)
    setMessage(null)
    try {
      await reviewAttempt(attempt.id, { status, score: parsedScore, teacherNote: note.trim() })
      try { window.dispatchEvent(new CustomEvent('faheem:reports-updated')) } catch {}
      setMessage({
        kind: 'ok',
        text: status === 'published'
          ? 'اعتُمد التقرير ونُشر للطالب بالدرجة والملاحظة المحدثتين.'
          : 'أُعيد التقرير إلى المسودة، ولم يعد معتمداً عند الطالب.',
      })
    } catch (err) {
      setMessage({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر تحديث حالة التقرير. حاول مرة أخرى.') })
    } finally {
      setBusy('')
    }
  }

  if (loading) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl px-4 md:px-8 py-6">
          <div className="h-56 rounded-3xl shimmer" />
        </div>
      </div>
    )
  }

  if (!attempt) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl px-4 md:px-8 py-10 text-center">
          <p className="font-display font-bold text-xl text-[#172554]">لم نجد هذه المحاولة</p>
          <p className="text-sm text-[#64748B] mt-1">ربما حُذفت أو لم تعد متاحة لحسابك.</p>
          <Link to="/teacher" className="mt-4 inline-block rounded-full bg-primary text-white px-5 py-2.5 text-sm font-bold">
            العودة للوحة الفصل
          </Link>
        </div>
      </div>
    )
  }

  const published = attempt.status === 'published'
  const aiEval = attempt.aiEvaluation || null
  const wcpm = aiEval?.wcpm ?? null
  const subScores = aiEval?.subScores || null
  const acousticMetrics = aiEval?.acousticMetrics || null
  const timelineErrors = Array.isArray(aiEval?.timelineErrors) ? aiEval.timelineErrors : []
  const tashkeelVerification = aiEval?.tashkeelVerification || null
  const asrSuspected = aiEval?.counts?.asrSuspected ?? 0

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10 font-admin">
        <Link to="/teacher" className="inline-flex items-center gap-1.5 text-sm font-bold text-[#64748B] hover:text-primary transition">
          <ChevronRight size={18} /> لوحة الفصل
        </Link>

        <header className="mt-3 anim-up flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-12 h-12 rounded-2xl text-white font-display font-extrabold flex items-center justify-center shrink-0"
              style={{ background: 'linear-gradient(140deg,#4338CA,#14B8A6)' }}
            >
              {String(attempt.studentName || 'ط').slice(0, 2)}
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#0D9488]">مراجعة محاولة</p>
              <h1 className="font-display font-extrabold text-xl md:text-2xl text-[#172554] truncate">
                {attempt.studentName || 'طالب'}
              </h1>
              <p className="text-[11px] text-[#94A3B8]">
                {attempt.title} · مستوى {attempt.levelName || attempt.unitName || '—'} · {attempt.words ? `${attempt.words} كلمة · ` : ''}{shortDate(attempt.at || attempt.createdAt)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={attempt.status} />
            <SyncStatusLabel syncState={attempt.syncState} />
            <button
              type="button"
              disabled={pdfBusy}
              onClick={async () => {
                setPdfBusy(true)
                setMessage(null)
                try {
                  await downloadReportPdf(attempt.id, {
                    studentName: attempt.studentName,
                    date: attempt.at || attempt.createdAt,
                  })
                } catch (err) {
                  setMessage({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر تنزيل ملف PDF لهذه المحاولة.') })
                } finally {
                  setPdfBusy(false)
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0D9488] text-white px-3.5 py-1.5 text-[11px] font-bold hover:bg-[#0F766E] transition disabled:opacity-60"
            >
              {pdfBusy ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />}
              <span>تنزيل PDF</span>
            </button>
            <Link
              to={`/teacher/students/${attempt.studentId}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E7F6] bg-white px-3 py-1.5 text-[11px] font-bold text-[#172554]"
            >
              <Users size={13} /> ملف الطالب
            </Link>
          </div>
        </header>

        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '60ms' }}>
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <ScoreRing score={parsedScore} size={116} label="الدرجة" />
            <div className="flex-1 min-w-0 text-center sm:text-right">
              <p className="text-[11px] text-[#94A3B8]">النص المطلوب</p>
              <p className="font-reading text-[#172554] mt-0.5" style={{ fontSize: 'clamp(1.6rem, 4vw, 2.3rem)', fontWeight: 600 }}>{attempt.target}</p>
              <div className="mt-1.5 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                {attempt.mode === 'practice' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-bold text-[#4338CA]">وضع التدريب — لا يُحسب اختباراً رسمياً</span>
                )}
                {wcpm != null && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[10px] font-bold text-[#3730A3]">
                    <Gauge size={11} /> السرعة: {wcpm} كلمة/دقيقة
                  </span>
                )}
                {asrSuspected > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] px-2.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                    {asrSuspected} اختلاف محتمل من التعرف الآلي
                  </span>
                )}
              </div>
              <p className="text-sm text-[#64748B] mt-1.5">
                التقدير الأولي: <span className="font-bold text-[#172554]">{attempt.verdict || (attempt.score == null ? 'تعذر التقييم الآلي، بانتظار مراجعة المعلم' : '—')}</span>
              </p>
              <p className="text-xs text-[#64748B] mt-1">
                النص المفرّغ: {attempt.transcript ? <span className="font-bold">«{attempt.transcript}»</span> : 'لم يتوفر تفريغ نصي — استمع للتسجيل الصوتي أدناه'}
              </p>
            </div>
          </div>
        </section>

        {subScores && (
          <section className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 anim-up" style={{ animationDelay: '70ms' }}>
            <div className="rounded-2xl bg-white border border-[#E9EDF9] p-3 text-center shadow-soft">
              <p className="text-[11px] text-[#64748B]">دقة الكلمات</p>
              <p className="font-display font-bold text-xl text-[#172554] mt-0.5">{subScores.wordAccuracy != null ? `${subScores.wordAccuracy}%` : '—'}</p>
            </div>
            <div className="rounded-2xl bg-white border border-[#E9EDF9] p-3 text-center shadow-soft">
              <p className="text-[11px] text-[#64748B]">الحروف والمخارج</p>
              <p className="font-display font-bold text-xl text-[#172554] mt-0.5">{subScores.letterAccuracy != null ? `${subScores.letterAccuracy}%` : '—'}</p>
            </div>
            <div className="rounded-2xl bg-white border border-[#E9EDF9] p-3 text-center shadow-soft">
              <p className="text-[11px] text-[#64748B]">الطلاقة والسرعة</p>
              <p className="font-display font-bold text-xl text-[#172554] mt-0.5">{subScores.fluencyScore != null ? `${subScores.fluencyScore}%` : '—'}</p>
            </div>
            <div className="rounded-2xl bg-white border border-[#E9EDF9] p-3 text-center shadow-soft">
              <p className="text-[11px] text-[#64748B]">المدود والتشكيل</p>
              <p className="font-display font-bold text-xl text-[#172554] mt-0.5">{subScores.maddScore != null ? `${subScores.maddScore}%` : '—'}</p>
              <p className="text-[10px] font-semibold text-[#B45309]">الحركات القصيرة: تتطلب مراجعتك</p>
            </div>
          </section>
        )}

        {/* الاستماع للتسجيل الصوتي */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '80ms' }}>
          <div className="flex items-center gap-2 mb-2">
            <Volume2 size={16} className="text-[#4338CA]" />
            <h2 className="font-display font-bold text-base text-[#172554]">التسجيل الصوتي للطالب</h2>
          </div>
          {attempt.audioUrl ? (
            <>
              <p className="text-xs text-[#64748B] mb-2">
                استمع مباشرة لقراءة الطالب للتحقق من مخارج الحروف والمدود والتشكيل قبل تعديل الدرجة أو الاعتماد.
              </p>
              <audio controls preload="metadata" src={getPlayableAudioUrl(attempt.audioUrl)} className="w-full" />
              {acousticMetrics && (
                <p className="mt-2 text-xs text-[#64748B]">
                  المدة الكلية: {acousticMetrics.durationSec}ث · الكلام الفعلي: {acousticMetrics.activeSpeechSec}ث · نسبة السكوت: {Math.round((acousticMetrics.silenceRatio || 0) * 100)}% · وقفات التردد: {acousticMetrics.hesitationCount || 0} · نسبة الإشارة للضوضاء: {acousticMetrics.snrDb} dB
                </p>
              )}
              {tashkeelVerification && (
                <p className="mt-1.5 text-[11px] font-semibold text-[#B45309]">
                  {tashkeelVerification.reason}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-[#94A3B8]">لا يوجد تسجيل صوتي مرفق لهذه المحاولة.</p>
          )}
        </section>

        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '100ms' }}>
          <div className="flex items-center gap-2 mb-3">
            <Ear size={16} className="text-[#0D9488]" />
            <h2 className="font-display font-bold text-base text-[#172554]">مقارنة النص المرجعي بما فُرّغ</h2>
          </div>
          <DiffLegend />
          <div className="mt-4">
            <WordDiff reference={attempt.target} heard={attempt.transcript} letters={attempt.letters} ops={aiEval?.ops} />
          </div>
        </section>

        {timelineErrors.length > 0 && (
          <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up space-y-2" style={{ animationDelay: '115ms' }}>
            <h2 className="font-display font-bold text-base text-[#172554]">سجل الملاحظات الصوتية والزمنية ({timelineErrors.length})</h2>
            <div className="grid gap-1.5">
              {timelineErrors.slice(0, 12).map((ev, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 rounded-xl bg-[#F8FAFF] border border-[#E9EDF9] px-3 py-2 text-xs text-[#172554]">
                  <span>• {ev.detail}</span>
                  {ev.startSec != null && (
                    <span className="text-[11px] font-bold text-[#4338CA] shrink-0" dir="ltr">
                      {Number(ev.startSec).toFixed(1)}s{ev.endSec != null ? `–${Number(ev.endSec).toFixed(1)}s` : ''}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {Array.isArray(attempt.letters) && attempt.letters.length > 0 && (
          <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '130ms' }}>
            <h2 className="font-display font-bold text-base text-[#172554] mb-3 text-center">حالة الحروف بناءً على المقارنة النصية</h2>
            <LetterChips target={attempt.target} letters={attempt.letters} />
          </section>
        )}

        {(attempt.notes?.length > 0 || attempt.tip) && (
          <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up space-y-3" style={{ animationDelay: '150ms' }}>
            {attempt.notes?.length > 0 && (
              <div className="flex items-start gap-2">
                <Sparkles size={16} className="mt-0.5 text-[#4338CA] shrink-0" />
                <div>
                  <p className="text-xs font-bold text-[#64748B]">ملاحظات التحليل اللغوي المحلي</p>
                  <ul className="text-sm text-[#172554] space-y-1 mt-1">
                    {attempt.notes.map((n, i) => (
                      <li key={i} className="flex gap-1.5">
                        <span className="text-[#4338CA]/50">•</span>
                        <span>{n}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {attempt.tip && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3 flex items-start gap-2">
                <Lightbulb size={15} className="text-[#B45309] mt-0.5 shrink-0" />
                <p className="text-sm text-[#78350F]">{attempt.tip}</p>
              </div>
            )}
          </section>
        )}

        {exercises.length > 0 && (
          <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up space-y-2.5" style={{ animationDelay: '160ms' }}>
            <div className="flex items-center gap-2">
              <BookOpenText size={16} className="text-[#4338CA]" />
              <h2 className="font-display font-bold text-base text-[#172554]">التمارين العلاجية المولّدة للطالب ({exercises.length})</h2>
            </div>
            <div className="grid gap-2.5">
              {exercises.map((ex, idx) => (
                <div key={ex.id || idx} className="rounded-2xl bg-[#F8FAFF] border border-[#E9EDF9] p-3">
                  <p className="text-xs font-bold text-[#4338CA]">{idx + 1}. {ex.title}</p>
                  <p className="text-[11px] text-[#64748B] mt-0.5">{ex.instruction}</p>
                  <ul className="mt-1 space-y-0.5">
                    {(ex.items || []).map((it, j) => (
                      <li key={j} className="text-xs text-[#172554]">• {it}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* مراجعة المعلم وتعديل الدرجة */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '170ms' }}>
          <h2 className="font-display font-bold text-base text-[#172554] flex items-center gap-2">
            <CheckCircle2 size={16} className="text-[#10B981]" /> تعديل الدرجة وملاحظة المعلم واعتماد التقرير
          </h2>
          <p className="text-[11px] text-[#64748B] mt-1">
            يمكنك تعديل الدرجة النهائية بعد الاستماع لتسجيل الطالب، وكتابة ملاحظتك قبل النشر.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label htmlFor="teacher-score" className="text-xs font-bold text-[#172554]">
              الدرجة المعتمدة (0 - 100):
            </label>
            <input
              id="teacher-score"
              type="number"
              min={0}
              max={100}
              value={scoreInput}
              onChange={(e) => setScoreInput(e.target.value)}
              placeholder="—"
              className="w-24 rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2 text-center font-display font-bold text-base text-[#172554] outline-none focus:border-primary/50 focus:bg-white"
            />
          </div>

          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="مثال: نطق الباء واضح، ركّز على مدّ الألف في النهاية…"
            className="mt-3 w-full rounded-2xl border border-[#E2E7F6] bg-[#FAFBFE] px-3.5 py-3 text-sm text-[#172554] placeholder:text-[#94A3B8] outline-none focus:border-primary/50 focus:bg-white transition resize-y select-text [-webkit-touch-callout:default]"
          />

          {message && (
            <p className={`mt-2 text-xs font-semibold flex items-center gap-1.5 ${message.kind === 'ok' ? 'text-[#047857]' : 'text-[#B91C1C]'}`}>
              {message.kind === 'ok' ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />} {message.text}
            </p>
          )}

          <div className="mt-3 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={saveEvaluationDraft}
              disabled={busy === 'note'}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-[#E2E7F6] px-5 py-2.5 text-sm font-bold text-[#172554] hover:bg-[#F7F9FF] transition disabled:opacity-60"
            >
              {busy === 'note' ? <Loader2 size={15} className="soft-spin" /> : <Save size={15} />} حفظ التقييم والملاحظة
            </button>

            {published ? (
              <button
                type="button"
                onClick={() => setStatus('draft')}
                disabled={busy === 'draft'}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-white border border-[#FDE68A] px-5 py-2.5 text-sm font-bold text-[#B45309] hover:bg-[#FFFBEB] transition disabled:opacity-60"
              >
                {busy === 'draft' ? <Loader2 size={15} className="soft-spin" /> : <RotateCcw size={15} />} إعادة إلى المسودة
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStatus('published')}
                disabled={busy === 'published'}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#10B981] text-white px-5 py-2.5 text-sm font-bold hover:bg-[#0EA371] transition disabled:opacity-60"
              >
                {busy === 'published' ? <Loader2 size={15} className="soft-spin" /> : <Send size={15} />} اعتماد ونشر للطالب
              </button>
            )}
          </div>
        </section>

        <p className="mt-5 text-[11px] text-[#94A3B8] text-center leading-relaxed">
          التقييم الآلي يعتمد على المقارنة النصية فقط؛ استماعك للتسجيل وقرارك هما المرجع الحاسم لحماية الطالب من أخطاء التعرف الآلي على الكلام.
        </p>
      </div>
    </div>
  )
}
