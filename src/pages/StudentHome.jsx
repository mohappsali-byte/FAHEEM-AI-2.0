import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Mic, Sparkles, Trophy, Flame, Target, Star, ArrowLeft, BookOpenText,
  LogIn, Clock, CheckCircle2, TrendingUp, Lightbulb, Leaf, BookOpen,
  ClipboardList, Hash, ShieldCheck,
} from 'lucide-react'
import JoinClassCard from '../components/JoinClassCard'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import { displayNameOf, initialsOf } from '../components/AccountButton'
import { LEVELS, countWords, textsOfLevel, levelOf } from '../curriculum'
import { useTextLibrary } from '../texts'
import { useAssignments } from '../assignments'
import { joinClass, useMyEnrollment } from '../students'
import { avgOf, bestByText, statsByLevel } from '../attempts'
import AttemptCard, { shortDate } from '../components/AttemptCard'
import StatCard from '../components/StatCard'

const LEVEL_ICONS = { easy: Leaf, medium: BookOpen, hard: Flame }

const ACHIEVEMENTS = [
  { id: 'first', label: 'أول خطوة', desc: 'أول محاولة', icon: Star, check: (s) => s.count >= 1 },
  { id: 'five', label: 'قارئ نشيط', desc: 'خمس محاولات', icon: Flame, check: (s) => s.count >= 5 },
  { id: 'ten', label: 'مثابر', desc: 'عشر محاولات', icon: Trophy, check: (s) => s.count >= 10 },
  { id: 'accurate', label: 'نطق دقيق', desc: 'متوسط ٨٥ وأكثر', icon: Target, check: (s) => s.avg >= 85 },
  { id: 'star', label: 'درجة كاملة', desc: 'حصلت على ١٠٠', icon: Sparkles, check: (s) => s.best >= 100 },
  { id: 'journey', label: 'رحلة كاملة', desc: 'نصف المكتبة', icon: BookOpenText, check: (s) => s.completed >= Math.ceil(s.total / 2) },
]

function encouragement({ count, avg, completed, total }) {
  if (!count) return 'هيا نبدأ! اختر مستوى «سهل» واضغط الميكروفون واقرأ أول نص بصوتك.'
  if (completed >= total) return 'أكملت كل نصوص المكتبة! أعد النصوص الصعبة لتصبح درجتك كاملة.'
  if (avg >= 90) return 'نطقك ممتاز. انتقل إلى مستوى أعلى اليوم — أنت جاهز له.'
  if (avg >= 70) return 'تقدّمك جيد. ركّز على الكلمات الحمراء في تقريرك لتقفز درجتك.'
  return 'لا بأس، القراءة تُبنى بالتكرار. اسمع النص في وضع التدريب ثم سجّل.'
}

export default function StudentHome() {
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()
  const { data: attempts, loading } = useLiveShared('attempts', { order: '-createdAt' })
  const { texts } = useTextLibrary()
  const { assignments } = useAssignments()
  const { enrollment } = useMyEnrollment(signedIn ? user?.id : null)

  const list = attempts || []
  const total = texts.length

  const stats = useMemo(() => {
    const best = bestByText(list)
    const completed = texts.filter((t) => best.has(t.id)).length
    return {
      count: list.length,
      avg: avgOf(list),
      best: list.length ? Math.max(...list.map((a) => Number(a.score) || 0)) : 0,
      completed,
      total,
      bestMap: best,
      percent: total ? Math.round((completed / total) * 100) : 0,
      byLevel: statsByLevel(list),
    }
  }, [list, texts, total])

  const nextText = useMemo(() => {
    for (const lv of LEVELS) {
      const inLevel = textsOfLevel(texts, lv.id)
      const remaining = inLevel.find((t) => !stats.bestMap.has(t.id))
      if (remaining) return remaining
    }
    return texts[0] || null
  }, [texts, stats.bestMap])

  const lastApproved = useMemo(() => list.find((a) => a.status === 'published'), [list])
  const recent = list.slice(0, 3)
  const name = signedIn ? displayNameOf(user) : 'يا بطل'
  const earned = ACHIEVEMENTS.filter((a) => a.check(stats)).length

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">

        {/* الترحيب */}
        <section className="anim-up relative overflow-hidden rounded-[2rem] bg-white border border-[#E9EDF9] p-5 md:p-8 shadow-soft">
          <div className="pointer-events-none absolute -top-24 -left-16 w-72 h-72 rounded-full blur-3xl" style={{ background: 'radial-gradient(circle, rgba(20,184,166,0.22), transparent 70%)' }} />
          <div className="pointer-events-none absolute -bottom-28 right-0 w-72 h-72 rounded-full blur-3xl" style={{ background: 'radial-gradient(circle, rgba(67,56,202,0.16), transparent 70%)' }} />

          <div className="relative flex flex-col lg:flex-row lg:items-center gap-6">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3">
                <span className="w-14 h-14 rounded-2xl flex items-center justify-center text-white font-display font-extrabold text-xl shrink-0 shadow-glow" style={{ background: 'linear-gradient(140deg,#4338CA,#14B8A6)' }}>
                  {signedIn ? initialsOf(name) : 'ف'}
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#0D9488]">أهلاً بك في فهيم</p>
                  <h1 className="font-display t-hero text-[#172554] truncate">مرحباً {name}</h1>
                </div>
              </div>

              <p className="mt-3 t-body text-[#64748B] leading-relaxed max-w-xl">{encouragement(stats)}</p>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => nextText && navigate(`/student/read/${nextText.id}`)}
                  className="tap-44 inline-flex items-center gap-2 rounded-full bg-primary text-white px-5 py-3 t-btn font-bold shadow-glow hover:bg-[#3A30B4] active:scale-[0.98] transition"
                >
                  <Mic size={18} /> ابدأ اختبار القراءة
                </button>
                <Link to="/student/texts" className="tap-44 inline-flex items-center gap-2 rounded-full bg-white border border-[#E2E7F6] px-4 py-3 t-small font-bold text-[#172554] hover:border-primary/40 transition">
                  <BookOpenText size={16} className="text-[#0D9488]" /> مكتبة النصوص
                </Link>
              </div>

              {nextText && (
                <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#F5F7FF] border border-[#E9EDF9] px-3 py-1.5">
                  <Target size={13} className="text-[#4338CA]" />
                  <span className="text-[11px] text-[#64748B]">
                    التالي: <span className="font-bold text-[#172554]">{nextText.title}</span> · مستوى {levelOf(nextText.level).name} · {countWords(nextText.text)} كلمة
                  </span>
                </div>
              )}
            </div>

            <div className="shrink-0 flex items-center gap-5 lg:flex-col lg:items-end">
              <div className="relative w-28 h-28 md:w-32 md:h-32">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle cx="60" cy="60" r="52" fill="none" stroke="#EEF1FA" strokeWidth="12" />
                  <circle
                    cx="60" cy="60" r="52" fill="none" stroke="url(#progressGrad)" strokeWidth="12"
                    strokeLinecap="round" strokeDasharray={2 * Math.PI * 52}
                    strokeDashoffset={2 * Math.PI * 52 * (1 - stats.percent / 100)}
                    style={{ transition: 'stroke-dashoffset 1s cubic-bezier(0.22,1,0.36,1)' }}
                  />
                  <defs>
                    <linearGradient id="progressGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#4338CA" />
                      <stop offset="100%" stopColor="#14B8A6" />
                    </linearGradient>
                  </defs>
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-display t-stat text-[#172554]">{stats.percent}%</span>
                  <span className="text-[10px] text-[#94A3B8]">تقدمك</span>
                </div>
              </div>
              <div className="text-right lg:text-left">
                <p className="text-[11px] text-[#94A3B8]">أكملت</p>
                <p className="font-display t-section text-[#172554]">
                  {stats.completed} <span className="text-xs font-medium text-[#94A3B8]">من {stats.total} نصاً</span>
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* الأرقام */}
        <section className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 anim-up" style={{ animationDelay: '70ms' }}>
          <StatCard label="الاختبارات المكتملة" value={stats.count} icon={CheckCircle2} tone="primary" hint="كل محاولة محفوظة" />
          <StatCard label="متوسط الدقة" value={stats.avg} suffix="/100" icon={TrendingUp} tone="teal" hint="على كل محاولاتك" />
          <StatCard label="أفضل درجة" value={stats.best} suffix="/100" icon={Trophy} tone="gold" hint="أعلى نتيجة حققتها" />
          <StatCard label="آخر نتيجة معتمدة" value={lastApproved ? lastApproved.score : '—'} suffix={lastApproved ? '/100' : ''} icon={Clock} tone="green" hint={lastApproved ? shortDate(lastApproved.at) : 'بانتظار اعتماد المعلم'} />
        </section>

        {!signedIn && (
          <section className="mt-4 anim-up rounded-3xl border border-primary/25 bg-gradient-to-br from-[#EEF0FF] to-[#E7FAF6] p-4 md:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display t-small font-extrabold text-[#172554] inline-flex items-center gap-1.5">
                  <LogIn size={15} className="text-[#4338CA]" /> دخول الطلاب
                </p>
                <p className="t-small text-[#475569] mt-1 leading-relaxed">
                  ادخل باسم الدخول ورمز الستة أرقام اللذين أرسلهما لك معلمك — من أي جوال، بلا بريد
                  ولا حساب Google. ليس لديك حساب؟ أنشئه من الشاشة نفسها ثم أرسل طلب انضمام لمعلمك.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="tap-44 inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-5 py-3 t-small font-bold shrink-0 shadow-glow"
              >
                <LogIn size={16} /> دخول الطالب
              </button>
            </div>
          </section>
        )}

        {/* فصل الطالب */}
        {signedIn && (
          <JoinClassCard
            key={enrollment?.status || 'none'}
            enrollment={enrollment}
            user={user}
            defaultName={displayNameOf(user)}
          />
        )}

        {/* مهام المعلم */}
        {assignments.length > 0 && (
          <section className="mt-4 anim-up rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft" style={{ animationDelay: '100ms' }}>
            <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
              <ClipboardList size={18} className="text-[#4338CA]" /> مهام من معلمك
            </h2>
            <div className="mt-3 grid sm:grid-cols-2 gap-2">
              {assignments.slice(0, 4).map((a) => {
                const lv = levelOf(a.level)
                return (
                  <Link
                    key={a.id}
                    to={`/student/read/${a.textId}`}
                    className="tap-44 rounded-2xl border border-[#EEF1FA] bg-[#FAFBFE] p-3 hover:border-primary/30 hover:bg-white transition flex items-center gap-3"
                  >
                    <span className="w-1.5 h-10 rounded-full shrink-0" style={{ background: lv.color }} />
                    <div className="min-w-0 flex-1">
                      <p className="font-display font-bold t-small text-[#172554] truncate">{a.title}</p>
                      <p className="text-[11px] text-[#64748B] inline-flex items-center gap-1.5">
                        مستوى {lv.name} <Hash size={9} /> {a.words || 0} كلمة
                      </p>
                    </div>
                    <ArrowLeft size={14} className="text-[#94A3B8]" />
                  </Link>
                )
              })}
            </div>
          </section>
        )}

        <div className="mt-4 grid lg:grid-cols-[1.15fr_1fr] gap-4">
          {/* الإنجازات */}
          <section className="anim-up rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft" style={{ animationDelay: '120ms' }}>
            <div className="flex items-center justify-between">
              <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
                <Trophy size={17} className="text-[#F59E0B]" /> إنجازاتي
              </h2>
              <span className="text-[11px] text-[#94A3B8]">{earned}/{ACHIEVEMENTS.length}</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {ACHIEVEMENTS.map((a) => {
                const got = a.check(stats)
                return (
                  <div key={a.id} className={`rounded-2xl border p-3 text-center transition ${got ? 'border-[#FDE68A] bg-[#FFFBEB]' : 'border-[#EEF1FA] bg-[#FAFBFE]'}`}>
                    <span className={`inline-flex w-9 h-9 items-center justify-center rounded-xl ${got ? 'bg-[#F59E0B] text-white' : 'bg-[#EEF1FA] text-[#C3CBDD]'}`}>
                      <a.icon size={16} />
                    </span>
                    <p className={`text-[11px] font-bold mt-1.5 ${got ? 'text-[#92400E]' : 'text-[#94A3B8]'}`}>{a.label}</p>
                    <p className="text-[10px] text-[#94A3B8] leading-tight mt-0.5">{a.desc}</p>
                  </div>
                )
              })}
            </div>
            <div className="mt-4 rounded-2xl bg-[#F1F5FF] border border-[#E0E7FF] p-3 flex items-start gap-2">
              <Lightbulb size={15} className="text-[#4338CA] mt-0.5 shrink-0" />
              <p className="text-[11px] text-[#475569] leading-relaxed">
                {stats.completed > 0
                  ? `أكملت ${stats.completed} نصاً من ${stats.total}. كل نص جديد يقرّبك من إنجاز «رحلة كاملة».`
                  : 'أول نص تكمل القراءة فيه يمنحك إنجاز «أول خطوة».'}
              </p>
            </div>
          </section>

          {/* آخر الأنشطة */}
          <section className="anim-up rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft" style={{ animationDelay: '170ms' }}>
            <div className="flex items-center justify-between">
              <h2 className="font-display t-section text-[#172554]">آخر الأنشطة</h2>
              <Link to="/student/progress" className="text-[11px] font-bold text-[#4338CA] inline-flex items-center gap-1">
                كل التقارير <ArrowLeft size={12} />
              </Link>
            </div>

            {loading ? (
              <div className="mt-4 space-y-2">
                {[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-2xl shimmer" />)}
              </div>
            ) : recent.length ? (
              <div className="mt-4 space-y-2">
                {recent.map((a) => <AttemptCard key={a.id} attempt={a} />)}
              </div>
            ) : (
              <div className="mt-6 text-center py-6">
                <p className="t-small text-[#64748B]">لا توجد محاولات بعد.</p>
                {nextText && (
                  <button type="button" onClick={() => navigate(`/student/read/${nextText.id}`)} className="tap-44 mt-3 inline-flex items-center gap-2 rounded-full bg-[#172554] text-white px-4 py-2 text-xs font-bold">
                    <Mic size={14} /> اقرأ أول نص
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        {/* المستويات الثلاثة */}
        <section className="mt-4 anim-up" style={{ animationDelay: '220ms' }}>
          <h2 className="font-display t-section text-[#172554] mb-3">مستوياتك</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {LEVELS.map((lv) => {
              const Icon = LEVEL_ICONS[lv.id]
              const inLevel = textsOfLevel(texts, lv.id)
              const done = inLevel.filter((t) => stats.bestMap.has(t.id)).length
              const lvStat = stats.byLevel[lv.id]
              return (
                <Link
                  key={lv.id}
                  to="/student/texts"
                  className="rounded-3xl bg-white border border-[#E9EDF9] p-4 shadow-soft hover:shadow-lift hover:-translate-y-0.5 transition"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex w-10 h-10 items-center justify-center rounded-xl text-white" style={{ background: lv.color }}>
                      <Icon size={18} />
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: lv.soft, color: lv.color }}>
                      {lv.range}
                    </span>
                  </div>
                  <p className="font-display t-sub text-[#172554] mt-2.5">{lv.name} · {lv.en}</p>
                  <p className="text-[11px] text-[#64748B] mt-0.5">{done} من {inLevel.length} نصوص</p>
                  <div className="mt-2.5 h-1.5 rounded-full bg-[#EEF1FA] overflow-hidden">
                    <div className="h-full rounded-full transition-all" style={{ width: `${inLevel.length ? (done / inLevel.length) * 100 : 0}%`, background: lv.color }} />
                  </div>
                  {lvStat && (
                    <p className="text-[10px] text-[#94A3B8] mt-1.5">متوسط دقتك في هذا المستوى: {lvStat.avg}/100</p>
                  )}
                </Link>
              )
            })}
          </div>
        </section>

        <p className="mt-6 text-[11px] text-[#94A3B8] text-center leading-relaxed inline-flex items-center justify-center gap-1.5 w-full">
          <ShieldCheck size={12} /> التقييم آلي تقديري، ويعتمد نهائياً بمراجعة معلمك.
        </p>
      </div>
    </div>
  )
}
