import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Star, Volume2, RotateCcw, Sparkles, BookOpenText, CheckCircle2,
  AlertCircle, ChevronRight, Ear, Lightbulb, Target, ClipboardCheck,
  FileDown, Eye,
} from 'lucide-react'
import { getPlayableAudioUrl } from '../lib/localAudio'
import { starsForAttempt } from '../gamification'
import { downloadReportPdf } from '../reports'
import { useStudentPrefs } from '../hooks/useStudentPrefs'
import { useAuth } from '../hooks/useAuth'
import FaheemMascot from './FaheemMascot'
import ScoreRing from './ScoreRing'
import WordDiff from './WordDiff'
import LetterChips from './LetterChips'

function feedbackForScore(score, hasTranscript) {
  if (score === null || score === undefined || !hasTranscript) {
    return {
      mood: 'happy',
      headline: 'شكراً لقراءتك الرائعة!',
      sub: 'تم حفظ صوتك بنجاح. استمع إلى تسجيلك الآن، وتدرّب على نطق الكلمات الواضح.',
    }
  }
  const s = Number(score)
  if (s >= 90) {
    return {
      mood: 'celebrating',
      headline: 'قراءة متميزة ورائعة جداً!',
      sub: 'نطقك واضح ومرتّب. استمر على هذا الأداء المشرق!',
    }
  }
  if (s >= 72) {
    return {
      mood: 'happy',
      headline: 'أحسنت! قراءة جميلة ومتقدّمة',
      sub: 'بقي القليل من الكلمات لتصل إلى الدرجة الكاملة — تدرّب عليها الآن!',
    }
  }
  return {
    mood: 'encouraging',
    headline: 'محاولة شجاعة وبداية موفّقة!',
    sub: 'القراءة تصبح أسهل مع كل محاولة. اضغط «تدرّب على أخطائك» واستمع للكلمات ثم أعد المحاولة.',
  }
}

export default function ReadingResultView({
  text,
  level,
  mode,
  assignmentId,
  result,
  previewAudioUrl,
  problemWords = [],
  saveState,
  signedIn,
  studentName = '',
  isTeacherPreview = false,
  isLastInLevel,
  onRetry,
  onRetrySave,
  onNext,
  onSpeakWord,
  onGoLogin,
}) {
  const { gradeInfo } = useStudentPrefs()
  const { user } = useAuth()
  const [drillOpen, setDrillOpen] = useState(false)
  const [printError, setPrintError] = useState('')
  const [printingPdf, setPrintingPdf] = useState(false)
  const resolvedStudentName = studentName || user?.displayName || ''
  const reportId = result?.savedReport?.id || result?.attemptId || null

  const uniqueProblemWords = Array.from(new Set((problemWords || []).filter(Boolean))).slice(0, 12)
  const hasValidScore =
    result?.score !== null &&
    result?.score !== undefined &&
    Number.isFinite(Number(result.score)) &&
    Boolean(result?.hasTranscript)
  const stars = hasValidScore ? starsForAttempt(result.score) : 0
  const saveConfirmed =
    hasValidScore &&
    (saveState === 'saved_practice' || saveState === 'saved_synced' || saveState === 'saved_pending')
  const feedback = feedbackForScore(result?.score, result?.hasTranscript)
  const levelLabel = level?.id === 'hard' ? 'متقدم' : level?.name || 'سهل'
  const playableUrl = getPlayableAudioUrl(result?.audioUrl || previewAudioUrl)
  const phoneticConfusions = Array.isArray(result?.phoneticConfusions) ? result.phoneticConfusions : []
  const maddIssues = Array.isArray(result?.maddIssues) ? result.maddIssues : []
  const exercises = Array.isArray(result?.remedialExercises) ? result.remedialExercises : []
  const tashkeelStatus = result?.tashkeelVerification?.reason || ''

  return (
    <div className="anim-up student-card rounded-3xl p-5 md:p-7 space-y-5">
      {/* ترحيب وتشجيع من فهيم + الدرجة والنجوم */}
      <div className="flex flex-col md:flex-row items-center gap-5 pb-5 border-b border-[#EEF0FF]">
        <FaheemMascot mood={feedback.mood} size={96} />

        <div className="flex-1 min-w-0 text-center md:text-right">
          {!isTeacherPreview && hasValidScore && (
            <div className="flex items-center justify-center md:justify-start gap-1.5 mb-1.5">
              {[1, 2, 3].map((n) => (
                <Star
                  key={n}
                  size={22}
                  className={saveConfirmed && n <= stars ? 'text-[#FBBF24] fill-[#FBBF24]' : 'text-[#E2E8F0]'}
                />
              ))}
              <span className={`text-xs font-extrabold mr-1 tabular-nums ${saveConfirmed ? 'text-[#92400E]' : 'text-[#64748B]'}`}>
                {saveConfirmed
                  ? `+${stars} ${stars === 1 ? 'نجمة' : 'نجوم'}`
                  : saveState === 'failed'
                    ? 'لم تُحتسب النجوم بعد (فشل الحفظ)'
                    : 'بانتظار تأكيد الحفظ'}
              </span>
            </div>
          )}

          <h2 className="font-display text-xl sm:text-2xl text-[#1E293B]">{feedback.headline}</h2>
          <p className="text-sm text-[#475569] mt-1 leading-relaxed">{feedback.sub}</p>

          {/* حالة الحفظ الواضحة للطالب */}
          <div className="mt-3 flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs font-bold">
            <span className="text-[#635BFF]">مستوى {levelLabel}</span>
            <span className="text-[#CBD5E1]">·</span>
            {isTeacherPreview || saveState === 'teacher_preview' ? (
              <span className="text-[#4338E8] inline-flex items-center gap-1">
                <CheckCircle2 size={14} /> معاينة المعلم (للقراءة فقط — لم تُحفظ محاولة أو نقاط)
              </span>
            ) : !hasValidScore ? (
              <span className="text-[#DC2626] inline-flex items-center gap-1">
                <AlertCircle size={14} /> التحليل الصوتي غير مكتمل — لم يُعتمد التقرير
              </span>
            ) : saveState === 'saved_practice' ? (
              <span className="text-[#16A34A] inline-flex items-center gap-1">
                <CheckCircle2 size={14} /> تم حفظ التقرير في «تقاريري» — خاص بك فقط ولم يُرسل للمعلم
              </span>
            ) : saveState === 'saved_synced' ? (
              <span className="text-[#16A34A] inline-flex items-center gap-1">
                <CheckCircle2 size={14} /> تم إرسال التسجيل وحفظ التقرير الدائم لمعلمك وفي «تقاريري»
              </span>
            ) : saveState === 'saved_pending' ? (
              <span className="text-[#16A34A] inline-flex items-center gap-1">
                <CheckCircle2 size={14} /> تم حفظ محاولتك وتقريرك الدائم وإرسالهما للمعلم
              </span>
            ) : saveState === 'saving' ? (
              <span className="text-[#635BFF]">جارٍ حفظ التقرير في قاعدة البيانات…</span>
            ) : saveState === 'failed' ? (
              <span className="text-[#DC2626] inline-flex items-center gap-1.5 flex-wrap justify-center md:justify-start">
                <AlertCircle size={14} /> تعذّر حفظ التقرير في قاعدة البيانات — أعد محاولة الحفظ
              </span>
            ) : mode === 'practice' ? (
              <span className="text-[#64748B]">تدريب حر (سجّل الدخول لحفظ التقرير في «تقاريري»)</span>
            ) : (
              <span className="text-[#64748B]">تم التحليل الصوتي</span>
            )}
          </div>
        </div>

        <div className="shrink-0">
          <ScoreRing score={result?.score ?? null} size={118} label="نتيجة القراءة" />
        </div>
      </div>

      {/* مقاييس الأداء الحقيقية */}
      {result?.subScores && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3 text-center">
            <p className="text-xs font-bold text-[#475569]">دقة الكلمات</p>
            <p className="font-display text-xl text-[#1E293B] mt-0.5 tabular-nums">
              {result.subScores.wordAccuracy != null ? `${result.subScores.wordAccuracy}%` : '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3 text-center">
            <p className="text-xs font-bold text-[#475569]">وضوح الحروف</p>
            <p className="font-display text-xl text-[#1E293B] mt-0.5 tabular-nums">
              {result.subScores.letterAccuracy != null ? `${result.subScores.letterAccuracy}%` : '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3 text-center">
            <p className="text-xs font-bold text-[#475569]">الطلاقة والسرعة</p>
            <p className="font-display text-xl text-[#1E293B] mt-0.5 tabular-nums">
              {result.subScores.fluencyScore != null ? `${result.subScores.fluencyScore}%` : '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3 text-center">
            <p className="text-xs font-bold text-[#475569]">المدود والتشكيل</p>
            <p className="font-display text-xl text-[#1E293B] mt-0.5 tabular-nums">
              {result.subScores.maddScore != null ? `${result.subScores.maddScore}%` : '—'}
            </p>
          </div>
        </div>
      )}

      {/* مشغّل التسجيل الصوتي الحقيقي */}
      {playableUrl && (
        <div className="rounded-2xl bg-[#EEF0FF]/60 border border-[#C7D2FE] p-4">
          <p className="text-sm font-bold text-[#4338E8] flex items-center gap-2 mb-2">
            <Volume2 size={17} /> استمع إلى تسجيلك الصوتي
          </p>
          <audio controls preload="metadata" src={playableUrl} className="w-full" />
        </div>
      )}

      {/* مقارنة الكلمات الصحيحة والكلمات المحتاجة لتحسين */}
      {result?.hasTranscript ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Ear size={17} className="text-[#635BFF]" />
            <h3 className="font-display text-base text-[#1E293B]">كلمات قراءتك: الصحيح وما يحتاج إلى تحسين</h3>
          </div>
          <WordDiff
            reference={text.text}
            heard={result.transcript}
            letters={result.letters}
            ops={result.ops}
            practice
            onListen={onSpeakWord}
          />
        </div>
      ) : (
        <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-4">
          <p className="text-sm font-bold text-[#92400E]">
            لم يتوفر تفريغ نصي لهذه القراءة — حُفظ تسجيلك الصوتي كما هو لتتمكن من سماعه أو ليراجعه معلمك.
          </p>
        </div>
      )}

      {/* ملاحظات الحروف والمدود والتشكيل من التقييم الفعلي فقط */}
      {(phoneticConfusions.length > 0 || maddIssues.length > 0 || tashkeelStatus) && (
        <div className="rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-4 space-y-2">
          <p className="text-sm font-bold text-[#1E293B] inline-flex items-center gap-1.5">
            <Target size={16} className="text-[#635BFF]" /> ملاحظات الحروف والمدود والتشكيل
          </p>
          {phoneticConfusions.slice(0, 4).map((c, idx) => (
            <p key={idx} className="text-xs sm:text-sm text-[#475569]">
              • {typeof c === 'string'
                ? c
                : `اشتباه في الحروف (${c?.group || `${c?.expected || ''} / ${c?.observed || ''}`}): ركّز على إخراج حرف «${c?.expected || ''}» بوضوح.`}
            </p>
          ))}
          {maddIssues.slice(0, 4).map((m, idx) => (
            <p key={idx} className="text-xs sm:text-sm text-[#475569]">
              • {typeof m === 'string' ? m : m?.detail || m?.message || `انتبه لإشباع المد في كلمة «${m?.word || ''}».`}
            </p>
          ))}
          {tashkeelStatus && (
            <p className="text-xs text-[#64748B]">{String(tashkeelStatus)}</p>
          )}
        </div>
      )}

      {Array.isArray(result?.letters) && result.letters.length > 0 && (
        <div className="pt-2 border-t border-[#EEF0FF]">
          <p className="text-sm font-bold text-[#1E293B] mb-3 text-center">توضيح الحروف</p>
          <LetterChips target={text.text} letters={result.letters} />
        </div>
      )}

      {/* قسم «تدرّب على أخطائك» التفاعلي + تمارين قصيرة حسب العمر */}
      {(uniqueProblemWords.length > 0 || exercises.length > 0 || drillOpen) && (
        <div className="rounded-3xl bg-gradient-to-br from-[#FFFBEB] to-[#EEF0FF] border-2 border-[#FDE68A] p-4 md:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base sm:text-lg text-[#1E293B] inline-flex items-center gap-2">
              <Sparkles size={18} className="text-[#FBBF24]" /> تدرّب على أخطائك
            </h3>
            <span className="text-xs font-bold text-[#92400E]">{gradeInfo.id}</span>
          </div>

          {uniqueProblemWords.length > 0 ? (
            <>
              <p className="text-xs sm:text-sm text-[#475569]">
                اضغط على كل كلمة لتسمع نطقها الصحيح، ثم رددها بصوتك مرتين قبل إعادة المحاولة:
              </p>
              <div className="flex flex-wrap gap-2">
                {uniqueProblemWords.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onSpeakWord?.(w)}
                    className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-white border-2 border-[#FDE68A] px-4 py-2 font-reading text-xl text-[#1E293B] hover:border-[#635BFF] active:scale-95 transition"
                  >
                    <Volume2 size={16} className="text-[#635BFF]" />
                    <span>{w}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xs sm:text-sm text-[#166534] font-bold">
              ممتاز! لم تظهر أخطاء كلمات في هذه المحاولة. راجع النصيحة القصيرة أدناه للحفاظ على مستواك.
            </p>
          )}

          {exercises.length > 0 && (
            <div className="grid gap-2.5 pt-1">
              {exercises.slice(0, gradeInfo.band === 'early' ? 2 : 3).map((ex, idx) => {
                if (typeof ex === 'string') {
                  return (
                    <div key={idx} className="rounded-2xl bg-white border border-[#E6E3FF] p-3.5">
                      <p className="text-xs sm:text-sm font-bold text-[#1E293B]">{idx + 1}. {ex}</p>
                    </div>
                  )
                }
                if (!ex || typeof ex !== 'object') return null
                const items = Array.isArray(ex.items) ? ex.items.slice(0, 3) : []
                return (
                  <div key={ex.id || idx} className="rounded-2xl bg-white border border-[#E6E3FF] p-3.5">
                    <p className="text-xs sm:text-sm font-extrabold text-[#4338E8] flex items-center gap-1.5">
                      <BookOpenText size={15} /> {idx + 1}. {String(ex.title || 'تدريب قراءة')}
                    </p>
                    {ex.instruction ? (
                      <p className="text-xs text-[#475569] mt-0.5">{String(ex.instruction)}</p>
                    ) : null}
                    {items.length > 0 && (
                      <ul className="mt-1.5 space-y-1">
                        {items.map((item, j) => (
                          <li key={j} className="text-xs sm:text-sm text-[#1E293B] flex gap-1.5">
                            <span className="text-[#22C55E] font-bold">•</span>
                            <span>
                              {typeof item === 'string'
                                ? item
                                : item?.word || item?.label || item?.text || JSON.stringify(item)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {result?.tip && (
        <div className="rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] p-3.5 flex items-start gap-2.5">
          <Lightbulb size={17} className="text-[#635BFF] shrink-0 mt-0.5" />
          <p className="text-xs sm:text-sm text-[#1E293B]">{result.tip}</p>
        </div>
      )}

      {!signedIn && !isTeacherPreview && (
        <button
          type="button"
          onClick={onGoLogin}
          className="tap-44 w-full rounded-2xl border-2 border-dashed border-[#635BFF]/40 bg-[#F8F7FF] px-4 py-3 text-sm font-bold text-[#4338E8]"
        >
          سجّل دخولك الآن ليُحفظ تسجيلك وواجباتك عند معلمك
        </button>
      )}

      {/* أزرار الإجراءات السفلية الواضحة */}
      <div className="grid sm:grid-cols-3 gap-2.5 pt-2">
        {!isTeacherPreview && saveState === 'failed' && typeof onRetrySave === 'function' && (
          <button
            type="button"
            onClick={onRetrySave}
            className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#DC2626] text-white px-4 py-3 text-sm font-bold hover:bg-[#B91C1C] transition"
          >
            <RotateCcw size={16} /> إعادة محاولة الحفظ
          </button>
        )}

        {uniqueProblemWords.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setDrillOpen(true)
              onSpeakWord?.(uniqueProblemWords[0])
            }}
            className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#FFFBEB] border-2 border-[#FBBF24] px-4 py-3 text-sm font-bold text-[#92400E] hover:bg-[#FEF3C7] transition"
          >
            <Sparkles size={16} /> تدرّب على أخطائك
          </button>
        )}

        <button
          type="button"
          onClick={onRetry}
          className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl bg-white border-2 border-[#E6E3FF] px-4 py-3 text-sm font-bold text-[#1E293B] hover:border-[#635BFF] transition"
        >
          <RotateCcw size={16} /> إعادة التسجيل
        </button>

        {assignmentId ? (
          <Link
            to="/student/assignments"
            className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-4 py-3 text-sm font-bold"
          >
            <ClipboardCheck size={16} /> العودة إلى واجباتي
          </Link>
        ) : (
          <button
            type="button"
            onClick={onNext}
            className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-4 py-3 text-sm font-bold"
          >
            {isLastInLevel ? 'إنهاء المستوى' : 'النص التالي'}
            <ChevronRight size={17} className="rotate-180" />
          </button>
        )}

        {!isTeacherPreview && signedIn && result?.savedReport?.id && (
          <Link
            to={`/student/reports/${result.savedReport.id}`}
            className="tap-44 sm:col-span-3 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] text-[#4338E8] px-4 py-3 text-sm font-extrabold hover:bg-[#E0E7FF] transition"
          >
            <Eye size={17} /> عرض التقرير الأكاديمي الكامل في «تقاريري»
          </Link>
        )}

        {!isTeacherPreview && (
          <button
            type="button"
            disabled={printingPdf || saveState === 'saving' || !result?.savedReport?.id}
            onClick={async () => {
              setPrintError('')
              if (!signedIn) {
                setPrintError('سجّل الدخول بحساب الطالب أولاً لتنزيل التقرير بصيغة PDF.')
                return
              }
              if (!reportId || !result?.savedReport?.id) {
                setPrintError('يرجى انتظار اكتمال حفظ التقرير في قاعدة البيانات أولاً.')
                return
              }
              setPrintingPdf(true)
              try {
                await downloadReportPdf(result.savedReport.id, {
                  studentName: resolvedStudentName,
                  date: result.savedReport.at || result.savedReport.createdAt,
                })
              } catch (err) {
                setPrintError(err?.message || 'تعذّر تصدير التقرير بصيغة PDF. حاول مرة أخرى.')
              } finally {
                setPrintingPdf(false)
              }
            }}
            className="tap-44 sm:col-span-3 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] text-white px-4 py-3 text-sm font-bold hover:bg-[#0B7A6E] transition shadow-soft disabled:opacity-60"
          >
            <FileDown size={17} /> {printingPdf ? 'جارٍ إنشاء ملف PDF…' : 'تنزيل التقرير PDF'}
          </button>
        )}
      </div>

      {printError && (
        <p className="text-xs font-bold text-[#DC2626] text-center">{printError}</p>
      )}
    </div>
  )
}
