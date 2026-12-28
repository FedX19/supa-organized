import { NextRequest, NextResponse } from 'next/server'
import { AttributionAuthError, requireAttributionAccess } from '@/lib/attribution/auth'
import { readNote } from '@/lib/command/growth-notes'
import { createSupabaseAdminClient } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLUMNS = 'id, title, kind, campaign, happened_at'
type Row = { id: string; title: string; kind: string; campaign: string | null; happened_at: string }
const shape = (r: Row) => ({ id: r.id, title: r.title, kind: r.kind, campaign: r.campaign, happenedAt: r.happened_at })
const missing = (code?: string) => code === '42P01' || code === 'PGRST205'

function fail(error: unknown) {
  if (error instanceof AttributionAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status })
  console.error('[growth-notes]', error instanceof Error ? error.message : 'failed')
  return NextResponse.json({ ok: false, error: 'Could not reach the notes. Try again.' }, { status: 500 })
}

/** Things we did to grow, kept in Press Box's own database. */
export async function GET(request: NextRequest) {
  try {
    const { workspaceId } = await requireAttributionAccess(request)
    const { data, error } = await createSupabaseAdminClient().from('growth_notes').select(COLUMNS)
      .eq('workspace_id', workspaceId).order('happened_at', { ascending: false }).limit(500)
    if (error) {
      if (missing(error.code)) return NextResponse.json({ ok: true, ready: false, notes: [] })
      throw new Error(error.message)
    }
    return NextResponse.json({ ok: true, ready: true, notes: (data as Row[]).map(shape) })
  } catch (error) { return fail(error) }
}

export async function POST(request: NextRequest) {
  try {
    const { workspaceId } = await requireAttributionAccess(request)
    const read = readNote(await request.json().catch(() => null))
    if ('error' in read) return NextResponse.json({ ok: false, error: read.error }, { status: 400 })
    const { title, kind, campaign, happenedAt } = read.note
    const { data, error } = await createSupabaseAdminClient().from('growth_notes')
      .insert({ workspace_id: workspaceId, title, kind, campaign, happened_at: happenedAt }).select(COLUMNS).single()
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, note: shape(data as Row) }, { status: 201 })
  } catch (error) { return fail(error) }
}

export async function DELETE(request: NextRequest) {
  try {
    const { workspaceId } = await requireAttributionAccess(request)
    const id = request.nextUrl.searchParams.get('id') ?? ''
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, error: 'Unknown note' }, { status: 400 })
    const { error } = await createSupabaseAdminClient().from('growth_notes').delete().eq('workspace_id', workspaceId).eq('id', id)
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true })
  } catch (error) { return fail(error) }
}
