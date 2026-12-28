import { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll } from '@/lib/metrics/fetch-all'
import { resolveIdentityGraph } from '@/lib/metrics/identity'
import { classifyIdentity, mergeIdentity, rulesFromEnv, type IdentityKind } from '../identity'
import { dropDoubleRounds, fundyAction, fundyDetail, OLD_ROUND } from './arcade'
import type { ActivityEvent, ArcadeData, AppUseRow, SignupVisit, OverviewPayload, Person, SourceHealth, ToolKey, TrialRow } from './types'

/**
 * Builds the "who did what" stream from the real saved records in UniteHQ.
 *
 * UniteHQ's own click telemetry (`user_activity`) only covers a handful of
 * screens. But almost everything a person does leaves a row somewhere with
 * their profile id and a timestamp: an Arcade round, a chat message, a clip
 * sent to a coach, a finished drill. This reads those rows — read-only, with
 * the connection the signed-in user already saved — and normalises them into
 * one activity stream. Nothing is written to UniteHQ and no schema changes.
 *
 * Privacy: only profile id, timestamp and a generic action are kept. Message
 * bodies, video titles and children's names are never selected.
 */

type Row = Record<string, unknown>

interface Source {
  table: string
  tool: ToolKey
  /** Column(s) holding the acting profile, first non-null wins. */
  profile: string[]
  /** Column used to window + order the query. */
  ts: string
  /** Preferred display timestamp when present (e.g. completed_at). */
  tsPrefer?: string
  action: string | ((row: Row) => string)
  extra?: string[]
  detail?: (row: Row) => string | undefined
  filter?: (q: any) => any
  /** For a table that covers several tools. */
  toolOf?: (row: Row) => ToolKey
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined

const titleCase = (v: unknown): string | undefined => {
  const s = str(v)
  if (!s) return undefined
  return s.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

const level = (row: Row) => (str(row.level) ? `Level ${str(row.level)}` : undefined)

const APP_OPENED: Record<string, string> = {
  md_arcade: 'Opened the MD Arcade iPhone app', md_arcade_web: 'Opened the MD Arcade website',
  md_capture: 'Opened the MD Capture iPhone app', unitehq_ios: 'Opened the UniteHQ iPhone app',
}

const SOURCES: Source[] = [
  // ── App launches (single sign-on hand-offs from UniteHQ) ────────────────
  { table: 'arcade_sso_codes', tool: 'arcade', profile: ['user_id'], ts: 'created_at', action: 'Opened MD Arcade' },
  { table: 'fundy_sso_codes', tool: 'fundy', profile: ['user_id'], ts: 'created_at', action: 'Opened Fundy Ball' },
  { table: 'academy_sso_codes', tool: 'academy', profile: ['user_id'], ts: 'created_at', action: 'Opened MD Academy' },
  {
    table: 'app_use_days', tool: 'unite', profile: ['profile_id'], ts: 'first_seen_at', tsPrefer: 'last_seen_at',
    toolOf: (r) => (r.app === 'md_capture' ? 'capture' : r.app === 'unitehq_ios' ? 'unite' : 'arcade'),
    action: (r) => APP_OPENED[String(r.app)] ?? 'Opened an app', extra: ['app', 'build'], detail: (r) => (str(r.build) ? `Build ${str(r.build)}` : undefined),
  },
  { table: 'md_chat_sso_codes', tool: 'chat', profile: ['user_id'], ts: 'created_at', action: 'Opened MD Chat' },

  // ── MD Arcade ───────────────────────────────────────────────────────────
  {
    table: 'arcade_reaction_rounds', tool: 'arcade', profile: ['profile_id'], ts: 'started_at', tsPrefer: 'completed_at',
    action: 'Played Reaction+', extra: ['mode', 'level'],
    detail: (r) => [titleCase(r.mode), level(r)].filter(Boolean).join(' · ') || undefined,
  },
  {
    table: 'arcade_zone_rounds', tool: 'arcade', profile: ['profile_id'], ts: 'created_at',
    action: 'Played Zone Hunter', extra: ['mode', 'pitches'],
    detail: (r) => [titleCase(r.mode), str(r.pitches) ? `${str(r.pitches)} pitches` : undefined].filter(Boolean).join(' · ') || undefined,
  },
  { table: 'arcade_zone_practice', tool: 'arcade', profile: ['profile_id'], ts: 'created_at', action: 'Zone Hunter practice' },
  {
    table: 'arcade_level_attempts', tool: 'arcade', profile: ['profile_id'], ts: 'created_at',
    action: (r) => (r.passed ? 'Passed an Arcade level' : 'Tried an Arcade level'), extra: ['game', 'passed', 'stage'],
    detail: (r) => [titleCase(r.game), str(r.stage) ? `Stage ${str(r.stage)}` : undefined].filter(Boolean).join(' · ') || undefined,
  },
  { table: 'arcade_ranked_rounds', tool: 'arcade', profile: ['profile_id'], ts: 'started_at', tsPrefer: 'completed_at', action: 'Played a ranked round', extra: ['level'], detail: level },
  { table: 'arcade_adult_ranked', tool: 'arcade', profile: ['profile_id'], ts: 'started_at', tsPrefer: 'completed_at', action: 'Played a ranked round (adult)', extra: ['level'], detail: level },
  { table: 'arcade_adult_practice', tool: 'arcade', profile: ['profile_id'], ts: 'created_at', action: 'Arcade practice (adult)', extra: ['level'], detail: level },
  { table: 'arcade_practice_sessions', tool: 'arcade', profile: ['profile_id'], ts: 'created_at', action: 'Arcade practice session', extra: ['game_key'], detail: (r) => titleCase(r.game_key) },

  // ── Fundy Ball ──────────────────────────────────────────────────────────
  {
    // Every finished round, for everyone who plays (since 2026-12-27).
    table: 'fundy_activity', tool: 'fundy', profile: ['profile_id'], ts: 'created_at',
    action: (r) => fundyAction(r.game), extra: ['game', 'detail'], detail: (r) => fundyDetail(r.game, r.detail),
  },
  {
    table: 'fundy_rounds', tool: 'fundy', profile: ['played_by_profile_id', 'profile_id'], ts: 'created_at', tsPrefer: 'completed_at',
    action: OLD_ROUND, extra: ['play_count'],
    detail: (r) => (str(r.play_count) ? `${str(r.play_count)} plays` : undefined),
  },

  // ── MD Academy ──────────────────────────────────────────────────────────
  { table: 'academy_enrollments', tool: 'academy', profile: ['user_id'], ts: 'created_at', action: 'Enrolled in a course' },
  {
    table: 'academy_lesson_progress', tool: 'academy', profile: ['user_id'], ts: 'updated_at',
    action: (r) => (r.completed_at ? 'Finished a lesson' : 'Watched a lesson'), extra: ['completed_at'],
  },

  // ── Chat ────────────────────────────────────────────────────────────────
  { table: 'md_chat_messages', tool: 'chat', profile: ['author_profile_id'], ts: 'created_at', action: 'Sent a chat message' },
  { table: 'md_chat_staff_direct_messages', tool: 'chat', profile: ['author_profile_id'], ts: 'created_at', action: 'Sent a staff message' },
  { table: 'thread_messages', tool: 'chat', profile: ['sender_profile_id'], ts: 'created_at', action: 'Sent a team message' },

  // ── MD Capture ──────────────────────────────────────────────────────────
  { table: 'motion_accounts', tool: 'capture', profile: ['profile_id'], ts: 'created_at', action: 'Set up MD Capture' },
  { table: 'motion_clip_submissions', tool: 'capture', profile: ['sender_profile_id'], ts: 'created_at', action: 'Sent a clip to a coach', extra: ['swing'], detail: (r) => titleCase(r.swing) },
  { table: 'motion_lesson_clips', tool: 'capture', profile: ['coach_profile_id'], ts: 'created_at', action: 'Saved a lesson clip', extra: ['swing'], detail: (r) => titleCase(r.swing) },

  // ── Coach tools ─────────────────────────────────────────────────────────
  { table: 'practice_plans', tool: 'coach', profile: ['created_by'], ts: 'created_at', action: 'Built a practice plan' },
  { table: 'coach_assistant_messages', tool: 'coach', profile: ['coach_id'], ts: 'created_at', action: 'Asked the coach assistant', filter: (q) => q.eq('role', 'user') },
  { table: 'assessments', tool: 'coach', profile: ['created_by_profile_id', 'coach_id'], ts: 'created_at', action: 'Submitted a player assessment' },
  { table: 'consultant_coach_recordings', tool: 'coach', profile: ['created_by_profile_id'], ts: 'created_at', action: 'Recorded a video review' },
  { table: 'documents', tool: 'coach', profile: ['uploaded_by'], ts: 'created_at', action: 'Uploaded a document' },

  // ── Player development ──────────────────────────────────────────────────
  { table: 'player_profile_videos', tool: 'player', profile: ['created_by_profile_id'], ts: 'created_at', action: 'Uploaded a player video' },
  { table: 'consultant_player_plan_drill_logs', tool: 'player', profile: ['completed_by_profile_id'], ts: 'completed_at', action: 'Completed a drill' },
  { table: 'mdc_offseason_daily_drill_completions', tool: 'player', profile: ['completed_by_profile_id'], ts: 'completed_at', action: 'Completed an offseason drill' },
  { table: 'mdc_individual_daily_drill_completions', tool: 'player', profile: ['completed_by_profile_id'], ts: 'completed_at', action: 'Completed a daily drill' },
]

/** `user_activity.event_details.feature` → which tool it counts toward. */
const FEATURE_TOOL: Record<string, { tool: ToolKey; label: string }> = {
  auth: { tool: 'unite', label: 'Signed in' },
  org_context: { tool: 'unite', label: 'Opened a workspace' },
  onboarding: { tool: 'unite', label: 'Onboarding' },
  announcements: { tool: 'unite', label: 'Announcements' },
  documents: { tool: 'unite', label: 'Documents' },
  marketplace: { tool: 'unite', label: 'Marketplace' },
  billing: { tool: 'unite', label: 'Billing' },
  chat: { tool: 'chat', label: 'Chat' },
  coach_assistant: { tool: 'coach', label: 'Coach assistant' },
  practice_plans: { tool: 'coach', label: 'Practice plans' },
  evaluations: { tool: 'coach', label: 'Assessments' },
  drill_library: { tool: 'coach', label: 'Drill library' },
  video_review: { tool: 'coach', label: 'Video review' },
  tools: { tool: 'coach', label: 'Coach tool settings' },
  workout_planner: { tool: 'coach', label: 'Workout planner' },
  routine_planner: { tool: 'coach', label: 'Daily routines' },
  player_plans: { tool: 'player', label: 'Player plans' },
  mdc_library: { tool: 'player', label: 'MDC library' },
}

async function collectSource(
  client: SupabaseClient,
  source: Source,
  sinceIso: string
): Promise<{ events: ActivityEvent[]; health: SourceHealth }> {
  const columns = Array.from(
    new Set([...source.profile, source.ts, ...(source.tsPrefer ? [source.tsPrefer] : []), ...(source.extra ?? [])])
  ).join(', ')

  const res = await fetchAll<Row>(client, source.table, {
    columns,
    orderBy: source.ts,
    filter: (q) => {
      const windowed = q.gte(source.ts, sinceIso)
      return source.filter ? source.filter(windowed) : windowed
    },
  })

  const events: ActivityEvent[] = []
  let lastAt: string | null = null
  for (const row of res.rows) {
    const t = str(source.tsPrefer ? row[source.tsPrefer] : undefined) ?? str(row[source.ts])
    if (!t) continue
    const p = source.profile.map((c) => str(row[c])).find(Boolean) ?? null
    const a = typeof source.action === 'function' ? source.action(row) : source.action
    const d = source.detail?.(row)
    const tool = source.toolOf?.(row) ?? source.tool
    events.push(d ? { p, t, tool, a, d } : { p, t, tool, a })
    if (!lastAt || t > lastAt) lastAt = t
  }

  return {
    events,
    health: {
      table: source.table,
      tool: source.tool,
      rows: events.length,
      lastAt,
      ...(res.error ? { error: res.error } : res.truncated ? { error: 'truncated' } : {}),
    },
  }
}

async function collectUserActivity(
  client: SupabaseClient,
  sinceIso: string
): Promise<{ events: ActivityEvent[]; health: SourceHealth }> {
  const res = await fetchAll<Row>(client, 'user_activity', {
    columns: 'profile_id, event_type, event_details, timestamp',
    orderBy: 'timestamp',
    filter: (q) => q.gte('timestamp', sinceIso),
  })
  const events: ActivityEvent[] = []
  let lastAt: string | null = null
  for (const row of res.rows) {
    const t = str(row.timestamp)
    if (!t) continue
    const details = (row.event_details ?? {}) as Row
    const feature = str(details.feature)
    const mapped = feature ? FEATURE_TOOL[feature] : undefined
    const p = str(row.profile_id) ?? null
    if (row.event_type === 'context_loaded') {
      events.push({ p, t, tool: 'unite', a: 'Opened UniteHQ' })
    } else {
      const label = mapped?.label ?? titleCase(feature) ?? 'Used a feature'
      const d = titleCase(details.action)
      const a = feature === 'auth' ? 'Signed in' : `Used ${label}`
      events.push(d ? { p, t, tool: mapped?.tool ?? 'unite', a, d } : { p, t, tool: mapped?.tool ?? 'unite', a })
    }
    if (!lastAt || t > lastAt) lastAt = t
  }
  return {
    events,
    health: {
      table: 'user_activity',
      tool: 'unite',
      rows: events.length,
      lastAt,
      ...(res.error ? { error: res.error } : {}),
    },
  }
}

async function fetchIdSet(client: SupabaseClient, table: string, column: string): Promise<Set<string>> {
  const res = await fetchAll<Row>(client, table, { columns: column, orderBy: column })
  return new Set(res.rows.map((r) => str(r[column])).filter((v): v is string => Boolean(v)))
}

function accessLabel(m: { status: string | null; billingMode: string | null; source: string | null } | undefined) {
  if (!m) return null
  const parts = ['MDC Individual', m.status ?? 'unknown']
  if (m.billingMode === 'offline') parts.push('comped')
  return parts.join(' · ')
}

/**
 * Free league trials and who has since become a paying league director.
 * Read-only. A database without the trial tables simply has no trials.
 */
async function collectTrials(client: SupabaseClient): Promise<TrialRow[]> {
  const rules = rulesFromEnv()
  const [trials, leagues] = await Promise.all([
    fetchAll<Row>(client, 'mdc_league_director_trials', {
      columns:
        'id, email, league_name, source, contact_name, phone, city, state, team_count, org_code, attribution, created_at, claimed_profile_id, claimed_at, expires_at, revoked_at',
      orderBy: 'created_at',
      ascending: false,
    }),
    fetchAll<Row>(client, 'mdc_league_agreements', {
      columns: 'director_profile_id, contact_email, status',
      orderBy: 'director_profile_id',
      filter: (q) => q.in('status', ['active', 'past_due']),
    }),
  ])
  if (trials.error) return []
  const payingIds = new Set<string>()
  const payingEmails = new Set<string>()
  for (const row of leagues.error ? [] : leagues.rows) {
    const id = str(row.director_profile_id)
    const email = str(row.contact_email)?.toLowerCase()
    if (id) payingIds.add(id)
    if (email) payingEmails.add(email)
  }
  return trials.rows.map((row) => {
    const email = str(row.email) ?? ''
    const profileId = str(row.claimed_profile_id) ?? null
    const attribution = (row.attribution && typeof row.attribution === 'object' ? row.attribution : {}) as Row
    return {
      id: str(row.id) ?? email,
      identity: classifyIdentity(email, str(row.org_code) ?? null, rules),
      email,
      name: str(row.contact_name) ?? null,
      league: str(row.league_name) ?? null,
      place: [str(row.city), str(row.state)].filter(Boolean).join(', ') || null,
      teams: typeof row.team_count === 'number' ? row.team_count : null,
      phone: str(row.phone) ?? null,
      orgCode: str(row.org_code) ?? null,
      from: str(attribution.utm_source) ?? null,
      selfServe: row.source === 'self_serve',
      requestedAt: str(row.created_at) ?? new Date(0).toISOString(),
      startedAt: str(row.claimed_at) ?? null,
      expiresAt: str(row.expires_at) ?? null,
      endedEarly: Boolean(row.revoked_at),
      profileId,
      converted: Boolean((profileId && payingIds.has(profileId)) || payingEmails.has(email.toLowerCase())),
    }
  })
}

/** Which days each person opened each app. Empty on a database without the table. */
async function collectAppUse(client: SupabaseClient, sinceIso: string): Promise<AppUseRow[]> {
  const res = await fetchAll<Row>(client, 'app_use_days', {
    columns: 'profile_id, app, day, build, last_seen_at', orderBy: 'last_seen_at', filter: (q) => q.gte('last_seen_at', sinceIso),
  })
  return res.error ? [] : res.rows.map((r) => ({
    p: String(r.profile_id), app: String(r.app), day: String(r.day), build: typeof r.build === 'number' ? r.build : null, lastAt: String(r.last_seen_at),
  }))
}

/** One row per browser session that reached a sign-up page, named by the first source seen in it. */
async function collectSignupVisits(client: SupabaseClient, sinceIso: string): Promise<SignupVisit[]> {
  const res = await fetchAll<Row>(client, 'mdc_tracking_events', {
    columns: 'created_at, session_id, source, campaign, referrer', orderBy: 'created_at', ascending: true,
    filter: (q) => q.eq('property', 'unite').eq('event_type', 'page_view').like('path', '/signup%').gte('created_at', sinceIso),
  })
  const seen = new Map<string, SignupVisit>()
  for (const r of res.error ? [] : res.rows) {
    const id = str(r.session_id)
    if (id && !seen.has(id)) seen.set(id, { t: String(r.created_at), source: str(r.source) ?? str(r.referrer) ?? null, campaign: str(r.campaign)?.toLowerCase() ?? null })
  }
  return Array.from(seen.values())
}

/** FundyBall teams and the automatic error reports. Read-only; no player names, no reporter ids. */
async function collectArcade(client: SupabaseClient, sinceIso: string): Promise<ArcadeData> {
  const [teams, members, reports] = await Promise.all([
    fetchAll<Row>(client, 'fundy_teams', { columns: 'id, name, coach_profile_id, created_at', orderBy: 'created_at', filter: (q) => q.is('closed_at', null) }),
    fetchAll<Row>(client, 'fundy_team_members', { columns: 'id, team_id', orderBy: 'id', filter: (q) => q.is('left_at', null) }),
    fetchAll<Row>(client, 'motion_reports', {
      columns: 'id, app, message, activity, app_build, device_model, status, occurrences, created_at, last_seen_at',
      orderBy: 'created_at',
      filter: (q) => q.in('app', ['md_arcade', 'md_capture', 'unitehq_ios', 'unitehq_web']).eq('source', 'auto').gte('last_seen_at', sinceIso),
    }),
  ])
  const count = new Map<string, number>()
  for (const m of members.rows) count.set(String(m.team_id), (count.get(String(m.team_id)) ?? 0) + 1)
  return {
    problems: [teams.error || members.error ? 'teams' : '', reports.error ? 'errors' : ''].filter(Boolean),
    teams: teams.rows.map((t) => ({
      id: String(t.id), name: str(t.name) ?? 'Team', coachId: String(t.coach_profile_id),
      createdAt: String(t.created_at), members: count.get(String(t.id)) ?? 0,
    })),
    issues: reports.rows.map((r) => ({
      id: String(r.id), app: String(r.app), message: str(r.message) ?? 'No message', activity: str(r.activity) ?? null,
      build: str(r.app_build) ?? null, device: str(r.device_model) ?? null, status: str(r.status) ?? 'new',
      count: Number(r.occurrences) || 1, firstSeenAt: String(r.created_at), lastSeenAt: str(r.last_seen_at) ?? String(r.created_at),
    })),
  }
}

export async function collectOverview(
  client: SupabaseClient,
  options: { windowDays: number; now?: Date }
): Promise<OverviewPayload> {
  const now = options.now ?? new Date()
  const sinceIso = new Date(now.getTime() - options.windowDays * 864e5).toISOString()

  const [appUse, signupVisits, arcade, trials, graph, admins, testUsers, clientsRes, activity, ...sourceResults] = await Promise.all([
    collectAppUse(client, sinceIso).catch(() => [] as AppUseRow[]),
    collectSignupVisits(client, sinceIso).catch(() => [] as SignupVisit[]),
    collectArcade(client, sinceIso).catch((): ArcadeData => ({ teams: [], issues: [], problems: ['teams', 'errors'] })),
    collectTrials(client).catch(() => [] as TrialRow[]),
    resolveIdentityGraph(client),
    fetchIdSet(client, 'platform_admins', 'user_id'),
    fetchIdSet(client, 'to_delete_test_users', 'id'),
    fetchAll<Row>(client, 'consultant_clients', {
      columns: 'id, subscriber_profile_id, subscription_status',
    }),
    collectUserActivity(client, sinceIso),
    ...SOURCES.map((s) => collectSource(client, s, sinceIso)),
  ])

  const payingClients = new Set(
    clientsRes.rows
      .filter((c) => c.subscription_status === 'active' || c.subscription_status === 'trialing')
      .map((c) => str(c.subscriber_profile_id))
      .filter((v): v is string => Boolean(v))
  )

  const rules = rulesFromEnv()
  const people: Person[] = graph.users.map((u) => {
    // Known lists win (an admin stays admin), then the email rules.
    const listed: IdentityKind = admins.has(u.profileId) ? 'admin' : testUsers.has(u.profileId) ? 'test' : 'real'
    const identity = mergeIdentity(listed, classifyIdentity(u.email, null, rules))
    const membershipPaying =
      u.membership?.status === 'active' && u.membership.billingMode !== 'offline'
    const coachClient = payingClients.has(u.profileId)
    return {
      id: u.profileId,
      name: u.fullName?.trim() || u.email?.split('@')[0] || 'Unnamed account',
      email: u.email,
      kind: u.kind,
      orgs: u.orgIds.map((id) => graph.orgs.get(id)?.name).filter((v): v is string => Boolean(v)),
      signedUpAt: u.signedUpAt?.toISOString() ?? null,
      lastSignInAt: u.lastSignInAt?.toISOString() ?? null,
      internal: identity !== 'real',
      identity,
      access: accessLabel(u.membership) ?? (coachClient ? 'Coach client · active' : null),
      paying: Boolean(membershipPaying || coachClient),
      from: u.signupFrom,
      campaign: u.signupCampaign,
    }
  })

  const all = [activity, ...sourceResults]
  const events = dropDoubleRounds(all.flatMap((r) => r.events)).sort((a, b) => (a.t < b.t ? 1 : -1))
  const sources = all.map((r) => r.health)

  const warnings = [...graph.warnings]
  for (const s of sources) {
    // A missing table just means that product isn't installed on this database.
    if (s.error && !/does not exist|schema cache/i.test(s.error)) {
      warnings.push(`${s.table}: ${s.error}`)
    }
  }

  return {
    success: true,
    generatedAt: now.toISOString(),
    windowDays: options.windowDays,
    people,
    events,
    signInSource: graph.signInSource,
    sources,
    warnings,
    trials,
    arcade,
    appUse,
    signupVisits,
  }
}
