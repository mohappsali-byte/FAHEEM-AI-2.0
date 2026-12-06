import { useState, useMemo } from 'react'
import { ClipboardCheck, Plus, Trash2, Search, BookOpen, User, Users, Calendar, CheckCircle2, AlertCircle } from 'lucide-react'
import { useAssignments, removeAssignment, assignText, resolveTargetStudentId } from '../assignments'
import { useTextLibrary } from '../texts'
import { useRoster } from '../students'
import { useAuth } from '../hooks/useAuth'
import { toUserErrorMessage } from '../lib/_errors'
import { shortDate } from '../components/AttemptCard'

export default function TeacherAssignments() {
  const { user, signedIn, isOwner } = useAuth()
  const canLoadTeacherData = Boolean(signedIn && isOwner)
  const { assignments, loading } = useAssignments(canLoadTeacherData ? undefined : null)
  const { texts } = useTextLibrary()
  const { roster, enrollments } = useRoster(canLoadTeacherData)

  const [search, setSearch] = useState('')
  const [selectedText, setSelectedText] = useState('')
  const [targetMode, setTargetMode] = useState('one') // 'one' | 'group' | 'all'
  const [selectedStudent, setSelectedStudent] = useState('') // roster id
  const [selectedGroup, setSelectedGroup] = useState([]) // roster ids
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  const rosterTargets = useMemo(() => {
    return (roster || []).map((r) => ({
      ...r,
      targetStudentId: resolveTargetStudentId(r, enrollments, user?.id),
    }))
  }, [roster, enrollments, user?.id])

  const linkedTargets = useMemo(
    () => rosterTargets.filter((r) => !!r.targetStudentId),
    [rosterTargets]
  )

  const filtered = useMemo(() => {
    return (assignments || []).filter(a => {
      const q = search.toLowerCase()
      return (
        (a.title || '').toLowerCase().includes(q) ||
        (a.studentName || '').toLowerCase().includes(q) ||
        (a.topic || '').toLowerCase().includes(q)
      )
    })
  }, [assignments, search])

  function toggleGroupStudent(rosterId) {
    setSelectedGroup((prev) =>
      prev.includes(rosterId) ? prev.filter((id) => id !== rosterId) : [...prev, rosterId]
    )
  }

  async function handleAssign(e) {
    e.preventDefault()
    if (!selectedText) {
      setMsg({ kind: 'err', text: 'اختر نصاً أولاً من المكتبة.' })
      return
    }
    const tObj = texts.find(t => t.id === selectedText)
    if (!tObj) {
      setMsg({ kind: 'err', text: 'النص المحدد غير موجود.' })
      return
    }

    let recipients = []
    if (targetMode === 'one') {
      if (!selectedStudent) {
        setMsg({ kind: 'err', text: 'اختر طالباً واحداً محدداً لإسناد الواجب إليه.' })
        return
      }
      const rObj = rosterTargets.find(r => r.id === selectedStudent)
      if (!rObj) {
        setMsg({ kind: 'err', text: 'الطالب المحدد غير موجود في الكشف.' })
        return
      }
      if (!rObj.targetStudentId) {
        setMsg({ kind: 'err', text: `الطالب ${rObj.name} لم ينضم بحساب دخول بعد — أنشئ له حساباً من قائمة «طلابي» أولاً.` })
        return
      }
      recipients = [rObj]
    } else if (targetMode === 'group') {
      if (selectedGroup.length === 0) {
        setMsg({ kind: 'err', text: 'حدد طالباً واحداً على الأقل من القائمة.' })
        return
      }
      const chosen = rosterTargets.filter(r => selectedGroup.includes(r.id))
      const unlinked = chosen.filter(r => !r.targetStudentId)
      if (unlinked.length > 0) {
        setMsg({
          kind: 'err',
          text: `الطلاب التاليون لم ينضموا بحساب دخول بعد: ${unlinked.map(u => u.name).join('، ')}.`,
        })
        return
      }
      recipients = chosen
    } else if (targetMode === 'all') {
      if (!linkedTargets.length) {
        setMsg({ kind: 'err', text: 'لا يوجد طلاب منضمون بحسابات دخول لإسناد الواجب إليهم.' })
        return
      }
      recipients = linkedTargets
    } else {
      setMsg({ kind: 'err', text: 'اختر نوع المستهدف (طالب واحد أو مجموعة أو جميع الطلاب).' })
      return
    }

    // Deduplicate by resolved targetStudentId so each student account receives one isolated record
    const uniqueRecipients = []
    const seenIds = new Set()
    for (const r of recipients) {
      if (!r.targetStudentId || seenIds.has(r.targetStudentId)) continue
      seenIds.add(r.targetStudentId)
      uniqueRecipients.push(r)
    }

    if (!uniqueRecipients.length) {
      setMsg({ kind: 'err', text: 'لا توجد حسابات طلاب صالحة للإرسال.' })
      return
    }

    setBusy(true)
    setMsg(null)
    try {
      for (const r of uniqueRecipients) {
        await assignText({
          studentId: r.targetStudentId,
          studentName: r.name,
          text: tObj,
          note,
        })
      }
      if (targetMode === 'one') {
        setMsg({ kind: 'ok', text: `أُسند النص بنجاح إلى الطالب ${uniqueRecipients[0].name} فقط.` })
        setSelectedStudent('')
      } else if (targetMode === 'group') {
        setMsg({ kind: 'ok', text: `أُسند النص بنجاح إلى المجموعة المحددة (${uniqueRecipients.length} طلاب).` })
        setSelectedGroup([])
      } else {
        const skipped = rosterTargets.length - uniqueRecipients.length
        setMsg({
          kind: 'ok',
          text: skipped > 0
            ? `أُسند النص إلى جميع الطلاب المنضمين (${uniqueRecipients.length} طالباً)، وتُخطّي ${skipped} لم ينضموا بعد.`
            : `أُسند النص إلى جميع طلاب الفصل (${uniqueRecipients.length} طالباً).`,
        })
      }
      setNote('')
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر إسناد الواجب. حاول مرة أخرى.') })
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('هل تريد حذف هذا الواجب؟')) return
    try {
      await removeAssignment(id)
      setMsg({ kind: 'ok', text: 'حُذف الواجب.' })
    } catch (err) {
      setMsg({ kind: 'err', text: toUserErrorMessage(err, 'تعذّر الحذف.') })
    }
  }

  return (
    <div className="h-full overflow-y-auto font-admin bg-[#F1F5F9] p-4 md:p-8">
      <div className="mx-auto w-full max-w-6xl">
        <header className="flex flex-wrap items-end justify-between gap-3 bg-white p-6 rounded-3xl shadow-sm border border-slate-200">
          <div>
            <p className="text-xs font-bold text-[#0D9488]">إدارة الفصل</p>
            <h1 className="text-2xl font-display font-extrabold text-[#0F172A] mt-1">الواجبات التعليمية</h1>
            <p className="text-xs text-slate-500 mt-1">إسناد نصوص القراءة المحددة للطلاب ومتابعة الواجبات المرسلة.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">
              <ClipboardCheck size={14} /> {assignments.length} واجب مسند
            </span>
          </div>
        </header>

        {msg && (
          <div className={`mt-4 p-4 rounded-2xl flex items-center gap-2 text-xs font-bold ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
            {msg.kind === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            {msg.text}
          </div>
        )}

        {/* نموذج إسناد واجب جديد */}
        <div className="mt-6 bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
          <h2 className="text-lg font-display font-bold text-[#0F172A] mb-4 flex items-center gap-2">
            <Plus size={18} className="text-[#4F46E5]" /> إسناد واجب جديد
          </h2>
          <form onSubmit={handleAssign} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">اختر النص التعليمي</label>
              <select
                value={selectedText}
                onChange={e => setSelectedText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
              >
                <option value="">-- اختر نصاً من المكتبة --</option>
                {texts.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.title} (مستوى {t.level || 'سهل'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">المستهدف بالواجب</label>
              <div className="grid grid-cols-3 gap-1.5 mb-2">
                <button
                  type="button"
                  onClick={() => setTargetMode('one')}
                  className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition flex items-center justify-center gap-1 ${
                    targetMode === 'one'
                      ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <User size={12} /> طالب واحد
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('group')}
                  className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition flex items-center justify-center gap-1 ${
                    targetMode === 'group'
                      ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Users size={12} /> مجموعة
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('all')}
                  className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition ${
                    targetMode === 'all'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  جميع الفصل
                </button>
              </div>

              {targetMode === 'one' && (
                <select
                  value={selectedStudent}
                  onChange={e => setSelectedStudent(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
                >
                  <option value="">-- اختر طالباً محدداً --</option>
                  {rosterTargets.map(r => (
                    <option key={r.id} value={r.id} disabled={!r.targetStudentId}>
                      {r.name} ({r.grade || 'طالب'}){r.targetStudentId ? '' : ' — لم ينضم بحساب'}
                    </option>
                  ))}
                </select>
              )}

              {targetMode === 'group' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 max-h-40 overflow-y-auto space-y-1.5">
                  {rosterTargets.length === 0 ? (
                    <p className="text-[11px] text-slate-500">لا يوجد طلاب في الكشف.</p>
                  ) : (
                    rosterTargets.map(r => {
                      const checked = selectedGroup.includes(r.id)
                      return (
                        <label
                          key={r.id}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs cursor-pointer ${
                            r.targetStudentId ? 'hover:bg-white' : 'opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!r.targetStudentId}
                              onChange={() => toggleGroupStudent(r.id)}
                              className="rounded border-slate-300 text-[#4F46E5]"
                            />
                            <span className="font-bold text-[#0F172A]">{r.name}</span>
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {r.targetStudentId ? (r.grade || 'طالب') : 'غير منضم'}
                          </span>
                        </label>
                      )
                    })
                  )}
                </div>
              )}

              {targetMode === 'all' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">
                  سيصل هذا الواجب إلى جميع طلاب الفصل المنضمين ({linkedTargets.length} طالباً).
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظة للمعلم (اختياري)</label>
              <input
                type="text"
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="مثال: يرجى التركيز على الحركات..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
              />
            </div>

            <div className="md:col-span-3 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="tap-44 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#4F46E5] text-white text-xs font-bold hover:bg-indigo-700 transition disabled:opacity-50 shadow-md"
              >
                <Plus size={16} />
                {busy
                  ? 'جارٍ الإسناد...'
                  : targetMode === 'one'
                    ? 'إسناد للطالب المحدد'
                    : targetMode === 'group'
                      ? `إسناد للمجموعة (${selectedGroup.length})`
                      : `إسناد لجميع الفصل (${linkedTargets.length})`}
              </button>
            </div>
          </form>
        </div>

        {/* قائمة الواجبات المسندة */}
        <div className="mt-6 bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-3">
            <h3 className="font-display font-bold text-[#0F172A] flex items-center gap-2">
              <ClipboardCheck size={18} className="text-[#0D9488]" /> سجل الواجبات المسندة
            </h3>
            <div className="relative">
              <Search size={15} className="absolute right-3 top-3 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="بحث في الواجبات..."
                className="w-56 pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
              />
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">جاري التحميل...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center">
              <ClipboardCheck size={36} className="mx-auto text-slate-300" />
              <p className="text-sm font-bold text-slate-700 mt-2">لا توجد واجبات مسندة حالياً</p>
              <p className="text-xs text-slate-500 mt-1">قم بإسناد نصوص للطلاب لتظهر هنا.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse min-w-[700px]">
                <thead>
                  <tr className="bg-slate-100/80 text-[11px] font-bold text-slate-600 border-b border-slate-200">
                    <th className="py-3.5 px-5 font-bold">النص</th>
                    <th className="py-3.5 px-4 font-bold">الطالب</th>
                    <th className="py-3.5 px-4 font-bold">المستوى</th>
                    <th className="py-3.5 px-4 font-bold">الملاحظة</th>
                    <th className="py-3.5 px-4 font-bold">التاريخ</th>
                    <th className="py-3.5 px-5 text-left font-bold">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {filtered.map(a => (
                    <tr key={a.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-5 align-middle">
                        <div className="inline-flex items-center gap-2 font-bold text-[#0F172A]">
                          <BookOpen size={15} className="text-[#4F46E5] shrink-0" />
                          <span>{a.title}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-middle">
                        <div className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                          <User size={13} className="text-slate-400 shrink-0" />
                          <span>{a.studentName || 'طالب'}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-middle">
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold inline-block">
                          {a.levelName || 'سهل'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-middle text-slate-500 max-w-[180px] truncate">
                        {a.note || '—'}
                      </td>
                      <td className="py-3.5 px-4 align-middle text-slate-400">
                        <div className="inline-flex items-center gap-1">
                          <Calendar size={13} className="shrink-0" />
                          <span>{shortDate(a.at || a.createdAt)}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-5 align-middle text-left">
                        <button
                          type="button"
                          onClick={() => handleDelete(a.id)}
                          className="p-1.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition inline-flex items-center justify-center"
                          title="حذف الواجب"
                        >
                          <Trash2 size={15} />
                        </button>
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
