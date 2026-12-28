import {
  type ActivityEvent,
  type OverviewPayload,
  type Payment,
  type PaymentsPayload,
  type Person,
  type SubscriptionRow,
  TOOLS,
  type ToolKey,
} from './types.ts'
import { REVENUE_SOURCES, type SourceKey } from './revenue-sources.ts'

/**
 * Pure aggregation for the Command Center. Runs in the browser so changing the
 * date range or the team filter is instant, and buckets by the viewer's own
 * local calendar day (what "today" means to the person looking).
 */

export type RangeDays = 1 | 7 | 30 | 90

export interface Filters {
  days: RangeDays
  /** With days = 1: which day, counted back from today. 0 = today. */
  dayBack?: number
  /** Include platform admins and flagged test accounts. */
  includeTeam: boolean
}

export interface Metric {
  value: number
  /** Same-length period immediately before. null = not comparable. */
  prev: number | null
  spark: number[]
}

export interface DayPoint {
  day: string
  label: string
  active: number
  signups: number
  actions: number
  revenueCents: number
  byTool: Record<ToolKey, number>
}

export interface ToolStat {
  key: ToolKey
  label: string
  color: string
  blurb: string
  actions: number
  prevActions: number
  users: number
  lastAt: string | null
  spark: number[]
  topPeople: { id: string; name: string; count: number }[]
  topActions: { action: string; count: number }[]
}

export type PersonStatus = 'active' | 'new' | 'quiet' | 'never'

export interface PersonRow {
  person: Person
  actions: number
  tools: ToolKey[]
  lastSeenAt: string | null
  lastAction: string | null
  status: PersonStatus
  paidCents: number
}

export interface FeedItem extends ActivityEvent {
  name: string
  internal: boolean
}

export interface FunnelStep {
  label: string
  count: number
  hint: string
}

export interface View {
  filters: Filters
  rangeStart: Date
  rangeEnd: Date
  kpis: {
    active: Metric
    signedIn: Metric
    signups: Metric
    actions: Metric
    revenue: Metric | null
    mrrCents: number | null
    activeSubs: number | null
  }
  days: DayPoint[]
  tools: ToolStat[]
  /** [weekday 0=Sun][hour 0-23] action counts. */
  heat: number[][]
  heatMax: number
  people: PersonRow[]
  feed: FeedItem[]
  funnel: FunnelStep[]
  hiddenTeam: { people: number; actions: number }
  totals: { accounts: number; neverSignedIn: number; paying: number }
  payments: {
    configured: boolean
    inRange: Payment[]
    paidCents: number
    failed: number
    refundedCents: number
    newSubs: SubscriptionRow[]
    canceled: SubscriptionRow[]
    atRisk: SubscriptionRow[]
    active: SubscriptionRow[]
  }
}

const DAY_MS = 864e5

export function dayKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function emptyByTool(): Record<ToolKey, number> {
  return Object.fromEntries(TOOLS.map((t) => [t.key, 0])) as Record<ToolKey, number>
}

function later(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return a > b ? a : b
}

/** The days a filter covers, in the viewer's own time zone. `end` is now, or the last moment of a past day. */
export function rangeOf(filters: Pick<Filters, 'days' | 'dayBack'>, now: Date): { start: Date; end: Date } {
  const back = filters.days === 1 ? Math.max(0, filters.dayBack ?? 0) : 0
  const at = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
  if (back > 0) return { start: at(-back), end: new Date(at(1 - back).getTime() - 1) }
  return { start: at(1 - filters.days), end: now }
}

/** "today", "yesterday", "Sat, Dec 26" or "last 7 days". */
export function rangeText(filters: Pick<Filters, 'days' | 'dayBack'>, now: Date = new Date()): string {
  if (filters.days !== 1) return `last ${filters.days} days`
  const back = filters.dayBack ?? 0
  if (back === 0) return 'today'
  if (back === 1) return 'yesterday'
  return rangeOf(filters, now).start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

/** What the range is compared with. Today is only fair against yesterday up to the same time. */
export function compareText(filters: Pick<Filters, 'days' | 'dayBack'>): string {
  if (filters.days !== 1) return `previous ${filters.days} days`
  return filters.dayBack ? 'the day before' : 'yesterday by this time'
}

export function buildView(
  overview: OverviewPayload,
  payments: PaymentsPayload | null,
  filters: Filters,
  now: Date = new Date()
): View {
  const { days, includeTeam } = filters
  // Range = the last N calendar days including today, or one chosen day.
  const { start: rangeStart, end: rangeEnd } = rangeOf(filters, now)
  const prevStart = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate() - days)
  const oneDay = days === 1
  const slots = oneDay ? 24 : days
  // One day is drawn hour by hour, so every chart below keeps working.
  const slotKey = (d: Date) => (oneDay ? String(d.getHours()) : dayKey(d))
  const startMs = rangeStart.getTime()
  const prevMs = prevStart.getTime()
  const endMs = rangeEnd.getTime()
  // An unfinished day is compared with the same stretch of the day before.
  const prevEndMs = oneDay && rangeEnd.getTime() === now.getTime() ? prevMs + (endMs - startMs) : startMs - 1

  const byId = new Map(overview.people.map((p) => [p.id, p]))
  const visible = (p: Person | undefined) => Boolean(p) && (includeTeam || !p!.internal)
  const people = overview.people.filter((p) => visible(p))

  // ── Day scaffold ──────────────────────────────────────────────────────
  const dayPoints: DayPoint[] = []
  const dayIndex = new Map<string, number>()
  for (let i = 0; i < slots; i++) {
    const d = oneDay
      ? new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate(), i)
      : new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate() + i)
    const key = oneDay ? String(i) : dayKey(d)
    dayIndex.set(key, i)
    dayPoints.push({
      day: key,
      label: oneDay ? `${i % 12 || 12} ${i < 12 ? 'AM' : 'PM'}` : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      active: 0,
      signups: 0,
      actions: 0,
      revenueCents: 0,
      byTool: emptyByTool(),
    })
  }
  const activeByDay: Set<string>[] = dayPoints.map(() => new Set<string>())

  // ── Events ────────────────────────────────────────────────────────────
  const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  const activeNow = new Set<string>()
  const activePrev = new Set<string>()
  let actions = 0
  let prevActions = 0
  let hiddenActions = 0

  const perPerson = new Map<string, { actions: number; tools: Set<ToolKey>; lastAt: string; lastAction: string }>()
  const toolAgg = new Map<
    ToolKey,
    { actions: number; prev: number; users: Map<string, number>; lastAt: string | null; spark: number[]; acts: Map<string, number> }
  >(
    TOOLS.map((t) => [
      t.key,
      { actions: 0, prev: 0, users: new Map(), lastAt: null, spark: Array<number>(slots).fill(0), acts: new Map() },
    ])
  )
  const feed: FeedItem[] = []

  for (const ev of overview.events) {
    const ms = Date.parse(ev.t)
    if (Number.isNaN(ms) || ms > endMs || ms < prevMs) continue
    const person = ev.p ? byId.get(ev.p) : undefined
    if (!person) continue
    if (!visible(person)) {
      if (ms >= startMs) hiddenActions++
      continue
    }
    const tool = toolAgg.get(ev.tool)
    if (!tool) continue

    if (ms < startMs) {
      if (ms > prevEndMs) continue
      prevActions++
      tool.prev++
      activePrev.add(person.id)
      continue
    }

    actions++
    activeNow.add(person.id)
    const d = new Date(ms)
    const idx = dayIndex.get(slotKey(d))
    if (idx !== undefined) {
      dayPoints[idx].actions++
      dayPoints[idx].byTool[ev.tool]++
      activeByDay[idx].add(person.id)
      tool.spark[idx]++
    }
    heat[d.getDay()][d.getHours()]++

    tool.actions++
    tool.users.set(person.id, (tool.users.get(person.id) ?? 0) + 1)
    tool.lastAt = later(tool.lastAt, ev.t)
    tool.acts.set(ev.a, (tool.acts.get(ev.a) ?? 0) + 1)

    const pp = perPerson.get(person.id)
    if (!pp) {
      perPerson.set(person.id, { actions: 1, tools: new Set([ev.tool]), lastAt: ev.t, lastAction: ev.a })
    } else {
      pp.actions++
      pp.tools.add(ev.tool)
      if (ev.t > pp.lastAt) {
        pp.lastAt = ev.t
        pp.lastAction = ev.a
      }
    }
    if (feed.length < 250) feed.push({ ...ev, name: person.name, internal: person.internal })
  }

  // ── Sign-ins + signups ────────────────────────────────────────────────
  // Supabase keeps only each account's LAST sign-in, so "signed in" is a
  // count of people, and there is no honest previous-period comparison.
  let signedIn = 0
  let signups = 0
  let prevSignups = 0
  let neverSignedIn = 0
  const signupSpark = Array<number>(slots).fill(0)
  const signInSpark = Array<number>(slots).fill(0)

  for (const p of people) {
    if (!p.lastSignInAt) neverSignedIn++
    else {
      const ms = Date.parse(p.lastSignInAt)
      if (ms >= startMs && ms <= endMs) {
        signedIn++
        activeNow.add(p.id)
        const idx = dayIndex.get(slotKey(new Date(ms)))
        if (idx !== undefined) {
          activeByDay[idx].add(p.id)
          signInSpark[idx]++
        }
      } else if (ms >= prevMs && ms <= prevEndMs) {
        activePrev.add(p.id)
      }
    }
    if (p.signedUpAt) {
      const ms = Date.parse(p.signedUpAt)
      if (ms >= startMs && ms <= endMs) {
        signups++
        const idx = dayIndex.get(slotKey(new Date(ms)))
        if (idx !== undefined) {
          dayPoints[idx].signups++
          signupSpark[idx]++
        }
      } else if (ms >= prevMs && ms <= prevEndMs) prevSignups++
    }
  }
  dayPoints.forEach((d, i) => (d.active = activeByDay[i].size))

  // ── Payments ──────────────────────────────────────────────────────────
  const payConfigured = Boolean(payments && (payments.configured.direct || payments.configured.platform))
  const inRange: Payment[] = []
  const paidByPerson = new Map<string, number>()
  let paidCents = 0
  let prevPaidCents = 0
  let failed = 0
  let refundedCents = 0
  // A real card run by a team or test account is still a test, not a sale.
  const fromTeam = (profileId: string | null) => {
    if (includeTeam || !profileId) return false
    return Boolean(byId.get(profileId)?.internal)
  }
  for (const pay of payments?.payments ?? []) {
    if (fromTeam(pay.profileId) || (!includeTeam && pay.identity && pay.identity !== 'real')) continue
    const ms = Date.parse(pay.t)
    const net = pay.status === 'failed' ? 0 : pay.amountCents - pay.refundedCents
    if (ms >= startMs && ms <= endMs) {
      inRange.push(pay)
      if (pay.status === 'failed') failed++
      else {
        paidCents += net
        refundedCents += pay.refundedCents
        const idx = dayIndex.get(slotKey(new Date(ms)))
        if (idx !== undefined) dayPoints[idx].revenueCents += net
        if (pay.profileId) paidByPerson.set(pay.profileId, (paidByPerson.get(pay.profileId) ?? 0) + net)
      }
    } else if (ms >= prevMs && ms <= prevEndMs) prevPaidCents += net
  }
  const subs = (payments?.subscriptions ?? []).filter((x) => !fromTeam(x.profileId))
  const isLive = (s: SubscriptionRow) => s.status === 'active' || s.status === 'trialing'
  const activeSubs = subs.filter(isLive)
  const inWindow = (isoStr: string | null) => {
    if (!isoStr) return false
    const ms = Date.parse(isoStr)
    return ms >= startMs && ms <= endMs
  }

  // ── People rows ───────────────────────────────────────────────────────
  const rows: PersonRow[] = people.map((person) => {
    const pp = perPerson.get(person.id)
    const lastSeenAt = later(person.lastSignInAt, pp?.lastAt ?? null)
    const isNew = person.signedUpAt ? Date.parse(person.signedUpAt) >= startMs : false
    let status: PersonStatus
    if (activeNow.has(person.id)) status = isNew ? 'new' : 'active'
    else if (isNew) status = 'new'
    else if (!lastSeenAt) status = 'never'
    else status = 'quiet'
    return {
      person,
      actions: pp?.actions ?? 0,
      tools: pp ? TOOLS.filter((t) => pp.tools.has(t.key)).map((t) => t.key) : [],
      lastSeenAt,
      lastAction: pp?.lastAction ?? null,
      status,
      paidCents: paidByPerson.get(person.id) ?? 0,
    }
  })
  rows.sort(
    (a, b) =>
      b.actions - a.actions || (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '') || a.person.name.localeCompare(b.person.name)
  )

  const tools: ToolStat[] = TOOLS.map((t) => {
    const a = toolAgg.get(t.key)!
    return {
      ...t,
      actions: a.actions,
      prevActions: a.prev,
      users: a.users.size,
      lastAt: a.lastAt,
      spark: a.spark,
      topPeople: Array.from(a.users.entries())
        .sort((x, y) => y[1] - x[1])
        .slice(0, 5)
        .map(([id, count]) => ({ id, name: byId.get(id)?.name ?? 'Unknown', count })),
      topActions: Array.from(a.acts.entries())
        .sort((x, y) => y[1] - x[1])
        .slice(0, 6)
        .map(([action, count]) => ({ action, count })),
    }
  })

  const everSignedIn = people.length - neverSignedIn
  const paying = people.filter((p) => p.paying).length
  const hiddenPeople = overview.people.length - people.length

  return {
    filters,
    rangeStart,
    rangeEnd,
    kpis: {
      active: { value: activeNow.size, prev: activePrev.size, spark: dayPoints.map((d) => d.active) },
      signedIn: { value: signedIn, prev: null, spark: signInSpark },
      signups: { value: signups, prev: prevSignups, spark: signupSpark },
      actions: { value: actions, prev: prevActions, spark: dayPoints.map((d) => d.actions) },
      revenue: payConfigured
        ? { value: paidCents, prev: prevPaidCents, spark: dayPoints.map((d) => d.revenueCents) }
        : null,
      mrrCents: payConfigured ? activeSubs.reduce((s, x) => s + x.monthlyCents, 0) : null,
      activeSubs: payConfigured ? activeSubs.length : null,
    },
    days: dayPoints,
    tools,
    heat,
    heatMax: Math.max(0, ...heat.flat()),
    people: rows,
    feed,
    funnel: [
      { label: 'Accounts', count: people.length, hint: 'Everyone with a UniteHQ login' },
      { label: 'Signed in at least once', count: everSignedIn, hint: 'Ever' },
      { label: `Active ${oneDay ? rangeText(filters, now) : `in the ${rangeText(filters, now)}`}`, count: activeNow.size, hint: 'Signed in or did something' },
      { label: 'Paying', count: paying, hint: 'A card is being billed' },
    ],
    hiddenTeam: { people: includeTeam ? 0 : hiddenPeople, actions: hiddenActions },
    totals: { accounts: people.length, neverSignedIn, paying },
    payments: {
      configured: payConfigured,
      inRange,
      paidCents,
      failed,
      refundedCents,
      newSubs: subs.filter((s) => inWindow(s.startedAt)),
      canceled: subs.filter((s) => inWindow(s.canceledAt)),
      atRisk: subs.filter((s) => s.status === 'past_due' || s.status === 'unpaid' || (isLive(s) && s.cancelAtPeriodEnd)),
      active: activeSubs,
    },
  }
}

/** Everything one person did in the loaded window, newest first. */
export function personTimeline(overview: OverviewPayload, personId: string): ActivityEvent[] {
  return overview.events.filter((e) => e.p === personId)
}

// ── Formatting ──────────────────────────────────────────────────────────

export function fmtInt(n: number): string {
  return n.toLocaleString('en-US')
}

export function fmtMoney(cents: number): string {
  const dollars = cents / 100
  return dollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

export function timeAgo(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'Never'
  const diff = now.getTime() - Date.parse(iso)
  if (diff < 60e3) return 'Just now'
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)}m ago`
  if (diff < DAY_MS) return `${Math.floor(diff / 3600e3)}h ago`
  if (diff < 30 * DAY_MS) return `${Math.floor(diff / DAY_MS)}d ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function deltaPct(metric: Metric): number | null {
  if (metric.prev === null) return null
  if (metric.prev === 0) return metric.value === 0 ? 0 : null
  return Math.round(((metric.value - metric.prev) / metric.prev) * 100)
}

// ── Revenue by period ───────────────────────────────────────────────────
//
// Calendar periods in the viewer's own time zone. Weeks start on Monday.
// "Net" = what was kept: successful charges minus refunds.

export type Grain = 'day' | 'week' | 'month' | 'year'

export interface RevenuePoint {
  key: string
  label: string
  /** Long label for tooltips and the table, e.g. "Week of Mon, Dec 1". */
  full: string
  cents: number
  count: number
  bySource: Record<SourceKey, number>
}

export interface PayerTotal {
  name: string
  cents: number
  count: number
}

export interface SourceTotal {
  key: SourceKey
  label: string
  color: string
  blurb: string
  cents: number
  count: number
  payers: PayerTotal[]
}

export type PeriodKey = 'lifetime' | 'year' | 'month' | 'week' | 'today'

export interface PeriodTotal {
  label: string
  cents: number
  count: number
  /** Same elapsed stretch of the previous period (fair comparison). null = no previous period. */
  prevToDateCents: number | null
  /** The whole previous period. */
  prevFullCents: number | null
  prevName: string
  spark: number[]
}

export interface RevenueSummary {
  lifetime: { cents: number; count: number; firstAt: string | null; refundedCents: number }
  today: PeriodTotal
  week: PeriodTotal
  month: PeriodTotal
  year: PeriodTotal
  series: Record<Grain, RevenuePoint[]>
  /** Revenue split by source for each headline period, biggest first. */
  sources: Record<PeriodKey, SourceTotal[]>
  /** Money collected outside Stripe (invoices marked paid by check or bank transfer), lifetime. */
  outsideCents: number
}

function startOfWeek(d: Date): Date {
  const day = startOfDay(d)
  const offset = (day.getDay() + 6) % 7 // Monday = 0
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - offset)
}

function startOf(grain: Grain, d: Date): Date {
  switch (grain) {
    case 'day':
      return startOfDay(d)
    case 'week':
      return startOfWeek(d)
    case 'month':
      return new Date(d.getFullYear(), d.getMonth(), 1)
    case 'year':
      return new Date(d.getFullYear(), 0, 1)
  }
}

/** Start of the period `n` steps after `start` (negative = before). Calendar-safe across DST. */
function shift(grain: Grain, start: Date, n: number): Date {
  switch (grain) {
    case 'day':
      return new Date(start.getFullYear(), start.getMonth(), start.getDate() + n)
    case 'week':
      return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7 * n)
    case 'month':
      return new Date(start.getFullYear(), start.getMonth() + n, 1)
    case 'year':
      return new Date(start.getFullYear() + n, 0, 1)
  }
}

function pointLabels(grain: Grain, start: Date): { label: string; full: string } {
  switch (grain) {
    case 'day':
      return {
        label: start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        full: start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
      }
    case 'week':
      return {
        label: start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        full: `Week of ${start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}`,
      }
    case 'month':
      return {
        label: start.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
        full: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      }
    case 'year':
      return { label: String(start.getFullYear()), full: String(start.getFullYear()) }
  }
}

/** How many buckets each chart shows, at most. Older periods stay in the lifetime total. */
const SERIES_LENGTH: Record<Grain, number> = { day: 30, week: 26, month: 24, year: 50 }

export function revenueSummary(
  overview: OverviewPayload,
  payments: PaymentsPayload,
  includeTeam: boolean,
  now: Date = new Date()
): RevenueSummary {
  const internal = new Set(overview.people.filter((p) => p.internal).map((p) => p.id))
  const kept: { ms: number; cents: number; source: SourceKey; payer: string }[] = []
  let outsideCents = 0
  let refundedCents = 0
  for (const pay of payments.payments) {
    if (pay.status === 'failed') continue
    if (!includeTeam && pay.profileId && internal.has(pay.profileId)) continue
    if (!includeTeam && pay.identity && pay.identity !== 'real') continue
    const ms = Date.parse(pay.t)
    if (Number.isNaN(ms) || ms > now.getTime()) continue
    refundedCents += pay.refundedCents
    const net = pay.amountCents - pay.refundedCents
    if (net <= 0) continue
    kept.push({ ms, cents: net, source: pay.source ?? 'other', payer: pay.payer || pay.name || pay.email || 'Unknown payer' })
    if (pay.method === 'outside') outsideCents += net
  }
  kept.sort((a, b) => a.ms - b.ms)
  const firstMs = kept.length ? kept[0].ms : null

  const emptySources = () =>
    Object.fromEntries(REVENUE_SOURCES.map((s) => [s.key, 0])) as Record<SourceKey, number>
  const sumBetween = (fromMs: number, toMs: number) => {
    let cents = 0
    let count = 0
    const bySource = emptySources()
    for (const k of kept) {
      if (k.ms >= fromMs && k.ms < toMs) {
        cents += k.cents
        count++
        bySource[k.source] += k.cents
      }
    }
    return { cents, count, bySource }
  }
  const sourcesBetween = (fromMs: number, toMs: number): SourceTotal[] => {
    const acc = new Map<SourceKey, { cents: number; count: number; payers: Map<string, PayerTotal> }>()
    for (const k of kept) {
      if (k.ms < fromMs || k.ms >= toMs) continue
      const a = acc.get(k.source) ?? { cents: 0, count: 0, payers: new Map() }
      a.cents += k.cents
      a.count++
      const p = a.payers.get(k.payer) ?? { name: k.payer, cents: 0, count: 0 }
      p.cents += k.cents
      p.count++
      a.payers.set(k.payer, p)
      acc.set(k.source, a)
    }
    return REVENUE_SOURCES.filter((s) => acc.has(s.key))
      .map((s) => {
        const a = acc.get(s.key)!
        return {
          ...s,
          cents: a.cents,
          count: a.count,
          payers: Array.from(a.payers.values()).sort((x, y) => y.cents - x.cents),
        }
      })
      .sort((x, y) => y.cents - x.cents)
  }

  const series = {} as Record<Grain, RevenuePoint[]>
  for (const grain of ['day', 'week', 'month', 'year'] as Grain[]) {
    const current = startOf(grain, now)
    let first = shift(grain, current, -(SERIES_LENGTH[grain] - 1))
    // Months and years start at the first payment instead of a run of empty bars.
    if ((grain === 'month' || grain === 'year') && firstMs !== null) {
      const firstPeriod = startOf(grain, new Date(firstMs))
      if (firstPeriod > first) first = firstPeriod
    }
    const points: RevenuePoint[] = []
    for (let start = first; start <= current; start = shift(grain, start, 1)) {
      const end = shift(grain, start, 1)
      const { cents, count, bySource } = sumBetween(start.getTime(), end.getTime())
      points.push({ key: `${grain}-${dayKey(start)}`, ...pointLabels(grain, start), cents, count, bySource })
    }
    series[grain] = points
  }

  const period = (grain: Grain, label: string, prevName: string): PeriodTotal => {
    const start = startOf(grain, now)
    const prevStart = shift(grain, start, -1)
    const elapsed = now.getTime() - start.getTime()
    const cur = sumBetween(start.getTime(), now.getTime() + 1)
    // Same elapsed stretch, never running past the end of the previous period.
    const prevToDateEnd = Math.min(prevStart.getTime() + elapsed + 1, start.getTime())
    const hasPrev = firstMs !== null && firstMs < start.getTime()
    return {
      label,
      cents: cur.cents,
      count: cur.count,
      prevToDateCents: hasPrev ? sumBetween(prevStart.getTime(), prevToDateEnd).cents : null,
      prevFullCents: hasPrev ? sumBetween(prevStart.getTime(), start.getTime()).cents : null,
      prevName,
      spark: series[grain === 'year' ? 'month' : grain === 'month' ? 'day' : 'day']
        .slice(grain === 'year' ? -12 : grain === 'month' ? -30 : grain === 'week' ? -7 : -14)
        .map((p) => p.cents),
    }
  }

  const life = sumBetween(Number.NEGATIVE_INFINITY, now.getTime() + 1)
  return {
    lifetime: {
      cents: life.cents,
      count: life.count,
      firstAt: firstMs === null ? null : new Date(firstMs).toISOString(),
      refundedCents,
    },
    today: period('day', 'Today', 'yesterday'),
    week: period('week', 'This week', 'last week'),
    month: period('month', 'This month', 'last month'),
    year: period('year', 'This year', 'last year'),
    series,
    sources: {
      lifetime: sourcesBetween(Number.NEGATIVE_INFINITY, now.getTime() + 1),
      year: sourcesBetween(startOf('year', now).getTime(), now.getTime() + 1),
      month: sourcesBetween(startOf('month', now).getTime(), now.getTime() + 1),
      week: sourcesBetween(startOf('week', now).getTime(), now.getTime() + 1),
      today: sourcesBetween(startOf('day', now).getTime(), now.getTime() + 1),
    },
    outsideCents,
  }
}
