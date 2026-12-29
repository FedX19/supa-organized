import { NextRequest, NextResponse } from 'next/server'
import { AttributionAuthError, requireAttributionAccess } from '@/lib/attribution/auth'
import { loadSends } from '@/lib/attribution/sends'
import { dedupeById, EVENT_COLUMNS, loadSessionHistory, pageAll } from '@/lib/attribution/session-events'
import { classifySessions, describeBuckets, parseBuckets } from '@/lib/attribution/visitor-kind'
import { countTrialFunnel, type TrialFunnelEvent } from '@/lib/command/trial-funnel'
import { IDENTITY_RULES } from '@/lib/identity'
import { createSupabaseAdminClient } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Row = TrialFunnelEvent & { id: string }

/**
 * The website half of the free league trial funnel: how many visitors saw the
 * leagues page (or landed from an emailed link), tapped the trial button,
 * opened the form, signed up and confirmed their email.
 *
 * Only the rows each step needs are read, then the full history of just those
 * sessions so each visitor is judged real, internal, agent, scanner or bot on
 * everything they did. ?kinds=real,unconfirmed picks who is counted (default
 * real); sawByBucket always shows everyone so the hidden share is visible.
 */
export async function GET(request: NextRequest) {
  try {
    const { workspaceId } = await requireAttributionAccess(request)
    const days = Math.min(Math.max(Number(request.nextUrl.searchParams.get('days') ?? 30) || 30, 1), 365)
    const buckets = parseBuckets(request.nextUrl.searchParams.get('kinds'))
    // An exact stretch (one chosen day) wins over a number of days.
    const at = (name: string) => { const v = Date.parse(request.nextUrl.searchParams.get(name) ?? ''); return Number.isNaN(v) ? null : new Date(v).toISOString() }
    const since = at('from') ?? new Date(Date.now() - days * 864e5).toISOString()
    const until = at('to') ?? new Date().toISOString()
    const admin = createSupabaseAdminClient()
    const base = () =>
      admin.from('attribution_events').select(EVENT_COLUMNS).eq('workspace_id', workspaceId).gte('created_at', since).lte('created_at', until)

    const [leagues, coded, clicks, forms, trials, sendsResult] = await Promise.all([
      pageAll<Row>((f, t) => base().eq('event_type', 'page_view').in('path', ['/leagues', '/leagues/']).order('created_at').range(f, t)),
      pageAll<Row>((f, t) =>
        base()
          .eq('event_type', 'page_view')
          .or('meta->>org_code.not.is.null,landing_url.like.*?o=*,landing_url.like.*&o=*')
          .order('created_at')
          .range(f, t)
      ),
      pageAll<Row>((f, t) => base().eq('event_type', 'cta_click').ilike('meta->>href', '%/onboard/league/trial%').order('created_at').range(f, t)),
      pageAll<Row>((f, t) => base().in('event_type', ['form_start', 'form_submit']).eq('meta->>form_type', 'league_trial').order('created_at').range(f, t)),
      pageAll<Row>((f, t) => base().in('event_type', ['trial_requested', 'trial_activated']).order('created_at').range(f, t)),
      loadSends(admin, workspaceId),
    ])
    const qualifying = dedupeById(leagues.rows, coded.rows, clicks.rows, forms.rows, trials.rows)
    const history = await loadSessionHistory<Row>(
      admin,
      workspaceId,
      qualifying.map((e) => e.session_id || '').filter(Boolean)
    )
    const all = dedupeById(qualifying, history)
    const verdicts = classifySessions(all, {
      sends: sendsResult.sends.map((s) => ({ org_code: s.org_code, sent_at: s.sent_at })),
      testOrgPrefixes: IDENTITY_RULES.testOrgPrefixes,
    })
    const counts = countTrialFunnel(all, { verdicts, buckets, since, until })
    const capped = [leagues, coded, clicks, forms, trials].some((r) => r.capped)
    return NextResponse.json({
      ok: true,
      days,
      buckets,
      ...counts,
      summary: describeBuckets(counts.sawByBucket),
      sendsMigrationRequired: sendsResult.migrationRequired,
      ...(capped ? { warning: 'More than 20,000 matching events; the oldest are not counted.' } : {}),
    })
  } catch (err) {
    const status = err instanceof AttributionAuthError ? err.status : 500
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'error' }, { status })
  }
}
