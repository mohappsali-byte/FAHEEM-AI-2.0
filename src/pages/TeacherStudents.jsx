import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import {
  Users, UserPlus, Copy, Check, Trash2, Pencil, Clock, CheckCircle2, AlertCircle,
  Loader2, KeyRound, X, GraduationCap, ChevronLeft, Sparkles, UserCheck, Hash,
  ListPlus, ShieldQuestion, FileText, Smartphone, MessageCircle, UserCog,
} from 'lucide-react'
import { share } from '../lib/share'
import { team } from '../lib/team'
import { useLiveShared } from '../lib/useLive'
import StatCard from '../components/StatCard'
import { VerifyEnrollmentModal, SendCode } from '../components/VerifyEnrollment'
import { LEVELS } from '../curriculum'
import { groupByStudent } from '../attempts'
import {
  GRADES, addStudent, addStudents, updateStudent, removeStudent,
  approveEnrollment, rejectEnrollment, useRoster,
  createStudentAccount, accountMessage, intlPhone,
} from '../students'

const MAX_BULK = 40

function LevelPill({ levelId }) {
  const lv = LEVELS.find((l) => l.id === levelId) || LEVELS[0]
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
      style={{ background: lv.tint, color: lv.color }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: lv.color }} />
      {lv.name}
    </span>
  )
}

function CodeChip({ code, copied, onCopy }) {
  return (
    <button
      type="button"
      onClick={() => onCopy(code)}
      className="tap-44 inline-flex items-center gap-1.5 rounded-lg border border-[#E2E7F6] bg-[#FAFBFE] px-2 py-1 font-mono text-[11px] font-bold tracking-wider text-[#172554] hover:border-primary/40 transition"
      title="نسخ الرمز"
    >
      <KeyRound size={11} className="text-[#4338CA]" />
      {code}
      {copied ? <Check size={11} className="text-[#10B981]" /> : <Copy size={11} className="text-[#94A3B8]" />}
    </button>
  )
}

function AccountsModal({ items, onClose }) {
  const [copiedKey, setCopiedKey] = useState('')
  const shell = typeof document !== 'undefined' ? document.getElementById('app-shell') : null
  if (!shell || !items?.length) return null

  async function copyText(text, key) {
    const ok = await share.copy(text)
    if (ok) {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(''), 1800)
    }
  }

  const all = items
    .map((i) => `${i.name} — اسم الدخول: ${i.handle} · رمز الدخول: ${i.pin}`)
    .join('\n')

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
            <p className="text-[11px] font-bold text-[#0D9488]">حساب دخول يعمل من أي جوال</p>
            <h3 className="font-display font-extrabold text-xl text-[#172554] mt-0.5">بيانات الدخول</h3>
            <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
              أرسل هذه البيانات للطالب الآن — الرمز يُعرض مرة واحدة فقط. لحساب رمز جديد افتح «إدارة الحسابات».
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

        <div className="mt-4 space-y-2.5">
          {items.map((item) => {
            const to = intlPhone(item.phone)
            return (
              <div key={item.handle} className="rounded-2xl border border-[#E9EDF9] bg-[#FAFBFE] p-3">
                <p className="font-bold t-small text-[#172554]">{item.name}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(item.handle, `${item.handle}-h`)}
                    className="tap-44 rounded-xl bg-white border border-[#E2E7F6] px-3 py-2 text-right"
                  >
                    <span className="block text-[10px] text-[#94A3B8]">اسم الدخول</span>
                    <span className="font-mono text-[13px] font-extrabold text-[#172554]" dir="ltr">{item.handle}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(item.pin, `${item.handle}-p`)}
                    className="tap-44 rounded-xl bg-white border border-[#E2E7F6] px-3 py-2 text-right"
                  >
                    <span className="block text-[10px] text-[#94A3B8]">رمز الدخول</span>
                    <span className="font-mono text-[13px] font-extrabold tracking-[0.25em] text-[#172554]" dir="ltr">{item.pin}</span>
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {to ? (
                    <button
                      type="button"
                      onClick={() => share.whatsapp(to, accountMessage(item))}
                      className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] text-white px-3 py-1.5 text-[11px] font-bold hover:brightness-95 transition"
                    >
                      <MessageCircle size={12} /> أرسل على واتساب
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => copyText(accountMessage(item), `${item.handle}-m`)}
                    className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E2E7F6] px-3 py-1.5 text-[11px] font-bold text-[#4338CA]"
                  >
                    {copiedKey === `${item.handle}-m` ? <Check size={12} className="text-[#10B981]" /> : <Copy size={12} />}
                    نسخ الرسالة
                  </button>
                </div>
                {copiedKey === `${item.handle}-h` || copiedKey === `${item.handle}-p` ? (
                  <p className="mt-1 text-[10px] text-[#047857]">نُسخ — ألصقه في رسالة الطالب.</p>
                ) : null}
              </div>
            )
          })}
        </div>

        {items.length > 1 && (
          <button
            type="button"
            onClick={() => copyText(all, 'all')}
            className="tap-44 mt-3 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5F7FF] border border-[#E2E7F6] px-4 py-2.5 text-[12px] font-bold text-[#4338CA]"
          >
            {copiedKey === 'all' ? <Check size={14} className="text-[#10B981]" /> : <Copy size={14} />}
            نسخ بيانات كل الطلاب
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="tap-44 mt-3 w-full rounded-full bg-primary text-white px-5 py-3 t-small font-bold"
        >
          تم
        </button>
      </div>
    </div>,
    shell
  )
}

function StudentForm({ mode, student, onClose, onDone }) {
  const [tab, setTab] = useState(mode === 'bulk' ? 'bulk' : 'one')
  const [name, setName] = useState(student?.name || '')
  const [grade, setGrade] = useState(student?.grade || GRADES[0])
  const [level, setLevel] = useState(student?.level || 'easy')
  const [note, setNote] = useState(student?.note || '')
  const [phone, setPhone] = useState(student?.phone || '')
  const [bulk, setBulk] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const bulkNames = useMemo(
    () => bulk.split(/\n|،|,/).map((s) => s.trim()).filter(Boolean).slice(0, MAX_BULK),
    [bulk]
  )

  const shell = typeof document !== 'undefined' ? document.getElementById('app-shell') : null
  const isEdit = mode === 'edit'

  async function submitOne() {
    if (!name.trim()) {
      setError('اكتب اسم الطالب أولاً.')
      return
    }
    setBusy('one')
    setError('')
    try {
      if (isEdit) {
        await updateStudent(student.id, { name, grade, level, note, phone })
        onDone({ kind: 'ok', text: `حُدِّثت بيانات ${name.trim()}.` })
      } else {
        const row = await addStudent({ name, grade, level, note, phone })
        onDone({ kind: 'ok', text: `أُضيف ${row.name} — رمز الانضمام: ${row.code}` })
      }
      onClose()
    } catch (err) {
      setError(err?.message || 'تعذّرت العملية. حاول مرة أخرى.')
    } finally {
      setBusy('')
    }
  }

  async function submitBulk() {
    if (!bulkNames.length) {
      setError('اكتب اسماً واحداً على الأقل، كل اسم في سطر.')
      return
    }
    setBusy('bulk')
    setError('')
    try {
      const { added, failed } = await addStudents(
        bulkNames.map((n) => ({ name: n, grade, level }))
      )
      onDone({
        kind: added.length ? 'ok' : 'err',
        text: failed
          ? `أُضيف ${added.length} طالباً، وتعذّر ${failed}. أعد المحاولة للبقية.`
          : `أُضيف ${added.length} طالباً إلى الكشف — لكل منهم رمز خاص.`,
      })
      onClose()
    } catch (err) {
      setError(err?.say || err?.message || 'تعذّرت الإضافة. حاول مرة أخرى.')
    } finally {
      setBusy('')
    }
  }

  if (!shell) return null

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
            <p className="text-[11px] font-bold text-[#0D9488]">كشف الفصل</p>
            <h3 className="font-display font-extrabold text-xl text-[#172554] mt-0.5">
              {isEdit ? 'تعديل بيانات الطالب' : 'إضافة طلاب'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#FAFBFE] border border-[#E9EDF9] flex items-center justify-center text-[#64748B]"
            aria-label="إغلاق"
          >
            <X size={16} />
          </button>
        </div>

        {!isEdit && (
          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F5F7FF] p-1">
            <button
              type="button"
              onClick={() => setTab('one')}
              className={`rounded-xl py-2 text-[12px] font-bold transition ${tab === 'one' ? 'bg-white text-[#4338CA] shadow-soft' : 'text-[#64748B]'}`}
            >
              طالب واحد
            </button>
            <button
              type="button"
              onClick={() => setTab('bulk')}
              className={`rounded-xl py-2 text-[12px] font-bold transition ${tab === 'bulk' ? 'bg-white text-[#4338CA] shadow-soft' : 'text-[#64748B]'}`}
            >
              قائمة أسماء
            </button>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {tab === 'one' || isEdit ? (
            <label className="block">
              <span className="text-[11px] font-bold text-[#475569]">اسم الطالب</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: أحمد محمود"
                className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
              />
            </label>
          ) : (
            <label className="block">
              <span className="text-[11px] font-bold text-[#475569]">أسماء الطلاب — كل اسم في سطر</span>
              <textarea
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
                rows={5}
                placeholder={'أحمد محمود\nسارة علي\nيوسف خالد'}
                className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default] resize-y"
              />
              <span className="text-[10px] text-[#94A3B8]">
                {bulkNames.length ? `${bulkNames.length} اسماً جاهزاً للإضافة` : `حتى ${MAX_BULK} اسماً في المرة`}
              </span>
            </label>
          )}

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

          {!isEdit && tab === 'one' ? (
            <label className="block">
              <span className="text-[11px] font-bold text-[#475569]">رقم واتساب ولي الأمر (اختياري)</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                inputMode="tel"
                dir="ltr"
                placeholder="9665xxxxxxxx"
                className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default] text-left"
              />
              <span className="text-[10px] text-[#94A3B8]">
                اكتبه بالصيغة الدولية ليصلك زر «أرسل على واتساب» جاهزاً مع بيانات الدخول.
              </span>
            </label>
          ) : null}

          {isEdit && (
            <>
              <label className="block">
                <span className="text-[11px] font-bold text-[#475569]">رقم واتساب ولي الأمر (اختياري)</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  inputMode="tel"
                  dir="ltr"
                  placeholder="9665xxxxxxxx"
                  className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default] text-left"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-[#475569]">ملاحظة</span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="ملاحظة عن الطالب (اختياري)…"
                  className="mt-1 w-full rounded-xl border border-[#E2E7F6] bg-[#FAFBFE] px-3 py-2.5 text-[13px] text-[#172554] outline-none focus:border-primary/50 select-text [-webkit-touch-callout:default]"
                />
              </label>
            </>
          )}

          {error && (
            <p className="text-[11px] font-bold text-[#B91C1C] flex items-center gap-1.5">
              <AlertCircle size={12} /> {error}
            </p>
          )}

          <button
            type="button"
            onClick={tab === 'bulk' && !isEdit ? submitBulk : submitOne}
            disabled={!!busy}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-5 py-3 text-[13px] font-bold disabled:opacity-50"
          >
            {busy ? <Loader2 size={15} className="soft-spin" /> : <UserPlus size={15} />}
            {isEdit ? 'حفظ التعديل' : tab === 'bulk' ? `أضف ${bulkNames.length || ''} طالباً` : 'أضف الطالب'}
          </button>
        </div>
      </div>
    </div>,
    shell
  )
}

export default function TeacherStudents() {
  const { roster, enrollments, loading } = useRoster()
  const { data: attempts } = useLiveShared('attempts', { order: '-createdAt' })

  const [form, setForm] = useState(null) // { mode, student }
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [copied, setCopied] = useState('')
  const [confirmId, setConfirmId] = useState('')
  const [joining, setJoining] = useState({})
  const [verify, setVerify] = useState(null)
  const [accounts, setAccounts] = useState(null)
  const [bulkBusy, setBulkBusy] = useState(false)

  const readers = useMemo(() => groupByStudent(attempts || []), [attempts])
  const readerById = useMemo(() => new Map(readers.map((r) => [r.id, r])), [readers])

  const { linked, requests, pending } = useMemo(() => {
    const map = new Map()
    const req = []
    const pend = []
    for (const e of enrollments || []) {
      if (e.status === 'linked' && e.rosterId) { map.set(e.rosterId, e); continue }
      if (e.status === 'requested') req.push(e)
      else pend.push(e)
    }
    const stamp = (e) => String(e.requestedAt || e.at || e.createdAt || '')
    const latest = (list) => {
      const seen = new Map()
      for (const e of list) {
        const k = e.studentId || e.id
        const prev = seen.get(k)
        if (!prev || stamp(e) > stamp(prev)) seen.set(k, e)
      }
      return Array.from(seen.values()).sort((a, b) => stamp(b).localeCompare(stamp(a)))
    }
    return { linked: map, requests: latest(req), pending: latest(pend) }
  }, [enrollments])

  // طلبات بانتظار تحقق المعلم: طلب من حساب الطالب أولاً ثم رمزاً لم يُتحقق منه
  const queue = useMemo(() => [...requests, ...pending], [requests, pending])

  const rows = useMemo(
    () => roster.map((r) => {
      const link = linked.get(r.id) || null
      return { ...r, link, stat: link ? readerById.get(link.studentId) || null : null }
    }),
    [roster, linked, readerById]
  )

  const linkedIds = useMemo(() => new Set(rows.filter((r) => r.link).map((r) => r.link.studentId)), [rows])
  const unlisted = useMemo(() => readers.filter((r) => !linkedIds.has(r.id)), [readers, linkedIds])

  const joinedCount = rows.filter((r) => r.link).length

  function flash(kind, text) {
    setMsg({ kind, text })
  }

  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(code)
      setTimeout(() => setCopied(''), 1600)
    } catch {
      flash('err', `انسخ الرمز يدوياً: ${code}`)
    }
  }

  async function copyAll() {
    const lines = rows.map((r) => `${r.name} — ${r.code}`).join('\n')
    if (!lines) return
    try {
      await navigator.clipboard.writeText(lines)
      flash('ok', `نُسخت ${rows.length} أكواد. سلّم كل طالب رمزه.`)
    } catch {
      flash('err', 'تعذّر النسخ من المتصفح.')
    }
  }

  async function approve(item) {
    const match = roster.find((r) => r.code === item.code)
    if (!match) {
      flash('err', 'رمز هذا الطلب لا يطابق أي طالب في الكشف. ارفض الطلب أو أضف الطالب أولاً.')
      return
    }
    setBusy(item.id)
    try {
      await approveEnrollment(item, match.id)
      flash('ok', `اعتُمد انضمام ${item.studentName || 'الطالب'} — ${match.name}.`)
    } catch {
      flash('err', 'تعذّر اعتماد الطلب. حاول مرة أخرى.')
    } finally {
      setBusy('')
    }
  }

  async function reject(item) {
    setBusy(item.id)
    try {
      await rejectEnrollment(item.id)
      flash('ok', 'رُفض طلب الانضمام.')
    } catch {
      flash('err', 'تعذّر رفض الطلب.')
    } finally {
      setBusy('')
    }
  }

  async function remove(row) {
    setBusy(row.id)
    try {
      const ids = (enrollments || []).filter((e) => e.rosterId === row.id).map((e) => e.id)
      await removeStudent({ rosterId: row.id, enrollmentIds: ids })
      flash('ok', `حُذف ${row.name} من الكشف.`)
      setConfirmId('')
    } catch {
      flash('err', 'تعذّر الحذف. حاول مرة أخرى.')
    } finally {
      setBusy('')
    }
  }

  async function addUnlisted(reader) {
    setJoining((prev) => ({ ...prev, [reader.id]: true }))
    try {
      const row = await addStudent({ name: reader.name, grade: GRADES[0], level: 'easy' })
      flash('ok', `أُضيف ${row.name} إلى الكشف — رمزه: ${row.code}. أعطه الرمز لينضم بحسابه.`)
    } catch {
      flash('err', 'تعذّرت الإضافة.')
    } finally {
      setJoining((prev) => ({ ...prev, [reader.id]: false }))
    }
  }

  // إنشاء حساب دخول لطالب واحد: اسم دخول + رمز ستة أرقام، ويُربط بسجله فوراً
  async function makeAccount(row) {
    if (busy) return
    setBusy(row.id)
    try {
      const res = await createStudentAccount(row)
      setAccounts([{ name: row.name, phone: row.phone, handle: res.handle, pin: res.pin }])
      flash('ok', `أُنشئ حساب دخول لـ ${row.name} — اسم الدخول ${res.handle}.`)
    } catch (err) {
      const taken = err?.code === 'HANDLE_TAKEN' || /exist|taken|already|مستخدم/i.test(err?.message || '')
      flash(
        'err',
        taken
          ? 'اسم الدخول هذا مستخدم في حساب آخر. راجع «إدارة الحسابات» لإعادة تعيين رمزه.'
          : err?.say || 'تعذّر إنشاء الحساب. حاول مرة أخرى.'
      )
    } finally {
      setBusy('')
    }
  }

  // إنشاء حسابات كل من ليس له حساب (حتى ٣٠ في المرة)
  async function makeAllAccounts() {
    if (bulkBusy) return
    const todo = rows.filter((r) => !r.handle).slice(0, 30)
    if (!todo.length) {
      flash('err', 'كل طلاب الكشف لهم حسابات دخول.')
      return
    }
    setBulkBusy(true)
    const made = []
    let failed = 0
    for (const r of todo) {
      try {
        const res = await createStudentAccount(r)
        made.push({ name: r.name, phone: r.phone, handle: res.handle, pin: res.pin })
      } catch {
        failed += 1
      }
    }
    setBulkBusy(false)
    if (made.length) setAccounts(made)
    flash(
      failed ? 'err' : 'ok',
      failed
        ? `أُنشئ ${made.length} حساباً، وتعذّر ${failed}. أنشئ الباقي واحداً واحداً.`
        : `أُنشئ ${made.length} حساباً — أرسل بيانات كل طالب الآن.`
    )
  }

  const noAccount = rows.filter((r) => !r.handle).length
  const USER_ROLES = [{ name: 'student', label: 'طالب' }]

  return (
    <div className="h-full overflow-y-auto font-admin">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">
        <header className="anim-up flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-wide text-[#0D9488]">إدارة الفصل</p>
            <h1 className="font-display t-title text-[#172554] mt-1">طلابي</h1>
            <p className="t-small text-[#64748B] mt-1">
              أضف طلابك، ثم اضغط «حسابات الطلاب» ليأخذ كل طالب اسم دخول ورمزاً من ستة أرقام — يدخل بهما من أي
              جوال، بلا بريد ولا حساب Google. ويستطيع الطالب أيضاً إنشاء حسابه وإرسال طلب انضمام تتحقق منه أنت.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setForm({ mode: 'add' })}
              className="tap-44 inline-flex items-center gap-2 rounded-full bg-primary text-white px-4 py-2.5 t-small font-bold hover:bg-[#3A30B4] transition"
            >
              <UserPlus size={15} /> إضافة طالب
            </button>
            <button
              type="button"
              onClick={() => setForm({ mode: 'bulk' })}
              className="tap-44 inline-flex items-center gap-2 rounded-full bg-white border border-[#E2E7F6] px-4 py-2.5 t-small font-bold text-[#172554] hover:border-primary/40 transition"
            >
              <ListPlus size={15} className="text-[#0D9488]" /> قائمة أسماء
            </button>
            {noAccount > 0 && (
              <button
                type="button"
                onClick={makeAllAccounts}
                disabled={bulkBusy}
                className="tap-44 inline-flex items-center gap-2 rounded-full bg-[#0D9488] text-white px-4 py-2.5 t-small font-bold disabled:opacity-60"
              >
                {bulkBusy ? <Loader2 size={15} className="soft-spin" /> : <Smartphone size={15} />}
                {bulkBusy ? 'جارٍ الإنشاء…' : `حسابات ${noAccount} طالباً`}
              </button>
            )}
            <button
              type="button"
              onClick={() => team.openAdmin({ userRoles: USER_ROLES })}
              className="tap-44 inline-flex items-center gap-2 rounded-full bg-white border border-[#E2E7F6] px-4 py-2.5 t-small font-bold text-[#172554] hover:border-primary/40 transition"
            >
              <UserCog size={15} className="text-[#4338CA]" /> إدارة الحسابات
            </button>
          </div>
        </header>

        {msg && (
          <p className={`mt-3 text-[11px] font-bold flex items-center gap-1.5 anim-up ${msg.kind === 'ok' ? 'text-[#047857]' : 'text-[#B91C1C]'}`}>
            {msg.kind === 'ok' ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />} {msg.text}
          </p>
        )}

        <section className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3 anim-up" style={{ animationDelay: '60ms' }}>
          <StatCard label="طلاب الكشف" value={roster.length} icon={Users} tone="primary" hint="كل من أضفتهم" />
          <StatCard label="منضمّون بحسابهم" value={joinedCount} icon={UserCheck} tone="teal" hint="أدخلوا رموزهم" />
          <StatCard label="بانتظار تأكيدك" value={queue.length} icon={ShieldQuestion} tone="gold" hint="طلبات انضمام" />
          <StatCard label="قرّاء نشطون" value={readers.length} icon={FileText} tone="green" hint="لهم محاولات محفوظة" />
        </section>

        {/* طلبات الانضمام والتحقق */}
        {queue.length > 0 && (
          <section className="mt-4 anim-up rounded-3xl bg-[#FFFBEB] border border-[#FDE68A] p-4 md:p-5" style={{ animationDelay: '90ms' }}>
            <h2 className="font-display t-section text-[#78350F] flex items-center gap-2">
              <ShieldQuestion size={17} /> بانتظار تحققك
            </h2>
            <p className="text-[11px] text-[#92400E] mt-1 leading-relaxed">
              طالب دخل بحسابه الشخصي وأرسل طلب انضمام، أو أدخل رمزاً لم يُتحقق منه آلياً.
              تحقّق من اسمه، اربطه بسجله (أو أنشئ له سجلاً)، ثم أرسل له رمزه.
            </p>
            <div className="mt-3 space-y-2">
              {queue.map((item) => {
                const match = roster.find((r) => r.code === item.code)
                const isRequest = item.status === 'requested'
                return (
                  <div key={item.id} className="rounded-2xl bg-white border border-[#FDE68A] p-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#B45309] flex items-center justify-center text-[11px] font-extrabold shrink-0">
                        {String(item.studentName || 'طا').slice(0, 2)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold t-small text-[#172554] truncate">{item.studentName || 'طالب'}</p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {isRequest ? (item.studentGrade || 'طلب انضمام') : (
                            <>
                              الرمز: <span className="font-mono font-bold">{item.code}</span>
                              {match ? ` · يطابق «${match.name}»` : ' · لا يطابق أي طالب في الكشف'}
                            </>
                          )}
                        </p>
                        {isRequest && item.studentAccount && (
                          <p className="text-[10px] text-[#94A3B8] truncate" dir="ltr">{item.studentAccount}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5 shrink-0">
                        {!isRequest && match && (
                          <button
                            type="button"
                            onClick={() => approve(item)}
                            disabled={busy === item.id}
                            className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-[#10B981] text-white px-3 py-2 text-[11px] font-bold disabled:opacity-50"
                          >
                            {busy === item.id ? <Loader2 size={12} className="soft-spin" /> : <Check size={12} />} اعتماد
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setVerify(item)}
                          className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-primary text-white px-3 py-2 text-[11px] font-bold"
                        >
                          <UserCheck size={12} /> تحقق واربط
                        </button>
                        <button
                          type="button"
                          onClick={() => reject(item)}
                          disabled={busy === item.id}
                          className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FCA5A5] text-[#B91C1C] px-3 py-2 text-[11px] font-bold disabled:opacity-50"
                        >
                          <X size={12} /> رفض
                        </button>
                      </div>
                    </div>
                    {isRequest && item.phone && (
                      <p className="mt-2 text-[10px] text-[#64748B]">
                        واتساب: <span dir="ltr" className="font-mono">{item.phone}</span>
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* كيف يعمل */}
        <section className="mt-4 anim-up rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft" style={{ animationDelay: '110ms' }}>
          <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
            <Sparkles size={16} className="text-[#F59E0B]" /> كيف ينضم الطالب؟
          </h2>
          <div className="mt-3 grid sm:grid-cols-3 gap-2">
            {[
              { n: '١', t: 'الطالب يدخل من أي جوال', d: 'باسم الدخول ورمز الستة أرقام اللذين ترسلهما له — بلا بريد ولا حساب Google.' },
              { n: '٢', t: 'أنت تتحقق وتربط', d: 'حساب أنشأتَه من الكشف يُربط فوراً. ومن أنشأ حسابه بنفسه يرسل طلباً تتحقق منه.' },
              { n: '٣', t: 'تصل التقارير إليك', d: 'كل محاولة تُحفظ باسمه، وتراجعها وتعتمدها من لوحة الفصل.' },
            ].map((s) => (
              <div key={s.n} className="rounded-2xl bg-[#FAFBFE] border border-[#EEF1FA] p-3">
                <span className="inline-flex w-7 h-7 items-center justify-center rounded-lg bg-[#EEF0FF] text-[#4338CA] text-[11px] font-extrabold">{s.n}</span>
                <p className="font-bold t-small text-[#172554] mt-1.5">{s.t}</p>
                <p className="text-[11px] text-[#64748B] mt-0.5 leading-relaxed">{s.d}</p>
              </div>
            ))}
          </div>
        </section>

        {/* الكشف */}
        <section className="mt-4 anim-up rounded-3xl bg-white border border-[#E9EDF9] shadow-soft overflow-hidden" style={{ animationDelay: '140ms' }}>
          <div className="p-4 md:p-5 pb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
              <Users size={17} className="text-[#4338CA]" /> كشف الفصل
            </h2>
            {rows.length > 0 && (
              <button
                type="button"
                onClick={copyAll}
                className="tap-44 inline-flex items-center gap-1.5 rounded-full bg-[#F5F7FF] border border-[#E2E7F6] px-3 py-1.5 text-[11px] font-bold text-[#4338CA]"
              >
                <Copy size={12} /> نسخ كل الأكواد
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-5 space-y-2">
              {[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-2xl shimmer" />)}
            </div>
          ) : rows.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4338CA]">
                <UserPlus size={26} />
              </span>
              <p className="font-display t-section mt-3 text-[#172554]">الكشف فارغ</p>
              <p className="t-small text-[#64748B] mt-1 max-w-md mx-auto leading-relaxed">
                أضف أول طالب لتحصل على رمز انضمام خاص به، ثم أعطه الرمز ليقرأ نصوصه وأنت تتابع تقاريره.
              </p>
              <button
                type="button"
                onClick={() => setForm({ mode: 'add' })}
                className="tap-44 mt-4 inline-flex items-center gap-2 rounded-full bg-primary text-white px-5 py-2.5 t-small font-bold"
              >
                <UserPlus size={15} /> إضافة أول طالب
              </button>
            </div>
          ) : (
            <>
              {/* جدول على الشاشات الكبيرة */}
              <div className="hidden md:block">
                <table className="w-full text-right">
                  <thead>
                    <tr className="text-[11px] text-[#94A3B8] bg-[#FAFBFE]">
                      <th className="font-semibold py-2.5 px-5">الطالب</th>
                      <th className="font-semibold py-2.5 px-3">المستوى</th>
                      <th className="font-semibold py-2.5 px-3">رمز الانضمام</th>
                      <th className="font-semibold py-2.5 px-3">الحالة</th>
                      <th className="font-semibold py-2.5 px-3">المحاولات</th>
                      <th className="font-semibold py-2.5 px-3">المتوسط</th>
                      <th className="font-semibold py-2.5 px-5" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-t border-[#F1F4FD] hover:bg-[#FAFBFE] transition">
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-xl bg-[#EEF0FF] text-[#4338CA] flex items-center justify-center text-[11px] font-extrabold shrink-0">
                              {String(r.name).slice(0, 2)}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold t-small text-[#172554] truncate">{r.name}</p>
                              <p className="text-[10px] text-[#94A3B8] inline-flex items-center gap-1">
                                <GraduationCap size={9} /> {r.grade || '—'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3"><LevelPill levelId={r.level} /></td>
                        <td className="py-3 px-3">
                          <CodeChip code={r.code} copied={copied === r.code} onCopy={copyCode} />
                          {r.handle ? (
                            <span className="mt-1 flex items-center gap-1 text-[10px] text-[#047857]">
                              <Smartphone size={9} /> <span className="font-mono" dir="ltr">{r.handle}</span>
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 px-3">
                          {r.link ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold text-[#047857]">
                              <CheckCircle2 size={10} /> منضمّ
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                              <Clock size={10} /> لم ينضم بعد
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 t-small text-[#64748B]">{r.stat ? r.stat.count : '—'}</td>
                        <td className="py-3 px-3">
                          {r.stat ? (
                            <span
                              className="inline-block rounded-lg px-2 py-0.5 text-xs font-extrabold"
                              style={{
                                background: r.stat.avg >= 85 ? '#ECFDF5' : r.stat.avg >= 60 ? '#FFFBEB' : '#FEF2F2',
                                color: r.stat.avg >= 85 ? '#047857' : r.stat.avg >= 60 ? '#B45309' : '#B91C1C',
                              }}
                            >
                              {r.stat.avg}
                            </span>
                          ) : <span className="text-[11px] text-[#94A3B8]">—</span>}
                        </td>
                        <td className="py-3 px-5">
                          <div className="flex items-center justify-end gap-1">
                            {!r.handle && (
                              <button
                                type="button"
                                onClick={() => makeAccount(r)}
                                disabled={busy === r.id}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#E8FBF7] border border-[#C7F0E8] text-[#0D9488] px-2 py-1 text-[10px] font-bold disabled:opacity-50"
                              >
                                {busy === r.id ? <Loader2 size={10} className="soft-spin" /> : <Smartphone size={10} />} حساب دخول
                              </button>
                            )}
                            {!r.link && (
                              <SendCode name={r.name} code={r.code} phone={r.phone} label="أرسل" />
                            )}
                            {r.link && r.stat && (
                              <Link
                                to={`/teacher/students/${r.link.studentId}`}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4338CA] px-2 py-1"
                              >
                                ملفه <ChevronLeft size={13} />
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={() => setForm({ mode: 'edit', student: r })}
                              className="w-8 h-8 rounded-lg bg-[#F5F7FF] text-[#4338CA] flex items-center justify-center"
                              aria-label="تعديل"
                            >
                              <Pencil size={13} />
                            </button>
                            {confirmId === r.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => remove(r)}
                                  disabled={busy === r.id}
                                  className="rounded-lg bg-[#EF4444] text-white px-2 py-1 text-[10px] font-bold disabled:opacity-50"
                                >
                                  حذف؟
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmId('')}
                                  className="rounded-lg bg-[#F1F5F9] text-[#475569] px-2 py-1 text-[10px] font-bold"
                                >
                                  إلغاء
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmId(r.id)}
                                className="w-8 h-8 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center"
                                aria-label="حذف"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* بطاقات على الهاتف */}
              <div className="md:hidden divide-y divide-[#F1F4FD]">
                {rows.map((r) => (
                  <div key={r.id} className="p-4">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-[#EEF0FF] text-[#4338CA] flex items-center justify-center text-[11px] font-extrabold shrink-0">
                        {String(r.name).slice(0, 2)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold t-small text-[#172554] truncate">{r.name}</p>
                        <p className="text-[10px] text-[#94A3B8]">{r.grade || '—'}</p>
                      </div>
                      <LevelPill levelId={r.level} />
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <CodeChip code={r.code} copied={copied === r.code} onCopy={copyCode} />
                      {r.link ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold text-[#047857]">
                          <CheckCircle2 size={10} /> منضمّ
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                          <Clock size={10} /> لم ينضم بعد
                        </span>
                      )}
                      {r.stat && (
                        <span className="text-[10px] text-[#64748B] inline-flex items-center gap-1">
                          <Hash size={9} /> {r.stat.count} محاولة · متوسط {r.stat.avg}
                        </span>
                      )}
                    </div>

                    {!r.link && (
                      <div className="mt-2">
                        <SendCode name={r.name} code={r.code} phone={r.phone} label="أرسل الرمز" />
                      </div>
                    )}

                    {!r.handle ? (
                      <button
                        type="button"
                        onClick={() => makeAccount(r)}
                        disabled={busy === r.id}
                        className="tap-44 mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E8FBF7] border border-[#C7F0E8] px-3 py-2 text-[11px] font-bold text-[#0D9488] disabled:opacity-50"
                      >
                        {busy === r.id ? <Loader2 size={12} className="soft-spin" /> : <Smartphone size={12} />}
                        أنشئ حساب دخول ليقرأ من جواله
                      </button>
                    ) : (
                      <p className="mt-2 text-[10px] text-[#047857] inline-flex items-center gap-1">
                        <Smartphone size={10} /> اسم الدخول: <span className="font-mono font-bold" dir="ltr">{r.handle}</span>
                      </p>
                    )}

                    <div className="mt-2.5 flex items-center gap-1.5">
                      {r.link && r.stat && (
                        <Link
                          to={`/teacher/students/${r.link.studentId}`}
                          className="tap-44 flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#F5F7FF] text-[#4338CA] px-3 py-2 text-[11px] font-bold"
                        >
                          ملف الطالب <ChevronLeft size={13} />
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => setForm({ mode: 'edit', student: r })}
                        className="tap-44 inline-flex items-center gap-1 rounded-xl bg-[#F5F7FF] text-[#4338CA] px-3 py-2 text-[11px] font-bold"
                      >
                        <Pencil size={12} /> تعديل
                      </button>
                      {confirmId === r.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => remove(r)}
                            disabled={busy === r.id}
                            className="tap-44 rounded-xl bg-[#EF4444] text-white px-3 py-2 text-[11px] font-bold disabled:opacity-50"
                          >
                            تأكيد الحذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId('')}
                            className="tap-44 rounded-xl bg-[#F1F5F9] text-[#475569] px-3 py-2 text-[11px] font-bold"
                          >
                            إلغاء
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmId(r.id)}
                          className="tap-44 w-9 h-9 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center"
                          aria-label="حذف"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* قرّاء بلا كشف */}
        {unlisted.length > 0 && (
          <section className="mt-4 anim-up rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft" style={{ animationDelay: '180ms' }}>
            <h2 className="font-display t-section text-[#172554] flex items-center gap-2">
              <FileText size={16} className="text-[#0D9488]" /> قرّاء لديهم محاولات وليسوا في الكشف
            </h2>
            <p className="text-[11px] text-[#64748B] mt-1">
              هؤلاء قرأوا وهم مسجّلون الدخول. أضفهم إلى الكشف لتحصل على رمز خاص لكل منهم ويُربط حسابه.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {unlisted.slice(0, 12).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => addUnlisted(s)}
                  disabled={!!joining[s.id]}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#E2E7F6] px-3 py-1.5 text-[11px] font-bold text-[#172554] hover:border-primary/40 disabled:opacity-50 transition"
                >
                  {joining[s.id] ? <Loader2 size={12} className="soft-spin" /> : <UserPlus size={12} className="text-[#4338CA]" />}
                  {s.name} · {s.count} محاولة
                </button>
              ))}
            </div>
          </section>
        )}

        <p className="mt-6 text-[11px] text-[#94A3B8] text-center leading-relaxed">
          الكشف وأكواد الانضمام يراها المعلم فقط. الطالب يدخل من أي جوال باسم الدخول ورمز المعلم، ولا يرى
          أكواد زملائه. الرمز يُعرض مرة واحدة — ولإعادة تعيينه افتح «إدارة الحسابات».
        </p>
      </div>

      {verify && (
        <VerifyEnrollmentModal
          item={verify}
          roster={roster}
          onClose={() => setVerify(null)}
          onDone={(m) => setMsg(m)}
        />
      )}

      {accounts && (
        <AccountsModal items={accounts} onClose={() => setAccounts(null)} />
      )}

      {form && (
        <StudentForm
          mode={form.mode}
          student={form.student}
          onClose={() => setForm(null)}
          onDone={(m) => { setMsg(m); setForm(null) }}
        />
      )}
    </div>
  )
}
