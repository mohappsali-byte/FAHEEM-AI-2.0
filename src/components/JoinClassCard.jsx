import { useState } from 'react'
import {
  KeyRound, UserCheck, Loader2, CheckCircle2, Clock, AlertCircle,
  Send, ShieldCheck, X, ListChecks,
} from 'lucide-react'
import { GRADES, requestJoinClass, joinClass, cancelRequest } from '../students'

/**
 * بطاقة الانضمام إلى فصل المعلم.
 * المسار الأساسي: الطالب يدخل بحسابه الشخصي، يرسل طلبه، ثم يتحقق المعلم
 * ويرسل له الرمز. والمسار البديل: لديه رمز جاهز فيدخله مباشرة.
 */
export default function JoinClassCard({ enrollment, user, defaultName = '', onDone }) {
  const [tab, setTab] = useState('request')
  const [name, setName] = useState(enrollment?.studentName || defaultName || '')
  const [grade, setGrade] = useState(enrollment?.studentGrade || GRADES[0])
  const [phone, setPhone] = useState(enrollment?.phone || '')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)

  async function sendRequest(event) {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) {
      setMsg({ kind: 'err', text: 'اكتب اسمك كما هو في الصف.' })
      return
    }
    setBusy('request')
    setMsg(null)
    try {
      await requestJoinClass({ name, grade, phone })
      setMsg({ kind: 'ok', text: 'وصل طلبك إلى معلمك ✓ سيُرسل لك الرمز بعد التحقق.' })
      onDone?.()
    } catch (err) {
      setMsg({ kind: 'err', text: err?.say || err?.message || 'تعذّر إرسال الطلب. حاول مرة أخرى.' })
    } finally {
      setBusy('')
    }
  }

  async function sendCode(event) {
    event.preventDefault()
    if (busy) return
    setBusy('code')
    setMsg(null)
    try {
      const res = await joinClass(code)
      setCode('')
      setMsg(
        res.status === 'linked'
          ? { kind: 'ok', text: 'تم الانضمام إلى فصل معلمك ✓' }
          : { kind: 'info', text: 'أُرسل رمزك إلى معلمك للتحقق منه، وسيُفعّل بعد تأكيده.' }
      )
      onDone?.()
    } catch (err) {
      setMsg({ kind: 'err', text: err?.say || err?.message || 'تعذّر الانضمام. حاول مرة أخرى.' })
    } finally {
      setBusy('')
    }
  }

  async function cancel() {
    if (!enrollment?.id || busy) return
    setBusy('cancel')
    try {
      await cancelRequest(enrollment.id)
      setMsg({ kind: 'info', text: 'أُلغي الطلب. يمكنك إرسال طلب جديد في أي وقت.' })
      onDone?.()
    } catch {
      setMsg({ kind: 'err', text: 'تعذّر إلغاء الطلب. حاول مرة أخرى.' })
    } finally {
      setBusy('')
    }
  }

  // منضمّ
  if (enrollment?.status === 'linked') {
    return (
      <section className="mt-4 anim-up rounded-3xl bg-[#ECFDF5] border border-[#A7F3D0] p-4 flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#10B981] text-white flex items-center justify-center shrink-0">
          <UserCheck size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display font-bold t-small text-[#047857]">أنت في فصل معلمك ✓</p>
          <p className="text-[11px] text-[#047857]/80 mt-0.5 leading-relaxed">
            تقاريرك تصل إلى معلمك ليراجعها ويعتمدها.
            {enrollment.studentGrade ? ` · ${enrollment.studentGrade}` : ''}
          </p>
        </div>
      </section>
    )
  }

  // طلب بانتظار التحقق
  if (enrollment?.status === 'requested') {
    return (
      <section className="mt-4 anim-up rounded-3xl bg-[#FFFBEB] border border-[#FDE68A] p-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
            <Clock size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display font-bold t-small text-[#92400E]">طلبك وصل إلى معلمك</p>
            <p className="text-[11px] text-[#92400E]/85 mt-1 leading-relaxed">
              سيتحقق معلمك من اسمك، ثم يرسل لك رمز الانضمام. تُحفظ محاولاتك الآن باسم حسابك،
              وستظهر في ملفك عند معلمك بعد التحقق.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {enrollment.studentGrade && (
                <span className="rounded-full bg-white border border-[#FDE68A] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
                  {enrollment.studentGrade}
                </span>
              )}
              <span className="rounded-full bg-white border border-[#FDE68A] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
                {enrollment.studentName}
              </span>
              <button
                type="button"
                onClick={cancel}
                disabled={!!busy}
                className="tap-44 inline-flex items-center gap-1 rounded-full bg-white border border-[#FCA5A5] px-3 py-1 text-[10px] font-bold text-[#B91C1C] disabled:opacity-50"
              >
                {busy === 'cancel' ? <Loader2 size={11} className="soft-spin" /> : <X size={11} />} إلغاء الطلب
              </button>
            </div>
          </div>
        </div>
      </section>
    )
  }

  // لديه رمز لكنه لم يُتحقق منه آلياً
  if (enrollment?.status === 'pending') {
    return (
      <section className="mt-4 anim-up rounded-3xl bg-[#FFFBEB] border border-[#FDE68A] p-4 flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
          <ShieldCheck size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display font-bold t-small text-[#92400E]">رمزك بانتظار تأكيد معلمك</p>
          <p className="text-[11px] text-[#92400E]/85 mt-1 leading-relaxed">
            وصل الرمز الذي أدخلته إلى معلمك ليعتمده. إن كان الرمز غير صحيح فسيطلب منك معلمك الرمز الصحيح.
          </p>
          <button
            type="button"
            onClick={cancel}
            disabled={!!busy}
            className="tap-44 mt-2 inline-flex items-center gap-1 rounded-full bg-white border border-[#FCA5A5] px-3 py-1 text-[10px] font-bold text-[#B91C1C] disabled:opacity-50"
          >
            {busy === 'cancel' ? <Loader2 size={11} className="soft-spin" /> : <X size={11} />} إلغاء والمحاولة برمز آخر
          </button>
        </div>
      </section>
    )
  }

  // لا انضمام بعد
  return (
    <section className="mt-4 anim-up rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#EEF0FF] text-[#4338CA] flex items-center justify-center shrink-0">
          <KeyRound size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display t-section text-[#172554]">انضم إلى فصل معلمك</h2>
          <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
            أرسل طلباً باسمك، فيتحقق منه معلمك ويرسل لك رمز الانضمام. أو أدخل الرمز إن كان بحوزتك.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F5F7FF] p-1 max-w-sm">
            <button
              type="button"
              onClick={() => { setTab('request'); setMsg(null) }}
              className={`rounded-xl py-2 text-[12px] font-bold transition ${tab === 'request' ? 'bg-white text-[#4338CA] shadow-soft' : 'text-[#64748B]'}`}
            >
              أرسل طلب انضمام
            </button>
            <button
              type="button"
              onClick={() => { setTab('code'); setMsg(null) }}
              className={`rounded-xl py-2 text-[12px] font-bold transition ${tab === 'code' ? 'bg-white text-[#4338CA] shadow-soft' : 'text-[#64748B]'}`}
            >
              لدي رمز
            </button>
          </div>

          {tab === 'request' ? (
            <form onSubmit={sendRequest} className="mt-3 space-y-2.5">
              <label className="block">
                <span className="text-[11px] font-bold text-[#475569]">اسمك كما هو في الصف</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: أحمد محمود"
                  className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
                />
              </label>

              <div className="grid sm:grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="text-[11px] font-bold text-[#475569]">الصف الدراسي</span>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50"
                  >
                    {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] font-bold text-[#475569]">
                    رقم واتساب <span className="font-normal text-[#94A3B8]">(اختياري)</span>
                  </span>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="مثال: 966501234567"
                    dir="ltr"
                    inputMode="tel"
                    className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
                  />
                  <span className="text-[10px] text-[#94A3B8]">مع رمز الدولة — ليصلك الرمز على واتساب.</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={!!busy}
                className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-white px-4 py-3 t-small font-bold disabled:opacity-50"
              >
                {busy === 'request' ? <Loader2 size={15} className="soft-spin" /> : <Send size={15} />} أرسل الطلب إلى معلمي
              </button>
              <p className="text-[10px] text-[#94A3B8] inline-flex items-center gap-1.5">
                <ListChecks size={11} /> لا يظهر اسمك لبقية الطلاب — يراه معلمك وحده.
              </p>
            </form>
          ) : (
            <form onSubmit={sendCode} className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="رمز الانضمام"
                dir="ltr"
                autoComplete="off"
                className="w-40 rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-center font-mono text-sm font-bold tracking-[0.2em] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
              />
              <button
                type="submit"
                disabled={busy === 'code' || code.trim().length < 6}
                className="tap-44 inline-flex items-center gap-2 rounded-xl bg-primary text-white px-4 py-2.5 t-small font-bold disabled:opacity-45"
              >
                {busy === 'code' ? <Loader2 size={15} className="soft-spin" /> : <UserCheck size={15} />} انضم
              </button>
            </form>
          )}

          {msg && (
            <p className={`mt-2 text-[11px] font-bold flex items-center gap-1.5 ${msg.kind === 'ok' ? 'text-[#047857]' : msg.kind === 'info' ? 'text-[#B45309]' : 'text-[#B91C1C]'}`}>
              {msg.kind === 'err' ? <AlertCircle size={12} /> : <CheckCircle2 size={12} />} {msg.text}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
