import { NextRequest, NextResponse } from 'next/server'
import { parseDateParam, workspaceForAgentOrUser } from '@/lib/attribution/agent-auth'
import { AttributionAuthError } from '@/lib/attribution/auth'
import { advanceStatus, parseReply, replyKindToStatus, type ReplyRow } from '@/lib/attribution/send-status'
import { createSupabaseAdminClient } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MIGRATION = 'supabase/migrations/20261207120000_outreach_replies.sql'
const COLUMNS = 'org_code, campaign, in_reply_to_step, received_at, kind, from_domain, subject, gmail_message_id, notes, source, created_at'

function missingTable(message: string): boolean {
  return /attribution_replies/i.test(message) && /does not exist|schema cache|could not find/i.test(message)
}

function fail(err: unknown) {
  if (err instanceof AttributionAuthError) {
    return NextResponse.json({ ok: false, error: err.message }, { status: err.status })
  }
  return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'error' }, { status: 500 })
}

type Admin = ReturnType<typeof createSupabaseAdminClient>

/**
 * Moves the matching send forward: the org's latest send at or before the
 * reply (same campaign / step when the reply names them). Never moves back.
 */
async function advanceMatchingSend(admin: Admin, workspaceId: string, reply: ReplyRow): Promise<'updated' | 'unchanged' | 'no_send'> {
  let q = admin
    .from('attribution_sends')
    .select('id, status, sent_at')
    .eq('workspace_id', workspaceId)
    .eq('org_code', reply.org_code)
    .lte('sent_at', reply.received_at)
    .order('sent_at', { ascending: false })
    .limit(1)
  if (reply.campaign !== null) q = q.eq('campaign', reply.campaign)
  if (reply.in_reply_to_step) q = q.eq('step', reply.in_reply_to_step)
  const { data, error } = await q
  if (error || !data?.length) return 'no_send'
  const send = data[0] as { id: string; status: string | null }
  const next = advanceStatus(send.status, replyKindToStatus(reply.kind))
  if (!next.changed) return 'unchanged'
  let upd = await admin.from('attribution_sends').update({ status: next.status, status_at: reply.received_at }).eq('id', send.id)
  if (upd.error && /status_at/i.test(upd.error.message)) {
    upd = await admin.from('attribution_sends').update({ status: next.status }).eq('id', send.id)
  }
  return upd.error ? 'unchanged' : 'updated'
}

/**
 * Log inbound emails that answer outreach. Same auth as /api/attribution/sends.
 * The Gmail message id makes it safe to repeat: the same email is stored once.
 * Only the sender's domain is kept (pass `from` or `from_domain`).
 *
 * Body: { replies: [{ gmail_message_id, org_code, kind: human|auto_reply|bounce|opt_out,
 *                     received_at?, campaign?, in_reply_to_step?, from?|from_domain?,
 *                     subject?, notes? }] }
 * Each newly stored reply also moves its send's status forward.
 */
export async function POST(request: NextRequest) {
  try {
    const workspaceId = await workspaceForAgentOrUser(request)
    let body: { replies?: Array<Record<string, unknown>> }
    try {
      body = (await request.json()) as { replies?: Array<Record<string, unknown>> }
    } catch {
      return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 })
    }
    const incoming = Array.isArray(body.replies) ? body.replies.slice(0, 200) : []
    if (!incoming.length) return NextResponse.json({ ok: false, error: 'replies required' }, { status: 400 })

    const rows: ReplyRow[] = []
    for (const item of incoming) {
      const parsed = parseReply(item)
      if ('error' in parsed) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 })
      rows.push(parsed.row)
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('attribution_replies')
      .upsert(
        rows.map((r) => ({ ...r, workspace_id: workspaceId, source: 'api' })),
        { onConflict: 'workspace_id,gmail_message_id', ignoreDuplicates: true }
      )
      .select('gmail_message_id')
    if (error) {
      if (missingTable(error.message)) {
        return NextResponse.json(
          { ok: false, migrationRequired: true, error: `Run ${MIGRATION} in the SupaOrganized SQL editor first` },
          { status: 503 }
        )
      }
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    }
    const stored = new Set((data || []).map((r) => String(r.gmail_message_id)))
    let sendsUpdated = 0
    const noSend: string[] = []
    for (const row of rows) {
      if (!stored.has(row.gmail_message_id)) continue
      const result = await advanceMatchingSend(admin, workspaceId, row)
      if (result === 'updated') sendsUpdated += 1
      if (result === 'no_send') noSend.push(row.org_code)
    }
    return NextResponse.json({
      ok: true,
      received: rows.length,
      recorded: stored.size,
      alreadyLogged: rows.length - stored.size,
      sendsUpdated,
      ...(noSend.length ? { noMatchingSend: noSend } : {}),
    })
  } catch (err) {
    return fail(err)
  }
}

/**
 * Read the reply log. Filters, all optional: ?org_code= ?campaign= ?kind=
 * ?since= ?until= ?limit= (default 500, max 5000). Newest first.
 */
export async function GET(request: NextRequest) {
  try {
    const workspaceId = await workspaceForAgentOrUser(request)
    const q = request.nextUrl.searchParams
    const limit = Math.min(Math.max(Number(q.get('limit')) || 500, 1), 5000)
    const admin = createSupabaseAdminClient()
    let query = admin
      .from('attribution_replies')
      .select(COLUMNS)
      .eq('workspace_id', workspaceId)
      .order('received_at', { ascending: false })
      .limit(limit)
    const org = q.get('org_code')
    if (org) query = query.eq('org_code', org.trim().toLowerCase())
    const campaign = q.get('campaign')
    if (campaign) query = query.eq('campaign', campaign.trim().toLowerCase())
    const kind = q.get('kind')
    if (kind) query = query.eq('kind', kind.trim().toLowerCase())
    const since = parseDateParam(q.get('since'))
    if (since) query = query.gte('received_at', since)
    const until = parseDateParam(q.get('until'))
    if (until) query = query.lt('received_at', until)
    const { data, error } = await query
    if (error) {
      if (missingTable(error.message)) {
        return NextResponse.json({ ok: false, migrationRequired: true, error: `Run ${MIGRATION} first` }, { status: 503 })
      }
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    }
    return NextResponse.json(
      { ok: true, count: (data || []).length, replies: data || [] },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err) {
    return fail(err)
  }
}
