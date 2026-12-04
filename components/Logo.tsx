'use client'

/**
 * Press Box: the seat above the field where you see the whole game and keep
 * the numbers. The mark is the press box window with a rising line inside it
 * and the rail it sits on.
 */
const ORANGE = '#F66921'

function Mark() {
  return (
    <>
      <rect x="6" y="12" width="48" height="29" rx="7" fill="#17100b" stroke={ORANGE} strokeWidth="4" />
      <polyline
        points="14,33 23,27 30,30 39,21 46,19"
        fill="none"
        stroke="#ffffff"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="46" cy="19" r="3.4" fill={ORANGE} stroke="#ffffff" strokeWidth="1.6" />
      <path d="M8 48h44" stroke={ORANGE} strokeWidth="4" strokeLinecap="round" opacity="0.55" />
    </>
  )
}

// Full logo with text (for login/signup pages and sidebar desktop)
export function FullLogo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 60" xmlns="http://www.w3.org/2000/svg" className={className} role="img" aria-label="Press Box">
      <g transform="translate(0 6) scale(0.8)">
        <Mark />
      </g>
      <text
        x="58"
        y="38"
        fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
        fontSize="22"
        fontWeight="800"
        letterSpacing="1.2"
        fill="#ffffff"
      >
        PRESS <tspan fill={ORANGE}>BOX</tspan>
      </text>
    </svg>
  )
}

// Icon-only logo (for mobile sidebar and favicon)
export function IconLogo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg" className={className} role="img" aria-label="Press Box">
      <Mark />
    </svg>
  )
}

// Responsive logo that switches between full and icon
export function ResponsiveLogo() {
  return (
    <>
      <FullLogo className="hidden sm:block w-44 h-11" />
      <IconLogo className="block sm:hidden w-10 h-10" />
    </>
  )
}
