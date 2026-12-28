import assert from 'node:assert/strict'
import test from 'node:test'
import { buildView, compareText, rangeOf, rangeText } from './aggregate.ts'
import type { OverviewPayload, Person } from './types.ts'

const now = new Date(2026, 11, 28, 11, 30)
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString()
const joined = (id: string, t: string): Person => ({ id, name: id, email: null, kind: 'guardian', orgs: [], signedUpAt: t, lastSignInAt: null, internal: false, identity: 'real', access: null, paying: false })
const overview = {
  people: [joined('a', at(28, 9)), joined('b', at(27, 10)), joined('c', at(27, 15)), joined('d', at(27, 15, 30)), joined('e', at(26, 23, 59))],
  events: [{ p: 'a', t: at(28, 9, 5), tool: 'fundy', a: 'Played' }, { p: 'b', t: at(27, 22), tool: 'fundy', a: 'Played' }],
} as unknown as OverviewPayload

test('today is compared with yesterday up to the same time, and drawn by the hour', () => {
  const v = buildView(overview, null, { days: 1, includeTeam: false }, now)
  assert.deepEqual([v.kpis.signups.value, v.kpis.signups.prev, v.kpis.active.value, v.kpis.active.prev], [1, 1, 1, 0])
  assert.equal(v.days.length, 24); assert.deepEqual([v.days[9].label, v.days[9].signups, v.days[9].active, v.days[13].label], ['9 AM', 1, 1, '1 PM'])
})
test('a past day is the whole day against the whole day before', () => {
  const v = buildView(overview, null, { days: 1, dayBack: 1, includeTeam: false }, now)
  assert.deepEqual([v.kpis.signups.value, v.kpis.signups.prev, v.days[15].signups, v.kpis.active.value], [3, 1, 2, 1])
})
test('longer ranges still end now', () => {
  const v = buildView(overview, null, { days: 7, dayBack: 3, includeTeam: false }, now)
  assert.deepEqual([v.kpis.signups.value, v.days.length, v.days[6].signups, v.days[5].signups], [5, 7, 1, 3])
  assert.equal(rangeOf({ days: 7, dayBack: 3 }, now).end, now)
  assert.deepEqual([rangeText({ days: 1 }, now), rangeText({ days: 1, dayBack: 1 }, now), rangeText({ days: 30 }, now), compareText({ days: 1 })], ['today', 'yesterday', 'last 30 days', 'yesterday by this time'])
})
