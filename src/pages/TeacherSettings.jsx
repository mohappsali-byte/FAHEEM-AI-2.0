import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2, Shield, UserCheck, Loader2, AlertCircle, KeyRound,
  RefreshCw, Plus, Copy, Check, Ban,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useTeacherProfile } from '../lib/teacherProfile'
import { getTeacherAuthHeaders } from '../lib/_headers'
import { sdkFetch } from '../lib/_fetch'
import { toUserErrorMessage } from '../lib/_errors'
import { refreshTeacherSession } from '../lib/auth'

const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE) || ''

function formatShortDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(iso)
  }
}

export default function TeacherSettings() {
  const { user, isAdminOwner } = useAuth()
  const { name: teacherName, save: saveProfile } = useTeacherProfile()
  const [nameInput, setNameInput] = useState(teacherName)
  const [notifs, setNotifs] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  const [codesLoading, setCodesLoading] = useState(true)
  const [codesData, setCodesData] = useState({ teachers: [], codes: [] })
  const [codeActionBusy, setCodeActionBusy] = useState(false)
  const [revealedCode, setRevealedCode] = useState(null)
  const [copied, setCopied] = useState(false)
  const [confirmRevokeId, setConfirmRevokeId] = useState(null)

  const [newTeacherName, setNewTeacherName] = useState('')
  const [newCodeLabel, setNewCodeLabel] = useState('')
  const [newTeacherRole, setNewTeacherRole] = useState('teacher')

  useEffect(() => {
    setNameInput(teacherName)
  }, [teacherName])

  const loadCodes = useCallback(async () => {
    setCodesLoading(true)
    try {
      const res = await sdkFetch(`${API_BASE}/api/teacher-auth/codes`, {
        method: 'GET',
        headers: getTeacherAuthHeaders(),
        credentials: 'include',
      }, { route: 'teacher-auth/codes' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setCodesData({
          teachers: Array.isArray(data.teachers) ? data.teachers : [],
          codes: Array.isArray(data.codes) ? data.codes : [],
        })
      }
    } catch {
      /* ignore transient fetch error */
    } finally {
      setCodesLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCodes()
  }, [loadCodes, user?.id])

  async function handleSave(e) {
    e.preventDefault()
    if (busy) return
    const trimmed = nameInput.trim()
    if (!trimmed) {
      setMsg({ kind: 'err', text: 'يرجى إدخال اسم صحيح للمعلم.' })
      return
    }

    setBusy(true)
    setMsg(null)
    try {
      await saveProfile({ name: trimmed })
      setMsg({ kind: 'ok', text: 'تم حفظ بياناتك بنجاح.' })
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'حدث خطأ أثناء الحفظ. يرجى المحاولة مرة أخرى.') })
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateTeacherCode(e) {
    e.preventDefault()
    if (codeActionBusy) return
    const cleanName = newTeacherName.trim()
    if (!cleanName) {
      setMsg({ kind: 'err', text: 'يرجى إدخال اسم المعلم لإنشاء رمز الدخول.' })
      return
    }
    setCodeActionBusy(true)
    setMsg(null)
    try {
      const res = await sdkFetch(`${API_BASE}/api/teacher-auth/codes/create`, {
        method: 'POST',
        headers: getTeacherAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          displayName: cleanName,
          role: newTeacherRole,
          label: newCodeLabel.trim() || 'رمز دخول',
        }),
      }, { route: 'teacher-auth/codes/create' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMsg({ kind: 'err', text: data?.error || 'تعذر إنشاء رمز المعلم.' })
        return
      }
      setRevealedCode({
        teacherName: data.teacher?.displayName || cleanName,
        teacherId: data.teacher?.id || '',
        code: data.plaintextCode,
        actionLabel: 'تم إنشاء رمز دخول جديد للمعلم',
      })
      setCopied(false)
      setNewTeacherName('')
      setNewCodeLabel('')
      setNewTeacherRole('teacher')
      await loadCodes()
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذر الاتصال بالخادم.') })
    } finally {
      setCodeActionBusy(false)
    }
  }

  async function handleRotateCode(targetTeacherId, targetTeacherName) {
    if (codeActionBusy) return
    setCodeActionBusy(true)
    setMsg(null)
    setConfirmRevokeId(null)
    try {
      const res = await sdkFetch(`${API_BASE}/api/teacher-auth/codes/rotate`, {
        method: 'POST',
        headers: getTeacherAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ teacherId: targetTeacherId }),
      }, { route: 'teacher-auth/codes/rotate' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMsg({ kind: 'err', text: data?.error || 'تعذر تجديد رمز الدخول.' })
        return
      }
      if (data.user && data.token && targetTeacherId === user?.id) {
        refreshTeacherSession(data.user, data.token)
      }
      setRevealedCode({
        teacherName: targetTeacherName || user?.displayName || 'المعلم',
        teacherId: targetTeacherId,
        code: data.plaintextCode,
        actionLabel: 'تم تجديد رمز الدخول وإلغاء الرمز السابق',
      })
      setCopied(false)
      await loadCodes()
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذر الاتصال بالخادم.') })
    } finally {
      setCodeActionBusy(false)
    }
  }

  async function handleRevokeCode(codeId) {
    if (codeActionBusy) return
    setCodeActionBusy(true)
    setMsg(null)
    try {
      const res = await sdkFetch(`${API_BASE}/api/teacher-auth/codes/revoke`, {
        method: 'POST',
        headers: getTeacherAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ codeId }),
      }, { route: 'teacher-auth/codes/revoke' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMsg({ kind: 'err', text: data?.error || 'تعذر إلغاء الرمز.' })
        return
      }
      setConfirmRevokeId(null)
      setMsg({ kind: 'ok', text: 'تم إلغاء رمز الدخول بنجاح وإبطال الجلسات المرتبطة به.' })
      await loadCodes()
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذر الاتصال بالخادم.') })
    } finally {
      setCodeActionBusy(false)
    }
  }

  async function handleCopyCode(text) {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2500)
      }
    } catch { /* ignore */ }
  }

  const activeCodes = codesData.codes.filter((c) => c.status === 'active')
  const revokedCodes = codesData.codes.filter((c) => c.status !== 'active').slice(0, 8)

  return (
    <div className="h-full overflow-y-auto font-admin bg-[#F8FAFC] p-4 sm:p-6 md:p-8">
      <div className="mx-auto w-full max-w-4xl pb-16 space-y-6">
        <header className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-slate-200">
          <p className="text-xs font-bold text-[#0D9488]">إدارة المنصة والإعدادات</p>
          <h1 className="text-2xl sm:text-3xl font-display font-extrabold text-[#0F172A] mt-1">الملف الشخصي وإعدادات المعلم</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
            تخصيص اسم المعلم، وإدارة رموز الدخول الآمنة، وتفضيلات الفصل.
          </p>
        </header>

        {msg && (
          <div className={`p-4 rounded-2xl text-xs font-bold flex items-center gap-2 ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
            {msg.kind === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{msg.text}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-6">
          <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-slate-200 space-y-4">
            <h2 className="font-display font-bold text-base text-[#0F172A] flex items-center gap-2">
              <Shield size={18} className="text-[#4F46E5]" /> بيانات الملف الشخصي
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">اسم المعلم (يظهر في الترحيب والتقارير)</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={e => setNameInput(e.target.value)}
                  placeholder="مثال: محمد عبدالله"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:text-sm text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">معرّف حساب المعلم والصلاحية</label>
                <input
                  type="text"
                  disabled
                  value={`${user?.id || '—'} · ${isAdminOwner ? 'المعلم المشرف' : 'معلم'}`}
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-xs sm:text-sm text-slate-600 cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-slate-200 space-y-4">
            <h2 className="font-display font-bold text-base text-[#0F172A] flex items-center gap-2">
              <UserCheck size={18} className="text-[#0D9488]" /> تفضيلات الفصل والانضمام
            </h2>
            <div className="space-y-3">
              <label className="flex items-start sm:items-center gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-100 cursor-pointer">
                <input type="checkbox" defaultChecked className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 mt-0.5 sm:mt-0" />
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#0F172A]">قبول طلبات الانضمام التلقائية عبر رمز الطالب</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">السماح للطالب بالانضمام فور إدخاله رمز الفصل الصحيح.</p>
                </div>
              </label>

              <label className="flex items-start sm:items-center gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifs}
                  onChange={e => setNotifs(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 mt-0.5 sm:mt-0"
                />
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#0F172A]">إشعارات المحاولات الجديدة</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">تنبيه المعلم عند اكتمال محاولة قراءة جديدة من الطلاب.</p>
                </div>
              </label>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={busy}
                className="tap-44 px-8 py-3 rounded-full bg-[#0F172A] text-white text-xs sm:text-sm font-bold hover:bg-slate-800 transition shadow-md disabled:opacity-50 inline-flex items-center gap-2"
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                {busy ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          </div>
        </form>

        {/* إدارة رموز دخول المعلم المحمية */}
        <section className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-slate-200 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base text-[#0F172A] flex items-center gap-2">
                <KeyRound size={18} className="text-[#4F46E5]" /> إدارة رموز دخول المعلم
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                تُحفظ الرموز بصورة مجزأة وآمنة على الخادم ولا تُعرض مجدداً بعد إنشائها.
              </p>
            </div>
            {user?.id && (
              <button
                type="button"
                disabled={codeActionBusy}
                onClick={() => handleRotateCode(user.id, teacherName)}
                className="tap-44 inline-flex items-center gap-2 rounded-full bg-[#4F46E5] text-white px-5 py-2.5 text-xs font-bold hover:bg-[#4338CA] transition disabled:opacity-50"
              >
                <RefreshCw size={14} className={codeActionBusy ? 'animate-spin' : ''} />
                <span>تغيير / تجديد رمزي</span>
              </button>
            )}
          </div>

          {revealedCode && (
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-amber-900">{revealedCode.actionLabel}</p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    المعلم: {revealedCode.teacherName} ({revealedCode.teacherId})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRevealedCode(null)}
                  className="text-xs font-bold text-amber-800 hover:underline"
                >
                  إخفاء
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <code
                  dir="ltr"
                  className="flex-1 min-w-[200px] rounded-xl border border-amber-200 bg-white px-4 py-2.5 text-center text-sm sm:text-base font-extrabold tracking-widest text-[#0F172A] select-all"
                >
                  {revealedCode.code}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyCode(revealedCode.code)}
                  className="tap-44 inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] text-white px-4 py-2.5 text-xs font-bold hover:bg-slate-800 transition"
                >
                  {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  <span>{copied ? 'تم النسخ' : 'نسخ الرمز'}</span>
                </button>
              </div>
              <p className="text-[11px] font-bold text-amber-900">
                تنبيه أمني: انسخ هذا الرمز واحفظه في مكان آمن الآن — لن يظهر بالكامل مرة أخرى.
              </p>
            </div>
          )}

          {isAdminOwner && (
            <form onSubmit={handleCreateTeacherCode} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-3">
              <p className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                <Plus size={15} className="text-[#0D9488]" /> إنشاء رمز دخول لمعلم جديد
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={newTeacherName}
                  onChange={e => setNewTeacherName(e.target.value)}
                  placeholder="اسم المعلم (مثال: أ. سارة)"
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
                />
                <input
                  type="text"
                  value={newCodeLabel}
                  onChange={e => setNewCodeLabel(e.target.value)}
                  placeholder="وصف الرمز (اختياري)"
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
                />
                <select
                  value={newTeacherRole}
                  onChange={e => setNewTeacherRole(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
                >
                  <option value="teacher">معلم</option>
                  <option value="owner">معلم مشرف</option>
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={codeActionBusy}
                  className="tap-44 inline-flex items-center gap-1.5 rounded-full bg-[#0D9488] text-white px-5 py-2.5 text-xs font-bold hover:bg-[#0F766E] transition disabled:opacity-50"
                >
                  <Plus size={14} />
                  <span>إنشاء رمز دخول فريد</span>
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-600">الرموز النشطة</h3>
            {codesLoading ? (
              <div className="py-6 flex items-center justify-center text-slate-400 text-xs gap-2">
                <Loader2 size={16} className="animate-spin" /> جارٍ تحميل الرموز...
              </div>
            ) : activeCodes.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">لا توجد رموز نشطة مسجلة.</p>
            ) : (
              <div className="space-y-2.5">
                {activeCodes.map((c) => {
                  const isSelf = c.teacherId === user?.id
                  const canManageRow = isAdminOwner || isSelf
                  return (
                    <div
                      key={c.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs sm:text-sm font-bold text-[#0F172A]">{c.teacherName}</span>
                          <span className="rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-[10px] font-bold">
                            {c.teacherRole === 'owner' ? 'مشرف' : 'معلم'}
                          </span>
                          <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 text-[10px] font-bold">
                            نشط
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 font-mono" dir="ltr">
                          {c.codePrefix}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {c.label} · أُنشئ: {formatShortDate(c.createdAt)} · آخر استخدام: {formatShortDate(c.lastUsedAt)}
                        </p>
                      </div>

                      {canManageRow && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={codeActionBusy}
                            onClick={() => handleRotateCode(c.teacherId, c.teacherName)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-[#0F172A] hover:border-[#4F46E5] transition disabled:opacity-50"
                          >
                            <RefreshCw size={13} />
                            <span>تجديد</span>
                          </button>

                          {!isSelf && (
                            confirmRevokeId === c.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={codeActionBusy}
                                  onClick={() => handleRevokeCode(c.id)}
                                  className="rounded-xl bg-red-600 text-white px-3 py-2 text-xs font-bold hover:bg-red-700 transition"
                                >
                                  تأكيد الإلغاء
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevokeId(null)}
                                  className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold text-slate-600"
                                >
                                  تراجع
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={codeActionBusy}
                                onClick={() => setConfirmRevokeId(c.id)}
                                className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100 transition disabled:opacity-50"
                              >
                                <Ban size={13} />
                                <span>إلغاء</span>
                              </button>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {revokedCodes.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <h3 className="text-xs font-bold text-slate-400">سجل الرموز الملغاة</h3>
                <div className="space-y-1.5">
                  {revokedCodes.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500"
                    >
                      <span>{c.teacherName} · <code dir="ltr">{c.codePrefix}</code> ({c.label})</span>
                      <span>أُلغي: {formatShortDate(c.revokedAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
