import { useEffect } from 'react'
import { HashRouter, Routes, Route, NavLink, useLocation } from 'react-router-dom'
import {
  Home as HomeIcon, BookOpenText, TrendingUp, GraduationCap, LogIn,
  LayoutGrid, Users, Lock, Sparkles, BookPlus, Eye,
} from 'lucide-react'
import { auth } from './lib/auth'
import { team } from './lib/team'
import { useAuth } from './hooks/useAuth'
import Brand from './components/Brand'
import AccountButton from './components/AccountButton'
import Landing from './pages/Landing'
import Privacy from './pages/Privacy'
import StudentLogin from './pages/StudentLogin'
import StudentHome from './pages/StudentHome'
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
  { to: '/student/texts', label: 'النصوص', icon: BookOpenText, end: false },
  { to: '/student/progress', label: 'تقدّمي', icon: TrendingUp, end: false },
]

const TEACHER_TABS = [
  { to: '/teacher', label: 'لوحة الفصل', icon: LayoutGrid, end: true },
  { to: '/teacher/students', label: 'طلابي', icon: Users, end: true },
  { to: '/teacher/texts', label: 'النصوص', icon: BookPlus, end: false },
  { to: '/student', label: 'واجهة الطالب', icon: Eye, end: false },
]

function useDirection() {
  useEffect(() => {
    document.documentElement.lang = 'ar'
    document.documentElement.dir = 'rtl'
  }, [])
}

function TipCard() {
  return (
    <div className="rounded-3xl bg-gradient-to-br from-[#EEF0FF] to-[#E7FAF6] border border-[#E4E9F7] p-4">
      <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#4338CA]">
        <Sparkles size={12} /> نصيحة اليوم
      </p>
      <p className="text-[11px] text-[#64748B] mt-1.5 leading-relaxed">
        اقرأ النص مرتين: مرة على مهل ومرة بنَفَس واحد. النطق الهادئ أدقّ في التحليل.
      </p>
    </div>
  )
}

function StudentShell() {
  useDirection()
  const location = useLocation()
  const hideTabs = location.pathname.startsWith('/student/read')

  return (
    <div className="h-full flex bg-[#F5F7FF] app-atmosphere">
      {/* الشريط الجانبي — للشاشات الكبيرة */}
      <aside className="hidden md:flex md:w-64 shrink-0 flex-col border-l border-[#E4E9F7] bg-white/70 backdrop-blur px-4 py-6">
        <Brand showTagline to="/student" />
        <nav className="mt-7 flex flex-col gap-1">
          {STUDENT_TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[15px] transition ${
                  isActive
                    ? 'bg-primary/10 text-primary font-bold'
                    : 'text-[#64748B] hover:bg-[#F1F4FD] hover:text-[#172554]'
                }`
              }
            >
              <t.icon size={18} />
              {t.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4">
          <NavLink
            to="/teacher"
            className="flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm text-[#64748B] hover:bg-[#F1F4FD] hover:text-[#172554] transition"
          >
            <GraduationCap size={18} />
            لوحة المعلم
          </NavLink>
        </div>

        <div className="mt-auto pt-4">
          <TipCard />
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden pt-[env(safe-area-inset-top)]">
        <header className="shrink-0 border-b border-[#E4E9F7] bg-[#F5F7FF]/80 backdrop-blur-md">
          <div className="w-full px-4 md:px-8 py-3 flex items-center justify-between gap-3">
            <Brand className="md:hidden" to="/student" />
            <p className="hidden md:block text-xs text-[#94A3B8]">واجهة الطالب · فهيم</p>
            <div className="flex items-center gap-2">
              <NavLink
                to="/teacher"
                className="md:hidden w-9 h-9 rounded-full bg-white border border-[#E2E7F6] flex items-center justify-center text-[#4338CA]"
                title="لوحة المعلم"
              >
                <GraduationCap size={16} />
              </NavLink>
              <AccountButton />
            </div>
          </div>
        </header>

        <main className={`flex-1 min-h-0 overflow-hidden ${hideTabs ? '' : 'pb-0'}`}>
          <Routes>
            <Route index element={<StudentHome />} />
            <Route path="texts" element={<Texts />} />
            <Route path="read/:textId" element={<Read />} />
            <Route path="progress" element={<Progress />} />
            <Route path="*" element={<StudentHome />} />
          </Routes>
        </main>
      </div>

      {!hideTabs && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E4E9F7] bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
          <div className="flex items-stretch">
            {STUDENT_TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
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
      )}
    </div>
  )
}

function TeacherGate() {
  const { signedIn, signIn } = useAuth()

  return (
    <div className="h-full overflow-y-auto flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-[2rem] bg-white border border-[#E9EDF9] p-8 text-center shadow-lift anim-up">
        <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4338CA]">
          <Lock size={24} />
        </span>
        <h1 className="font-display font-extrabold text-2xl text-[#172554] mt-4">لوحة المعلم</h1>
        <p className="text-sm text-[#64748B] mt-2 leading-relaxed">
          {signedIn
            ? 'هذا الحساب ليس حساب معلم الفصل. سجّل الدخول بحساب المعلم المسؤول عن المنصة لعرض محاولات الطلاب ومراجعتها.'
            : 'سجّل الدخول بحساب المعلم لعرض محاولات الطلاب وتقاريرهم ومراجعتها قبل اعتمادها.'}
        </p>
        <button
          type="button"
          onClick={() => signIn()}
          className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-6 py-3 text-sm font-bold shadow-glow"
        >
          <LogIn size={16} /> {signedIn ? 'تسجيل الدخول بحساب آخر' : 'تسجيل الدخول'}
        </button>
        <NavLink to="/login" className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[#0D9488]">
          دخول الطلاب باسم الدخول ورمز المعلم
        </NavLink>
        <div>
          <NavLink to="/student" className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-[#4338CA]">
            العودة إلى واجهة الطالب
          </NavLink>
        </div>
      </div>
    </div>
  )
}

function TeacherShell() {
  useDirection()
  const isOwner = auth.isAppOwner()

  if (!isOwner) {
    return (
      <div className="h-full flex flex-col bg-[#F5F7FF] app-atmosphere pt-[env(safe-area-inset-top)]">
        <header className="shrink-0 border-b border-[#E4E9F7] bg-[#F5F7FF]/80 backdrop-blur-md">
          <div className="w-full px-4 md:px-8 py-3 flex items-center justify-between">
            <Brand to="/" showTagline />
            <AccountButton />
          </div>
        </header>
        <div className="flex-1 min-h-0">
          <TeacherGate />
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex bg-[#F5F7FF] app-atmosphere">
      <aside className="hidden md:flex md:w-64 shrink-0 flex-col border-l border-[#E4E9F7] bg-white/70 backdrop-blur px-4 py-6">
        <Brand showTagline to="/teacher" />
        <span className="mt-3 inline-flex items-center gap-1.5 self-start rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[10px] font-bold text-[#047857]">
          <GraduationCap size={11} /> حساب معلم
        </span>
        <nav className="mt-6 flex flex-col gap-1">
          {TEACHER_TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[15px] transition ${
                  isActive
                    ? 'bg-primary/10 text-primary font-bold'
                    : 'text-[#64748B] hover:bg-[#F1F4FD] hover:text-[#172554]'
                }`
              }
            >
              <t.icon size={18} />
              {t.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto pt-4">
          <div className="rounded-3xl bg-[#172554] text-white p-4">
            <p className="text-[11px] font-bold text-[#14B8A6]">تذكير</p>
            <p className="text-[11px] text-white/75 mt-1 leading-relaxed">
              راجع المحاولات الجديدة وأضف ملاحظتك قبل اعتماد التقرير ليصل الطالب معتمداً.
            </p>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden pt-[env(safe-area-inset-top)]">
        <header className="shrink-0 border-b border-[#E4E9F7] bg-[#F5F7FF]/80 backdrop-blur-md">
          <div className="w-full px-4 md:px-8 py-3 flex items-center justify-between gap-3">
            <Brand className="md:hidden" to="/teacher" showTagline />
            <p className="hidden md:block text-xs text-[#94A3B8]">لوحة المعلم · فهيم</p>
            <AccountButton />
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-hidden">
          <Routes>
            <Route index element={<TeacherDashboard />} />
            <Route path="texts" element={<TeacherTexts />} />
            <Route path="students" element={<TeacherStudents />} />
            <Route path="students/:studentId" element={<TeacherStudent />} />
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
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/login" element={<StudentLogin />} />
        <Route path="/student/*" element={<StudentShell />} />
        <Route path="/teacher/*" element={<TeacherShell />} />
        <Route path="*" element={<Landing />} />
      </Routes>
    </HashRouter>
  )
}
