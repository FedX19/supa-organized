import { dayOf, sourceKey, type Journey, type Rate } from './growth.ts'
import type { GrowthNote } from './types'

/**
 * What moves growth: each thing we did (a tagged link, or something written
 * down) against the days just before it, and organic growth on its own line.
 *
 * Linked = arrived on one of our tagged links. Organic = everyone else with a
 * known arrival: found us, was told about us, or tapped an untagged link.
 * Accounts from before sources were saved are neither, and are shown as such.
 *
 * This shows what happened around the same time. It cannot prove cause, so two
 * pushes on the same days are marked instead of splitting the credit.
 */
const DAY_MS = 864e5
export type Arrival = 'linked' | 'organic' | 'unknown'
export const arrivalOf = (j: Journey): Arrival => (j.person.campaign ? 'linked' : j.person.from ? 'organic' : 'unknown')

const localDate = (day: number) => { const d = new Date(day * DAY_MS); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) }
export const median = (list: number[]): number => {
  if (!list.length) return 0
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface GrowthDay { day: number; label: string; linked: number; organic: number; unknown: number; total: number; pushes: string[] }

export function growthDays(journeys: Journey[], pushes: Push[], end: Date, count: number): GrowthDay[] {
  const last = dayOf(end.toISOString())
  const days: GrowthDay[] = Array.from({ length: count }, (_, i) => {
    const day = last - count + 1 + i
    return { day, label: localDate(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), linked: 0, organic: 0, unknown: 0, total: 0, pushes: pushes.filter((p) => p.day === day).map((p) => p.title) }
  })
  for (const j of journeys) {
    const d = days[j.joined - days[0].day]
    if (d) { d[arrivalOf(j)] += 1; d.total += 1 }
  }
  return days
}

/** Organic new people on a usual day: the middle of the last 7 finished days, beside the 7 before them. */
export function organicPace(journeys: Journey[], now: Date): { now: number; before: number; since: number } {
  const today = dayOf(now.toISOString())
  const count = (day: number) => journeys.filter((j) => j.joined === day && arrivalOf(j) === 'organic').length
  const week = (from: number) => median(Array.from({ length: 7 }, (_, i) => count(from + i)))
  const first = journeys.reduce((min, j) => (j.person.from ? Math.min(min, j.joined) : min), today)
  // `since` = finished days with sources saved. Under 14 the comparison means nothing yet.
  return { now: week(today - 7), before: week(today - 14), since: today - first }
}

export interface Push { id: string; title: string; day: number; campaign: string | null; source: string | null; kind: string; note: GrowthNote | null }

/** Everything we did, newest first: tagged links on the day they first brought someone, and written notes. */
export function buildPushes(journeys: Journey[], visits: { t: string; source: string | null; campaign: string | null }[], notes: GrowthNote[]): Push[] {
  const pushes = new Map<string, Push>()
  const logged = new Set<string>()
  for (const n of notes) {
    const campaign = n.campaign?.toLowerCase() || null
    if (campaign) logged.add(campaign)
    pushes.set(`note:${n.id}`, { id: `note:${n.id}`, title: n.title, day: dayOf(n.happenedAt), campaign, source: null, kind: n.kind, note: n })
  }
  const seen = (campaign: string | null | undefined, source: string | null | undefined, day: number) => {
    const name = campaign?.toLowerCase()
    if (!name || logged.has(name)) return
    const id = `link:${name}`, found = pushes.get(id)
    if (!found || day < found.day) pushes.set(id, { id, title: name, day, campaign: name, source: sourceKey(source), kind: 'link', note: null })
  }
  for (const v of visits) seen(v.campaign, v.source, dayOf(v.t))
  for (const j of journeys) seen(j.person.campaign, j.person.from, j.joined)
  return Array.from(pushes.values()).sort((a, b) => b.day - a.day || a.title.localeCompare(b.title))
}

export interface PushResult extends Push {
  /** New people on the day and the day after. */
  joined: number
  /** What those days would usually bring, from the 14 days before. */
  usual: number
  extra: number
  /** Everyone who has joined on its link, any day. null without a link. */
  onLink: number | null
  cameBack: Rate
  /** The two days are not over. */
  counting: boolean
  alongside: string[]
}

export function pushResults(journeys: Journey[], pushes: Push[], now: Date): PushResult[] {
  const today = dayOf(now.toISOString())
  const perDay = new Map<number, number>()
  for (const j of journeys) perDay.set(j.joined, (perDay.get(j.joined) ?? 0) + 1)
  return pushes.filter((p) => p.day <= today).map((p) => {
    const span = Math.min(2, today - p.day + 1)
    const typical = median(Array.from({ length: 14 }, (_, i) => perDay.get(p.day - 14 + i) ?? 0))
    const cohort = journeys.filter((j) => j.joined >= p.day && j.joined < p.day + 2)
    const mine = p.campaign ? journeys.filter((j) => j.person.campaign?.toLowerCase() === p.campaign) : null
    const judged = (mine ?? cohort).filter((j) => j.joined < today)
    const usual = Math.round(typical * span)
    return {
      ...p, joined: cohort.length, usual, extra: cohort.length - usual, onLink: mine ? mine.length : null,
      cameBack: { count: judged.filter((j) => j.cameBack).length, of: judged.length }, counting: p.day + 1 >= today,
      alongside: pushes.filter((o) => o.id !== p.id && Math.abs(o.day - p.day) < 2).map((o) => o.title),
    }
  })
}
