'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AttributionShell } from '@/components/attribution/AttributionShell'
import { KpiCard } from '@/components/attribution/KpiCard'
import { StatusBanner } from '@/components/attribution/StatusBanner'
import { useVisitorBuckets, VisitorFilter } from '@/components/command/VisitorFilter'
import type { VisitorBucket } from '@/lib/attribution/visitor-kind'
import { createSupabaseClient } from '@/lib/supabase'
import { formatNumber } from '@/lib/attribution/format'
import { ClientWhen } from '@/components/attribution/ClientWhen'
import { EmailedCampaigns } from '@/components/attribution/EmailedCampaigns'
import type { CampaignRow } from '@/lib/attribution/campaigns'
import type { SendLine } from '@/lib/attribution/sends'

type OrgRow = {
  code: string
  name: string
  org_type: 'little_league' | 'travel' | 'other'
  email: string | null
  batch_date: string | null
  campaign: string | null
  path: string
  in_registry: boolean
  visited: boolean
  first_visit: string | null
  last_visit: string | null
  page_views: number
  sessions: number
  pages: string[]
  clicked_signup: boolean
  clicked_unite: boolean
  trial_form_started?: boolean
  trial_requested?: string | null
  trial_activated?: string | null
  sends_count?: number
  untracked_sends?: number
  first_sent?: string | null
  last_sent?: string | null
  steps?: string[]
  send_status?: string | null
  send_list?: SendLine[]
  url: string | null
}

type OrgsResponse = {
  rows?: OrgRow[]
  byBucket?: Partial<Record<VisitorBucket, number>>
  summary?: string
  migrationRequired?: boolean
  sendsMigrationRequired?: boolean
  sends?: { total: number; untracked: number }
  campaigns?: CampaignRow[]
  warning?: string
  error?: string
}

const STATUS_LABEL: Record<string, string> = {
  bounced: 'Bounced',
  auto_reply: 'Auto-reply',
  replied: 'Replied',
  opted_out: 'Opted out',
}

type Filter = 'all' | 'little_league' | 'travel' | 'visited' | 'waiting'

const TYPE_LABEL: Record<OrgRow['org_type'], string> = {
  little_league: 'Little League',
  travel: 'Travel',
  other: 'Other',
}

async function authHeader(): Promise<HeadersInit | null> {
  const supabase = createSupabaseClient()
  const { data: sessionData } = await supabase.auth.getSession()
  let token = sessionData.session?.access_token
  if (!token) {
    const refreshed = await supabase.auth.refreshSession()
    token = refreshed.data.session?.access_token
  }
  if (!token) return null
  return { Authorization: `Bearer ${token}` }
}

export default function AttributionOrgsPage() {
  const [rows, setRows] = useState<OrgRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [migrationRequired, setMigrationRequired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [buckets, setBuckets] = useVisitorBuckets()
  const [meta, setMeta] = useState<Omit<OrgsResponse, 'rows'>>({})

  const refresh = useCallback(async () => {
    try {
      const headers = await authHeader()
      if (!headers) {
        setError('Not signed in')
        setLoading(false)
        return
      }
      const res = await fetch(`/api/attribution/orgs?kinds=${encodeURIComponent(buckets.join(','))}`, {
        headers,
        cache: 'no-store',
      })
      const data = (await res.json()) as OrgsResponse
      if (!res.ok) {
        setError(data.error || `HTTP ${res.status}`)
        setMigrationRequired(Boolean(data.migrationRequired))
        setLoading(false)
        return
      }
      const { rows: nextRows, ...rest } = data
      setRows(nextRows || [])
      setMeta(rest)
      setMigrationRequired(Boolean(data.migrationRequired))
      setError(null)
      setLastFetchedAt(new Date().toISOString())
      setLoading(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load')
      setLoading(false)
    }
  }, [buckets])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const visible = useMemo(() => {
    return rows.filter((row) => {
      if (filter === 'little_league') return row.org_type === 'little_league'
      if (filter === 'travel') return row.org_type === 'travel'
      if (filter === 'visited') return row.visited
      if (filter === 'waiting') return (row.in_registry || (row.sends_count ?? 0) > 0) && !row.visited
      return true
    })
  }, [rows, filter])

  const emailed = rows.filter((r) => r.in_registry || (r.sends_count ?? 0) > 0).length
  const totalSends = meta.sends?.total ?? 0
  const untrackedSends = meta.sends?.untracked ?? 0
  const visited = rows.filter((r) => r.visited).length
  const signups = rows.filter((r) => r.clicked_signup).length
  const unite = rows.filter((r) => r.clicked_unite).length
  const trialsStarted = rows.filter((r) => r.trial_activated).length
  const trialsSignedUp = rows.filter((r) => r.trial_requested).length

  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'little_league', label: 'Little League' },
    { id: 'travel', label: 'Travel' },
    { id: 'visited', label: 'Visited' },
    { id: 'waiting', label: 'No visit yet' },
  ]

  return (
    <AttributionShell activeNav="orgs">
      <h2 className="text-base font-semibold text-white mb-1">Orgs we emailed</h2>
      <p className="text-sm text-slate-400 mb-4 max-w-2xl">
        Each outreach link is <span className="text-slate-300">?o=org-code&amp;c=campaign</span>.
        Every email is logged as a send, so a league emailed twice shows both. Visits count real people
        by default; tap a type below to add it back in.
      </p>
      <div className="mb-4 space-y-2">
        <VisitorFilter value={buckets} onChange={setBuckets} counts={meta.byBucket} />
        {meta.summary ? <p className="text-xs text-[var(--cc-muted)]">{meta.summary}</p> : null}
        {meta.warning ? <p className="text-xs text-amber-200">{meta.warning}</p> : null}
      </div>
      <StatusBanner
        eventCount={rows.length}
        noun={['org', 'orgs']}
        lastFetchedAt={lastFetchedAt}
        error={error}
        migrationRequired={migrationRequired}
        onRefresh={() => void refresh()}
      />
      {migrationRequired ? (
        <p className="mb-4 text-sm text-amber-200">
          Visits still show by code. Run{' '}
          <code className="text-amber-100">supabase/migrations/20261127180000_outreach_orgs.sql</code>{' '}
          so names, emails, and batch dates can be stored.
        </p>
      ) : null}
      {meta.sendsMigrationRequired ? (
        <p className="mb-4 text-sm text-amber-200">
          Sends aren&apos;t logged yet. Run{' '}
          <code className="text-amber-100">supabase/migrations/20261205120000_outreach_sends.sql</code>{' '}
          to add every email sent since Nov 23 and the leagues missing from this list.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 mb-4">
        <KpiCard
          label="Orgs emailed"
          value={formatNumber(emailed)}
          hint={
            totalSends
              ? `${formatNumber(totalSends)} emails · ${formatNumber(untrackedSends)} with a plain link we can't tie to a league`
              : 'Rows in the registry'
          }
          tone="teal"
        />
        <KpiCard
          label="Orgs that visited"
          value={formatNumber(visited)}
          hint={emailed ? `${Math.round((visited / emailed) * 100)}% of orgs emailed` : 'Visits with a league code'}
          tone="indigo"
        />
        <KpiCard label="Clicked signup" value={formatNumber(signups)} hint="Contact, form, or league onboard" tone="amber" />
        <KpiCard label="Clicked UniteHQ" value={formatNumber(unite)} hint="Left for unite-hq.com" tone="emerald" />
        <KpiCard
          label="Free trials started"
          value={formatNumber(trialsStarted)}
          hint={`${formatNumber(trialsSignedUp)} signed up · started = email confirmed`}
          tone="emerald"
        />
      </div>
      <EmailedCampaigns rows={meta.campaigns} loading={loading} />
      <h3 className="font-semibold text-white mb-2">Every league</h3>
      <div className="mb-3 flex flex-wrap gap-2">
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setFilter(chip.id)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium min-h-[36px] ${
              filter === chip.id
                ? 'border-teal-400/50 bg-teal-400/15 text-teal-200'
                : 'border-card-border bg-card text-slate-400 hover:text-white'
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-card-border bg-card">
        <table className="w-full min-w-[880px] text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr className="border-b border-card-border">
              <th className="px-4 py-3 font-medium">Org</th>
              <th className="px-3 py-3 font-medium">Type</th>
              <th className="px-3 py-3 font-medium">Emails</th>
              <th className="px-3 py-3 font-medium">First visit</th>
              <th className="px-3 py-3 font-medium">Last visit</th>
              <th className="px-3 py-3 text-right font-medium">Sessions</th>
              <th className="px-3 py-3 font-medium">Pages</th>
              <th className="px-3 py-3 font-medium">Signup</th>
              <th className="px-3 py-3 font-medium">UniteHQ</th>
              <th className="px-3 py-3 font-medium">Free trial</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-6 text-slate-500">
                  Loading orgs…
                </td>
              </tr>
            ) : null}
            {!loading && visible.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-6 text-slate-400">
                  No orgs match. Mint links with{' '}
                  <code className="text-slate-200">node scripts/mint-org-links.mjs batch.csv</code>{' '}
                  (it registers the org and logs the send).
                </td>
              </tr>
            ) : null}
            {visible.map((row) => (
              <tr key={row.code} className="border-b border-card-border/60 align-top">
                <td className="px-4 py-3">
                  <div className="font-medium text-white">{row.name}</div>
                  <div className="text-xs text-slate-500">{row.email || 'No email stored'}</div>
                  <div className="mt-1 font-mono text-[11px] text-teal-300/90">o={row.code}</div>
                </td>
                <td className="px-3 py-3 text-slate-300">{TYPE_LABEL[row.org_type]}</td>
                <td className="px-3 py-3 text-slate-400">
                  {row.send_list && row.send_list.length ? (
                    <ul className="space-y-1.5">
                      {row.send_list.map((send) => (
                        <li key={`${send.campaign}-${send.step}-${send.sent_at}`}>
                          <div className="text-slate-200">
                            {send.step}
                            <span className="text-slate-500">
                              {' · '}
                              <ClientWhen iso={send.sent_at} mode="when" />
                            </span>
                          </div>
                          <div className="text-[11px]">
                            {send.campaign ? (
                              <code className="text-slate-400">{send.campaign}</code>
                            ) : (
                              <span className="text-amber-200/90">Plain link, not tracked</span>
                            )}
                            {send.status ? (
                              <span className="text-slate-300"> · {STATUS_LABEL[send.status] ?? send.status}</span>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <>
                      <div>{row.batch_date || '—'}</div>
                      <div className="text-[11px] text-slate-500">{row.campaign || ''}</div>
                    </>
                  )}
                </td>
                <td className="px-3 py-3 text-slate-300">
                  {row.first_visit ? <ClientWhen iso={row.first_visit} mode="when" /> : '—'}
                </td>
                <td className="px-3 py-3 text-slate-300">
                  {row.last_visit ? <ClientWhen iso={row.last_visit} mode="when" /> : '—'}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-white">
                  {row.visited ? row.sessions : '—'}
                  {row.visited ? (
                    <div className="text-[11px] text-slate-500">{row.page_views} views</div>
                  ) : null}
                </td>
                <td className="px-3 py-3 text-xs text-slate-400">
                  {row.pages.length ? row.pages.join(', ') : '—'}
                </td>
                <td className="px-3 py-3">{row.clicked_signup ? 'Yes' : '—'}</td>
                <td className="px-3 py-3">{row.clicked_unite ? 'Yes' : '—'}</td>
                <td className="px-3 py-3 text-xs">
                  {row.trial_activated ? (
                    <span className="font-medium text-emerald-300">
                      Started <ClientWhen iso={row.trial_activated} mode="when" />
                    </span>
                  ) : row.trial_requested ? (
                    <span className="text-amber-300">
                      Signed up, email not confirmed <ClientWhen iso={row.trial_requested} mode="when" />
                    </span>
                  ) : row.trial_form_started ? (
                    <span className="text-slate-300">Opened the form</span>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AttributionShell>
  )
}
