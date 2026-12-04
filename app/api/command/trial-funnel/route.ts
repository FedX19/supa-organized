import { NextRequest, NextResponse } from 'next/server'
import { AttributionAuthError, requireAttributionAccess } from '@/lib/attribution/auth'
import { countTrialFunnel, type TrialFunnelEvent } from '@/lib/command/trial-funnel'
import { createSupabaseAdminClient } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * The website half of the free league trial funnel: how many real visitors
 * saw the leagues page, tapped the trial button, opened the form, signed up
 * and confirmed their email. Bots are never counted. The other half (who
 * they are and what they used) comes from UniteHQ in /api/command/overview.
 */
export async function GET(request: NextRequest) {
  try {
    const { workspaceId } = await requireAttributionAccess(request)
    const days = Math.min(Math.max(Number(request.nextUrl.searchParams.get('days') ?? 30), 1), 365)
    const since = new Date(Date.now() - days * 864e5).toISOString()
    const admin = createSupabaseAdminClient()
    const events: TrialFunnelEvent[] = []
    for (let offset = 0; offset < 20_000; offset += 1000) {
      const page = await admin
        .from('attribution_events')
        .select('created_at, property, event_type, path, session_id, meta')
        .eq('workspace_id', workspaceId)
        .eq('is_bot', false)
        .gte('created_at', since)
        .in('event_type', ['page_view', 'cta_click', 'form_start', 'form_submit', 'trial_requested', 'trial_activated'])
        .order('created_at', { ascending: false })
        .range(offset, offset + 999)
      if (page.error) throw new Error(page.error.message)
      const rows = (page.data || []) as TrialFunnelEvent[]
      events.push(...rows)
      if (rows.length < 1000) break
    }
    return NextResponse.json({ ok: true, days, ...countTrialFunnel(events) })
  } catch (err) {
    const status = err instanceof AttributionAuthError ? err.status : 500
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : 'error' }, { status })
  }
}
