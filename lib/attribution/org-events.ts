import type { SendRecord } from './sends'

/**
 * What the outreach agent sees for a league: every tracked event, how Press Box
 * judged the visit (real, scanner, bot…), and how long after which email it
 * came. No IPs, no recipient addresses, no secrets: only what is listed here.
 */
export interface OrgEventInput {
  id: string
  created_at: string
  event_type: string
  path: string | null
  property: string | null
  session_id: string | null
  landing_url: string | null
  campaign: string | null
  content: string | null
  device: string | null
  city: string | null
  region: string | null
  country: string | null
  is_bot: boolean | null
  meta: Record<string, unknown> | null
}

export interface OrgEventVerdict {
  bucket: string
  kind: string
  confidence: string
  reason: string
}

export interface OrgEventOut {
  created_at: string
  event_type: string
  path: string | null
  property: string | null
  org_code: string
  campaign: string | null
  utm_content: string | null
  session_id: string | null
  is_bot: boolean
  device: string | null
  ua_class: string | null
  city: string | null
  region: string | null
  country: string | null
  verdict: OrgEventVerdict | null
  minutes_since_send: number | null
  send: { step: string; campaign: string; sent_at: string } | null
}

export interface OrgFunnel {
  org_code: string
  sends: number
  last_sent: string | null
  events: number
  sessions: number
  by_bucket: Record<string, number>
  first_visit: string | null
  first_real_visit: string | null
  cta_click: string | null
  form_start: string | null
  trial_requested: string | null
  trial_activated: string | null
}

function param(url: string | null, key: string): string | null {
  if (!url) return null
  try {
    return new URL(url, 'https://x.invalid').searchParams.get(key)
  } catch {
    return null
  }
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

const GRACE_MS = 60_000

/** The latest send to this org at or before the event (with a minute's grace for clock skew). */
export function sendBefore(sends: SendRecord[], at: string): SendRecord | null {
  const t = Date.parse(at)
  let best: SendRecord | null = null
  for (const s of sends) {
    const st = Date.parse(s.sent_at)
    if (st - GRACE_MS <= t && (!best || st > Date.parse(best.sent_at))) best = s
  }
  return best
}

export function buildOrgEvents(
  rows: Array<{ ev: OrgEventInput; org_code: string; verdict: OrgEventVerdict | null }>,
  sendsByOrg: Map<string, SendRecord[]>
): { events: OrgEventOut[]; funnels: OrgFunnel[] } {
  const events: OrgEventOut[] = []
  const funnels = new Map<string, OrgFunnel & { _sessions: Map<string, string> }>()

  const funnelFor = (code: string) => {
    let f = funnels.get(code)
    if (!f) {
      const sends = sendsByOrg.get(code) || []
      f = {
        org_code: code,
        sends: sends.length,
        last_sent: sends.length ? sends.reduce((a, s) => (s.sent_at > a ? s.sent_at : a), sends[0].sent_at) : null,
        events: 0,
        sessions: 0,
        by_bucket: {},
        first_visit: null,
        first_real_visit: null,
        cta_click: null,
        form_start: null,
        trial_requested: null,
        trial_activated: null,
        _sessions: new Map(),
      }
      funnels.set(code, f)
    }
    return f
  }
  const first = (cur: string | null, at: string) => (!cur || at < cur ? at : cur)

  for (const { ev, org_code, verdict } of [...rows].sort((a, b) => (a.ev.created_at < b.ev.created_at ? -1 : 1))) {
    const send = sendBefore(sendsByOrg.get(org_code) || [], ev.created_at)
    const type = (ev.event_type || '').toLowerCase()
    events.push({
      created_at: ev.created_at,
      event_type: type,
      path: ev.path,
      property: ev.property,
      org_code,
      campaign: param(ev.landing_url, 'c') || text(ev.meta?.campaign) || ev.campaign,
      utm_content: param(ev.landing_url, 'utm_content') || ev.content,
      session_id: ev.session_id,
      is_bot: Boolean(ev.is_bot),
      device: ev.device,
      ua_class: text(ev.meta?.ua_class),
      city: ev.city,
      region: ev.region,
      country: ev.country,
      verdict,
      minutes_since_send: send ? Math.round((Date.parse(ev.created_at) - Date.parse(send.sent_at)) / 6000) / 10 : null,
      send: send ? { step: send.step, campaign: send.campaign || '', sent_at: send.sent_at } : null,
    })

    const f = funnelFor(org_code)
    f.events += 1
    if (ev.session_id && verdict && !f._sessions.has(ev.session_id)) f._sessions.set(ev.session_id, verdict.bucket)
    if (type === 'page_view') {
      f.first_visit = first(f.first_visit, ev.created_at)
      if (verdict?.bucket === 'real') f.first_real_visit = first(f.first_real_visit, ev.created_at)
    }
    if (type === 'cta_click' || type === 'cta_to_unite') f.cta_click = first(f.cta_click, ev.created_at)
    if (type === 'form_start') f.form_start = first(f.form_start, ev.created_at)
    if (type === 'trial_requested') f.trial_requested = first(f.trial_requested, ev.created_at)
    if (type === 'trial_activated') f.trial_activated = first(f.trial_activated, ev.created_at)
  }

  return {
    events: events.reverse(),
    funnels: Array.from(funnels.values()).map(({ _sessions, ...f }) => {
      const by: Record<string, number> = {}
      _sessions.forEach((bucket) => {
        by[bucket] = (by[bucket] || 0) + 1
      })
      return { ...f, sessions: _sessions.size, by_bucket: by }
    }),
  }
}
