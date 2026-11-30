import { useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { UserCheck, LogOut, ArrowLeft } from 'lucide-react'
import TeamLogin from '../components/TeamLogin'
import Brand from '../components/Brand'
import { auth } from '../lib/auth'
import { useAuth } from '../hooks/useAuth'
import { displayNameOf } from '../components/AccountButton'

const USER_ROLES = [{ name: 'student', label: 'طالب' }]

const LABELS = {
  title: 'دخول الطلاب',
  subtitle: 'أدخل اسم الدخول والرمز اللذين أرسلهما لك معلمك — يعمل من أي جوال.',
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
  ownerButton: 'دخول المعلم بحساب المنصة',
  ownerBusy: 'جارٍ الدخول…',
  powerdBy: 'منصة فهيم للقراءة الجهرية',
  backToSignIn: 'رجوع إلى الدخول',
}

export default function StudentLogin() {
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()

  useEffect(() => {
    document.documentElement.lang = 'ar'
    document.documentElement.dir = 'rtl'
  }, [])

  if (signedIn) {
    return (
      <div className="h-full overflow-y-auto bg-[#F5F7FF] app-atmosphere flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-[2rem] bg-white border border-[#E9EDF9] p-7 text-center shadow-lift anim-up">
          <span className="inline-flex w-14 h-14 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#10B981]">
            <UserCheck size={26} />
          </span>
          <h1 className="font-display font-extrabold t-title text-[#172554] mt-4">أنت داخل باسمك</h1>
          <p className="t-small text-[#64748B] mt-1.5">{displayNameOf(user)}</p>
          <button
            type="button"
            onClick={() => navigate('/student', { replace: true })}
            className="tap-44 mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-white px-5 py-3 t-small font-bold"
          >
            <ArrowLeft size={16} /> ابدأ القراءة
          </button>
          <button
            type="button"
            onClick={() => { auth.signOut(); }}
            className="tap-44 mt-2 w-full inline-flex items-center justify-center gap-2 rounded-full bg-white border border-[#E2E7F6] px-5 py-2.5 t-small font-bold text-[#64748B]"
          >
            <LogOut size={15} /> الخروج من الحساب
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
      brand={<Brand showTagline />}
      bgClassName="bg-[#F5F7FF] app-atmosphere"
      onSignedIn={() => navigate('/student', { replace: true })}
      onClose={() => navigate('/student', { replace: true })}
    />
  )
}
