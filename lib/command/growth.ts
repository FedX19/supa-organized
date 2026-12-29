import type { ActivityEvent, AppUseRow, Person, SignupVisit } from './types'

/**
 * The two questions Press Box is for: do people come back, and which marketing
 * brings the ones who do. Pure, so the rules are tested.
 *
 * "Came back" = used anything on a later calendar day than the day they signed
 * up. Someone who joined today cannot have come back yet, so they are left out
 * of the rate until tomorrow instead of dragging it down.
 */
const DAY_MS = 864e5

export const dayOf = (iso: string) => {
  const d = new Date(iso)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
}

export interface Rate { count: number; of: number }
export const pct = (r: Rate): number | null => (r.of > 0 ? Math.round((r.count / r.of) * 100) : null)

export interface Journey {
  person: Person
  joined: number
  /** Did something in any of our apps, beyond making the account. */
  used: boolean
  played: boolean
  cameBack: boolean
  /** Used something 7 to 13 days after joining. */
  secondWeek: boolean
  lastDay: number
  /** Every calendar day they used something. */
  days: Set<number>
  tools: Set<ActivityEvent['tool']>
}

export function buildJourneys(people: Person[], events: ActivityEvent[], includeTeam: boolean): Journey[] {
  const byPerson = new Map<string, ActivityEvent[]>()
  for (const e of events) if (e.p) (byPerson.get(e.p) ?? byPerson.set(e.p, []).get(e.p)!).push(e)
  return people.filter((p) => p.signedUpAt && (includeTeam || !p.internal)).map((person) => {
    const joined = dayOf(person.signedUpAt!)
    const own = byPerson.get(person.id) ?? []
    const days = new Set(own.map((e) => dayOf(e.t)))
    if (person.lastSignInAt) days.add(dayOf(person.lastSignInAt))
    const list = Array.from(days)
    const cameBack = list.some((d) => d > joined)
    return {
      person, joined, used: own.length > 0 || cameBack,
      played: own.some((e) => (e.tool === 'arcade' || e.tool === 'fundy') && !e.a.startsWith('Opened ')),
      cameBack,
      secondWeek: list.some((d) => d >= joined + 7 && d <= joined + 13),
      lastDay: Math.max(joined, ...list), days, tools: new Set(own.map((e) => e.tool)),
    }
  })
}

export interface WeekRow { start: Date; joined: number; used: Rate; nextDay: Rate; cameBack: Rate; secondWeek: Rate; stillHere: Rate }

/** New people grouped by the day or the week (Monday) they joined, newest first. Empty ones are left out. */
export function retentionRows(journeys: Journey[], now: Date, grain: 'day' | 'week', count = grain === 'day' ? 14 : 8): WeekRow[] {
  const today = dayOf(now.toISOString())
  // Day 0 (1970-01-01) was a Thursday, so +3 lines weeks up on Monday.
  const startOf = (day: number) => (grain === 'day' ? day : day - ((day + 3) % 7))
  const oldest = startOf(today) - count * (grain === 'day' ? 1 : 7)
  const groups = new Map<number, Journey[]>()
  for (const j of journeys) {
    const start = startOf(j.joined)
    if (start > oldest && j.joined <= today) groups.set(start, [...(groups.get(start) ?? []), j])
  }
  return Array.from(groups, ([start, list]) => {
    const utc = new Date(start * DAY_MS)
    return {
      start: new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate()), joined: list.length,
      used: { count: list.filter((j) => j.used).length, of: list.length },
      nextDay: rate(list.filter((j) => j.joined + 1 < today), (j) => j.days.has(j.joined + 1)),
      cameBack: rate(list.filter((j) => j.joined < today), (j) => j.cameBack),
      secondWeek: rate(list.filter((j) => j.joined + 13 < today), (j) => j.secondWeek),
      stillHere: rate(list.filter((j) => j.joined + 7 <= today), (j) => j.lastDay > today - 7),
    }
  }).sort((a, b) => b.start.getTime() - a.start.getTime())
}
const rate = (list: Journey[], test: (j: Journey) => boolean): Rate => ({ count: list.filter(test).length, of: list.length })

export interface GrowthSummary { joined: number; cameBack: Rate; active: number; returningActive: number; paying: number }

/** `end` is the last day shown; `now` decides who has had the chance to come back. */
export function growthSummary(journeys: Journey[], start: Date, end: Date, now: Date): GrowthSummary {
  const from = dayOf(start.toISOString()), to = dayOf(end.toISOString()), today = dayOf(now.toISOString())
  const fresh = journeys.filter((j) => j.joined >= from && j.joined <= to)
  const active = journeys.filter((j) => Array.from(j.days).some((d) => d >= from && d <= to))
  return {
    joined: fresh.length, cameBack: rate(fresh.filter((j) => j.joined < today), (j) => j.cameBack),
    active: active.length, returningActive: active.filter((j) => j.joined < from).length,
    paying: journeys.filter((j) => j.person.paying).length,
  }
}

const SOURCE_LABEL: Record<string, string> = {
  x: 'X', facebook: 'Facebook', instagram: 'Instagram', google: 'Google', chatgpt: 'ChatGPT', youtube: 'YouTube', tiktok: 'TikTok',
  direct: 'No source (typed in or an untagged link)', 'md_arcade app': 'MD Arcade iPhone app', 'md_capture app': 'MD Capture iPhone app',
  'unitehq_ios app': 'UniteHQ iPhone app', email: 'Email', unknown: 'Joined before sources were saved',
}
export const sourceName = (key: string) => SOURCE_LABEL[key] ?? key

const OURS = /(^|\.)(unite-hq\.com|mdarcade\.app|fundyball\.app|mdc-live\.app)$/
/** One name per place, whether it came from a link's tag or the page before. */
export function sourceKey(raw: string | null | undefined): string {
  const s = (raw ?? '').trim().toLowerCase()
  if (!s || s === 'direct' || OURS.test(s) || /mail\.google|android\.gm|outlook/.test(s)) return 'direct'
  if (/^(x|t\.co|x\.com)$|twitter/.test(s)) return 'x'
  for (const name of ['facebook', 'instagram', 'google', 'chatgpt', 'youtube', 'tiktok']) if (s.includes(name)) return name
  return s
}

export interface SourceRow { key: string; campaign: string | null; visits: number; joined: number; used: number; played: number; cameBack: Rate; paying: number }

/** Sign-up page visits and new accounts by source and campaign, for one date range. */
export function marketingRows(journeys: Journey[], visits: SignupVisit[], start: Date, end: Date, now: Date): SourceRow[] {
  const from = dayOf(start.toISOString()), to = dayOf(end.toISOString()), today = dayOf(now.toISOString())
  const rows = new Map<string, SourceRow>()
  const row = (key: string, campaign: string | null) => {
    const id = `${key}|${campaign ?? ''}`
    const found = rows.get(id) ?? { key, campaign, visits: 0, joined: 0, used: 0, played: 0, cameBack: { count: 0, of: 0 }, paying: 0 }
    rows.set(id, found)
    return found
  }
  for (const v of visits) if (Date.parse(v.t) >= start.getTime() && Date.parse(v.t) <= end.getTime()) row(sourceKey(v.source), v.campaign).visits += 1
  for (const j of journeys) {
    if (j.joined < from || j.joined > to) continue
    const r = row(j.person.from ? sourceKey(j.person.from) : 'unknown', j.person.campaign ?? null)
    r.joined += 1
    if (j.used) r.used += 1
    if (j.played) r.played += 1
    if (j.person.paying) r.paying += 1
    if (j.joined < today) { r.cameBack.of += 1; if (j.cameBack) r.cameBack.count += 1 }
  }
  return Array.from(rows.values()).sort((a, b) => b.joined - a.joined || b.visits - a.visits)
}

export type PhoneApp = 'md_arcade' | 'md_capture' | 'unitehq_ios'
export const PHONE_APPS: { key: PhoneApp; name: string; color: string }[] = [
  { key: 'md_arcade', name: 'MD Arcade', color: '#e76624' },
  { key: 'md_capture', name: 'MD Capture', color: '#0aac23' },
  { key: 'unitehq_ios', name: 'UniteHQ', color: '#338ced' },
]
export interface AppCard { key: PhoneApp; name: string; color: string; people: number; fresh: number; cameBack: Rate; builds: { build: string; people: number }[]; spark: number[]; lastAt: string | null }

const calendarDay = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS)

export function appCards(rows: AppUseRow[], people: Person[], start: Date, end: Date, now: Date, includeTeam: boolean): AppCard[] {
  const hidden = new Set(includeTeam ? [] : people.filter((p) => p.internal).map((p) => p.id))
  const from = dayOf(start.toISOString()), to = dayOf(end.toISOString()), today = dayOf(now.toISOString())
  return PHONE_APPS.map((app) => {
    const mine = rows.filter((r) => r.app === app.key && !hidden.has(r.p))
    const byPerson = new Map<string, AppUseRow[]>()
    for (const r of mine) byPerson.set(r.p, [...(byPerson.get(r.p) ?? []), r])
    const everyone = Array.from(byPerson.values(), (list) => list.sort((a, b) => (a.day < b.day ? -1 : 1)))
    const active = everyone.filter((list) => list.some((r) => calendarDay(r.day) >= from && calendarDay(r.day) <= to))
    const builds = new Map<string, number>()
    for (const list of active) {
      const latest = [...list].reverse().find((r) => r.build !== null)
      const name = latest ? `Build ${latest.build}` : 'Build not known'
      builds.set(name, (builds.get(name) ?? 0) + 1)
    }
    // One day has no line of its own, so it is drawn as the end of two weeks.
    const span = Math.max(14, Math.min(30, to - from + 1))
    const spark = Array.from({ length: span }, (_, i) => new Set(mine.filter((r) => calendarDay(r.day) === to - span + 1 + i).map((r) => r.p)).size)
    return {
      ...app, people: active.length, spark,
      fresh: active.filter((list) => calendarDay(list[0].day) >= from).length,
      cameBack: { count: active.filter((list) => list.length > 1).length, of: active.filter((list) => calendarDay(list[0].day) < today).length },
      builds: Array.from(builds, ([build, n]) => ({ build, people: n })).sort((a, b) => Number(/\d/.test(b.build)) - Number(/\d/.test(a.build)) || b.build.localeCompare(a.build, undefined, { numeric: true })),
      lastAt: mine.reduce<string | null>((at, r) => (!at || r.lastAt > at ? r.lastAt : at), null),
    }
  })
}

/** A link with tags on it, so everyone who arrives through it is counted under its name. */
export function taggedLink(base: string, source: string, campaign: string): string {
  const url = new URL(base)
  const tidy = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '').slice(0, 60)
  if (tidy(source)) url.searchParams.set('utm_source', tidy(source))
  if (tidy(campaign)) url.searchParams.set('utm_campaign', tidy(campaign))
  return url.toString()
}
