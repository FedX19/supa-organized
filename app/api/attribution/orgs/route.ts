import { NextRequest, NextResponse } from 'next/server'
import {
  AttributionAuthError,
  requireAttributionAccess,
} from '@/lib/attribution/auth'
import { buildCampaignReport, campaignFactsFrom } from '@/lib/attribution/campaigns'
import { forwardSecretMatches } from '@/lib/attribution/forward-secret'
import { aggregateOrgs, codeForOrg, orgCodeFromEvent, normalizeCampaignCode, normalizeOrgType, orgOutreachUrl } from '@/lib/attribution/orgs'
import type { AttributionEvent } from '@/lib/attribution/types'
import type { OutreachOrg } from '@/lib/attribution/orgs'
import { loadSends, missingSendsTable, parseSend, summarizeSends, type SendRow } from '@/lib/attribution/sends'
import { dedupeById, EVENT_COLUMNS, loadSessionHistory, pageAll } from '@/lib/attribution/session-events'
import {
  classifySessions,
  describeBuckets,
  emptyBucketCounts,
  orgCodeOf,
  parseBuckets,
  sessionKey,
} from '@/lib/attribution/visitor-kind'
import { IDENTITY_RULES } from '@/lib/identity'
import { createSupabaseAdminClient } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const maxDuration = 60

const ORGS_MIGRATION = 'supabase/migrations/20261127180000_outreach_orgs.sql'
/** Outreach started Nov 23, 2026; look back far enough to cover every send. */
const LOOKBACK_DAYS = 120

type Row = AttributionEvent & { id: string }

function missingOrgsTable(message: string): boolean {
  return /attribution_orgs/i.test(message) && /does not exist|schema cache|could not find/i.test(message)
}

async function allow(request: NextRequest): Promise<{ workspaceId: string }> {
  if (forwardSecretMatches(request.headers.get('x-mdc-forward-secret'))) {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('attribution_workspaces')
      .select('id')
      .eq('slug', 'mdc')
      .maybeSingle()
    if (error || !data?.id) {
      throw new AttributionAuthError('Attribution workspace not configured — run supabase/migrations', 503)
    }
    return { workspaceId: data.id as string }
  }
  const access = await requireAttributionAccess(request)
  return { workspaceId: access.workspaceId }
}

async function loadRegistry(workspaceId: string): Promise<{ orgs: OutreachOrg[]; migrationRequired: boolean }> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('attribution_orgs')
    .select('code, name, org_type, email, batch_date, campaign, path, created_at')
    .eq('workspace_id', workspaceId)
    .order('name', { ascending: true })
    .limit(5000)
  if (error) {
    if (missingOrgsTable(error.message)) return { orgs: [], migrationRequired: true }
    throw new Error(error.message)
  }
  const orgs: OutreachOrg[] = (data || []).map((row) => ({
    code: String(row.code),
    name: String(row.name),
    org_type: normalizeOrgType(row.org_type),
    email: row.email ? String(row.email) : null,
    batch_date: row.batch_date ? String(row.batch_date).slice(0, 10) : null,
    campaign: row.campaign ? String(row.campaign) : null,
    path: row.path ? String(row.path) : '/leagues',
    created_at: row.created_at ? String(row.created_at) : undefined,
  }))
  return { orgs, migrationRequired: false }
}

/**
 * Every event that carries a league code (any visitor kind), plus the full
 * history of those sessions, so each visit can be judged real, test, internal,
 * agent, scanner or bot on everything it did.
 */
async function loadCodedEvents(workspaceId: string): Promise<{ events: Row[]; capped: boolean }> {
  const admin = createSupabaseAdminClient()
  const since = new Date(Date.now() - LOOKBACK_DAYS * 864e5).toISOString()
  const coded = await pageAll<Row>((from, to) =>
    admin
      .from('attribution_events')
      .select(EVENT_COLUMNS)
      .eq('workspace_id', workspaceId)
      .gte('created_at', since)
      .or('meta->>org_code.not.is.null,landing_url.like.*?o=*,landing_url.like.*&o=*')
      .order('created_at')
      .range(from, to)
  )
  const history = await loadSessionHistory<Row>(
    admin,
    workspaceId,
    coded.rows.map((e) => e.session_id || '').filter(Boolean)
  )
  return { events: dedupeById(coded.rows, history), capped: coded.capped }
}

export async function GET(request: NextRequest) {
  try {
    const { workspaceId } = await requireAttributionAccess(request)
    const buckets = parseBuckets(request.nextUrl.searchParams.get('kinds'))
    const admin = createSupabaseAdminClient()
    const [registry, coded, sendsResult] = await Promise.all([
      loadRegistry(workspaceId),
      loadCodedEvents(workspaceId),
      loadSends(admin, workspaceId),
    ])
    const all = coded.events
    const verdicts = classifySessions(all, {
      sends: sendsResult.sends.map((s) => ({ org_code: s.org_code, sent_at: s.sent_at })),
      testOrgPrefixes: IDENTITY_RULES.testOrgPrefixes,
    })

    // Who visited from an emailed link, by kind (counted per session, whatever is picked).
    const byBucket = emptyBucketCounts()
    const codedSessions = new Set<string>()
    all.forEach((ev, i) => {
      if (orgCodeOf(ev)) codedSessions.add(sessionKey(ev, i))
    })
    codedSessions.forEach((key) => {
      const v = verdicts.get(key)
      if (v) byBucket[v.bucket] += 1
    })

    const picked = new Set(buckets)
    const kept = all.filter((ev, i) => {
      const v = verdicts.get(sessionKey(ev, i))
      return v ? picked.has(v.bucket) : false
    })
    const sendSummary = summarizeSends(sendsResult.sends)
    const rows = aggregateOrgs(kept, registry.orgs, sendSummary).map((row) => ({
      ...row,
      url: row.campaign ? orgOutreachUrl(row.code, row.campaign, row.path) : null,
    }))
    const campaigns = buildCampaignReport(
      sendsResult.sends,
      kept.map((ev) => campaignFactsFrom(ev, orgCodeFromEvent(ev)))
    )
    const emailed = rows.filter((r) => r.in_registry || r.sends_count > 0).length
    const visited = rows.filter((r) => r.visited).length
    const totalSends = sendsResult.sends.length
    const untrackedSends = sendsResult.sends.filter((s) => !s.link_tracked).length
    return NextResponse.json({
      ok: true,
      buckets,
      byBucket,
      summary: describeBuckets(byBucket, 'visits from emailed links'),
      migrationRequired: registry.migrationRequired,
      sendsMigrationRequired: sendsResult.migrationRequired,
      emailed,
      visited,
      sends: { total: totalSends, untracked: untrackedSends },
      campaigns,
      rows,
      ...(coded.capped ? { warning: 'More than 20,000 coded events; the oldest are not counted.' } : {}),
    })
  } catch (err) {
    if (err instanceof AttributionAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status })
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'error' },
      { status: 500 }
    )
  }
}

type MintBody = {
  orgs?: Array<{
    name?: string
    type?: string
    email?: string
    batch_date?: string
    campaign?: string
    path?: string
    code?: string
    /** When set, the email went out (or is going out now): log it in the send log. */
    step?: string
    sent_at?: string
    sender?: string
  }>
}

export async function POST(request: NextRequest) {
  try {
    const { workspaceId } = await allow(request)
    let body: MintBody
    try {
      body = (await request.json()) as MintBody
    } catch {
      return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 })
    }
    const incoming = Array.isArray(body.orgs) ? body.orgs.slice(0, 200) : []
    if (!incoming.length) {
      return NextResponse.json({ ok: false, error: 'orgs required' }, { status: 400 })
    }

    const rows = []
    const links = []
    const sends: SendRow[] = []
    for (const org of incoming) {
      const name = (org.name || '').trim().slice(0, 120)
      if (!name) return NextResponse.json({ ok: false, error: 'each org needs a name' }, { status: 400 })
      const orgType = normalizeOrgType(org.type)
      const campaign = normalizeCampaignCode(org.campaign)
      if (!campaign) {
        return NextResponse.json({ ok: false, error: `campaign slug required for ${name}` }, { status: 400 })
      }
      let code: string
      try {
        code = codeForOrg(orgType, name, org.code)
      } catch {
        return NextResponse.json({ ok: false, error: `invalid code for ${name}` }, { status: 400 })
      }
      const path = (org.path || '/leagues').trim().slice(0, 200)
      const safePath = path.startsWith('/') ? path : `/${path}`
      const email = (org.email || '').trim().toLowerCase().slice(0, 160)
      if (email && (email.includes(' ') || !email.includes('@'))) {
        return NextResponse.json({ ok: false, error: `email looks wrong for ${name}` }, { status: 400 })
      }
      let storedPath = '/leagues'
      try {
        const draft = new URL(safePath, 'https://www.modern-day-coach.com')
        draft.searchParams.delete('o')
        draft.searchParams.delete('c')
        storedPath = `${draft.pathname}${draft.search}`.slice(0, 200)
      } catch {
        storedPath = '/leagues'
      }
      const url = orgOutreachUrl(code, campaign, storedPath)
      if (email && url.toLowerCase().includes(email)) {
        return NextResponse.json({ ok: false, error: 'refusing to put an email in the link' }, { status: 400 })
      }
      const batch = (org.batch_date || '').trim()
      const batchDate = /^\d{4}-\d{2}-\d{2}$/.test(batch) ? batch : null
      rows.push({
        workspace_id: workspaceId,
        code,
        name,
        org_type: orgType,
        email: email || null,
        batch_date: batchDate,
        campaign,
        path: storedPath,
      })
      links.push({ code, name, type: orgType, email: email || null, campaign, url })
      if (org.step || org.sent_at) {
        const parsed = parseSend({
          org_code: code,
          campaign,
          step: org.step,
          sent_at: org.sent_at,
          sender: org.sender,
          link_tracked: true,
          landing_path: storedPath,
        })
        if ('error' in parsed) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 })
        sends.push(parsed.row)
      }
    }

    const admin = createSupabaseAdminClient()
    // A code that is already registered keeps its first name, batch and campaign;
    // a later email to the same org is a new send, not a new org.
    const { data: added, error } = await admin
      .from('attribution_orgs')
      .upsert(rows, { onConflict: 'workspace_id,code', ignoreDuplicates: true })
      .select('code')
    if (error) {
      if (missingOrgsTable(error.message)) {
        return NextResponse.json(
          {
            ok: false,
            migrationRequired: true,
            error: `Run ${ORGS_MIGRATION} in the SupaOrganized Supabase SQL editor`,
            links,
          },
          { status: 503 }
        )
      }
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    }
    const addedCodes = new Set((added || []).map((r) => String(r.code)))

    let sendsRecorded = 0
    let sendsWarning: string | undefined
    if (sends.length) {
      const result = await admin
        .from('attribution_sends')
        .upsert(
          sends.map((row) => ({ ...row, workspace_id: workspaceId, source: 'mint' })),
          { onConflict: 'workspace_id,org_code,campaign,step', ignoreDuplicates: true }
        )
        .select('org_code')
      if (result.error) {
        sendsWarning = missingSendsTable(result.error.message)
          ? 'Orgs saved, but the send log table is missing: run supabase/migrations/20261205120000_outreach_sends.sql'
          : `Orgs saved, but the sends were not logged: ${result.error.message}`
      } else {
        sendsRecorded = (result.data || []).length
      }
    }
    return NextResponse.json(
      {
        ok: !sendsWarning,
        added: addedCodes.size,
        alreadyRegistered: rows.length - addedCodes.size,
        sendsRecorded,
        ...(sendsWarning ? { error: sendsWarning } : {}),
        links,
      },
      { status: sendsWarning ? 207 : 200 }
    )
  } catch (err) {
    if (err instanceof AttributionAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status })
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'error' },
      { status: 500 }
    )
  }
}
