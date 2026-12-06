import { useEffect, useRef, useState } from 'react'
import { HashRouter, Routes, Route, NavLink, Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import {
  Home as HomeIcon, BookOpenText, TrendingUp, GraduationCap, LogIn,
  LayoutGrid, Users, Lock, BookPlus, Eye, ClipboardCheck, Award,
  Type, Sparkles, UserPlus, Settings, BarChart3, Bell, AlertCircle, Loader2, ArrowRight, FileText,
} from 'lucide-react'
import TeacherAssignments from './pages/TeacherAssignments'
import TeacherReports from './pages/TeacherReports'
import TeacherPerformance from './pages/TeacherPerformance'
import TeacherSettings from './pages/TeacherSettings'

const TEACHER_TABS = [
  { to: '/teacher', label: 'نظرة عامة', icon: LayoutGrid, end: true },
  { to: '/teacher/students', label: 'طلابي', icon: Users, end: false },
  { to: '/teacher/assignments', label: 'الواجبات', icon: ClipboardCheck, end: false },
  { to: '/teacher/texts', label: 'مكتبة النصوص', icon: BookPlus, end: false },
  { to: '/teacher/reports', label: 'التقارير والدرجات', icon: TrendingUp, end: false },
  { to: '/teacher/performance', label: 'متابعة الأداء', icon: BarChart3, end: false },
  { to: '/teacher/settings', label: 'الإعدادات', icon: Settings, end: false },
  { to: '/student', label: 'معاينة واجهة الطالب', icon: Eye, end: false },
]

import { auth, isTeacherSessionExpiredFlag } from './lib/auth'
import { team } from './lib/team'
import { useAuth } from './hooks/useAuth'
import { useStudentPrefs } from './hooks/useStudentPrefs'
import Brand from './components/Brand'
import AccountButton from './components/AccountButton'
import FaheemMascot from './components/FaheemMascot'
import Landing from './pages/Landing'
import Privacy from './pages/Privacy'
import StudentLogin from './pages/StudentLogin'
import StudentHome from './pages/StudentHome'
import StudentAssignments from './pages/StudentAssignments'
import StudentAchievements from './pages/StudentAchievements'
import StudentReports from './pages/StudentReports'
import StudentJoin from './pages/StudentJoin'
import Texts from './pages/Texts'
import Read from './pages/Read'
import Progress from './pages/Progress'
import TeacherDashboard from './pages/TeacherDashboard'
import TeacherStudent from './pages/TeacherStudent'
import TeacherReview from './pages/TeacherReview'
import TeacherTexts from './pages/TeacherTexts'
import TeacherStudents from './pages/TeacherStudents'

const STUDENT_TABS = [
  { to: '/student', label: 'الرئيسية', icon: HomeIcon, end: true },
  { to: '/student/assignments', label: 'واجباتي', icon: ClipboardCheck, end: false },
  { to: '/student/texts', label: 'التدريب', icon: BookOpenText, end: false },
  { to: '/student/reports', label: 'تقاريري', icon: FileText, end: false },
  { to: '/student/achievements', label: 'إنجازاتي', icon: Award, end: false },
  { to: '/student/progress', label: 'تقدّمي', icon: TrendingUp, end: false },
]


function useDirection() {
  useEffect(() => {
    document.documentElement.lang = 'ar'
    document.documentElement.dir = 'rtl'
  }, [])
}

function StudentTipCard() {
  return (
    <div className="rounded-3xl bg-gradient-to-br from-[#EEF0FF] to-[#FFFBEB] border border-[#E6E3FF] p-4 flex items-center gap-3">
      <FaheemMascot mood="happy" size={48} />
      <div className="min-w-0">
        <p className="font-display text-xs font-extrabold text-[#4338E8]">فهيم معك</p>
        <p className="text-xs text-[#475569] mt-0.5 leading-relaxed">
          اقرأ كل كلمة بهدوء لتكسب النجوم وتطوّر قراءتك كل يوم.
        </p>
      </div>
    </div>
  )
}

function RoleRedirect() {
  const { loading, signedIn, user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const navType = useNavigationType()
  const wasSignedInRef = useRef(false)
  const mountedRef = useRef(false)

  useEffect(() => {
    const path = location.pathname
    const isInitialMount = !mountedRef.current
    mountedRef.current = true

    if (!loading && !signedIn) {
      const expiredTeacher = path.startsWith('/teacher') && isTeacherSessionExpiredFlag()
      if (wasSignedInRef.current) {
        wasSignedInRef.current = false
        if (!expiredTeacher && path !== '/') {
          navigate('/', { replace: true })
        }
        return
      }

      const flags = (() => {
        try {
          if (typeof sessionStorage === 'undefined') {
            return { loggedOut: false, teacherLoggedOut: false, studentLoggedOut: false }
          }
          return {
            loggedOut: sessionStorage.getItem('__faheem_logged_out') === '1',
            teacherLoggedOut: sessionStorage.getItem('__faheem_teacher_logged_out') === '1',
            studentLoggedOut: sessionStorage.getItem('__faheem_student_logged_out') === '1',
          }
        } catch {
          return { loggedOut: false, teacherLoggedOut: false, studentLoggedOut: false }
        }
      })()

      if (navType === 'PUSH' && path.startsWith('/student')) {
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem('__faheem_student_logged_out')
            if (!flags.teacherLoggedOut) {
              sessionStorage.removeItem('__faheem_logged_out')
            }
          }
        } catch { /* ignore */ }
      }

      const isTeacherRoute = path.startsWith('/teacher') || path === '/teacher-login'
      if (isTeacherRoute && navType === 'POP' && !expiredTeacher && (flags.teacherLoggedOut || flags.loggedOut || !isInitialMount)) {
        navigate('/', { replace: true })
        return
      }

      const isStudentRoute = path.startsWith('/student')
      if (isStudentRoute && navType === 'POP' && flags.studentLoggedOut) {
        navigate('/', { replace: true })
      }
      return
    }

    if (!signedIn || !user) return
    wasSignedInRef.current = true
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('__faheem_logged_out')
        sessionStorage.removeItem('__faheem_teacher_logged_out')
        sessionStorage.removeItem('__faheem_student_logged_out')
      }
    } catch { /* ignore */ }

    const isTeacher = user.kind === 'teacher'
    const isStudent = user.kind === 'student'
    const isPreview = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('__faheem_teacher_preview') === '1'

    if (isTeacher) {
      if ((path === '/' || path === '/login' || path === '/teacher-login' || (path.startsWith('/student') && !isPreview)) && path !== '/teacher') {
        navigate('/teacher', { replace: true })
      }
    } else if (isStudent) {
      if (path === '/' || path === '/login' || path === '/teacher-login' || path.startsWith('/teacher')) {
        navigate('/student', { replace: true })
      }
    }
  }, [loading, signedIn, user, location.pathname, navType, navigate])

  return null
}

function StudentShell() {
  useDirection()
  const location = useLocation()
  const navigate = useNavigate()
  const hideTabs = location.pathname.startsWith('/student/read')
  const { signedIn, user, isOwner } = useAuth()
  const isTeacher = isOwner || user?.kind === 'teacher'
  const isPreviewExplicit = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('__faheem_teacher_preview') === '1'

  useEffect(() => {
    if (isTeacher && !isPreviewExplicit) {
      navigate('/teacher', { replace: true })
    }
  }, [isTeacher, isPreviewExplicit, navigate])

  const isTeacherPreview = isTeacher
  const isStudentAccount = signedIn && user?.kind === 'student'
  const { textSize, reduceMotion, cycleTextSize, toggleReduceMotion } = useStudentPrefs()

  const scaleClass =
    textSize === 'xlarge' ? 'student-scale-xl' : textSize === 'large' ? 'student-scale-lg' : ''

  return (
    <div className={`h-full flex student-theme ${scaleClass} ${reduceMotion ? 'reduce-motion' : ''}`}>
      {/* الشريط الجانبي — للشاشات الكبيرة */}
      <aside className="hidden md:flex md:w-64 shrink-0 flex-col border-l border-[#E6E3FF] bg-white/90 backdrop-blur px-4 py-6">
        <Brand showTagline to="/student" />
        <nav className="mt-7 flex flex-col gap-1.5">
          {STUDENT_TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                `tap-44 flex items-center gap-3 rounded-2xl px-3.5 py-3 text-[15px] whitespace-nowrap transition ${
                  isActive
                    ? 'student-btn-primary text-white font-bold'
                    : 'text-[#475569] hover:bg-[#EEF0FF] hover:text-[#1E293B]'
                }`
              }
            >
              <t.icon size={19} />
              {t.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4 pt-4 border-t border-[#EEF0FF] space-y-1.5">
          <NavLink
            to="/student/join"
            className={({ isActive }) =>
              `tap-44 flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-bold whitespace-nowrap transition ${
                isActive ? 'bg-[#EEF0FF] text-[#4338E8]' : 'text-[#475569] hover:bg-[#F8F7FF]'
              }`
            }
          >
            <UserPlus size={18} />
            فصلي ومعلمي
          </NavLink>
          {!isStudentAccount && (
            <NavLink
              to="/teacher"
              onClick={() => {
                try {
                  sessionStorage.removeItem('__faheem_teacher_preview')
                } catch {}
              }}
              className="tap-44 flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm text-[#64748B] hover:bg-[#F8F7FF] hover:text-[#1E293B] whitespace-nowrap transition"
            >
              <GraduationCap size={18} />
              بوابة المعلم
            </NavLink>
          )}
        </div>

        <div className="mt-auto pt-4">
          <StudentTipCard />
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden pt-[env(safe-area-inset-top)]">
        <header className="shrink-0 h-14 border-b border-[#E6E3FF] bg-white/85 backdrop-blur-md">
          <div className="w-full h-full px-3 sm:px-6 flex items-center justify-between gap-3">
            <Brand className="md:hidden" to="/student" />
            <p className="hidden md:block text-sm font-bold text-[#4338E8] whitespace-nowrap">
              منصة فهيم التعليمية
            </p>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={cycleTextSize}
                className="tap-44 h-10 px-3 rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] text-xs font-bold text-[#1E293B] inline-flex items-center gap-1.5 hover:border-[#635BFF] transition whitespace-nowrap"
                title="تغيير حجم النص"
                aria-label="تغيير حجم النص"
              >
                <Type size={15} className="text-[#635BFF]" />
                <span>{textSize === 'normal' ? 'نص عادي' : textSize === 'large' ? 'نص كبير' : 'نص أكبر'}</span>
              </button>
              <button
                type="button"
                onClick={toggleReduceMotion}
                className={`tap-44 h-10 px-2.5 rounded-2xl border text-xs font-bold inline-flex items-center gap-1 transition whitespace-nowrap ${
                  reduceMotion
                    ? 'bg-[#EEF0FF] border-[#635BFF] text-[#4338E8]'
                    : 'bg-[#F8F7FF] border-[#E6E3FF] text-[#475569]'
                }`}
                title="تقليل الحركة"
                aria-label="تقليل الحركة"
              >
                <Sparkles size={14} />
                <span className="hidden sm:inline">{reduceMotion ? 'حركة هادئة' : 'تقليل الحركة'}</span>
              </button>
              <AccountButton />
            </div>
          </div>
        </header>

        {isTeacherPreview && isPreviewExplicit && (
          <div className="shrink-0 bg-[#EEF0FF] border-b border-[#C7D2FE] px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#1E293B] font-bold">
              <Eye size={15} className="text-[#4338E8] shrink-0" />
              <span>وضع معاينة واجهة الطالب (للمعلم فقط · للقراءة فقط — لا تُعرض بيانات الطلاب ولا تُحفظ المحاولات)</span>
            </div>
            <Link
              to="/teacher"
              onClick={() => {
                try {
                  sessionStorage.removeItem('__faheem_teacher_preview')
                } catch {}
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#C7D2FE] px-3 py-1.5 font-bold text-[#4338E8] hover:border-[#635BFF] transition whitespace-nowrap"
            >
              <GraduationCap size={14} /> العودة إلى لوحة المعلم
            </Link>
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-hidden">
          <Routes>
            <Route index element={<StudentHome />} />
            <Route path="assignments" element={<StudentAssignments />} />
            <Route path="texts" element={<Texts />} />
            <Route path="achievements" element={<StudentAchievements />} />
            <Route path="reports" element={<StudentReports />} />
            <Route path="reports/:reportId" element={<StudentReports />} />
            <Route path="progress" element={<Progress />} />
            <Route path="join" element={<StudentJoin />} />
            <Route path="read/:textId" element={<Read />} />
            <Route path="*" element={<StudentHome />} />
          </Routes>
        </main>
      </div>

      {!hideTabs && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E6E3FF] bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
          <div className="grid grid-cols-6 items-stretch">
            {STUDENT_TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  `min-h-[54px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 transition whitespace-nowrap ${
                    isActive ? 'text-[#635BFF]' : 'text-[#64748B]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`w-7 h-7 rounded-xl flex items-center justify-center transition ${
                        isActive ? 'bg-[#EEF0FF]' : ''
                      }`}
                    >
                      <t.icon size={18} strokeWidth={isActive ? 2.4 : 1.9} />
                    </span>
                    <span className={`text-[10px] sm:text-[11px] leading-none ${isActive ? 'font-extrabold' : 'font-semibold'}`}>
                      {t.label}
                    </span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  )
}

function TeacherGate() {
  const { signInTeacher } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sessionExpired = isTeacherSessionExpiredFlag()

  async function handleSubmit(e) {
    e.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await signInTeacher(code)
      if (location.pathname === '/teacher-login' || location.pathname === '/') {
        navigate('/teacher', { replace: true })
      }
    } catch (err) {
      setError(err?.message || 'رمز الدخول غير صحيح')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full rounded-[2rem] bg-white border border-[#E9EDF9] p-6 sm:p-8 shadow-lift anim-up">
        <div className="text-center">
          <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4338CA]">
            <Lock size={24} />
          </span>
          <h1 className="font-display font-extrabold text-2xl text-[#172554] mt-4">دخول المعلم</h1>
        </div>

        {sessionExpired && !error && (
          <div
            role="status"
            className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm font-bold text-amber-900 flex items-start gap-2 text-right"
          >
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>انتهت جلسة المعلم أو تم إبطالها. أدخل رمز دخول المعلم للمتابعة دون فقدان بياناتك.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="text-right">
            <label htmlFor="teacher-access-code" className="block text-sm font-bold text-[#172554] mb-2">
              رمز دخول المعلم
            </label>
            <input
              id="teacher-access-code"
              type="password"
              value={code}
              onChange={(e) => {
                setCode(e.target.value)
                if (error) setError('')
              }}
              dir="ltr"
              autoComplete="current-password"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              className="w-full rounded-2xl border border-[#DCE3F5] bg-[#F8FAFF] px-4 py-3.5 text-center text-base font-bold tracking-widest text-[#172554] outline-none transition focus:border-[#4338CA] focus:bg-white focus:ring-4 focus:ring-[#4338CA]/15"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm font-bold text-red-700 flex items-center gap-2"
            >
              <AlertCircle size={16} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-6 py-3.5 text-sm sm:text-base font-bold shadow-glow hover:bg-[#3A30B4] transition disabled:opacity-60"
          >
            {busy ? <Loader2 size={18} className="animate-spin" /> : <LogIn size={18} />}
            <span>دخول</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/', { replace: true })}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#E2E7F6] bg-white text-[#172554] px-6 py-3 text-sm font-bold hover:border-[#4338CA]/40 hover:bg-[#F8FAFF] transition"
          >
            <ArrowRight size={16} />
            <span>العودة إلى الصفحة الرئيسية</span>
          </button>
        </form>
      </div>
    </div>
  )
}

function TeacherShell() {
  useDirection()
  const { loading, isTeacher } = useAuth()
  const navType = useNavigationType()

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F5F7FF] app-atmosphere">
        <div className="w-8 h-8 rounded-full border-3 border-primary/20 border-t-primary animate-spin" />
      </div>
    )
  }

  if (!isTeacher) {
    const blockedBackAfterLogout = (() => {
      try {
        return (
          navType === 'POP' &&
          typeof sessionStorage !== 'undefined' &&
          (sessionStorage.getItem('__faheem_teacher_logged_out') === '1' ||
            sessionStorage.getItem('__faheem_logged_out') === '1')
        )
      } catch {
        return false
      }
    })()

    if (blockedBackAfterLogout) {
      return null
    }

    return (
      <div className="h-full flex flex-col bg-[#F5F7FF] app-atmosphere pt-[env(safe-area-inset-top)]">
        <header className="shrink-0 border-b border-[#E4E9F7] bg-[#F5F7FF]/80 backdrop-blur-md">
          <div className="w-full px-4 md:px-8 py-3 flex items-center justify-between">
            <Brand to="/" showTagline />
          </div>
        </header>
        <div className="flex-1 min-h-0">
          <TeacherGate />
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex bg-[#F1F5F9] font-admin">
      <aside className="hidden md:flex md:w-64 shrink-0 flex-col border-l border-slate-200 bg-[#0F172A] text-white px-4 py-6">
        <div className="px-2">
          <Brand showTagline to="/teacher" />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-teal-500/20 px-2.5 py-1 text-[10px] font-bold text-teal-300">
            <GraduationCap size={11} /> لوحة تحكم المعلم
          </span>
        </div>
        <nav className="mt-6 flex flex-col gap-1 overflow-y-auto flex-1">
          {TEACHER_TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              onClick={() => {
                if (t.to === '/student') {
                  try {
                    sessionStorage.setItem('__faheem_teacher_preview', '1')
                  } catch {}
                }
              }}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-2xl px-3.5 py-3 text-sm transition ${
                  isActive
                    ? 'bg-[#4F46E5] text-white font-bold shadow-lg shadow-indigo-900/40'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`
              }
            >
              <t.icon size={18} />
              {t.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto pt-4 border-t border-slate-800">
          <div className="rounded-2xl bg-slate-800/80 p-3.5 border border-slate-700">
            <p className="text-[11px] font-bold text-teal-400">إشراف المعلم</p>
            <p className="text-[10px] text-slate-300 mt-1 leading-relaxed">
              جميع التقارير والواجبات مؤمنة ومزامنة مع قاعدة البيانات بفعالية.
            </p>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden pt-[env(safe-area-inset-top)]">
        <header className="shrink-0 border-b border-slate-200 bg-white/90 backdrop-blur-md shadow-xs">
          <div className="w-full px-4 md:px-8 py-3.5 flex items-center justify-between gap-3">
            <Brand className="md:hidden" to="/teacher" showTagline />
            <div className="hidden md:flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <p className="text-xs font-bold text-slate-700">منصة فهيم التعليمية — لوحة إدارة المعلم</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="relative p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 transition"
                title="الإشعارات"
              >
                <Bell size={18} />
                <span className="absolute top-1.5 left-1.5 w-2 h-2 rounded-full bg-[#0D9488]" />
              </button>
              <AccountButton />
            </div>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-hidden">
          <Routes>
            <Route index element={<TeacherDashboard />} />
            <Route path="students" element={<TeacherStudents />} />
            <Route path="students/:studentId" element={<TeacherStudent />} />
            <Route path="assignments" element={<TeacherAssignments />} />
            <Route path="texts" element={<TeacherTexts />} />
            <Route path="reports" element={<TeacherReports />} />
            <Route path="performance" element={<TeacherPerformance />} />
            <Route path="settings" element={<TeacherSettings />} />
            <Route path="review/:attemptId" element={<TeacherReview />} />
            <Route path="*" element={<TeacherDashboard />} />
          </Routes>
        </main>
      </div>

      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E4E9F7] bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
        <div className="flex items-stretch">
          {TEACHER_TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              onClick={() => {
                if (t.to === '/student') {
                  try {
                    sessionStorage.setItem('__faheem_teacher_preview', '1')
                  } catch {}
                }
              }}
              className={({ isActive }) =>
                `flex-1 min-h-[56px] flex flex-col items-center justify-center gap-1 py-2 transition ${
                  isActive ? 'text-primary' : 'text-[#94A3B8]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <t.icon size={21} strokeWidth={isActive ? 2.4 : 1.9} />
                  <span className={`text-[11px] ${isActive ? 'font-bold' : 'font-medium'}`}>{t.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}

// إعداد دخول الطلاب مرة واحدة من جلسة المعلم: رمز من ستة أرقام + السماح بإنشاء حساب
function AppSetup() {
  const { signedIn, user } = useAuth()

  useEffect(() => {
    if (!signedIn || !auth.isAppOwner()) return
    let alive = true
    ;(async () => {
      try { await team.setLoginConfig({ pin: true }) } catch { /* يبقى الوضع كما هو */ }
      if (!alive) return
      try {
        await team.setSignup({
          signup: 'anyone',
          signupRoles: ['student'],
          defaultRole: 'student',
          keep: true,
        })
      } catch { /* يبقى ما اختاره المعلم */ }
    })()
    return () => { alive = false }
  }, [signedIn, user?.id])

  return null
}

export default function App() {
  return (
    <HashRouter>
      <AppSetup />
      <RoleRedirect />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/login" element={<StudentLogin />} />
        <Route path="/teacher-login" element={<TeacherShell />} />
        <Route path="/student/*" element={<StudentShell />} />
        <Route path="/teacher/*" element={<TeacherShell />} />
        <Route path="*" element={<Landing />} />
      </Routes>
    </HashRouter>
  )
}
