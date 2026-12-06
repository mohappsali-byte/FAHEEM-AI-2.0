import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  LogIn, TrendingUp, Mic, Trophy, CheckCircle2, FileText,
  Sparkles, Target, ArrowLeft,
} from 'lucide-react'
import { db } from '../lib/db'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import { computeSkillInsights, readPracticeLog } from '../gamification'
import Chart from '../components/Chart'
import AttemptCard from '../components/AttemptCard'
import { FaheemGuide } from '../components/FaheemMascot'

function dayLabel(key) {
  if (!key) return ''
  const parts = String(key).split('-')
  if (parts.length < 3) return key
  return `${Number(parts[2])}/${Number(parts[1])}`
}

function normalizeUnitLabel(key) {
  return key === 'صعب' ? 'متقدم' : key
}

export default function Progress() {
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const canLoadStudentData = signedIn && !isTeacher
  const { data: attempts, loading } = useLiveShared('attempts', { order: '-createdAt', enabled: canLoadStudentData })

  const [stats, setStats] = useState(null)
  const [byUnit, setByUnit] = useState([])
  const [byDay, setByDay] = useState([])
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

  const newestId = canLoadStudentData ? attempts?.[0]?.id : undefined
  const newestCount = canLoadStudentData ? attempts?.length : 0

  useEffect(() => {
    if (!canLoadStudentData) {
      setStats({ count: 0, avg: 0, best: 0, published: 0 })
      setByUnit([])
      setByDay([])
      return undefined
    }
    let alive = true
    async function load() {
      try {
        const [count, avg, units, days, published] = await Promise.all([
          db.countShared('attempts'),
          db.avgShared('attempts', 'score'),
          db.groupByShared('attempts', 'levelName', { agg: 'avg', field: 'score' }),
          db.groupByShared('attempts', { day: 'at' }, { agg: 'avg', field: 'score', limit: 30 }),
          db.countShared('attempts', { status: 'published' }),
        ])
        if (!alive) return
        const rated = (attempts || []).filter((a) => a.score !== null && a.score !== undefined && Number.isFinite(Number(a.score)))
        const best = rated.reduce((m, a) => Math.max(m, Number(a.score)), 0)
        setStats({ count: count || 0, avg: Math.round(avg || 0), best, published: published || 0 })
        setByUnit(Array.isArray(units) ? units : [])
        setByDay(Array.isArray(days) ? days.slice(-14) : [])
      } catch {
        if (alive) setStats({ count: 0, avg: 0, best: 0, published: 0 })
      }
    }
    load()
    return () => { alive = false }
  }, [canLoadStudentData, newestId, newestCount, attempts])

  const unitChart = useMemo(() => ({
    kind: 'hbar',
    labels: byUnit.map((l) => normalizeUnitLabel(l.key)),
    series: [{ name: 'متوسط الدقة', data: byUnit.map((l) => Math.round(l.value || 0)), color: '#635BFF' }],
    options: { title: 'الأداء حسب المستوى', yMax: 100 },
  }), [byUnit])

  const dayChart = useMemo(() => ({
    kind: 'line',
    labels: byDay.map((d) => dayLabel(d.key)),
    series: [{ name: 'متوسط الدقة', data: byDay.map((d) => Math.round(d.value || 0)), color: '#22C55E' }],
    options: { title: 'تطوّر قراءتك عبر الأيام', yMax: 100 },
  }), [byDay])

  const insights = useMemo(
    () => computeSkillInsights(attempts || [], practiceLog),
    [attempts, practiceLog]
  )

  if (!signedIn) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 md:px-8 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12">
          <FaheemGuide
            mood="waving"
            title="تقارير تقدّمك"
            message="سجّل الدخول بحسابك لترى رسومك البيانية وتطوّرك، والمهارات التي أتقنتها يوماً بعد يوم."
            action={
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold"
              >
                <LogIn size={17} /> دخول الطالب
              </button>
            }
          />
        </div>
      </div>
    )
  }

  if (isTeacher) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 md:px-8 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12">
          <FaheemGuide
            mood="happy"
            title="معاينة صفحة تقدّم الطالب (للقراءة فقط)"
            message="في وضع معاينة المعلم لا تُعرض إحصائيات أو تقارير الطلاب هنا. لمتابعة تقارير الفصل ودرجات الطلاب استخدم لوحة المعلم."
            action={
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/teacher/reports"
                  className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold"
                >
                  تقارير الفصل في لوحة المعلم
                </Link>
                <Link
                  to="/student"
                  className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-white border border-[#C7D2FE] px-5 py-3 text-sm font-bold text-[#4338E8]"
                >
                  العودة للمعاينة
                </Link>
              </div>
            }
          />
        </div>
      </div>
    )
  }

  const attemptList = canLoadStudentData && Array.isArray(attempts) ? attempts : []
  const empty = !loading && stats && stats.count === 0 && practiceLog.length === 0

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5">

        <header className="anim-up flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display t-title text-[#1E293B]">تقدّمي وتقاريري</h1>
            <p className="t-small text-[#475569] mt-1">
              شاهد كيف تتحسن قراءتك، والمهارات التي أتقنتها، والمهارات التي تحتاج إلى تدريب.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/student/reports"
              className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-[#0D9488] text-white px-5 py-2.5 text-sm font-bold whitespace-nowrap shrink-0 hover:bg-[#0F766E] transition"
            >
              <FileText size={16} /> سجل تقاريري
            </Link>
            <Link
              to="/student/texts"
              className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold whitespace-nowrap shrink-0"
            >
              <Mic size={16} /> تدرّب الآن
            </Link>
          </div>
        </header>

        <FaheemGuide
          mood={stats?.avg >= 85 ? 'celebrating' : 'happy'}
          title="نظرة فهيم على تقدّمك"
          message={
            empty
              ? 'ابدأ بأول قراءة ليظهر هنا مخطط تطوّرك والمهارات التي تتقنها.'
              : insights.needsPractice.length > 0
                ? `نقطة جميلة للتركيز اليوم: «${insights.needsPractice[0].label}». تدريب قصير في ركن التدريب سيرفع درجتك!`
                : 'عمل رائع! استمر في القراءة اليومية للحفاظ على هذا المستوى المشرق.'
          }
        />

        {empty ? (
          <div className="student-card rounded-3xl p-10 text-center space-y-3">
            <h2 className="font-display text-xl text-[#1E293B]">لم تبدأ رحلتك بعد</h2>
            <p className="text-sm text-[#475569]">اختر نصاً سهلاً واقرأه بصوتك ليبدأ رسم تقدّمك.</p>
            <Link to="/student/texts" className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-6 py-3 text-sm font-bold">
              ابدأ أول قراءة <ArrowLeft size={16} />
            </Link>
          </div>
        ) : (
          <>
            {/* البطاقات الإحصائية الأربع */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 anim-up" style={{ animationDelay: '60ms' }}>
              <div className="student-card rounded-3xl p-4">
                <FileText size={20} className="text-[#635BFF]" />
                <p className="font-display text-2xl text-[#1E293B] mt-2 tabular-nums">
                  {(stats?.count ?? 0) + practiceLog.length}
                </p>
                <p className="text-xs font-bold text-[#475569]">إجمالي القراءات</p>
              </div>
              <div className="student-card rounded-3xl p-4">
                <TrendingUp size={20} className="text-[#22C55E]" />
                <p className="font-display text-2xl text-[#1E293B] mt-2 tabular-nums">
                  {stats ? `${stats.avg}%` : '—'}
                </p>
                <p className="text-xs font-bold text-[#475569]">متوسط الدقة</p>
              </div>
              <div className="student-card rounded-3xl p-4">
                <Trophy size={20} className="text-[#FBBF24]" />
                <p className="font-display text-2xl text-[#1E293B] mt-2 tabular-nums">
                  {stats ? `${stats.best}/100` : '—'}
                </p>
                <p className="text-xs font-bold text-[#475569]">أفضل درجة</p>
              </div>
              <div className="student-card rounded-3xl p-4">
                <CheckCircle2 size={20} className="text-[#4338E8]" />
                <p className="font-display text-2xl text-[#1E293B] mt-2 tabular-nums">
                  {stats ? stats.published : '—'}
                </p>
                <p className="text-xs font-bold text-[#475569]">تقارير معتمدة</p>
              </div>
            </section>

            {/* المهارات التي أتقنتها vs مهارات تحتاج إلى تدريب */}
            {insights.hasData && (
              <section className="grid lg:grid-cols-2 gap-4 anim-up" style={{ animationDelay: '90ms' }}>
                <div className="student-card rounded-3xl p-5 space-y-3 border-2 border-[#BBF7D0]">
                  <h2 className="font-display text-lg text-[#166534] inline-flex items-center gap-2">
                    <Sparkles size={19} className="text-[#22C55E]" /> المهارات التي أتقنتها
                  </h2>
                  {insights.mastered.length === 0 ? (
                    <p className="text-sm text-[#475569]">
                      واصل القراءة لتصل مهاراتك إلى ٨٠٪ فأكثر وتظهر هنا!
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {insights.mastered.map((sk) => (
                        <div key={sk.id} className="rounded-2xl bg-[#ECFDF5] p-3">
                          <div className="flex items-center justify-between text-sm font-bold text-[#166534]">
                            <span>{sk.label}</span>
                            <span className="tabular-nums">{sk.avg}%</span>
                          </div>
                          <div className="mt-1.5 h-2 rounded-full bg-white overflow-hidden">
                            <div className="h-full rounded-full bg-[#22C55E]" style={{ width: `${sk.avg}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="student-card rounded-3xl p-5 space-y-3 border-2 border-[#FDE68A]">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg text-[#92400E] inline-flex items-center gap-2">
                      <Target size={19} className="text-[#F59E0B]" /> مهارات تحتاج إلى تدريب
                    </h2>
                    <Link to="/student/texts" className="text-xs font-bold text-[#635BFF] underline whitespace-nowrap">
                      تدرّب الآن
                    </Link>
                  </div>

                  {insights.needsPractice.length === 0 ? (
                    <p className="text-sm text-[#166534] font-bold">
                      ممتاز! جميع مهاراتك المقاسة في مستوى متقن حالياً.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {insights.needsPractice.map((sk) => (
                        <div key={sk.id} className="rounded-2xl bg-[#FFFBEB] p-3">
                          <div className="flex items-center justify-between text-sm font-bold text-[#92400E]">
                            <span>{sk.label}</span>
                            <span className="tabular-nums">{sk.avg}%</span>
                          </div>
                          <div className="mt-1.5 h-2 rounded-full bg-white overflow-hidden">
                            <div className="h-full rounded-full bg-[#FBBF24]" style={{ width: `${Math.max(10, sk.avg)}%` }} />
                          </div>
                          <p className="text-xs text-[#78350F] mt-1.5">{sk.tip}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {insights.topConfusions.length > 0 && (
                    <p className="text-xs text-[#92400E] pt-1">
                      حروف متكررة للمراجعة: {insights.topConfusions.map((c) => c.label).join(' · ')}
                    </p>
                  )}
                </div>
              </section>
            )}

            {/* الرسوم البيانية المرئية */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 anim-up" style={{ animationDelay: '120ms' }}>
              <div className="student-card rounded-3xl p-4 md:p-5">
                {byUnit.length > 0 ? (
                  <Chart spec={unitChart} />
                ) : (
                  <div className="h-44 flex flex-col items-center justify-center text-center">
                    <p className="text-sm text-[#475569]">أرسل قراءة من مستويات مختلفة ليظهر الرسم هنا.</p>
                  </div>
                )}
              </div>
              <div className="student-card rounded-3xl p-4 md:p-5">
                {byDay.length > 1 ? (
                  <Chart spec={dayChart} />
                ) : (
                  <div className="h-44 flex flex-col items-center justify-center text-center">
                    <p className="text-sm text-[#475569]">اقرأ في أيام مختلفة لترى خط تطوّرك الصاعد.</p>
                  </div>
                )}
              </div>
            </section>

            {/* سجل التقارير */}
            {attemptList.length > 0 && (
              <section className="anim-up space-y-3" style={{ animationDelay: '150ms' }}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display t-section text-[#1E293B]">سجل القراءات المرسلة للمعلم</h2>
                  <Link to="/student/reports" className="text-xs font-bold text-[#635BFF] inline-flex items-center gap-1 hover:underline">
                    كل التقارير الدائمة <ArrowLeft size={14} />
                  </Link>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {attemptList.map((a) => (
                    <AttemptCard key={a.id} attempt={a} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
