import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ClipboardCheck, BookOpenText, Award, TrendingUp, Star, Sparkles,
  LogIn, UserPlus, UserCheck, Clock, ArrowLeft, Mic, ShieldCheck, FileText,
} from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import { displayNameOf } from '../components/AccountButton'
import { LEVELS, countWords, textsOfLevel, levelOf } from '../curriculum'
import { useTextLibrary } from '../texts'
import { useAssignments } from '../assignments'
import { useMyEnrollment } from '../students'
import { bestByText } from '../attempts'
import { computeRealGamification, readPracticeLog } from '../gamification'
import { useStudentPrefs } from '../hooks/useStudentPrefs'
import FaheemMascot from '../components/FaheemMascot'
import AttemptCard from '../components/AttemptCard'

function mascotFeedback({ totalReadings, pendingHomework, avgScore }) {
  if (pendingHomework > 0) {
    return {
      mood: 'waving',
      text: `لديك ${pendingHomework} ${pendingHomework === 1 ? 'واجب مدرسي' : 'واجبات مدرسية'} بانتظار صوتك الجميل! هيا نبدأ بها أولاً.`,
    }
  }
  if (!totalReadings) {
    return {
      mood: 'waving',
      text: 'أهلاً بك يا بطل! اختر «تدرّب بنفسك» لتقرأ أول نص بحرّية وتجمع أول نجمة.',
    }
  }
  if (avgScore >= 88) {
    return {
      mood: 'celebrating',
      text: 'قراءتك رائعة ومشرقة! واصل التحدي في المستوى التالي لتحصد المزيد من الأوسمة.',
    }
  }
  return {
    mood: 'happy',
    text: 'أنت تتقدّم بخطوات ثابتة! استمع إلى الكلمات في ركن التدريب ثم جرّب قراءتها بصوت واضح.',
  }
}

export default function StudentHome() {
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const canLoadStudentData = signedIn && !isTeacher
  const { gradeInfo } = useStudentPrefs()
  const { data: attempts, loading } = useLiveShared('attempts', { order: '-createdAt', enabled: canLoadStudentData })
  const { texts } = useTextLibrary()
  const { assignments } = useAssignments(canLoadStudentData ? user?.id : null)
  const { enrollment } = useMyEnrollment(canLoadStudentData ? user?.id : null)

  const [practiceLog, setPracticeLog] = useState(() => (canLoadStudentData ? readPracticeLog(user?.id) : []))

  useEffect(() => {
    if (!canLoadStudentData) {
      setPracticeLog([])
      return undefined
    }
    const sync = () => setPracticeLog(readPracticeLog(user?.id))
    sync()
    window.addEventListener('faheem:practice-updated', sync)
    return () => window.removeEventListener('faheem:practice-updated', sync)
  }, [canLoadStudentData, user?.id])

  const attemptList = canLoadStudentData && Array.isArray(attempts) ? attempts : []

  const game = useMemo(
    () =>
      computeRealGamification({
        attempts: attemptList,
        practiceLog,
        assignments: assignments || [],
        totalTexts: texts.length || 62,
      }),
    [attemptList, practiceLog, assignments, texts.length]
  )

  const completedAssignmentIds = useMemo(() => {
    const set = new Set()
    for (const a of attemptList) {
      if (a.assignmentId) set.add(a.assignmentId)
    }
    return set
  }, [attemptList])

  const newAssignments = useMemo(
    () => (assignments || []).filter((a) => !completedAssignmentIds.has(a.id)),
    [assignments, completedAssignmentIds]
  )

  const pendingReviewCount = useMemo(
    () => attemptList.filter((a) => a.status !== 'published').length,
    [attemptList]
  )

  const bestMap = useMemo(() => bestByText(attemptList), [attemptList])

  const nextPracticeText = useMemo(() => {
    const practicedIds = new Set(practiceLog.map((p) => p.textId).filter(Boolean))
    const suggested = textsOfLevel(texts, gradeInfo.suggestedLevel || 'easy')
    const firstSuggested = suggested.find((t) => !bestMap.has(t.id) && !practicedIds.has(t.id))
    if (firstSuggested) return firstSuggested
    for (const lv of LEVELS) {
      const inLevel = textsOfLevel(texts, lv.id)
      const remaining = inLevel.find((t) => !bestMap.has(t.id) && !practicedIds.has(t.id))
      if (remaining) return remaining
    }
    return suggested[0] || texts[0] || null
  }, [texts, bestMap, practiceLog, gradeInfo.suggestedLevel])

  const name = signedIn ? displayNameOf(user) : 'يا بطل'
  const mascot = isTeacher
    ? {
        mood: 'happy',
        text: 'أنت في وضع معاينة واجهة الطالب (للقراءة فقط) — لا تُعرض بيانات أو نجوم أو واجبات الطلاب هنا.',
      }
    : mascotFeedback({
        totalReadings: game.totalReadings,
        pendingHomework: newAssignments.length,
        avgScore: game.avgScore,
      })
  const recent = attemptList.slice(0, 3)

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5">

        {/* بطاقة الترحيب وشخصية فهيم + ملخص النجوم والنقاط الحقيقية */}
        <section className="anim-up student-card rounded-3xl p-5 md:p-7 relative overflow-hidden">
          <div className="flex flex-col lg:flex-row lg:items-center gap-5">
            <div className="flex items-center gap-4 flex-1 min-w-0">
              <FaheemMascot mood={mascot.mood} size={92} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-[#635BFF]">
                  {gradeInfo.id} · {game.rank.title}
                </p>
                <h1 className="font-display t-hero text-[#1E293B] truncate mt-0.5">
                  مرحباً {name}
                </h1>
                <p className="t-small text-[#475569] mt-1.5 leading-relaxed max-w-xl">
                  {mascot.text}
                </p>
              </div>
            </div>

            {/* النجوم والنقاط والأوسمة الحقيقية للطلاب فقط؛ معاينة صامتة للمعلم */}
            {isTeacher ? (
              <div className="rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] px-4 py-3 shrink-0 lg:w-[340px]">
                <p className="text-xs font-extrabold text-[#4338E8] flex items-center gap-1.5">
                  <ShieldCheck size={16} /> معاينة المعلم (للقراءة فقط)
                </p>
                <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                  النجوم والنقاط والأوسمة تظهر داخل حساب كل طالب فقط ولا تُحفظ أي محاولات باسم المعلم.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 shrink-0 lg:w-[340px]">
                <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3 text-center">
                  <Star size={18} className="mx-auto text-[#FBBF24] fill-[#FBBF24]" />
                  <p className="font-display text-xl text-[#1E293B] mt-1 tabular-nums">{game.stars}</p>
                  <p className="text-[11px] font-bold text-[#92400E]">النجوم</p>
                </div>
                <div className="rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] p-3 text-center">
                  <Sparkles size={18} className="mx-auto text-[#635BFF]" />
                  <p className="font-display text-xl text-[#1E293B] mt-1 tabular-nums">{game.points}</p>
                  <p className="text-[11px] font-bold text-[#4338E8]">النقاط</p>
                </div>
                <div className="rounded-2xl bg-[#ECFDF5] border border-[#BBF7D0] p-3 text-center">
                  <Award size={18} className="mx-auto text-[#22C55E]" />
                  <p className="font-display text-xl text-[#1E293B] mt-1 tabular-nums">
                    {game.unlockedCount}/{game.badges.length}
                  </p>
                  <p className="text-[11px] font-bold text-[#166534]">الأوسمة</p>
                </div>
              </div>
            )}
          </div>

          {/* شريط تقدّم المستوى التعليمي */}
          <div className="mt-5 pt-4 border-t border-[#EEF0FF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {isTeacher ? (
              <div className="flex-1 text-xs font-bold text-[#4338E8]">
                يمكنك تجربة قارئ النصوص أدناه للمعاينة دون حفظ محاولات أو نقاط.
              </div>
            ) : (
              <div className="flex-1">
                <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                  <span className="text-[#4338E8]">مستواك: {game.rank.title}</span>
                  <span className="text-[#64748B] tabular-nums">
                    {game.rank.isMax ? `${game.points} نقطة` : `${game.points} / ${game.rank.nextAt} نقطة`}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#EEF0FF] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(game.points > 0 ? 8 : 0, game.rank.pct)}%`,
                      background: 'linear-gradient(90deg, #635BFF 0%, #22C55E 100%)',
                    }}
                  />
                </div>
              </div>
            )}

            {nextPracticeText && (
              <button
                type="button"
                onClick={() => navigate(`/student/read/${nextPracticeText.id}?mode=practice`)}
                className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold whitespace-nowrap shrink-0 transition active:scale-[0.98]"
              >
                <Mic size={18} />
                {isTeacher ? `معاينة نص: ${nextPracticeText.title}` : `تدرّب الآن: ${nextPracticeText.title}`}
              </button>
            )}
          </div>
        </section>

        {/* البطاقات الأربع الرئيسية الكبيرة المريحة للمس */}
        <section className="anim-up grid grid-cols-1 sm:grid-cols-2 gap-4" style={{ animationDelay: '60ms' }}>
          {/* ١. واجباتي المدرسية */}
          <Link
            to="/student/assignments"
            className="tap-44 group student-card rounded-3xl p-5 md:p-6 hover:border-[#635BFF] transition flex flex-col justify-between gap-4"
          >
            <div className="flex items-start gap-4">
              <span className="w-14 h-14 rounded-2xl bg-[#635BFF] text-white flex items-center justify-center shrink-0">
                <ClipboardCheck size={28} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl text-[#1E293B]">واجباتي المدرسية</h2>
                <p className="text-sm text-[#475569] mt-1 leading-relaxed">
                  {newAssignments.length > 0
                    ? `لديك ${newAssignments.length} واجب جديد لإرساله إلى معلمك.`
                    : pendingReviewCount > 0
                      ? `${pendingReviewCount} قراءة بانتظار مراجعة واعتماد معلمك.`
                      : 'اطّلع على واجباتك الجديدة ودرجاتك المعتمدة.'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[#EEF0FF] text-sm font-bold text-[#4338E8]">
              <span className="tabular-nums">
                {isTeacher
                  ? 'معاينة الواجبات (للمعلم)'
                  : newAssignments.length > 0
                    ? `${newAssignments.length} بانتظار القراءة`
                    : `${game.approvedAssignments} واجب معتمد`}
              </span>
              <span className="inline-flex items-center gap-1 group-hover:-translate-x-1 transition">
                افتح الواجبات <ArrowLeft size={16} />
              </span>
            </div>
          </Link>

          {/* ٢. تدرّب بنفسك */}
          <Link
            to="/student/texts"
            className="tap-44 group student-card rounded-3xl p-5 md:p-6 hover:border-[#22C55E] transition flex flex-col justify-between gap-4"
          >
            <div className="flex items-start gap-4">
              <span className="w-14 h-14 rounded-2xl bg-[#22C55E] text-white flex items-center justify-center shrink-0">
                <BookOpenText size={28} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl text-[#1E293B]">تدرّب بنفسك</h2>
                <p className="text-sm text-[#475569] mt-1 leading-relaxed">
                  اختر صفك ومستوى القراءة، واستمع للكلمات وتدرّب بحرّية تامّة.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[#EEF0FF] text-sm font-bold text-[#16A34A]">
              <span className="tabular-nums">
                {isTeacher ? `${texts.length} نصاً تعليمياً (معاينة)` : `${texts.length} نصاً تعليمياً · ${game.practiceCount} جلسة تدريب`}
              </span>
              <span className="inline-flex items-center gap-1 group-hover:-translate-x-1 transition">
                ابدأ التدريب <ArrowLeft size={16} />
              </span>
            </div>
          </Link>

          {/* ٣. إنجازاتي */}
          <Link
            to="/student/achievements"
            className="tap-44 group student-card rounded-3xl p-5 md:p-6 hover:border-[#FBBF24] transition flex flex-col justify-between gap-4"
          >
            <div className="flex items-start gap-4">
              <span className="w-14 h-14 rounded-2xl bg-[#FBBF24] text-white flex items-center justify-center shrink-0">
                <Award size={28} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl text-[#1E293B]">إنجازاتي وأوسمتي</h2>
                <p className="text-sm text-[#475569] mt-1 leading-relaxed">
                  شاهد نجومك ونقاطك والأوسمة التي حققتها من قراءاتك الفعلية.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[#EEF0FF] text-sm font-bold text-[#B45309]">
              <span className="tabular-nums">
                {isTeacher ? 'معاينة قسم الإنجازات' : `${game.unlockedCount} من ${game.badges.length} أوسمة مفتوحة`}
              </span>
              <span className="inline-flex items-center gap-1 group-hover:-translate-x-1 transition">
                عرض الإنجازات <ArrowLeft size={16} />
              </span>
            </div>
          </Link>

          {/* ٤. تقدّمي */}
          <Link
            to="/student/progress"
            className="tap-44 group student-card rounded-3xl p-5 md:p-6 hover:border-[#4338E8] transition flex flex-col justify-between gap-4"
          >
            <div className="flex items-start gap-4">
              <span className="w-14 h-14 rounded-2xl bg-[#4338E8] text-white flex items-center justify-center shrink-0">
                <TrendingUp size={28} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl text-[#1E293B]">تقدّمي وتقاريري</h2>
                <p className="text-sm text-[#475569] mt-1 leading-relaxed">
                  تابع تطورك، والمهارات التي أتقنتها، والمهارات التي تحتاج تدريباً.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-[#EEF0FF] text-sm font-bold text-[#4338E8]">
              <span className="tabular-nums">
                {isTeacher
                  ? 'معاينة تقارير الطالب'
                  : game.avgScore > 0 ? `متوسط الدقة ${game.avgScore}٪` : `أكملت ${game.completedTexts} نصوص`}
              </span>
              <span className="inline-flex items-center gap-1 group-hover:-translate-x-1 transition">
                شاهد التقدّم <ArrowLeft size={16} />
              </span>
            </div>
          </Link>
        </section>

        {/* حالة الحساب أو الانضمام إلى المعلم */}
        {!signedIn ? (
          <section className="anim-up rounded-3xl bg-gradient-to-br from-[#EEF0FF] to-[#FFFBEB] border-2 border-[#C7D2FE] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-display text-lg text-[#1E293B] inline-flex items-center gap-2">
                <LogIn size={19} className="text-[#635BFF]" /> سجّل دخولك لحفظ واجباتك
              </h2>
              <p className="text-sm text-[#475569] mt-1 leading-relaxed">
                ادخل باسم الدخول ورمز الستة أرقام أو أنشئ حسابك، لتصل واجباتك وتسجيلاتك إلى معلمك.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold whitespace-nowrap shrink-0"
            >
              <LogIn size={17} /> دخول الطالب
            </button>
          </section>
        ) : isTeacher ? (
          <section className="anim-up rounded-3xl bg-[#EEF0FF] border border-[#C7D2FE] p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck size={20} className="text-[#4338E8] shrink-0" />
              <p className="text-sm font-medium text-[#1E293B]">
                أنت تتصفح واجهة الطالب الآن بحساب المعلم.
              </p>
            </div>
            <Link
              to="/teacher"
              className="tap-44 rounded-2xl bg-white border border-[#C7D2FE] px-4 py-2 text-xs font-bold text-[#4338E8] whitespace-nowrap shrink-0"
            >
              العودة للوحة المعلم
            </Link>
          </section>
        ) : enrollment?.status === 'linked' ? (
          <section className="anim-up rounded-3xl bg-[#ECFDF5] border border-[#BBF7D0] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#22C55E] text-white flex items-center justify-center shrink-0">
                <UserCheck size={19} />
              </span>
              <p className="text-sm font-bold text-[#166534]">
                أنت منضم إلى فصل معلمك{enrollment.studentGrade ? ` · ${enrollment.studentGrade}` : ''}
              </p>
            </div>
            <Link
              to="/student/assignments"
              className="text-xs font-bold text-[#15803D] underline whitespace-nowrap"
            >
              عرض الواجبات
            </Link>
          </section>
        ) : enrollment?.status === 'requested' || enrollment?.status === 'pending' ? (
          <section className="anim-up rounded-3xl bg-[#FFFBEB] border border-[#FDE68A] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#FBBF24] text-white flex items-center justify-center shrink-0">
                <Clock size={19} />
              </span>
              <p className="text-sm font-bold text-[#92400E]">
                طلب انضمامك وصل إلى معلمك وبانتظار التأكيد.
              </p>
            </div>
            <Link
              to="/student/join"
              className="tap-44 rounded-2xl bg-white border border-[#FDE68A] px-4 py-2 text-xs font-bold text-[#92400E] whitespace-nowrap shrink-0"
            >
              متابعة الطلب
            </Link>
          </section>
        ) : (
          <section className="anim-up rounded-3xl bg-white border-2 border-[#E6E3FF] p-4 md:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-[#EEF0FF] text-[#635BFF] flex items-center justify-center shrink-0">
                <UserPlus size={21} />
              </span>
              <div className="min-w-0">
                <p className="font-display text-base font-extrabold text-[#1E293B]">
                  لم تنضم إلى فصل معلمك بعد
                </p>
                <p className="text-xs sm:text-sm text-[#475569]">
                  أرسل طلب انضمام أو أدخل رمز الفصل لتصلك الواجبات المدرسية.
                </p>
              </div>
            </div>
            <Link
              to="/student/join"
              className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold whitespace-nowrap shrink-0"
            >
              انضم إلى معلمك <ArrowLeft size={16} />
            </Link>
          </section>
        )}

        {/* رابط سريع لسجل التقارير الدائمة */}
        {!isTeacher && signedIn && (
          <section className="anim-up student-card rounded-3xl p-4 md:p-5 flex flex-wrap items-center justify-between gap-3 border border-[#C7D2FE] bg-gradient-to-l from-[#EEF0FF]/60 to-white">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-[#0D9488] text-white flex items-center justify-center shrink-0">
                <FileText size={21} />
              </span>
              <div className="min-w-0">
                <p className="font-display text-base font-extrabold text-[#1E293B]">
                  سجل «تقاريري» الدائمة وملفات PDF
                </p>
                <p className="text-xs sm:text-sm text-[#475569]">
                  استعرض جميع تقارير التدريب الذاتي والواجبات المدرسية وصدّرها بصيغة PDF في أي وقت.
                </p>
              </div>
            </div>
            <Link
              to="/student/reports"
              className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-[#0D9488] text-white px-5 py-2.5 text-sm font-bold whitespace-nowrap shrink-0 hover:bg-[#0F766E] transition"
            >
              افتح تقاريري <ArrowLeft size={16} />
            </Link>
          </section>
        )}

        {/* آخر المحاولات المرسلة للمعلم */}
        {!loading && recent.length > 0 && (
          <section className="anim-up student-card rounded-3xl p-5" style={{ animationDelay: '120ms' }}>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-display text-lg text-[#1E293B]">آخر قراءاتك المحفوظة</h2>
              <Link to="/student/reports" className="text-xs font-bold text-[#635BFF] inline-flex items-center gap-1">
                كل التقارير <ArrowLeft size={13} />
              </Link>
            </div>
            <div className="grid md:grid-cols-3 gap-2.5">
              {recent.map((a) => (
                <AttemptCard key={a.id} attempt={a} />
              ))}
            </div>
          </section>
        )}

        {nextPracticeText && (
          <p className="text-xs text-[#64748B] text-center leading-relaxed">
            نص مقترح لك اليوم: <span className="font-bold text-[#1E293B]">{nextPracticeText.title}</span> · مستوى {levelOf(nextPracticeText.level).name === 'صعب' ? 'متقدم' : levelOf(nextPracticeText.level).name} · {countWords(nextPracticeText.text)} كلمة
          </p>
        )}
      </div>
    </div>
  )
}
