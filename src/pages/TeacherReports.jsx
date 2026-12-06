import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Search, Calendar, ChevronLeft, CheckCircle2, Clock, FileDown, Loader2 } from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import { shortDate } from '../components/AttemptCard'
import { downloadReportPdf } from '../reports'

export default function TeacherReports() {
  const { signedIn, isOwner } = useAuth()
  const { data: attempts, loading } = useLiveShared('attempts', {
    order: '-createdAt',
    enabled: Boolean(signedIn && isOwner),
  })
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('all') // all, published, draft
  const [downloadingId, setDownloadingId] = useState('')
  const [downloadErr, setDownloadErr] = useState('')

  const list = useMemo(() => attempts || [], [attempts])

  const filtered = useMemo(() => {
    return list.filter(a => {
      const q = search.toLowerCase()
      const matchText = (a.title || '').toLowerCase().includes(q) || (a.studentName || '').toLowerCase().includes(q)
      const matchStatus = filterStatus === 'all' || (filterStatus === 'published' ? a.status === 'published' : a.status !== 'published')
      return matchText && matchStatus
    })
  }, [list, search, filterStatus])

  return (
    <div className="h-full overflow-y-auto font-admin bg-[#F1F5F9] p-4 md:p-8">
      <div className="mx-auto w-full max-w-6xl">
        <header className="flex flex-wrap items-end justify-between gap-3 bg-white p-6 rounded-3xl shadow-sm border border-slate-200">
          <div>
            <p className="text-xs font-bold text-[#0D9488]">متابعة الأداء</p>
            <h1 className="text-2xl font-display font-extrabold text-[#0F172A] mt-1">التقارير والدرجات</h1>
            <p className="text-xs text-slate-500 mt-1">سجل كامل لجميع محاولات القراءة والتقارير المعتمدة لطلاب الفصل.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
              <FileText size={14} /> {list.length} تقريراً مسجلاً
            </span>
          </div>
        </header>

        <div className="mt-6 bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFilterStatus('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${filterStatus === 'all' ? 'bg-[#0F172A] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                الكل ({list.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterStatus('published')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${filterStatus === 'published' ? 'bg-[#0D9488] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                معتمدة من المعلم
              </button>
              <button
                type="button"
                onClick={() => setFilterStatus('draft')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${filterStatus === 'draft' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                آلي أولي
              </button>
            </div>
            <div className="relative">
              <Search size={15} className="absolute right-3 top-3 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="بحث باسم الطالب أو النص..."
                className="w-60 pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
              />
            </div>
          </div>

          {downloadErr && (
            <p role="alert" className="px-5 py-2.5 text-xs font-bold text-red-700 bg-red-50 border-b border-red-100">
              {downloadErr}
            </p>
          )}

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">جاري تحميل التقارير...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center">
              <FileText size={36} className="mx-auto text-slate-300" />
              <p className="text-sm font-bold text-slate-700 mt-2">لا توجد تقارير مطابقة</p>
              <p className="text-xs text-slate-500 mt-1">ستظهر محاولات الطلاب هنا فور إرسالها.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-[11px] font-bold text-slate-500 border-b border-slate-200">
                    <th className="py-3 px-5">الطالب</th>
                    <th className="py-3 px-4">النص</th>
                    <th className="py-3 px-4">المستوى</th>
                    <th className="py-3 px-4">الدرجة</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4">التاريخ</th>
                    <th className="py-3 px-5 text-left">مراجعة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {filtered.map(a => (
                    <tr key={a.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-5 font-bold text-[#0F172A]">{a.studentName || 'طالب'}</td>
                      <td className="py-3 px-4 font-medium">{a.title}</td>
                      <td className="py-3 px-4">
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                          {a.levelName || 'سهل'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-extrabold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">
                          {a.score != null ? a.score : '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {a.status === 'published' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <CheckCircle2 size={12} /> معتمد من المعلم
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <Clock size={12} /> آلي أولي
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Calendar size={13} />
                          {shortDate(a.at || a.createdAt)}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-left">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={downloadingId === a.id}
                            onClick={async () => {
                              setDownloadingId(a.id)
                              setDownloadErr('')
                              try {
                                await downloadReportPdf(a.id, {
                                  studentName: a.studentName,
                                  date: a.at || a.createdAt,
                                })
                              } catch (err) {
                                setDownloadErr(err?.message || 'تعذّر تصدير التقرير بصيغة PDF.')
                              } finally {
                                setDownloadingId('')
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0D9488] text-white text-xs font-bold hover:bg-[#0F766E] transition disabled:opacity-60"
                            title="تنزيل PDF"
                          >
                            {downloadingId === a.id ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />}
                            PDF
                          </button>
                          <Link
                            to={`/teacher/review/${a.id}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition"
                          >
                            مراجعة التقرير <ChevronLeft size={13} />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
