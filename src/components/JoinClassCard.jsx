import { useState } from 'react'
import {
  KeyRound, UserCheck, Loader2, CheckCircle2, Clock, AlertCircle,
  Send, ShieldCheck, X, ListChecks,
} from 'lucide-react'
import { GRADES, requestJoinClass, joinClass, cancelRequest } from '../students'
import { toUserErrorMessage } from '../lib/_errors'

/**
 * بطاقة الانضمام إلى فصل المعلم بواجهة مبسطة ومريحة للأطفال.
 */
export default function JoinClassCard({
  enrollment,
  enrollmentLoading = false,
  isTeacherPreview = false,
  defaultName = '',
  onDone,
}) {
  const [tab, setTab] = useState('request')
  const [name, setName] = useState(enrollment?.studentName || defaultName || '')
  const [grade, setGrade] = useState(enrollment?.studentGrade || GRADES[0])
  const [phone, setPhone] = useState(enrollment?.phone || '')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [justSubmitted, setJustSubmitted] = useState(null)

  const activeEnrollment = enrollment || justSubmitted

  if (isTeacherPreview) {
    return (
      <section className="student-card rounded-3xl p-5 flex items-start gap-3">
        <span className="w-11 h-11 rounded-2xl bg-[#EEF0FF] text-[#635BFF] flex items-center justify-center shrink-0">
          <ShieldCheck size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-extrabold text-[#1E293B]">معاينة واجهة الطالب</p>
          <p className="text-xs sm:text-sm text-[#475569] mt-0.5 leading-relaxed">
            أنت تتصفح بحساب المعلم. لإرسال طلب انضمام إلى الفصل، سجّل الدخول بحساب طالب.
          </p>
        </div>
      </section>
    )
  }

  async function sendRequest(event) {
    event.preventDefault()
    if (busy || enrollmentLoading) return
    if (!name.trim()) {
      setMsg({ kind: 'err', text: 'اكتب اسمك الكامل كما يعرفك معلمك.' })
      return
    }
    setBusy('request')
    setMsg(null)
    try {
      const saved = await requestJoinClass({ name, grade, phone })
      setJustSubmitted(saved)
      setMsg({ kind: 'ok', text: 'تم إرسال طلبك إلى معلمك وحفظه بنجاح ✓' })
      await onDone?.()
    } catch (err) {
      if (err?.code === 'ALREADY_REQUESTED' || err?.code === 'ALREADY_LINKED') {
        await onDone?.()
      }
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر إرسال الطلب الآن. تحقّق من الاتصال وحاول مرة أخرى.') })
    } finally {
      setBusy('')
    }
  }

  async function sendCode(event) {
    event.preventDefault()
    if (busy || enrollmentLoading) return
    setBusy('code')
    setMsg(null)
    try {
      const res = await joinClass(code)
      setCode('')
      if (res.enrollment) setJustSubmitted(res.enrollment)
      setMsg(
        res.status === 'linked'
          ? { kind: 'ok', text: 'أهلاً بك! تم انضمامك إلى فصل معلمك ✓' }
          : { kind: 'info', text: 'وصل رمزك إلى معلمك للتحقق منه وتفعيله.' }
      )
      await onDone?.()
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر التحقق من الرمز. تأكد منه وحاول مرة أخرى.') })
    } finally {
      setBusy('')
    }
  }

  async function cancel() {
    if (!activeEnrollment?.id || busy) return
    setBusy('cancel')
    try {
      await cancelRequest(activeEnrollment.id)
      setJustSubmitted(null)
      setMsg({ kind: 'info', text: 'أُلغي الطلب. يمكنك إرسال طلب جديد في أي وقت.' })
      await onDone?.()
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر إلغاء الطلب. حاول مرة أخرى.') })
    } finally {
      setBusy('')
    }
  }

  // منضم بالفعل
  if (activeEnrollment?.status === 'linked') {
    return (
      <section className="anim-up rounded-3xl bg-[#ECFDF5] border-2 border-[#BBF7D0] p-5 flex items-start gap-4">
        <span className="w-12 h-12 rounded-2xl bg-[#22C55E] text-white flex items-center justify-center shrink-0">
          <UserCheck size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg text-[#166534]">أنت في فصل معلمك الآن!</h2>
          <p className="text-sm text-[#15803D] mt-1 leading-relaxed">
            تصلك واجباتك المدرسية في صفحة «واجباتي»، وتصل قراءاتك الرسمية إلى معلمك مباشرة.
            {activeEnrollment.studentGrade ? ` · ${activeEnrollment.studentGrade}` : ''}
          </p>
        </div>
      </section>
    )
  }

  // طلب بانتظار موافقة المعلم
  if (activeEnrollment?.status === 'requested') {
    return (
      <section className="anim-up rounded-3xl bg-[#FFFBEB] border-2 border-[#FDE68A] p-5">
        <div className="flex items-start gap-4">
          <span className="w-12 h-12 rounded-2xl bg-[#FBBF24] text-white flex items-center justify-center shrink-0">
            <Clock size={24} />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="font-display text-lg text-[#92400E]">طلبك وصل إلى معلمك بنجاح</h2>
            <p className="text-sm text-[#78350F] leading-relaxed">
              اسمك «{activeEnrollment.studentName}» ({activeEnrollment.studentGrade || GRADES[0]}) بانتظار موافقة المعلم وإرسال رمز التفعيل.
            </p>
            <button
              type="button"
              onClick={cancel}
              disabled={!!busy}
              className="tap-44 inline-flex items-center gap-1.5 rounded-2xl bg-white border border-[#FCA5A5] px-4 py-2 text-xs font-bold text-[#DC2626] disabled:opacity-50"
            >
              {busy === 'cancel' ? <Loader2 size={14} className="soft-spin" /> : <X size={14} />}
              إلغاء الطلب
            </button>
          </div>
        </div>
      </section>
    )
  }

  // رمز بانتظار التأكيد
  if (activeEnrollment?.status === 'pending') {
    return (
      <section className="anim-up rounded-3xl bg-[#FFFBEB] border-2 border-[#FDE68A] p-5 flex items-start gap-4">
        <span className="w-12 h-12 rounded-2xl bg-[#FBBF24] text-white flex items-center justify-center shrink-0">
          <ShieldCheck size={24} />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="font-display text-lg text-[#92400E]">رمزك بانتظار تأكيد معلمك</h2>
          <p className="text-sm text-[#78350F] leading-relaxed">
            أرسلنا الرمز الذي كتبته إلى معلمك ليعتمده وتبدأ واجباتك بالظهور.
          </p>
          <button
            type="button"
            onClick={cancel}
            disabled={!!busy}
            className="tap-44 inline-flex items-center gap-1.5 rounded-2xl bg-white border border-[#FCA5A5] px-4 py-2 text-xs font-bold text-[#DC2626] disabled:opacity-50"
          >
            {busy === 'cancel' ? <Loader2 size={14} className="soft-spin" /> : <X size={14} />}
            إلغاء والمحاولة برمز آخر
          </button>
        </div>
      </section>
    )
  }

  // لم ينضم بعد
  return (
    <section className="anim-up student-card rounded-3xl p-5 md:p-6">
      <div className="flex items-start gap-3.5 mb-4">
        <span className="w-12 h-12 rounded-2xl bg-[#EEF0FF] text-[#635BFF] flex items-center justify-center shrink-0">
          <KeyRound size={22} />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-xl text-[#1E293B]">اطلب الانضمام أو أدخل رمز الفصل</h2>
          <p className="text-xs sm:text-sm text-[#475569] mt-0.5">
            أرسل اسمك وصفك إلى معلمك، أو اكتب رمز الانضمام إذا كان معك.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#F8F7FF] p-1.5 border border-[#E6E3FF] max-w-md mb-4">
        <button
          type="button"
          onClick={() => { setTab('request'); setMsg(null) }}
          className={`tap-44 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition ${
            tab === 'request' ? 'student-btn-primary text-white' : 'text-[#475569]'
          }`}
        >
          أرسل طلب انضمام
        </button>
        <button
          type="button"
          onClick={() => { setTab('code'); setMsg(null) }}
          className={`tap-44 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition ${
            tab === 'code' ? 'student-btn-primary text-white' : 'text-[#475569]'
          }`}
        >
          لديّ رمز انضمام
        </button>
      </div>

      {tab === 'request' ? (
        <form onSubmit={sendRequest} className="space-y-4">
          <label className="block">
            <span className="text-sm font-bold text-[#1E293B]">اسمك الكامل</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: أحمد محمد"
              className="mt-1.5 w-full rounded-2xl border-2 border-[#E6E3FF] bg-[#F8F7FF] px-4 py-3 text-sm text-[#1E293B] outline-none focus:border-[#635BFF] focus:bg-white select-text [-webkit-touch-callout:default]"
            />
          </label>

          <div>
            <span className="text-sm font-bold text-[#1E293B] block mb-2">اختر صفك الدراسي</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {GRADES.map((g) => {
                const active = grade === g
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGrade(g)}
                    className={`tap-44 rounded-2xl border-2 px-3 py-2.5 text-xs sm:text-sm font-bold transition ${
                      active
                        ? 'border-[#635BFF] bg-[#EEF0FF] text-[#4338E8]'
                        : 'border-[#E6E3FF] bg-white text-[#475569] hover:border-[#635BFF]/50'
                    }`}
                  >
                    {g}
                  </button>
                )
              })}
            </div>
          </div>

          <label className="block">
            <span className="text-sm font-bold text-[#1E293B]">
              رقم واتساب ولي الأمر <span className="font-normal text-xs text-[#64748B]">(اختياري)</span>
            </span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="مثال: 966501234567"
              dir="ltr"
              inputMode="tel"
              className="mt-1.5 w-full rounded-2xl border-2 border-[#E6E3FF] bg-[#F8F7FF] px-4 py-3 text-sm text-[#1E293B] outline-none focus:border-[#635BFF] focus:bg-white select-text [-webkit-touch-callout:default]"
            />
          </label>

          <button
            type="submit"
            disabled={!!busy || enrollmentLoading}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3.5 text-sm sm:text-base font-bold disabled:opacity-50"
          >
            {busy === 'request' || enrollmentLoading ? <Loader2 size={18} className="soft-spin" /> : <Send size={18} />}
            {enrollmentLoading ? 'جارٍ التحقق…' : 'أرسل الطلب إلى معلمي'}
          </button>

          <p className="text-xs text-[#64748B] inline-flex items-center gap-1.5">
            <ListChecks size={14} className="text-[#22C55E]" /> لا يظهر اسمك لبقية الطلاب — يراه معلمك وحده.
          </p>
        </form>
      ) : (
        <form onSubmit={sendCode} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="أدخل رمز الفصل"
            dir="ltr"
            autoComplete="off"
            className="sm:w-56 rounded-2xl border-2 border-[#E6E3FF] bg-[#F8F7FF] px-4 py-3 text-center font-mono text-base font-extrabold tracking-[0.2em] text-[#1E293B] outline-none focus:border-[#635BFF] focus:bg-white select-text [-webkit-touch-callout:default]"
          />
          <button
            type="submit"
            disabled={busy === 'code' || enrollmentLoading || code.trim().length < 6}
            className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-6 py-3 text-sm sm:text-base font-bold disabled:opacity-45"
          >
            {busy === 'code' ? <Loader2 size={18} className="soft-spin" /> : <UserCheck size={18} />} انضم الآن
          </button>
        </form>
      )}

      {msg && (
        <div
          className={`mt-4 rounded-2xl px-4 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 ${
            msg.kind === 'ok'
              ? 'bg-[#ECFDF5] text-[#166534] border border-[#BBF7D0]'
              : msg.kind === 'info'
                ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                : 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]'
          }`}
        >
          {msg.kind === 'err' ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{msg.text}</span>
        </div>
      )}
    </section>
  )
}
