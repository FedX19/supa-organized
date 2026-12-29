'use client'

import { useMemo } from 'react'
import { useCommand } from '@/components/command/CommandProvider'
import { Card, Empty, Skeleton, Sparkline } from '@/components/command/ui'
import { fmtInt, timeAgo, rangeText } from '@/lib/command/aggregate'
import { buildArcade, isClosed, issuePlace } from '@/lib/command/arcade'
import { appCards, pct } from '@/lib/command/growth'

const STATUS_LABEL: Record<string, string> = { new: 'New', reviewed: 'Looked at', fixed: 'Fixed', wont_fix: "Won't fix" }

export default function AppsPage() {
  const { view, overview, loading, filters, lastLoadedAt } = useCommand()
  const data = useMemo(
    () => (view && overview ? {
      ...buildArcade(overview, { start: view.rangeStart, end: view.rangeEnd, includeTeam: filters.includeTeam }),
      apps: appCards(overview.appUse ?? [], overview.people, view.rangeStart, view.rangeEnd, lastLoadedAt ?? new Date(), filters.includeTeam),
    } : null),
    [view, overview, filters.includeTeam, lastLoadedAt]
  )
  if (loading || !data) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-56" />)}
      </div>
    )
  }
  const range = rangeText(filters)
  const unread = overview?.arcade?.problems ?? ['teams', 'errors']
  const top = Math.max(1, data.games[0]?.rounds ?? 1)

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        {data.apps.map((app) => {
          const back = pct(app.cameBack)
          return (
            <Card key={app.key} title={`${app.name} on iPhone`} hint={app.lastAt ? `Last opened ${timeAgo(app.lastAt).toLowerCase()}` : 'Not opened in this range'}>
              <div className="flex items-end justify-between gap-4">
                <p><span className="text-[28px] font-semibold leading-none cc-num">{fmtInt(app.people)}</span><span className="ml-2 text-xs text-[var(--cc-muted)]">{app.people === 1 ? 'person' : 'people'}, {range}</span></p>
                <div className="w-24 shrink-0"><Sparkline data={app.spark} color={app.color} /></div>
              </div>
              <dl className="mt-4 space-y-1.5 border-t border-[var(--cc-line)] pt-3 text-xs">
                <div className="flex justify-between gap-3"><dt className="text-[var(--cc-muted)]">First time in the app</dt><dd className="font-semibold cc-num">{fmtInt(app.fresh)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-[var(--cc-muted)]">Came back another day</dt><dd className="font-semibold cc-num">{back === null ? 'Too early' : `${back}% (${app.cameBack.count} of ${app.cameBack.of})`}</dd></div>
                {app.builds.slice(0, 4).map((b) => (
                  <div key={b.build} className="flex justify-between gap-3"><dt className="text-[var(--cc-muted)]">{b.build}</dt><dd className="cc-num">{fmtInt(b.people)} {b.people === 1 ? 'person' : 'people'}</dd></div>
                ))}
              </dl>
            </Card>
          )
        })}
      </div>
      <p className="text-xs text-[var(--cc-muted)]">Counts people who are signed in. Before Dec 28, 2026 only sign-ins were saved, so earlier numbers are low. Downloads are in App Store Connect.</p>

      <Card title="What they play in MD Arcade" hint="App and website together. Finished rounds only.">
          {data.games.length === 0 ? <Empty title="No finished rounds in this range" /> : (
            <ul className="space-y-3">
              {data.games.map((g) => (
                <li key={g.name}>
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="font-medium">{g.name}</span>
                    <span className="whitespace-nowrap text-[var(--cc-muted)] cc-num">
                      <span className="text-sm font-semibold text-[var(--cc-text)]">{fmtInt(g.rounds)}</span> · {fmtInt(g.people)} {g.people === 1 ? 'person' : 'people'}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[var(--cc-raised)]">
                    <div className="h-2 rounded-full bg-[#00a888]" style={{ width: `${Math.max(2, (g.rounds / top) * 100)}%` }} />
                  </div>
                  {g.details.length > 0 ? (
                    <p className="mt-1 text-[11px] text-[var(--cc-muted)] cc-num">{g.details.slice(0, 6).map((d) => `${d.name} ${d.rounds}`).join(', ')}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>

      <div id="errors" className="scroll-mt-24"><Card title="Errors" hint="Sent automatically by the iPhone apps, mdarcade.app and the sign-up form. Repeats add up.">
        {unread.includes('errors') ? <Empty title="Could not read the error reports" body="This does not mean there were none. Try refreshing." />
          : data.issues.length === 0 ? <Empty title="No errors reported in this range" />
          : (
            <ul className="divide-y divide-[var(--cc-line)]">
              {data.issues.map((i) => (
                <li key={i.id} className={`flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0 ${isClosed(i) ? 'opacity-60' : ''}`}>
                  <div className="min-w-0">
                    <p className="break-words text-sm">{i.message}</p>
                    <p className="mt-0.5 text-xs text-[var(--cc-muted)]">
                      {[issuePlace(i), i.device, STATUS_LABEL[i.status] ?? i.status, `last ${timeAgo(i.lastSeenAt).toLowerCase()}`].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <p className="shrink-0 text-right text-sm font-semibold cc-num">{fmtInt(i.count)}<span className="block text-[11px] font-normal text-[var(--cc-muted)]">{i.count === 1 ? 'time' : 'times'}</span></p>
                </li>
              ))}
            </ul>
          )}
      </Card></div>

      <Card title="FundyBall teams" hint={`Open teams, any date. ${fmtInt(data.joined)} ${data.joined === 1 ? 'player has' : 'players have'} joined.`}>
        {unread.includes('teams') ? <Empty title="Could not read the teams" body="Try refreshing." />
          : data.teams.length === 0 ? <Empty title="No teams yet" />
          : (
            <ul className="divide-y divide-[var(--cc-line)]">
              {data.teams.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0">
                  <span className="min-w-0 truncate">{t.name}</span>
                  <span className="shrink-0 text-xs text-[var(--cc-muted)] cc-num">{fmtInt(t.members)} joined · made {timeAgo(t.createdAt).toLowerCase()}</span>
                </li>
              ))}
            </ul>
          )}
      </Card>
    </div>
  )
}
