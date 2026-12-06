import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ChevronRight, FileText, TrendingUp, Trophy, Clock, ChevronLeft, BarChart3,
  ClipboardList, Send, Loader2, CheckCircle2, AlertCircle, Hash, Trash2,
} from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import Chart from '../components/Chart'
import StatCard from '../components/StatCard'
import { StatusBadge, shortDate } from '../components/AttemptCard'
import { avgOf, bestOf, statsByLevel } from '../attempts'
import { assignText, useAssignments, removeAssignment, isValidTargetStudentId } from '../assignments'
import { useTextLibrary } from '../texts'
import { LEVELS, levelOf, textsOfLevel } from '../curriculum'
import { toUserErrorMessage } from '../lib/_errors'

function dayKey(iso) {
  if (!iso) return ''
  return String(iso).slice(0, 10)
}

export default function TeacherStudent() {
  const { studentId } = useParams()
  const { signedIn, isOwner } = useAuth()
  const canLoadTeacherData = Boolean(signedIn && isOwner)
  const { data: attempts, loading } = useLiveShared('attempts', {
    order: '-createdAt',
    enabled: canLoadTeacherData,
  })
  const { texts } = useTextLibrary()
  const { assignments } = useAssignments(canLoadTeacherData ? studentId : null)

  const [level, setLevel] = useState('easy')
  const [textId, setTextId] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)

  const mine = useMemo(
    () => (attempts || []).filter((a) => a.studentId === studentId),
    [attempts, studentId]
  )
  const name = mine[0]?.studentName || assignments.find((a) => a.studentId === studentId)?.studentName || 'طالب'
  const mineAssignments = useMemo(
    () => assignments.filter((a) => a.studentId === studentId),
    [assignments, studentId]
  )

  const options = useMemo(() => textsOfLevel(texts, level), [texts, level])
  const levelStats = useMemo(() => statsByLevel(mine), [mine])

  const byDay = useMemo(() => {
    const map = new Map()
    for (const a of mine) {
      if (a.score === null || a.score === undefined || !Number.isFinite(Number(a.score))) continue
      const k = dayKey(a.at || a.createdAt)
      if (!k) continue
      const row = map.get(k) || { sum: 0, n: 0 }
      row.sum += Number(a.score)
      row.n += 1
      map.set(k, row)
    }
    return Array.from(map.entries())
      .sort((x, y) => x[0].localeCompare(y[0]))
      .slice(-14)
      .map(([k, v]) => ({ key: k, value: Math.round(v.sum / v.n) }))
  }, [mine])

  const trendChart = useMemo(() => ({
    kind: 'line',
    labels: byDay.map((d) => {
      const p = d.key.split('-')
      return `${Number(p[2])}/${Number(p[1])}`
    }),
    series: [{ name: 'الدقة', data: byDay.map((d) => d.value), color: '#4338CA' }],
    options: { title: 'تطور دقة الطالب', yMax: 100 },
  }), [byDay])

  async function submitAssign() {
    const text = texts.find((t) => t.id === textId)
    if (!text) {
      setMessage({ kind: 'err', text: 'اختر نصاً أولاً.' })
      return
    }
    if (!isValidTargetStudentId(studentId)) {
      setMessage({ kind: 'err', text: 'معرف حساب الطالب غير صالح لإسناد الواجب.' })
      return
    }
    setBusy('assign')
    setMessage(null)
    try {
      await assignText({ studentId, studentName: name, text, note })
      setMessage({ kind: 'ok', text: `أُسند «${text.title}» إلى ${name}. يظهر في واجهته مباشرة.` })
      setNote('')
      setTextId('')
    } catch (err) {
      setMessage({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر إسناد النص. حاول مرة أخرى.') })
    } finally {
      setBusy('')
    }
  }

  async function unassign(id) {
    setBusy(id)
    try {
      await removeAssignment(id)
      setMessage({ kind: 'ok', text: 'أُلغي الإسناد.' })
    } catch (err) {
      setMessage({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر إلغاء الإسناد.') })
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="h-full overflow-y-auto font-admin">
      <div className="mx-auto w-full max-w-5xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">
        <Link to="/teacher" className="inline-flex items-center gap-1.5 t-small font-bold text-[#64748B] hover:text-primary transition">
          <ChevronRight size={17} /> لوحة الفصل
        </Link>

        {loading ? (
          <div className="mt-4 h-40 rounded-3xl shimmer" />
        ) : (
          <>
            <header className="mt-3 anim-up flex items-center gap-3">
              <span className="w-14 h-14 rounded-2xl text-white font-display font-extrabold text-lg flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(140deg,#4338CA,#14B8A6)' }}>
                {String(name).slice(0, 2)}
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#0D9488]">ملف الطالب</p>
                <h1 className="font-display t-title text-[#172554] truncate">{name}</h1>
                <p className="text-[11px] text-[#94A3B8]">
                  {mine.length ? `آخر نشاط: ${shortDate(mine[0]?.at || mine[0]?.createdAt)}` : 'لا توجد محاولات بعد'}
                </p>
              </div>
            </header>

            <section className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3 anim-up" style={{ animationDelay: '60ms' }}>
              <StatCard label="المحاولات" value={mine.length} icon={FileText} tone="primary" />
              <StatCard label="متوسط الدقة" value={mine.length ? avgOf(mine) : '—'} suffix={mine.length ? '/100' : ''} icon={TrendingUp} tone="teal" />
              <StatCard label="أفضل درجة" value={mine.length ? bestOf(mine) : '—'} suffix={mine.length ? '/100' : ''} icon={Trophy} tone="gold" />
              <StatCard label="بانتظار المراجعة" value={mine.filter((a) => a.status !== 'published').length} icon={Clock} tone="green" />
            </section>

            {/* أداء المستويات */}
            <section className="mt-3 grid sm:grid-cols-3 gap-2 anim-up" style={{ animationDelay: '90ms' }}>
              {LEVELS.map((lv) => {
                const s = levelStats[lv.id]
                return (
                  <div key={lv.id} className="rounded-2xl bg-white border border-[#E9EDF9] p-3 flex items-center gap-3">
                    <span className="w-1.5 h-9 rounded-full" style={{ background: lv.color }} />
                    <div className="min-w-0 flex-1">
                      <p className="font-display font-bold t-small text-[#172554]">مستوى {lv.name}</p>
                      <p className="text-[11px] text-[#64748B]">
                        {s ? `${s.count} محاولة · متوسط ${s.avg}` : 'لا محاولات'}
                      </p>
                    </div>
                    {s && <span className="text-[11px] font-extrabold rounded-lg px-2 py-1" style={{ background: lv.soft, color: lv.color }}>{s.best}</span>}
                  </div>
                )
              })}
            </section>

            <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft anim-up" style={{ animationDelay: '110ms' }}>
              {byDay.length > 1 ? (
                <Chart spec={trendChart} />
              ) : (
                <div className="h-40 flex flex-col items-center justify-center text-center">
                  <BarChart3 size={24} className="text-[#C3CBDD]" />
                  <p className="t-small text-[#64748B] mt-2">لا توجد محاولات في أيام مختلفة لرسم التطور بعد</p>
                </div>
              )}
            </section>

            {/* إسناد نص */}
            <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '130ms' }}>
              <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
                <ClipboardList size={17} className="text-[#4338CA]" /> إسناد نص للطالب
              </h2>
              <p className="text-[11px] text-[#64748B] mt-1">اختر المستوى ثم النص — يظهر الإسناد في واجهة الطالب فوراً.</p>

              <div className="mt-3 grid sm:grid-cols-[auto_1fr_auto] gap-2 items-start">
                <div className="flex gap-1.5">
                  {LEVELS.map((lv) => (
                    <button
                      key={lv.id}
                      type="button"
                      onClick={() => { setLevel(lv.id); setTextId('') }}
                      className="rounded-xl border-2 px-2.5 py-2 text-[11px] font-bold transition"
                      style={{
                        borderColor: level === lv.id ? lv.color : '#E9EDF9',
                        background: level === lv.id ? lv.tint : '#fff',
                        color: level === lv.id ? lv.color : '#64748B',
                      }}
                    >
                      {lv.name}
                    </button>
                  ))}
                </div>

                <select
                  value={textId}
                  onChange={(e) => setTextId(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 t-small text-[#172554] outline-none focus:border-primary/50"
                >
                  <option value="">— اختر نصاً من مستوى {levelOf(level).name} —</option>
                  {options.map((t) => (
                    <option key={t.id} value={t.id}>{t.title} ({t.words} كلمة)</option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={submitAssign}
                  disabled={busy === 'assign' || !textId}
                  className="tap-44 inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-white px-4 py-2.5 t-small font-bold disabled:opacity-45"
                >
                  {busy === 'assign' ? <Loader2 size={15} className="soft-spin" /> : <Send size={15} />} إسناد
                </button>
              </div>

              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="ملاحظة للطالب (اختياري)…"
                className="mt-2 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 t-small text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
              />

              {message && (
                <p className={`mt-2 text-[11px] font-bold flex items-center gap-1.5 ${message.kind === 'ok' ? 'text-[#047857]' : 'text-[#B91C1C]'}`}>
                  {message.kind === 'ok' ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />} {message.text}
                </p>
              )}

              {mineAssignments.length > 0 && (
                <div className="mt-3 pt-3 border-t border-[#EEF1FA] space-y-1.5">
                  <p className="text-[11px] font-bold text-[#64748B]">إسنادات قائمة ({mineAssignments.length})</p>
                  {mineAssignments.slice(0, 6).map((a) => {
                    const lv = levelOf(a.level)
                    return (
                      <div key={a.id} className="flex items-center gap-2 rounded-xl bg-[#FAFBFE] border border-[#EEF1FA] px-3 py-2">
                        <span className="w-1.5 h-6 rounded-full" style={{ background: lv.color }} />
                        <p className="font-bold text-[11px] text-[#172554] min-w-0 flex-1 truncate">
                          {a.title} <span className="font-medium text-[#94A3B8]">· مستوى {lv.name}</span>
                          {a.note && <span className="font-medium text-[#64748B]"> — {a.note}</span>}
                        </p>
                        <span className="text-[10px] text-[#94A3B8] inline-flex items-center gap-1"><Hash size={9} />{a.words || 0}</span>
                        <button
                          type="button"
                          onClick={() => unassign(a.id)}
                          disabled={busy === a.id}
                          className="w-8 h-8 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center disabled:opacity-50"
                          aria-label="إلغاء الإسناد"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            <section className="mt-4 anim-up" style={{ animationDelay: '150ms' }}>
              <h2 className="font-display t-section text-[#172554] mb-3">محاولات الطالب</h2>
              {mine.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-[#D9DFF0] bg-white/60 p-8 text-center">
                  <p className="t-small text-[#64748B]">لم يقرأ هذا الطالب نصاً بعد. أسنِد إليه نصاً من الأعلى.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {mine.map((a) => (
                    <Link
                      key={a.id}
                      to={`/teacher/review/${a.id}`}
                      className="flex items-center gap-3 rounded-2xl bg-white border border-[#E9EDF9] p-3.5 hover:border-primary/30 hover:shadow-soft transition"
                    >
                      <span
                        className="w-1.5 h-10 rounded-full shrink-0"
                        style={{
                          background: a.score == null ? '#94A3B8' : a.score >= 85 ? '#10B981' : a.score >= 60 ? '#F59E0B' : '#EF4444',
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-bold t-small text-[#172554] truncate">{a.title || a.target}</p>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="text-[11px] text-[#64748B]">مستوى {a.levelName || '—'}</span>
                          <span className="text-[11px] text-[#94A3B8]">· {shortDate(a.at || a.createdAt)}</span>
                          <StatusBadge status={a.status} />
                          {a.mode === 'practice' && (
                            <span className="text-[10px] font-bold text-[#4338CA] bg-[#EEF0FF] rounded-full px-2 py-0.5">تدريب</span>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-extrabold text-[#4338CA] bg-[#EEF0FF] rounded-lg px-2 py-1">
                        {a.score != null ? a.score : '—'}
                      </span>
                      <ChevronLeft size={16} className="text-[#94A3B8] shrink-0" />
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
