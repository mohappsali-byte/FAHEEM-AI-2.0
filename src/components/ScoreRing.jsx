import { useEffect, useState } from 'react'

export function scoreColor(score) {
  const s = Number(score) || 0
  if (s >= 85) return '#10B981'
  if (s >= 60) return '#F59E0B'
  return '#EF4444'
}

export default function ScoreRing({ score = null, size = 140, label = 'الدقة' }) {
  const isUnrated = score === null || score === undefined || !Number.isFinite(Number(score))
  const safe = isUnrated ? 0 : Math.max(0, Math.min(100, Math.round(Number(score))))
  const [shown, setShown] = useState(0)

  useEffect(() => {
    const t = setTimeout(() => setShown(safe), 60)
    return () => clearTimeout(t)
  }, [safe])

  const stroke = Math.max(9, Math.round(size * 0.085))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const offset = isUnrated ? c : c - (shown / 100) * c
  const color = isUnrated ? '#94A3B8' : scoreColor(safe)

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(23,37,84,0.08)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 1s cubic-bezier(0.22,1,0.36,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display font-extrabold leading-none" style={{ color, fontSize: isUnrated ? size * 0.28 : size * 0.3 }}>
          {isUnrated ? '—' : safe}
        </span>
        <span className="mt-1 text-[11px] font-medium text-[#64748B]">{label}</span>
      </div>
    </div>
  )
}
