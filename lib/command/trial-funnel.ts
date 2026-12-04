/**
 * Counts the website steps of the free league trial funnel from tracked
 * events. Pure, so the rules are unit tested.
 */
export type TrialFunnelEvent = {
  created_at: string
  property: string | null
  event_type: string | null
  path: string | null
  session_id: string | null
  meta: Record<string, unknown> | null
}

export type TrialFunnelCounts = {
  /** Visitors who saw modern-day-coach.com/leagues. */
  sawLeaguesPage: number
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
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const isTrial = (event: TrialFunnelEvent) => text(event.meta?.form_type) === 'league_trial'

export function countTrialFunnel(events: TrialFunnelEvent[]): TrialFunnelCounts {
  const saw = new Set<string>()
  const clicked = new Set<string>()
  const opened = new Set<string>()
  let anonymous = 0
  const key = (event: TrialFunnelEvent) => event.session_id || `anon-${anonymous++}`
  let signedUp = 0
  let submits = 0
  let started = 0
  const startedByCode: Record<string, number> = {}

  for (const event of events) {
    const type = (event.event_type || '').toLowerCase()
    const path = (event.path || '').toLowerCase().replace(/\/+$/, '')
    if (type === 'page_view' && (event.property || 'website') === 'website' && path === '/leagues') saw.add(key(event))
    else if (type === 'cta_click' && text(event.meta?.href).includes('/onboard/league/trial')) clicked.add(key(event))
    else if (type === 'form_start' && isTrial(event)) opened.add(key(event))
    else if (type === 'form_submit' && isTrial(event)) submits += 1
    else if (type === 'trial_requested') signedUp += 1
    else if (type === 'trial_activated') {
      started += 1
      const code = text(event.meta?.org_code)
      startedByCode[code] = (startedByCode[code] ?? 0) + 1
    }
  }
  // The server's own record of a signup is the count. The browser's "submit"
  // only fills in if that record never arrived.
  signedUp = Math.max(signedUp, submits)
  // Someone who signed up certainly opened the form, even if that beacon was lost.
  const openedForm = Math.max(opened.size, signedUp)
  return {
    sawLeaguesPage: saw.size,
    clickedTrial: Math.max(clicked.size, 0),
    openedForm,
    signedUp: Math.max(signedUp, started),
    started,
    startedByCode,
  }
}
