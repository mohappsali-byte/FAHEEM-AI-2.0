import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Link2, UserPlus, KeyRound, Copy, Check, Send, X, Loader2,
  AlertCircle, MessageCircle, ShieldCheck,
} from 'lucide-react'
import { share } from '../lib/share'
import { toUserErrorMessage } from '../lib/_errors'
import {
  GRADES, addStudent, approveEnrollment, intlPhone, inviteMessage,
} from '../students'
import { LEVELS } from '../curriculum'

const APP_URL = import.meta.env.VITE_APP_URL
  || (typeof window !== 'undefined' ? window.location.origin : '')

function sameName(a, b) {
  const norm = (s) => String(s || '').replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, '').trim()
  return norm(a) === norm(b)
}

/**
 * إرسال رمز الانضمام إلى الطالب: واتساب إن عرفنا رقمه، وإلا نسخ الرسالة جاهزة.
 * كل الأزرار بضغطة واحدة من المعلم — لا يُرسل شيء تلقائياً.
 */
export function SendCode({ name, code, phone, label = 'أرسل الرمز' }) {
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const to = intlPhone(phone)
  const message = inviteMessage({ name, code, appUrl: APP_URL })

  function onWhatsApp() {
    share.whatsapp(to, message)
  }

  async function onCopy() {
    const ok = await share.copy(message)
    setCopied(ok)
    setNote(ok ? 'نُسخت الرسالة — ألصقها في رسالة لطالبك.' : 'تعذّر النسخ. انسخ الرمز يدوياً.')
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {to ? (
          <button
            type="button"
            onClick={onWhatsApp}
            className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] text-white px-3 py-1.5 text-[11px] font-bold hover:brightness-95 transition"
          >
            <MessageCircle size={12} /> {label}
          </button>
        ) : (
          <button
            type="button"
            onClick={onCopy}
            className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-[#F5F7FF] border border-[#E2E7F6] px-3 py-1.5 text-[11px] font-bold text-[#4338CA] hover:border-primary/40 transition"
          >
            {copied ? <Check size={12} className="text-[#10B981]" /> : <Copy size={12} />} نسخ رسالة الرمز
          </button>
        )}
      </div>
      {note && <p className="text-[10px] text-[#64748B]">{note}</p>}
    </div>
  )
}

/**
 * نافذة تحقق المعلم من طالب: يربط طلب الطالب بسجل في الكشف أو ينشئ له سجلاً،
 * ثم يظهر الرمز جاهزاً للإرسال.
 */
export function VerifyEnrollmentModal({ item, roster = [], onClose, onDone }) {
  const suggested = roster.find((r) => sameName(r.name, item.studentName)) || null
  const presetCode = item.code ? roster.find((r) => r.code === item.code) : null
  const initialLink = presetCode || suggested

  const [mode, setMode] = useState(initialLink ? 'existing' : 'new')
  const [rosterId, setRosterId] = useState(initialLink?.id || '')
  const [name, setName] = useState(item.studentName || '')
  const [grade, setGrade] = useState(item.studentGrade || GRADES[0])
  const [level, setLevel] = useState('easy')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)

  const shell = typeof document !== 'undefined' ? document.getElementById('app-shell') : null
  if (!shell) return null

  async function verify() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      let row = null
      if (mode === 'existing') {
        row = roster.find((r) => r.id === rosterId) || null
        if (!row) throw new Error('اختر طالباً من الكشف أولاً.')
        await approveEnrollment(item, row.id, row.code)
      } else {
        if (!name.trim()) throw new Error('اكتب اسم الطالب.')
        row = await addStudent({ name, grade, level, phone: item.phone })
        await approveEnrollment(item, row.id, row.code)
      }
      setDone({ code: row.code, name: row.name, phone: item.phone })
      onDone?.({ kind: 'ok', text: `تم التحقق من ${row.name} — رمزه ${row.code}.` })
    } catch (err) {
      setError(toUserErrorMessage(err, 'تعذّر التحقق. حاول مرة أخرى.'))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-[#172554]/50 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6 font-admin"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-lg bg-white rounded-t-3xl md:rounded-3xl p-5 md:p-6 overflow-y-auto"
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1.5rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold text-[#0D9488]">التحقق من طالب</p>
            <h3 className="font-display font-extrabold text-xl text-[#172554] mt-0.5">
              {item.studentName || 'طالب'}
            </h3>
            <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
              {item.status === 'requested'
                ? 'أرسل الطالب طلب انضمام من حسابه الشخصي. تحقّق من اسمه، ثم اربطه بسجل في الكشف أو أنشئ له سجلاً.'
                : 'أدخل الطالب رمزاً لم يُتحقق منه آلياً. اعتمده إن كان الرمز صحيحاً، أو اربطه بسجله.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#FAFBFE] border border-[#E9EDF9] flex items-center justify-center text-[#64748B] shrink-0"
            aria-label="إغلاق"
          >
            <X size={16} />
          </button>
        </div>

        {done ? (
          <div className="mt-5">
            <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-4">
              <p className="inline-flex items-center gap-1.5 font-bold t-small text-[#047857]">
                <ShieldCheck size={15} /> تم التحقق من {done.name}
              </p>
              <p className="text-[11px] text-[#047857]/85 mt-1">
                أرسل له رمز الانضمام — يدخله مرة واحدة فيُربط حسابه بسجله في الكشف.
              </p>
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-white border border-[#A7F3D0] px-3 py-2">
                <KeyRound size={14} className="text-[#4338CA]" />
                <span className="font-mono text-lg font-extrabold tracking-[0.25em] text-[#172554]">{done.code}</span>
              </div>
              {done.phone ? (
                <p className="text-[10px] text-[#047857]/80 mt-2" dir="ltr">
                  {done.phone}
                </p>
              ) : (
                <p className="text-[10px] text-[#B45309] mt-2">
                  لم يُدخل الطالب رقم واتساب — انسخ الرسالة وأرسلها له من قناتك.
                </p>
              )}
            </div>

            <div className="mt-3">
              <SendCode name={done.name} code={done.code} phone={done.phone} label="أرسل الرمز على واتساب" />
            </div>

            <button
              type="button"
              onClick={onClose}
              className="tap-44 mt-4 w-full rounded-full bg-primary text-white px-5 py-3 t-small font-bold"
            >
              تم
            </button>
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F5F7FF] p-1">
              <button
                type="button"
                onClick={() => setMode('existing')}
                disabled={!roster.length}
                className={`rounded-xl py-2 text-[12px] font-bold transition disabled:opacity-40 ${mode === 'existing' ? 'bg-white text-[#4338CA] shadow-soft' : 'text-[#64748B]'}`}
              >
                اربط بسجل موجود
              </button>
              <button
                type="button"
                onClick={() => setMode('new')}
                className={`rounded-xl py-2 text-[12px] font-bold transition ${mode === 'new' ? 'bg-white text-[#4338CA] shadow-soft' : 'text-[#64748B]'}`}
              >
                أنشئ سجلاً جديداً
              </button>
            </div>

            {item.studentAccount && !String(item.studentAccount).includes('@') && (
              <p className="mt-3 text-[11px] text-[#64748B]">
                اسم الدخول: <span className="font-mono text-[#172554]" dir="ltr">@{item.studentAccount}</span>
              </p>
            )}

            <div className="mt-3 space-y-3">
              {mode === 'existing' ? (
                <label className="block">
                  <span className="text-[11px] font-bold text-[#475569]">السجل في الكشف</span>
                  <select
                    value={rosterId}
                    onChange={(e) => setRosterId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50"
                  >
                    <option value="">— اختر الطالب —</option>
                    {roster.map((r) => (
                      <option key={r.id} value={r.id}>{r.name} · {r.grade || '—'}</option>
                    ))}
                  </select>
                  {suggested && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#047857]">
                      <Link2 size={10} /> الاسم يطابق «{suggested.name}» في الكشف
                    </span>
                  )}
                </label>
              ) : (
                <>
                  <label className="block">
                    <span className="text-[11px] font-bold text-[#475569]">اسم الطالب</span>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="مثال: أحمد محمود"
                      className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
                    />
                  </label>
                  <div className="grid sm:grid-cols-2 gap-3">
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
                    <div>
                      <span className="text-[11px] font-bold text-[#475569]">المستوى المقترح</span>
                      <div className="mt-1 flex gap-1.5">
                        {LEVELS.map((lv) => (
                          <button
                            key={lv.id}
                            type="button"
                            onClick={() => setLevel(lv.id)}
                            className="flex-1 rounded-xl border-2 px-1 py-2 text-[11px] font-bold transition"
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
                    </div>
                  </div>
                </>
              )}

              {item.code && !presetCode && (
                <p className="text-[11px] text-[#B45309] leading-relaxed">
                  الرمز الذي أدخله الطالب (<span className="font-mono">{item.code}</span>) لا يطابق أي سجل.
                  اربطه بسجله الصحيح، أو أنشئ له سجلاً جديداً ليصله رمز صحيح.
                </p>
              )}

              {error && (
                <p className="text-[11px] font-bold text-[#B91C1C] flex items-center gap-1.5">
                  <AlertCircle size={12} /> {error}
                </p>
              )}

              <button
                type="button"
                onClick={verify}
                disabled={busy}
                className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-5 py-3 t-small font-bold disabled:opacity-50"
              >
                {busy ? <Loader2 size={15} className="soft-spin" /> : mode === 'existing' ? <Link2 size={15} /> : <UserPlus size={15} />}
                {mode === 'existing' ? 'تحقق واربط حسابه' : 'أضف الطالب وتحقق منه'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    shell
  )
}
