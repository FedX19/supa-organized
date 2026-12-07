import { NextRequest, NextResponse } from 'next/server'
import { parseDateParam, workspaceForAgentOrUser } from '@/lib/attribution/agent-auth'
import { AttributionAuthError } from '@/lib/attribution/auth'
import { buildOrgEvents, type OrgEventInput } from '@/lib/attribution/org-events'
import { loadSends, type SendRecord } from '@/lib/attribution/sends'
import { dedupeById, loadSessionHistory, pageAll } from '@/lib/attribution/session-events'
import { classifySessions, orgCodeOf, sessionKey } from '@/lib/attribution/visitor-kind'
import { IDENTITY_RULES } from '@/lib/identity'
import { createSupabaseAdminClient } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Only these columns are read and returned: no IPs or user agents are stored, and none leave here.
const COLUMNS =
  'id, created_at, property, event_type, path, session_id, landing_url, campaign, content, device, city, region, country, is_bot, meta'

const CODE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/
const NOISE = new Set(['bot', 'scanner'])

/**
 * Every tracked event for emailed leagues, for the outreach agent or a
 * signed-in user. Filters, all optional:
 *   ?org_code=ll-...      exact league code (meta.org_code, or ?o= / ?org= on the link)
 *   ?campaign=ll-...      the c= on the link (or the event's campaign)
 *   ?since= ?until=       default: the last 30 days
 *   ?include_bots=0       drop bot and scanner visits (default: keep them)
 *   ?limit=               events returned, default 500, max 2000 (newest first)
 * Each event carries Press Box's verdict for its session and minutes since the
 * league's latest email before it. funnels has one summary per league.
 */
export async function GET(request: NextRequest) {
  try {
    const workspaceId = await workspaceForAgentOrUser(request)
    const q = request.nextUrl.searchParams
    const org = (q.get('org_code') || '').trim().toLowerCase()
    if (org && !CODE_RE.test(org)) return NextResponse.json({ ok: false, error: 'org_code looks wrong' }, { status: 400 })
    const campaign = (q.get('campaign') || '').trim().toLowerCase() || null
    const since = parseDateParam(q.get('since')) || new Date(Date.now() - 30 * 864e5).toISOString()
    const until = parseDateParam(q.get('until'))
    const includeBots = !['0', 'false', 'no'].includes((q.get('include_bots') || '').toLowerCase())
    const limit = Math.min(Math.max(Number(q.get('limit')) || 500, 1), 2000)

    const admin = createSupabaseAdminClient()
    // Coarse filter in the database, exact match below (a like on o=ll-a also matches ll-ab).
    const orFilter = org
      ? `meta->>org_code.eq.${org},landing_url.like.*o=${org}*,landing_url.like.*org=${org}*`
      : 'meta->>org_code.not.is.null,landing_url.like.*?o=*,landing_url.like.*&o=*'
    const [coded, sendResult] = await Promise.all([
      pageAll<OrgEventInput>((from, to) => {
        let query = admin
          .from('attribution_events')
          .select(COLUMNS)
          .eq('workspace_id', workspaceId)
          .gte('created_at', since)
          .or(orFilter)
          .order('created_at')
          .range(from, to)
        if (until) query = query.lt('created_at', until)
        return query
      }),
      loadSends(admin, workspaceId),
    ])
    const history = await loadSessionHistory<OrgEventInput>(
      admin,
      workspaceId,
      coded.rows.map((e) => e.session_id || '').filter(Boolean)
    )
    const all = dedupeById(coded.rows, history)
    const verdicts = classifySessions(all, {
      sends: sendResult.sends.map((s) => ({ org_code: s.org_code, sent_at: s.sent_at })),
      testOrgPrefixes: IDENTITY_RULES.testOrgPrefixes,
    })

    // A session keeps the league code of its first coded event, so later pages
    // (pricing, the trial form) still count for that league.
    const sessionOrg = new Map<string, string>()
    all.forEach((ev, i) => {
      const code = orgCodeOf(ev)
      const key = sessionKey(ev, i)
      if (code && !sessionOrg.has(key)) sessionOrg.set(key, code)
    })

    const rows: Parameters<typeof buildOrgEvents>[0] = []
    all.forEach((ev, i) => {
      if (ev.created_at < since || (until && ev.created_at >= until)) return
      const key = sessionKey(ev, i)
      const code = orgCodeOf(ev) || sessionOrg.get(key)
      if (!code || (org && code !== org)) return
      if (campaign) {
        const c = (() => {
          try {
            return new URL(ev.landing_url || '', 'https://x.invalid').searchParams.get('c')
          } catch {
            return null
          }
        })()
        if ((c || ev.campaign || '').toLowerCase() !== campaign) return
      }
      const v = verdicts.get(key)
      if (!includeBots && v && NOISE.has(v.bucket)) return
      rows.push({
        ev,
        org_code: code,
        verdict: v ? { bucket: v.bucket, kind: v.kind, confidence: v.confidence, reason: v.reason } : null,
      })
    })

    const sendsByOrg = new Map<string, SendRecord[]>()
    for (const s of sendResult.sends) {
      if (org && s.org_code !== org) continue
      const list = sendsByOrg.get(s.org_code) || []
      list.push(s)
      sendsByOrg.set(s.org_code, list)
    }
    const { events, funnels } = buildOrgEvents(rows, sendsByOrg)
    return NextResponse.json(
      {
        ok: true,
        since,
        until,
        include_bots: includeBots,
        count: events.length,
        truncated: events.length > limit || coded.capped,
        events: events.slice(0, limit),
        funnels,
        ...(sendResult.migrationRequired ? { note: 'Send log missing: minutes_since_send is empty' } : {}),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err) {
    if (err instanceof AttributionAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status })
    }
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'error' }, { status: 500 })
  }
}
