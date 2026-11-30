import { Link } from 'react-router-dom'
import {
  Mic, Sparkles, FileText, GraduationCap, ArrowLeft, CheckCircle2,
  Waves, BrainCircuit, ShieldCheck, BarChart3, BookOpenText, Smartphone, Ear, KeyRound,
} from 'lucide-react'
import Brand, { LogoMark } from '../components/Brand'
import AccountButton from '../components/AccountButton'
import { HERO_IMAGE, TOTAL_TEXTS, LEVELS } from '../curriculum'

const STEPS = [
  { icon: Mic, title: '١. تسجيل القراءة', text: 'يقرأ الطالب النص بصوته فيُسجَّل عبر ميكروفون الجهاز مباشرة داخل المنصة.', color: '#4338CA' },
  { icon: BrainCircuit, title: '٢. التحليل الذكي', text: 'يحوّل فهيم الصوت إلى نص ويقارنه بكلمة بكلمة بالنص المطلوب، ويحدد الحروف والمخارج.', color: '#0D9488' },
  { icon: GraduationCap, title: '٣. مراجعة المعلم', text: 'يراجع المعلم التحليل ويضيف ملاحظته التربوية قبل اعتماد التقرير.', color: '#B45309' },
  { icon: FileText, title: '٤. التقرير والتوصيات', text: 'يصل الطالب تقرير بدرجة الدقة والكلمات التي أخطأ فيها ونصيحة عملية للتالي.', color: '#2563EB' },
]

const FEATURES = [
  { icon: Ear, title: 'تقييم فوري للنطق', text: 'درجة دقة من ١٠٠ بعد كل محاولة، مع حكم واضح: ممتاز، جيد، أو يحتاج تدريباً.' },
  { icon: Sparkles, title: 'تحليل على مستوى الحرف', text: 'كل حرف في النص يظهر بحالته: صحيح، قريب، أو يحتاج تصحيحاً — مع ملاحظة عن مخرجه.' },
  { icon: BookOpenText, title: 'ثلاثة مستويات متدرّجة', text: `${TOTAL_TEXTS} نصاً مشكولاً على ${LEVELS.length} مستويات: سهل حتى ١١ كلمة، متوسط ١٢–٢٠، وصعب ٢١–٣٠ كلمة.` },
  { icon: BarChart3, title: 'تقارير التقدّم', text: 'متوسط الدقة وأفضل نتيجة وتطوّر المستوى يوماً بيوم، محفوظة لكل طالب على حسابه.' },
  { icon: GraduationCap, title: 'لوحة للمعلم', text: 'متابعة الفصل كاملاً: من يحتاج تدخلاً، ومن بانتظار المراجعة، وتفاصيل كل محاولة.' },
  { icon: Smartphone, title: 'يعمل على كل جهاز', text: 'هاتف أو جهاز لوحي أو حاسوب — واجهة عربية كاملة تعمل من المتصفح دون تثبيت.' },
]

const AI_POINTS = [
  'يحوّل الصوت المسجّل إلى نص عربي تلقائياً.',
  'يقارن النص المستخرج بالنص المرجعي كلمة بكلمة: صحيحة، مستبدلة، محذوفة، مضافة، أو تحتاج مراجعة.',
  'يحدّد حالة كل حرف ومخرجه ويربطها بملاحظة عملية للطالب.',
  'يكتب ملاحظات ونصيحة قصيرة مناسبة لسنّ الطالب.',
]

function scrollToId(id) {
  const el = document.getElementById(id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export default function Landing() {
  return (
    <div className="h-full overflow-y-auto landing-atmosphere">
      {/* شريط التنقل */}
      <header className="sticky top-0 z-30 border-b border-[#E4E9F7]/80 bg-[#F5F7FF]/85 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="max-w-6xl mx-auto w-full px-4 md:px-8 h-16 flex items-center justify-between gap-3">
          <Brand showTagline />
          <nav className="hidden lg:flex items-center gap-1 text-sm text-[#64748B]">
            <button type="button" onClick={() => scrollToId('how')} className="px-3 py-2 rounded-xl hover:bg-white hover:text-[#4338CA] transition">كيف تعمل</button>
            <button type="button" onClick={() => scrollToId('features')} className="px-3 py-2 rounded-xl hover:bg-white hover:text-[#4338CA] transition">المزايا</button>
            <button type="button" onClick={() => scrollToId('ai')} className="px-3 py-2 rounded-xl hover:bg-white hover:text-[#4338CA] transition">الذكاء الاصطناعي</button>
            <Link to="/teacher" className="px-3 py-2 rounded-xl hover:bg-white hover:text-[#4338CA] transition">للمعلم</Link>
            <Link to="/login" className="px-3 py-2 rounded-xl hover:bg-white hover:text-[#4338CA] transition">دخول الطلاب</Link>
          </nav>
          <div className="flex items-center gap-2">
            <AccountButton />
            <Link
              to="/student"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-primary text-white px-4 py-2.5 text-sm font-bold shadow-glow hover:bg-[#3A30B4] transition"
            >
              ابدأ رحلة القراءة <ArrowLeft size={15} />
            </Link>
          </div>
        </div>
      </header>

      {/* البطاقة الرئيسية */}
      <section className="max-w-6xl mx-auto w-full px-4 md:px-8 pt-8 md:pt-14 pb-6">
        <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
          <div className="anim-up">
            <span className="inline-flex items-center gap-2 rounded-full bg-white border border-[#E4E9F7] px-3.5 py-1.5 text-[11px] font-semibold text-[#4338CA] shadow-soft">
              <Sparkles size={13} /> منصة ذكية لتقييم القراءة الجهرية
            </span>
            <h1 className="font-display font-extrabold text-[34px] leading-[1.25] md:text-5xl md:leading-[1.2] text-[#172554] mt-4">
              رحلة ذكية نحو
              <span className="relative inline-block mx-2">
                <span className="relative z-10 text-[#4338CA]">قراءة أفضل</span>
                <span className="absolute inset-x-0 bottom-1 h-3 rounded-full bg-[#14B8A6]/25 -z-0" />
              </span>
            </h1>
            <p className="font-display font-bold text-lg md:text-xl text-[#0D9488] mt-2">نقرأ اليوم لنبدع غداً</p>
            <p className="mt-4 text-sm md:text-base text-[#64748B] leading-relaxed max-w-xl">
              منصة ذكية لتقييم القراءة الجهرية وتنمية المهارات القرائية باللغة العربية.
              يقرأ الطالب النص بصوته، فيحلّل فهيم نطقه كلمة بحرف، ويكتب له تقريراً واضحاً —
              ويمنح المعلم متابعة دقيقة لكل طالب في فصله.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to="/student"
                className="inline-flex items-center gap-2 rounded-full bg-primary text-white px-6 py-3.5 text-sm font-bold shadow-glow hover:bg-[#3A30B4] active:scale-[0.98] transition"
              >
                <Mic size={17} /> ابدأ رحلة القراءة
              </Link>
              <Link
                to="/teacher"
                className="inline-flex items-center gap-2 rounded-full bg-white border border-[#E2E7F6] text-[#172554] px-5 py-3.5 text-sm font-bold hover:border-primary/40 hover:shadow-soft transition"
              >
                <GraduationCap size={17} className="text-[#0D9488]" /> دخول المعلم
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-full bg-[#E8FBF7] border border-[#C7F0E8] text-[#0D9488] px-5 py-3.5 text-sm font-bold hover:border-[#0D9488]/50 transition"
              >
                <KeyRound size={17} /> دخول الطلاب
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-[#64748B]">
              {['تقييم فوري بعد كل محاولة', 'منهج متدرّج للمراحل الأساسية', 'تقارير محفوظة لكل طالب'].map((t) => (
                <span key={t} className="inline-flex items-center gap-1.5">
                  <CheckCircle2 size={13} className="text-[#10B981]" /> {t}
                </span>
              ))}
            </div>
          </div>

          <div className="anim-up relative" style={{ animationDelay: '120ms' }}>
            <div className="absolute -inset-6 rounded-[3rem] bg-gradient-to-br from-[#4338CA]/12 via-transparent to-[#14B8A6]/18 blur-2xl" />
            <div className="relative rounded-[2.2rem] overflow-hidden bg-white border border-[#E4E9F7] shadow-lift">
              <img
                src={HERO_IMAGE}
                alt="طفل يقرأ كتاباً مع موجات صوتية وعناصر ذكاء اصطناعي"
                className="w-full aspect-[16/11] object-cover"
                loading="eager"
              />
              <div className="absolute bottom-3 right-3 left-3 flex items-center gap-3 rounded-2xl bg-white/95 backdrop-blur border border-[#E4E9F7] px-3.5 py-2.5 shadow-soft">
                <span className="w-9 h-9 rounded-xl bg-[#EEF0FF] text-[#4338CA] flex items-center justify-center shrink-0">
                  <Waves size={16} />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] text-[#64748B]">نماذج تقييم النطق</p>
                  <p className="font-display font-bold text-sm text-[#172554]">درجة دقة + ملاحظات على الحروف</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* آلية العمل */}
      <section id="how" className="max-w-6xl mx-auto w-full px-4 md:px-8 py-10 md:py-14 scroll-mt-20">
        <div className="text-center max-w-2xl mx-auto">
          <p className="text-[11px] font-bold tracking-wide text-[#0D9488]">آلية العمل</p>
          <h2 className="font-display font-extrabold text-2xl md:text-4xl text-[#172554] mt-1.5">أربع خطوات من الصوت إلى التقرير</h2>
          <p className="text-sm text-[#64748B] mt-2">مسار واضح يربط الطالب بالمعلم في كل محاولة قراءة.</p>
        </div>
        <div className="mt-8 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {STEPS.map((s, i) => (
            <div
              key={s.title}
              className="anim-up relative rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft hover:shadow-lift transition"
              style={{ animationDelay: `${i * 70}ms` }}
            >
              <span className="absolute top-4 left-4 font-display font-extrabold text-3xl text-[#F1F4FD]">{i + 1}</span>
              <span className="inline-flex w-11 h-11 items-center justify-center rounded-2xl" style={{ background: `${s.color}14`, color: s.color }}>
                <s.icon size={20} />
              </span>
              <p className="font-display font-bold text-base text-[#172554] mt-3">{s.title}</p>
              <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* المزايا */}
      <section id="features" className="max-w-6xl mx-auto w-full px-4 md:px-8 py-10 md:py-14 scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-wide text-[#4338CA]">المزايا الأساسية</p>
            <h2 className="font-display font-extrabold text-2xl md:text-4xl text-[#172554] mt-1.5">ما تحصل عليه في كل محاولة</h2>
          </div>
        </div>
        <div className="mt-7 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURES.map((f, i) => (
            <div
              key={f.title}
              className="anim-up rounded-3xl bg-white border border-[#E9EDF9] p-5 shadow-soft hover:-translate-y-0.5 hover:shadow-lift transition"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <span className="inline-flex w-11 h-11 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4338CA]">
                <f.icon size={20} />
              </span>
              <p className="font-display font-bold text-base text-[#172554] mt-3">{f.title}</p>
              <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* دور الذكاء الاصطناعي */}
      <section id="ai" className="max-w-6xl mx-auto w-full px-4 md:px-8 py-10 md:py-14 scroll-mt-20">
        <div className="rounded-[2.2rem] bg-[#172554] text-white p-6 md:p-10 relative overflow-hidden">
          <div
            className="pointer-events-none absolute -top-24 -left-16 w-80 h-80 rounded-full blur-3xl"
            style={{ background: 'radial-gradient(circle, rgba(20,184,166,0.45), transparent 70%)' }}
          />
          <div
            className="pointer-events-none absolute -bottom-28 right-0 w-80 h-80 rounded-full blur-3xl"
            style={{ background: 'radial-gradient(circle, rgba(67,56,202,0.55), transparent 70%)' }}
          />
          <div className="relative grid lg:grid-cols-2 gap-8 items-center">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[11px] font-semibold">
                <BrainCircuit size={13} /> دور الذكاء الاصطناعي
              </span>
              <h2 className="font-display font-extrabold text-2xl md:text-4xl mt-4 leading-snug">
                يسمع القراءة، ويشرح الخطأ، ويقترح الخطوة التالية
              </h2>
              <p className="text-sm text-white/70 mt-3 leading-relaxed">
                لا يحكم فهيم على الطالب بالنجاح أو الرسوب. وظيفته أن يوضّح أين وقع الخطأ بالضبط
                ليصلحه الطالب ومعلمه، وأن يجعل التقدّم مرئياً.
              </p>
              <ul className="mt-5 space-y-2.5">
                {AI_POINTS.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm text-white/85">
                    <span className="mt-1 w-1.5 h-1.5 rounded-full bg-[#14B8A6] shrink-0" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-3xl bg-white/[0.06] border border-white/12 p-5 backdrop-blur">
              <div className="flex items-center justify-between text-[11px] text-white/60">
                <span>نموذج تقرير</span>
                <span className="inline-flex items-center gap-1"><ShieldCheck size={12} /> تقديري لا نهائي</span>
              </div>
              <p className="reading-text text-3xl md:text-4xl font-bold mt-3 text-white">الْبَابُ مَفْتُوحٌ</p>
              <div className="mt-4 flex flex-wrap gap-2 reading-text text-lg">
                <span className="px-2.5 py-1 rounded-lg bg-[#10B981]/20 text-[#6EE7B7]">الْبَابُ</span>
                <span className="px-2.5 py-1 rounded-lg bg-[#EF4444]/20 text-[#FCA5A5]">مَفْتُوحُ</span>
                <span className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/20 text-[#FCD34D]">ـنٌ</span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                {[
                  ['الدقة', '٨٦'],
                  ['كلمات صحيحة', '١'],
                  ['تحتاج مراجعة', '١'],
                ].map(([l, v]) => (
                  <div key={l} className="rounded-2xl bg-white/[0.07] border border-white/10 py-2.5">
                    <p className="font-display font-extrabold text-lg text-[#14B8A6]">{v}</p>
                    <p className="text-[10px] text-white/60">{l}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[11px] text-white/55 leading-relaxed">
                مثال توضيحي لشكل التقرير — الأرقام تتغيّر بحسب قراءة كل طالب.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* دعوة للمعلم */}
      <section className="max-w-6xl mx-auto w-full px-4 md:px-8 py-10 md:py-14">
        <div className="rounded-[2.2rem] bg-white border border-[#E9EDF9] p-6 md:p-10 shadow-soft grid lg:grid-cols-[1.4fr_1fr] gap-8 items-center">
          <div>
            <p className="text-[11px] font-bold tracking-wide text-[#0D9488]">للمعلم</p>
            <h2 className="font-display font-extrabold text-2xl md:text-3xl text-[#172554] mt-1.5">
              كل فصل في شاشة واحدة
            </h2>
            <p className="text-sm text-[#64748B] mt-2 leading-relaxed max-w-xl">
              لوحة المعلم تجمع محاولات الطلاب ودرجاتهم، وتضع المحاولات التي تحتاج مراجعتك في المقدمة،
              وتتيح لك مراجعة التحليل كلمة بكلمة قبل اعتماد التقرير.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                to="/teacher"
                className="inline-flex items-center gap-2 rounded-full bg-[#172554] text-white px-5 py-3 text-sm font-bold hover:bg-[#0F1B3D] transition"
              >
                <GraduationCap size={16} /> دخول لوحة المعلم
              </Link>
              <Link
                to="/student"
                className="inline-flex items-center gap-2 rounded-full border border-[#E2E7F6] px-5 py-3 text-sm font-bold text-[#172554] hover:border-primary/40 transition"
              >
                تجربة واجهة الطالب
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'طلاب الفصل', icon: GraduationCap },
              { label: 'بانتظار المراجعة', icon: FileText },
              { label: 'متوسط الدقة', icon: BarChart3 },
              { label: 'تطوّر المستوى', icon: Sparkles },
            ].map((c) => (
              <div key={c.label} className="rounded-2xl bg-[#F5F7FF] border border-[#E9EDF9] p-3.5">
                <span className="inline-flex w-8 h-8 items-center justify-center rounded-xl bg-white text-[#4338CA] shadow-soft">
                  <c.icon size={15} />
                </span>
                <p className="text-[11px] font-semibold text-[#64748B] mt-2">{c.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* التذييل */}
      <footer className="border-t border-[#E4E9F7] bg-white/70 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-6xl mx-auto w-full px-4 md:px-8 py-8 grid md:grid-cols-[1.4fr_1fr_1fr] gap-8">
          <div>
            <div className="flex items-center gap-2.5">
              <LogoMark size={34} />
              <div>
                <p className="font-display font-extrabold text-[#172554] leading-tight">فهيم · FAHEEM AI</p>
                <p className="text-[11px] text-[#0D9488] font-semibold">نقرأ اليوم لنبدع غداً</p>
              </div>
            </div>
            <p className="text-xs text-[#64748B] mt-3 leading-relaxed max-w-sm">
              منصة تعليمية ذكية لتقييم القراءة الجهرية باللغة العربية وتنمية المهارات القرائية
              لدى تلاميذ المراحل الأساسية، مع متابعة كاملة للمعلم.
            </p>
          </div>
          <div>
            <p className="text-xs font-bold text-[#172554]">المنصة</p>
            <div className="mt-2.5 flex flex-col gap-1.5 text-xs text-[#64748B]">
              <Link to="/student" className="hover:text-[#4338CA] transition">واجهة الطالب</Link>
              <Link to="/student/texts" className="hover:text-[#4338CA] transition">مكتبة النصوص</Link>
              <Link to="/teacher" className="hover:text-[#4338CA] transition">لوحة المعلم</Link>
            </div>
          </div>
          <div>
            <p className="text-xs font-bold text-[#172554]">معلومات</p>
            <div className="mt-2.5 flex flex-col gap-1.5 text-xs text-[#64748B]">
              <Link to="/privacy" className="hover:text-[#4338CA] transition">سياسة الخصوصية</Link>
              <Link to="/privacy" className="hover:text-[#4338CA] transition">كيف نستخدم البيانات</Link>
              <a href="mailto:support@whacka.app" className="hover:text-[#4338CA] transition">الدعم الفني</a>
            </div>
          </div>
        </div>
        <div className="border-t border-[#EEF1FA]">
          <div className="max-w-6xl mx-auto w-full px-4 md:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
            <p>© {new Date().getFullYear()} فهيم | FAHEEM AI — جميع الحقوق محفوظة.</p>
            <p>التقييم آلي تقديري ولا يغني عن ملاحظة المعلم.</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
