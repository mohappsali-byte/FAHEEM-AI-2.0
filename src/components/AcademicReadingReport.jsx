import { useState } from 'react'
import {
  FileDown, Loader2, CheckCircle2, Clock, Volume2, BookOpenText,
  Sparkles, TrendingUp, TrendingDown, Minus, AlertTriangle, Lightbulb, Ear, ShieldCheck,
} from 'lucide-react'
import Brand from './Brand'
import ScoreRing from './ScoreRing'
import WordDiff, { DiffLegend } from './WordDiff'
import LetterChips from './LetterChips'
import { getPlayableAudioUrl } from '../lib/localAudio'
import { downloadReportPdf, formatReportDateTime, reportStatusMeta } from '../reports'

function buildStrengthsAndWeaknesses(report) {
  const sub = report?.subScores || {}
  const stats = report?.errorStats || {}
  const strengths = []
  const weaknesses = []

  const correct = Number(stats.correct || 0)
  const total = Number(stats.totalWords || 0)
  const missing = Number(stats.missing || 0)
  const substituted = Number(stats.substituted || 0)
  const repeated = Number(stats.repeated || 0)
  const added = Math.max(0, Number(stats.added || 0) - repeated)

  if (sub.wordAccuracy != null && sub.wordAccuracy >= 85) {
    strengths.push(`دقة عالية في قراءة الكلمات (${sub.wordAccuracy}%).`)
  } else if (correct > 0) {
    strengths.push(`تمكن من نطق ${correct}${total ? ` من أصل ${total}` : ''} كلمة بصورة صحيحة.`)
  }
  if (sub.letterAccuracy != null && sub.letterAccuracy >= 85) {
    strengths.push(`وضوح جيد في الحروف ومخارجها (${sub.letterAccuracy}%).`)
  }
  if (report?.wcpm != null && report.wcpm >= 45) {
    strengths.push(`طلاقة قرائية متوازنة بمعدل ${report.wcpm} كلمة صحيحة/دقيقة.`)
  }
  if (strengths.length === 0) {
    strengths.push('محاولة جادة وبداية جيدة في القراءة الجهرية، ومع التكرار يتحسن الأداء.')
  }

  if (substituted > 0) {
    weaknesses.push(`رُصد استبدال في ${substituted} ${substituted === 1 ? 'كلمة' : 'كلمات'} أثناء القراءة.`)
  }
  if (missing > 0) {
    weaknesses.push(`تجاوز أو حذف ${missing} ${missing === 1 ? 'كلمة' : 'كلمات'} من النص الأصلي.`)
  }
  if (repeated > 0) {
    weaknesses.push(`تكرار ${repeated} ${repeated === 1 ? 'كلمة' : 'كلمات'} أثناء التهجّي.`)
  }
  if (added > 0) {
    weaknesses.push(`إضافة ${added} ${added === 1 ? 'كلمة زائدة' : 'كلمات زائدة'} غير موجودة في النص.`)
  }
  if (Array.isArray(report?.phoneticConfusions) && report.phoneticConfusions.length > 0) {
    weaknesses.push(`التباس في بعض المخارج الصوتية المتقاربة (${report.phoneticConfusions.map((c) => c.group || `${c.expected}/${c.observed}`).slice(0, 2).join('، ')}).`)
  }
  if (weaknesses.length === 0 && report?.tip) {
    weaknesses.push(report.tip)
  }

  return { strengths, weaknesses }
}

export default function AcademicReadingReport({ report, history = [] }) {
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfError, setPdfError] = useState('')

  if (!report) return null

  const meta = reportStatusMeta(report)
  const sub = report.subScores || {}
  const stats = report.errorStats || {}
  const ops = Array.isArray(report.ops) ? report.ops : []
  const playableAudio = getPlayableAudioUrl(report.audioUrl)
  const exercises = Array.isArray(report.remedialExercises) ? report.remedialExercises.slice(0, 3) : []
  const { strengths, weaknesses } = buildStrengthsAndWeaknesses(report)

  const missingWords = ops.filter((o) => o.type === 'missing' && o.ref).map((o) => String(o.ref))
  const subOps = ops.filter((o) => o.type === 'substituted')
  const addedWords = ops.filter((o) => o.type === 'added' && !o.repeated && o.heard).map((o) => String(o.heard))
  const repeatedWords = ops.filter((o) => o.type === 'added' && o.repeated && o.heard).map((o) => String(o.heard))

  const missingCount = Number(stats.missing ?? missingWords.length)
  const subCount = Number(stats.substituted ?? subOps.length)
  const addedCount = Math.max(0, Number(stats.added ?? addedWords.length + repeatedWords.length) - Number(stats.repeated ?? repeatedWords.length))
  const repCount = Number(stats.repeated ?? repeatedWords.length)
  const correctCount = Number(stats.correct ?? ops.filter((o) => o.type === 'correct').length)
  const totalWords = Number(stats.totalWords || ops.filter((o) => o.type !== 'added').length || 0)
  const errorWords = missingCount + subCount + addedCount

  const scoredHistory = (Array.isArray(history) ? history : [])
    .filter((h) => h.score !== null && h.score !== undefined && Number.isFinite(Number(h.score)))
    .slice(-8)

  async function handleDownloadPdf() {
    setPdfBusy(true)
    setPdfError('')
    try {
      await downloadReportPdf(report.id, {
        studentName: report.studentName,
        date: report.at || report.createdAt,
      })
    } catch (err) {
      setPdfError(err?.message || 'تعذّر تصدير ملف PDF. يرجى المحاولة مرة أخرى.')
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <div className="space-y-5" dir="rtl">
      {/* 1. ترويسة التقرير الأكاديمية */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 md:p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#EEF2FF] pb-4">
          <div className="flex items-center gap-3">
            <Brand showTagline={false} />
            <div>
              <h1 className="font-display text-xl md:text-2xl font-extrabold text-[#1E1B4B]">
                تقرير تقييم مهارات القراءة الجهرية
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#475569] font-bold">
                <span dir="ltr" className="px-2 py-0.5 rounded-lg bg-[#F1F5F9] text-[#334155]">
                  {report.reportNumber}
                </span>
                <span>·</span>
                <span>{formatReportDateTime(report.at || report.createdAt)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={pdfBusy}
              className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] text-white px-5 py-2.5 text-sm font-bold hover:bg-[#0F766E] transition shadow-sm disabled:opacity-60"
            >
              {pdfBusy ? <Loader2 size={17} className="animate-spin" /> : <FileDown size={17} />}
              <span>{pdfBusy ? 'جارٍ إعداد PDF…' : 'تنزيل التقرير PDF'}</span>
            </button>
          </div>
        </div>

        {pdfError && (
          <p role="alert" className="mt-3 text-xs font-bold text-[#DC2626]">
            {pdfError}
          </p>
        )}

        {/* 2. بيانات الطالب والمحاولة */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
            <p className="text-[11px] font-bold text-[#64748B]">اسم الطالب</p>
            <p className="text-sm font-extrabold text-[#0F172A] mt-0.5 truncate">{report.studentName}</p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
            <p className="text-[11px] font-bold text-[#64748B]">الصف الدراسي</p>
            <p className="text-sm font-extrabold text-[#0F172A] mt-0.5 truncate">{report.grade || 'غير محدد'}</p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
            <p className="text-[11px] font-bold text-[#64748B]">عنوان النص</p>
            <p className="text-sm font-extrabold text-[#0F172A] mt-0.5 truncate">{report.title}</p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
            <p className="text-[11px] font-bold text-[#64748B]">المستوى</p>
            <p className="text-sm font-extrabold text-[#4338CA] mt-0.5">{report.levelName || 'سهل'}</p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
            <p className="text-[11px] font-bold text-[#64748B]">نوع التدريب</p>
            <span className={`mt-1 inline-flex items-center px-2.5 py-0.5 rounded-lg border text-xs font-bold ${meta.modeClass}`}>
              {meta.modeLabel}
            </span>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
            <p className="text-[11px] font-bold text-[#64748B]">حالة الاعتماد</p>
            <span className={`mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-xs font-bold ${meta.badgeClass}`}>
              {meta.approved ? <CheckCircle2 size={13} /> : <Clock size={13} />}
              {meta.statusLabel}
            </span>
          </div>
        </div>
      </section>

      {/* 3. ملخص الأداء والمؤشرات الرقمية */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 md:p-6 shadow-sm">
        <div className="flex flex-col md:flex-row items-center gap-6">
          <div className="shrink-0 flex flex-col items-center">
            <ScoreRing score={report.score ?? null} size={126} label="الدرجة الكلية" />
            {meta.approved && report.autoScore != null && report.teacherScore != null && report.autoScore !== report.teacherScore && (
              <p className="mt-2 text-[11px] font-bold text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-2.5 py-1">
                التقييم الآلي: {report.autoScore}% ← المعتمد: {report.teacherScore}%
              </p>
            )}
          </div>

          <div className="flex-1 w-full grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3.5 text-center">
              <p className="text-xs font-bold text-[#475569]">دقة الكلمات</p>
              <p className="font-display text-2xl font-extrabold text-[#1E1B4B] mt-1 tabular-nums">
                {sub.wordAccuracy != null ? `${sub.wordAccuracy}%` : '—'}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F0FDFA] border border-[#CCFBF1] p-3.5 text-center">
              <p className="text-xs font-bold text-[#475569]">وضوح الحروف</p>
              <p className="font-display text-2xl font-extrabold text-[#115E59] mt-1 tabular-nums">
                {sub.letterAccuracy != null ? `${sub.letterAccuracy}%` : '—'}
              </p>
            </div>
            <div className="rounded-2xl bg-[#ECFDF5] border border-[#D1FAE5] p-3.5 text-center">
              <p className="text-xs font-bold text-[#475569]">سرعة القراءة (WCPM)</p>
              <p className="font-display text-2xl font-extrabold text-[#065F46] mt-1 tabular-nums">
                {report.wcpm != null ? `${report.wcpm} كلمة/د` : '—'}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 text-center">
              <p className="text-xs font-bold text-[#475569]">الكلمات الصحيحة</p>
              <p className="font-display text-2xl font-extrabold text-[#16A34A] mt-1 tabular-nums">
                {correctCount}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 text-center">
              <p className="text-xs font-bold text-[#475569]">الكلمات الخاطئة</p>
              <p className="font-display text-2xl font-extrabold text-[#DC2626] mt-1 tabular-nums">
                {errorWords}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 text-center">
              <p className="text-xs font-bold text-[#475569]">إجمالي كلمات النص</p>
              <p className="font-display text-2xl font-extrabold text-[#0F172A] mt-1 tabular-nums">
                {totalWords || '—'}
              </p>
            </div>
          </div>
        </div>

        {playableAudio && (
          <div className="mt-5 rounded-2xl bg-[#EEF0FF]/60 border border-[#C7D2FE] p-4">
            <p className="text-xs font-bold text-[#4338E8] flex items-center gap-2 mb-2">
              <Volume2 size={16} /> التسجيل الصوتي المحفوظ لهذه القراءة
            </p>
            <audio controls preload="metadata" src={playableAudio} className="w-full" />
          </div>
        )}
      </section>

      {/* 4. تحليل الأخطاء القرائية */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 md:p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-[#1E1B4B] flex items-center gap-2">
            <AlertTriangle size={18} className="text-[#D97706]" /> تحليل الأخطاء القرائية
          </h2>
          <span className="text-xs font-bold text-[#64748B]">
            {report.hasTranscript ? 'بناءً على التفريغ النصي الفعلي' : 'لا يتوفر تفريغ نصي كافٍ'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#92400E]">الحذف</span>
              <span className="text-base font-black text-[#B45309] tabular-nums">{missingCount}</span>
            </div>
            <p className="text-xs text-[#78350F] mt-1.5 leading-relaxed">
              {missingWords.length ? missingWords.slice(0, 5).map((w) => `«${w}»`).join('، ') : 'لم تُحذف كلمات من النص.'}
            </p>
          </div>

          <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#991B1B]">الاستبدال</span>
              <span className="text-base font-black text-[#DC2626] tabular-nums">{subCount}</span>
            </div>
            <p className="text-xs text-[#7F1D1D] mt-1.5 leading-relaxed">
              {subOps.length
                ? subOps.slice(0, 3).map((o) => `«${o.ref}» ← «${o.heard || '—'}»`).join(' · ')
                : 'لم يُرصد استبدال كلمات.'}
            </p>
          </div>

          <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#1E40AF]">الإضافة</span>
              <span className="text-base font-black text-[#2563EB] tabular-nums">{addedCount}</span>
            </div>
            <p className="text-xs text-[#1E3A8A] mt-1.5 leading-relaxed">
              {addedWords.length ? addedWords.slice(0, 4).map((w) => `«${w}»`).join('، ') : 'لم تُضف كلمات زائدة.'}
            </p>
          </div>

          <div className="rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#5B21B6]">التكرار</span>
              <span className="text-base font-black text-[#7C3AED] tabular-nums">{repCount}</span>
            </div>
            <p className="text-xs text-[#4C1D95] mt-1.5 leading-relaxed">
              {repeatedWords.length ? Array.from(new Set(repeatedWords)).slice(0, 4).map((w) => `«${w}»`).join('، ') : 'لم يتكرر نطق الكلمات.'}
            </p>
          </div>
        </div>

        {(report.phoneticConfusions?.length > 0 || report.maddIssues?.length > 0) && (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-1.5 text-xs text-[#334155]">
            {report.phoneticConfusions?.slice(0, 4).map((c, idx) => (
              <p key={idx}>• اشتباه صوتي ({c.group || `${c.expected}/${c.observed}`}): في كلمة «{c.word}» ← سُمعت «{c.heard}»</p>
            ))}
            {report.maddIssues?.slice(0, 4).map((m, idx) => (
              <p key={idx}>• ملاحظة مد في كلمة «{m.word || ''}»: {m.note || m.tip || 'إطالة المد الطبيعي'}</p>
            ))}
          </div>
        )}
      </section>

      {/* 5. مقارنة النص */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 md:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-[#1E1B4B] flex items-center gap-2">
            <Ear size={18} className="text-[#0D9488]" /> مقارنة النص الأصلي بالنطق الفعلي
          </h2>
          <DiffLegend />
        </div>

        {report.hasTranscript ? (
          <WordDiff
            reference={report.target}
            heard={report.transcript}
            letters={report.letters}
            ops={ops}
          />
        ) : (
          <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-2">
            <p className="font-reading text-xl text-[#1E293B] leading-loose">{report.target}</p>
            <p className="text-xs font-bold text-[#92400E]">
              لم يتوفر تفريغ نصي لهذه القراءة؛ التسجيل الصوتي محفوظ للاستماع والمراجعة.
            </p>
          </div>
        )}

        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4">
          <p className="text-xs font-bold text-[#64748B] mb-1">النطق الفعلي المستخرج (ASR):</p>
          <p className="font-reading text-lg text-[#0F172A] leading-loose">
            {report.transcript || '— لا يوجد تفريغ نصي —'}
          </p>
        </div>

        {Array.isArray(report.letters) && report.letters.length > 0 && (
          <div className="pt-2 border-t border-[#F1F5F9]">
            <p className="text-xs font-bold text-[#64748B] mb-3 text-center">مؤشر وضوح الحروف</p>
            <LetterChips target={report.target} letters={report.letters} />
          </div>
        )}
      </section>

      {/* 6. التوصيات التعليمية وملاحظة المعلم */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 md:p-6 shadow-sm space-y-4">
        <h2 className="font-display text-lg font-extrabold text-[#1E1B4B] flex items-center gap-2">
          <BookOpenText size={18} className="text-[#4F46E5]" /> التوصيات التعليمية وخطة التحسين
        </h2>

        <div className="grid md:grid-cols-2 gap-3">
          <div className="rounded-2xl bg-[#ECFDF5] border border-[#BBF7D0] p-4 space-y-1.5">
            <p className="text-xs font-extrabold text-[#065F46] flex items-center gap-1.5">
              <Sparkles size={15} /> نقاط القوة
            </p>
            {strengths.map((s, i) => (
              <p key={i} className="text-xs sm:text-sm text-[#064E3B] leading-relaxed">• {s}</p>
            ))}
          </div>

          <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-1.5">
            <p className="text-xs font-extrabold text-[#92400E] flex items-center gap-1.5">
              <Lightbulb size={15} /> المجالات التي تحتاج إلى تحسين
            </p>
            {weaknesses.map((w, i) => (
              <p key={i} className="text-xs sm:text-sm text-[#78350F] leading-relaxed">• {w}</p>
            ))}
          </div>
        </div>

        {exercises.length > 0 && (
          <div className="grid gap-2.5">
            {exercises.map((ex, idx) => (
              <div key={ex.id || idx} className="rounded-2xl bg-[#F8FAFF] border border-[#E0E7FF] p-3.5">
                <p className="text-xs sm:text-sm font-extrabold text-[#3730A3]">
                  {idx + 1}. {typeof ex === 'string' ? ex : ex.title || 'تمرين علاجي'}
                </p>
                {ex?.instruction && (
                  <p className="text-xs text-[#475569] mt-0.5">{ex.instruction}</p>
                )}
                {Array.isArray(ex?.items) && ex.items.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {ex.items.slice(0, 3).map((item, j) => (
                      <li key={j} className="text-xs text-[#1E293B]">• {String(item)}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}

        {report.teacherNote && (
          <div className="rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] p-4 flex items-start gap-2.5">
            <ShieldCheck size={18} className="text-[#0D9488] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-extrabold text-[#0F766E]">ملاحظة المعلم المرفقة</p>
              <p className="text-sm text-[#134E4A] mt-0.5 leading-relaxed">{report.teacherNote}</p>
            </div>
          </div>
        )}
      </section>

      {/* 7. مقارنة الأداء والاتجاه الزمني */}
      <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 md:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-[#1E1B4B] flex items-center gap-2">
            <TrendingUp size={18} className="text-[#4F46E5]" /> مقارنة الأداء مع المحاولات السابقة
          </h2>
          {report.deltaScore != null && (
            <span
              className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs font-extrabold ${
                report.deltaScore > 0
                  ? 'bg-[#ECFDF5] text-[#047857]'
                  : report.deltaScore < 0
                    ? 'bg-[#FEF2F2] text-[#B91C1C]'
                    : 'bg-[#F1F5F9] text-[#475569]'
              }`}
            >
              {report.deltaScore > 0 ? <TrendingUp size={14} /> : report.deltaScore < 0 ? <TrendingDown size={14} /> : <Minus size={14} />}
              {report.deltaScore > 0
                ? `تحسن +${report.deltaScore} نقطة عن المحاولة السابقة`
                : report.deltaScore < 0
                  ? `انخفاض ${Math.abs(report.deltaScore)} نقطة عن المحاولة السابقة`
                  : 'أداء مطابق للمحاولة السابقة'}
            </span>
          )}
        </div>

        {scoredHistory.length >= 2 ? (
          <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4">
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2.5 items-end h-36 pt-4">
              {scoredHistory.map((pt) => {
                const val = Math.max(4, Math.min(100, Number(pt.score || 0)))
                const isCurrent = pt.id === report.id
                return (
                  <div key={pt.id} className="flex flex-col items-center justify-end h-full gap-1">
                    <span className={`text-[11px] font-extrabold tabular-nums ${isCurrent ? 'text-[#4F46E5]' : 'text-[#475569]'}`}>
                      {Math.round(val)}%
                    </span>
                    <div className="w-full max-w-[34px] flex-1 flex items-end justify-center bg-white rounded-lg border border-[#E2E8F0] p-1">
                      <div
                        className={`w-full rounded-md transition-all ${isCurrent ? 'bg-[#4F46E5]' : 'bg-[#94A3B8]'}`}
                        style={{ height: `${val}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-bold text-[#64748B] truncate max-w-full">
                      {isCurrent ? 'الحالي' : pt.title?.slice(0, 8) || 'سابق'}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <p className="text-xs sm:text-sm text-[#64748B]">
            هذا هو التقرير الأول المسجل ضمن هذه السلسلة؛ ستظهر مقارنة التطور تلقائياً عند حفظ محاولات إضافية.
          </p>
        )}

        <p className="text-[11px] text-[#64748B] text-center border-t border-[#F1F5F9] pt-3">
          {meta.approved
            ? 'حالة التقرير: معتمد نهائياً من المعلم ومسجل في قاعدة البيانات الدائمة.'
            : 'تنبيه أكاديمي: هذا تقييم آلي أولي لا يُعد اعتماداً نهائياً إلا بعد مراجعة المعلم.'}
        </p>
      </section>
    </div>
  )
}
