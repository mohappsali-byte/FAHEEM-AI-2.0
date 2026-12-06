import { useMemo } from 'react'
import { TrendingUp, Award, Users, BarChart3, CheckCircle2 } from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import { groupByStudent } from '../attempts'
import { LEVELS } from '../curriculum'
import Chart from '../components/Chart'

export default function TeacherPerformance() {
  const { signedIn, isOwner } = useAuth()
  const { data: attempts } = useLiveShared('attempts', {
    order: '-createdAt',
    enabled: Boolean(signedIn && isOwner),
  })
  const list = attempts || []
  const students = useMemo(() => groupByStudent(list), [list])

  const avgScore = useMemo(() => {
    if (!list.length) return 0
    const sum = list.reduce((acc, a) => acc + (Number(a.score) || 0), 0)
    return Math.round(sum / list.length)
  }, [list])

  const topStudents = useMemo(() => [...students].sort((a, b) => b.avg - a.avg).slice(0, 5), [students])

  return (
    <div className="h-full overflow-y-auto font-admin bg-[#F1F5F9] p-4 md:p-8">
      <div className="mx-auto w-full max-w-6xl">
        <header className="flex flex-wrap items-end justify-between gap-3 bg-white p-6 rounded-3xl shadow-sm border border-slate-200">
          <div>
            <p className="text-xs font-bold text-[#0D9488]">متابعة الأداء</p>
            <h1 className="text-2xl font-display font-extrabold text-[#0F172A] mt-1">تحليلات وإحصاءات الفصل</h1>
            <p className="text-xs text-slate-500 mt-1">رؤى تحليلية حول دقة القراءة، ومستويات الطلاب، والتقدم المستمر.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-50 text-teal-700 text-xs font-bold">
              <TrendingUp size={14} /> متوسط دقة الفصل: {avgScore}%
            </span>
          </div>
        </header>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold mb-3">
              <Users size={20} />
            </div>
            <p className="text-xs font-bold text-slate-500">الطلاب النشطون</p>
            <p className="text-3xl font-display font-extrabold text-[#0F172A] mt-1">{students.length}</p>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold mb-3">
              <BarChart3 size={20} />
            </div>
            <p className="text-xs font-bold text-slate-500">إجمالي القراءات والمحاولات</p>
            <p className="text-3xl font-display font-extrabold text-[#0F172A] mt-1">{list.length}</p>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold mb-3">
              <Award size={20} />
            </div>
            <p className="text-xs font-bold text-slate-500">متوسط دقة الفصل</p>
            <p className="text-3xl font-display font-extrabold text-[#0F172A] mt-1">{avgScore} <span className="text-sm font-normal text-slate-400">/ 100</span></p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <h3 className="font-display font-bold text-[#0F172A] mb-4 flex items-center gap-2">
              <Award size={18} className="text-[#0D9488]" /> لوحة الشرف (أعلى الطلاب دقة)
            </h3>
            {topStudents.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">لا توجد بيانات كافية بعد.</p>
            ) : (
              <div className="space-y-3">
                {topStudents.map((s, idx) => (
                  <div key={s.id} className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-3">
                      <span className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold ${idx === 0 ? 'bg-amber-100 text-amber-700' : idx === 1 ? 'bg-slate-200 text-slate-700' : 'bg-orange-100 text-orange-700'}`}>
                        {idx + 1}
                      </span>
                      <div>
                        <p className="text-xs font-bold text-[#0F172A]">{s.name}</p>
                        <p className="text-[10px] text-slate-400">{s.count} محاولة قراءة</p>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-extrabold">
                      {s.avg}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <h3 className="font-display font-bold text-[#0F172A] mb-4 flex items-center gap-2">
              <CheckCircle2 size={18} className="text-[#4F46E5]" /> معايير مستويات القراءة
            </h3>
            <div className="space-y-3">
              {LEVELS.map(lv => (
                <div key={lv.id} className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="w-3 h-3 rounded-full" style={{ background: lv.color }} />
                    <div>
                      <p className="text-xs font-bold text-[#0F172A]">{lv.name}</p>
                      <p className="text-[10px] text-slate-400">{lv.range}</p>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-600">نشط في المنهج</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
