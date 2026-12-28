'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useCommand } from '@/components/command/CommandProvider'
import { FunnelBars } from '@/components/command/charts'
import { Card, Empty, Skeleton } from '@/components/command/ui'
import { fmtInt } from '@/lib/command/aggregate'
import { buildJourneys, marketingRows, pct, sourceName, taggedLink } from '@/lib/command/growth'
import { buildTrials, summarizeTrials, trialsInRange } from '@/lib/command/trials'

const PLACES = [
  { name: 'FundyBall', url: 'https://mdarcade.app/fundyball/' },
  { name: 'MD Arcade', url: 'https://mdarcade.app/' },
  { name: 'UniteHQ sign-up', url: 'https://app.unite-hq.com/signup/free' },
  { name: 'MDC website', url: 'https://modern-day-coach.com/' },
]
const FROM = ['x', 'facebook', 'instagram', 'tiktok', 'youtube', 'email', 'text']
const FIELD = 'h-11 w-full rounded-lg bg-[var(--cc-raised)] px-3 text-base text-[var(--cc-text)] ring-1 ring-[var(--cc-line)] sm:text-sm'

function LinkMaker() {
  const [place, setPlace] = useState(PLACES[0].url)
  const [from, setFrom] = useState(FROM[0])
  const [name, setName] = useState('')
  const [copied, setCopied] = useState(false)
  const link = taggedLink(place, from, name)
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2000) } catch { /* the link is on screen to copy by hand */ }
  }
  return (
    <Card title="Make a link to test" hint="Use a different link for each post or ad. Each one gets its own row above.">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs text-[var(--cc-muted)]">Goes to
          <select value={place} onChange={(e) => setPlace(e.target.value)} className={`${FIELD} mt-1`}>{PLACES.map((p) => <option key={p.url} value={p.url}>{p.name}</option>)}</select>
        </label>
        <label className="text-xs text-[var(--cc-muted)]">Where you will post it
          <select value={from} onChange={(e) => setFrom(e.target.value)} className={`${FIELD} mt-1`}>{FROM.map((f) => <option key={f} value={f}>{f === 'text' ? 'Text message' : sourceName(f)}</option>)}</select>
        </label>
        <label className="text-xs text-[var(--cc-muted)]">Name of this post or ad
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="rules-quiz-video" maxLength={60} className={`${FIELD} mt-1`} />
        </label>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <code className="min-w-0 flex-1 break-all rounded-lg bg-[var(--cc-raised)] px-3 py-2.5 text-xs">{link}</code>
        <button type="button" onClick={() => void copy()} className="h-11 shrink-0 rounded-lg bg-[var(--cc-text)] px-4 text-sm font-semibold text-black">{copied ? 'Copied' : 'Copy link'}</button>
      </div>
    </Card>
  )
}

/** Which marketing brings people who stay. */
export default function MarketingPage() {
  const { view, overview, loading, filters, lastLoadedAt } = useCommand()
  const data = useMemo(() => {
    if (!view || !overview) return null
    const now = lastLoadedAt ?? new Date()
    const rows = marketingRows(buildJourneys(overview.people, overview.events, filters.includeTeam), overview.signupVisits ?? [], view.rangeStart, now)
    const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + pick(r), 0)
    const trials = summarizeTrials(trialsInRange(buildTrials(overview, { now, includeTeam: filters.includeTeam }), view.rangeStart))
    return { rows, trials, total: { visits: sum((r) => r.visits), joined: sum((r) => r.joined), used: sum((r) => r.used), back: sum((r) => r.cameBack.count), paying: sum((r) => r.paying) } }
  }, [view, overview, filters.includeTeam, lastLoadedAt])
  if (loading || !data) return <div className="space-y-4"><Skeleton className="h-72" /><Skeleton className="h-72" /></div>
  const { rows, total, trials } = data

  return (
    <div className="space-y-4">
      <Card title="From the sign-up page to a customer" hint={`Everyone new in the last ${filters.days} days`}>
        <FunnelBars steps={[
          { label: 'Opened a sign-up page', count: total.visits, hint: 'browser visits, so one person can count more than once' },
          { label: 'Made an account', count: total.joined, hint: 'new UniteHQ accounts' },
          { label: 'Used an app', count: total.used, hint: 'did something after signing up' },
          { label: 'Came back another day', count: total.back, hint: 'used something on a later day' },
          { label: 'Paying', count: total.paying, hint: 'being billed now' },
        ]} />
      </Card>

      <Card title="Which links bring people who stay" hint="One row per place and post. Accounts made before Dec 28, 2026 have no saved source.">
        {rows.length === 0 ? <Empty title="Nobody new in this range" /> : (
          <ul className="divide-y divide-[var(--cc-line)]">
            {rows.map((r) => {
              const back = pct(r.cameBack)
              return (
                <li key={`${r.key}|${r.campaign}`} className="py-3 first:pt-0 last:pb-0 lg:grid lg:grid-cols-[minmax(0,1fr)_34rem] lg:items-center lg:gap-6">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{sourceName(r.key)}</p>
                    {r.campaign ? <p className="truncate text-xs text-[var(--cc-muted)]">{r.campaign}</p> : null}
                  </div>
                  <dl className="mt-2 grid grid-cols-5 gap-2 lg:mt-0">
                    {([['Visits', fmtInt(r.visits)], ['Joined', fmtInt(r.joined)], ['Used', fmtInt(r.used)], ['Back', back === null ? '–' : `${back}%`], ['Paying', fmtInt(r.paying)]] as const).map(([label, value]) => (
                      <div key={label}><dt className="text-[11px] text-[var(--cc-muted)]">{label}</dt><dd className="text-sm font-semibold cc-num">{value}</dd></div>
                    ))}
                  </dl>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <LinkMaker />

      <Card title="League directors" hint="Free league trials in this range" action={<Link href="/command/trials" className="text-xs text-[var(--cc-muted)] underline hover:text-[var(--cc-text)]">See each league</Link>}>
        <dl className="grid grid-cols-3 gap-4">
          {([['Signed up', trials.signedUp], ['Started', trials.started], ['Became paying', trials.paying]] as const).map(([label, value]) => (
            <div key={label}><dt className="text-xs text-[var(--cc-muted)]">{label}</dt><dd className="mt-1 text-2xl font-semibold cc-num">{fmtInt(value)}</dd></div>
          ))}
        </dl>
      </Card>
    </div>
  )
}
