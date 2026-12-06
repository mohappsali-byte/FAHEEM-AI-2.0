import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, ArrowLeft, GraduationCap, Eye } from 'lucide-react'
import TeamLogin from '../components/TeamLogin'
import Brand from '../components/Brand'
import FaheemMascot from '../components/FaheemMascot'
import { auth } from '../lib/auth'
import { useAuth } from '../hooks/useAuth'
import { displayNameOf } from '../components/AccountButton'

const USER_ROLES = [{ name: 'student', label: 'طالب' }]

const LABELS = {
  title: 'دخول الطلاب',
  subtitle: 'أدخل اسم الدخول والرمز اللذين أرسلهما لك معلمك — يعمل من أي جهاز.',
  username: 'اسم الدخول',
  usernamePlaceholder: 'مثال: k7m2qp',
  password: 'كلمة المرور',
  passwordPlaceholder: '••••••••',
  pin: 'رمز الدخول (ستة أرقام)',
  pinPlaceholder: '••••••',
  submit: 'دخول',
  busy: 'جارٍ الدخول…',
  signupLink: 'ليس لديك حساب؟ أنشئ حسابك',
  signupTitle: 'إنشاء حساب طالب',
  signupSubmit: 'أنشئ حسابي',
  owner: 'للمعلم',
  ownerButton: 'دخول المعلم برمز الدخول',
  ownerBusy: 'جارٍ الانتقال…',
  poweredBy: 'منصة فهيم للقراءة الجهرية',
  backToSignIn: 'رجوع إلى الدخول',
}

export default function StudentLogin() {
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'

  useEffect(() => {
    document.documentElement.lang = 'ar'
    document.documentElement.dir = 'rtl'
  }, [])

  if (signedIn && isTeacher) {
    return (
      <div className="h-full overflow-y-auto student-theme flex items-center justify-center p-6">
        <div className="w-full max-w-md student-card rounded-3xl p-7 text-center anim-up space-y-4">
          <div className="flex justify-center">
            <FaheemMascot mood="happy" size={88} />
          </div>
          <div>
            <h1 className="font-display t-title text-[#1E293B]">أنت مسجّل الدخول كمعلم</h1>
            <p className="text-sm font-bold text-[#635BFF] mt-1">{displayNameOf(user)}</p>
            <p className="text-xs text-[#475569] mt-2 leading-relaxed">
              حساب المعلم مخصص للوحة الإدارة ولا يُستخدم كحساب طالب. يمكنك العودة للوحة المعلم، أو المعاينة للقراءة فقط، أو تسجيل الخروج للدخول بحساب طالب.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/teacher', { replace: true })}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3.5 text-sm sm:text-base font-bold"
          >
            <GraduationCap size={18} /> العودة إلى لوحة المعلم
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.setItem('__faheem_teacher_preview', '1')
              } catch {}
              navigate('/student', { replace: true })
            }}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] px-5 py-3 text-sm font-bold text-[#4338E8]"
          >
            <Eye size={16} /> معاينة واجهة الطالب (للقراءة فقط)
          </button>
          <button
            type="button"
            onClick={() => auth.signOut()}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-white border-2 border-[#E6E3FF] px-5 py-3 text-sm font-bold text-[#475569]"
          >
            <LogOut size={16} /> تسجيل الخروج والدخول بحساب طالب
          </button>
        </div>
      </div>
    )
  }

  if (signedIn) {
    return (
      <div className="h-full overflow-y-auto student-theme flex items-center justify-center p-6">
        <div className="w-full max-w-md student-card rounded-3xl p-7 text-center anim-up space-y-4">
          <div className="flex justify-center">
            <FaheemMascot mood="waving" size={92} />
          </div>
          <div>
            <h1 className="font-display t-title text-[#1E293B]">أنت داخل باسمك</h1>
            <p className="text-sm font-bold text-[#635BFF] mt-1">{displayNameOf(user)}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem('__faheem_teacher_preview')
              } catch {}
              navigate('/student', { replace: true })
            }}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3.5 text-sm sm:text-base font-bold"
          >
            <ArrowLeft size={17} /> ابدأ القراءة الآن
          </button>
          <button
            type="button"
            onClick={() => auth.signOut()}
            className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-white border-2 border-[#E6E3FF] px-5 py-3 text-sm font-bold text-[#475569]"
          >
            <LogOut size={16} /> الخروج من الحساب
          </button>
        </div>
      </div>
    )
  }

  return (
    <TeamLogin
      fullScreen
      appName="فهيم"
      userRoles={USER_ROLES}
      labels={LABELS}
      brand={
        <div className="flex flex-col items-center gap-2">
          <FaheemMascot mood="waving" size={76} />
          <Brand showTagline />
        </div>
      }
      bgClassName="student-theme"
      onSignedIn={() => {
        try {
          sessionStorage.removeItem('__faheem_teacher_preview')
        } catch {}
        navigate('/student', { replace: true })
      }}
      onClose={() => {
        try {
          sessionStorage.removeItem('__faheem_teacher_preview')
        } catch {}
        navigate('/student', { replace: true })
      }}
    />
  )
}
