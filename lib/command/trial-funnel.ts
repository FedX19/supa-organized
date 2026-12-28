/**
 * Counts the website steps of the free league trial funnel from tracked
 * events. Pure, so the rules are unit tested.
 *
 * Every count is "distinct sessions whose qualifying event is inside the
 * window", and a session's visitor type is decided from all of its events, not
 * just the ones in the window. So a longer window can only ever count more.
 */
import type { SessionVerdict, VisitorBucket } from '../attribution/visitor-kind'

export type TrialFunnelEvent = {
  created_at: string
  property: string | null
  event_type: string | null
  path: string | null
  session_id: string | null
  landing_url?: string | null
  campaign?: string | null
  is_bot?: boolean | null
  meta: Record<string, unknown> | null
}

export type TrialFunnelCounts = {
  /** Visitors who saw /leagues or landed from an emailed link (travel links land on the homepage). */
  sawLeaguesPage: number
  /** Of those, how many came with a league code (?o=) and how many without. */
  sawTracked: number
  sawUntracked: number
  /** Visitors who tapped a "Start Free League Trial" button. */
  clickedTrial: number
  /** Visitors who started typing in the signup form. */
  openedForm: number
  /** Signups received (the form was accepted). */
  signedUp: number
  /** Signups whose email was confirmed, so the trial started. */
  started: number
  /** Trials started, by outreach code; '' = no code. */
  startedByCode: Record<string, number>
  /** Everyone who saw the page, split by visitor type, before filtering. */
  sawByBucket: Record<VisitorBucket, number>
}

export interface FunnelOptions {
  /** Session verdicts from classifySessions. Without them every event counts. */
  verdicts?: Map<string, SessionVerdict>
  /** Visitor types to count. Default: real only. */
  buckets?: VisitorBucket[]
  /** Only events at or after this moment count. */
  since?: string
  until?: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const isTrial = (event: TrialFunnelEvent) => text(event.meta?.form_type) === 'league_trial'
const CODE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/

function codeOf(event: TrialFunnelEvent): string | null {
  const fromMeta = text(event.meta?.org_code).trim().toLowerCase()
  if (CODE_RE.test(fromMeta)) return fromMeta
  const m = (event.landing_url || '').match(/[?&]o=([a-z0-9-]{1,41})(?:[&#]|$)/i)
  return m && CODE_RE.test(m[1].toLowerCase()) ? m[1].toLowerCase() : null
}

export function isOutreachLanding(event: TrialFunnelEvent): boolean {
  if ((event.event_type || '').toLowerCase() !== 'page_view') return false
  if ((event.property || 'website') !== 'website') return false
  const path = (event.path || '').toLowerCase().replace(/\/+$/, '')
  return path === '/leagues' || Boolean(codeOf(event))
}

export function countTrialFunnel(events: TrialFunnelEvent[], options: FunnelOptions = {}): TrialFunnelCounts {
  const buckets = new Set<VisitorBucket>(options.buckets ?? ['real'])
  const since = options.since ? Date.parse(options.since) : -Infinity
  const until = options.until ? Date.parse(options.until) : Infinity
  const verdictOf = (key: string) => options.verdicts?.get(key)
  const saw = new Set<string>()
  const sawCoded = new Set<string>()
  const clicked = new Set<string>()
  const opened = new Set<string>()
  const sawAll = new Map<string, VisitorBucket>()
  let signedUp = 0
  let submits = 0
  let started = 0
  const startedByCode: Record<string, number> = {}

  events.forEach((event, index) => {
    if (Date.parse(event.created_at) < since || Date.parse(event.created_at) > until) return
    const key = event.session_id || `anon-${event.created_at}-${index}`
    const verdict = verdictOf(key)
    const bucket: VisitorBucket = verdict?.bucket ?? 'real'
    const counted = !options.verdicts || buckets.has(bucket)
    const type = (event.event_type || '').toLowerCase()

    if (isOutreachLanding(event)) {
      sawAll.set(key, bucket)
      if (counted) {
        saw.add(key)
        if (codeOf(event) || verdict?.orgCode) sawCoded.add(key)
      }
      return
    }
    if (!counted) return
    if (type === 'cta_click' && text(event.meta?.href).includes('/onboard/league/trial')) clicked.add(key)
    else if (type === 'form_start' && isTrial(event)) opened.add(key)
    else if (type === 'form_submit' && isTrial(event)) submits += 1
    else if (type === 'trial_requested') signedUp += 1
    else if (type === 'trial_activated') {
      started += 1
      const code = text(event.meta?.org_code)
      startedByCode[code] = (startedByCode[code] ?? 0) + 1
    }
  })

  const sawByBucket: Record<VisitorBucket, number> = { real: 0, unconfirmed: 0, test: 0, internal: 0, agent: 0, scanner: 0, bot: 0 }
  sawAll.forEach((bucket) => (sawByBucket[bucket] += 1))

  // The server's own record of a signup is the count. The browser's "submit"
  // only fills in if that record never arrived.
  signedUp = Math.max(signedUp, submits)
  // Someone who signed up certainly opened the form, even if that beacon was lost.
  const openedForm = Math.max(opened.size, signedUp)
  return {
    sawLeaguesPage: saw.size,
    sawTracked: sawCoded.size,
    sawUntracked: saw.size - sawCoded.size,
    clickedTrial: clicked.size,
    openedForm,
    signedUp: Math.max(signedUp, started),
    started,
    startedByCode,
    sawByBucket,
  }
}
