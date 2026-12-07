'use client'

import { AttributionShell } from '@/components/attribution/AttributionShell'
import { KpiCard } from '@/components/attribution/KpiCard'
import { StatusBanner } from '@/components/attribution/StatusBanner'
import { SourceBarsChart } from '@/components/attribution/charts/SourceBars'
import { SourcesTable } from '@/components/attribution/SourcesTable'
import { EmailedCampaigns, useEmailedCampaigns } from '@/components/attribution/EmailedCampaigns'
import { useAttributionSummary } from '@/lib/attribution/use-attribution'
import { formatNumber } from '@/lib/attribution/format'
import { originCount } from '@/lib/attribution/decorate-sources'

export default function AttributionSourcesPage() {
  const { analytics: a, error, eventCount, migrationRequired, lastFetchedAt, refresh } =
    useAttributionSummary()
  const emailed = useEmailedCampaigns()

  return (
    <AttributionShell activeNav="sources">
      <h2 className="text-base font-semibold text-white mb-1">Where visits come from</h2>
      <p className="text-sm text-slate-400 mb-4 max-w-2xl">
        First-touch channel + campaign for visits. Cold email shows as Email · your campaign slug once
        someone clicks; every batch you emailed is listed below the cards, clicks or not. Untagged
        links land in Direct.
      </p>
      <StatusBanner
        eventCount={eventCount}
        lastFetchedAt={lastFetchedAt}
        error={error}
        migrationRequired={migrationRequired}
        onRefresh={() => void refresh()}
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 mb-4">
        <KpiCard label="Email" value={formatNumber(originCount(a, 'fromEmail'))} hint="utm_source=email or medium=cold" tone="teal" />
        <KpiCard label="X" value={formatNumber(a.fromX)} hint="Zero-spend social" tone="amber" />
        <KpiCard label="Google" value={formatNumber(originCount(a, 'fromGoogle'))} />
        <KpiCard label="Direct / unknown" value={formatNumber(originCount(a, 'fromDirect'))} hint="No UTM on the landing URL" />
      </div>
      <EmailedCampaigns rows={emailed.rows} loading={emailed.loading} error={emailed.error} showOrgsLink />
      <div className="rounded-2xl border border-card-border bg-card p-5 mb-4">
        <h3 className="font-semibold text-white mb-1">Mix</h3>
        <p className="text-sm text-slate-400 mb-3">Channel · campaign when a campaign slug is present</p>
        <SourceBarsChart data={a.sources} />
      </div>
      <div className="rounded-2xl border border-sky-500/25 bg-card p-5">
        <h3 className="font-semibold text-white mb-1">Every source</h3>
        <p className="text-sm text-slate-400 mb-3">
          Paste UTM links from Setup → Cold email so new sequences get their own row.
        </p>
        <SourcesTable rows={a.sources} />
      </div>
    </AttributionShell>
  )
}
