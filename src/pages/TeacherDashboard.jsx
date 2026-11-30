import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Users, FileText, TrendingUp, Clock, ChevronLeft, BarChart3, ClipboardCheck,
  AlertCircle, CheckCircle2, Sparkles, BookPlus, Hash, UserPlus, UserCheck,
} from 'lucide-react'
import { db } from '../lib/db'
import { useLiveShared } from '../lib/useLive'
import Chart from '../components/Chart'
import StatCard from '../components/StatCard'
import { StatusBadge, shortDate } from '../components/AttemptCard'
import { groupByStudent } from '../attempts'
import { useTextLibrary, countByLevel } from '../texts'
import { LEVELS, levelOf } from '../curriculum'

export default function TeacherDashboard() {
  const { data: attempts, loading } = useLiveShared('attempts', { order: '-createdAt' })
  const { texts } = useTextLibrary()
  const [stats, setStats] = useState(null)
  const [byLevel, setByLevel] = useState([])

  const list = attempts || []
  const newestId = list[0]?.id
  const newestCount = list.length
  const levelCounts = useMemo(() => countByLevel(texts), [texts])

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const [count, avg, pending, levels] = await Promise.all([
          db.countShared('attempts'),
          db.avgShared('attempts', 'score'),
          db.countShared('attempts', { status: 'draft' }),
          db.groupByShared('attempts', 'levelName', { agg: 'avg', field: 'score' }),
        ])
        if (!alive) return
        setStats({ count: count || 0, avg: Math.round(avg || 0), pending: pending || 0 })
        setByLevel(Array.isArray(levels) ? levels : [])
      } catch {
        if (alive) setStats({ count: 0, avg: 0, pending: 0 })
      }
    }
    load()
    return () => { alive = false }
  }, [newestId, newestCount])

  const { data: enrollments } = useLiveShared('enrollments')
  const waitingCount = useMemo(
    () => (enrollments || []).filter((e) => e.status === 'requested' || e.status === 'pending').length,
    [enrollments]
  )

  const students = useMemo(() => groupByStudent(list), [list])
  const pendingList = useMemo(() => list.filter((a) => a.status !== 'published').slice(0, 6), [list])

  const levelChart = useMemo(() => {
    const ordered = LEVELS.map((lv) => {
      const found = byLevel.find((r) => r.key === lv.name)
      return { name: lv.name, value: Math.round(found?.value || 0) }
    })
    return {
      kind: 'hbar',
      labels: ordered.map((o) => o.name),
      series: [{ name: 'متوسط الدقة', data: ordered.map((o) => o.value), color: '#4338CA' }],
      options: { title: 'متوسط دقة الفصل لكل مستوى', yMax: 100 },
    }
  }, [byLevel])

  const hasLevelData = byLevel.some((r) => (r.value || 0) > 0)

  const needsHelp = useMemo(() => students.filter((s) => s.avg < 70).slice(0, 4), [students])

  return (
    <div className="h-full overflow-y-auto font-admin">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">

        <header className="anim-up flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-wide text-[#0D9488]">لوحة المعلم</p>
            <h1 className="font-display t-title text-[#172554] mt-1">فصل فهيم</h1>
            <p className="t-small text-[#64748B] mt-1">متابعة قراءات الطلاب، مراجعة التقارير، وإدارة النصوص التعليمية.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/teacher/students"
              className="tap-44 inline-flex items-center gap-2 rounded-full bg-[#0D9488] text-white px-4 py-2.5 t-small font-bold hover:bg-[#0F766E] transition"
            >
              <UserPlus size={15} /> طلابي
            </Link>
            <Link
              to="/teacher/texts"
              className="tap-44 inline-flex items-center gap-2 rounded-full bg-primary text-white px-4 py-2.5 t-small font-bold hover:bg-[#3A30B4] transition"
            >
              <BookPlus size={15} /> إدارة النصوص
            </Link>
            <Link
              to="/student/texts"
              className="tap-44 inline-flex items-center gap-2 rounded-full bg-[#172554] text-white px-4 py-2.5 t-small font-bold hover:bg-[#0F1B3D] transition"
            >
              معاينة واجهة الطالب
            </Link>
          </div>
        </header>

        <section className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3 anim-up" style={{ animationDelay: '60ms' }}>
          <StatCard label="طلاب الفصل" value={students.length} icon={Users} tone="primary" hint="من لهم محاولات محفوظة" />
          <StatCard label="عدد المحاولات" value={stats?.count ?? '—'} icon={FileText} tone="teal" hint="كل قراءات الفصل" />
          <StatCard label="متوسط دقة الفصل" value={stats ? stats.avg : '—'} suffix="/100" icon={TrendingUp} tone="green" />
          <StatCard label="بانتظار المراجعة" value={stats ? stats.pending : '—'} icon={Clock} tone="gold" hint="مسودات تحتاج اعتمادك" />
        </section>

        {waitingCount > 0 && (
          <Link
            to="/teacher/students"
            className="mt-3 flex items-center gap-3 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-3.5 hover:border-[#F59E0B] transition anim-up"
          >
            <span className="w-9 h-9 rounded-xl bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
              <UserCheck size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold t-small text-[#92400E]">بانتظار تحققك: {waitingCount}</p>
              <p className="text-[11px] text-[#92400E]/80 mt-0.5 leading-relaxed">
                طالب دخل بحسابه الشخصي ويريد الانضمام إلى فصلك. تحقّق من اسمه، اربطه بسجله، ثم أرسل له رمز الانضمام.
              </p>
            </div>
            <ChevronLeft size={16} className="text-[#B45309] shrink-0" />
          </Link>
        )}

        {/* توزيع المكتبة على المستويات */}
        <section className="mt-3 grid sm:grid-cols-3 gap-2 anim-up" style={{ animationDelay: '80ms' }}>
          {LEVELS.map((lv) => (
            <Link
              key={lv.id}
              to="/teacher/texts"
              className="rounded-2xl bg-white border border-[#E9EDF9] p-3 flex items-center gap-3 hover:shadow-soft transition"
            >
              <span className="w-1.5 h-9 rounded-full" style={{ background: lv.color }} />
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold t-small text-[#172554]">مستوى {lv.name}</p>
                <p className="text-[11px] text-[#64748B] inline-flex items-center gap-1">
                  <Hash size={9} /> {levelCounts[lv.id] || 0} نصاً · {lv.range}
                </p>
              </div>
              <ChevronLeft size={15} className="text-[#94A3B8]" />
            </Link>
          ))}
        </section>

        {loading ? (
          <div className="mt-4 grid lg:grid-cols-[1.3fr_1fr] gap-4">
            <div className="h-64 rounded-3xl shimmer" />
            <div className="h-64 rounded-3xl shimmer" />
          </div>
        ) : list.length === 0 ? (
          <div className="mt-6 rounded-[2rem] border border-dashed border-[#D9DFF0] bg-white/60 p-10 text-center">
            <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4338CA]">
              <ClipboardCheck size={26} />
            </span>
            <p className="font-display t-section mt-3 text-[#172554]">لا توجد محاولات من الطلاب بعد</p>
            <p className="t-small text-[#64748B] mt-1 max-w-md mx-auto leading-relaxed">
              أضف طلابك أولاً، وسلّم كل طالب رمز انضمامه. حين يقرأ الطالب نصاً وهو مسجّل الدخول بحسابه، تظهر محاولته هنا مباشرة مع تحليل الكلمات والحروف.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Link to="/teacher/students" className="tap-44 inline-flex items-center gap-2 rounded-full bg-primary text-white px-5 py-2.5 t-small font-bold">
                <UserPlus size={15} /> إضافة طلاب
              </Link>
              <Link to="/student/texts" className="tap-44 inline-flex items-center gap-2 rounded-full bg-white border border-[#E2E7F6] text-[#172554] px-5 py-2.5 t-small font-bold">
                تجربة القراءة كطالب
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 grid lg:grid-cols-[1.25fr_1fr] gap-4">
              <section className="anim-up rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft" style={{ animationDelay: '110ms' }}>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
                    <Clock size={17} className="text-[#F59E0B]" /> بانتظار مراجعتك
                  </h2>
                  <span className="text-[11px] font-bold text-[#B45309] bg-[#FFFBEB] rounded-full px-2 py-0.5">
                    {stats?.pending ?? 0} مسودة
                  </span>
                </div>

                {pendingList.length === 0 ? (
                  <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-4 text-center">
                    <p className="t-small font-bold text-[#047857] flex items-center justify-center gap-1.5">
                      <CheckCircle2 size={15} /> كل التقارير مراجعة ومعتمدة
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pendingList.map((a) => (
                      <Link
                        key={a.id}
                        to={`/teacher/review/${a.id}`}
                        className="flex items-center gap-3 rounded-2xl border border-[#EEF1FA] bg-[#FAFBFE] p-3 hover:border-primary/30 hover:bg-white transition"
                      >
                        <span className="w-1.5 h-10 rounded-full shrink-0" style={{ background: a.score >= 85 ? '#10B981' : a.score >= 60 ? '#F59E0B' : '#EF4444' }} />
                        <div className="min-w-0 flex-1">
                          <p className="font-display font-bold t-small text-[#172554] truncate">{a.studentName || 'طالب'}</p>
                          <p className="text-[11px] text-[#64748B] truncate">
                            {a.title} · مستوى {a.levelName || '—'} · {shortDate(a.at || a.createdAt)}
                          </p>
                        </div>
                        <span className="shrink-0 text-[11px] font-extrabold text-[#4338CA] bg-[#EEF0FF] rounded-lg px-2 py-1">{a.score}</span>
                        <ChevronLeft size={16} className="text-[#94A3B8] shrink-0" />
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              <section className="anim-up rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft" style={{ animationDelay: '160ms' }}>
                {hasLevelData ? (
                  <Chart spec={levelChart} />
                ) : (
                  <div className="h-56 flex flex-col items-center justify-center text-center">
                    <BarChart3 size={26} className="text-[#C3CBDD]" />
                    <p className="t-small text-[#64748B] mt-2">لا توجد بيانات كافية للرسم بعد</p>
                  </div>
                )}
              </section>
            </div>

            <section className="mt-4 anim-up rounded-3xl bg-white border border-[#E9EDF9] shadow-soft overflow-hidden" style={{ animationDelay: '200ms' }}>
              <div className="p-5 pb-3 flex items-center justify-between">
                <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
                  <Users size={17} className="text-[#4338CA]" /> طلاب الفصل
                </h2>
                <span className="text-[11px] text-[#94A3B8]">{students.length} طالباً</span>
              </div>

              <div className="hidden md:block">
                <table className="w-full text-right">
                  <thead>
                    <tr className="text-[11px] text-[#94A3B8] bg-[#FAFBFE]">
                      <th className="font-semibold py-2.5 px-5">الطالب</th>
                      <th className="font-semibold py-2.5 px-3">المحاولات</th>
                      <th className="font-semibold py-2.5 px-3">متوسط الدقة</th>
                      <th className="font-semibold py-2.5 px-3">أفضل درجة</th>
                      <th className="font-semibold py-2.5 px-3">بانتظار المراجعة</th>
                      <th className="font-semibold py-2.5 px-3">آخر نشاط</th>
                      <th className="font-semibold py-2.5 px-5" />
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((s) => (
                      <tr key={s.id} className="border-t border-[#F1F4FD] hover:bg-[#FAFBFE] transition">
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-xl bg-[#EEF0FF] text-[#4338CA] flex items-center justify-center text-[11px] font-extrabold">
                              {String(s.name).slice(0, 2)}
                            </span>
                            <span className="font-bold t-small text-[#172554]">{s.name}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 t-small text-[#64748B]">{s.count}</td>
                        <td className="py-3 px-3">
                          <span
                            className="inline-block rounded-lg px-2 py-0.5 text-xs font-extrabold"
                            style={{
                              background: s.avg >= 85 ? '#ECFDF5' : s.avg >= 60 ? '#FFFBEB' : '#FEF2F2',
                              color: s.avg >= 85 ? '#047857' : s.avg >= 60 ? '#B45309' : '#B91C1C',
                            }}
                          >
                            {s.avg}
                          </span>
                        </td>
                        <td className="py-3 px-3 t-small text-[#64748B]">{s.best}</td>
                        <td className="py-3 px-3 t-small text-[#64748B]">{s.pending || '—'}</td>
                        <td className="py-3 px-3 text-[11px] text-[#94A3B8]">{shortDate(s.last)}</td>
                        <td className="py-3 px-5 text-left">
                          <Link to={`/teacher/students/${s.id}`} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4338CA]">
                            التفاصيل <ChevronLeft size={13} />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-[#F1F4FD]">
                {students.map((s) => (
                  <Link key={s.id} to={`/teacher/students/${s.id}`} className="flex items-center gap-3 p-4">
                    <span className="w-9 h-9 rounded-xl bg-[#EEF0FF] text-[#4338CA] flex items-center justify-center text-[11px] font-extrabold shrink-0">
                      {String(s.name).slice(0, 2)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold t-small text-[#172554] truncate">{s.name}</p>
                      <p className="text-[11px] text-[#64748B]">{s.count} محاولة · متوسط {s.avg}</p>
                    </div>
                    {s.pending > 0 && <span className="text-[10px] font-bold text-[#B45309] bg-[#FFFBEB] rounded-full px-2 py-0.5">{s.pending}</span>}
                    <ChevronLeft size={16} className="text-[#94A3B8]" />
                  </Link>
                ))}
              </div>
            </section>

            {needsHelp.length > 0 && (
              <section className="mt-4 anim-up rounded-3xl bg-[#FFF7ED] border border-[#FDE68A] p-5">
                <h2 className="font-display t-sub text-[#78350F] flex items-center gap-2">
                  <AlertCircle size={16} /> طلاب يحتاجون دعماً
                </h2>
                <p className="text-[11px] text-[#92400E] mt-1">متوسط دقتهم أقل من ٧٠ — يُنصح بمتابعة فردية.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {needsHelp.map((s) => (
                    <Link
                      key={s.id}
                      to={`/teacher/students/${s.id}`}
                      className="inline-flex items-center gap-2 rounded-full bg-white border border-[#FDE68A] px-3 py-1.5 text-[11px] font-bold text-[#92400E]"
                    >
                      <Sparkles size={12} /> {s.name} · {s.avg}
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <p className="mt-6 text-[11px] text-[#94A3B8] text-center leading-relaxed">
          كل محاولة يراها الطالب صاحبها ومعلم الفصل فقط. مراجعة المعلم واعتماده يُحدثان حالة التقرير عند الطالب.
        </p>
      </div>
    </div>
  )
}
