import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, ArrowLeft, CheckCircle2, Circle, SlidersHorizontal, Layers,
  Hash, Leaf, BookOpen, Flame, Volume2, ShieldCheck,
} from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import { LEVELS, TOPICS, countWords, levelOf } from '../curriculum'
import { useTextLibrary, countByLevel } from '../texts'
import { bestByText } from '../attempts'

const LEVEL_ICONS = { easy: Leaf, medium: BookOpen, hard: Flame }

export default function Texts() {
  const { data: attempts } = useLiveShared('attempts', { order: '-createdAt' })
  const { texts, loading } = useTextLibrary()
  const [level, setLevel] = useState('all')
  const [topic, setTopic] = useState('all')
  const [query, setQuery] = useState('')

  const bestMap = useMemo(() => bestByText(attempts || []), [attempts])
  const levelCounts = useMemo(() => countByLevel(texts), [texts])

  const filtered = useMemo(() => {
    const q = query.trim()
    return texts.filter((t) => {
      if (level !== 'all' && t.level !== level) return false
      if (topic !== 'all' && t.topic !== topic) return false
      if (q && !`${t.title} ${t.text} ${t.topic}`.includes(q)) return false
      return true
    })
  }, [texts, level, topic, query])

  const completedCount = texts.filter((t) => bestMap.has(t.id)).length

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10">

        <header className="anim-up">
          <p className="text-[11px] font-bold tracking-wide text-[#0D9488]">مكتبة فهيم</p>
          <h1 className="font-display t-hero text-[#172554] mt-1">نصوص القراءة الجهرية</h1>
          <p className="t-body text-[#64748B] mt-2 max-w-2xl leading-relaxed">
            {texts.length} نصاً تعليمياً مشكولاً موزّعة على ثلاثة مستويات متدرّجة الصعوبة.
            اختر مستوى ثم ابدأ القراءة — عدد الكلمات ومستوى الصعوبة ظاهران قبل كل اختبار.
          </p>
        </header>

        {/* بطاقات المستويات */}
        <section className="mt-5 grid gap-3 md:grid-cols-3 anim-up" style={{ animationDelay: '60ms' }}>
          {LEVELS.map((lv) => {
            const Icon = LEVEL_ICONS[lv.id]
            const count = levelCounts[lv.id] || 0
            const done = texts.filter((t) => t.level === lv.id && bestMap.has(t.id)).length
            const pctDone = count ? Math.round((done / count) * 100) : 0
            const activeFilter = level === lv.id
            return (
              <button
                key={lv.id}
                type="button"
                onClick={() => setLevel(activeFilter ? 'all' : lv.id)}
                className="group relative overflow-hidden rounded-3xl border-2 text-right transition hover:-translate-y-0.5 hover:shadow-lift active:scale-[0.995]"
                style={{
                  borderColor: activeFilter ? lv.color : '#E9EDF9',
                  background: `linear-gradient(160deg, ${lv.tint}, #FFFFFF 78%)`,
                }}
              >
                <div className="flex items-start gap-3 p-4">
                  <span
                    className="inline-flex w-12 h-12 items-center justify-center rounded-2xl text-white shrink-0"
                    style={{ background: lv.color }}
                  >
                    <Icon size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="t-level font-display text-[#172554] leading-tight">
                      {lv.name} <span className="text-[0.62em] font-bold text-[#94A3B8]">{lv.en}</span>
                    </p>
                    <p className="t-small text-[#64748B] mt-1 leading-relaxed">{lv.desc}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: lv.soft, color: lv.color }}>
                        {lv.range}
                      </span>
                      <span className="rounded-full bg-white/80 border border-[#E9EDF9] px-2 py-0.5 text-[10px] font-bold text-[#64748B]">
                        {count} نصاً
                      </span>
                    </div>
                  </div>
                </div>
                <div className="px-4 pb-4">
                  <div className="h-1.5 rounded-full bg-white/70 overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pctDone}%`, background: lv.color }} />
                  </div>
                  <p className="text-[10px] text-[#94A3B8] mt-1">أكملت {done} من {count}</p>
                </div>
              </button>
            )
          })}
        </section>

        {/* المرشّحات */}
        <section className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-4 shadow-soft anim-up" style={{ animationDelay: '110ms' }}>
          <div className="flex items-center gap-2 mb-3">
            <SlidersHorizontal size={15} className="text-[#4338CA]" />
            <p className="t-small font-bold text-[#172554]">تصفية النصوص</p>
          </div>

          <div className="relative">
            <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بعنوان النص أو بكلمة فيه…"
              className="w-full rounded-2xl border border-[#E2E7F6] bg-[#FAFBFE] pr-10 pl-3 py-2.5 t-small text-[#172554] placeholder:text-[#94A3B8] outline-none focus:border-primary/50 focus:bg-white transition select-text [-webkit-touch-callout:default]"
            />
          </div>

          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-[#94A3B8] w-14 shrink-0">المستوى</span>
              {[{ id: 'all', name: 'الكل', color: '#4338CA' }, ...LEVELS].map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  onClick={() => setLevel(lv.id)}
                  className="rounded-full px-3 py-1.5 text-[11px] font-bold transition"
                  style={{
                    background: level === lv.id ? (lv.color || '#4338CA') : '#F1F4FD',
                    color: level === lv.id ? '#fff' : '#64748B',
                  }}
                >
                  {lv.name}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-[#94A3B8] w-14 shrink-0">الموضوع</span>
              {[{ id: 'all', name: 'الكل' }, ...TOPICS.map((t) => ({ id: t, name: t }))].map((tp) => (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => setTopic(tp.id)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                    topic === tp.id ? 'bg-[#0D9488] text-white' : 'bg-[#F1F4FD] text-[#64748B] hover:bg-[#E7ECFA]'
                  }`}
                >
                  {tp.name}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-[#EEF1FA] flex items-center justify-between t-small text-[#64748B]">
            <span className="inline-flex items-center gap-1.5"><Layers size={13} /> {filtered.length} نصاً معروضاً</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} className="text-[#10B981]" /> أكملت {completedCount}</span>
          </div>
        </section>

        {/* البطاقات */}
        {loading ? (
          <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-64 rounded-3xl shimmer" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-[#D9DFF0] bg-white/60 p-10 text-center">
            <p className="font-display t-section text-[#172554]">لا يوجد نص بهذه التصفية</p>
            <p className="t-small text-[#64748B] mt-1">جرّب مستوى آخر أو موضوعاً مختلفاً.</p>
            <button
              type="button"
              onClick={() => { setLevel('all'); setTopic('all'); setQuery('') }}
              className="tap-44 mt-4 rounded-full bg-primary text-white px-5 py-2.5 t-small font-bold"
            >
              إزالة التصفية
            </button>
          </div>
        ) : (
          <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((t, i) => {
              const lv = levelOf(t.level)
              const best = bestMap.get(t.id)
              const done = best != null
              const words = countWords(t.text)
              return (
                <article
                  key={t.id}
                  className="anim-up group rounded-3xl bg-white border border-[#E9EDF9] overflow-hidden shadow-soft hover:shadow-lift hover:-translate-y-0.5 transition flex flex-col"
                  style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                >
                  <div className="relative h-32 overflow-hidden">
                    <img
                      src={lv.image}
                      alt=""
                      className="w-full h-full object-cover"
                      loading="lazy"
                      onError={(e) => { e.currentTarget.style.display = 'none' }}
                    />
                    <div
                      className="absolute inset-0"
                      style={{ background: `linear-gradient(155deg, ${lv.color}D9, ${lv.color}55 62%, rgba(23,37,84,0.62))` }}
                    />
                    <div className="absolute inset-0 p-3.5 flex flex-col justify-between">
                      <div className="flex items-start justify-between gap-2">
                        <span className="rounded-full bg-white/25 backdrop-blur px-2.5 py-0.5 text-[10px] font-bold text-white">
                          مستوى {lv.name}
                        </span>
                        <span className="rounded-full bg-white/25 backdrop-blur px-2.5 py-0.5 text-[10px] font-bold text-white inline-flex items-center gap-1">
                          <Hash size={9} /> {words} كلمة
                        </span>
                      </div>
                      <p className="font-display font-extrabold text-lg text-white leading-tight truncate drop-shadow">
                        {t.title}
                      </p>
                    </div>
                  </div>

                  <div className="p-4 flex-1 flex flex-col">
                    <p className="font-reading text-[#172554] leading-relaxed line-clamp-2" style={{ fontSize: '1.05rem', lineHeight: 1.9 }}>
                      {t.text}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#64748B]">
                      <span className="rounded-full px-2 py-0.5 font-bold" style={{ background: lv.soft, color: lv.color }}>{lv.range}</span>
                      {t.topic && (<><span className="w-1 h-1 rounded-full bg-[#CBD5E1]" /><span>{t.topic}</span></>)}
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      {done ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[10px] font-bold text-[#047857]">
                          <CheckCircle2 size={11} /> مكتمل · أفضل درجة {best}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F1F4FD] px-2.5 py-1 text-[10px] font-bold text-[#64748B]">
                          <Circle size={11} /> لم يبدأ
                        </span>
                      )}
                      <span className="text-[10px] text-[#94A3B8] inline-flex items-center gap-1">
                        <Volume2 size={10} /> {t.tip ? 'تدريب صوتي' : 'اختبار'}
                      </span>
                    </div>

                    <Link
                      to={`/student/read/${t.id}`}
                      className="tap-44 mt-3 inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2.5 t-small font-bold text-white transition active:scale-[0.99]"
                      style={{ background: done ? '#172554' : lv.color }}
                    >
                      {done ? 'أعد القراءة' : 'ابدأ القراءة'} <ArrowLeft size={13} />
                    </Link>
                  </div>
                </article>
              )
            })}
          </div>
        )}

        <p className="mt-6 text-[11px] text-[#94A3B8] text-center leading-relaxed inline-flex items-center justify-center gap-1.5 w-full">
          <ShieldCheck size={12} /> «مكتمل» تعني أنك قرأت النص مرة على الأقل وحُفظ تقريرك. النصوص كلها مشكولة تشكيلاً كاملاً.
        </p>
      </div>
    </div>
  )
}
