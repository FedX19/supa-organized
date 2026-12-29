'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCommand } from '@/components/command/CommandProvider'
import { ActivityFeed } from '@/components/command/ActivityFeed'
import { ActivityByTool, DayBars, FunnelBars, Heatmap, ToolRanking, TrendArea } from '@/components/command/charts'
import { Avatar, Card, Empty, KpiTile, Skeleton, StatusPill, ToolDot } from '@/components/command/ui'
import { fmtInt, fmtMoney, timeAgo, rangeText, compareText } from '@/lib/command/aggregate'
import { buildTrials, summarizeTrials, trialsInRange } from '@/lib/command/trials'

export default function ActivityPage() {
  const { view, loading, filters, openPerson, paymentsError, payments, overview, lastLoadedAt } = useCommand()
  const router = useRouter()

  if (loading || !view) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    )
  }

  const prevLabel = compareText(filters)
  const k = view.kpis
  const topPeople = view.people.filter((r) => r.actions > 0 || r.status === 'active' || r.status === 'new').slice(0, 7)
  const revenueLoading = !payments && !paymentsError
  const trialRows = overview ? buildTrials(overview, { now: lastLoadedAt ?? new Date(), includeTeam: filters.includeTeam }) : []
  const trials = {
    ...summarizeTrials(trialsInRange(trialRows, view.rangeStart, view.rangeEnd)),
    activeNow: summarizeTrials(trialRows).activeNow,
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiTile label="Active people" value={fmtInt(k.active.value)} metric={k.active} compareLabel={prevLabel} color="#338ced" />
        <KpiTile label="Signed in" value={fmtInt(k.signedIn.value)} metric={k.signedIn} compareLabel="By day of latest sign-in" color="#9887ef" />
        <KpiTile label="New signups" value={fmtInt(k.signups.value)} metric={k.signups} compareLabel={prevLabel} color="#00a888" />
        <KpiTile label="Things done" value={fmtInt(k.actions.value)} metric={k.actions} compareLabel={prevLabel} color="#e76624" />
        <div className="col-span-2 lg:col-span-1">
          {k.revenue ? (
            <KpiTile label="Money collected" value={fmtMoney(k.revenue.value)} metric={k.revenue} compareLabel={prevLabel} color="#0aac23" />
          ) : (
            <KpiTile
              label="Money collected"
              value={revenueLoading ? '…' : '—'}
              compareLabel=""
              footnote={revenueLoading ? 'Reading Stripe…' : paymentsError ?? 'Stripe is not connected'}
            />
          )}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="What people are doing" hint="Every tracked action, split by tool">
          <ActivityByTool days={view.days} />
        </Card>
        <Card
          title="Most active people"
          hint={rangeText(filters)}
          action={
            <Link href="/command/people" className="shrink-0 text-xs text-[var(--cc-muted)] underline hover:text-[var(--cc-text)]">
              See everyone
            </Link>
          }
        >
          {topPeople.length === 0 ? (
            <Empty title="No one active in this range" />
          ) : (
            <ul className="-mx-1 divide-y divide-[var(--cc-line)]">
              {topPeople.map((r) => (
                <li key={r.person.id}>
                  <button
                    type="button"
                    onClick={() => openPerson(r.person.id)}
                    className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-[var(--cc-raised)]"
                  >
                    <Avatar name={r.person.name} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.person.name}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--cc-faint)]">
                        {r.tools.slice(0, 6).map((t) => (
                          <ToolDot key={t} tool={t} size={6} />
                        ))}
                        {r.tools.length ? <span className="mr-1" /> : null}
                        {timeAgo(r.lastSeenAt)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-semibold cc-num">{fmtInt(r.actions)}</span>
                      <span className="block text-[10px] text-[var(--cc-faint)]">actions</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={filters.days === 1 ? "Active people per hour" : "Active people per day"} hint="Signed in or did something that day">
          <TrendArea days={view.days} dataKey="active" color="#338ced" name="Active people" id="active" />
        </Card>
        <Card title={filters.days === 1 ? "New signups per hour" : "New signups per day"} hint={`${fmtInt(view.totals.accounts)} accounts in total`}>
          <DayBars days={view.days} dataKey="signups" color="#00a888" name="Signups" />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Which tools get used" hint="Ranked by actions — tap a tool for the detail">
          <ToolRanking tools={view.tools} onPick={(key) => router.push(`/command/tools#${key}`)} />
        </Card>
        <Card title="When they are on" hint="Actions by weekday and hour, in your time zone">
          <Heatmap heat={view.heat} max={view.heatMax} />
        </Card>
      </div>

      {trials.signedUp > 0 || trials.activeNow > 0 ? (
        <Card
          title="Free league trials"
          hint={rangeText(filters)}
          action={
            <Link href="/command/trials" className="shrink-0 text-xs text-[var(--cc-muted)] underline hover:text-[var(--cc-text)]">
              Open league trials
            </Link>
          }
        >
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            {[
              ['Signed up', trials.signedUp],
              ['Started', trials.started],
              ['In trial now', trials.activeNow],
              ['Became paying', trials.paying],
            ].map(([label, value]) => (
              <div key={label as string}>
                <dt className="text-xs text-[var(--cc-muted)]">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold cc-num">{fmtInt(value as number)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="From account to paying" hint="Where people drop off">
          <FunnelBars steps={view.funnel} />
          {view.totals.neverSignedIn > 0 ? (
            <p className="mt-4 flex items-center gap-2 text-xs text-[var(--cc-muted)]">
              <StatusPill status="never" />
              <span>
                {fmtInt(view.totals.neverSignedIn)} accounts ·{' '}
                <Link href="/command/people?show=never" className="underline hover:text-[var(--cc-text)]">
                  see who
                </Link>
              </span>
            </p>
          ) : null}
        </Card>
        <Card
          title="Latest activity"
          action={
            <Link href="/command/live" className="shrink-0 text-xs text-[var(--cc-muted)] underline hover:text-[var(--cc-text)]">
              Open live view
            </Link>
          }
        >
          <ActivityFeed items={view.feed} limit={7} />
        </Card>
      </div>
    </div>
  )
}
