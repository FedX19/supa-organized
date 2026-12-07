import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Every outreach email sent to an org: one org row, many sends. Needs
 * supabase/migrations/20261205120000_outreach_sends.sql; until that runs,
 * everything that reads sends carries on without them.
 */
export interface SendRecord {
  org_code: string
  /** The ?c= on the link. Empty = a plain link with no code. */
  campaign: string | null
  step: string
  sent_at: string
  sender: string | null
  link_tracked: boolean
  landing_path: string | null
  status?: string | null
}

export const SEND_COLUMNS = 'org_code, campaign, step, sent_at, sender, link_tracked, landing_path, status'

// Same values as send-status.ts (kept literal so the tests run without a build step).
export const SEND_STATUSES = ['auto_reply', 'bounced', 'replied', 'opted_out'] as const
export type SendStatus = (typeof SEND_STATUSES)[number]

export function missingSendsTable(message: string): boolean {
  return /attribution_sends/i.test(message) && /does not exist|schema cache|could not find/i.test(message)
}

export async function loadSends(
  admin: SupabaseClient,
  workspaceId: string
): Promise<{ sends: SendRecord[]; migrationRequired: boolean }> {
  const sends: SendRecord[] = []
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const page = await admin
      .from('attribution_sends')
      .select(SEND_COLUMNS)
      .eq('workspace_id', workspaceId)
      .order('sent_at', { ascending: true })
      .range(offset, offset + 999)
    if (page.error) {
      if (missingSendsTable(page.error.message)) return { sends: [], migrationRequired: true }
      throw new Error(page.error.message)
    }
    const rows = (page.data || []) as SendRecord[]
    sends.push(...rows)
    if (rows.length < 1000) break
  }
  return { sends, migrationRequired: false }
}

const CODE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/
const CAMPAIGN_RE = /^[a-z0-9][a-z0-9-]{0,80}$/

export interface SendInput {
  org_code?: unknown
  campaign?: unknown
  step?: unknown
  sent_at?: unknown
  sender?: unknown
  link_tracked?: unknown
  landing_path?: unknown
  status?: unknown
  notes?: unknown
}

export interface SendRow {
  org_code: string
  campaign: string
  step: string
  sent_at: string
  sender: string | null
  link_tracked: boolean
  landing_path: string | null
  status: SendStatus | null
  notes: string | null
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * Checks one send. A missing campaign means a plain link with no code, so it is
 * stored as untracked. Returns an error message instead of throwing.
 */
export function parseSend(input: SendInput, now = new Date()): { row: SendRow } | { error: string } {
  const code = str(input.org_code, 41).toLowerCase()
  if (!CODE_RE.test(code)) return { error: `org_code looks wrong: "${code}"` }
  const campaign = str(input.campaign, 81).toLowerCase()
  if (campaign && !CAMPAIGN_RE.test(campaign)) return { error: `campaign looks wrong for ${code}` }
  const step = str(input.step, 40) || 'E1'
  let sentAt = now.toISOString()
  if (input.sent_at !== undefined && input.sent_at !== null && input.sent_at !== '') {
    const t = new Date(String(input.sent_at))
    if (Number.isNaN(t.getTime())) return { error: `sent_at is not a date for ${code}` }
    if (t.getTime() > now.getTime() + 24 * 3600_000) return { error: `sent_at is in the future for ${code}` }
    sentAt = t.toISOString()
  }
  const statusRaw = str(input.status, 20).toLowerCase().replace(/[\s-]+/g, '_')
  const status = (SEND_STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as SendStatus) : null
  if (statusRaw && !status) return { error: `status must be one of ${SEND_STATUSES.join(', ')}` }
  const path = str(input.landing_path, 200)
  const tracked = typeof input.link_tracked === 'boolean' ? input.link_tracked : Boolean(campaign)
  return {
    row: {
      org_code: code,
      campaign,
      step,
      sent_at: sentAt,
      sender: str(input.sender, 160).toLowerCase() || null,
      link_tracked: tracked && Boolean(campaign),
      landing_path: path ? (path.startsWith('/') ? path : `/${path}`) : null,
      status,
      notes: str(input.notes, 500) || null,
    },
  }
}

export interface SendLine {
  step: string
  campaign: string
  sent_at: string
  tracked: boolean
  status: string | null
}

export interface OrgSendSummary {
  /** Every email to this org, oldest first. */
  list: SendLine[]
  count: number
  untracked: number
  first_sent: string | null
  last_sent: string | null
  steps: string[]
  status: string | null
}

/** Per-org roll-up of the send log, oldest first. */
export function summarizeSends(sends: SendRecord[]): Map<string, OrgSendSummary> {
  const out = new Map<string, OrgSendSummary>()
  const sorted = [...sends].sort((a, b) => (a.sent_at < b.sent_at ? -1 : 1))
  for (const s of sorted) {
    const row = out.get(s.org_code) || { list: [], count: 0, untracked: 0, first_sent: null, last_sent: null, steps: [], status: null }
    row.list.push({ step: s.step, campaign: s.campaign || '', sent_at: s.sent_at, tracked: s.link_tracked, status: s.status ?? null })
    row.count += 1
    if (!s.link_tracked) row.untracked += 1
    row.first_sent = row.first_sent || s.sent_at
    row.last_sent = s.sent_at
    if (!row.steps.includes(s.step)) row.steps.push(s.step)
    // Keep the furthest-along answer across this org's emails.
    if (s.status && SEND_STATUSES.indexOf(s.status as SendStatus) > SEND_STATUSES.indexOf((row.status ?? '') as SendStatus)) {
      row.status = s.status
    }
    out.set(s.org_code, row)
  }
  return out
}
