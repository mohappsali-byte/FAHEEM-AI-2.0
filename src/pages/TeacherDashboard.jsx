import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Users, FileText, TrendingUp, Clock, ChevronLeft, BarChart3, ClipboardCheck,
  AlertCircle, CheckCircle2, Sparkles, BookPlus, Hash, UserPlus, UserCheck, ArrowUpRight, ShieldCheck,
} from 'lucide-react'
import { db } from '../lib/db'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import Chart from '../components/Chart'
import { shortDate } from '../components/AttemptCard'
import { groupByStudent } from '../attempts'
import { useTextLibrary, countByLevel } from '../texts'
import { LEVELS } from '../curriculum'
import { useTeacherProfile } from '../lib/teacherProfile'

export default function TeacherDashboard() {
  const { signedIn, isOwner } = useAuth()
  const canLoadTeacherData = Boolean(signedIn && isOwner)
  const { name: teacherName } = useTeacherProfile()
  const { data: attempts, loading } = useLiveShared('attempts', {
    order: '-createdAt',
    enabled: canLoadTeacherData,
  })
  const { texts } = useTextLibrary()
  const [stats, setStats] = useState(null)
  const [byLevel, setByLevel] = useState([])

  const list = attempts || []
  const newestId = list[0]?.id
  const newestCount = list.length
  const levelCounts = useMemo(() => countByLevel(texts), [texts])

  useEffect(() => {
    if (!canLoadTeacherData) {
      setStats(null)
      setByLevel([])
      return undefined
    }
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
  }, [canLoadTeacherData, newestId, newestCount])

  const { data: enrollments } = useLiveShared('enrollments', { enabled: canLoadTeacherData })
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
      series: [{ name: 'متوسط الدقة', data: ordered.map((o) => o.value), color: '#4F46E5' }],
      options: { title: 'متوسط دقة الفصل لكل مستوى', yMax: 100 },
    }
  }, [byLevel])

  const hasLevelData = byLevel.some((r) => (r.value || 0) > 0)
  const needsHelp = useMemo(() => students.filter((s) => s.avg < 70).slice(0, 4), [students])

  return (
    <div className="h-full overflow-y-auto font-admin bg-[#F8FAFC] p-3 sm:p-6 md:p-8">
      <div className="mx-auto w-full max-w-7xl pb-12">

        {/* ترحيب وواجهة المعلم الفاخرة */}
        <header className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#312E81] text-white p-6 sm:p-8 rounded-3xl shadow-xl relative overflow-hidden">
          <div className="absolute -left-10 -bottom-10 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 max-w-2xl min-w-0">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 text-xs font-bold mb-3">
              <ShieldCheck size={14} /> لوحة تحكم المعلم الاحترافية
            </div>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-display font-extrabold tracking-tight truncate">
              أهلاً بك، أ. {teacherName} 👋
            </h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-2 leading-relaxed">
              تتابع اليوم قراءات الطلاب، وتراجع التقارير الصوتية، وتدير الواجبات ومكتبة النصوص بكل كفاءة وسلاسة.
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap gap-2.5 w-full lg:w-auto">
            <Link
              to="/teacher/students"
              className="tap-44 flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] text-white px-4 py-3 text-xs font-bold hover:bg-[#0F766E] transition shadow-md whitespace-nowrap"
            >
              <UserPlus size={16} /> إدارة الطلاب
            </Link>
            <Link
              to="/teacher/assignments"
              className="tap-44 flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-2xl bg-[#4F46E5] text-white px-4 py-3 text-xs font-bold hover:bg-indigo-700 transition shadow-md whitespace-nowrap"
            >
              <ClipboardCheck size={16} /> الواجبات
            </Link>
            <Link
              to="/teacher/texts"
              className="tap-44 flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-2xl bg-white/10 backdrop-blur border border-white/20 text-white px-4 py-3 text-xs font-bold hover:bg-white/25 transition whitespace-nowrap"
            >
              <BookPlus size={16} /> النصوص
            </Link>
          </div>
        </header>

        {/* البطاقات الإحصائية الفاخرة */}
        <section className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-xs hover:shadow-md transition min-w-0">
            <div className="flex items-center justify-between">
              <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                <Users size={20} />
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">نشط</span>
            </div>
            <p className="text-xs font-bold text-slate-500 mt-3 sm:mt-4">طلاب الفصل</p>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-[#0F172A] mt-1">{students.length}</p>
            <p className="text-[11px] text-slate-400 mt-1 truncate">من لهم محاولات مسجلة</p>
          </div>

          <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-xs hover:shadow-md transition min-w-0">
            <div className="flex items-center justify-between">
              <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold">
                <FileText size={20} />
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">الإجمالي</span>
            </div>
            <p className="text-xs font-bold text-slate-500 mt-3 sm:mt-4">عدد المحاولات</p>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-[#0F172A] mt-1">{stats?.count ?? '—'}</p>
            <p className="text-[11px] text-slate-400 mt-1 truncate">جميع قراءات الفصل</p>
          </div>

          <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-xs hover:shadow-md transition min-w-0">
            <div className="flex items-center justify-between">
              <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                <TrendingUp size={20} />
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">معدل</span>
            </div>
            <p className="text-xs font-bold text-slate-500 mt-3 sm:mt-4">متوسط الدقة</p>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-[#0F172A] mt-1">
              {stats ? stats.avg : '—'} <span className="text-xs font-normal text-slate-400">/100</span>
            </p>
            <p className="text-[11px] text-slate-400 mt-1 truncate">تقييم الكلمات</p>
          </div>

          <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-xs hover:shadow-md transition min-w-0">
            <div className="flex items-center justify-between">
              <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                <Clock size={20} />
              </span>
              {stats?.pending > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 animate-pulse">معلق</span>
              )}
            </div>
            <p className="text-xs font-bold text-slate-500 mt-3 sm:mt-4">بانتظار المراجعة</p>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-[#0F172A] mt-1">{stats?.pending ?? '—'}</p>
            <p className="text-[11px] text-slate-400 mt-1 truncate">مسودات تحتاج اعتمادك</p>
          </div>
        </section>

        {waitingCount > 0 && (
          <Link
            to="/teacher/students"
            className="mt-6 flex items-center gap-3 sm:gap-4 rounded-3xl bg-amber-50/80 border border-amber-200 p-4 hover:border-amber-300 transition shadow-xs"
          >
            <span className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <UserCheck size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-xs sm:text-sm text-amber-900 truncate">طلبات انضمام جديدة تنتظر تحققك: {waitingCount}</p>
              <p className="text-[11px] text-amber-800/80 mt-0.5 truncate">طالب دخل بحسابه الشخصي ويريد الانضمام إلى فصلك.</p>
            </div>
            <ChevronLeft size={18} className="text-amber-700 shrink-0" />
          </Link>
        )}

        {/* مستويات المكتبة */}
        <section className="mt-6 grid sm:grid-cols-3 gap-4">
          {LEVELS.map((lv) => (
            <Link
              key={lv.id}
              to="/teacher/texts"
              className="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 flex items-center gap-4 hover:shadow-md hover:border-indigo-200 transition group"
            >
              <span className="w-2 h-10 rounded-full shrink-0" style={{ background: lv.color }} />
              <div className="min-w-0 flex-1">
                <p className="font-display font-bold text-sm text-[#0F172A] group-hover:text-indigo-600 transition">مستوى {lv.name}</p>
                <p className="text-xs text-slate-500 mt-0.5 inline-flex items-center gap-1 truncate">
                  <Hash size={11} /> {levelCounts[lv.id] || 0} نصاً · {lv.range}
                </p>
              </div>
              <ArrowUpRight size={16} className="text-slate-400 group-hover:text-indigo-600 transition shrink-0" />
            </Link>
          ))}
        </section>

        {loading ? (
          <div className="mt-6 grid lg:grid-cols-[1.4fr_1fr] gap-6">
            <div className="h-80 rounded-3xl bg-white border border-slate-200 p-6 animate-pulse" />
            <div className="h-80 rounded-3xl bg-white border border-slate-200 p-6 animate-pulse" />
          </div>
        ) : list.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-slate-300 bg-white p-8 sm:p-12 text-center shadow-xs">
            <span className="inline-flex w-16 h-16 items-center justify-center rounded-3xl bg-indigo-50 text-indigo-600">
              <ClipboardCheck size={30} />
            </span>
            <p className="font-display text-lg font-bold text-[#0F172A] mt-4">لا توجد محاولات من الطلاب بعد</p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
              أضف طلابك أولاً، وسلّم كل طالب رمز انضمامه. حين يقرأ الطالب نصاً، تظهر محاولته هنا مباشرة.
            </p>
            <div className="mt-6">
              <Link to="/teacher/students" className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-[#4F46E5] text-white px-6 py-3 text-xs font-bold shadow-md">
                <UserPlus size={16} /> إضافة طلاب الفصل
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-6 grid lg:grid-cols-[1.3fr_1fr] gap-6">
              {/* بانتظار المراجعة */}
              <section className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-xs">
                <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
                  <h2 className="font-display font-bold text-sm sm:text-base text-[#0F172A] flex items-center gap-2">
                    <Clock size={18} className="text-amber-500 shrink-0" /> بانتظار مراجعتك
                  </h2>
                  <span className="text-xs font-bold text-amber-800 bg-amber-50 px-2.5 py-1 rounded-full whitespace-nowrap">
                    {stats?.pending ?? 0} مسودة
                  </span>
                </div>

                {pendingList.length === 0 ? (
                  <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-4 text-center">
                    <p className="text-xs font-bold text-emerald-800 flex items-center justify-center gap-2">
                      <CheckCircle2 size={16} /> كل التقارير مراجعة ومعتمدة بنجاح!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingList.map((a) => (
                      <Link
                        key={a.id}
                        to={`/teacher/review/${a.id}`}
                        className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-3 hover:border-indigo-300 hover:bg-white transition group"
                      >
                        <span
                          className="w-2 h-10 rounded-full shrink-0"
                          style={{
                            background: a.score == null ? '#94A3B8' : a.score >= 85 ? '#10B981' : a.score >= 60 ? '#F59E0B' : '#EF4444',
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-display font-bold text-xs text-[#0F172A] truncate group-hover:text-indigo-600 transition">{a.studentName || 'طالب'}</p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {a.title} · مستوى {a.levelName || '—'} · {shortDate(a.at || a.createdAt)}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-extrabold text-indigo-700 bg-indigo-50 rounded-xl px-2 py-1">
                          {a.score != null ? a.score : '—'}
                        </span>
                        <ChevronLeft size={16} className="text-slate-400 shrink-0" />
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              {/* الرسم البياني */}
              <section className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-xs flex flex-col justify-center overflow-hidden">
                {hasLevelData ? (
                  <Chart spec={levelChart} />
                ) : (
                  <div className="h-64 flex flex-col items-center justify-center text-center">
                    <BarChart3 size={32} className="text-slate-300" />
                    <p className="text-xs text-slate-500 mt-2">لا توجد بيانات كافية للرسم بعد</p>
                  </div>
                )}
              </section>
            </div>

            {/* جداول الطلاب الفاخرة */}
            <section className="mt-6 bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
                <h2 className="font-display font-bold text-sm sm:text-base text-[#0F172A] flex items-center gap-2">
                  <Users size={18} className="text-indigo-600 shrink-0" /> كشف وتحليل طلاب الفصل
                </h2>
                <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">{students.length} طالباً</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse min-w-[650px]">
                  <thead>
                    <tr className="text-[11px] font-bold text-slate-500 bg-slate-50/80 border-b border-slate-200">
                      <th className="py-3.5 px-6">الطالب</th>
                      <th className="py-3.5 px-4">المحاولات</th>
                      <th className="py-3.5 px-4">متوسط الدقة</th>
                      <th className="py-3.5 px-4">أفضل درجة</th>
                      <th className="py-3.5 px-4">بانتظار المراجعة</th>
                      <th className="py-3.5 px-4">آخر نشاط</th>
                      <th className="py-3.5 px-6 text-left">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                    {students.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-9 h-9 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center text-xs font-extrabold shadow-xs shrink-0">
                              {String(s.name).slice(0, 2)}
                            </span>
                            <span className="font-bold text-[#0F172A] text-sm truncate">{s.name}</span>
                          </div>
                        </td>
                        <td className="py-4 px-4 font-medium text-slate-600">{s.count}</td>
                        <td className="py-4 px-4">
                          <span
                            className="inline-block rounded-xl px-3 py-1 text-xs font-extrabold shadow-2xs"
                            style={{
                              background: s.avg >= 85 ? '#ECFDF5' : s.avg >= 60 ? '#FFFBEB' : '#FEF2F2',
                              color: s.avg >= 85 ? '#047857' : s.avg >= 60 ? '#B45309' : '#B91C1C',
                            }}
                          >
                            {s.avg}%
                          </span>
                        </td>
                        <td className="py-4 px-4 font-bold text-slate-700">{s.best}%</td>
                        <td className="py-4 px-4 font-medium text-slate-600">{s.pending || '—'}</td>
                        <td className="py-4 px-4 text-slate-400 whitespace-nowrap">{shortDate(s.last)}</td>
                        <td className="py-4 px-6 text-left whitespace-nowrap">
                          <Link
                            to={`/teacher/students/${s.id}`}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition shadow-2xs"
                          >
                            الملف الشخصي <ChevronLeft size={14} />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* طلاب يحتاجون دعماً */}
            {needsHelp.length > 0 && (
              <section className="mt-6 rounded-3xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/80 p-5 sm:p-6 shadow-xs">
                <h2 className="font-display font-bold text-sm sm:text-base text-amber-900 flex items-center gap-2">
                  <AlertCircle size={18} className="text-amber-600 shrink-0" /> طلاب يحتاجون إلى متابعة ودعم خاص
                </h2>
                <p className="text-xs text-amber-800/80 mt-1">متوسط دقتهم أقل من ٧٠٪ — يُنصح بإسناد نصوص تناسب مستواهم وتقديم دعم فردي.</p>
                <div className="mt-4 flex flex-wrap gap-3">
                  {needsHelp.map((s) => (
                    <Link
                      key={s.id}
                      to={`/teacher/students/${s.id}`}
                      className="inline-flex items-center gap-2.5 rounded-2xl bg-white border border-amber-200 px-4 py-2.5 text-xs font-bold text-amber-900 shadow-xs hover:border-amber-400 transition"
                    >
                      <Sparkles size={14} className="text-amber-600" /> {s.name} · دقة {s.avg}%
                    </Link>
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
