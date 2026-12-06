import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Star, Trophy, Award, Sparkles, Flame, Target, BookOpenCheck,
  CheckCircle2, Lock, ArrowLeft, TrendingUp,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useLiveShared } from '../lib/useLive'
import { useAssignments } from '../assignments'
import { useTextLibrary } from '../texts'
import { computeRealGamification, readPracticeLog } from '../gamification'
import FaheemMascot from '../components/FaheemMascot'

const BADGE_ICONS = {
  first_reading: Star,
  level_improved: TrendingUp,
  homework_done: CheckCircle2,
  five_readings: Flame,
  self_trainer: BookOpenCheck,
  accurate_voice: Target,
  library_explorer: Trophy,
}

const TONE_STYLES = {
  yellow: { bg: '#FFFBEB', border: '#FDE68A', iconBg: '#FBBF24', iconFg: '#FFFFFF', text: '#92400E' },
  green: { bg: '#ECFDF5', border: '#BBF7D0', iconBg: '#22C55E', iconFg: '#FFFFFF', text: '#166534' },
  purple: { bg: '#EEF0FF', border: '#C7D2FE', iconBg: '#635BFF', iconFg: '#FFFFFF', text: '#4338E8' },
  blue: { bg: '#EFF6FF', border: '#BFDBFE', iconBg: '#4338E8', iconFg: '#FFFFFF', text: '#1E3A8A' },
}

export default function StudentAchievements() {
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const canLoadStudentData = signedIn && !isTeacher
  const { data: attempts } = useLiveShared('attempts', { order: '-createdAt', enabled: canLoadStudentData })
  const { assignments } = useAssignments(canLoadStudentData ? user?.id : null)
  const { texts } = useTextLibrary()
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

  const game = useMemo(
    () =>
      computeRealGamification({
        attempts: canLoadStudentData && Array.isArray(attempts) ? attempts : [],
        practiceLog: canLoadStudentData ? practiceLog : [],
        assignments: canLoadStudentData && Array.isArray(assignments) ? assignments : [],
        totalTexts: texts.length || 62,
      }),
    [canLoadStudentData, attempts, practiceLog, assignments, texts.length]
  )

  if (isTeacher) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 md:px-8 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12">
          <div className="student-card rounded-3xl p-8 text-center space-y-4 anim-up">
            <div className="flex justify-center">
              <FaheemMascot mood="happy" size={96} />
            </div>
            <h1 className="font-display t-title text-[#1E293B]">معاينة الإنجازات والأوسمة (للمعلم فقط)</h1>
            <p className="text-sm text-[#475569] leading-relaxed">
              تُحسب النجوم والنقاط والأوسمة داخل حساب كل طالب بشكل مستقل. في وضع معاينة المعلم لا تُعرض بيانات أو إنجازات الطلاب.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-2">
              <Link
                to="/teacher"
                className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold"
              >
                العودة إلى لوحة المعلم
              </Link>
              <Link
                to="/student/texts"
                className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-white border border-[#C7D2FE] px-5 py-3 text-sm font-bold text-[#4338E8]"
              >
                معاينة مكتبة النصوص <ArrowLeft size={16} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5">
        <header className="anim-up flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display t-title text-[#1E293B]">إنجازاتي وأوسمتي</h1>
            <p className="t-small text-[#475569] mt-1">
              كل نجمة ونقطة ووسام هنا محسوب من قراءاتك الحقيقية في المنصة.
            </p>
          </div>
          <Link
            to="/student/texts"
            className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold whitespace-nowrap shrink-0"
          >
            اجمع نجوماً جديدة <ArrowLeft size={16} />
          </Link>
        </header>

        {/* بطاقة المستوى والنقاط والنجوم */}
        <section className="student-card rounded-3xl p-5 md:p-7 anim-up">
          <div className="flex flex-col md:flex-row items-center gap-6">
            <FaheemMascot mood={game.unlockedCount > 0 ? 'celebrating' : 'happy'} size={100} />

            <div className="flex-1 w-full">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[#635BFF]">المستوى {game.rank.level}</p>
                  <h2 className="font-display text-2xl text-[#1E293B]">{game.rank.title}</h2>
                </div>
                <span className="font-display text-lg font-extrabold text-[#4338E8] tabular-nums">
                  {game.points} نقطة
                </span>
              </div>

              <div className="mt-3 h-3.5 rounded-full bg-[#EEF0FF] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(game.points > 0 ? 8 : 0, game.rank.pct)}%`,
                    background: 'linear-gradient(90deg, #635BFF 0%, #22C55E 100%)',
                  }}
                />
              </div>
              <p className="text-xs text-[#475569] mt-1.5">
                {game.rank.isMax
                  ? 'وصلت إلى أعلى لقب في فهيم! واصل القراءة للحفاظ على تميّزك.'
                  : `تبقّى ${Math.max(0, game.rank.nextAt - game.points)} نقطة للوصول إلى المستوى التالي.`}
              </p>

              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3 text-center">
                  <Star size={20} className="mx-auto text-[#FBBF24] fill-[#FBBF24]" />
                  <p className="font-display text-xl text-[#1E293B] mt-1 tabular-nums">{game.stars}</p>
                  <p className="text-xs font-bold text-[#92400E]">النجوم</p>
                </div>
                <div className="rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] p-3 text-center">
                  <Sparkles size={20} className="mx-auto text-[#635BFF]" />
                  <p className="font-display text-xl text-[#1E293B] mt-1 tabular-nums">{game.points}</p>
                  <p className="text-xs font-bold text-[#4338E8]">النقاط</p>
                </div>
                <div className="rounded-2xl bg-[#ECFDF5] border border-[#BBF7D0] p-3 text-center">
                  <Award size={20} className="mx-auto text-[#22C55E]" />
                  <p className="font-display text-xl text-[#1E293B] mt-1 tabular-nums">
                    {game.unlockedCount}/{game.badges.length}
                  </p>
                  <p className="text-xs font-bold text-[#166534]">الأوسمة</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* الأوسمة */}
        <section className="anim-up space-y-3" style={{ animationDelay: '70ms' }}>
          <div className="flex items-center justify-between">
            <h2 className="font-display t-section text-[#1E293B]">الأوسمة التعليمية</h2>
            <span className="text-xs font-bold text-[#64748B] tabular-nums">
              مفتوح {game.unlockedCount} من {game.badges.length}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {game.badges.map((b) => {
              const Icon = BADGE_ICONS[b.id] || Trophy
              const st = TONE_STYLES[b.tone] || TONE_STYLES.purple
              const pct = b.target > 0 ? Math.min(100, Math.round((b.progress / b.target) * 100)) : 0
              return (
                <article
                  key={b.id}
                  className="rounded-3xl border-2 p-5 transition flex flex-col justify-between"
                  style={{
                    background: b.unlocked ? st.bg : '#FFFFFF',
                    borderColor: b.unlocked ? st.border : '#E6E3FF',
                  }}
                >
                  <div className="flex items-start gap-3.5">
                    <span
                      className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                      style={{
                        background: b.unlocked ? st.iconBg : '#F1F5F9',
                        color: b.unlocked ? st.iconFg : '#94A3B8',
                      }}
                    >
                      <Icon size={24} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-base font-extrabold text-[#1E293B]">{b.title}</h3>
                        {b.unlocked ? (
                          <CheckCircle2 size={18} className="text-[#22C55E] shrink-0" />
                        ) : (
                          <Lock size={15} className="text-[#94A3B8] shrink-0" />
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-[#475569] mt-1 leading-relaxed">{b.desc}</p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs font-bold mb-1">
                      <span style={{ color: b.unlocked ? st.text : '#64748B' }}>
                        {b.unlocked ? 'تم تحقيق الوسام!' : 'قيد التقدّم'}
                      </span>
                      <span className="tabular-nums text-[#475569]">
                        {b.progress}/{b.target}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/80 border border-[#E6E3FF] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${pct}%`,
                          background: b.unlocked ? st.iconBg : '#635BFF',
                        }}
                      />
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}
