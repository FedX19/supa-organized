'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useCommand } from '@/components/command/CommandProvider'
import { FunnelBars } from '@/components/command/charts'
import { useVisitorBuckets, VisitorFilter } from '@/components/command/VisitorFilter'
import { VISITOR_BUCKETS, type VisitorBucket } from '@/lib/attribution/visitor-kind'
import { Avatar, Card, describeHidden, Empty, IdentityBadge, KpiTile, Skeleton, ToolChip } from '@/components/command/ui'
import { fmtInt, rangeOf, rangeText, timeAgo, type FunnelStep } from '@/lib/command/aggregate'
import {
  buildTrials, summarizeTrials, trialOrigin, trialsInRange, TRIAL_STATE_LABEL,
  type TrialState, type TrialView,
} from '@/lib/command/trials'
import type { TrialFunnelCounts } from '@/lib/command/trial-funnel'
import { createSupabaseClient } from '@/lib/supabase'
import { useEmailedCampaigns } from '@/components/attribution/EmailedCampaigns'

type FunnelResponse = TrialFunnelCounts & { summary: string; sendsMigrationRequired?: boolean; warning?: string }

type Show = 'all' | TrialState

const STATE_STYLE: Record<TrialState, string> = {
  waiting: 'bg-[#3a2f12] text-[#f0b429]',
  active: 'bg-[#0f2f4d] text-[#6db3f7]',
  ended: 'bg-[#2a2a2a] text-[var(--cc-muted)]',
  paying: 'bg-[#0f3327] text-[#3ecf9b]',
}

function StatePill({ row }: { row: TrialView }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${STATE_STYLE[row.state]}`}>
      {TRIAL_STATE_LABEL[row.state]}
      {row.state === 'active' ? ` · ${row.daysLeft} day${row.daysLeft === 1 ? '' : 's'} left` : ''}
    </span>
  )
}

function Used({ row }: { row: TrialView }) {
  if (row.state === 'waiting') return <span className="text-xs text-[var(--cc-faint)]">Not started</span>
  if (row.tools.length === 0) return <span className="text-xs text-[var(--cc-faint)]">Nothing yet</span>
  return (
    <span className="flex flex-wrap gap-1">
      {row.tools.map((tool) => (
        <ToolChip key={tool} tool={tool} />
      ))}
    </span>
  )
}

/**
 * The website steps come from tracked visits; they load on their own so a
 * hiccup there never hides the list. Counts are cleared on every range or
 * filter change, and only the newest request may update the page.
 */
function useWebsiteFunnel(days: number, dayBack: number, buckets: VisitorBucket[], tick: Date | null) {
  const [counts, setCounts] = useState<FunnelResponse | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const key = buckets.join(',')
  const lastKey = useRef('')
  useEffect(() => {
    const id = ++seq.current
    const changed = lastKey.current !== `${days}|${dayBack}|${key}`
    lastKey.current = `${days}|${dayBack}|${key}`
    if (changed) {
      setCounts(null)
      setState('loading')
    }
    ;(async () => {
      try {
        const { data } = await createSupabaseClient().auth.getSession()
        const token = data.session?.access_token
        if (!token) return
        const day = days === 1 ? rangeOf({ days: 1, dayBack }, new Date()) : null
        const span = day ? `&from=${day.start.toISOString()}&to=${day.end.toISOString()}` : ''
        const res = await fetch(`/api/command/trial-funnel?days=${days}${span}&kinds=${encodeURIComponent(key)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        })
        const body = await res.json().catch(() => null)
        if (id !== seq.current) return
        if (res.ok && body?.ok) {
          setCounts(body as FunnelResponse)
          setState('ready')
          setError(null)
        } else {
          setState('failed')
          setError(body?.error || `HTTP ${res.status}`)
          if (changed) setCounts(null)
        }
      } catch (err) {
        if (id !== seq.current) return
        setState('failed')
        setError(err instanceof Error ? err.message : 'Network error')
      }
    })()
  }, [days, dayBack, key, tick])
  return { counts, state, error }
}

export default function TrialsPage() {
  const { overview, view, loading, filters, openPerson, lastLoadedAt } = useCommand()
  const [show, setShow] = useState<Show>('all')
  const [buckets, setBuckets] = useVisitorBuckets()
  const emailed = useEmailedCampaigns()
  const { counts, state: funnelState, error: funnelError } = useWebsiteFunnel(filters.days, filters.dayBack ?? 0, buckets, lastLoadedAt)
  const failed = funnelState === 'failed'

  const all = useMemo(
    () => (overview ? buildTrials(overview, { now: lastLoadedAt ?? new Date(), includeTeam: filters.includeTeam }) : []),
    [overview, filters.includeTeam, lastLoadedAt]
  )
  const inRange = useMemo(() => (view ? trialsInRange(all, view.rangeStart, view.rangeEnd) : []), [all, view])

  if (loading || !view || !overview) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    )
  }

  const summary = summarizeTrials(inRange)
  const everyone = summarizeTrials(all)
  const range = rangeText(filters).replace(/^./, (c) => c.toUpperCase())
  const hiddenTeam = (overview.trials?.length ?? 0) - all.length
  const hiddenKinds = filters.includeTeam
    ? {}
    : buildTrials(overview, { now: lastLoadedAt ?? new Date(), includeTeam: true }).reduce<Record<string, number>>((acc, row) => {
        if (row.identity !== 'real') acc[row.identity] = (acc[row.identity] ?? 0) + 1
        return acc
      }, {})

  const steps: FunnelStep[] = [
    ...(counts
      ? [
          {
            label: 'Saw the leagues page or an emailed link',
            count: counts.sawLeaguesPage,
            hint: 'modern-day-coach.com/leagues, or any page reached from a ?o= link (travel emails land on the homepage)',
          },
          { label: 'Tapped Start Free League Trial', count: counts.clickedTrial, hint: 'Left the website for the signup form' },
          { label: 'Opened the form', count: Math.max(counts.openedForm, summary.signedUp), hint: 'Started typing' },
        ]
      : []),
    { label: 'Signed up', count: summary.signedUp, hint: 'The form was accepted' },
    { label: 'Confirmed email (trial started)', count: summary.started, hint: 'Tapped the link in the email' },
    { label: 'Used a tool', count: summary.usedATool, hint: 'Practice plans, games, Academy or chat' },
    { label: 'Paying league', count: summary.paying, hint: 'Now directs a paid league' },
  ]

  const chips: { key: Show; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: all.length },
    { key: 'active', label: 'In trial', count: everyone.activeNow },
    { key: 'waiting', label: 'Email not confirmed', count: everyone.waiting },
    { key: 'ended', label: 'Ended', count: all.filter((row) => row.state === 'ended').length },
    { key: 'paying', label: 'Paying', count: everyone.paying },
  ]
  const rows = show === 'all' ? all : all.filter((row) => row.state === show)
  const offers = (emailed.rows || []).filter((r) => r.trial_offer)
  const offerEmails = offers.reduce((n, r) => n + r.emailed, 0)
  const offerLeagues = new Set(offers.flatMap((r) => r.orgs)).size
  const offerTrials = offers.reduce((n, r) => n + r.trials, 0)
  const latestOffer = offers[0]

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--cc-line)] bg-[var(--cc-surface)] px-4 py-3 text-sm">
        <p className="text-[var(--cc-text)]">
          This page counts league directors who <span className="font-semibold">started</span> a trial, not the emails
          offering one.
        </p>
        <p className="mt-1 text-xs text-[var(--cc-muted)]">
          {emailed.loading && !emailed.rows ? (
            'Loading the emails you sent…'
          ) : emailed.error ? (
            `Couldn't load the emails you sent (${emailed.error}).`
          ) : offerEmails > 0 ? (
            <>
              Free trial emails sent: <span className="cc-num text-[var(--cc-text)]">{fmtInt(offerEmails)}</span> to{' '}
              {fmtInt(offerLeagues)} leagues in {fmtInt(offers.length)} batches
              {latestOffer ? `, latest ${latestOffer.step} (${latestOffer.campaign || 'plain link'})` : ''} ·{' '}
              <span className="cc-num text-[var(--cc-text)]">{fmtInt(offerTrials)}</span> trials started from them.
            </>
          ) : (
            'No free trial emails logged yet.'
          )}{' '}
          <Link href="/attribution/orgs" className="underline hover:text-[var(--cc-text)]">
            See every email and league
          </Link>
        </p>
      </div>
      {hiddenTeam > 0 ? (
        <p className="text-xs text-[var(--cc-muted)]">
          Real league directors only · {describeHidden(hiddenKinds)} {hiddenTeam === 1 ? 'signup' : 'signups'} hidden
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiTile label="Signed up" value={fmtInt(summary.signedUp)} compareLabel="" footnote={range} />
        <KpiTile label="Trials started" value={fmtInt(summary.started)} compareLabel="" footnote="Confirmed their email" />
        <KpiTile label="In trial now" value={fmtInt(everyone.activeNow)} compareLabel="" footnote="Running today" />
        <KpiTile label="Used a tool" value={fmtInt(summary.usedATool)} compareLabel="" footnote="Beyond signing in" />
        <div className="col-span-2 lg:col-span-1">
          <KpiTile label="Became paying" value={fmtInt(summary.paying)} compareLabel="" footnote="Now a paid league" />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card
          className="lg:col-span-3"
          title="From the leagues page to a paying league"
          hint={`${range}. Bots are left out.`}
        >
          <FunnelBars steps={steps} />
          <div className="mt-4 space-y-2 border-t border-[var(--cc-line)] pt-3">
            <VisitorFilter value={buckets} onChange={setBuckets} counts={counts?.sawByBucket} />
            {funnelState === 'loading' ? (
              <p className="text-xs text-[var(--cc-muted)]">Loading website visits ({rangeText(filters)})…</p>
            ) : null}
            {failed ? (
              <p className="text-xs text-[#fca5a5]">
                <span aria-hidden>⚠ </span>Website visits could not be loaded ({funnelError}), so the first three steps are missing.
              </p>
            ) : null}
            {counts ? (
              <p className="text-xs text-[var(--cc-muted)]">
                {counts.summary} saw the page. Counting: {buckets.map((b) => VISITOR_BUCKETS.find((x) => x.key === b)?.label.toLowerCase()).join(', ')}.
                {counts.sawLeaguesPage > 0 ? (
                  <>
                    {' '}
                    <span className="text-[var(--cc-text)]">{fmtInt(counts.sawUntracked)}</span> of {fmtInt(counts.sawLeaguesPage)} came without a
                    league code (direct, search, or the Nov 23–27 plain-link emails), so they can&apos;t be tied to a league.
                  </>
                ) : null}
              </p>
            ) : null}
            {counts?.sendsMigrationRequired ? (
              <p className="text-[11px] text-[var(--cc-faint)]">Email scanners are only spotted once the sends table exists (see the setup SQL).</p>
            ) : null}
          </div>
        </Card>
        <Card className="lg:col-span-2" title="Which links started trials" hint={`${range}. The code is the ?o= on the email link.`}>
          {counts && Object.keys(counts.startedByCode).length > 0 ? (
            <ul className="divide-y divide-[var(--cc-line)]">
              {Object.entries(counts.startedByCode)
                .sort((a, b) => b[1] - a[1])
                .map(([code, n]) => (
                  <li key={code || 'none'} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className={code ? 'font-mono text-[13px] text-[var(--cc-text)]' : 'text-[var(--cc-muted)]'}>
                      {code || 'No link code'}
                    </span>
                    <span className="cc-num font-semibold">{fmtInt(n)}</span>
                  </li>
                ))}
            </ul>
          ) : (
            <Empty title="No trials started yet" body="Trials show here by the code on the link that brought them." />
          )}
          <Link href="/attribution/orgs" className="mt-3 inline-block text-xs text-[var(--cc-muted)] underline hover:text-[var(--cc-text)]">
            Every league you emailed
          </Link>
        </Card>
      </div>

      <Card pad={false}>
        <div className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--cc-text)]">League directors on a trial</h2>
            <p className="mt-0.5 text-xs text-[var(--cc-muted)]">
              Everyone who has asked for a trial, newest first.
              {hiddenTeam > 0 ? ` Hiding ${describeHidden(hiddenKinds)} ${hiddenTeam === 1 ? 'signup' : 'signups'}. Turn on Include team to see ${hiddenTeam === 1 ? 'it' : 'them'}.` : ''}
            </p>
          </div>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:pb-0">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setShow(chip.key)}
                aria-pressed={show === chip.key}
                className={`min-h-[36px] shrink-0 rounded-full px-3 text-xs font-medium ring-1 transition-colors ${
                  show === chip.key
                    ? 'bg-[var(--cc-text)] text-black ring-transparent'
                    : 'text-[var(--cc-muted)] ring-[var(--cc-line)] hover:text-[var(--cc-text)]'
                }`}
              >
                {chip.label} <span className="cc-num opacity-70">{fmtInt(chip.count)}</span>
              </button>
            ))}
          </div>
        </div>

        {rows.length === 0 ? (
          <Empty
            title={all.length === 0 ? 'No trials yet' : 'No one matches'}
            body={all.length === 0 ? 'A director who signs up on the leagues page shows here straight away.' : 'Try a different filter.'}
          />
        ) : (
          <>
            {/* Desktop: table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-[var(--cc-line)] text-[11px] uppercase tracking-wide text-[var(--cc-faint)]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Director</th>
                    <th className="px-3 py-2.5 font-medium">League</th>
                    <th className="px-3 py-2.5 font-medium">Came from</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Used</th>
                    <th className="px-3 py-2.5 font-medium">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={row.profileId ? () => openPerson(row.profileId) : undefined}
                      className={`border-b border-[var(--cc-line)] align-top ${row.profileId ? 'cursor-pointer hover:bg-[var(--cc-raised)]' : ''}`}
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={row.name || row.email} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[var(--cc-text)]">
                              {row.name || 'Name not given'}
                              <IdentityBadge identity={row.identity} />
                            </p>
                            <p className="truncate text-xs text-[var(--cc-muted)]">{row.email}</p>
                            {row.phone ? <p className="text-xs text-[var(--cc-faint)]">{row.phone}</p> : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-[var(--cc-text)]">{row.league || 'Not named'}</p>
                        <p className="text-xs text-[var(--cc-muted)]">
                          {[row.place, row.teams ? `${row.teams} teams` : null].filter(Boolean).join(' · ') || '—'}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--cc-muted)]">
                        <p>{trialOrigin(row)}</p>
                        <p className="text-[var(--cc-faint)]">Signed up {timeAgo(row.requestedAt)}</p>
                      </td>
                      <td className="px-3 py-3"><StatePill row={row} /></td>
                      <td className="px-3 py-3"><Used row={row} /></td>
                      <td className="px-3 py-3 text-xs text-[var(--cc-muted)]">
                        <p>{row.lastSeenAt ? timeAgo(row.lastSeenAt) : 'Never'}</p>
                        {row.lastAction ? <p className="text-[var(--cc-faint)]">{row.lastAction}</p> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phone: cards */}
            <ul className="divide-y divide-[var(--cc-line)] border-t border-[var(--cc-line)] md:hidden">
              {rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    disabled={!row.profileId}
                    onClick={() => row.profileId && openPerson(row.profileId)}
                    className="flex w-full flex-col gap-2 p-4 text-left"
                  >
                    <span className="flex items-center gap-3">
                      <Avatar name={row.name || row.email} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[var(--cc-text)]">
                        {row.name || 'Name not given'}
                        <IdentityBadge identity={row.identity} />
                      </span>
                        <span className="block truncate text-xs text-[var(--cc-muted)]">{row.email}</span>
                      </span>
                    </span>
                    <span className="text-xs text-[var(--cc-muted)]">
                      {[row.league || 'League not named', row.place, row.teams ? `${row.teams} teams` : null].filter(Boolean).join(' · ')}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <StatePill row={row} />
                      <span className="text-xs text-[var(--cc-faint)]">{trialOrigin(row)}</span>
                    </span>
                    <Used row={row} />
                    <span className="text-xs text-[var(--cc-faint)]">
                      {row.lastSeenAt ? `Last seen ${timeAgo(row.lastSeenAt)}` : `Signed up ${timeAgo(row.requestedAt)}`}
                      {row.lastAction ? ` · ${row.lastAction}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  )
}
