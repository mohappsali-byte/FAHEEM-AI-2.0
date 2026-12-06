import { Link } from 'react-router-dom'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import Brand from '../components/Brand'

const SECTIONS = [
  {
    title: 'ما الذي نجمعه؟',
    body:
      'اسم حساب الطالب وبريده الإلكتروني عند تسجيل الدخول، وتسجيلاته الصوتية أثناء الاختبار، والنص المستخرج من التسجيل، ودرجة الدقة والملاحظات الناتجة عنها. لا نطلب أي بيانات لا تحتاجها المنصة لعملها.',
  },
  {
    title: 'من يرى المحاولة؟',
    body:
      'كل محاولة يراها الطالب صاحبها ومعلم الفصل فقط. لا تُعرض محاولات الطالب لبقية الطلاب، ولا تُنشر في أي مكان عام.',
  },
  {
    title: 'كيف نستخدم التسجيل الصوتي؟',
    body:
      'يُستخدم التسجيل لتحويل الكلام إلى نص وتحليل النطق فقط. التقرير يُبنى على النص المستخرج من التسجيل عند إجراء المحاولة.',
  },
  {
    title: 'دقة التقييم',
    body:
      'التقييم آلي تقديري، وقد يختلف النص المستخرج عن نطق الطالب في الحروف المتشابهة والحركات. لذلك يبقى دور المعلم هو المرجع الأخير، وله أن يراجع كل تقرير ويضيف ملاحظته قبل اعتماده.',
  },
  {
    title: 'حقوقك',
    body:
      'يمكنك تعديل اسم حسابك أو حذفه من شاشة الحساب داخل التطبيق. حذف الحساب يوقف وصولك إلى المنصة، ويمكن للمعلم إزالة المحاولات غير المرغوب فيها من لوحة المراجعة.',
  },
]

export default function Privacy() {
  return (
    <div className="h-full overflow-y-auto landing-atmosphere">
      <header className="border-b border-[#E4E9F7] bg-[#F5F7FF]/85 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="max-w-3xl mx-auto w-full px-4 md:px-8 h-16 flex items-center justify-between">
          <Brand showTagline />
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4338CA]">
            <ArrowRight size={14} /> الرئيسية
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto w-full px-4 md:px-8 py-8 md:py-12 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <span className="inline-flex items-center gap-2 rounded-full bg-white border border-[#E4E9F7] px-3.5 py-1.5 text-[11px] font-bold text-[#0D9488] shadow-soft">
          <ShieldCheck size={13} /> الخصوصية والبيانات
        </span>
        <h1 className="font-display font-extrabold text-3xl md:text-4xl text-[#172554] mt-4">سياسة الخصوصية</h1>
        <p className="text-sm text-[#64748B] mt-2 leading-relaxed">
          نكتب هنا بلغة واضحة كيف يتعامل فهيم مع بيانات الطالب ومعلمه.
        </p>

        <div className="mt-7 space-y-3">
          {SECTIONS.map((s, i) => (
            <section key={s.title} className="anim-up rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft" style={{ animationDelay: `${i * 60}ms` }}>
              <h2 className="font-display font-bold text-lg text-[#172554]">{s.title}</h2>
              <p className="text-sm text-[#64748B] mt-1.5 leading-relaxed">{s.body}</p>
            </section>
          ))}
        </div>

        <p className="mt-6 text-[11px] text-[#94A3B8] leading-relaxed">
          لأي استفسار عن البيانات أو طلب حذفها، يمكنك التواصل مع معلم الفصل أو إدارة المنصة التعليمية.
        </p>
      </main>
    </div>
  )
}
