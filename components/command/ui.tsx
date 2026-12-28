'use client'

import { IDENTITY_LABEL, type IdentityKind } from '@/lib/identity'
import { deltaPct, Metric, PersonStatus } from '@/lib/command/aggregate'
import { KIND_LABEL, PersonKind, TOOL_BY_KEY, ToolKey } from '@/lib/command/types'

export function Card({
  title,
  hint,
  action,
  children,
  className = '',
  pad = true,
}: {
  title?: string
  hint?: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
  pad?: boolean
}) {
  return (
    <section className={`cc-card ${pad ? 'p-4 sm:p-5' : ''} ${className}`}>
      {title ? (
        <header className={`flex flex-wrap items-start justify-between gap-3 ${pad ? 'mb-4' : 'px-4 pt-4 sm:px-5 sm:pt-5 mb-3'}`}>
          <div className="min-w-[12rem] flex-1">
            <h2 className="text-[15px] font-semibold text-[var(--cc-text)]">{title}</h2>
            {hint ? <p className="mt-0.5 text-xs text-[var(--cc-muted)]">{hint}</p> : null}
          </div>
          {action}
        </header>
      ) : null}
      {children}
    </section>
  )
}

/** Tiny inline trend. Decorative: the number beside it carries the value. */
export function Sparkline({ data, color = '#338ced', height = 36 }: { data: number[]; color?: string; height?: number }) {
  const w = 120
  const max = Math.max(1, ...data)
  if (data.length < 2) return <div style={{ height }} />
  const step = w / (data.length - 1)
  const pts = data.map((v, i) => [i * step, height - 3 - (v / max) * (height - 6)] as const)
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `${line} L${w},${height} L0,${height} Z`
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden>
      <path d={area} fill={color} opacity={0.14} />
      <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}

export function Delta({ metric, label }: { metric: Metric; label: string }) {
  const pct = deltaPct(metric)
  if (metric.prev === null) return <span className="text-xs text-[var(--cc-faint)]">{label}</span>
  if (pct === null) {
    return <span className="text-xs text-[var(--cc-muted)]">{/^(the|yesterday)/.test(label) ? `None ${label}` : `New · none in the ${label}`}</span>
  }
  const up = pct > 0
  const flat = pct === 0
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--cc-muted)]">
      <span
        className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold cc-num"
        style={{
          color: flat ? 'var(--cc-muted)' : up ? '#4ade80' : '#f87171',
          background: flat ? 'rgba(255,255,255,0.06)' : up ? 'rgba(10,172,35,0.14)' : 'rgba(220,60,61,0.14)',
        }}
      >
        <span aria-hidden>{flat ? '→' : up ? '↑' : '↓'}</span>
        {pct >= 1000 ? `${Math.round(metric.value / metric.prev)}×` : `${Math.abs(pct)}%`}
      </span>
      vs {label}
    </span>
  )
}

export function KpiTile({
  label,
  value,
  metric,
  compareLabel,
  color,
  footnote,
}: {
  label: string
  value: string
  metric?: Metric
  compareLabel: string
  color?: string
  footnote?: string
}) {
  return (
    <div className="cc-card flex flex-col p-4">
      <p className="text-xs font-medium text-[var(--cc-muted)]">{label}</p>
      <p className="mt-1.5 text-[28px] font-semibold leading-none cc-num">{value}</p>
      <div className="mt-2 min-h-[20px]">
        {metric ? <Delta metric={metric} label={compareLabel} /> : null}
        {footnote ? <span className="text-xs text-[var(--cc-faint)]">{footnote}</span> : null}
      </div>
      {metric ? (
        <div className="mt-2">
          <Sparkline data={metric.spark} color={color} />
        </div>
      ) : null}
    </div>
  )
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join('')
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--cc-raised)] font-semibold text-[var(--cc-muted)] ring-1 ring-[var(--cc-line)]"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden
    >
      {initials || '?'}
    </span>
  )
}

export function ToolDot({ tool, size = 8 }: { tool: ToolKey; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: TOOL_BY_KEY[tool].color }}
      title={TOOL_BY_KEY[tool].label}
    />
  )
}

export function ToolChip({ tool }: { tool: ToolKey }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cc-raised)] px-2 py-0.5 text-[11px] text-[var(--cc-muted)] ring-1 ring-[var(--cc-line)]">
      <ToolDot tool={tool} size={6} />
      {TOOL_BY_KEY[tool].label}
    </span>
  )
}

const STATUS: Record<PersonStatus, { label: string; color: string; icon: string }> = {
  active: { label: 'Active', color: '#4ade80', icon: '●' },
  new: { label: 'New', color: '#60a5fa', icon: '✦' },
  quiet: { label: 'Quiet', color: '#9c9c9c', icon: '○' },
  never: { label: 'Never signed in', color: '#fbb315', icon: '!' },
}

export function StatusPill({ status }: { status: PersonStatus }) {
  const s = STATUS[status]
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-[var(--cc-text)]">
      <span style={{ color: s.color }} aria-hidden className="text-[10px]">
        {s.icon}
      </span>
      {s.label}
    </span>
  )
}

export function KindTag({ kind }: { kind: PersonKind }) {
  return <span className="text-xs text-[var(--cc-muted)]">{KIND_LABEL[kind]}</span>
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <div className="grid place-items-center px-4 py-10 text-center">
      <p className="text-sm font-medium text-[var(--cc-text)]">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-xs text-[var(--cc-muted)]">{body}</p> : null}
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-[var(--cc-surface)] ${className}`} />
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg bg-[var(--cc-surface)] p-0.5 ring-1 ring-[var(--cc-line)]">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={o.value === value}
          className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition-colors ${
            o.value === value ? 'bg-[var(--cc-text)] text-black' : 'text-[var(--cc-muted)] hover:text-[var(--cc-text)]'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Test, admin and internal accounts get a badge; real people get none. */
export function IdentityBadge({ identity }: { identity?: IdentityKind | null }) {
  if (!identity || identity === 'real') return null
  return (
    <span className="ml-2 inline-flex items-center rounded px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-[#fbb315] ring-1 ring-[#fbb315]/40">
      {IDENTITY_LABEL[identity]}
    </span>
  )
}

/** "1 test and 2 internal" — for the line that says what is hidden. */
export function describeHidden(counts: Partial<Record<IdentityKind, number>>): string {
  const parts = (['test', 'admin', 'internal'] as const)
    .filter((k) => (counts[k] ?? 0) > 0)
    .map((k) => `${counts[k]} ${IDENTITY_LABEL[k].toLowerCase()}`)
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}
