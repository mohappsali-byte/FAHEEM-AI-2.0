import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import {
  Users, UserPlus, Copy, Check, Trash2, Pencil, Clock, CheckCircle2, AlertCircle,
  Loader2, KeyRound, X, GraduationCap, ChevronLeft, Sparkles, UserCheck, Hash,
  ListPlus, ShieldQuestion, FileText, Smartphone, MessageCircle, UserCog, Send,
} from 'lucide-react'
import { share } from '../lib/share'
import { team } from '../lib/team'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import { toUserErrorMessage } from '../lib/_errors'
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
const ADD_STUDENT_DRAFT_KEY = '__faheem_add_student_draft'

function readStudentFormDraft() {
  try {
    if (typeof sessionStorage === 'undefined') return null
    const raw = sessionStorage.getItem(ADD_STUDENT_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

function writeStudentFormDraft(draft) {
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.setItem(ADD_STUDENT_DRAFT_KEY, JSON.stringify(draft))
  } catch { /* ignore */ }
}

function clearStudentFormDraft() {
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.removeItem(ADD_STUDENT_DRAFT_KEY)
  } catch { /* ignore */ }
}

function LevelPill({ levelId }) {
  const lv = LEVELS.find((l) => l.id === levelId) || LEVELS[0]
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
      style={{ background: lv.tint, color: lv.color }}
    >
      <span className="w-2 h-2 rounded-full" style={{ background: lv.color }} />
      {lv.name}
    </span>
  )
}

function CodeChip({ code, copied, onCopy }) {
  return (
    <button
      type="button"
      onClick={() => onCopy(code)}
      className="tap-44 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-extrabold tracking-wider text-[#0F172A] hover:border-indigo-500 transition"
      title="نسخ الرمز"
    >
      <KeyRound size={13} className="text-[#4F46E5]" />
      {code}
      {copied ? <Check size={13} className="text-[#10B981]" /> : <Copy size={13} className="text-slate-400" />}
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
      className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6 font-admin"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-lg bg-white rounded-t-3xl md:rounded-3xl p-6 shadow-2xl overflow-y-auto border border-slate-200"
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1.5rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#0D9488]">حساب دخول يعمل من أي جهاز</p>
            <h3 className="font-display font-extrabold text-xl text-[#0F172A] mt-0.5">بيانات الدخول للطلاب</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              أرسل هذه البيانات للطالب الآن — الرمز يُعرض مرة واحدة فقط لأسباب أمنية.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 transition"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          {items.map((item) => {
            const to = intlPhone(item.phone)
            return (
              <div key={item.handle} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <p className="font-bold text-sm text-[#0F172A]">{item.name}</p>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => copyText(item.handle, `${item.handle}-h`)}
                    className="tap-44 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-right hover:border-indigo-300 transition"
                  >
                    <span className="block text-[10px] text-slate-400 font-bold">اسم الدخول</span>
                    <span className="font-mono text-sm font-extrabold text-[#0F172A]" dir="ltr">{item.handle}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(item.pin, `${item.handle}-p`)}
                    className="tap-44 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-right hover:border-indigo-300 transition"
                  >
                    <span className="block text-[10px] text-slate-400 font-bold">رمز الدخول</span>
                    <span className="font-mono text-sm font-extrabold tracking-widest text-[#0F172A]" dir="ltr">{item.pin}</span>
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {to ? (
                    <button
                      type="button"
                      onClick={() => share.whatsapp(to, accountMessage(item))}
                      className="tap-44 inline-flex items-center gap-2 rounded-xl bg-[#25D366] text-white px-3.5 py-2 text-xs font-bold hover:brightness-95 transition shadow-xs"
                    >
                      <MessageCircle size={14} /> أرسل عبر واتساب
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => copyText(accountMessage(item), `${item.handle}-m`)}
                    className="tap-44 inline-flex items-center gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50 transition"
                  >
                    {copiedKey === `${item.handle}-m` ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    نسخ رسالة الترحيب
                  </button>
                </div>
                {copiedKey === `${item.handle}-h` || copiedKey === `${item.handle}-p` ? (
                  <p className="mt-1.5 text-[11px] font-bold text-emerald-700">تم النسخ بنجاح.</p>
                ) : null}
              </div>
            )
          })}
        </div>

        {items.length > 1 && (
          <button
            type="button"
            onClick={() => copyText(all, 'all')}
            className="tap-44 mt-4 w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition"
          >
            {copiedKey === 'all' ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
            نسخ بيانات جميع الطلاب دفعة واحدة
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="tap-44 mt-4 w-full rounded-2xl bg-[#0F172A] text-white px-5 py-3.5 text-xs font-bold hover:bg-slate-800 transition shadow-md"
        >
          إغلاق النافذة
        </button>
      </div>
    </div>,
    shell
  )
}

function StudentForm({ mode, student, draft, onClose, onDone }) {
  const isEdit = mode === 'edit'
  const [tab, setTab] = useState(!isEdit && draft?.tab ? draft.tab : mode === 'bulk' ? 'bulk' : 'one')
  const [name, setName] = useState(isEdit ? (student?.name || '') : (draft?.name || ''))
  const [grade, setGrade] = useState(isEdit ? (student?.grade || GRADES[0]) : (draft?.grade || GRADES[0]))
  const [level, setLevel] = useState(isEdit ? (student?.level || 'easy') : (draft?.level || 'easy'))
  const [note, setNote] = useState(isEdit ? (student?.note || '') : (draft?.note || ''))
  const [phone, setPhone] = useState(isEdit ? (student?.phone || '') : (draft?.phone || ''))
  const [bulk, setBulk] = useState(isEdit ? '' : (draft?.bulk || ''))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (isEdit) return
    writeStudentFormDraft({
      mode: tab === 'bulk' ? 'bulk' : 'add',
      tab,
      name,
      grade,
      level,
      note,
      phone,
      bulk,
    })
  }, [isEdit, tab, name, grade, level, note, phone, bulk])

  function handleDismiss() {
    if (!isEdit) clearStudentFormDraft()
    onClose()
  }

  const bulkNames = useMemo(
    () => bulk.split(/\n|،|,/).map((s) => s.trim()).filter(Boolean).slice(0, MAX_BULK),
    [bulk]
  )

  const shell = typeof document !== 'undefined' ? document.getElementById('app-shell') : null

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
        onDone({ kind: 'ok', text: `حُدّثت بيانات ${name.trim()}.` })
      } else {
        const row = await addStudent({ name, grade, level, note, phone })
        clearStudentFormDraft()
        onDone({ kind: 'ok', text: `أُضيف ${row.name} — رمز الانضمام: ${row.code}` })
      }
      onClose()
    } catch (err) {
      setError(toUserErrorMessage(err, 'تعذّرت العملية. حاول مرة أخرى.'))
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
      clearStudentFormDraft()
      onDone({
        kind: added.length ? 'ok' : 'err',
        text: failed
          ? `أُضيف ${added.length} طالباً، وتعذّر ${failed}.`
          : `أُضيف ${added.length} طالباً إلى الكشف بنجاح.`,
      })
      onClose()
    } catch (err) {
      setError(toUserErrorMessage(err, 'تعذّرت الإضافة. حاول مرة أخرى.'))
    } finally {
      setBusy('')
    }
  }

  if (!shell) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6 font-admin"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={handleDismiss}
    >
      <div
        className="w-full md:max-w-lg bg-white rounded-t-3xl md:rounded-3xl p-6 shadow-2xl overflow-y-auto border border-slate-200"
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1.5rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#0D9488]">إدارة السجل</p>
            <h3 className="font-display font-extrabold text-xl text-[#0F172A] mt-0.5">
              {isEdit ? 'تعديل بيانات الطالب' : 'إضافة طلاب الفصل'}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        {!isEdit && (
          <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
            <button
              type="button"
              onClick={() => setTab('one')}
              className={`rounded-xl py-2.5 text-xs font-bold transition ${tab === 'one' ? 'bg-white text-[#4F46E5] shadow-xs' : 'text-slate-600'}`}
            >
              طالب واحد
            </button>
            <button
              type="button"
              onClick={() => setTab('bulk')}
              className={`rounded-xl py-2.5 text-xs font-bold transition ${tab === 'bulk' ? 'bg-white text-[#4F46E5] shadow-xs' : 'text-slate-600'}`}
            >
              قائمة أسماء جماعية
            </button>
          </div>
        )}

        <div className="mt-5 space-y-4">
          {tab === 'one' || isEdit ? (
            <label className="block">
              <span className="text-xs font-bold text-slate-700">اسم الطالب الثلاثي</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: أحمد محمود علي"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
              />
            </label>
          ) : (
            <label className="block">
              <span className="text-xs font-bold text-slate-700">أسماء الطلاب (كل اسم في سطر مستقل)</span>
              <textarea
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
                rows={5}
                placeholder={'أحمد محمود\nسارة علي\nيوسف خالد'}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5] resize-y"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                {bulkNames.length ? `${bulkNames.length} اسماً جاهزاً للإضافة` : `حد أقصى ${MAX_BULK} اسماً في الدفعة الواحدة`}
              </span>
            </label>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-bold text-slate-700">الصف الدراسي</span>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
              >
                {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>

            <div>
              <span className="text-xs font-bold text-slate-700">المستوى المقترح</span>
              <div className="mt-1.5 flex gap-1.5">
                {LEVELS.map((lv) => (
                  <button
                    key={lv.id}
                    type="button"
                    onClick={() => setLevel(lv.id)}
                    className="flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition"
                    style={{
                      borderColor: level === lv.id ? lv.color : '#E2E8F0',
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

          <label className="block">
            <span className="text-xs font-bold text-slate-700">رقم واتساب ولي الأمر (اختياري)</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              dir="ltr"
              placeholder="9665xxxxxxxx"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5] text-left"
            />
          </label>

          {isEdit && (
            <label className="block">
              <span className="text-xs font-bold text-slate-700">ملاحظة عن الطالب</span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="ملاحظات توجيهية…"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
              />
            </label>
          )}

          {error && (
            <p className="text-xs font-bold text-red-600 flex items-center gap-1.5">
              <AlertCircle size={14} /> {error}
            </p>
          )}

          <button
            type="button"
            onClick={tab === 'bulk' && !isEdit ? submitBulk : submitOne}
            disabled={!!busy}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#4F46E5] text-white px-5 py-3.5 text-xs font-bold hover:bg-indigo-700 transition shadow-md disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
            {isEdit ? 'حفظ التعديلات' : tab === 'bulk' ? `إضافة ${bulkNames.length || ''} طالباً دفعة واحدة` : 'حفظ وإضافة الطالب'}
          </button>
        </div>
      </div>
    </div>,
    shell
  )
}

export default function TeacherStudents() {
  const { signedIn, isOwner } = useAuth()
  const canLoadTeacherData = Boolean(signedIn && isOwner)
  const { roster, enrollments, loading } = useRoster(canLoadTeacherData)
  const { data: attempts } = useLiveShared('attempts', {
    order: '-createdAt',
    enabled: canLoadTeacherData,
  })

  const [form, setForm] = useState(() => {
    const saved = readStudentFormDraft()
    return saved ? { mode: saved.mode || 'add', draft: saved } : null
  })
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [copied, setCopied] = useState('')
  const [confirmId, setConfirmId] = useState('')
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

  const queue = useMemo(() => [...requests, ...pending], [requests, pending])

  const rows = useMemo(
    () => roster.map((r) => {
      const link = linked.get(r.id) || null
      return { ...r, link, stat: link ? readerById.get(link.studentId) || null : null }
    }),
    [roster, linked, readerById]
  )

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
      flash('ok', `نُسخت ${rows.length} أكواد انضمام بنجاح.`)
    } catch {
      flash('err', 'تعذّر النسخ من المتصفح.')
    }
  }

  async function approve(item) {
    const match = roster.find((r) => r.code === item.code)
    setBusy(item.id)
    try {
      await approveEnrollment(item, match?.id || null, match?.code || item.code || '')
      flash('ok', `تم قبول الطالب بنجاح — اعتُمد انضمام ${item.studentName || 'الطالب'}.`)
    } catch (err) {
      flash('err', toUserErrorMessage(err, 'تعذّر اعتماد الطلب.'))
    } finally {
      setBusy('')
    }
  }

  async function reject(item) {
    if (!window.confirm(`هل أنت متأكد من رفض طلب الانضمام لـ ${item.studentName || 'الطالب'}؟`)) return
    setBusy(item.id)
    try {
      await rejectEnrollment(item.id)
      flash('ok', 'رُفض طلب الانضمام.')
    } catch (err) {
      flash('err', toUserErrorMessage(err, 'تعذّر رفض الطلب.'))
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
    } catch (err) {
      flash('err', toUserErrorMessage(err, 'تعذّر الحذف.'))
    } finally {
      setBusy('')
    }
  }

  async function makeAccount(row) {
    if (busy) return
    setBusy(row.id)
    try {
      const res = await createStudentAccount(row)
      setAccounts([{ name: row.name, phone: row.phone, handle: res.handle, pin: res.pin }])
      flash('ok', `أُنشئ حساب دخول لـ ${row.name}.`)
    } catch (err) {
      flash('err', toUserErrorMessage(err, 'تعذّر إنشاء الحساب.'))
    } finally {
      setBusy('')
    }
  }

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
      failed ? `أُنشئ ${made.length} حساباً وتَعذّر ${failed}.` : `أُنشئ ${made.length} حساباً بنجاح.`
    )
  }

  const noAccount = rows.filter((r) => !r.handle).length
  const USER_ROLES = [{ name: 'student', label: 'طالب' }]

  return (
    <div className="h-full overflow-y-auto font-admin bg-[#F8FAFC] p-4 md:p-8">
      <div className="mx-auto w-full max-w-7xl pb-12">
        <header className="flex flex-wrap items-end justify-between gap-4 bg-white p-6 md:p-8 rounded-3xl shadow-sm border border-slate-200">
          <div>
            <p className="text-xs font-bold text-[#0D9488]">إدارة الفصل والدراسة</p>
            <h1 className="text-2xl md:text-3xl font-display font-extrabold text-[#0F172A] mt-1">كشف الطلاب وحسابات الدخول</h1>
            <p className="text-xs md:text-sm text-slate-500 mt-1 leading-relaxed">
              أضف طلابك، وأنشئ لهم حسابات دخول آمنة برمز مكون من 6 أرقام ليدخلوا من أي جهاز بلا بريد إلكتروني.
            </p>
          </div>
          <div className="teacher-actions">
            <button
              type="button"
              onClick={() => setForm({ mode: 'add' })}
              className="teacher-action-button rounded-2xl bg-[#4F46E5] text-white hover:bg-indigo-700 transition shadow-md"
            >
              <UserPlus size={18} /> إضافة طالب جديد
            </button>
            <button
              type="button"
              onClick={() => setForm({ mode: 'bulk' })}
              className="teacher-action-button rounded-2xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition shadow-2xs"
            >
              <ListPlus size={18} className="text-[#0D9488]" /> قائمة أسماء
            </button>
            {noAccount > 0 && (
              <button
                type="button"
                onClick={makeAllAccounts}
                disabled={bulkBusy}
                className="teacher-action-button rounded-2xl bg-[#0D9488] text-white hover:bg-[#0F766E] transition shadow-md disabled:opacity-60"
              >
                {bulkBusy ? <Loader2 size={18} className="animate-spin" /> : <Smartphone size={18} />}
                {bulkBusy ? 'جارٍ الإنشاء…' : `توليد حسابات لـ ${noAccount} طالباً`}
              </button>
            )}
            <button
              type="button"
              onClick={() => team.openAdmin({ userRoles: USER_ROLES })}
              className="teacher-action-button rounded-2xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition shadow-2xs"
            >
              <UserCog size={18} className="text-[#4F46E5]" /> إدارة الحسابات
            </button>
          </div>
        </header>

        {msg && (
          <div className={`mt-4 p-4 rounded-2xl text-xs font-bold flex items-center gap-2 ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
            {msg.kind === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />} {msg.text}
          </div>
        )}

        <section className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs">
            <p className="text-xs font-bold text-slate-500">إجمالي طلاب الكشف</p>
            <p className="text-3xl font-display font-extrabold text-[#0F172A] mt-2">{roster.length}</p>
          </div>
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs">
            <p className="text-xs font-bold text-slate-500">المنضمّون بحساباتهم</p>
            <p className="text-3xl font-display font-extrabold text-[#0D9488] mt-2">{joinedCount}</p>
          </div>
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs">
            <p className="text-xs font-bold text-slate-500">بانتظار تأكيدك</p>
            <p className="text-3xl font-display font-extrabold text-amber-600 mt-2">{queue.length}</p>
          </div>
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs">
            <p className="text-xs font-bold text-slate-500">قرّاء نشطون</p>
            <p className="text-3xl font-display font-extrabold text-indigo-600 mt-2">{readers.length}</p>
          </div>
        </section>

        {/* طلبات الانضمام */}
        {queue.length > 0 && (
          <section className="mt-6 rounded-3xl bg-amber-50/80 border border-amber-200 p-6 shadow-xs">
            <h2 className="font-display font-bold text-base text-amber-900 flex items-center gap-2">
              <ShieldQuestion size={18} className="text-amber-600" /> طلبات الانضمام المعلقة ({queue.length})
            </h2>
            <div className="mt-4 space-y-3">
              {queue.map((item) => {
                const match = roster.find((r) => r.code === item.code)
                const isRequest = item.status === 'requested'
                return (
                  <div key={item.id} className="rounded-2xl bg-white border border-amber-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center text-xs font-extrabold">
                        {String(item.studentName || 'طا').slice(0, 2)}
                      </span>
                      <div>
                        <p className="font-bold text-sm text-[#0F172A]">{item.studentName || 'طالب'}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {isRequest ? 'طلب انضمام جديد' : `الرمز: ${item.code} ${match ? `· يطابق ${match.name}` : ''}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => approve(item)}
                        disabled={busy === item.id}
                        className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition disabled:opacity-50 inline-flex items-center gap-1.5"
                      >
                        {busy === item.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} قبول الطالب
                      </button>
                      <button
                        type="button"
                        onClick={() => reject(item)}
                        disabled={busy === item.id}
                        className="px-4 py-2 rounded-xl bg-red-50 text-red-600 border border-red-200 text-xs font-bold hover:bg-red-100 transition disabled:opacity-50"
                      >
                        رفض الطلب
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* الكشف */}
        <section className="mt-6 bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-6 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-display font-bold text-base text-[#0F172A] flex items-center gap-2">
              <Users size={18} className="text-[#4F46E5]" /> جدول الكشف وأكواد الطلاب
            </h2>
            {rows.length > 0 && (
              <button
                type="button"
                onClick={copyAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition"
              >
                <Copy size={14} /> نسخ كل الأكواد
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">جاري التحميل...</div>
          ) : rows.length === 0 ? (
            <div className="p-12 text-center">
              <Users size={40} className="mx-auto text-slate-300" />
              <p className="text-sm font-bold text-slate-700 mt-3">الكشف فارغ تماماً</p>
              <p className="text-xs text-slate-500 mt-1">أضف أول طالب لبدء متابعة القراءة.</p>
              <button
                type="button"
                onClick={() => setForm({ mode: 'add' })}
                className="mt-4 px-5 py-2.5 rounded-full bg-[#4F46E5] text-white text-xs font-bold"
              >
                إضافة أول طالب
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="text-[11px] font-bold text-slate-500 bg-slate-50 border-b border-slate-200">
                    <th className="py-3.5 px-6">الطالب</th>
                    <th className="py-3.5 px-4">المستوى</th>
                    <th className="py-3.5 px-4">رمز الانضمام والحساب</th>
                    <th className="py-3.5 px-4">حالة الانضمام</th>
                    <th className="py-3.5 px-4">المحاولات</th>
                    <th className="py-3.5 px-4">المتوسط</th>
                    <th className="py-3.5 px-6 text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-3">
                          <span className="w-9 h-9 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-extrabold text-xs">
                            {String(r.name).slice(0, 2)}
                          </span>
                          <div>
                            <p className="font-bold text-[#0F172A]">{r.name}</p>
                            <p className="text-[10px] text-slate-400">{r.grade || '—'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-4"><LevelPill levelId={r.level} /></td>
                      <td className="py-4 px-4">
                        <CodeChip code={r.code} copied={copied === r.code} onCopy={copyCode} />
                        {r.handle && (
                          <span className="block mt-1 text-[10px] font-mono text-emerald-700 font-bold" dir="ltr">
                            @{r.handle}
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        {r.link ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full text-[10px] font-bold">
                            <CheckCircle2 size={12} /> منضمّ
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full text-[10px] font-bold">
                            <Clock size={12} /> لم ينضم
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4 font-semibold">{r.stat ? r.stat.count : '—'}</td>
                      <td className="py-4 px-4">
                        {r.stat ? (
                          <span className="px-2.5 py-1 rounded-xl font-extrabold text-xs" style={{ background: r.stat.avg >= 85 ? '#ECFDF5' : '#FFFBEB', color: r.stat.avg >= 85 ? '#047857' : '#B45309' }}>
                            {r.stat.avg}%
                          </span>
                        ) : '—'}
                      </td>
                      <td className="py-4 px-6 text-left">
                        <div className="flex items-center justify-end gap-1.5">
                          {!r.handle && (
                            <button
                              type="button"
                              onClick={() => makeAccount(r)}
                              disabled={busy === r.id}
                              className="px-2.5 py-1.5 rounded-xl bg-teal-50 text-teal-700 text-[11px] font-bold hover:bg-teal-100 transition"
                            >
                              حساب دخول
                            </button>
                          )}
                          {r.link && r.stat && (
                            <Link to={`/teacher/students/${r.link.studentId}`} className="px-2.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                              الملف
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => setForm({ mode: 'edit', student: r })}
                            className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 transition"
                            title="تعديل"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => remove(r)}
                            disabled={busy === r.id}
                            className="p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition"
                            title="حذف"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {form && <StudentForm mode={form.mode} student={form.student} draft={form.draft} onClose={() => setForm(null)} onDone={(m) => flash(m.kind, m.text)} />}
        {accounts && <AccountsModal items={accounts} onClose={() => setAccounts(null)} />}
      </div>
    </div>
  )
}
