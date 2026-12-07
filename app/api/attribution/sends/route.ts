import { NextRequest, NextResponse } from 'next/server'
import { workspaceForAgentOrUser, parseDateParam } from '@/lib/attribution/agent-auth'
import { AttributionAuthError } from '@/lib/attribution/auth'
import { advanceStatus, normalizeStatus } from '@/lib/attribution/send-status'
import { normalizeOrgType } from '@/lib/attribution/orgs'
import { buildCampaignReport } from '@/lib/attribution/campaigns'
import { missingSendsTable, parseSend, type SendInput, type SendRow } from '@/lib/attribution/sends'
import { createSupabaseAdminClient } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MIGRATION = 'supabase/migrations/20261205120000_outreach_sends.sql'

/**
 * Records outreach emails as they go out: one row per email, so Email 2 never
 * overwrites Email 1. An org that isn't in the registry yet is added (name and
 * type from the send); an org that is keeps everything it already has.
 *
 * Auth: x-mdc-forward-secret (scripts, the outreach agent) or a signed-in
 * Press Box user.
 *
 * Body: { sends: [{ org_code, name?, type?, email?, campaign?, step?, sent_at?,
 *                   sender?, link_tracked?, landing_path?, status?, notes? }] }
 */
type Body = {
  sends?: Array<SendInput & { name?: unknown; type?: unknown; email?: unknown }>
}


const READ_COLUMNS = 'org_code, campaign, step, sent_at, sender, link_tracked, landing_path, status, notes, source, created_at'
const READ_COLUMNS_WITH_STATUS_AT = `${READ_COLUMNS}, status_at`

function missingStatusAt(message: string): boolean {
  return /status_at/i.test(message) && /does not exist|schema cache|could not find/i.test(message)
}


/**
 * Read the send log back (same auth as POST). Filters, all optional:
 *   ?campaign=ll-2026-12-01-e2   ?step=E2 (visual v7)   ?org_code=ll-...
 *   ?since=2026-12-06   ?until=2026-12-07   ?limit=1000 (max 5000)
 * Returns { sends, batches }: batches roll the matching sends up by campaign
 * and step. Visits are not counted here; the Orgs page shows those.
 */
export async function GET(request: NextRequest) {
  try {
    const workspaceId = await workspaceForAgentOrUser(request)
    const q = request.nextUrl.searchParams
    const limit = Math.min(Math.max(Number(q.get('limit')) || 1000, 1), 5000)
    const admin = createSupabaseAdminClient()
    const campaign = q.get('campaign')
    const step = q.get('step')
    const org = q.get('org_code')
    const since = parseDateParam(q.get('since'))
    const until = parseDateParam(q.get('until'))
    const run = (columns: string) => {
      let query = admin
        .from('attribution_sends')
        .select(columns)
        .eq('workspace_id', workspaceId)
        .order('sent_at', { ascending: false })
        .limit(limit)
      if (campaign !== null) query = query.eq('campaign', campaign.trim().toLowerCase())
      if (step) query = query.eq('step', step.trim())
      if (org) query = query.eq('org_code', org.trim().toLowerCase())
      if (since) query = query.gte('sent_at', since)
      if (until) query = query.lt('sent_at', until)
      return query
    }
    let { data, error } = await run(READ_COLUMNS_WITH_STATUS_AT)
    if (error && missingStatusAt(error.message)) ({ data, error } = await run(READ_COLUMNS))
    if (error) {
      if (missingSendsTable(error.message)) {
        return NextResponse.json({ ok: false, migrationRequired: true, error: `Run ${MIGRATION} first` }, { status: 503 })
      }
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    }
    const sends = (data || []) as unknown as Array<{
      org_code: string
      campaign: string
      step: string
      sent_at: string
      sender: string | null
      link_tracked: boolean
      landing_path: string | null
      status: string | null
    }>
    const batches = buildCampaignReport(sends, []).map(
      ({ key: _key, visited: _v, clicked: _c, trials: _t, ...batch }) => batch
    )
    return NextResponse.json(
      { ok: true, count: sends.length, truncated: sends.length === limit, sends, batches },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err) {
    if (err instanceof AttributionAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status })
    }
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const workspaceId = await workspaceForAgentOrUser(request)
    let body: Body
    try {
      body = (await request.json()) as Body
    } catch {
      return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 })
    }
    const incoming = Array.isArray(body.sends) ? body.sends.slice(0, 500) : []
    if (!incoming.length) return NextResponse.json({ ok: false, error: 'sends required' }, { status: 400 })

    const rows: (SendRow & { workspace_id: string; source: string })[] = []
    const orgs: Record<string, unknown>[] = []
    for (const item of incoming) {
      const parsed = parseSend(item)
      if ('error' in parsed) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 })
      const row = parsed.row
      rows.push({ ...row, workspace_id: workspaceId, source: 'api' })

      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : ''
      const type = normalizeOrgType(item.type ?? (row.org_code.startsWith('ll-') ? 'little_league' : row.org_code.startsWith('tb-') ? 'travel' : 'other'))
      const email = typeof item.email === 'string' ? item.email.trim().toLowerCase().slice(0, 160) : ''
      orgs.push({
        workspace_id: workspaceId,
        code: row.org_code,
        name: name || row.org_code,
        org_type: type,
        email: email && email.includes('@') && !email.includes(' ') ? email : null,
        batch_date: row.sent_at.slice(0, 10),
        campaign: row.campaign || null,
        path: (row.landing_path || '/leagues').split('#')[0] || '/leagues',
      })
    }

    const admin = createSupabaseAdminClient()
    // New orgs only: an existing registry row is never overwritten.
    const orgResult = await admin
      .from('attribution_orgs')
      .upsert(orgs, { onConflict: 'workspace_id,code', ignoreDuplicates: true })
    if (orgResult.error) return NextResponse.json({ ok: false, error: orgResult.error.message }, { status: 500 })

    const sendResult = await admin
      .from('attribution_sends')
      .upsert(rows, { onConflict: 'workspace_id,org_code,campaign,step', ignoreDuplicates: true })
      .select('org_code')
    if (sendResult.error) {
      if (missingSendsTable(sendResult.error.message)) {
        return NextResponse.json(
          { ok: false, migrationRequired: true, error: `Run ${MIGRATION} in the SupaOrganized SQL editor first` },
          { status: 503 }
        )
      }
      return NextResponse.json({ ok: false, error: sendResult.error.message }, { status: 500 })
    }
    const recorded = (sendResult.data || []).length
    return NextResponse.json({ ok: true, received: rows.length, recorded, alreadyLogged: rows.length - recorded })
  } catch (err) {
    if (err instanceof AttributionAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status })
    }
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'error' }, { status: 500 })
  }
}

type StatusUpdate = { org_code?: unknown; campaign?: unknown; step?: unknown; status?: unknown; notes?: unknown; status_at?: unknown }

/**
 * Record what came back from a send that is already logged. Keyed on
 * (org_code, campaign, step); campaign "" is a plain-link email. A status only
 * moves forward (none < auto_reply < bounced < replied < opted_out), so this is
 * safe to repeat and an auto-reply never hides a real reply. notes, when given,
 * replace the old notes.
 *
 * Body: { updates: [{ org_code, campaign, step, status, notes?, status_at? }] }
 */
export async function PATCH(request: NextRequest) {
  try {
    const workspaceId = await workspaceForAgentOrUser(request)
    let body: { updates?: StatusUpdate[] }
    try {
      body = (await request.json()) as { updates?: StatusUpdate[] }
    } catch {
      return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 })
    }
    const updates = Array.isArray(body.updates) ? body.updates.slice(0, 200) : []
    if (!updates.length) return NextResponse.json({ ok: false, error: 'updates required' }, { status: 400 })

    const admin = createSupabaseAdminClient()
    const results: Array<{ org_code: string; campaign: string; step: string; result: string; status?: string | null }> = []
    let statusAtColumn = true
    for (const u of updates) {
      const org = typeof u.org_code === 'string' ? u.org_code.trim().toLowerCase() : ''
      const campaign = typeof u.campaign === 'string' ? u.campaign.trim().toLowerCase() : ''
      const step = typeof u.step === 'string' ? u.step.trim() : ''
      const status = normalizeStatus(u.status)
      if (!org || !step) return NextResponse.json({ ok: false, error: 'each update needs org_code and step' }, { status: 400 })
      if (!status) {
        return NextResponse.json({ ok: false, error: 'status must be auto_reply, bounced, replied or opted_out' }, { status: 400 })
      }
      let at = new Date().toISOString()
      if (u.status_at) {
        const t = new Date(String(u.status_at))
        if (Number.isNaN(t.getTime())) return NextResponse.json({ ok: false, error: `status_at is not a date for ${org}` }, { status: 400 })
        at = t.toISOString()
      }
      const notes = typeof u.notes === 'string' && u.notes.trim() ? u.notes.trim().slice(0, 500) : null

      const found = await admin
        .from('attribution_sends')
        .select('id, status')
        .eq('workspace_id', workspaceId)
        .eq('org_code', org)
        .eq('campaign', campaign)
        .eq('step', step)
        .maybeSingle()
      if (found.error) {
        if (missingSendsTable(found.error.message)) {
          return NextResponse.json({ ok: false, migrationRequired: true, error: `Run ${MIGRATION} first` }, { status: 503 })
        }
        return NextResponse.json({ ok: false, error: found.error.message }, { status: 500 })
      }
      if (!found.data) {
        results.push({ org_code: org, campaign, step, result: 'not_found' })
        continue
      }
      const next = advanceStatus(found.data.status as string | null, status)
      if (!next.changed && !notes) {
        results.push({ org_code: org, campaign, step, result: 'unchanged', status: next.status })
        continue
      }
      const patch: Record<string, unknown> = {}
      if (next.changed) patch.status = next.status
      if (notes) patch.notes = notes
      if (next.changed && statusAtColumn) patch.status_at = at
      let upd = await admin.from('attribution_sends').update(patch).eq('id', found.data.id)
      if (upd.error && missingStatusAt(upd.error.message)) {
        // Before the replies SQL has run there is no status_at column yet.
        statusAtColumn = false
        delete patch.status_at
        upd = await admin.from('attribution_sends').update(patch).eq('id', found.data.id)
      }
      if (upd.error) return NextResponse.json({ ok: false, error: upd.error.message }, { status: 500 })
      results.push({ org_code: org, campaign, step, result: next.changed ? 'updated' : 'notes_updated', status: next.status })
    }
    return NextResponse.json({
      ok: true,
      updated: results.filter((r) => r.result === 'updated').length,
      results,
      ...(statusAtColumn ? {} : { note: 'status_at not stored: run supabase/migrations/20261207120000_outreach_replies.sql' }),
    })
  } catch (err) {
    if (err instanceof AttributionAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status })
    }
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'error' }, { status: 500 })
  }
}
