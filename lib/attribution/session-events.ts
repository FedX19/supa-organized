import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Loads events in small, targeted queries instead of every row in the window,
 * then the full history of just the sessions involved so each visitor can be
 * judged on everything they did.
 */
export const EVENT_COLUMNS = 'id, created_at, property, event_type, path, session_id, landing_url, campaign, is_bot, meta'

/** Any awaitable Supabase query. Kept loose on purpose: the builder's generics are too deep to name. */
type Query = PromiseLike<{ data: unknown; error: { message: string } | null }>

export async function pageAll<T>(build: (from: number, to: number) => Query, cap = 20_000): Promise<{ rows: T[]; capped: boolean }> {
  const rows: T[] = []
  for (let offset = 0; offset < cap; offset += 1000) {
    const page = await build(offset, offset + 999)
    if (page.error) throw new Error(page.error.message)
    const data = (page.data || []) as T[]
    rows.push(...data)
    if (data.length < 1000) return { rows, capped: false }
  }
  return { rows, capped: true }
}

/** Every event of these sessions, at any time. */
export async function loadSessionHistory<T extends { id: string }>(
  admin: SupabaseClient,
  workspaceId: string,
  sessionIds: string[]
): Promise<T[]> {
  const out: T[] = []
  const ids = Array.from(new Set(sessionIds.filter(Boolean)))
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150))
  // A few chunks at a time: quick, without flooding the database.
  for (let i = 0; i < chunks.length; i += 4) {
    const results = await Promise.all(
      chunks.slice(i, i + 4).map((chunk) =>
        pageAll<T>((from, to) =>
          admin
            .from('attribution_events')
            .select(EVENT_COLUMNS)
            .eq('workspace_id', workspaceId)
            .in('session_id', chunk)
            .order('created_at', { ascending: true })
            .range(from, to)
        )
      )
    )
    for (const r of results) out.push(...r.rows)
  }
  return out
}

export function dedupeById<T extends { id: string }>(...lists: T[][]): T[] {
  const seen = new Map<string, T>()
  for (const list of lists) for (const row of list) if (!seen.has(row.id)) seen.set(row.id, row)
  return Array.from(seen.values()).sort((a, b) => ((a as unknown as { created_at: string }).created_at < (b as unknown as { created_at: string }).created_at ? -1 : 1))
}
