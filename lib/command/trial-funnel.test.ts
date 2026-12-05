import assert from 'node:assert/strict'
import test from 'node:test'
import { countTrialFunnel, type TrialFunnelEvent } from './trial-funnel.ts'
import { classifySessions } from '../attribution/visitor-kind.ts'

const now = Date.parse('2026-12-05T16:00:00Z')
const ago = (days: number, minutes = 0) => new Date(now - days * 864e5 + minutes * 6e4).toISOString()
const ev = (session: string, at: string, extra: Partial<TrialFunnelEvent> = {}): TrialFunnelEvent => ({
  created_at: at, property: 'website', event_type: 'page_view', path: '/leagues', session_id: session, is_bot: false, meta: {}, ...extra,
})

// A spread of visitors over 120 days: people, one-page visits, our agents, bots,
// and a person who started 40 days ago and came back yesterday.
const fixture: TrialFunnelEvent[] = []
for (let d = 0; d < 120; d += 3) {
  fixture.push(ev(`p${d}`, ago(d)), ev(`p${d}`, ago(d, 2), { path: '/pricing' }))
  if (d % 2 === 0) fixture.push(ev(`p${d}`, ago(d, 3), { event_type: 'cta_click', meta: { href: 'https://www.unite-hq.com/onboard/league/trial' } }))
  fixture.push(ev(`u${d}`, ago(d, 10)))
  fixture.push(ev(`a${d}`, ago(d, 20), { is_bot: true, meta: { actor: 'agent', ua_class: 'agent' } }))
  fixture.push(ev(`b${d}`, ago(d, 30), { is_bot: true, meta: { ua_class: 'crawler' } }))
}
fixture.push(ev('long', ago(40)), ev('long', ago(1), { path: '/about' }))
fixture.push(ev('travel', ago(5), { path: '/', landing_url: 'https://www.modern-day-coach.com/?o=tb-carolina-aces&c=travel-2026-11' }))

const verdicts = classifySessions(fixture)
const windowed = (days: number, buckets?: Parameters<typeof countTrialFunnel>[1]['buckets']) =>
  countTrialFunnel(fixture, { verdicts, buckets, since: ago(days) })

test('a longer window never counts fewer', () => {
  for (const buckets of [undefined, ['real', 'unconfirmed'], ['bot'], ['agent']] as const) {
    const c7 = windowed(7, buckets as never)
    const c30 = windowed(30, buckets as never)
    const c90 = windowed(90, buckets as never)
    for (const key of ['sawLeaguesPage', 'clickedTrial', 'openedForm', 'signedUp', 'started', 'sawTracked', 'sawUntracked'] as const) {
      assert.ok(c7[key] <= c30[key], `${key} 7 ≤ 30 (${buckets})`)
      assert.ok(c30[key] <= c90[key], `${key} 30 ≤ 90 (${buckets})`)
    }
  }
})

test('real only by default, with the other visitors counted beside it', () => {
  const c = windowed(30)
  // Days 0, 3, … 30 → 11 of each kind. The returning visitor's /leagues hit was 40 days ago,
  // and the one-page travel visit is unconfirmed, not real.
  assert.equal(c.sawLeaguesPage, 11)
  assert.equal(c.sawByBucket.agent, 11)
  assert.equal(c.sawByBucket.bot, 11)
  assert.equal(c.sawByBucket.unconfirmed, 12)
  assert.equal(c.clickedTrial, 6)
})

test('travel links that land on the homepage count, and untracked visits are visible', () => {
  const c = windowed(30, ['real', 'unconfirmed'])
  assert.equal(c.sawTracked, 1)
  assert.equal(c.sawUntracked, c.sawLeaguesPage - 1)
})
