import type { NextRequest } from 'next/server'
import { AttributionAuthError, requireAttributionAccess } from '@/lib/attribution/auth'
import { forwardSecretMatches } from '@/lib/attribution/forward-secret'
import { createSupabaseAdminClient } from '@/lib/supabase'

/**
 * The MDC workspace for a caller that is either the outreach agent (header
 * x-mdc-forward-secret) or a signed-in Press Box user. Used by the outreach
 * routes only: sends, replies and org-events.
 */
export async function workspaceForAgentOrUser(request: NextRequest): Promise<string> {
  if (forwardSecretMatches(request.headers.get('x-mdc-forward-secret'))) {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin.from('attribution_workspaces').select('id').eq('slug', 'mdc').maybeSingle()
    if (error || !data?.id) throw new AttributionAuthError('Attribution workspace not configured', 503)
    return data.id as string
  }
  const access = await requireAttributionAccess(request)
  return access.workspaceId
}

export function parseDateParam(value: string | null): string | null {
  if (!value) return null
  const t = new Date(value)
  return Number.isNaN(t.getTime()) ? null : t.toISOString()
}
