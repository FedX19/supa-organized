'use client'

import { useEffect, useState } from 'react'
import { AttributionShell } from '@/components/attribution/AttributionShell'
import { createSupabaseClient } from '@/lib/supabase'

export default function AttributionSetupPage() {
  const [origin, setOrigin] = useState('')
  const [health, setHealth] = useState<{
    ok?: boolean
    last24h?: number
    collectPath?: string
    migrationRequired?: boolean
    error?: string
  } | null>(null)

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const supabase = createSupabaseClient()
        const {
          data: { session },
        } = await supabase.auth.getSession()
        if (!session?.access_token) return
        const res = await fetch('/api/attribution/health', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        })
        const data = await res.json()
        if (!cancelled) setHealth(data)
      } catch (err) {
        if (!cancelled) {
          setHealth({
            ok: false,
            error: err instanceof Error ? err.message : 'health check failed',
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const collectUrl = origin
    ? `${origin}/api/public/mdc-track`
    : 'https://YOUR-SUPA-ORGANIZED-HOST/api/public/mdc-track'

  return (
    <AttributionShell activeNav="setup">
      <h2 className="text-base font-semibold text-white mb-1">Setup & cutover</h2>
      <p className="text-sm text-slate-400 mb-6 max-w-2xl">
        MDC Track lives inside SupaOrganized as a second product. UniteHQ Usage is unchanged. You run
        the SQL migrations in Supabase; then point beacons at the collect URL below.
      </p>

      <Section title="1. Run SQL migrations (you do this)" tone="amber">
        <p className="text-sm text-slate-300 mb-3">
          In the <strong className="text-white">SupaOrganized</strong> Supabase project (not UniteHQ
          HQ), run these files in order from the SQL editor or CLI:
        </p>
        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-300 font-mono">
          <li>supabase/migrations/20260808140000_attribution_product.sql</li>
          <li>
            supabase/migrations/20260808140100_attribution_add_founder_example.sql{' '}
            <span className="font-sans text-slate-500">(optional — member grant template)</span>
          </li>
        </ol>
        <p className="mt-3 text-xs text-slate-500">
          Creates <code className="text-teal-300">attribution_workspaces</code>,{' '}
          <code className="text-teal-300">attribution_workspace_members</code>,{' '}
          <code className="text-teal-300">attribution_events</code> + RLS. Seeds workspace slug{' '}
          <code className="text-white">mdc</code>. Until you add a member row, any signed-in
          SupaOrganized user can open MDC Track (bootstrap). After the first member, only members.
        </p>
      </Section>

      <Section title="2. Collect endpoint (source of truth)" tone="teal">
        <p className="text-sm text-slate-300 mb-2">Public beacon URL (CORS allowlisted for MDC + UniteHQ):</p>
        <code className="block break-all rounded-lg border border-teal-500/30 bg-teal-500/10 px-3 py-3 text-sm text-teal-200">
          {collectUrl}
        </code>
        <ul className="mt-3 space-y-1 text-sm text-slate-400">
          <li>
            POST JSON body: single event or <code className="text-slate-300">{'{ events: [...] }'}</code>
          </li>
          <li>
            Fields: property, event_type, path, source, medium, campaign, session_id, device,
            source_label, timezone, locale
          </li>
          <li>City / region / country filled from Vercel edge headers server-side</li>
          <li>Non-PII only — no emails, names, or raw IPs stored</li>
        </ul>
        {health ? (
          <p
            className={`mt-3 text-sm ${
              health.migrationRequired || !health.ok ? 'text-amber-300' : 'text-emerald-300'
            }`}
          >
            {health.migrationRequired
              ? `Health: migrations needed — ${health.error || 'tables missing'}`
              : health.ok
                ? `Health OK · ${health.last24h ?? 0} events in last 24h`
                : `Health: ${health.error || 'not ready'}`}
          </p>
        ) : (
          <p className="mt-3 text-sm text-slate-500">Checking health…</p>
        )}
      </Section>

      <Section title="3. modern-day-coach.com beacon" tone="teal">
        <p className="text-sm text-slate-300 mb-2">
          The marketing site already posts to its own <code className="text-white">/api/public/mdc-track</code>,
          which forwards here. Leave <code className="text-white">NEXT_PUBLIC_MDC_TRACK_URL</code> unset so
          browsers stay first-party. The old default of{' '}
          <code className="text-slate-400">https://app.unite-hq.com/api/public/mdc-track</code> is no longer
          what the site ships. A misspelled Vercel variable{' '}
          <code className="text-slate-400">NEXT_PUBLIC_MDC_TRACK_UR</code> does nothing and can be deleted.
        </p>
        <p className="text-sm text-slate-300">
          <code className="text-white">MDC_TRACK_FORWARD_SECRET</code> must match on both Vercel projects.
          That is what lets this app trust the visitor classification instead of the relay&apos;s own request.
        </p>
      </Section>

      <Section title="Outreach orgs" tone="teal">
        <p className="text-sm text-slate-300 mb-2">
          Per-org links look like{' '}
          <code className="text-teal-200">https://www.modern-day-coach.com/leagues?o=ll-westfield&amp;c=ll-nov-2026</code>.
          Humans only is the default. The sidebar toggle includes bots (scanners, no-JS hits, and our own agents).
          Agents add <code className="text-white">mdc_agent=1</code> or send <code className="text-white">X-MDC-Actor: agent</code>.
        </p>
        <pre className="overflow-x-auto rounded-lg border border-card-border bg-background/60 p-3 text-xs text-slate-300">
{`# from the modern-day-coach repo
node scripts/mint-org-links.mjs batch.csv --out links.csv
MDC_TRACK_FORWARD_SECRET=... node scripts/mint-org-links.mjs batch.csv --register`}
        </pre>
        <p className="mt-2 text-xs text-slate-500">
          Register needs migration <code className="text-slate-400">20261127180000_outreach_orgs.sql</code>.
          Visits with <code className="text-slate-400">?o=</code> still record before that; Orgs shows the code until the name is stored.
          The org view is <code className="text-slate-400">/attribution/orgs</code>.
        </p>
      </Section>

      <Section title="4. UniteHQ dual-write (optional, safe default)" tone="indigo">
        <p className="text-sm text-slate-300 mb-2">
          UniteHQ keeps writing to its own <code className="text-white">mdc_tracking_events</code>.
          When you set the env below, it also fire-and-forgets a copy to SupaOrganized. If unset,
          UniteHQ behaves exactly as today — no break.
        </p>
        <pre className="overflow-x-auto rounded-lg border border-card-border bg-background/60 p-3 text-xs text-slate-300">
{`# Vercel env on unitehq (optional)
MDC_SUPA_TRACK_URL=${collectUrl}
# Optional shared secret (must match SupaOrganized)
MDC_TRACK_FORWARD_SECRET=long-random-string

# Matching secret on SupaOrganized (optional)
MDC_TRACK_FORWARD_SECRET=long-random-string`}
        </pre>
      </Section>

      <Section title="5. Grant yourself permanent access" tone="default">
        <p className="text-sm text-slate-300 mb-2">
          After bootstrap, lock the product to your auth user (from Supabase Auth → Users → copy
          UUID):
        </p>
        <pre className="overflow-x-auto rounded-lg border border-card-border bg-background/60 p-3 text-xs text-slate-300">
{`insert into public.attribution_workspace_members (workspace_id, user_id, role)
select w.id, 'YOUR_AUTH_USER_UUID'::uuid, 'admin'
from public.attribution_workspaces w
where w.slug = 'mdc'
on conflict do nothing;`}
        </pre>
        <p className="mt-2 text-xs text-slate-500">
          Once any member exists, non-members get 403 on attribution APIs.
        </p>
      </Section>

      <Section title="Product map" tone="default">
        <div className="grid gap-3 sm:grid-cols-3 text-sm">
          <div className="rounded-xl border border-card-border p-3">
            <p className="font-semibold text-white">Command center</p>
            <p className="text-slate-400 mt-1">/command — who signs in, what they do, tools, revenue, live</p>
            <p className="text-xs text-slate-500 mt-2">Where the app opens</p>
          </div>
          <div className="rounded-xl border border-card-border p-3">
            <p className="font-semibold text-white">Marketing</p>
            <p className="text-slate-400 mt-1">
              /attribution — traffic, sources, funnel, MDC website, UniteHQ, orgs, visitor feed
            </p>
            <p className="text-xs text-slate-500 mt-2">Anonymous visitors, no names or emails</p>
          </div>
          <div className="rounded-xl border border-card-border p-3">
            <p className="font-semibold text-white">Admin</p>
            <p className="text-slate-400 mt-1">/dashboard — support tools, usage detail, analytics, Stripe detail, connection</p>
            <p className="text-xs text-slate-500 mt-2">All three share one sidebar</p>
          </div>
        </div>
      </Section>
    </AttributionShell>
  )
}

function Section({
  title,
  children,
  tone = 'default',
}: {
  title: string
  children: React.ReactNode
  tone?: 'default' | 'teal' | 'indigo' | 'amber'
}) {
  const border = {
    default: 'border-card-border',
    teal: 'border-teal-500/25',
    indigo: 'border-indigo-500/25',
    amber: 'border-amber-500/30',
  }[tone]
  return (
    <section className={`mb-4 rounded-2xl border ${border} bg-card p-5`}>
      <h2 className="text-base font-semibold text-white mb-3">{title}</h2>
      {children}
    </section>
  )
}
