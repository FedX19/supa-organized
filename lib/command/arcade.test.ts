import assert from 'node:assert/strict'
import test from 'node:test'
import { buildArcade, dropDoubleRounds, fundyAction, fundyDetail, issuePlace, OLD_ROUND } from './arcade.ts'
import type { ActivityEvent, ArcadeIssue, Person } from './types.ts'

const start = new Date('2026-12-21T00:00:00Z'), end = new Date('2026-12-28T12:00:00Z')
const day = '2026-12-27T20:00:00.000Z', old = '2026-11-01T00:00:00.000Z'
const person = (id: string, patch: Partial<Person> = {}): Person => ({
  id, name: id, email: null, kind: 'guardian', orgs: [], signedUpAt: day, lastSignInAt: day, internal: false, identity: 'real', access: null, paying: false, ...patch,
})
const ev = (p: string, a: string, d?: string, t = day): ActivityEvent => ({ p, t, tool: 'fundy', a, ...(d ? { d } : {}) })
const issue = (id: string, patch: Partial<ArcadeIssue> = {}): ArcadeIssue => ({
  id, app: 'md_arcade', message: id, activity: null, build: 'web', device: null, status: 'new', count: 1, firstSeenAt: day, lastSeenAt: day, ...patch,
})

test('new people are followed from sign-up to a finished round, without the team', () => {
  const people = [person('a'), person('b'), person('c', { lastSignInAt: null }), person('coach', { internal: true }), person('early', { signedUpAt: old })]
  const events = [ev('a', 'Opened Fundy Ball'), ev('a', fundyAction('infield'), 'SS'), ev('b', 'Opened Fundy Ball'), ev('coach', fundyAction('quiz')), ev('early', fundyAction('hitting')), ev('a', fundyAction('infield'), 'P', old)]
  const view = buildArcade({ people, events }, { start, end, includeTeam: false })
  assert.deepEqual(view.newAccounts, { signedUp: 3, confirmed: 2, opened: 2, played: 1 })
  assert.deepEqual([view.openedBy, view.playedBy, view.rounds], [3, 2, 2])
  assert.deepEqual(view.games.find((g) => g.name === 'FundyBall infield'), { name: 'FundyBall infield', rounds: 1, people: 1, details: [{ name: 'SS', rounds: 1 }] })
  assert.equal(buildArcade({ people, events }, { start, end, includeTeam: true }).rounds, 3)
})
test('a round saved in both tables counts once; an old-app round still counts', () => {
  const kept = dropDoubleRounds([ev('a', fundyAction('infield'), 'SS'), ev('a', OLD_ROUND, undefined, '2026-12-27T20:00:20.000Z'), ev('b', OLD_ROUND)])
  assert.deepEqual(kept.map((e) => e.p + e.a), ['a' + fundyAction('infield'), 'b' + OLD_ROUND])
})
test('problems: open first, then the most common, with failed sign-ups totalled', () => {
  const issues = [issue('done', { status: 'fixed', count: 90 }), issue('one'), issue('weak', { app: 'unitehq_web', count: 47 }), issue('gone', { lastSeenAt: old })]
  const view = buildArcade({ people: [person('t', { internal: true })], events: [], arcade: { issues, problems: [], teams: [{ id: '1', name: 'Mine', coachId: 't', createdAt: day, members: 2 }, { id: '2', name: 'Real', coachId: 'x', createdAt: day, members: 3 }] } }, { start, end, includeTeam: false })
  assert.deepEqual(view.issues.map((i) => i.id), ['weak', 'one', 'done'])
  assert.deepEqual([view.signupFailures, view.joined, view.teams.length], [47, 3, 1])
  assert.deepEqual([issuePlace(issues[2]), issuePlace(issue('x', { activity: 'fundyball' })), issuePlace(issue('x', { build: '8' }))], ['Sign-up', 'FundyBall website', 'MD Arcade app, build 8'])
})
test('quiz books and positions read as words', () => {
  assert.equal(fundyDetail('quiz', 'baseball:ncaa'), 'Baseball · College'); assert.equal(fundyDetail('quiz', 'baseball:ll-major'), 'Baseball · Little League major')
  assert.equal(fundyDetail('infield', 'SS'), 'SS'); assert.equal(fundyDetail('hitting', null), undefined)
})
