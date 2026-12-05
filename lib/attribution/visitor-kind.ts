/**
 * Who a website visit really was. One verdict per tab session, worked out from
 * every event in that session, so it never changes with the date range.
 *
 * Rules, first match wins:
 *   internal  the device is flagged as ours (?mdc_internal=1 → meta.actor "internal")
 *   agent     our own agents' previews (?mdc_agent=1 → meta.actor "agent")
 *   test      the visit used an outreach code that starts with "test"
 *   bot       every hit was classified as a bot when it arrived
 *             (scanner if the class was an email security scanner or link preview)
 *   scanner   (suspected) the first hit landed within 2 minutes of that league's
 *             email being sent and the visitor never did anything — the pattern of
 *             corporate link scanners that open every link on delivery
 *   human     everyone else: "confirmed" once they clicked, filled a form, sent an
 *             engaged beacon or viewed two pages; a lone page view stays "unconfirmed"
 *
 * Pure and dependency-free, so it is unit tested and reused by every page.
 */

export type VisitorKind = 'human' | 'test' | 'internal' | 'agent' | 'scanner' | 'bot'
export type VisitorConfidence = 'confirmed' | 'unconfirmed'

/** What the dashboard filters on. "real" = confirmed human. */
export type VisitorBucket = 'real' | 'unconfirmed' | 'test' | 'internal' | 'agent' | 'scanner' | 'bot'

export const VISITOR_BUCKETS: { key: VisitorBucket; label: string; hint: string }[] = [
  { key: 'real', label: 'Real', hint: 'Clicked, filled a form, or viewed two pages' },
  { key: 'unconfirmed', label: 'Unconfirmed', hint: 'One page view and nothing else — could be a person or a scanner' },
  { key: 'test', label: 'Test', hint: 'Used a test outreach code' },
  { key: 'internal', label: 'Internal', hint: 'A device flagged as ours with ?mdc_internal=1' },
  { key: 'agent', label: 'Agent', hint: 'Our agents checking links (?mdc_agent=1)' },
  { key: 'scanner', label: 'Scanners', hint: 'Email security scanners and link previews' },
  { key: 'bot', label: 'Bots', hint: 'Crawlers, scripts and headless browsers' },
]

export const DEFAULT_BUCKETS: VisitorBucket[] = ['real']

export interface VisitEvent {
  created_at: string
  property?: string | null
  event_type?: string | null
  path?: string | null
  session_id?: string | null
  landing_url?: string | null
  campaign?: string | null
  is_bot?: boolean | null
  meta?: Record<string, unknown> | null
}

export interface SendTime {
  org_code: string
  sent_at: string
}

export interface SessionVerdict {
  kind: VisitorKind
  confidence: VisitorConfidence
  bucket: VisitorBucket
  reason: string
  orgCode: string | null
  firstAt: string
}

export interface ClassifyContext {
  sends?: SendTime[]
  testOrgPrefixes?: string[]
  /** How soon after a send a silent first hit counts as a scanner. Default 120 s. */
  scannerWindowSec?: number
}

const CODE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/
const ENGAGED_TYPES = new Set([
  'cta_click',
  'cta_to_unite',
  'form_start',
  'form_submit',
  'trial_requested',
  'trial_activated',
  'engaged',
  'checkout_started',
  'purchase_completed',
])
const SCANNER_CLASSES = new Set(['security_scanner', 'preview', 'prefetch'])

const text = (value: unknown) => (typeof value === 'string' ? value : '')

function param(url: string | null | undefined, name: string): string | null {
  if (!url) return null
  try {
    return new URL(url).searchParams.get(name)
  } catch {
    const m = url.match(new RegExp(`[?&]${name}=([^&#]*)`))
    return m ? decodeURIComponent(m[1]) : null
  }
}

export function orgCodeOf(ev: VisitEvent): string | null {
  const raw = text(ev.meta?.org_code) || param(ev.landing_url, 'o') || param(ev.landing_url, 'org') || ''
  const code = raw.trim().toLowerCase()
  return CODE_RE.test(code) ? code : null
}

export function sessionKey(ev: VisitEvent, index: number): string {
  return ev.session_id || `anon-${ev.created_at}-${index}`
}

const bucketOf = (kind: VisitorKind, confidence: VisitorConfidence): VisitorBucket =>
  kind === 'human' ? (confidence === 'confirmed' ? 'real' : 'unconfirmed') : kind

export function classifySession(events: VisitEvent[], ctx: ClassifyContext = {}): SessionVerdict {
  const sorted = [...events].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
  const firstAt = sorted[0]?.created_at ?? new Date(0).toISOString()
  const orgCode = sorted.map(orgCodeOf).find(Boolean) ?? null
  const verdict = (kind: VisitorKind, confidence: VisitorConfidence, reason: string): SessionVerdict => ({
    kind,
    confidence,
    bucket: bucketOf(kind, confidence),
    reason,
    orgCode,
    firstAt,
  })

  const actor = (ev: VisitEvent) => text(ev.meta?.actor).toLowerCase()
  const uaClass = (ev: VisitEvent) => text(ev.meta?.ua_class).toLowerCase()
  const flagged = (ev: VisitEvent, name: string) =>
    param(ev.landing_url, name) === '1' || text(ev.campaign).toLowerCase() === name

  if (sorted.some((ev) => actor(ev) === 'internal' || ev.meta?.internal === true || flagged(ev, 'mdc_internal'))) {
    return verdict('internal', 'confirmed', 'Device flagged as ours')
  }
  if (sorted.some((ev) => actor(ev) === 'agent' || uaClass(ev) === 'agent' || flagged(ev, 'mdc_agent'))) {
    return verdict('agent', 'confirmed', 'Agent preview link')
  }
  const prefixes = ctx.testOrgPrefixes ?? ['test']
  if (orgCode && prefixes.some((p) => orgCode.startsWith(p))) {
    return verdict('test', 'confirmed', `Test code ${orgCode}`)
  }

  const human = sorted.filter((ev) => ev.is_bot !== true)
  if (human.length === 0 && sorted.length > 0) {
    const scanner = sorted.some((ev) => SCANNER_CLASSES.has(uaClass(ev)))
    return verdict(scanner ? 'scanner' : 'bot', 'confirmed', scanner ? 'Email scanner or link preview' : 'Bot or script')
  }

  const types = human.map((ev) => (ev.event_type || 'page_view').toLowerCase())
  const pageViews = human.filter((ev, i) => types[i] === 'page_view')
  const distinctPages = new Set(pageViews.map((ev) => (ev.path || '/').toLowerCase())).size
  const span =
    pageViews.length > 1
      ? (Date.parse(pageViews[pageViews.length - 1].created_at) - Date.parse(pageViews[0].created_at)) / 1000
      : 0
  const engaged = types.some((t) => ENGAGED_TYPES.has(t)) || distinctPages >= 2 || (pageViews.length >= 2 && span >= 5)
  if (engaged) return verdict('human', 'confirmed', 'Interacted with the page')

  const windowSec = ctx.scannerWindowSec ?? 120
  if (orgCode && ctx.sends?.length) {
    const first = Date.parse(firstAt)
    const near = ctx.sends.some((send) => {
      if (send.org_code !== orgCode) return false
      const gap = (first - Date.parse(send.sent_at)) / 1000
      return gap >= 0 && gap <= windowSec
    })
    if (near) return verdict('scanner', 'unconfirmed', `Opened within ${Math.round(windowSec / 60)} min of the email and did nothing`)
  }
  return verdict('human', 'unconfirmed', 'One page view, no interaction')
}

/** One verdict per session. */
export function classifySessions(events: VisitEvent[], ctx: ClassifyContext = {}): Map<string, SessionVerdict> {
  const groups = new Map<string, VisitEvent[]>()
  events.forEach((ev, i) => {
    const key = sessionKey(ev, i)
    const list = groups.get(key)
    if (list) list.push(ev)
    else groups.set(key, [ev])
  })
  const out = new Map<string, SessionVerdict>()
  groups.forEach((list, key) => out.set(key, classifySession(list, ctx)))
  return out
}

export function emptyBucketCounts(): Record<VisitorBucket, number> {
  return { real: 0, unconfirmed: 0, test: 0, internal: 0, agent: 0, scanner: 0, bot: 0 }
}

/** Reads ?kinds=real,unconfirmed. Unknown names are ignored; empty means the default. */
export function parseBuckets(raw: string | null | undefined): VisitorBucket[] {
  const known = new Set(VISITOR_BUCKETS.map((b) => b.key))
  const picked = (raw ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is VisitorBucket => known.has(s as VisitorBucket))
  return picked.length ? Array.from(new Set(picked)) : DEFAULT_BUCKETS
}

/** "412 visits: 9 real, 38 internal, 21 agent, 344 bots" */
export function describeBuckets(counts: Record<VisitorBucket, number>, noun = 'visits'): string {
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const parts = VISITOR_BUCKETS.filter((b) => counts[b.key] > 0).map((b) => `${counts[b.key]} ${b.label.toLowerCase()}`)
  return `${total} ${noun}${parts.length ? `: ${parts.join(', ')}` : ''}`
}
