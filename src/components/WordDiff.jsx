import { useMemo, useState } from 'react'
import {
  CheckCircle2, XCircle, MinusCircle, PlusCircle, Eye, Volume2, X, Clock,
} from 'lucide-react'
import { diffWords } from '../textDiff'
import { normalizeArabic, stripDiacritics } from '../arabic'

// الحالات الخمس: أخضر صحيحة · أحمر مستبدلة · برتقالي محذوفة · بنفسجي مضافة · أزرق تحتاج مراجعة المعلم
export const STATUS = {
  correct: { color: '#047857', bg: 'rgba(16,185,129,0.10)', border: 'rgba(16,185,129,0.34)', label: 'صحيحة', icon: CheckCircle2 },
  substituted: { color: '#B91C1C', bg: 'rgba(239,68,68,0.10)', border: 'rgba(239,68,68,0.34)', label: 'مستبدلة', icon: XCircle },
  missing: { color: '#B45309', bg: 'rgba(245,158,11,0.14)', border: 'rgba(245,158,11,0.38)', label: 'محذوفة', icon: MinusCircle },
  added: { color: '#7C3AED', bg: 'rgba(124,58,237,0.10)', border: 'rgba(124,58,237,0.32)', label: 'مضافة', icon: PlusCircle },
  review: { color: '#1D4ED8', bg: 'rgba(37,99,235,0.10)', border: 'rgba(37,99,235,0.32)', label: 'تحتاج مراجعة', icon: Eye },
}

function fmtSec(s) {
  if (s == null || !Number.isFinite(Number(s))) return ''
  return `${Number(s).toFixed(1)}ث`
}

function formatRange(startSec, endSec) {
  if (startSec == null || !Number.isFinite(Number(startSec))) return ''
  if (endSec != null && Number.isFinite(Number(endSec)) && Number(endSec) > Number(startSec)) {
    return `${fmtSec(startSec)} – ${fmtSec(endSec)}`
  }
  return fmtSec(startSec)
}

export function DiffLegend({ keys = ['correct', 'substituted', 'missing', 'added', 'review'] }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 t-small text-[#64748B]">
      {keys.map((key) => {
        const s = STATUS[key]
        const Icon = s.icon
        return (
          <span key={key} className="inline-flex items-center gap-1.5">
            <Icon size={13} style={{ color: s.color }} />
            <span style={{ color: s.color }} className="font-bold">{s.label}</span>
          </span>
        )
      })}
    </div>
  )
}

/** الحروف التي شكّ فيها التحليل — كلماتها تحتاج مراجعة المعلم */
function nearLetterSet(letters = []) {
  const set = new Set()
  for (const l of Array.isArray(letters) ? letters : []) {
    if (l && l.status === 'near' && l.letter) set.add(stripDiacritics(String(l.letter)))
  }
  return set
}

function hasNear(word, nearSet) {
  if (!nearSet.size) return false
  const letters = stripDiacritics(String(word || '')).split('')
  return letters.some((ch) => nearSet.has(ch))
}

export default function WordDiff({
  reference = '', heard = '', letters = [], ops = null, practice = false, onListen,
}) {
  const [open, setOpen] = useState(null)
  const diff = useMemo(() => {
    if (Array.isArray(ops) && ops.length > 0) {
      return { ops }
    }
    return diffWords(reference, heard)
  }, [ops, reference, heard])
  const nearSet = useMemo(() => nearLetterSet(letters), [letters])

  const items = useMemo(
    () => diff.ops.filter((o) => o.type !== 'added').map((op, i) => {
      let status = op.type
      if (op.type === 'correct' && op.errorCategory === 'low_acoustic_clarity') status = 'review'
      else if (op.type === 'substituted' && !op.confusedPair && hasNear(op.ref, nearSet)) status = 'review'
      return { ...op, status, key: `${op.ref}-${i}` }
    }),
    [diff.ops, nearSet]
  )

  const added = diff.ops.filter((o) => o.type === 'added')

  const counts = items.reduce((acc, it) => {
    acc[it.status] = (acc[it.status] || 0) + 1
    return acc
  }, {})

  const active = open != null ? items[open] : null

  return (
    <div>
      <div className="rounded-2xl bg-[#F8FAFF] border border-[#E4E9F7] p-3 md:p-4">
        <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
          <p className="t-small font-bold text-[#64748B]">النص المرجعي — كلمة بكلمة</p>
          <p className="t-small text-[#94A3B8]">اضغط أي كلمة لتفصيلها</p>
        </div>

        <div className="flex flex-wrap gap-2 justify-start font-reading text-[#172554]" dir="rtl">
          {items.map((op, i) => {
            const s = STATUS[op.status] || STATUS.correct
            const Icon = s.icon
            const range = formatRange(op.startSec, op.endSec)
            return (
              <button
                key={op.key}
                type="button"
                onClick={() => setOpen(open === i ? null : i)}
                className="tap-44 inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 transition active:scale-95"
                style={{
                  background: s.bg,
                  borderColor: open === i ? s.color : s.border,
                  color: s.color,
                  fontSize: 'clamp(1.05rem, 2.2vw, 1.4rem)',
                  lineHeight: 2,
                }}
                aria-label={`${op.ref} — ${s.label}`}
              >
                <Icon size={13} className="shrink-0 opacity-80" />
                <span>{op.ref}</span>
                {op.status === 'substituted' && op.heard && (
                  <span className="text-[0.62em] font-normal opacity-80">← {op.heard}</span>
                )}
                {op.confusedPair && (
                  <span className="text-[0.55em] font-bold px-1.5 rounded bg-white/70">
                    {op.confusedPair.expected}/{op.confusedPair.observed}
                  </span>
                )}
                {range && (
                  <span className="text-[0.5em] font-sans opacity-65" dir="ltr">
                    {range}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {active && (
          <div
            className="mt-3 rounded-2xl bg-white border p-3 anim-pop"
            style={{ borderColor: (STATUS[active.status] || STATUS.correct).border }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="t-small text-[#94A3B8]">الكلمة الصحيحة</p>
                <p className="font-reading text-2xl text-[#172554]">{active.ref}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="inline-flex items-center gap-1.5 t-small font-bold" style={{ color: (STATUS[active.status] || STATUS.correct).color }}>
                    {(() => { const Icon = (STATUS[active.status] || STATUS.correct).icon; return <Icon size={13} /> })()}
                    {(STATUS[active.status] || STATUS.correct).label}
                  </p>
                  {formatRange(active.startSec, active.endSec) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5FF] px-2 py-0.5 text-[10px] font-bold text-[#4338CA]" dir="ltr">
                      <Clock size={10} /> {formatRange(active.startSec, active.endSec)}
                    </span>
                  )}
                  {active.probability != null && (
                    <span className="text-[10px] text-[#64748B]">
                      الوضوح الصوتي: {Math.round(active.probability * 100)}%
                    </span>
                  )}
                </div>
                {active.confusedPair && (
                  <p className="t-small text-[#B91C1C] font-semibold mt-1">
                    اشتباه مخرج ({active.confusedPair.group}): المطلوب «{active.confusedPair.expected}» والمسموع «{active.confusedPair.observed}» في «{active.heard}».
                  </p>
                )}
                {active.status === 'substituted' && active.heard && !active.confusedPair && (
                  <p className="t-small text-[#64748B] mt-1">ما فُرّغ من التسجيل: <span className="font-bold text-[#B91C1C]">{active.heard}</span></p>
                )}
                {active.status === 'missing' && (
                  <p className="t-small text-[#64748B] mt-1">لم تُسمع هذه الكلمة في التسجيل.</p>
                )}
                {active.status === 'review' && (
                  <p className="t-small text-[#64748B] mt-1">
                    {active.acousticNote || 'انخفاض في الوضوح الصوتي أو اشتباه في الحرف — يُفضّل أن يسمعه معلمك.'}
                  </p>
                )}
                {active.status === 'correct' && (
                  <p className="t-small text-[#64748B] mt-1">نُطقت مطابقةً للكلمة المرجعية (تبقى مراجعة التشكيل القصير مع المعلم).</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(null)}
                className="w-9 h-9 rounded-full bg-[#F7F9FF] border border-[#E9EDF9] flex items-center justify-center text-[#64748B] shrink-0"
                aria-label="إغلاق"
              >
                <X size={14} />
              </button>
            </div>

            {practice && onListen && (
              <button
                type="button"
                onClick={() => onListen(active.ref)}
                className="tap-44 mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#EEF0FF] px-3 t-small font-bold text-[#4338CA]"
              >
                <Volume2 size={13} /> اسمع النطق الصحيح
              </button>
            )}
          </div>
        )}
      </div>

      {added.length > 0 && (
        <div className="mt-3 rounded-2xl bg-[#F5F8FF] border border-[#E4E9F7] p-3">
          <p className="t-small font-bold text-[#64748B] mb-2 inline-flex items-center gap-1.5">
            <PlusCircle size={13} style={{ color: STATUS.added.color }} /> كلمات مضافة أو مكررة
          </p>
          <div className="flex flex-wrap gap-2">
            {added.map((op, i) => (
              <span
                key={`${op.heard}-${i}`}
                className="font-reading text-xl px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1.5"
                style={{ background: STATUS.added.bg, color: STATUS.added.color }}
              >
                <span>{op.heard}</span>
                {op.repeated && <span className="text-[10px] font-sans font-bold">(تكرار)</span>}
                {formatRange(op.startSec, op.endSec) && (
                  <span className="text-[10px] font-sans opacity-75" dir="ltr">{formatRange(op.startSec, op.endSec)}</span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2">
        {['correct', 'substituted', 'missing', 'added', 'review'].map((key) => {
          const s = STATUS[key]
          const Icon = s.icon
          const value = key === 'added' ? added.length : (counts[key] || 0)
          return (
            <div key={key} className="rounded-xl border border-[#E4E9F7] bg-white px-2 py-2 text-center">
              <Icon size={14} style={{ color: s.color }} className="mx-auto" />
              <p className="font-display font-bold text-lg leading-tight" style={{ color: s.color }}>{value}</p>
              <p className="text-[10px] text-[#64748B]">{s.label}</p>
            </div>
          )
        })}
      </div>

      {nearSet.size > 0 && (
        <p className="mt-2 text-center t-small text-[#94A3B8]">
          الكلمات الزرقاء تحمل حروفاً أو مخارج صوتية منخفضة الوضوح — مراجعة المعلم تحسمها.
        </p>
      )}
    </div>
  )
}

export { normalizeArabic }
