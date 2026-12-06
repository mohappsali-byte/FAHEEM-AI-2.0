import { LogIn, ChevronDown } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'

export function initialsOf(name = '') {
  const clean = String(name).trim()
  if (!clean) return '؟'
  const parts = clean.split(/\s+/)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return clean.slice(0, 2).toUpperCase()
}

export function displayNameOf(user) {
  if (!user) return ''
  return user.displayName || user.handle || (user.kind === 'teacher' ? 'المعلم' : 'طالب')
}

export default function AccountButton({ compact = false }) {
  const { signedIn, user, openAccount } = useAuth()
  const navigate = useNavigate()
  const name = displayNameOf(user)

  return (
    <button
      type="button"
      onClick={() => (signedIn ? openAccount() : navigate('/login'))}
      className="inline-flex items-center gap-2 rounded-full border border-[#E2E7F6] bg-white pl-1.5 pr-3 py-1.5 hover:border-primary/40 hover:shadow-soft transition"
      title={signedIn ? 'حسابي' : 'تسجيل الدخول'}
    >
      <span
        className={`w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${
          signedIn ? 'text-white' : 'bg-[#EEF1FA] text-[#64748B]'
        }`}
        style={signedIn ? { background: 'linear-gradient(140deg,#4338CA,#14B8A6)' } : undefined}
      >
        {signedIn ? initialsOf(name) : <LogIn size={14} />}
      </span>
      {!compact && (
        <span className="flex items-center gap-1 text-xs font-semibold text-[#172554] max-w-[110px] truncate">
          {signedIn ? name : 'تسجيل الدخول'}
          <ChevronDown size={13} className="text-[#94A3B8] shrink-0" />
        </span>
      )}
    </button>
  )
}
