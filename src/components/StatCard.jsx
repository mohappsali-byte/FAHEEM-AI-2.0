export default function StatCard({ label, value, suffix, icon: Icon, tone = 'primary', hint }) {
  const tones = {
    primary: { bg: 'rgba(67,56,202,0.10)', fg: '#4338CA' },
    teal: { bg: 'rgba(20,184,166,0.12)', fg: '#0D9488' },
    gold: { bg: 'rgba(245,158,11,0.14)', fg: '#B45309' },
    red: { bg: 'rgba(239,68,68,0.10)', fg: '#B91C1C' },
    green: { bg: 'rgba(16,185,129,0.12)', fg: '#047857' },
  }
  const t = tones[tone] || tones.primary

  return (
    <div className="rounded-3xl bg-white border border-[#E9EDF9] p-4 md:p-5 shadow-soft hover:shadow-lift transition">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold text-[#64748B]">{label}</p>
        {Icon && (
          <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: t.bg, color: t.fg }}>
            <Icon size={15} />
          </span>
        )}
      </div>
      <p className="font-display font-extrabold text-2xl md:text-3xl mt-1.5 text-[#172554] leading-none">
        {value}
        {suffix && <span className="text-xs font-medium text-[#94A3B8] mr-1">{suffix}</span>}
      </p>
      {hint && <p className="text-[11px] text-[#94A3B8] mt-1.5">{hint}</p>}
    </div>
  )
}
