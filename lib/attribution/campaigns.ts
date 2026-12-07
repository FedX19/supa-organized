import type { SendRecord } from './sends'
import type { AttributionEvent } from './types'

/**
 * One row per emailed batch (campaign + step), straight from the send log, so a
 * batch shows up the moment it is sent, with zero visits until someone clicks.
 *
 * A visit from a league is credited to that league's most recent email sent
 * before the visit. Campaign tags on visits are first-touch, so they can't say
 * which email brought someone back; send times can.
 */
export interface CampaignRow {
  key: string
  campaign: string
  step: string
  /** Plain-link emails carry no league code, so visits can't be tied to them. */
  tracked: boolean
  /** Links pointed at the free league trial (/leagues#free-trial). */
  trial_offer: boolean
  emailed: number
  orgs: string[]
  first_sent: string
  last_sent: string
  visited: number
  clicked: number
  trials: number
  bounced: number
  replied: number
}

export interface CampaignEventFacts {
  org_code: string | null
  created_at: string
  event_type: string
  property?: string | null
  /** Clicked toward the trial or UniteHQ. */
  clicked: boolean
}

export function campaignKey(campaign: string | null | undefined, step: string): string {
  return `${campaign || ''}::${step}`
}

const GRACE_MS = 60_000

export function buildCampaignReport(sends: SendRecord[], events: CampaignEventFacts[]): CampaignRow[] {
  const rows = new Map<string, CampaignRow & { _orgs: Set<string>; _visited: Set<string>; _clicked: Set<string>; _trials: Set<string> }>()
  const byOrg = new Map<string, SendRecord[]>()

  for (const s of sends) {
    const key = campaignKey(s.campaign, s.step)
    let row = rows.get(key)
    if (!row) {
      row = {
        key,
        campaign: s.campaign || '',
        step: s.step,
        tracked: false,
        trial_offer: false,
        emailed: 0,
        orgs: [],
        first_sent: s.sent_at,
        last_sent: s.sent_at,
        visited: 0,
        clicked: 0,
        trials: 0,
        bounced: 0,
        replied: 0,
        _orgs: new Set(),
        _visited: new Set(),
        _clicked: new Set(),
        _trials: new Set(),
      }
      rows.set(key, row)
    }
    row.emailed += 1
    row._orgs.add(s.org_code)
    if (s.link_tracked) row.tracked = true
    if ((s.landing_path || '').includes('free-trial')) row.trial_offer = true
    if (s.sent_at < row.first_sent) row.first_sent = s.sent_at
    if (s.sent_at > row.last_sent) row.last_sent = s.sent_at
    if (s.status === 'bounced') row.bounced += 1
    if (s.status === 'replied') row.replied += 1
    const list = byOrg.get(s.org_code) || []
    list.push(s)
    byOrg.set(s.org_code, list)
  }
  byOrg.forEach((list) => list.sort((a, b) => (a.sent_at < b.sent_at ? -1 : 1)))

  for (const ev of events) {
    if (!ev.org_code) continue
    const list = byOrg.get(ev.org_code)
    if (!list) continue
    const at = Date.parse(ev.created_at)
    let send: SendRecord | null = null
    for (const s of list) {
      if (Date.parse(s.sent_at) - GRACE_MS <= at && s.link_tracked) send = s
    }
    if (!send) continue
    const row = rows.get(campaignKey(send.campaign, send.step))
    if (!row) continue
    const type = (ev.event_type || '').toLowerCase()
    if (type === 'page_view' && (ev.property || 'website') !== 'unite') row._visited.add(ev.org_code)
    if (ev.clicked) row._clicked.add(ev.org_code)
    if (type === 'trial_requested' || type === 'trial_activated') row._trials.add(ev.org_code)
  }

  return Array.from(rows.values())
    .map(({ _orgs, _visited, _clicked, _trials, ...row }) => ({
      ...row,
      orgs: Array.from(_orgs).sort(),
      visited: _visited.size,
      clicked: _clicked.size,
      trials: _trials.size,
    }))
    .sort((a, b) => (a.last_sent < b.last_sent ? 1 : -1))
}

/** Plain facts the report needs from a stored event. */
export function campaignFactsFrom(ev: AttributionEvent, orgCode: string | null): CampaignEventFacts {
  const type = (ev.event_type || '').toLowerCase()
  const href = `${ev.meta && typeof ev.meta.href === 'string' ? ev.meta.href : ''}`.toLowerCase()
  const clicked =
    (type === 'cta_click' || type === 'cta_to_unite') &&
    (href.includes('/onboard/league') || href.includes('unite-hq.com') || href.includes('free-trial'))
  return { org_code: orgCode, created_at: ev.created_at, event_type: type, property: ev.property, clicked }
}
