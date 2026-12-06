import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  FileText, FileDown, Eye, Search, CheckCircle2, Clock,
  ArrowRight, LogIn, ShieldAlert, TrendingUp, TrendingDown, Loader2, Mic,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import {
  downloadReportPdf,
  formatReportDateTime,
  getReportById,
  listReports,
  reportStatusMeta,
} from '../reports'
import AcademicReadingReport from '../components/AcademicReadingReport'
import Chart from '../components/Chart'
import { FaheemGuide } from '../components/FaheemMascot'

export default function StudentReports() {
  const { reportId } = useParams()
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const canLoadStudentReports = signedIn && !isTeacher

  // Detail view state when :reportId is present
  const [detail, setDetail] = useState(null)
  const [history, setHistory] = useState([])
  const [detailLoading, setDetailLoading] = useState(Boolean(reportId))
  const [detailError, setDetailError] = useState(null) // { status, message }

  // Registry list state
  const [reports, setReports] = useState([])
  const [summary, setSummary] = useState(null)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [modeFilter, setModeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [levelFilter, setLevelFilter] = useState('all')
  const [sortOrder, setSortOrder] = useState('newest')
  const [search, setSearch] = useState('')
  const [downloadingId, setDownloadingId] = useState('')
  const [downloadErr, setDownloadErr] = useState('')

  const fetchList = useCallback(async () => {
    if (!canLoadStudentReports) {
      setReports([])
      setSummary(null)
      setListLoading(false)
      return
    }
    setListError('')
    try {
      const data = await listReports({ sort: sortOrder })
      setReports(Array.isArray(data.reports) ? data.reports : [])
      setSummary(data.summary || null)
    } catch (err) {
      setListError(err?.message || 'تعذّر تحميل سجل التقارير حالياً.')
    } finally {
      setListLoading(false)
    }
  }, [canLoadStudentReports, sortOrder])

  useEffect(() => {
    if (reportId) return undefined
    setListLoading(true)
    fetchList()
    const onRefresh = () => fetchList()
    window.addEventListener('faheem:reports-updated', onRefresh)
    return () => window.removeEventListener('faheem:reports-updated', onRefresh)
  }, [reportId, fetchList])

  useEffect(() => {
    if (!reportId || !canLoadStudentReports) {
      setDetail(null)
      setHistory([])
      setDetailError(null)
      setDetailLoading(false)
      return undefined
    }
    let alive = true
    setDetailLoading(true)
    setDetailError(null)
    getReportById(reportId)
      .then((data) => {
        if (!alive) return
        setDetail(data.report || null)
        setHistory(Array.isArray(data.history) ? data.history : [])
      })
      .catch((err) => {
        if (!alive) return
        setDetail(null)
        setDetailError({
          status: err?.status || 500,
          message:
            err?.status === 403
              ? 'غير مصرح لك بعرض هذا التقرير لأنّه يخص حساباً آخر.'
              : err?.status === 404
                ? 'لم نجد هذا التقرير في قاعدة البيانات.'
                : err?.message || 'تعذّر تحميل تفاصيل التقرير.',
        })
      })
      .finally(() => {
        if (alive) setDetailLoading(false)
      })
    return () => { alive = false }
  }, [reportId, canLoadStudentReports])

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (reports || []).filter((r) => {
      if (modeFilter !== 'all' && r.mode !== modeFilter) return false
      if (statusFilter === 'published' && !r.isTeacherApproved) return false
      if (statusFilter === 'draft' && r.isTeacherApproved) return false
      if (levelFilter !== 'all' && r.level !== levelFilter) return false
      if (q) {
        const hay = `${r.title || ''} ${r.reportNumber || ''} ${r.levelName || ''} ${r.grade || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [reports, modeFilter, statusFilter, levelFilter, search])

  const trendChart = useMemo(() => {
    const scored = [...(reports || [])]
      .filter((r) => r.score !== null && r.score !== undefined && Number.isFinite(Number(r.score)))
      .sort((a, b) => String(a.createdAt || a.at).localeCompare(String(b.createdAt || b.at)))
      .slice(-10)
    if (scored.length < 2) return null
    return {
      kind: 'line',
      labels: scored.map((r, i) => `${i + 1}. ${(r.title || '').slice(0, 10)}`),
      series: [{ name: 'الدرجة %', data: scored.map((r) => Math.round(Number(r.score))), color: '#4F46E5' }],
      options: { title: 'تطوّر درجاتك عبر التقارير المحفوظة', yMax: 100 },
    }
  }, [reports])

  async function handleCardPdf(report) {
    setDownloadingId(report.id)
    setDownloadErr('')
    try {
      await downloadReportPdf(report.id, {
        studentName: report.studentName,
        date: report.at || report.createdAt,
      })
    } catch (err) {
      setDownloadErr(err?.message || 'تعذّر تنزيل ملف PDF.')
    } finally {
      setDownloadingId('')
    }
  }

  if (!signedIn) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 md:px-8 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12">
          <FaheemGuide
            mood="waving"
            title="تقاريري الدائمة"
            message="سجّل الدخول بحسابك لتصل إلى جميع تقارير تقييم القراءة الجهرية وتصدّرها بصيغة PDF في أي وقت."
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
            title="معاينة صفحة تقارير الطالب (للقراءة فقط)"
            message="تقارير التدريب الذاتي خاصة بالطالب فقط، بينما تقارير الواجبات الرسمية متاحة من لوحة المعلم."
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

  // Detail View (/student/reports/:reportId)
  if (reportId) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/student/reports"
              className="tap-44 inline-flex items-center gap-1.5 text-sm font-bold text-[#4338E8] hover:underline"
            >
              <ArrowRight size={17} /> العودة إلى تقاريري
            </Link>
          </div>

          {detailLoading ? (
            <div className="space-y-4">
              <div className="h-44 rounded-3xl shimmer" />
              <div className="h-64 rounded-3xl shimmer" />
            </div>
          ) : detailError ? (
            <div className="student-card rounded-3xl p-8 text-center space-y-3 border border-red-200 bg-red-50/40">
              <ShieldAlert size={36} className="mx-auto text-[#DC2626]" />
              <h1 className="font-display text-xl font-extrabold text-[#1E293B]">
                {detailError.status === 403 ? 'الوصول غير مصرح به' : 'تعذّر عرض التقرير'}
              </h1>
              <p className="text-sm text-[#475569]">{detailError.message}</p>
              <Link
                to="/student/reports"
                className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold"
              >
                العودة إلى قائمة تقاريري
              </Link>
            </div>
          ) : (
            <AcademicReadingReport report={detail} history={history} />
          )}
        </div>
      </div>
    )
  }

  // Registry View (/student/reports)
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5">
        <header className="anim-up flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display t-title text-[#1E293B]">تقاريري</h1>
            <p className="t-small text-[#475569] mt-1">
              السجل الدائم لجميع تقارير تقييم القراءة الجهرية في التدريب الذاتي والواجبات المدرسية.
            </p>
          </div>
          <Link
            to="/student/texts"
            className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold whitespace-nowrap"
          >
            <Mic size={16} /> قراءة جديدة
          </Link>
        </header>

        {/* بطاقات ملخص التقارير */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="student-card rounded-3xl p-4">
            <p className="text-xs font-bold text-[#475569]">إجمالي التقارير</p>
            <p className="font-display text-2xl font-extrabold text-[#1E293B] mt-1 tabular-nums">
              {summary?.total ?? reports.length}
            </p>
          </div>
          <div className="student-card rounded-3xl p-4">
            <p className="text-xs font-bold text-[#475569]">متوسط الدرجة</p>
            <p className="font-display text-2xl font-extrabold text-[#4338E8] mt-1 tabular-nums">
              {summary?.avgScore != null ? `${summary.avgScore}%` : '—'}
            </p>
          </div>
          <div className="student-card rounded-3xl p-4">
            <p className="text-xs font-bold text-[#475569]">أفضل درجة</p>
            <p className="font-display text-2xl font-extrabold text-[#16A34A] mt-1 tabular-nums">
              {summary?.bestScore != null ? `${summary.bestScore}%` : '—'}
            </p>
          </div>
          <div className="student-card rounded-3xl p-4">
            <p className="text-xs font-bold text-[#475569]">تقارير معتمدة من المعلم</p>
            <p className="font-display text-2xl font-extrabold text-[#0D9488] mt-1 tabular-nums">
              {summary?.approvedCount ?? 0}
            </p>
          </div>
        </section>

        {trendChart && (
          <section className="student-card rounded-3xl p-4 md:p-5">
            <Chart spec={trendChart} />
          </section>
        )}

        {/* أدوات البحث والفرز والفلترة */}
        <section className="student-card rounded-3xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'all', label: 'الكل' },
                { key: 'practice', label: 'تدريب ذاتي' },
                { key: 'test', label: 'واجب مدرسي' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setModeFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    modeFilter === tab.key
                      ? 'bg-[#4338E8] text-white'
                      : 'bg-[#F8F7FF] text-[#475569] hover:bg-[#EEF0FF]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}

              <span className="text-[#CBD5E1] px-1">|</span>

              {[
                { key: 'all', label: 'كل الحالات' },
                { key: 'published', label: 'معتمد من المعلم' },
                { key: 'draft', label: 'آلي أولي' },
              ].map((st) => (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setStatusFilter(st.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    statusFilter === st.key
                      ? 'bg-[#0D9488] text-white'
                      : 'bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                aria-label="تصفية حسب المستوى"
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-bold text-[#1E293B]"
              >
                <option value="all">كل المستويات</option>
                <option value="easy">سهل</option>
                <option value="medium">متوسط</option>
                <option value="hard">صعب</option>
              </select>

              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                aria-label="ترتيب التقارير"
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-bold text-[#1E293B]"
              >
                <option value="newest">الأحدث أولاً</option>
                <option value="oldest">الأقدم أولاً</option>
              </select>

              <div className="relative">
                <Search size={14} className="absolute right-3 top-2.5 text-[#94A3B8]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث بعنوان النص أو الرقم…"
                  className="w-48 sm:w-56 pr-8 pl-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#0F172A] outline-none focus:border-[#635BFF]"
                />
              </div>
            </div>
          </div>

          {downloadErr && (
            <p role="alert" className="text-xs font-bold text-[#DC2626]">{downloadErr}</p>
          )}
          {listError && (
            <p role="alert" className="text-xs font-bold text-[#DC2626]">{listError}</p>
          )}
        </section>

        {/* قائمة بطاقات التقارير */}
        {listLoading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="h-36 rounded-3xl shimmer" />
            <div className="h-36 rounded-3xl shimmer" />
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="student-card rounded-3xl p-10 text-center space-y-3">
            <FileText size={38} className="mx-auto text-[#94A3B8]" />
            <h2 className="font-display text-lg font-extrabold text-[#1E293B]">
              {reports.length === 0 ? 'لا توجد تقارير محفوظة بعد' : 'لا توجد تقارير تطابق البحث أو التصفية'}
            </h2>
            <p className="text-sm text-[#475569]">
              {reports.length === 0
                ? 'سيُحفظ تقرير القراءة الجهرية تلقائياً فور إكمال أي تدريب ذاتي أو واجب مدرسي.'
                : 'جرّب تغيير عوامل التصفية أو البحث بكلمة أخرى.'}
            </p>
            {reports.length === 0 && (
              <Link
                to="/student/texts"
                className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-6 py-3 text-sm font-bold"
              >
                ابدأ القراءة الآن
              </Link>
            )}
          </div>
        ) : (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {filteredReports.map((r) => {
              const meta = reportStatusMeta(r)
              const busy = downloadingId === r.id
              return (
                <article
                  key={r.id}
                  className="student-card rounded-3xl p-4 md:p-5 flex flex-col justify-between gap-4 border border-[#E6E3FF] hover:border-[#635BFF]/50 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${meta.modeClass}`}>
                          {meta.modeLabel}
                        </span>
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${meta.badgeClass}`}>
                          {meta.approved ? <CheckCircle2 size={11} /> : <Clock size={11} />}
                          {meta.statusLabel}
                        </span>
                        <span className="text-[11px] font-bold text-[#64748B]" dir="ltr">
                          {r.reportNumber}
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-extrabold text-[#1E293B] truncate">
                        {r.title}
                      </h3>

                      <p className="text-xs text-[#475569] flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{formatReportDateTime(r.at || r.createdAt)}</span>
                        <span>·</span>
                        <span>المستوى: {r.levelName || 'سهل'}</span>
                        {r.grade ? (
                          <>
                            <span>·</span>
                            <span>{r.grade}</span>
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="shrink-0 flex flex-col items-center">
                      <div
                        className={`w-14 h-14 rounded-2xl flex items-center justify-center font-display text-xl font-black tabular-nums ${
                          r.score == null
                            ? 'bg-slate-100 text-slate-500'
                            : r.score >= 85
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.score >= 65
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {r.score != null ? `${r.score}%` : '—'}
                      </div>
                      {r.deltaScore != null && r.deltaScore !== 0 && (
                        <span
                          className={`mt-1 inline-flex items-center gap-0.5 text-[10px] font-extrabold ${
                            r.deltaScore > 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {r.deltaScore > 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                          {r.deltaScore > 0 ? `+${r.deltaScore}` : r.deltaScore}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#F1F5F9]">
                    <div className="text-[11px] font-bold text-[#64748B] flex flex-wrap gap-2">
                      <span>دقة الكلمات: {r.subScores?.wordAccuracy != null ? `${r.subScores.wordAccuracy}%` : '—'}</span>
                      <span>·</span>
                      <span>السرعة: {r.wcpm != null ? `${r.wcpm} كلمة/د` : '—'}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        to={`/student/reports/${r.id}`}
                        className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-[#EEF0FF] text-[#4338E8] px-3.5 py-2 text-xs font-extrabold hover:bg-[#E0E7FF] transition"
                      >
                        <Eye size={14} /> عرض التقرير
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleCardPdf(r)}
                        disabled={busy}
                        className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] text-white px-3.5 py-2 text-xs font-extrabold hover:bg-[#0F766E] transition disabled:opacity-60"
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
                        <span>تنزيل PDF</span>
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </section>
        )}
      </div>
    </div>
  )
}
