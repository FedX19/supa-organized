import assert from 'node:assert/strict'
import test from 'node:test'
import { appCards, buildJourneys, growthSummary, marketingRows, pct, sourceKey, taggedLink, retentionRows } from './growth.ts'
import type { ActivityEvent, AppUseRow, Person } from './types.ts'

const now = new Date(2026, 11, 28, 12), at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString()
const person = (id: string, joined: number, patch: Partial<Person> = {}): Person => ({
  id, name: id, email: null, kind: 'guardian', orgs: [], signedUpAt: at(joined), lastSignInAt: at(joined), internal: false, identity: 'real', access: null, paying: false, ...patch,
})
const ev = (p: string, day: number, a = 'Played FundyBall infield', hour = 12): ActivityEvent => ({ p, t: at(day, hour), tool: 'fundy', a })

test('coming back means a later day, and people who joined today are not judged yet', () => {
  const people = [person('back', 26), person('once', 26), person('signin', 26, { lastSignInAt: at(27) }), person('today', 28), person('team', 26, { internal: true })]
  const j = buildJourneys(people, [ev('back', 26), ev('back', 27), ev('once', 26, undefined, 23), ev('today', 28), ev('team', 27)], false)
  assert.deepEqual(growthSummary(j, new Date(2026, 11, 22), now, now), { joined: 4, cameBack: { count: 2, of: 3 }, active: 4, returningActive: 0, paying: 0 })
  assert.equal(growthSummary(buildJourneys(people, [], true), new Date(2026, 11, 22), now, now).joined, 5)
})
test('weeks start on Monday and a rate waits until everyone in it had the chance', () => {
  // Dec 7 and 13 2026 are the Monday and Sunday of one week; Dec 14 starts the next.
  const j = buildJourneys([person('a', 7), person('b', 13), person('c', 14), person('d', 27)], [ev('a', 16), ev('b', 14), ev('c', 27)], false)
  const [w21, w14, w7] = retentionRows(j, now, 'week')
  assert.deepEqual([w21.joined, w14.joined, w7.joined], [1, 1, 2]); assert.equal(w7.start.getDate(), 7)
  assert.deepEqual(w7.secondWeek, { count: 1, of: 2 }); assert.deepEqual(w7.cameBack, { count: 2, of: 2 })
  assert.deepEqual([pct(w21.secondWeek), pct(w21.stillHere), pct(w14.stillHere)], [null, null, 100])
})
test('marketing rows join visits and accounts under one source and campaign', () => {
  const j = buildJourneys([person('a', 26, { from: 'x', campaign: 'dec', paying: true }), person('b', 26, { from: 'x', campaign: 'dec' }), person('old', 26)], [ev('a', 26), ev('a', 27)], false)
  const rows = marketingRows(j, [{ t: at(26), source: 't.co', campaign: 'dec' }, { t: at(26), source: 'mdarcade.app', campaign: null }, { t: at(1), source: 'x', campaign: null }], new Date(2026, 11, 22), now, now)
  assert.deepEqual(rows[0], { key: 'x', campaign: 'dec', visits: 1, joined: 2, used: 1, played: 1, cameBack: { count: 1, of: 2 }, paying: 1 })
  assert.deepEqual(rows.slice(1).map((r) => [r.key, r.visits, r.joined]), [['unknown', 0, 1], ['direct', 1, 0]])
  assert.equal(sourceKey('com.twitter.android'), 'x'); assert.equal(sourceKey('l.facebook.com'), 'facebook'); assert.equal(sourceKey('netflix.com'), 'netflix.com')
})
test('app cards count people, returners and the newest build each person has', () => {
  const row = (p: string, day: string, build: number | null, app = 'md_arcade'): AppUseRow => ({ p, app, day, build, lastAt: day + 'T12:00:00Z' })
  const card = appCards([row('a', '2026-12-26', 9), row('a', '2026-12-27', 10), row('b', '2026-12-27', null), row('c', '2026-12-28', 10), row('t', '2026-12-27', 11), row('a', '2026-12-27', null, 'md_arcade_web')], [person('t', 1, { internal: true })], new Date(2026, 11, 22), now, now, false)[0]
  assert.deepEqual([card.people, card.fresh, card.cameBack], [3, 3, { count: 1, of: 2 }])
  assert.deepEqual(card.builds, [{ build: 'Build 10', people: 2 }, { build: 'Build not known', people: 1 }])
  assert.deepEqual(card.spark.slice(-3), [1, 2, 1])
})
test('a tagged link is tidy and keeps the page it goes to', () => {
  assert.equal(taggedLink('https://mdarcade.app/fundyball/', 'x', ' Rules Quiz! '), 'https://mdarcade.app/fundyball/?utm_source=x&utm_campaign=rules-quiz')
  assert.equal(taggedLink('https://mdarcade.app/', 'x', ''), 'https://mdarcade.app/?utm_source=x')
})
test('one chosen day counts only that day, and next-day return waits for the day to end', () => {
  const j = buildJourneys([person('a', 26), person('b', 27), person('c', 28)], [ev('a', 27), ev('b', 28), ev('c', 28)], false)
  const the27th = new Date(2026, 11, 27)
  const s = growthSummary(j, the27th, new Date(2026, 11, 27, 23, 59), now)
  assert.deepEqual([s.joined, s.active, s.returningActive, s.cameBack], [1, 2, 1, { count: 1, of: 1 }])
  const rows = retentionRows(j, now, 'day')
  assert.deepEqual(rows.map((r) => r.start.getDate()), [28, 27, 26])
  assert.deepEqual([rows[2].nextDay, pct(rows[1].nextDay), rows[1].cameBack], [{ count: 1, of: 1 }, null, { count: 1, of: 1 }])
})
