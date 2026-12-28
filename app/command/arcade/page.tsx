'use client'

import { useMemo } from 'react'
import { useCommand } from '@/components/command/CommandProvider'
import { FunnelBars } from '@/components/command/charts'
import { Card, Empty, KpiTile, Skeleton } from '@/components/command/ui'
import { fmtInt, timeAgo } from '@/lib/command/aggregate'
import { buildArcade, isClosed, issuePlace } from '@/lib/command/arcade'

const STATUS_LABEL: Record<string, string> = { new: 'New', reviewed: 'Looked at', fixed: 'Fixed', wont_fix: "Won't fix" }

export default function ArcadePage() {
  const { view, overview, loading, filters } = useCommand()
  const data = useMemo(
    () => (view && overview ? buildArcade(overview, { start: view.rangeStart, end: view.rangeEnd, includeTeam: filters.includeTeam }) : null),
    [view, overview, filters.includeTeam]
  )
  if (loading || !data) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-56" />)}
      </div>
    )
  }
  const range = `last ${filters.days} days`
  const unread = overview?.arcade?.problems ?? ['teams', 'errors']
  const open = data.issues.filter((i) => !isClosed(i))
  const top = Math.max(1, data.games[0]?.rounds ?? 1)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Opened a game" value={fmtInt(data.openedBy)} compareLabel="" footnote="people" />
        <KpiTile label="Finished a round" value={fmtInt(data.playedBy)} compareLabel="" footnote="people" />
        <KpiTile label="Rounds finished" value={fmtInt(data.rounds)} compareLabel="" footnote={range} />
        <KpiTile
          label="Open problems"
          value={unread.includes('errors') ? '–' : fmtInt(open.length)}
          compareLabel=""
          footnote={data.signupFailures ? `${fmtInt(data.signupFailures)} failed sign-ups` : 'see the list below'}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="New people: how far they get" hint={`Accounts created in the ${range}`}>
          {data.newAccounts.signedUp === 0 ? <Empty title="No new accounts in this range" /> : (
            <FunnelBars steps={[
              { label: 'Created an account', count: data.newAccounts.signedUp, hint: 'every new UniteHQ account' },
              { label: 'Confirmed and signed in', count: data.newAccounts.confirmed, hint: 'used the link in the email' },
              { label: 'Opened a game', count: data.newAccounts.opened, hint: 'MD Arcade or FundyBall' },
              { label: 'Finished a round', count: data.newAccounts.played, hint: 'any game' },
            ]} />
          )}
        </Card>

        <Card title="What they play" hint="Finished rounds. A round someone quits is not counted.">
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
      </div>

      <Card title="Errors" hint="Sent automatically by the website, the iPhone app and the sign-up form. Repeats add up.">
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
      </Card>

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
