'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useCommand } from '@/components/command/CommandProvider'
import { DayBars, TrendArea } from '@/components/command/charts'
import { Card, Empty, KpiTile, Segmented, Skeleton } from '@/components/command/ui'
import { compareText, fmtInt } from '@/lib/command/aggregate'
import { buildArcade, isClosed } from '@/lib/command/arcade'
import { buildJourneys, growthSummary, pct, retentionRows, type Rate, type WeekRow } from '@/lib/command/growth'

function RateCell({ rate, wait }: { rate: Rate; wait: string }) {
  const value = pct(rate)
  if (value === null) return <span className="text-xs text-[var(--cc-muted)]">{wait}</span>
  return (
    <span className="whitespace-nowrap">
      <span className="text-sm font-semibold cc-num">{value}%</span>
      <span className="ml-1.5 text-xs text-[var(--cc-muted)] cc-num">{fmtInt(rate.count)} of {fmtInt(rate.of)}</span>
    </span>
  )
}

/** Home: are new people coming back? */
export default function RetentionPage() {
  const { view, overview, loading, filters, lastLoadedAt } = useCommand()
  const [chosen, setChosen] = useState<'day' | 'week' | null>(null)
  // Short ranges read best by day; the switch overrides it.
  const grain = chosen ?? (filters.days <= 7 ? 'day' : 'week')
  const data = useMemo(() => {
    if (!view || !overview) return null
    const now = lastLoadedAt ?? new Date()
    const journeys = buildJourneys(overview.people, overview.events, filters.includeTeam)
    const arcade = buildArcade(overview, { start: view.rangeStart, end: view.rangeEnd, includeTeam: filters.includeTeam })
    return { summary: growthSummary(journeys, view.rangeStart, view.rangeEnd, now), weeks: retentionRows(journeys, now, grain), open: arcade.issues.filter((i) => !isClosed(i)).length, failed: arcade.signupFailures }
  }, [view, overview, filters.includeTeam, lastLoadedAt, grain])

  if (loading || !view || !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
        <Skeleton className="h-72" />
      </div>
    )
  }
  const { summary, weeks } = data
  const back = pct(summary.cameBack)
  const compare = compareText(filters)
  const oneDay = filters.days === 1
  const long = (w: WeekRow) => w.start.toLocaleDateString(undefined, grain === 'day' ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' })
  const cells = (w: WeekRow) => [
    ['Used something', w.used],
    ...(grain === 'day' ? [['Back the next day', w.nextDay] as const] : []),
    ['Came back another day', w.cameBack],
    ['Back in week 2', w.secondWeek],
    ['Active in last 7 days', w.stillHere],
  ] as const

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="New people" value={fmtInt(summary.joined)} metric={view.kpis.signups} compareLabel={compare} color="#00a888" />
        <KpiTile label="Came back another day" value={back === null ? 'Too early' : `${back}%`} compareLabel="" footnote={back === null ? 'people who joined today count tomorrow' : `${fmtInt(summary.cameBack.count)} of ${fmtInt(summary.cameBack.of)} new people`} />
        <KpiTile label="Active people" value={fmtInt(view.kpis.active.value)} metric={view.kpis.active} compareLabel={compare} color="#338ced" />
        <KpiTile label="Paying now" value={fmtInt(summary.paying)} compareLabel="" footnote="people" />
      </div>

      {data.open > 0 ? (
        <Link href="/command/apps#errors" className="flex items-center justify-between gap-3 rounded-xl border border-[#4a3a14] bg-[#231c0c] px-4 py-3 text-sm text-[#f3c969]">
          <span>{fmtInt(data.open)} open {data.open === 1 ? 'problem' : 'problems'}{data.failed ? `, ${fmtInt(data.failed)} failed sign-ups` : ''}</span>
          <span className="shrink-0 underline">See them</span>
        </Link>
      ) : null}

      <Card title="Do new people stay?" hint={`Each row is everyone who joined that ${grain}. Any of our apps or sites counts.`} action={<Segmented label="Group by" value={grain} onChange={setChosen} options={[{ value: 'day', label: 'By day' }, { value: 'week', label: 'By week' }]} />}>
        {weeks.length === 0 ? <Empty title="Nobody new yet" /> : (
          <>
            <ul className="space-y-3 sm:hidden">
              {weeks.map((w) => (
                <li key={w.start.toISOString()} className="rounded-lg bg-[var(--cc-raised)] p-3">
                  <p className="flex justify-between text-sm font-semibold"><span>{grain === 'week' ? 'Week of ' : ''}{long(w)}</span><span className="cc-num">{fmtInt(w.joined)} joined</span></p>
                  <dl className="mt-2 space-y-1.5 text-xs">
                    {cells(w).map(([label, rate]) => (
                      <div key={label} className="flex items-baseline justify-between gap-3"><dt className="text-[var(--cc-muted)]">{label}</dt><dd><RateCell rate={rate} wait="Too early" /></dd></div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--cc-line)] text-xs text-[var(--cc-muted)]">
                  <tr>{[grain === 'day' ? 'Joined on' : 'Joined week of', 'New people', ...cells(weeks[0]).map(([label]) => label)].map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {weeks.map((w) => (
                    <tr key={w.start.toISOString()} className="border-b border-[var(--cc-line)] last:border-0">
                      <td className="whitespace-nowrap py-2.5 pr-4">{long(w)}</td>
                      <td className="py-2.5 pr-4 font-semibold cc-num">{fmtInt(w.joined)}</td>
                      {cells(w).map(([label, rate]) => <td key={label} className="py-2.5 pr-4"><RateCell rate={rate} wait="Too early" /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={oneDay ? 'Active people per hour' : 'Active people per day'} hint="Signed in or did something"><TrendArea days={view.days} dataKey="active" color="#338ced" name="Active people" id="active" /></Card>
        <Card title={oneDay ? 'New people per hour' : 'New people per day'}><DayBars days={view.days} dataKey="signups" color="#00a888" name="New people" /></Card>
      </div>
    </div>
  )
}
