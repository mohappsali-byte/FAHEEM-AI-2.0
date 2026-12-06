import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, ArrowLeft, CheckCircle2, Circle, Leaf, BookOpen, Flame,
  GraduationCap, Sparkles, Headphones,
} from 'lucide-react'
import { useLiveShared } from '../lib/useLive'
import { useAuth } from '../hooks/useAuth'
import { LEVELS, TOPICS, countWords, levelOf } from '../curriculum'
import { useTextLibrary, countByLevel } from '../texts'
import { bestByText } from '../attempts'
import { readPracticeLog } from '../gamification'
import { GRADE_CARDS, useStudentPrefs } from '../hooks/useStudentPrefs'
import { FaheemGuide } from '../components/FaheemMascot'

const LEVEL_ICONS = { easy: Leaf, medium: BookOpen, hard: Flame }

function studentLevelLabel(lv) {
  if (!lv) return 'سهل'
  return lv.id === 'hard' ? 'متقدم' : lv.name
}

function studentLevelDesc(lv) {
  if (!lv) return ''
  if (lv.id === 'easy') return 'جمل قصيرة ومألوفة تناسب البدايات والمراجعة السريعة.'
  if (lv.id === 'medium') return 'فقرات متوسطة تزيد الطلاقة وتدرّب على مخارج الحروف.'
  return 'نصوص أطول وتراكيب غنية لتميّز القراءة الجهرية.'
}

export default function Texts() {
  const { signedIn, user } = useAuth()
  const isTeacher = user?.kind === 'teacher'
  const canLoadStudentData = signedIn && !isTeacher
  const { data: attempts } = useLiveShared('attempts', { order: '-createdAt', enabled: canLoadStudentData })
  const { texts, loading } = useTextLibrary()
  const { grade, gradeInfo, setGrade, setTextSize } = useStudentPrefs()

  const [level, setLevel] = useState('all')
  const [topic, setTopic] = useState('all')
  const [query, setQuery] = useState('')
  const [practiceLog, setPracticeLog] = useState(() => (canLoadStudentData ? readPracticeLog(user?.id) : []))

  useEffect(() => {
    if (!canLoadStudentData) {
      setPracticeLog([])
      return undefined
    }
    const sync = () => setPracticeLog(readPracticeLog(user?.id))
    sync()
    window.addEventListener('faheem:practice-updated', sync)
    return () => window.removeEventListener('faheem:practice-updated', sync)
  }, [canLoadStudentData, user?.id])

  const bestMap = useMemo(
    () => bestByText(canLoadStudentData && Array.isArray(attempts) ? attempts : []),
    [canLoadStudentData, attempts]
  )
  const practicedSet = useMemo(
    () => new Set((canLoadStudentData ? practiceLog : []).map((p) => p.textId).filter(Boolean)),
    [canLoadStudentData, practiceLog]
  )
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

  function handleSelectGrade(g) {
    setGrade(g.id)
    setLevel(g.suggestedLevel)
    if (g.band === 'early') setTextSize('large')
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-4 md:px-8 py-5 md:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12 space-y-5">

        <header className="anim-up flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display t-title text-[#1E293B]">تدرّب بنفسك</h1>
            <p className="t-small text-[#475569] mt-1">
              اختر صفك ومستوى القراءة من بين {texts.length} نصاً مشكولاً تشكيلاً كاملاً.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-2xl bg-[#EEF0FF] border border-[#C7D2FE] px-3.5 py-2 text-xs font-bold text-[#4338E8] whitespace-nowrap">
            <Headphones size={15} /> تدريب ذاتي خاص بك
          </span>
        </header>

        <FaheemGuide
          mood="happy"
          title="ركن التدريب الحر"
          message="هنا تتدرّب بحرّية تامّة وتستمع إلى النطق الصحيح لكل كلمة، ولا تُرسل نتائج هذا التدريب إلى معلمك."
        />

        {/* اختيار الصف الدراسي (١ إلى ٦) مع مراعاة الفروق العمرية */}
        <section className="anim-up student-card rounded-3xl p-4 md:p-5" style={{ animationDelay: '50ms' }}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-base sm:text-lg text-[#1E293B] inline-flex items-center gap-2">
              <GraduationCap size={19} className="text-[#635BFF]" /> اختر صفك الدراسي
            </h2>
            <span className="text-xs font-medium text-[#475569]">{gradeInfo.tip}</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {GRADE_CARDS.map((g) => {
              const active = grade === g.id
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleSelectGrade(g)}
                  className="tap-44 rounded-2xl border-2 p-3 text-right transition flex items-center gap-2.5 active:scale-[0.98]"
                  style={{
                    background: active ? g.tint : '#FFFFFF',
                    borderColor: active ? g.color : '#E6E3FF',
                  }}
                >
                  <span
                    className="w-9 h-9 rounded-xl font-display font-extrabold text-base flex items-center justify-center shrink-0"
                    style={{
                      background: active ? g.color : '#F8F7FF',
                      color: active ? '#FFFFFF' : g.color,
                    }}
                  >
                    {g.number}
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-extrabold text-[#1E293B] truncate">
                      الصف {g.short}
                    </p>
                    <p className="text-[11px] text-[#64748B] truncate">
                      {g.suggestedLevel === 'easy' ? 'مناسب: سهل' : g.suggestedLevel === 'medium' ? 'مناسب: متوسط' : 'مناسب: متقدم'}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* اختيار مستوى الصعوبة: سهل / متوسط / متقدم */}
        <section className="anim-up grid gap-3 md:grid-cols-3" style={{ animationDelay: '80ms' }}>
          {LEVELS.map((lv) => {
            const Icon = LEVEL_ICONS[lv.id]
            const count = levelCounts[lv.id] || 0
            const done = texts.filter((t) => t.level === lv.id && (bestMap.has(t.id) || practicedSet.has(t.id))).length
            const pctDone = count ? Math.round((done / count) * 100) : 0
            const active = level === lv.id
            const label = studentLevelLabel(lv)
            const color = lv.id === 'hard' ? '#635BFF' : lv.id === 'medium' ? '#F59E0B' : '#22C55E'
            const tint = lv.id === 'hard' ? '#EEF0FF' : lv.id === 'medium' ? '#FFFBEB' : '#ECFDF5'

            return (
              <button
                key={lv.id}
                type="button"
                onClick={() => setLevel(active ? 'all' : lv.id)}
                className="tap-44 rounded-3xl border-2 p-4 text-right transition flex flex-col justify-between gap-3 active:scale-[0.99]"
                style={{
                  borderColor: active ? color : '#E6E3FF',
                  background: active ? tint : '#FFFFFF',
                }}
              >
                <div className="flex items-start gap-3">
                  <span
                    className="w-11 h-11 rounded-2xl text-white flex items-center justify-center shrink-0"
                    style={{ background: color }}
                  >
                    <Icon size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-display text-lg text-[#1E293B]">مستوى {label}</p>
                      <span className="text-xs font-bold tabular-nums" style={{ color }}>
                        {count} نصاً
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                      {studentLevelDesc(lv)}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#64748B] mb-1">
                    <span>{lv.range}</span>
                    <span className="tabular-nums">تدرّبت على {done} من {count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EEF0FF] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pctDone}%`, background: color }}
                    />
                  </div>
                </div>
              </button>
            )
          })}
        </section>

        {/* البحث والموضوع */}
        <section className="student-card rounded-3xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search size={17} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#64748B]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث باسم النص أو كلمة منه…"
                className="w-full rounded-2xl border border-[#E6E3FF] bg-[#F8F7FF] pr-10 pl-3 py-3 text-sm text-[#1E293B] placeholder:text-[#94A3B8] outline-none focus:border-[#635BFF] focus:bg-white transition select-text [-webkit-touch-callout:default]"
              />
            </div>
            {(level !== 'all' || topic !== 'all' || query) && (
              <button
                type="button"
                onClick={() => { setLevel('all'); setTopic('all'); setQuery('') }}
                className="tap-44 rounded-2xl bg-[#EEF0FF] px-4 py-2.5 text-xs font-bold text-[#4338E8] whitespace-nowrap shrink-0"
              >
                عرض كل النصوص ({texts.length})
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[{ id: 'all', name: 'كل المواضيع' }, ...TOPICS.map((t) => ({ id: t, name: t }))].map((tp) => {
              const active = topic === tp.id
              return (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => setTopic(tp.id)}
                  className={`tap-44 rounded-2xl px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 transition ${
                    active
                      ? 'bg-[#635BFF] text-white'
                      : 'bg-[#F8F7FF] text-[#475569] border border-[#E6E3FF] hover:border-[#635BFF]'
                  }`}
                >
                  {tp.name}
                </button>
              )
            })}
          </div>
        </section>

        {/* بطاقات النصوص */}
        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-56 rounded-3xl shimmer" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="student-card rounded-3xl p-10 text-center">
            <p className="font-display text-xl text-[#1E293B]">لم نجد نصاً مطابقاً</p>
            <p className="text-sm text-[#475569] mt-1">اختر موضوعاً آخر أو اعرض جميع النصوص.</p>
            <button
              type="button"
              onClick={() => { setLevel('all'); setTopic('all'); setQuery('') }}
              className="tap-44 mt-4 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold"
            >
              عرض كل النصوص
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((t) => {
              const lv = levelOf(t.level)
              const label = studentLevelLabel(lv)
              const best = bestMap.get(t.id)
              const practiced = practicedSet.has(t.id)
              const done = best != null || practiced
              const words = countWords(t.text)
              const accent = lv.id === 'hard' ? '#635BFF' : lv.id === 'medium' ? '#F59E0B' : '#22C55E'

              return (
                <article
                  key={t.id}
                  className="student-card rounded-3xl p-5 flex flex-col justify-between gap-4 hover:border-[#635BFF] transition"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs font-bold">
                      <span style={{ color: accent }}>
                        {label} · {words} كلمة{t.topic ? ` · ${t.topic}` : ''}
                      </span>
                      {done ? (
                        <span className="inline-flex items-center gap-1 text-[#16A34A] shrink-0">
                          <CheckCircle2 size={14} /> {best != null ? `أفضل: ${best}` : 'تم التدريب'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#94A3B8] shrink-0">
                          <Circle size={12} /> جديد
                        </span>
                      )}
                    </div>

                    <h3 className="font-display text-lg text-[#1E293B] mt-2 truncate">{t.title}</h3>

                    <p
                      className="font-reading text-[#1E293B]/90 mt-2 line-clamp-2"
                      style={{
                        fontSize: gradeInfo.band === 'early' ? '1.25rem' : '1.1rem',
                        lineHeight: 2,
                      }}
                    >
                      {t.text}
                    </p>
                  </div>

                  <Link
                    to={`/student/read/${t.id}?mode=practice`}
                    className="tap-44 w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-white transition active:scale-[0.98]"
                    style={{ background: done ? '#4338E8' : accent }}
                  >
                    <Sparkles size={16} />
                    {done ? 'تدرّب مجدداً' : 'ابدأ التدريب'}
                    <ArrowLeft size={15} />
                  </Link>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
