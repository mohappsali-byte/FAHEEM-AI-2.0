import { useMemo, useState } from 'react'
import { stripDiacritics } from '../arabic'

const STYLES = {
  good: { bg: 'rgba(16,185,129,0.12)', fg: '#047857', border: 'rgba(16,185,129,0.32)' },
  near: { bg: 'rgba(245,158,11,0.14)', fg: '#B45309', border: 'rgba(245,158,11,0.38)' },
  bad: { bg: 'rgba(239,68,68,0.11)', fg: '#B91C1C', border: 'rgba(239,68,68,0.32)' },
  neutral: { bg: 'rgba(23,37,84,0.05)', fg: 'rgba(23,37,84,0.55)', border: 'rgba(23,37,84,0.12)' },
}

const LABELS = { good: 'صحيح', near: 'قريب', bad: 'يحتاج تصحيح', neutral: '—' }

export default function LetterChips({ target = '', letters = [] }) {
  const [selected, setSelected] = useState(null)

  const chars = useMemo(
    () => stripDiacritics(target).split('').filter((ch) => /[\u0621-\u064A]/.test(ch)),
    [target]
  )

  const items = chars.map((ch, i) => {
    const match = letters[i]
    const status = match && STYLES[match.status] ? match.status : 'neutral'
    return { ch, status, note: match?.note || '' }
  })

  if (!items.length) return null

  const active = selected != null ? items[selected] : null

  return (
    <div>
      <div className="flex flex-wrap gap-2 justify-center" dir="rtl">
        {items.map((it, i) => {
          const s = STYLES[it.status]
          return (
            <button
              key={`${it.ch}-${i}`}
              type="button"
              onClick={() => setSelected(selected === i ? null : i)}
              className="w-12 h-14 md:w-14 md:h-16 rounded-2xl border flex flex-col items-center justify-center transition active:scale-95"
              style={{ background: s.bg, borderColor: selected === i ? s.fg : s.border }}
            >
              <span className="reading-text text-2xl md:text-3xl leading-none font-semibold" style={{ color: s.fg }}>
                {it.ch}
              </span>
              <span className="mt-1 text-[9px] font-medium" style={{ color: s.fg, opacity: 0.85 }}>
                {LABELS[it.status]}
              </span>
            </button>
          )
        })}
      </div>
      <p className="mt-3 text-center text-xs text-[#64748B] min-h-[18px]">
        {active
          ? active.note || (active.status === 'good' ? `الحرف «${active.ch}» نُطق بشكل صحيح.` : `راجع الحرف «${active.ch}» مع معلمك.`)
          : 'اضغط على أي حرف لترى ملاحظته'}
      </p>
    </div>
  )
}
