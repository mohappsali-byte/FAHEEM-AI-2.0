import { Link } from 'react-router-dom'

export function LogoMark({ size = 36, className = '' }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-[14px] text-white font-display font-extrabold shadow-glow ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.5,
        background: 'linear-gradient(145deg, #4338CA 0%, #4F46E5 55%, #14B8A6 100%)',
      }}
    >
      ف
    </span>
  )
}

export default function Brand({ to = '/', size = 36, showTagline = false, className = '' }) {
  return (
    <Link to={to} className={`flex items-center gap-2.5 ${className}`}>
      <LogoMark size={size} />
      <span className="leading-tight">
        <span className="block font-display font-extrabold text-[#172554] text-xl">فهيم</span>
        {showTagline && (
          <span className="block text-[10px] tracking-[0.18em] text-[#64748B] font-medium">FAHEEM AI</span>
        )}
      </span>
    </Link>
  )
}
