import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, LogIn } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useMyEnrollment } from '../students'
import { displayNameOf } from '../components/AccountButton'
import JoinClassCard from '../components/JoinClassCard'
import { FaheemGuide } from '../components/FaheemMascot'

export default function StudentJoin() {
  const navigate = useNavigate()
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const { enrollment, loading: enrollmentLoading, refetch } = useMyEnrollment(
    signedIn && !isTeacher ? user?.id : null
  )

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/student"
            className="tap-44 inline-flex items-center gap-1.5 text-sm font-bold text-[#4338E8]"
          >
            <ArrowRight size={18} /> العودة للرئيسية
          </Link>
        </div>

        <FaheemGuide
          mood={enrollment?.status === 'linked' ? 'celebrating' : 'happy'}
          title="فصلي ومعلمي"
          message={
            !signedIn
              ? 'سجّل الدخول أولاً بحسابك لتتمكّن من إرسال طلب الانضمام إلى معلمك.'
              : enrollment?.status === 'linked'
                ? 'أنت منضم إلى فصل معلمك! واجباتك وتقاريرك تصل إليه مباشرة.'
                : enrollment?.status === 'requested'
                  ? 'طلبك وصل بأمان إلى معلمك، وبمجرد موافقته ستبدأ الواجبات بالظهور لك.'
                  : 'اكتب اسمك واختر صفك الدراسي ثم اضغط «أرسل الطلب إلى معلمي» أو أدخل رمز الفصل.'
          }
          action={
            !signedIn ? (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold"
              >
                <LogIn size={17} /> دخول الطالب
              </button>
            ) : null
          }
        />

        {signedIn && (
          <JoinClassCard
            key={isTeacher ? 'teacher-preview' : (enrollment?.status || 'none')}
            enrollment={enrollment}
            enrollmentLoading={enrollmentLoading}
            isTeacherPreview={isTeacher}
            user={user}
            defaultName={displayNameOf(user)}
            onDone={refetch}
          />
        )}
      </div>
    </div>
  )
}
