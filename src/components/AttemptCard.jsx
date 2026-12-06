import { createPortal } from 'react-dom'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { X, Ear, Lightbulb, Sparkles, CheckCircle2, Clock, Cloud, CloudOff, Volume2, BookOpenText, Gauge, Eye, FileDown, Loader2 } from 'lucide-react'
import ScoreRing from './ScoreRing'
import LetterChips from './LetterChips'
import WordDiff from './WordDiff'
import { generateRemedialExercises } from '../evaluator'
import { getPlayableAudioUrl } from '../lib/localAudio'
import { downloadReportPdf } from '../reports'

export function shortDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
  return `${d.getDate()} ${months[d.getMonth()]}`
}

export function StatusBadge({ status }) {
  const published = status === 'published'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        published ? 'bg-[#ECFDF5] text-[#047857]' : 'bg-[#FFF7ED] text-[#B45309]'
      }`}
    >
      {published ? <CheckCircle2 size={11} /> : <Clock size={11} />}
      {published ? 'معتمد من المعلم' : 'آلي أولي'}
    </span>
  )
}

export function SyncStatusLabel({ syncState }) {
  if (!syncState) return null
  const synced = syncState === 'synced'
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
        synced ? 'text-[#047857]' : 'text-[#64748B]'
      }`}
    >
      {synced ? <Cloud size={11} /> : <CloudOff size={11} />}
      {synced ? 'تم الحفظ' : 'بانتظار الحفظ'}
    </span>
  )
}

export default function AttemptCard({ attempt }) {
  const [open, setOpen] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfErr, setPdfErr] = useState('')
  const shell = typeof document !== 'undefined' ? document.getElementById('app-shell') : null

  const exercises = useMemo(() => {
    const saved = attempt?.aiEvaluation?.remedialExercises
    if (Array.isArray(saved) && saved.length > 0) return saved
    return generateRemedialExercises({
      target: attempt?.target || '',
      transcript: attempt?.transcript || '',
      wcpm: attempt?.aiEvaluation?.wcpm ?? null,
    })
  }, [attempt])

  const aiEval = attempt?.aiEvaluation || null
  const wcpm = aiEval?.wcpm ?? null
  const subScores = aiEval?.subScores || null
  const acousticMetrics = aiEval?.acousticMetrics || null
  const timelineErrors = Array.isArray(aiEval?.timelineErrors) ? aiEval.timelineErrors : []

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full text-right rounded-2xl bg-white border border-[#E9EDF9] p-3.5 flex items-center gap-3 hover:border-primary/30 hover:shadow-soft transition"
      >
        <span className="shrink-0">
          <span
            className="block w-1.5 h-10 rounded-full"
            style={{
              background: attempt.score == null ? '#94A3B8' : attempt.score >= 85 ? '#10B981' : attempt.score >= 60 ? '#F59E0B' : '#EF4444',
            }}
          />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-display font-bold text-base text-[#172554] truncate">
            {attempt.title || attempt.target}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
            <span className="text-[11px] text-[#64748B]">مستوى {attempt.levelName || attempt.unitName || '—'}</span>
            <span className="text-[11px] text-[#94A3B8]">·</span>
            <span className="text-[11px] text-[#64748B]">{shortDate(attempt.at || attempt.createdAt)}</span>
            <StatusBadge status={attempt.status} />
            <SyncStatusLabel syncState={attempt.syncState} />
          </span>
        </span>
        <span
          className="shrink-0 w-11 h-11 rounded-xl flex items-center justify-center font-display font-extrabold"
          style={{
            background:
              attempt.score == null
                ? 'rgba(148,163,184,0.14)'
                : attempt.score >= 85
                  ? 'rgba(16,185,129,0.12)'
                  : attempt.score >= 60
                    ? 'rgba(245,158,11,0.14)'
                    : 'rgba(239,68,68,0.10)',
            color:
              attempt.score == null
                ? '#64748B'
                : attempt.score >= 85
                  ? '#047857'
                  : attempt.score >= 60
                    ? '#B45309'
                    : '#B91C1C',
          }}
        >
          {attempt.score == null ? '—' : attempt.score}
        </span>
      </button>

      {open && createPortal(
        <div
          className="fixed inset-0 z-50 bg-[#172554]/50 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6"
          style={{ height: 'var(--visual-height, 100dvh)' }}
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full md:max-w-xl bg-[#F7F9FF] rounded-t-3xl md:rounded-3xl p-5 md:p-6 overflow-y-auto"
            style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1.5rem)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#64748B]">تقرير محاولة</p>
                <h3 className="font-display font-extrabold text-xl text-[#172554] mt-0.5">{attempt.title || 'تقرير قراءة'}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-9 h-9 rounded-full bg-white border border-[#E9EDF9] flex items-center justify-center text-[#64748B]"
                aria-label="إغلاق"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-4 flex items-center gap-4">
              <ScoreRing score={attempt.score ?? null} size={104} />
              <div className="min-w-0">
                <p className="text-[11px] text-[#64748B]">النص المطلوب</p>
                <p className="font-reading text-[#172554]" style={{ fontSize: 'clamp(1.4rem, 4vw, 2rem)', fontWeight: 600 }}>{attempt.target}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#EEF1FA] text-[#4338CA]">
                    {attempt.verdict || '—'}
                  </span>
                  {wcpm != null && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EEF2FF] text-[#3730A3]">
                      <Gauge size={11} /> {wcpm} كلمة/دقيقة
                    </span>
                  )}
                  <StatusBadge status={attempt.status} />
                  <SyncStatusLabel syncState={attempt.syncState} />
                  {attempt.mode === 'practice' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EEF0FF] text-[#4338CA]">تدريب</span>
                  )}
                  <span className="text-[11px] text-[#94A3B8]">{shortDate(attempt.at || attempt.createdAt)}</span>
                </div>
              </div>
            </div>

            {subScores && (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-2xl bg-white border border-[#E9EDF9] p-2.5 text-center">
                  <p className="text-[10px] text-[#64748B]">دقة الكلمات</p>
                  <p className="font-display font-bold text-base text-[#172554]">{subScores.wordAccuracy != null ? `${subScores.wordAccuracy}%` : '—'}</p>
                </div>
                <div className="rounded-2xl bg-white border border-[#E9EDF9] p-2.5 text-center">
                  <p className="text-[10px] text-[#64748B]">الحروف والمخارج</p>
                  <p className="font-display font-bold text-base text-[#172554]">{subScores.letterAccuracy != null ? `${subScores.letterAccuracy}%` : '—'}</p>
                </div>
                <div className="rounded-2xl bg-white border border-[#E9EDF9] p-2.5 text-center">
                  <p className="text-[10px] text-[#64748B]">الطلاقة</p>
                  <p className="font-display font-bold text-base text-[#172554]">{subScores.fluencyScore != null ? `${subScores.fluencyScore}%` : '—'}</p>
                </div>
                <div className="rounded-2xl bg-white border border-[#E9EDF9] p-2.5 text-center">
                  <p className="text-[10px] text-[#64748B]">المدود / التشكيل</p>
                  <p className="font-display font-bold text-base text-[#172554]">{subScores.maddScore != null ? `${subScores.maddScore}%` : '—'}</p>
                  <p className="text-[9px] text-[#B45309]">الحركات: يراجعها المعلم</p>
                </div>
              </div>
            )}

            {attempt.audioUrl && (
              <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4">
                <p className="text-xs font-semibold text-[#64748B] flex items-center gap-1.5 mb-2">
                  <Volume2 size={14} className="text-[#4338CA]" /> التسجيل الصوتي للمحاولة
                </p>
                <audio controls preload="metadata" src={getPlayableAudioUrl(attempt.audioUrl)} className="w-full" />
                {acousticMetrics && (
                  <p className="mt-2 text-[11px] text-[#64748B]">
                    المدة: {acousticMetrics.durationSec}ث · الكلام الفعلي: {acousticMetrics.activeSpeechSec}ث · وقفات التردد: {acousticMetrics.hesitationCount || 0}
                  </p>
                )}
              </div>
            )}

            {attempt.transcript !== undefined && (
              <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4">
                <WordDiff reference={attempt.target} heard={attempt.transcript} letters={attempt.letters} ops={aiEval?.ops} />
              </div>
            )}

            {timelineErrors.length > 0 && (
              <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4 space-y-1.5">
                <p className="text-xs font-bold text-[#172554]">سجل الملاحظات الزمنية</p>
                {timelineErrors.slice(0, 8).map((ev, idx) => (
                  <div key={idx} className="text-xs text-[#172554] flex items-center justify-between gap-2 rounded-xl bg-[#F8FAFF] px-2.5 py-1.5">
                    <span>• {ev.detail}</span>
                    {ev.startSec != null && (
                      <span className="text-[10px] font-bold text-[#4338CA] shrink-0" dir="ltr">
                        {Number(ev.startSec).toFixed(1)}s{ev.endSec != null ? `–${Number(ev.endSec).toFixed(1)}s` : ''}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {Array.isArray(attempt.letters) && attempt.letters.length > 0 && (
              <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4">
                <p className="text-xs font-semibold text-[#64748B] mb-3">توزيع الحروف بناءً على التفريغ النصي</p>
                <LetterChips target={attempt.target} letters={attempt.letters} />
              </div>
            )}

            <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4 space-y-3">
              <div className="flex items-start gap-2">
                <Ear size={16} className="mt-0.5 text-[#0D9488] shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">النص المفرّغ</p>
                  <p className="text-sm text-[#172554]">{attempt.transcript ? `«${attempt.transcript}»` : 'لم يتوفر تفريغ نصي — يُعتمد الاستماع المباشر للمعلم'}</p>
                </div>
              </div>
              {Array.isArray(attempt.notes) && attempt.notes.length > 0 && (
                <div className="flex items-start gap-2">
                  <Sparkles size={16} className="mt-0.5 text-[#4338CA] shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-[#64748B]">ملاحظات التحليل الصوتي واللغوي</p>
                    <ul className="text-sm text-[#172554] space-y-1 mt-0.5">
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
                <div className="flex items-start gap-2">
                  <Lightbulb size={16} className="mt-0.5 text-[#B45309] shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-[#64748B]">نصيحة</p>
                    <p className="text-sm text-[#172554]">{attempt.tip}</p>
                  </div>
                </div>
              )}
              {attempt.teacherNote && (
                <div className="rounded-2xl bg-[#F1F5FF] border border-[#E0E7FF] p-3">
                  <p className="text-xs font-semibold text-[#4338CA]">ملاحظة المعلم</p>
                  <p className="text-sm text-[#172554] mt-0.5">{attempt.teacherNote}</p>
                </div>
              )}
            </div>

            {exercises.length > 0 && (
              <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#172554] flex items-center gap-1.5">
                  <BookOpenText size={14} className="text-[#4338CA]" /> التمارين العلاجية المقترحة ({exercises.length})
                </p>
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
            )}

            <div className="mt-4 grid sm:grid-cols-2 gap-2">
              <Link
                to={`/student/reports/${attempt.id}`}
                onClick={() => setOpen(false)}
                className="tap-44 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] px-4 py-2.5 text-xs font-extrabold text-[#4338CA] hover:bg-[#E0E7FF] transition"
              >
                <Eye size={15} /> عرض التقرير الأكاديمي الكامل
              </Link>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={async () => {
                  setPdfBusy(true)
                  setPdfErr('')
                  try {
                    await downloadReportPdf(attempt.id, {
                      studentName: attempt.studentName,
                      date: attempt.at || attempt.createdAt,
                    })
                  } catch (err) {
                    setPdfErr(err?.message || 'تعذّر تصدير PDF لهذه المحاولة')
                  } finally {
                    setPdfBusy(false)
                  }
                }}
                className="tap-44 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#0D9488] text-white px-4 py-2.5 text-xs font-extrabold hover:bg-[#0F766E] transition disabled:opacity-60"
              >
                {pdfBusy ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />}
                <span>تنزيل التقرير PDF</span>
              </button>
            </div>
            {pdfErr && <p className="mt-2 text-xs font-bold text-[#DC2626] text-center">{pdfErr}</p>}

            <p className="mt-3 text-[11px] text-[#94A3B8] text-center leading-relaxed">
              التقييم الآلي يحلل الصوت والنص موضعياً دون تقييم الحركات القصيرة آلياً؛ اعتماد المعلم هو المرجع النهائي.
            </p>
          </div>
        </div>,
        shell || document.body
      )}
    </>
  )
}
