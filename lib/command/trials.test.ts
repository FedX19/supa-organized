import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTrials, summarizeTrials, trialOrigin, trialsInRange } from './trials.ts'
import { countTrialFunnel } from './trial-funnel.ts'
import type { ActivityEvent, Person, TrialRow } from './types.ts'

const now = new Date('2026-12-10T12:00:00.000Z')
const at = (days: number) => new Date(now.getTime() + days * 864e5).toISOString()
const person = (id: string, internal = false): Person => ({
  id, name: `Person ${id}`, email: `${id}@league.org`, kind: 'guardian', orgs: [], signedUpAt: at(-5),
  lastSignInAt: at(-1), internal, access: null, paying: false,
})
const trial = (id: string, patch: Partial<TrialRow> = {}): TrialRow => ({
  id, email: `${id}@league.org`, name: null, league: 'Garner LL', place: 'Garner, NC', teams: 8, phone: null,
  orgCode: null, from: null, selfServe: true, requestedAt: at(-5), startedAt: null, expiresAt: null,
  endedEarly: false, profileId: null, converted: false, ...patch,
})
const ev = (p: string, t: string, tool: ActivityEvent['tool'], a: string): ActivityEvent => ({ p, t, tool, a })

test('a trial is waiting, in trial, ended or paying, and its usage counts only since it started', () => {
  const rows = buildTrials({
    people: [person('a'), person('b'), person('c'), person('me', true)],
    trials: [
      trial('waiting'),
      trial('a', { profileId: 'a', startedAt: at(-4), expiresAt: at(10), orgCode: 'll-garner' }),
      trial('b', { profileId: 'b', startedAt: at(-20), expiresAt: at(-6), requestedAt: at(-21) }),
      trial('c', { profileId: 'c', startedAt: at(-4), expiresAt: at(10), converted: true }),
      trial('me', { profileId: 'me', startedAt: at(-1), expiresAt: at(13) }),
      trial('ended-early', { profileId: 'a', startedAt: at(-4), expiresAt: at(10), endedEarly: true }),
    ],
    events: [
      ev('a', at(-3), 'coach', 'Built a practice plan'),
      ev('a', at(-3), 'coach', 'Built a practice plan'),
      ev('a', at(-2), 'arcade', 'Played Reaction+'),
      ev('a', at(-1), 'unite', 'Signed in'),
      ev('a', at(-30), 'academy', 'Watched a lesson'), // before the trial: not counted
    ],
  }, { now, includeTeam: false })
  const by = (id: string) => rows.find((row) => row.id === id)!
  assert.equal(rows.some((row) => row.id === 'me'), false, 'your own test signups are hidden by default')
  assert.equal(by('waiting').state, 'waiting')
  assert.equal(by('a').state, 'active')
  assert.equal(by('a').daysLeft, 10)
  assert.deepEqual(by('a').tools, ['coach', 'arcade'])
  assert.equal(by('a').actions, 4)
  assert.equal(by('a').lastAction, 'Signed in')
  assert.equal(by('b').state, 'ended')
  assert.equal(by('b').daysLeft, 0)
  assert.equal(by('c').state, 'paying')
  assert.equal(by('ended-early').state, 'ended')
  const summary = summarizeTrials(rows)
  assert.deepEqual(summary, { signedUp: 5, started: 4, activeNow: 1, usedATool: 2, paying: 1, waiting: 1 })
  assert.equal(trialsInRange(rows, new Date(at(-7))).length, 4)
  assert.equal(buildTrials({ people: [person('me', true)], trials: [trial('me', { profileId: 'me', startedAt: at(-1), expiresAt: at(13) })], events: [] }, { now, includeTeam: true }).length, 1)
})

test('where a trial came from is said in plain words', () => {
  assert.equal(trialOrigin({ orgCode: 'll-garner', from: 'email', selfServe: true }), 'Email link · ll-garner')
  assert.equal(trialOrigin({ orgCode: null, from: 'x', selfServe: true }), 'Website · x')
  assert.equal(trialOrigin({ orgCode: null, from: null, selfServe: true }), 'Website · no link code')
  assert.equal(trialOrigin({ orgCode: null, from: null, selfServe: false }), 'Invited by you')
})

test('the website funnel counts people once per step and never loses a signup', () => {
  const e = (event_type: string, patch: Record<string, unknown> = {}) => ({
    created_at: at(-1), property: 'website', event_type, path: '/leagues', session_id: 's1', meta: null, ...patch,
  })
  const trialMeta = { form_type: 'league_trial' }
  const counts = countTrialFunnel([
    e('page_view'), e('page_view'), e('page_view', { session_id: 's2' }), e('page_view', { path: '/pricing', session_id: 's3' }),
    e('page_view', { property: 'unite', path: '/leagues', session_id: 's4' }),
    e('cta_click', { meta: { href: 'https://app.unite-hq.com/onboard/league/trial?mdc_org=ll-garner' } }),
    e('cta_click', { meta: { href: 'https://app.unite-hq.com/onboard/league' }, session_id: 's2' }),
    e('form_submit', { property: 'unite', meta: trialMeta }),
    e('form_submit', { property: 'website', path: '/contact', meta: { form_type: 'league' } }),
    e('trial_requested', { property: 'unite', meta: trialMeta }),
    e('trial_requested', { property: 'unite', meta: trialMeta, session_id: 's9' }),
    e('trial_activated', { property: 'unite', meta: { ...trialMeta, org_code: 'll-garner' } }),
  ])
  assert.equal(counts.sawLeaguesPage, 2)
  assert.equal(counts.clickedTrial, 1)
  assert.equal(counts.openedForm, 2, 'a lost form-open beacon never shows fewer opens than signups')
  assert.equal(counts.signedUp, 2)
  assert.equal(counts.started, 1)
  assert.deepEqual(counts.startedByCode, { 'll-garner': 1 })
})

test('a test signup is hidden even before its email is confirmed', () => {
  const trial: TrialRow = {
    id: 't-test', email: 'federowt+jy19@gmail.com', name: 'Jim Yeager', league: 'Test LL', place: null, teams: null, phone: null,
    orgCode: 'test1234', from: null, selfServe: true, requestedAt: at(-1), startedAt: null, expiresAt: null, endedEarly: false,
    profileId: null, converted: false, identity: 'test',
  }
  const real: TrialRow = { ...trial, id: 't-real', email: 'director@league.org', orgCode: 'll-westfield', identity: 'real', name: 'Pat' }
  const overview = { trials: [trial, real], events: [], people: [] }
  const hidden = buildTrials(overview, { now, includeTeam: false })
  assert.deepEqual(hidden.map((row) => row.id), ['t-real'])
  const shown = buildTrials(overview, { now, includeTeam: true })
  assert.equal(shown.find((row) => row.id === 't-test')?.identity, 'test')
  assert.equal(summarizeTrials(hidden).signedUp, 1)
})

test('a claimed profile that is an admin hides the trial too', () => {
  const trial: TrialRow = {
    id: 't-admin', email: 'someone@league.org', name: null, league: null, place: null, teams: null, phone: null,
    orgCode: null, from: null, selfServe: true, requestedAt: at(-1), startedAt: at(-1), expiresAt: at(10), endedEarly: false,
    profileId: 'p-admin', converted: false, identity: 'real',
  }
  const admin: Person = { ...person('p-admin', true), identity: 'admin' }
  const rows = buildTrials({ trials: [trial], events: [], people: [admin] }, { now, includeTeam: true })
  assert.equal(rows[0].identity, 'admin')
  assert.equal(buildTrials({ trials: [trial], events: [], people: [admin] }, { now, includeTeam: false }).length, 0)
})
