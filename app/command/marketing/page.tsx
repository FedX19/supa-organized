'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useCommand } from '@/components/command/CommandProvider'
import { NoteForm, useGrowthNotes } from '@/components/command/GrowthNotes'
import { FunnelBars, GrowthBars } from '@/components/command/charts'
import { Card, Empty, KpiTile, Skeleton } from '@/components/command/ui'
import { compareText, fmtInt, rangeText } from '@/lib/command/aggregate'
import { buildJourneys, marketingRows, pct, sourceName, taggedLink, type SourceRow } from '@/lib/command/growth'
import { KIND_LABEL } from '@/lib/command/growth-notes'
import { arrivalOf, buildPushes, growthDays, organicPace, pushResults, type PushResult } from '@/lib/command/pushes'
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
    <Card title="Make a link to test" hint="Use a different link for each post or ad. Each one shows up above by its name.">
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

const dayName = (day: number) => {
  const d = new Date(day * 864e5)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

function PushRow({ push, onRemove }: { push: PushResult; onRemove: (id: string) => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  const back = pct(push.cameBack)
  const remove = () => { setFailed(false); onRemove(push.note!.id).catch(() => { setFailed(true); setAsking(false) }) }
  return (
    <li className="py-3 first:pt-0 last:pb-0 lg:grid lg:grid-cols-[minmax(0,1fr)_30rem] lg:items-center lg:gap-6">
      <div className="min-w-0">
        <p className="break-words text-sm font-medium">{push.title}</p>
        <p className="mt-0.5 text-xs text-[var(--cc-muted)]">
          {dayName(push.day)} · {KIND_LABEL[push.kind] ?? 'Something else'}{push.source ? ` on ${sourceName(push.source)}` : ''}{push.counting ? ' · still counting' : ''}
          {push.note ? (asking
            ? <> · <button type="button" onClick={remove} className="text-[#fca5a5] underline">Delete it</button> <button type="button" onClick={() => setAsking(false)} className="underline">Keep it</button></>
            : <> · <button type="button" onClick={() => setAsking(true)} className="underline hover:text-[var(--cc-text)]">Remove</button></>) : null}
        </p>
        {push.alongside.length ? <p className="mt-0.5 text-xs text-[#f3c969]">Same days as {push.alongside.slice(0, 2).join(' and ')}{push.alongside.length > 2 ? ` and ${push.alongside.length - 2} more` : ''}, so the credit is shared.</p> : null}
        {failed ? <p role="alert" className="text-xs text-[#fca5a5]">Could not remove it. Try again.</p> : null}
      </div>
      <dl className="mt-2 grid grid-cols-4 gap-2 lg:mt-0">
        {([
          ['New people', fmtInt(push.joined)], ['Usual', fmtInt(push.usual)],
          ['On its link', push.onLink === null ? '–' : fmtInt(push.onLink)], ['Came back', back === null ? '–' : `${back}%`],
        ] as const).map(([label, value]) => (
          <div key={label}><dt className="text-[11px] text-[var(--cc-muted)]">{label}</dt><dd className="text-sm font-semibold cc-num">{value}{label === 'New people' && push.extra > 0 ? <span className="ml-1 text-xs text-[#4ade80]">+{fmtInt(push.extra)}</span> : null}</dd></div>
        ))}
      </dl>
    </li>
  )
}

function SourceGroup({ title, rows }: { title: string; rows: SourceRow[] }) {
  if (!rows.length) return null
  return (
    <div className="mt-5 first:mt-0">
      <h3 className="mb-2 text-xs font-semibold text-[var(--cc-muted)]">{title}</h3>
      <ul className="divide-y divide-[var(--cc-line)]">
        {rows.map((r) => {
          const back = pct(r.cameBack)
          return (
            <li key={`${r.key}|${r.campaign}`} className="py-3 first:pt-0 last:pb-0 lg:grid lg:grid-cols-[minmax(0,1fr)_34rem] lg:items-center lg:gap-6">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{r.campaign ?? sourceName(r.key)}</p>
                {r.campaign ? <p className="text-xs text-[var(--cc-muted)]">{sourceName(r.key)}</p> : null}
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
    </div>
  )
}

/** Which marketing brings people who stay, and how organic growth does on its own. */
export default function MarketingPage() {
  const { view, overview, loading, filters, lastLoadedAt } = useCommand()
  const growthNotes = useGrowthNotes()
  const { notes } = growthNotes
  const [writing, setWriting] = useState(false)
  const [all, setAll] = useState(false)
  const data = useMemo(() => {
    if (!view || !overview) return null
    const now = lastLoadedAt ?? new Date()
    const journeys = buildJourneys(overview.people, overview.events, filters.includeTeam)
    const visits = overview.signupVisits ?? []
    const rows = marketingRows(journeys, visits, view.rangeStart, view.rangeEnd, now)
    const pushes = buildPushes(journeys, visits, notes)
    const chart = growthDays(journeys, pushes, view.rangeEnd, Math.max(14, filters.days))
    const fresh = journeys.filter((j) => { const t = Date.parse(j.person.signedUpAt!); return t >= view.rangeStart.getTime() && t <= view.rangeEnd.getTime() })
    const arrived = { linked: 0, organic: 0, unknown: 0 }
    for (const j of fresh) arrived[arrivalOf(j)] += 1
    const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + pick(r), 0)
    const trials = summarizeTrials(trialsInRange(buildTrials(overview, { now, includeTeam: filters.includeTeam }), view.rangeStart, view.rangeEnd))
    return { rows, trials, chart, arrived, pace: organicPace(journeys, now), results: pushResults(journeys, pushes, now), total: { visits: sum((r) => r.visits), joined: sum((r) => r.joined), used: sum((r) => r.used), back: sum((r) => r.cameBack.count), paying: sum((r) => r.paying) } }
  }, [view, overview, filters.days, filters.includeTeam, lastLoadedAt, notes])
  if (loading || !data || !view) return <div className="space-y-4"><Skeleton className="h-72" /><Skeleton className="h-72" /></div>
  const { rows, total, trials, chart, arrived, pace, results } = data
  const range = rangeText(filters)
  const paceNote = pace.since < 7 ? 'needs a week of saved sources' : pace.since < 14 ? 'nothing to compare with yet' : pace.now > pace.before ? `up from ${pace.before} the week before` : pace.now < pace.before ? `down from ${pace.before} the week before` : 'same as the week before'

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="New people" value={fmtInt(view.kpis.signups.value)} metric={{ ...view.kpis.signups, spark: [] }} compareLabel={compareText(filters)} />
        <KpiTile label="Organic" value={fmtInt(arrived.organic)} compareLabel="" footnote={arrived.unknown ? `plus ${fmtInt(arrived.unknown)} with no saved source` : 'found us without a tagged link'} />
        <KpiTile label="From your links" value={fmtInt(arrived.linked)} compareLabel="" footnote="came through a tagged link" />
        <KpiTile label="Organic on a usual day" value={pace.since < 7 ? 'Too early' : fmtInt(pace.now)} compareLabel="" footnote={paceNote} />
      </div>

      <Card title="New people per day" hint={filters.days === 1 ? 'The two weeks up to this day' : 'Green came without a tagged link. A dashed line is a day you did something.'}>
        <GrowthBars days={chart} />
      </Card>

      <Card
        title="What moved growth"
        hint="New people on the day and the day after, beside what two usual days bring."
        action={growthNotes.state === 'ready' && !writing ? <button type="button" onClick={() => setWriting(true)} className="h-11 rounded-lg bg-[var(--cc-text)] px-4 text-sm font-semibold text-black">Add something you did</button> : undefined}
      >
        {writing ? <NoteForm onAdd={growthNotes.add} onDone={() => setWriting(false)} /> : null}
        {growthNotes.state === 'failed' ? <p role="alert" className="mb-3 text-xs text-[#fca5a5]">Could not load what you wrote down. <button type="button" onClick={() => void growthNotes.load()} className="underline">Try again</button></p> : null}
        {results.length === 0 ? <Empty title="Nothing here yet" body="Tagged links show up on their own once someone taps one. Add posts, emails and events yourself." /> : (
          <>
            <ul className="divide-y divide-[var(--cc-line)]">{(all ? results : results.slice(0, 8)).map((p) => <PushRow key={p.id} push={p} onRemove={growthNotes.remove} />)}</ul>
            {results.length > 8 && !all ? <button type="button" onClick={() => setAll(true)} className="mt-3 h-11 text-xs text-[var(--cc-muted)] underline">Show all {results.length}</button> : null}
          </>
        )}
      </Card>

      <Card title="From the sign-up page to a customer" hint={`Everyone new ${filters.days === 1 ? '' : 'in the '}${range}`}>
        <FunnelBars steps={[
          { label: 'Opened a sign-up page', count: total.visits, hint: 'browser visits, so one person can count more than once' },
          { label: 'Made an account', count: total.joined, hint: 'new UniteHQ accounts' },
          { label: 'Used an app', count: total.used, hint: 'did something after signing up' },
          { label: 'Came back another day', count: total.back, hint: 'used something on a later day' },
          { label: 'Paying', count: total.paying, hint: 'being billed now' },
        ]} />
      </Card>

      <Card title="Where people who stay come from" hint="Accounts made before Dec 28, 2026 have no saved source.">
        {rows.length === 0 ? <Empty title="Nobody new in this range" /> : (
          <>
            <SourceGroup title="Your links" rows={rows.filter((r) => r.campaign)} />
            <SourceGroup title="Organic" rows={rows.filter((r) => !r.campaign && r.key !== 'unknown')} />
            <SourceGroup title="Not known" rows={rows.filter((r) => !r.campaign && r.key === 'unknown')} />
          </>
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
