import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronRight, Plus, Save, Trash2, Pencil, Loader2, CheckCircle2, AlertCircle,
  Hash, BookPlus, Eye, EyeOff, ShieldCheck, Search,
} from 'lucide-react'
import { LEVELS, TOPICS, countWords, levelOf, validateText, diacriticRatio } from '../curriculum'
import { useTextLibrary, saveText, deleteText, setTextActive, countByLevel } from '../texts'
import { toUserErrorMessage } from '../lib/_errors'

const EMPTY = { id: '', prevLevel: '', title: '', text: '', level: 'easy', topic: 'المدرسة', tip: '' }

export default function TeacherTexts() {
  const { texts, loading } = useTextLibrary()
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')

  const words = countWords(form.text)
  const check = validateText({ text: form.text, level: form.level })
  const level = levelOf(form.level)
  const marks = Math.round(diacriticRatio(form.text) * 100)

  const shown = useMemo(() => {
    const q = query.trim()
    return texts.filter((t) => {
      if (filter !== 'all' && t.level !== filter) return false
      if (q && !`${t.title} ${t.text}`.includes(q)) return false
      return true
    })
  }, [texts, filter, query])

  const counts = useMemo(() => countByLevel(texts), [texts])

  function reset() {
    setForm(EMPTY)
    setMessage(null)
  }

  function edit(text) {
    setForm({
      id: text.id,
      prevLevel: text.level,
      title: text.title,
      text: text.text,
      level: text.level,
      topic: text.topic || 'المدرسة',
      tip: text.tip || '',
    })
    setMessage(null)
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function submit() {
    if (!check.ok) {
      setMessage({ kind: 'err', text: check.message })
      return
    }
    setBusy('save')
    setMessage(null)
    try {
      await saveText(form)
      setMessage({ kind: 'ok', text: form.id ? 'حُدّث النص وحُفظ في مستوى ' + level.name + '.' : 'أُضيف النص إلى مكتبة مستوى ' + level.name + '.' })
      setForm(EMPTY)
    } catch (err) {
      const text = err?.code === 'INVALID_TEXT'
        ? err.message
        : toUserErrorMessage(err, 'تعذّر حفظ النص. تحقّق من الحدود المطلوبة وحاول مرة أخرى.')
      setMessage({ kind: 'err', text })
    } finally {
      setBusy('')
    }
  }

  async function toggleActive(t) {
    setBusy(t.id)
    try {
      await setTextActive({ id: t.id, level: t.level, active: t.active === false })
    } catch (err) {
      setMessage({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر تغيير حالة النص.') })
    } finally {
      setBusy('')
    }
  }

  async function remove(t) {
    setBusy(t.id)
    try {
      await deleteText({ id: t.id, level: t.level })
      setConfirmId(null)
      if (form.id === t.id) setForm(EMPTY)
      setMessage({ kind: 'ok', text: 'حُذف النص من المكتبة.' })
    } catch (err) {
      setMessage({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر حذف النص.') })
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="h-full overflow-y-auto font-admin">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">

        <Link to="/teacher" className="inline-flex items-center gap-1.5 t-small font-bold text-[#64748B] hover:text-primary transition">
          <ChevronRight size={17} /> لوحة الفصل
        </Link>

        <header className="mt-3 anim-up flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-wide text-[#0D9488]">إدارة المحتوى</p>
            <h1 className="font-display t-title text-[#172554] mt-0.5">النصوص التعليمية</h1>
            <p className="t-small text-[#64748B] mt-1">
              أضف نصاً أو عدّله وصنّفه — يُرفض أي نص لا يوافق عدد كلماته حدود مستواه، في الواجهة وفي الخادم.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {LEVELS.map((lv) => (
              <span key={lv.id} className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: lv.soft, color: lv.color }}>
                {lv.name}: {counts[lv.id] || 0}
              </span>
            ))}
          </div>
        </header>

        {/* نموذج الإضافة/التعديل */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft anim-up" style={{ animationDelay: '50ms' }}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
              <BookPlus size={18} className="text-[#4338CA]" />
              {form.id ? 'تعديل نص' : 'إضافة نص جديد'}
            </h2>
            {form.id && (
              <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E7F6] px-3 py-1.5 text-[11px] font-bold text-[#64748B]">
                <Plus size={12} /> نص جديد
              </button>
            )}
          </div>

          <div className="grid lg:grid-cols-[1fr_1.3fr] gap-4">
            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-[#64748B]">العنوان</label>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="مثال: أُسْرَتِي"
                  className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 t-small text-[#172554] outline-none focus:border-primary/50 focus:bg-white transition select-text [-webkit-touch-callout:default]"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-[#64748B]">المستوى</label>
                <div className="mt-1 grid grid-cols-3 gap-1.5">
                  {LEVELS.map((lv) => (
                    <button
                      key={lv.id}
                      type="button"
                      onClick={() => setForm({ ...form, level: lv.id })}
                      className="rounded-xl border-2 px-2 py-2 text-[11px] font-bold transition"
                      style={{
                        borderColor: form.level === lv.id ? lv.color : '#E9EDF9',
                        background: form.level === lv.id ? lv.tint : '#fff',
                        color: form.level === lv.id ? lv.color : '#64748B',
                      }}
                    >
                      {lv.name}
                      <span className="block text-[9px] font-medium opacity-70">{lv.range}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-[#64748B]">الموضوع</label>
                  <select
                    value={form.topic}
                    onChange={(e) => setForm({ ...form, topic: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-2.5 py-2.5 t-small text-[#172554] outline-none focus:border-primary/50"
                  >
                    {TOPICS.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#64748B]">نصيحة النطق</label>
                  <input
                    value={form.tip}
                    onChange={(e) => setForm({ ...form, tip: e.target.value })}
                    placeholder="اختياري"
                    className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-2.5 py-2.5 t-small text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-[#64748B]">النص العربي (بالتشكيل الكامل)</label>
                <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: level.tint, color: level.color }}>
                  {level.name} · {level.range}
                </span>
              </div>
              <textarea
                value={form.text}
                onChange={(e) => setForm({ ...form, text: e.target.value })}
                rows={5}
                dir="rtl"
                placeholder="اكتب النص هنا مع التشكيل…"
                className="mt-1 w-full rounded-2xl border border-[#E2E7F6] bg-[#FAFBFE] px-3.5 py-3 font-reading text-[#172554] outline-none focus:border-primary/50 focus:bg-white transition resize-y select-text [-webkit-touch-callout:default]"
                style={{ fontSize: 'clamp(1.1rem, 2.2vw, 1.35rem)', lineHeight: 2 }}
              />

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold"
                  style={{
                    background: check.ok ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.10)',
                    color: check.ok ? '#047857' : '#B91C1C',
                  }}
                >
                  {check.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                  <Hash size={11} /> {words} كلمة
                  <span className="font-medium opacity-80">({level.min}–{level.max})</span>
                </span>

                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${marks >= 60 ? 'bg-[#ECFDF5] text-[#047857]' : 'bg-[#FFFBEB] text-[#B45309]'}`}>
                  التشكيل {marks}%
                </span>

                <button
                  type="button"
                  onClick={submit}
                  disabled={!check.ok || busy === 'save'}
                  className="tap-44 mr-auto inline-flex items-center gap-2 rounded-full bg-primary text-white px-5 py-2.5 t-small font-bold disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {busy === 'save' ? <Loader2 size={15} className="soft-spin" /> : <Save size={15} />}
                  {form.id ? 'حفظ التعديل' : 'نشر النص'}
                </button>
              </div>

              {!check.ok && form.text.trim() !== '' && (
                <p className="mt-2 text-[11px] font-bold text-[#B91C1C] flex items-center gap-1.5">
                  <AlertCircle size={12} /> {check.message}
                </p>
              )}

              {message && (
                <p className={`mt-2 text-[11px] font-bold flex items-center gap-1.5 ${message.kind === 'ok' ? 'text-[#047857]' : 'text-[#B91C1C]'}`}>
                  {message.kind === 'ok' ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />} {message.text}
                </p>
              )}

              <p className="mt-2 text-[10px] text-[#94A3B8] inline-flex items-start gap-1.5 leading-relaxed">
                <ShieldCheck size={12} className="mt-0.5 shrink-0" />
                حماية الخادم: مجموعات النصوص مقسومة على ثلاثة مستويات، ولكل مجموعة حدّ كلمات مفروض على الخادم (11 / 20 / 30)، ولا يكتب فيها إلا حساب المعلم.
              </p>
            </div>
          </div>
        </section>

        {/* القائمة */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] shadow-soft overflow-hidden anim-up" style={{ animationDelay: '110ms' }}>
          <div className="p-4 pb-3 flex flex-wrap items-center gap-2 justify-between">
            <h2 className="font-display t-section text-[#172554]">المكتبة ({texts.length})</h2>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[{ id: 'all', name: 'الكل', color: '#4338CA' }, ...LEVELS].map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  onClick={() => setFilter(lv.id)}
                  className="rounded-full px-2.5 py-1 text-[11px] font-bold transition"
                  style={{
                    background: filter === lv.id ? lv.color : '#F1F4FD',
                    color: filter === lv.id ? '#fff' : '#64748B',
                  }}
                >
                  {lv.name}
                </button>
              ))}
              <div className="relative">
                <Search size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="بحث…"
                  className="w-32 sm:w-44 rounded-full border border-[#E2E7F6] bg-[#FAFBFE] pr-7 pl-2.5 py-1.5 text-[11px] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className="p-4 space-y-2">
              {[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-2xl shimmer" />)}
            </div>
          ) : (
            <div className="divide-y divide-[#F1F4FD]">
              {shown.map((t) => {
                const lv = levelOf(t.level)
                const inactive = t.active === false
                return (
                  <div key={t.id} className={`p-3.5 flex items-start gap-3 ${inactive ? 'opacity-55' : ''}`}>
                    <span className="w-1.5 self-stretch rounded-full shrink-0" style={{ background: lv.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display font-bold t-small text-[#172554]">{t.title}</p>
                        <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: lv.soft, color: lv.color }}>
                          {lv.name}
                        </span>
                        <span className="rounded-full bg-[#F1F4FD] px-2 py-0.5 text-[10px] font-bold text-[#64748B] inline-flex items-center gap-1">
                          <Hash size={9} /> {countWords(t.text)} كلمة
                        </span>
                        {t.topic && <span className="text-[10px] text-[#94A3B8]">{t.topic}</span>}
                        {inactive && <span className="text-[10px] font-bold text-[#B45309]">مخفي</span>}
                      </div>
                      <p className="font-reading text-[#475569] mt-1 line-clamp-1" style={{ fontSize: '1rem' }}>{t.text}</p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => edit(t)}
                        className="tap-44 w-10 h-10 rounded-xl bg-[#EEF0FF] text-[#4338CA] flex items-center justify-center active:scale-95 transition"
                        aria-label="تعديل"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleActive(t)}
                        disabled={busy === t.id}
                        className="tap-44 w-10 h-10 rounded-xl bg-[#F1F5FF] text-[#0D9488] flex items-center justify-center active:scale-95 transition disabled:opacity-50"
                        aria-label={inactive ? 'إظهار' : 'إخفاء'}
                      >
                        {inactive ? <Eye size={15} /> : <EyeOff size={15} />}
                      </button>
                      {confirmId === t.id ? (
                        <button
                          type="button"
                          onClick={() => remove(t)}
                          disabled={busy === t.id}
                          className="tap-44 rounded-xl bg-[#EF4444] text-white px-2.5 py-2 text-[10px] font-bold disabled:opacity-60"
                        >
                          تأكيد الحذف
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmId(t.id)}
                          className="tap-44 w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center active:scale-95 transition"
                          aria-label="حذف"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}

              {shown.length === 0 && (
                <div className="p-10 text-center">
                  <p className="t-small text-[#64748B]">لا توجد نصوص بهذه التصفية.</p>
                </div>
              )}
            </div>
          )}
        </section>

        <p className="mt-5 text-[11px] text-[#94A3B8] text-center leading-relaxed">
          التعديل يحدّث النص نفسه، فلا تُفقد المحاولات السابقة المرتبطة به.
        </p>
      </div>
    </div>
  )
}
