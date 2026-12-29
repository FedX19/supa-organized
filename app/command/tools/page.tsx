'use client'

import { useCommand } from '@/components/command/CommandProvider'
import { ToolLegend } from '@/components/command/charts'
import { Card, Skeleton, Sparkline } from '@/components/command/ui'
import { fmtInt, timeAgo, rangeText } from '@/lib/command/aggregate'
import { TOOL_BY_KEY } from '@/lib/command/types'

export default function ToolsPage() {
  const { view, overview, loading, filters, openPerson } = useCommand()
  if (loading || !view || !overview) {
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-64" />
        ))}
      </div>
    )
  }

  const ranked = [...view.tools].sort((a, b) => b.actions - a.actions)

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ranked.map((t) => {
          const change = t.prevActions > 0 ? Math.round(((t.actions - t.prevActions) / t.prevActions) * 100) : null
          return (
            <section key={t.key} id={t.key} className="cc-card scroll-mt-24 p-4 sm:p-5">
              <header className="flex items-start gap-2.5">
                <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold">{t.label}</h2>
                  <p className="text-xs text-[var(--cc-muted)]">{t.blurb}</p>
                </div>
              </header>

              <div className="mt-4 flex items-end justify-between gap-4">
                <div>
                  <p className="text-[28px] font-semibold leading-none cc-num">{fmtInt(t.actions)}</p>
                  <p className="mt-1.5 text-xs text-[var(--cc-muted)]">
                    actions · {fmtInt(t.users)} {t.users === 1 ? 'person' : 'people'}
                    {change !== null ? (
                      <span className="ml-1.5 cc-num" style={{ color: change >= 0 ? '#4ade80' : '#f87171' }}>
                        {change >= 0 ? '↑' : '↓'} {Math.abs(change)}%
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="w-28">
                  <Sparkline data={t.spark} color={t.color} height={40} />
                </div>
              </div>

              {t.actions === 0 ? (
                <p className="mt-4 rounded-lg bg-[var(--cc-raised)] px-3 py-2.5 text-xs text-[var(--cc-muted)]">
                  Nobody used this {filters.days === 1 ? '' : 'in the '}{rangeText(filters)}.
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[var(--cc-line)] pt-3">
                  <div className="min-w-0">
                    <p className="mb-1.5 text-[11px] font-medium text-[var(--cc-faint)]">What they did</p>
                    <ul className="space-y-1">
                      {t.topActions.slice(0, 4).map((a) => (
                        <li key={a.action} className="flex justify-between gap-2 text-xs">
                          <span className="truncate text-[var(--cc-muted)]">{a.action}</span>
                          <span className="cc-num">{fmtInt(a.count)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="min-w-0">
                    <p className="mb-1.5 text-[11px] font-medium text-[var(--cc-faint)]">Who</p>
                    <ul className="space-y-1">
                      {t.topPeople.slice(0, 4).map((p) => (
                        <li key={p.id} className="flex justify-between gap-2 text-xs">
                          <button type="button" onClick={() => openPerson(p.id)} className="truncate text-left text-[var(--cc-muted)] underline-offset-2 hover:text-[var(--cc-text)] hover:underline">
                            {p.name}
                          </button>
                          <span className="cc-num">{fmtInt(p.count)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              <p className="mt-3 text-[11px] text-[var(--cc-faint)]">Last used {timeAgo(t.lastAt).toLowerCase()}</p>
            </section>
          )
        })}
      </div>

      <Card title="Where these numbers come from" hint="Each row is a real saved record in UniteHQ — read only, nothing is copied out">
        <div className="mb-4">
          <ToolLegend />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--cc-line)] text-[11px] uppercase tracking-wide text-[var(--cc-faint)]">
              <tr>
                <th className="py-2 pr-3 font-medium">Record</th>
                <th className="px-3 py-2 font-medium">Counts toward</th>
                <th className="px-3 py-2 text-right font-medium">Last 180 days</th>
                <th className="py-2 pl-3 font-medium">Latest</th>
              </tr>
            </thead>
            <tbody>
              {[...overview.sources]
                .sort((a, b) => b.rows - a.rows)
                .map((s) => (
                  <tr key={s.table} className="border-b border-[var(--cc-line)]">
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--cc-muted)]">{s.table}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ background: TOOL_BY_KEY[s.tool].color }} />
                        {TOOL_BY_KEY[s.tool].label}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right cc-num">{s.error ? <span className="text-[var(--cc-warn)]">! not readable</span> : fmtInt(s.rows)}</td>
                    <td className="whitespace-nowrap py-2 pl-3 text-[var(--cc-muted)]">{s.lastAt ? timeAgo(s.lastAt) : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
