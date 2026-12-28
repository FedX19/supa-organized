import type { SourceKey } from './revenue-sources'
import type { IdentityKind } from '../identity'

/**
 * Command Center — shared shapes between the API and the UI.
 *
 * The API sends a compact raw payload (people + activity events + payments)
 * and the browser aggregates it. That keeps range and filter changes instant:
 * switching 7d → 30d never goes back to the server.
 */

export type ToolKey =
  | 'unite'
  | 'arcade'
  | 'fundy'
  | 'academy'
  | 'chat'
  | 'capture'
  | 'coach'
  | 'player'

export interface ToolDef {
  key: ToolKey
  label: string
  /** Fixed categorical slot. Colour follows the tool, never its rank. */
  color: string
  blurb: string
}

/**
 * Order is the colour-safety mechanism (validated dark palette, adjacent
 * pairs). Do not reorder or add a 9th — fold new things into an existing tool.
 */
export const TOOLS: ToolDef[] = [
  { key: 'unite', label: 'UniteHQ app', color: '#338ced', blurb: 'Signing in and moving around the main app' },
  { key: 'arcade', label: 'MD Arcade', color: '#e76624', blurb: 'Zone Hunter, Reaction+, ranked rounds, levels' },
  { key: 'fundy', label: 'Fundy Ball', color: '#00a888', blurb: 'Opens and finished rounds: infield, outfield, hitting, quiz' },
  { key: 'academy', label: 'MD Academy', color: '#d28e05', blurb: 'Course enrollments and lessons' },
  { key: 'chat', label: 'Chat', color: '#e24d8b', blurb: 'Messages sent in MD Chat and team threads' },
  { key: 'capture', label: 'MD Capture', color: '#0aac23', blurb: 'Clips sent to coaches and saved lesson clips' },
  { key: 'coach', label: 'Coach tools', color: '#9887ef', blurb: 'Practice plans, assistant, assessments, video reviews, documents' },
  { key: 'player', label: 'Player development', color: '#eb6263', blurb: 'Drills completed, player plans and player videos' },
]

export const TOOL_BY_KEY: Record<ToolKey, ToolDef> = Object.fromEntries(
  TOOLS.map((t) => [t.key, t])
) as Record<ToolKey, ToolDef>

export type PersonKind = 'coach' | 'mdc_member' | 'staff' | 'guardian' | 'orphan'

export const KIND_LABEL: Record<PersonKind, string> = {
  coach: 'Coach',
  mdc_member: 'MDC member',
  staff: 'Staff',
  guardian: 'Parent',
  orphan: 'No profile',
}

export interface Person {
  id: string
  name: string
  email: string | null
  kind: PersonKind
  orgs: string[]
  signedUpAt: string | null
  /** null = has never signed in. */
  lastSignInAt: string | null
  /** Platform admins and flagged test accounts — hidden by default. */
  internal: boolean
  /** real, test, admin or internal — see lib/identity.ts. internal above = not real. */
  identity: IdentityKind
  /** Human label for their MDC access, e.g. "MDC Individual · active". */
  access: string | null
  /** True only when a card is actually being billed (not comped / offline). */
  paying: boolean
  /** Where the account came from ("x", "facebook", "md_arcade app"). Missing for accounts made before 2026-12-28. */
  from?: string | null
  campaign?: string | null
}

/** One person, one app, one day (US Eastern). */
export interface AppUseRow { p: string; app: string; day: string; build: number | null; lastAt: string }

/** Something we did to grow, written down in Press Box. */
export interface GrowthNote { id: string; title: string; kind: string; campaign: string | null; happenedAt: string }

/** One browser session that reached a sign-up page. */
export interface SignupVisit { t: string; source: string | null; campaign: string | null }

/** One thing one person did. Keys are short because there can be thousands. */
export interface ActivityEvent {
  /** profile id (null when the row has no owner). */
  p: string | null
  /** ISO timestamp. */
  t: string
  tool: ToolKey
  /** Plain-English action, e.g. "Played Zone Hunter". */
  a: string
  /** Optional non-identifying detail, e.g. "Level 3". Never a child's name. */
  d?: string
}

export interface SourceHealth {
  table: string
  tool: ToolKey
  rows: number
  lastAt: string | null
  error?: string
}

/**
 * A league director's free trial, read from UniteHQ. `profileId` is set once
 * they confirm their email and the trial starts.
 */
export interface TrialRow {
  id: string
  email: string
  name: string | null
  league: string | null
  place: string | null
  teams: number | null
  phone: string | null
  /** Outreach code from the email link (?o=). null = found the page another way. */
  orgCode: string | null
  /** utm_source the director first arrived with, when known. */
  from: string | null
  selfServe: boolean
  requestedAt: string
  startedAt: string | null
  expiresAt: string | null
  endedEarly: boolean
  profileId: string | null
  /** They now direct a paying league. */
  converted: boolean
  /** From the trial's own email and code, so unconfirmed test signups are caught too. */
  identity: IdentityKind
}

export interface OverviewPayload {
  success: true
  generatedAt: string
  /** How far back `events` goes. */
  windowDays: number
  people: Person[]
  events: ActivityEvent[]
  /** authoritative | approximate | unavailable */
  signInSource: 'auth_admin_api' | 'activity_fallback' | 'unavailable'
  sources: SourceHealth[]
  warnings: string[]
  /** Free league trials, newest first. Missing on an older UniteHQ database. */
  trials?: TrialRow[]
  /** FundyBall teams and automatic error reports, for the Arcade page. */
  arcade?: ArcadeData
  /** Days each person opened each app. */
  appUse?: AppUseRow[]
  /** Visits to the sign-up pages, one per browser session. */
  signupVisits?: SignupVisit[]
}

/** An open FundyBall team. Counts only: players are never listed. */
export interface FundyTeamRow {
  id: string
  name: string
  coachId: string
  createdAt: string
  members: number
}

/** One problem, with every repeat added up. Message only, never who hit it. */
export interface ArcadeIssue {
  id: string
  app: string
  message: string
  activity: string | null
  build: string | null
  device: string | null
  status: string
  count: number
  firstSeenAt: string
  lastSeenAt: string
}

export interface ArcadeData {
  teams: FundyTeamRow[]
  issues: ArcadeIssue[]
  /** Set when a part could not be read, so an empty list is never mistaken for good news. */
  problems: string[]
}

export type PaymentStatus = 'paid' | 'failed' | 'refunded'

export interface Payment {
  id: string
  t: string
  amountCents: number
  refundedCents: number
  status: PaymentStatus
  email: string | null
  name: string | null
  description: string | null
  profileId: string | null
  account: string
  failure?: string | null
  /** Where the money came from — see lib/command/revenue-sources.ts. */
  source: SourceKey
  /** The person or organisation who paid, e.g. "Town of Cary". */
  payer: string
  /** card = charged through Stripe; outside = invoice marked paid outside Stripe (check, bank transfer). */
  method: 'card' | 'outside'
  /** From the payer's email. Payments by test or internal accounts are hidden by default. */
  identity: IdentityKind
}

/** A sent invoice nobody has paid yet. Not revenue until it is paid. */
export interface OutstandingInvoice {
  id: string
  number: string | null
  customer: string
  source: SourceKey
  amountCents: number
  sentAt: string
  dueAt: string | null
  summary: string | null
  account: string
}

export interface SubscriptionRow {
  id: string
  email: string | null
  name: string | null
  profileId: string | null
  status: string
  monthlyCents: number
  startedAt: string | null
  canceledAt: string | null
  cancelAtPeriodEnd: boolean
  currentPeriodEnd: string | null
  account: string
}

export interface PaymentsPayload {
  success: true
  generatedAt: string
  /** null = lifetime: every charge on the account. */
  windowDays: number | null
  configured: { direct: boolean; platform: boolean }
  payments: Payment[]
  subscriptions: SubscriptionRow[]
  outstanding: OutstandingInvoice[]
  warnings: string[]
}
