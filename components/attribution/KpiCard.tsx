const TONE_DOT = {
  default: '#7a7a7a',
  teal: '#00a888',
  indigo: '#338ced',
  amber: '#d28e05',
  emerald: '#0aac23',
} as const

/** Same tile as the Command Center KPIs; `tone` is a small identity dot. */
export function KpiCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'teal' | 'indigo' | 'amber' | 'emerald'
}) {
  return (
    <div className="rounded-[14px] border border-card-border bg-card p-4">
      <p className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_DOT[tone] }} aria-hidden />
        {label}
      </p>
      <p className="mt-1.5 text-[28px] font-semibold leading-none tracking-tight text-white tabular-nums">{value}</p>
      {hint ? <p className="mt-2 text-xs text-slate-500">{hint}</p> : null}
    </div>
  )
}
