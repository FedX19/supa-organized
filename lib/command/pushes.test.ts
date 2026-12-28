import assert from 'node:assert/strict'
import test from 'node:test'
import { buildJourneys } from './growth.ts'
import { readNote } from './growth-notes.ts'
import { buildPushes, growthDays, median, organicPace, pushResults } from './pushes.ts'
import type { ActivityEvent, GrowthNote, Person } from './types.ts'

const now = new Date(2026, 11, 28, 12), at = (d: number) => new Date(2026, 11, d, 12).toISOString()
let n = 0
const people = (day: number, count: number, from: string | null, campaign: string | null = null): Person[] => Array.from({ length: count }, () => ({
  id: `p${n++}`, name: '', email: null, kind: 'guardian', orgs: [], signedUpAt: at(day), lastSignInAt: null, internal: false, identity: 'real', access: null, paying: false, from, campaign,
}))
const note = (id: string, day: number, campaign: string | null = null): GrowthNote => ({ id, title: id, kind: 'post', campaign, happenedAt: at(day) })
const crowd = [...Array.from({ length: 14 }, (_, i) => people(6 + i, 2, 'direct')).flat(), ...people(20, 9, 'x', 'video'), ...people(20, 3, 'direct'), ...people(21, 4, 'x', 'video'), ...people(27, 5, null), ...people(28, 6, 'x')]
const events: ActivityEvent[] = [{ p: crowd.find((p) => p.campaign === 'video')!.id, t: at(22), tool: 'fundy', a: 'Played' }]
const journeys = buildJourneys(crowd, events, false)

test('a push is judged over two days against the usual before it', () => {
  const [flyer, video] = pushResults(journeys, buildPushes(journeys, [{ t: at(20), source: 't.co', campaign: 'Video' }], [note('flyer', 28)]), now)
  assert.deepEqual([video.title, video.source, video.joined, video.usual, video.extra, video.onLink], ['video', 'x', 16, 4, 12, 13])
  assert.deepEqual([video.cameBack, video.counting, video.alongside], [{ count: 1, of: 13 }, false, []])
  assert.deepEqual([flyer.joined, flyer.usual, flyer.onLink, flyer.counting, flyer.cameBack.of], [6, 2, null, true, 0])
})
test('a written note takes over its link, and same-day pushes name each other', () => {
  const pushes = buildPushes(journeys, [], [note('My video', 20, 'video'), note('Email', 21)])
  assert.deepEqual(pushes.map((p) => p.title), ['Email', 'My video'])
  assert.deepEqual(pushResults(journeys, pushes, now).map((p) => p.alongside), [['My video'], ['Email']])
})
test('organic, linked and unsaved arrivals are kept apart by day', () => {
  const days = growthDays(journeys, [], now, 14)
  assert.equal(days.length, 14)
  assert.deepEqual(days.filter((d) => d.total).slice(-4).map((d) => [d.linked, d.organic, d.unknown]), [[9, 3, 0], [4, 0, 0], [0, 0, 5], [0, 6, 0]])
  assert.deepEqual(organicPace(journeys, now), { now: 0, before: 2, since: 22 }); assert.equal(median([1, 9, 2, 4]), 3)
})
test('a note needs words and a real day', () => {
  const read = readNote({ title: '  Posted   it ', happenedAt: at(27), kind: 'nope', campaign: 'Rules Quiz!' }, now.getTime())
  assert.deepEqual('note' in read && [read.note.title, read.note.kind, read.note.campaign], ['Posted it', 'other', 'rules-quiz'])
  for (const bad of [null, { title: '' , happenedAt: at(27) }, { title: 'x', happenedAt: 'soon' }, { title: 'x', happenedAt: '2030-01-01' }]) assert.ok('error' in readNote(bad, now.getTime()))
})
