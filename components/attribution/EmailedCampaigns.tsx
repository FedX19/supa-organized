'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useVisitorBuckets } from '@/components/command/VisitorFilter'
import { createSupabaseClient } from '@/lib/supabase'
import { ClientWhen } from '@/components/attribution/ClientWhen'
import type { CampaignRow } from '@/lib/attribution/campaigns'
import { formatNumber } from '@/lib/attribution/format'

/** Loads the emailed-campaign table (real visitors by default, same chips as Orgs). */
export function useEmailedCampaigns(): { rows: CampaignRow[] | undefined; loading: boolean; error: string | null } {
  const [buckets] = useVisitorBuckets()
  const [rows, setRows] = useState<CampaignRow[] | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const kinds = buckets.join(',')
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const supabase = createSupabaseClient()
        const { data } = await supabase.auth.getSession()
        let token = data.session?.access_token
        if (!token) token = (await supabase.auth.refreshSession()).data.session?.access_token
        if (!token) throw new Error('Not signed in')
        const res = await fetch(`/api/attribution/orgs?kinds=${encodeURIComponent(kinds)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        })
        const body = (await res.json()) as { campaigns?: CampaignRow[]; error?: string; sendsMigrationRequired?: boolean }
        if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
        if (!cancelled) {
          setRows(body.campaigns || [])
          setError(body.sendsMigrationRequired ? 'The send log table is missing in Supabase.' : null)
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load emails')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [kinds])
  return { rows, loading, error }
}

function Count({ value, of }: { value: number; of?: number }) {
  return (
    <span className={value > 0 ? 'text-white font-semibold' : 'text-slate-500'}>
      {formatNumber(value)}
      {of !== undefined && value > 0 ? (
        <span className="text-slate-500 font-normal"> / {formatNumber(of)}</span>
      ) : null}
    </span>
  )
}

/**
 * Every emailed batch from the send log, newest first. A batch appears as soon
 * as it is sent, with zero visits until someone clicks.
 */
export function EmailedCampaigns({
  rows,
  loading,
  error,
  showOrgsLink = false,
}: {
  rows: CampaignRow[] | undefined
  loading?: boolean
  error?: string | null
  showOrgsLink?: boolean
}) {
  const list = rows || []
  const totalEmails = list.reduce((n, r) => n + r.emailed, 0)
  return (
    <div className="rounded-2xl border border-card-border bg-card p-5 mb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
        <h3 className="font-semibold text-white">Emailed campaigns</h3>
        {showOrgsLink ? (
          <Link href="/attribution/orgs" className="text-xs text-sky-300 hover:text-sky-200">
            Every league and its emails →
          </Link>
        ) : null}
      </div>
      <p className="text-sm text-slate-400 mb-3">
        Every batch you sent, even before anyone clicks.{' '}
        {list.length ? `${formatNumber(totalEmails)} emails in ${formatNumber(list.length)} batches. ` : ''}
        Visits count once per league and go to that league&apos;s latest email before the visit.
      </p>
      {error ? <p className="text-sm text-amber-200 mb-2">{error}</p> : null}
      <div className="overflow-x-auto -mx-5 px-5">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-card-border">
              <th className="py-2 pr-3 font-medium">Sent</th>
              <th className="py-2 pr-3 font-medium">Email</th>
              <th className="py-2 pr-3 font-medium">Campaign</th>
              <th className="py-2 pr-3 text-right font-medium">Leagues emailed</th>
              <th className="py-2 pr-3 text-right font-medium">Visited</th>
              <th className="py-2 pr-3 text-right font-medium">Clicked trial</th>
              <th className="py-2 text-right font-medium">Trials started</th>
            </tr>
          </thead>
          <tbody>
            {loading && !list.length ? (
              <tr>
                <td colSpan={7} className="py-4 text-slate-500">
                  Loading emails…
                </td>
              </tr>
            ) : null}
            {!loading && !list.length && !error ? (
              <tr>
                <td colSpan={7} className="py-4 text-slate-500">
                  No emails logged yet.
                </td>
              </tr>
            ) : null}
            {list.map((r) => (
              <tr key={r.key} className="border-b border-card-border/60 last:border-0 align-top">
                <td className="py-2.5 pr-3 text-slate-300 whitespace-nowrap">
                  <ClientWhen iso={r.last_sent} mode="when" />
                  {r.first_sent.slice(0, 10) !== r.last_sent.slice(0, 10) ? (
                    <div className="text-[11px] text-slate-500">
                      first <ClientWhen iso={r.first_sent} mode="when" />
                    </div>
                  ) : null}
                </td>
                <td className="py-2.5 pr-3 text-slate-200">
                  {r.step}
                  {r.trial_offer ? <div className="text-[11px] text-teal-300/90">Free trial offer</div> : null}
                </td>
                <td className="py-2.5 pr-3">
                  {r.campaign ? (
                    <code className="text-xs text-slate-200">{r.campaign}</code>
                  ) : (
                    <span className="text-slate-400">Plain link (no code)</span>
                  )}
                  {!r.tracked ? (
                    <div className="text-[11px] text-amber-200/90">Not tracked: visits can&apos;t be tied to a league</div>
                  ) : null}
                  {r.bounced || r.replied ? (
                    <div className="text-[11px] text-slate-400">
                      {[r.bounced ? `${r.bounced} bounced` : '', r.replied ? `${r.replied} replied` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  ) : null}
                </td>
                <td className="py-2.5 pr-3 text-right text-slate-200">{formatNumber(r.orgs.length)}</td>
                <td className="py-2.5 pr-3 text-right">
                  {r.tracked ? <Count value={r.visited} of={r.orgs.length} /> : <span className="text-slate-600">—</span>}
                </td>
                <td className="py-2.5 pr-3 text-right">
                  {r.tracked ? <Count value={r.clicked} /> : <span className="text-slate-600">—</span>}
                </td>
                <td className="py-2.5 text-right">
                  {r.tracked ? <Count value={r.trials} /> : <span className="text-slate-600">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
