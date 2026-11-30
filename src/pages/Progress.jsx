import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { LogIn, TrendingUp, Mic, BarChart3, Trophy, CheckCircle2, FileText } from 'lucide-react'
import { db } from '../lib/db'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import Chart from '../components/Chart'
import AttemptCard from '../components/AttemptCard'
import StatCard from '../components/StatCard'

function dayLabel(key) {
  if (!key) return ''
  const parts = String(key).split('-')
  if (parts.length < 3) return key
  return `${Number(parts[2])}/${Number(parts[1])}`
}

export default function Progress() {
  const { signedIn, signIn } = useAuth()
  const { data: attempts, loading } = useLiveShared('attempts', { order: '-createdAt' })

  const [stats, setStats] = useState(null)
  const [byUnit, setByUnit] = useState([])
  const [byDay, setByDay] = useState([])

  const newestId = attempts?.[0]?.id
  const newestCount = attempts?.length

  useEffect(() => {
    if (!signedIn) return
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
        const best = (attempts || []).reduce((m, a) => Math.max(m, Number(a.score) || 0), 0)
        setStats({ count: count || 0, avg: Math.round(avg || 0), best, published: published || 0 })
        setByUnit(Array.isArray(units) ? units : [])
        setByDay(Array.isArray(days) ? days.slice(-14) : [])
      } catch {
        if (alive) setStats({ count: 0, avg: 0, best: 0, published: 0 })
      }
    }
    load()
    return () => { alive = false }
  }, [signedIn, newestId, newestCount])

  const unitChart = useMemo(() => ({
    kind: 'hbar',
    labels: byUnit.map((l) => l.key),
    series: [{ name: 'متوسط الدقة', data: byUnit.map((l) => Math.round(l.value || 0)), color: '#4338CA' }],
    options: { title: 'متوسط الدقة لكل مستوى', yMax: 100 },
  }), [byUnit])

  const dayChart = useMemo(() => ({
    kind: 'line',
    labels: byDay.map((d) => dayLabel(d.key)),
    series: [{ name: 'متوسط الدقة', data: byDay.map((d) => Math.round(d.value || 0)), color: '#14B8A6' }],
    options: { title: 'تطور الدقة يوماً بيوم', yMax: 100 },
  }), [byDay])

  if (!signedIn) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 md:px-6 py-10 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">
          <div className="rounded-[2rem] bg-white border border-[#E9EDF9] p-8 text-center anim-up shadow-lift">
            <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4338CA]">
              <TrendingUp size={26} />
            </span>
            <h1 className="font-display font-extrabold text-2xl text-[#172554] mt-3">تقاريرك تحتاج حساباً</h1>
            <p className="text-sm text-[#64748B] mt-2 leading-relaxed">
              سجّل الدخول لتُحفظ كل محاولة مع درجتها وملاحظاتها، وتتابع تقدّمك من أي جهاز.
            </p>
            <button
              type="button"
              onClick={() => signIn()}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary text-white px-6 py-3 text-sm font-bold shadow-glow"
            >
              <LogIn size={16} /> تسجيل الدخول
            </button>
          </div>
        </div>
      </div>
    )
  }

  const empty = !loading && stats && stats.count === 0

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">

        <header className="anim-up flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-wide text-[#0D9488]">لوحة التقدّم</p>
            <h1 className="font-display font-extrabold text-2xl md:text-4xl text-[#172554] mt-1">تقاريري</h1>
            <p className="text-sm text-[#64748B] mt-1">كل محاولة محفوظة — اضغط أي تقرير لتفاصيل الكلمات والحروف.</p>
          </div>
          <Link to="/student/texts" className="inline-flex items-center gap-2 rounded-full bg-primary text-white px-5 py-2.5 text-sm font-bold shadow-glow">
            <Mic size={15} /> اقرأ الآن
          </Link>
        </header>

        {empty ? (
          <div className="mt-8 rounded-[2rem] border border-dashed border-[#D9DFF0] bg-white/60 p-10 text-center">
            <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4338CA]">
              <BarChart3 size={26} />
            </span>
            <p className="font-display font-bold text-xl mt-3 text-[#172554]">لا توجد محاولات بعد</p>
            <p className="text-sm text-[#64748B] mt-1">ابدأ أول نص وسيظهر تقريرك هنا مباشرة.</p>
            <Link to="/student/texts" className="mt-4 inline-block rounded-full bg-primary text-white px-5 py-2.5 text-sm font-bold">
              ابدأ القراءة
            </Link>
          </div>
        ) : (
          <>
            <section className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3 anim-up" style={{ animationDelay: '60ms' }}>
              <StatCard label="عدد المحاولات" value={stats?.count ?? '—'} icon={FileText} tone="primary" />
              <StatCard label="متوسط الدقة" value={stats ? stats.avg : '—'} suffix="/100" icon={TrendingUp} tone="teal" />
              <StatCard label="أفضل درجة" value={stats ? stats.best : '—'} suffix="/100" icon={Trophy} tone="gold" />
              <StatCard label="تقارير معتمدة" value={stats ? stats.published : '—'} icon={CheckCircle2} tone="green" />
            </section>

            <section className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4 anim-up" style={{ animationDelay: '110ms' }}>
              <div className="rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft">
                {byUnit.length > 1 ? (
                  <Chart spec={unitChart} />
                ) : (
                  <div className="h-40 flex flex-col items-center justify-center text-center">
                    <p className="text-sm text-[#64748B]">اقرأ نصاً من مستوى آخر ليظهر الرسم</p>
                  </div>
                )}
              </div>
              <div className="rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft">
                {byDay.length > 1 ? (
                  <Chart spec={dayChart} />
                ) : (
                  <div className="h-40 flex flex-col items-center justify-center text-center">
                    <p className="text-sm text-[#64748B]">تدرّب في أيام مختلفة لترى تطوّرك</p>
                  </div>
                )}
              </div>
            </section>

            <section className="mt-6 anim-up" style={{ animationDelay: '160ms' }}>
              <h2 className="font-display font-bold text-xl text-[#172554] mb-3">كل المحاولات</h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {(attempts || []).map((a) => (
                  <AttemptCard key={a.id} attempt={a} />
                ))}
              </div>
              {attempts && attempts.length >= 1000 && (
                <p className="mt-3 text-center text-[11px] text-[#94A3B8]">
                  تُعرض أحدث ١٠٠٠ محاولة — والإحصاءات أعلاه محسوبة على كل محاولاتك.
                </p>
              )}
            </section>
          </>
        )}

        <p className="mt-8 text-[11px] text-[#94A3B8] text-center leading-relaxed max-w-2xl mx-auto">
          التقييم آلي تقديري يعتمد على تحويل الصوت إلى نص ومقارنته بالنص المطلوب. استخدمه للتدريب
          بجانب ملاحظة المعلم.
        </p>
      </div>
    </div>
  )
}
