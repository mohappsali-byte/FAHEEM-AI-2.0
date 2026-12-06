/**
 * شخصية «فهيم» الكرتونية الأصلية — مرشد تعليمي لطيف للأطفال
 * الحالات: happy | waving | listening | celebrating | encouraging | thinking
 */
export default function FaheemMascot({ mood = 'happy', size = 88, className = '' }) {
  const eyeScaleY = mood === 'celebrating' ? 0.35 : 1
  const cheekOpacity = mood === 'celebrating' || mood === 'happy' ? 0.55 : 0.35

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 select-none ${mood === 'happy' || mood === 'waving' ? 'float-slow' : ''} ${className}`}
      role="img"
      aria-label="شخصية فهيم التعليمية"
    >
      <defs>
        <linearGradient id="faheemBody" x1="24" y1="26" x2="96" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C75FF" />
          <stop offset="100%" stopColor="#4338E8" />
        </linearGradient>
        <linearGradient id="faheemBelly" x1="40" y1="62" x2="80" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#EEF0FF" />
        </linearGradient>
      </defs>

      {/* هالة خفيفة خلف الشخصية */}
      <circle cx="60" cy="64" r="52" fill="#EEF0FF" />

      {/* الجناح الأيمن (يلوّح عند الترحيب أو الاحتفال) */}
      <g transform={mood === 'waving' || mood === 'celebrating' ? 'rotate(-24 92 72)' : 'rotate(8 92 72)'}>
        <ellipse cx="96" cy="76" rx="13" ry="20" fill="#5248F0" />
      </g>

      {/* الجناح الأيسر */}
      <g transform={mood === 'celebrating' ? 'rotate(24 28 72)' : 'rotate(-8 28 72)'}>
        <ellipse cx="24" cy="76" rx="13" ry="20" fill="#5248F0" />
      </g>

      {/* الجسم الرئيسي */}
      <rect x="25" y="34" width="70" height="74" rx="35" fill="url(#faheemBody)" />

      {/* البطن */}
      <ellipse cx="60" cy="83" rx="23" ry="21" fill="url(#faheemBelly)" />
      {/* كتاب صغير لطيف على البطن */}
      <path d="M50 82C54 79.5 58 80.5 60 82.5C62 80.5 66 79.5 70 82V92C66 90 62 90.8 60 92.5C58 90.8 54 90 50 92V82Z" fill="#FBBF24" />
      <path d="M60 82.5V92.5" stroke="#FFFBEB" strokeWidth="1.6" strokeLinecap="round" />

      {/* قبعة التعلّم البنفسجية الذهبية */}
      <path d="M36 33L60 22L84 33L60 42L36 33Z" fill="#1E293B" />
      <rect x="46" y="36" width="28" height="8" rx="4" fill="#334155" />
      <path d="M81 34V47" stroke="#FBBF24" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="81" cy="49" r="3.6" fill="#FBBF24" />

      {/* سماعات لطيفة في حالة الاستماع */}
      {mood === 'listening' && (
        <g>
          <path d="M23 60C23 39 97 39 97 60" stroke="#22C55E" strokeWidth="5" strokeLinecap="round" />
          <rect x="16" y="54" width="11" height="20" rx="5.5" fill="#22C55E" />
          <rect x="93" y="54" width="11" height="20" rx="5.5" fill="#22C55E" />
        </g>
      )}

      {/* العينان */}
      <ellipse cx="45" cy="56" rx="11.5" ry="12" fill="#FFFFFF" />
      <ellipse cx="75" cy="56" rx="11.5" ry="12" fill="#FFFFFF" />

      {mood === 'celebrating' ? (
        <>
          <path d="M38 56C41 51 49 51 52 56" stroke="#1E293B" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M68 56C71 51 79 51 82 56" stroke="#1E293B" strokeWidth="3.2" strokeLinecap="round" />
        </>
      ) : (
        <g transform={`translate(0, ${(1 - eyeScaleY) * 6})`}>
          <circle cx="46" cy="56" r="5.8" fill="#1E293B" />
          <circle cx="74" cy="56" r="5.8" fill="#1E293B" />
          <circle cx="48" cy="53.5" r="2.1" fill="#FFFFFF" />
          <circle cx="76" cy="53.5" r="2.1" fill="#FFFFFF" />
        </g>
      )}

      {/* خدود وردية */}
      <ellipse cx="33" cy="65" rx="4.5" ry="2.8" fill="#FB7185" opacity={cheekOpacity} />
      <ellipse cx="87" cy="65" rx="4.5" ry="2.8" fill="#FB7185" opacity={cheekOpacity} />

      {/* المنقار / الابتسامة */}
      {mood === 'encouraging' || mood === 'thinking' ? (
        <path d="M55 64Q60 67.5 65 64" stroke="#FBBF24" strokeWidth="4" strokeLinecap="round" />
      ) : (
        <path d="M54 63L60 70L66 63Z" fill="#FBBF24" stroke="#F59E0B" strokeWidth="1.2" strokeLinejoin="round" />
      )}

      {/* نجمة مكافأة صغيرة في حالة الاحتفال */}
      {mood === 'celebrating' && (
        <path
          d="M96 22L98.4 27L104 27.8L99.9 31.6L101 37L96 34.4L91 37L92.1 31.6L88 27.8L93.6 27L96 22Z"
          fill="#FBBF24"
        />
      )}

      {/* القدمان */}
      <ellipse cx="47" cy="109" rx="8" ry="4" fill="#FBBF24" />
      <ellipse cx="73" cy="109" rx="8" ry="4" fill="#FBBF24" />
    </svg>
  )
}

export function FaheemGuide({
  mood = 'happy',
  title = 'رسالة فهيم',
  message,
  action,
  className = '',
  mascotSize = 76,
}) {
  return (
    <div className={`student-card rounded-3xl p-4 md:p-5 flex items-center gap-4 ${className}`}>
      <FaheemMascot mood={mood} size={mascotSize} />
      <div className="min-w-0 flex-1">
        {title && (
          <p className="font-display font-extrabold text-sm text-[#4338E8]">{title}</p>
        )}
        <p className="text-sm md:text-base font-medium text-[#1E293B] leading-relaxed mt-0.5">
          {message}
        </p>
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  )
}
