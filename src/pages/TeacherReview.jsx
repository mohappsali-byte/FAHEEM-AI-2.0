import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ChevronRight, Ear, Lightbulb, Sparkles, CheckCircle2, RotateCcw,
  Loader2, AlertCircle, Save, Send, Users,
} from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import ScoreRing from '../components/ScoreRing'
import LetterChips from '../components/LetterChips'
import WordDiff, { DiffLegend } from '../components/WordDiff'
import { StatusBadge, shortDate } from '../components/AttemptCard'
import { reviewAttempt } from '../attempts'

export default function TeacherReview() {
  const { attemptId } = useParams()
  const { data: attempts, loading } = useLiveShared('attempts', { order: '-createdAt' })
  const attempt = useMemo(() => (attempts || []).find((a) => a.id === attemptId), [attempts, attemptId])

  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)

  useEffect(() => {
    setNote(attempt?.teacherNote || '')
    setMessage(null)
  }, [attempt?.id])

  async function saveNote() {
    setBusy('note')
    setMessage(null)
    try {
      await reviewAttempt(attempt.id, { teacherNote: note.trim() })
      setMessage({ kind: 'ok', text: 'حُفظت ملاحظتك على التقرير.' })
    } catch {
      setMessage({ kind: 'err', text: 'تعذّر حفظ الملاحظة. حاول مرة أخرى.' })
    } finally {
      setBusy('')
    }
  }

  async function setStatus(status) {
    setBusy(status)
    setMessage(null)
    try {
      await reviewAttempt(attempt.id, { status, teacherNote: note.trim() })
      setMessage({
        kind: 'ok',
        text: status === 'published' ? 'اعتُمد التقرير وظهر للطالب كتقرير معتمد.' : 'أُعيد التقرير إلى المسودة، ولم يعد معتمداً عند الطالب.',
      })
    } catch {
      setMessage({ kind: 'err', text: 'تعذّر تحديث حالة التقرير. حاول مرة أخرى.' })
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
          <div className="flex items-center gap-2">
            <StatusBadge status={attempt.status} />
            <Link
              to={`/teacher/students/${attempt.studentId}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E7F6] bg-white px-3 py-1.5 text-[11px] font-bold text-[#172554]"
            >
              <Users size={13} /> ملف الطالب
            </Link>
          </div>
        </header>

        {/* بطاقة النتيجة */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '60ms' }}>
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <ScoreRing score={attempt.score || 0} size={116} label="درجة الدقة" />
            <div className="flex-1 min-w-0 text-center sm:text-right">
              <p className="text-[11px] text-[#94A3B8]">النص المطلوب</p>
              <p className="font-reading text-[#172554] mt-0.5" style={{ fontSize: 'clamp(1.6rem, 4vw, 2.3rem)', fontWeight: 600 }}>{attempt.target}</p>
              {attempt.mode === 'practice' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-bold text-[#4338CA] mt-1.5">وضع التدريب — لا يُحسب اختباراً رسمياً</span>
              )}
              <p className="text-sm text-[#64748B] mt-1">الحكم الآلي: <span className="font-bold text-[#172554]">{attempt.verdict}</span></p>
              <p className="text-xs text-[#64748B] mt-1.5">
                ما سمعه فهيم: {attempt.transcript ? <span className="font-bold">«{attempt.transcript}»</span> : 'لم يصل صوت واضح'}
              </p>
            </div>
          </div>
        </section>

        {/* المقارنة */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '100ms' }}>
          <div className="flex items-center gap-2 mb-3">
            <Ear size={16} className="text-[#0D9488]" />
            <h2 className="font-display font-bold text-base text-[#172554]">مقارنة النص المرجعي بما سُمع</h2>
          </div>
          <DiffLegend />
          <div className="mt-4">
            <WordDiff reference={attempt.target} heard={attempt.transcript} letters={attempt.letters} />
          </div>
        </section>

        {/* الحروف */}
        {Array.isArray(attempt.letters) && attempt.letters.length > 0 && (
          <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '130ms' }}>
            <h2 className="font-display font-bold text-base text-[#172554] mb-3 text-center">حالة الحروف والمخارج</h2>
            <LetterChips target={attempt.target} letters={attempt.letters} />
          </section>
        )}

        {/* ملاحظات التحليل */}
        {(attempt.notes?.length > 0 || attempt.tip) && (
          <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up space-y-3" style={{ animationDelay: '150ms' }}>
            {attempt.notes?.length > 0 && (
              <div className="flex items-start gap-2">
                <Sparkles size={16} className="mt-0.5 text-[#4338CA] shrink-0" />
                <div>
                  <p className="text-xs font-bold text-[#64748B]">ملاحظات التحليل الذكي</p>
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

        {/* مراجعة المعلم */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '170ms' }}>
          <h2 className="font-display font-bold text-base text-[#172554] flex items-center gap-2">
            <CheckCircle2 size={16} className="text-[#10B981]" /> ملاحظة المعلم واعتماد التقرير
          </h2>
          <p className="text-[11px] text-[#64748B] mt-1">
            ملاحظتك تظهر للطالب مع التقرير عندما تعتمده.
          </p>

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
              onClick={saveNote}
              disabled={busy === 'note'}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-[#E2E7F6] px-5 py-2.5 text-sm font-bold text-[#172554] hover:bg-[#F7F9FF] transition disabled:opacity-60"
            >
              {busy === 'note' ? <Loader2 size={15} className="soft-spin" /> : <Save size={15} />} حفظ الملاحظة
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
          التقييم الآلي تقديري، وقرار الاعتماد بيد المعلم. مراجعتك تحمي الطالب من أخطاء التحويل الآلي للصوت.
        </p>
      </div>
    </div>
  )
}
