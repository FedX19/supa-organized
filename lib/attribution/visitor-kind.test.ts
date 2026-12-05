import assert from 'node:assert/strict'
import test from 'node:test'
import { classifySession, classifySessions, describeBuckets, emptyBucketCounts, parseBuckets, type VisitEvent } from './visitor-kind.ts'

const t = (iso: string) => new Date(iso).toISOString()
const pv = (at: string, extra: Partial<VisitEvent> = {}): VisitEvent => ({
  created_at: t(at), event_type: 'page_view', path: '/leagues', session_id: 's1', property: 'website', is_bot: false, meta: {}, ...extra,
})

test('our own devices and agents are never counted as people', () => {
  assert.equal(classifySession([pv('2026-12-04T15:00:00Z', { meta: { actor: 'internal' } })]).bucket, 'internal')
  assert.equal(classifySession([pv('2026-12-04T15:00:00Z', { landing_url: 'https://www.modern-day-coach.com/leagues?mdc_internal=1' })]).bucket, 'internal')
  assert.equal(classifySession([pv('2026-12-04T15:00:00Z', { meta: { actor: 'agent', ua_class: 'agent' }, is_bot: true })]).bucket, 'agent')
  assert.equal(classifySession([pv('2026-12-04T15:00:00Z', { landing_url: 'https://x.com/leagues?o=ll-a&mdc_agent=1' })]).bucket, 'agent')
})

test('test outreach codes are test', () => {
  const v = classifySession([pv('2026-12-04T15:00:00Z', { landing_url: 'https://x.com/leagues?o=test1234&c=x' }), pv('2026-12-04T15:01:00Z', { path: '/pricing' })])
  assert.equal(v.bucket, 'test')
})

test('bots and scanners by their arrival class', () => {
  assert.equal(classifySession([pv('2026-12-04T15:00:00Z', { is_bot: true, meta: { ua_class: 'crawler' } })]).bucket, 'bot')
  assert.equal(classifySession([pv('2026-12-04T15:00:00Z', { is_bot: true, meta: { ua_class: 'security_scanner' } })]).bucket, 'scanner')
})

test('a silent hit right after the send is a suspected scanner; a reader is a person', () => {
  const sends = [{ org_code: 'll-dilworth', sent_at: t('2026-12-04T15:43:00Z') }]
  const code = { landing_url: 'https://www.modern-day-coach.com/leagues?o=ll-dilworth&c=e2' }
  const scanner = classifySession([pv('2026-12-04T15:43:40Z', code)], { sends })
  assert.equal(scanner.bucket, 'scanner')
  assert.equal(scanner.confidence, 'unconfirmed')
  // Same timing, but they clicked: a person.
  const reader = classifySession([pv('2026-12-04T15:43:40Z', code), pv('2026-12-04T15:44:10Z', { ...code, event_type: 'cta_click', meta: { href: '/onboard/league/trial' } })], { sends })
  assert.equal(reader.bucket, 'real')
  // A silent hit an hour later is unconfirmed, not a scanner.
  assert.equal(classifySession([pv('2026-12-04T16:43:40Z', code)], { sends }).bucket, 'unconfirmed')
  // A different league's send does not count.
  assert.equal(classifySession([pv('2026-12-04T15:43:40Z', code)], { sends: [{ org_code: 'll-other', sent_at: sends[0].sent_at }] }).bucket, 'unconfirmed')
})

test('two pages, or a click, confirms a person', () => {
  assert.equal(classifySession([pv('2026-11-26T14:35:52Z'), pv('2026-11-26T14:37:10Z', { path: '/pricing' })]).bucket, 'real')
  assert.equal(classifySession([pv('2026-11-26T14:35:52Z')]).bucket, 'unconfirmed')
  assert.equal(classifySession([pv('2026-11-26T14:35:52Z'), pv('2026-11-26T14:35:53Z', { event_type: 'engaged' })]).bucket, 'real')
})

test('sessions are judged on all their events, and anonymous hits stand alone', () => {
  const events = [pv('2026-12-01T10:00:00Z'), pv('2026-12-01T10:02:00Z', { path: '/about' }), pv('2026-12-01T11:00:00Z', { session_id: null }), pv('2026-12-01T11:00:00Z', { session_id: null })]
  const verdicts = classifySessions(events)
  assert.equal(verdicts.size, 3)
  assert.equal(verdicts.get('s1')?.bucket, 'real')
})

test('filters and summaries', () => {
  assert.deepEqual(parseBuckets(null), ['real'])
  assert.deepEqual(parseBuckets('real, bot,nonsense,bot'), ['real', 'bot'])
  const counts = { ...emptyBucketCounts(), real: 9, internal: 38, bot: 344 }
  assert.equal(describeBuckets(counts), '391 visits: 9 real, 38 internal, 344 bots')
})
