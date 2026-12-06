import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ClipboardCheck, Clock, CheckCircle2, Mic, LogIn, UserPlus,
  Calendar, MessageSquare, Volume2, Award, ArrowLeft,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useAssignments } from '../assignments'
import { useLiveShared } from '../lib/useLive'
import { useMyEnrollment } from '../students'
import { levelOf, countWords } from '../curriculum'
import { FaheemGuide } from '../components/FaheemMascot'
import AttemptCard, { shortDate } from '../components/AttemptCard'
import { getPlayableAudioUrl } from '../lib/localAudio'

const TABS = [
  { id: 'new', label: 'واجبات جديدة' },
  { id: 'pending', label: 'بانتظار المعلم' },
  { id: 'approved', label: 'الدرجات المعتمدة' },
]

export default function StudentAssignments() {
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const canLoadStudentData = signedIn && !isTeacher
  const { assignments, loading: loadingAsg } = useAssignments(canLoadStudentData ? user?.id : null)
  const { data: attempts, loading: loadingAtt } = useLiveShared('attempts', { order: '-createdAt', enabled: canLoadStudentData })
  const { enrollment } = useMyEnrollment(canLoadStudentData ? user?.id : null)
  const [tab, setTab] = useState('new')

  const attemptList = canLoadStudentData && Array.isArray(attempts) ? attempts : []

  const completedAssignmentIds = useMemo(() => {
    const set = new Set()
    for (const att of attemptList) {
      if (att.assignmentId) set.add(att.assignmentId)
    }
    return set
  }, [attemptList])

  const newAssignments = useMemo(
    () => (assignments || []).filter((a) => !completedAssignmentIds.has(a.id)),
    [assignments, completedAssignmentIds]
  )

  const pendingAttempts = useMemo(
    () => attemptList.filter((a) => a.status !== 'published'),
    [attemptList]
  )

  const approvedAttempts = useMemo(
    () => attemptList.filter((a) => a.status === 'published'),
    [attemptList]
  )

  if (!signedIn) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 md:px-8 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12">
          <FaheemGuide
            mood="waving"
            title="واجباتي المدرسية"
            message="سجّل الدخول بحسابك لتصل إلى الواجبات التي يرسلها معلمك، وترسل له تسجيلك الصوتي بسهولة."
            action={
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold transition active:scale-[0.98]"
              >
                <LogIn size={18} /> دخول الطالب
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
        <div className="mx-auto w-full max-w-3xl px-4 md:px-8 py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-4">
          <FaheemGuide
            mood="happy"
            title="معاينة صفحة واجبات الطالب (للقراءة فقط)"
            message="أنت مسجّل الدخول حالياً بحساب المعلم. لا تُعرض واجبات الطلاب أو محاولاتهم هنا؛ يمكنك متابعة وإرسال الواجبات من لوحة المعلم."
            action={
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/teacher/assignments"
                  className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold"
                >
                  <ClipboardCheck size={17} /> إدارة واجبات الطلاب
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

  const loading = loadingAsg || loadingAtt

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5">
        <header className="anim-up flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display t-title text-[#1E293B]">واجباتي المدرسية</h1>
            <p className="t-small text-[#475569] mt-1">
              اقرأ واجباتك بصوتك وأرسلها إلى معلمك ليراجعها ويعتمد درجتك.
            </p>
          </div>
          {!isTeacher && enrollment?.status !== 'linked' && (
            <Link
              to="/student/join"
              className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-white border-2 border-[#635BFF]/30 px-4 py-2.5 text-sm font-bold text-[#4338E8] hover:border-[#635BFF] transition whitespace-nowrap shrink-0"
            >
              <UserPlus size={17} /> انضم إلى معلمك
            </Link>
          )}
        </header>

        <FaheemGuide
          mood={newAssignments.length > 0 ? 'waving' : approvedAttempts.length > 0 ? 'celebrating' : 'happy'}
          title="نصيحة فهيم للواجبات"
          message={
            newAssignments.length > 0
              ? `لديك ${newAssignments.length} ${newAssignments.length === 1 ? 'واجب جديد' : 'واجبات جديدة'}! اقرأ النص بهدوء وبصوت واضح ليصل تسجيلك لمعلمك.`
              : pendingAttempts.length > 0
                ? 'كل واجباتك المرسلة وصلت إلى معلمك بنجاح، وبانتظار مراجعته واعتماد الدرجة.'
                : 'أحسنت! لا توجد واجبات متأخرة الآن. يمكنك زيارة «تدرّب بنفسك» لتحسين مهارتك.'
          }
        />

        {/* تبويبات واضحة وكبيرة للمس */}
        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-white p-1.5 border border-[#E6E3FF] shadow-soft">
          {TABS.map((t) => {
            const count =
              t.id === 'new'
                ? newAssignments.length
                : t.id === 'pending'
                  ? pendingAttempts.length
                  : approvedAttempts.length
            const active = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`tap-44 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  active
                    ? 'student-btn-primary text-white'
                    : 'text-[#475569] hover:bg-[#F8F7FF]'
                }`}
              >
                <span className="truncate">{t.label}</span>
                <span className={`tabular-nums text-xs ${active ? 'text-white/90' : 'text-[#635BFF]'}`}>
                  ({count})
                </span>
              </button>
            )
          })}
        </div>

        {loading ? (
          <div className="grid sm:grid-cols-2 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-44 rounded-3xl shimmer" />
            ))}
          </div>
        ) : tab === 'new' ? (
          newAssignments.length === 0 ? (
            <div className="student-card rounded-3xl p-8 text-center">
              <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#22C55E]/15 text-[#16A34A]">
                <ClipboardCheck size={28} />
              </span>
              <h2 className="font-display text-xl text-[#1E293B] mt-3">لا توجد واجبات جديدة حالياً</h2>
              <p className="text-sm text-[#475569] mt-1">
                عندما يُسند لك معلمك نصاً جديداً سيظهر هنا فوراً.
              </p>
              <Link
                to="/student/texts"
                className="tap-44 mt-4 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-6 py-3 text-sm font-bold"
              >
                تدرّب بنفسك الآن <ArrowLeft size={16} />
              </Link>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {newAssignments.map((a) => {
                const lv = levelOf(a.level)
                const words = a.words || countWords(a.text)
                return (
                  <article key={a.id} className="student-card rounded-3xl p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#475569]">
                        <span style={{ color: lv.color }}>مستوى {lv.name} · {words} كلمة</span>
                        <span className="inline-flex items-center gap-1 text-[#64748B]">
                          <Calendar size={13} /> {shortDate(a.at || a.createdAt) || 'جديد'}
                        </span>
                      </div>
                      <h2 className="font-display text-xl text-[#1E293B] mt-2">{a.title}</h2>
                      <p className="font-reading text-lg text-[#1E293B]/85 mt-2 line-clamp-2 leading-loose">
                        {a.text}
                      </p>
                      {a.note && (
                        <div className="mt-3 rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3 flex items-start gap-2">
                          <MessageSquare size={15} className="text-[#635BFF] shrink-0 mt-0.5" />
                          <p className="text-xs sm:text-sm text-[#1E293B]">
                            <span className="font-bold text-[#4338E8]">ملاحظة المعلم: </span>
                            {a.note}
                          </p>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(`/student/read/${a.textId}?mode=test&assignmentId=${encodeURIComponent(a.id)}`)}
                      className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3.5 text-sm sm:text-base font-bold transition active:scale-[0.98]"
                    >
                      <Mic size={19} /> ابدأ القراءة وأرسل للمعلم
                    </button>
                  </article>
                )
              })}
            </div>
          )
        ) : tab === 'pending' ? (
          pendingAttempts.length === 0 ? (
            <div className="student-card rounded-3xl p-8 text-center">
              <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#FBBF24]/20 text-[#B45309]">
                <Clock size={28} />
              </span>
              <h2 className="font-display text-xl text-[#1E293B] mt-3">لا توجد محاولات بانتظار المراجعة</h2>
              <p className="text-sm text-[#475569] mt-1">
                أي قراءة ترسلها لمعلمك ستظهر هنا حتى يعتمدها.
              </p>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {pendingAttempts.map((att) => (
                <div key={att.id} className="student-card rounded-3xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 text-[#B45309]">
                      <Clock size={14} /> بانتظار مراجعة المعلم
                    </span>
                    <span className="text-[#64748B]">{shortDate(att.at || att.createdAt)}</span>
                  </div>
                  <AttemptCard attempt={att} />
                  {att.audioUrl && (
                    <div className="rounded-2xl bg-[#F8F7FF] p-3">
                      <p className="text-xs font-bold text-[#4338E8] flex items-center gap-1.5 mb-1.5">
                        <Volume2 size={14} /> استمع إلى تسجيلك المرسل
                      </p>
                      <audio controls preload="metadata" src={getPlayableAudioUrl(att.audioUrl)} className="w-full" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : approvedAttempts.length === 0 ? (
          <div className="student-card rounded-3xl p-8 text-center">
            <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#635BFF]">
              <Award size={28} />
            </span>
            <h2 className="font-display text-xl text-[#1E293B] mt-3">لا توجد درجات معتمدة بعد</h2>
            <p className="text-sm text-[#475569] mt-1">
              عندما يراجع معلمك تسجيلك ويعتمد النتيجة ستظهر درجتك وملاحظاته هنا.
            </p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {approvedAttempts.map((att) => (
              <div key={att.id} className="student-card rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16A34A]">
                    <CheckCircle2 size={15} /> درجة معتمدة من المعلم
                  </span>
                  <span className="text-xs text-[#64748B]">{shortDate(att.reviewedAt || att.at || att.createdAt)}</span>
                </div>
                <AttemptCard attempt={att} />
                {att.teacherNote && (
                  <div className="rounded-2xl bg-[#ECFDF5] border border-[#BBF7D0] p-3.5">
                    <p className="text-xs font-bold text-[#15803D]">ملاحظة معلمك:</p>
                    <p className="text-sm text-[#1E293B] mt-1 leading-relaxed">{att.teacherNote}</p>
                  </div>
                )}
                {att.audioUrl && (
                  <div className="rounded-2xl bg-[#F8F7FF] p-3">
                    <p className="text-xs font-bold text-[#4338E8] flex items-center gap-1.5 mb-1.5">
                      <Volume2 size={14} /> تسجيلك الصوتي
                    </p>
                    <audio controls preload="metadata" src={getPlayableAudioUrl(att.audioUrl)} className="w-full" />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
