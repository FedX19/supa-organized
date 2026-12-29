import type { ActivityEvent, OverviewPayload, Person, ToolKey, TrialRow } from './types'
import type { IdentityKind } from '../identity'

/**
 * Free league trials, shaped for the Trials page. Pure: no fetching, no
 * clock of its own, so every rule here is unit tested.
 */

export type TrialState = 'waiting' | 'active' | 'ended' | 'paying'

export const TRIAL_STATE_LABEL: Record<TrialState, string> = {
  waiting: 'Email not confirmed',
  active: 'In trial',
  ended: 'Trial ended',
  paying: 'Paying league',
}

export interface TrialView extends TrialRow {
  state: TrialState
  /** Whole days left, rounded up. 0 unless the trial is running. */
  daysLeft: number
  /** Things they did since the trial started (sign-ins included). */
  actions: number
  /** Tools they actually used, most used first. */
  tools: ToolKey[]
  lastSeenAt: string | null
  lastAction: string | null
  /** Hidden by default: your own test signups and platform admins. */
  internal: boolean
  /** Why it is hidden: test, admin or internal. real = shown. */
  identity: IdentityKind
}

export interface TrialSummary {
  signedUp: number
  started: number
  activeNow: number
  usedATool: number
  paying: number
  /** Signed up but never confirmed the email. */
  waiting: number
}

export function trialState(row: TrialRow, now: Date): TrialState {
  if (row.converted) return 'paying'
  if (!row.startedAt) return row.endedEarly ? 'ended' : 'waiting'
  const end = row.expiresAt ? Date.parse(row.expiresAt) : NaN
  return !row.endedEarly && Number.isFinite(end) && end > now.getTime() ? 'active' : 'ended'
}

export function trialDaysLeft(row: TrialRow, now: Date): number {
  const end = row.expiresAt ? Date.parse(row.expiresAt) : NaN
  if (!row.startedAt || row.endedEarly || !Number.isFinite(end) || end <= now.getTime()) return 0
  return Math.ceil((end - now.getTime()) / 864e5)
}

/** Signing in and opening the app is not "using a tool". */
const isToolUse = (event: ActivityEvent) => event.tool !== 'unite'

export function buildTrials(
  overview: Pick<OverviewPayload, 'trials' | 'events' | 'people'>,
  options: { now: Date; includeTeam: boolean }
): TrialView[] {
  const people = new Map<string, Person>(overview.people.map((person) => [person.id, person]))
  const byProfile = new Map<string, ActivityEvent[]>()
  for (const event of overview.events) {
    if (!event.p) continue
    const list = byProfile.get(event.p)
    if (list) list.push(event)
    else byProfile.set(event.p, [event])
  }

  const rows: TrialView[] = []
  for (const trial of overview.trials ?? []) {
    const person = trial.profileId ? people.get(trial.profileId) : undefined
    // The trial's own email and code count even before anyone claims a profile.
    const personKind: IdentityKind = person?.identity ?? (person?.internal ? 'internal' : 'real')
    // Same rule as mergeIdentity in lib/identity.ts (kept inline so the unit tests run without a bundler).
    const identity: IdentityKind = trial.identity && trial.identity !== 'real' ? trial.identity : personKind
    const internal = identity !== 'real'
    if (internal && !options.includeTeam) continue
    const since = trial.startedAt ? Date.parse(trial.startedAt) : NaN
    const events = trial.profileId && Number.isFinite(since)
      ? (byProfile.get(trial.profileId) ?? []).filter((event) => Date.parse(event.t) >= since - 60_000)
      : []
    const counts = new Map<ToolKey, number>()
    let last: ActivityEvent | null = null
    for (const event of events) {
      if (isToolUse(event)) counts.set(event.tool, (counts.get(event.tool) ?? 0) + 1)
      if (!last || event.t > last.t) last = event
    }
    rows.push({
      ...trial,
      name: trial.name ?? person?.name ?? null,
      state: trialState(trial, options.now),
      daysLeft: trialDaysLeft(trial, options.now),
      actions: events.length,
      tools: Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([tool]) => tool),
      lastSeenAt: last?.t ?? person?.lastSignInAt ?? null,
      lastAction: last ? (last.d ? `${last.a} · ${last.d}` : last.a) : null,
      internal,
      identity,
    })
  }
  return rows.sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1))
}

/** Trials requested inside the date range. */
export function trialsInRange(rows: TrialView[], start: Date, end?: Date): TrialView[] {
  return rows.filter((row) => Date.parse(row.requestedAt) >= start.getTime() && (!end || Date.parse(row.requestedAt) <= end.getTime()))
}

export function summarizeTrials(rows: TrialView[]): TrialSummary {
  return {
    signedUp: rows.length,
    started: rows.filter((row) => row.startedAt).length,
    activeNow: rows.filter((row) => row.state === 'active').length,
    usedATool: rows.filter((row) => row.tools.length > 0).length,
    paying: rows.filter((row) => row.state === 'paying').length,
    waiting: rows.filter((row) => row.state === 'waiting').length,
  }
}

/** Where a trial came from, in plain words. */
export function trialOrigin(row: Pick<TrialRow, 'orgCode' | 'from' | 'selfServe'>): string {
  if (row.orgCode) return `Email link · ${row.orgCode}`
  if (!row.selfServe) return 'Invited by you'
  if (row.from && row.from !== 'direct') return `Website · ${row.from}`
  return 'Website · no link code'
}
