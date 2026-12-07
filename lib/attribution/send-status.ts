/**
 * What came back from an outreach email. A status only moves forward, so an
 * auto-reply that arrives after a real reply never hides the reply:
 *   none < auto_reply < bounced < replied < opted_out
 */
export const SEND_STATUS_ORDER = ['auto_reply', 'bounced', 'replied', 'opted_out'] as const
export type SendStatusValue = (typeof SEND_STATUS_ORDER)[number]

export function normalizeStatus(value: unknown): SendStatusValue | null {
  const s = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  if (s === 'optout' || s === 'unsubscribed') return 'opted_out'
  if (s === 'autoreply' || s === 'out_of_office') return 'auto_reply'
  if (s === 'bounce') return 'bounced'
  if (s === 'reply' || s === 'human') return 'replied'
  return (SEND_STATUS_ORDER as readonly string[]).includes(s) ? (s as SendStatusValue) : null
}

const rank = (s: string | null | undefined) => (s ? SEND_STATUS_ORDER.indexOf(s as SendStatusValue) + 1 : 0)

/** The status to keep: the incoming one only if it is further along. */
export function advanceStatus(current: string | null | undefined, incoming: SendStatusValue): {
  status: string | null
  changed: boolean
} {
  if (rank(incoming) > rank(current)) return { status: incoming, changed: true }
  return { status: current ?? null, changed: false }
}

export const REPLY_KINDS = ['human', 'auto_reply', 'bounce', 'opt_out'] as const
export type ReplyKind = (typeof REPLY_KINDS)[number]

export function replyKindToStatus(kind: ReplyKind): SendStatusValue {
  if (kind === 'human') return 'replied'
  if (kind === 'auto_reply') return 'auto_reply'
  if (kind === 'bounce') return 'bounced'
  return 'opted_out'
}

export interface ReplyRow {
  gmail_message_id: string
  org_code: string
  campaign: string | null
  in_reply_to_step: string | null
  received_at: string
  kind: ReplyKind
  from_domain: string | null
  subject: string | null
  notes: string | null
}

const CODE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Only the domain is kept, never the address: "Jane <jane@csll.org>" → "csll.org". */
export function domainOf(value: unknown): string | null {
  const raw = str(value, 320).toLowerCase()
  if (!raw) return null
  const at = raw.lastIndexOf('@')
  const domain = (at >= 0 ? raw.slice(at + 1) : raw).replace(/[>\s].*$/, '')
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) ? domain.slice(0, 120) : null
}

export function parseReply(input: Record<string, unknown>, now = new Date()): { row: ReplyRow } | { error: string } {
  const id = str(input.gmail_message_id, 200)
  if (!id) return { error: 'gmail_message_id is required' }
  const code = str(input.org_code, 41).toLowerCase()
  if (!CODE_RE.test(code)) return { error: `org_code looks wrong: "${code}"` }
  const kindRaw = str(input.kind, 20).toLowerCase().replace(/[\s-]+/g, '_')
  const kind = (kindRaw === 'reply' ? 'human' : kindRaw === 'bounced' ? 'bounce' : kindRaw === 'opted_out' ? 'opt_out' : kindRaw) as ReplyKind
  if (!(REPLY_KINDS as readonly string[]).includes(kind)) return { error: `kind must be one of ${REPLY_KINDS.join(', ')}` }
  let receivedAt = now.toISOString()
  if (input.received_at) {
    const t = new Date(String(input.received_at))
    if (Number.isNaN(t.getTime())) return { error: `received_at is not a date for ${code}` }
    if (t.getTime() > now.getTime() + 24 * 3600_000) return { error: `received_at is in the future for ${code}` }
    receivedAt = t.toISOString()
  }
  const campaign = str(input.campaign, 81).toLowerCase()
  return {
    row: {
      gmail_message_id: id,
      org_code: code,
      campaign: campaign || null,
      in_reply_to_step: str(input.in_reply_to_step, 40) || null,
      received_at: receivedAt,
      kind,
      from_domain: domainOf(input.from_domain ?? input.from),
      subject: str(input.subject, 200) || null,
      notes: str(input.notes, 500) || null,
    },
  }
}
