export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <radialGradient id="rt-disc" cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#ff4060" />
          <stop offset="55%" stopColor="#e0112f" />
          <stop offset="100%" stopColor="#5a0c18" />
        </radialGradient>
        <linearGradient id="rt-sheen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* crimson disc */}
      <circle cx="24" cy="24" r="22" fill="url(#rt-disc)" />
      {/* gloss cap */}
      <ellipse cx="20" cy="15" rx="13" ry="7" fill="url(#rt-sheen)" opacity="0.5" />
      {/* R letterform */}
      <text
        x="13.5" y="31.5"
        fontFamily="Segoe UI, Inter, system-ui, sans-serif"
        fontSize="21" fontWeight="800" fill="#fff4f7" textAnchor="middle"
      >R</text>
      {/* play triangle badge */}
      <circle cx="33" cy="33" r="8.5" fill="#0d080b" stroke="#e0112f" strokeWidth="1.4" />
      <path d="M31.4 29.6 L31.4 36.4 L37.2 33 Z" fill="#ff4060" />
    </svg>
  )
}
