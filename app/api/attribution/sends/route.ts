import { NextRequest, NextResponse } from 'next/server'
import { AttributionAuthError, requireAttributionAccess } from '@/lib/attribution/auth'
import { forwardSecretMatches } from '@/lib/attribution/forward-secret'
import { normalizeOrgType } from '@/lib/attribution/orgs'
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

async function workspaceFor(request: NextRequest): Promise<string> {
  if (forwardSecretMatches(request.headers.get('x-mdc-forward-secret'))) {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin.from('attribution_workspaces').select('id').eq('slug', 'mdc').maybeSingle()
    if (error || !data?.id) throw new AttributionAuthError('Attribution workspace not configured', 503)
    return data.id as string
  }
  const access = await requireAttributionAccess(request)
  return access.workspaceId
}

export async function POST(request: NextRequest) {
  try {
    const workspaceId = await workspaceFor(request)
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
