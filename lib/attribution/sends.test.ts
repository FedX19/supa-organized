import assert from 'node:assert/strict'
import test from 'node:test'
import { forwardSecretMatches } from './forward-secret.ts'
import { aggregateOrgs } from './orgs.ts'
import { parseSend, summarizeSends, type SendRecord } from './sends.ts'

const NOW = new Date('2026-12-05T16:00:00Z')

test('a send without a campaign is stored as an untracked plain link', () => {
  const r = parseSend({ org_code: 'll-plaza-little-league', step: 'E1', sent_at: '2026-11-23T12:21:00-05:00' }, NOW)
  assert.ok('row' in r)
  assert.equal(r.row.campaign, '')
  assert.equal(r.row.link_tracked, false)
  assert.equal(r.row.sent_at, '2026-11-23T17:21:00.000Z')
})

test('bad codes, dates and statuses are refused, not stored', () => {
  assert.ok('error' in parseSend({ org_code: 'Has Spaces' }, NOW))
  assert.ok('error' in parseSend({ org_code: 'll-a', sent_at: 'yesterday-ish' }, NOW))
  assert.ok('error' in parseSend({ org_code: 'll-a', sent_at: '2027-01-01T00:00:00Z' }, NOW))
  assert.ok('error' in parseSend({ org_code: 'll-a', status: 'opened' }, NOW))
  const ok = parseSend({ org_code: 'll-a', campaign: 'll-2026-12-03', status: 'Auto-reply' }, NOW)
  assert.ok('row' in ok && ok.row.status === 'auto_reply' && ok.row.link_tracked)
})

test('two emails to one league stay two sends on one row', () => {
  const sends: SendRecord[] = [
    { org_code: 'll-plaza-little-league', campaign: '', step: 'E1', sent_at: '2026-11-23T17:21:00Z', sender: null, link_tracked: false, landing_path: '/leagues' },
    { org_code: 'll-plaza-little-league', campaign: 'll-2026-11-23-e2', step: 'E2', sent_at: '2026-12-04T20:43:04Z', sender: null, link_tracked: true, landing_path: '/leagues#free-trial' },
    { org_code: 'll-denbigh-youth-baseball-league', campaign: '', step: 'E1', sent_at: '2026-11-27T14:21:00Z', sender: null, link_tracked: false, landing_path: '/leagues', status: 'bounced' },
  ]
  const summary = summarizeSends(sends)
  const plaza = summary.get('ll-plaza-little-league')
  assert.deepEqual(plaza && { count: plaza.count, untracked: plaza.untracked, steps: plaza.steps }, { count: 2, untracked: 1, steps: ['E1', 'E2'] })
  assert.equal(plaza?.last_sent, '2026-12-04T20:43:04Z')

  // Denbigh was never registered: it still gets a row from the send log.
  const rows = aggregateOrgs([], [{ code: 'll-plaza-little-league', name: 'Plaza LL', org_type: 'little_league', email: null, batch_date: '2026-12-04', campaign: 'll-2026-11-23-e2', path: '/leagues' }], summary)
  const denbigh = rows.find((r) => r.code === 'll-denbigh-youth-baseball-league')
  assert.equal(rows.length, 2)
  assert.equal(denbigh?.send_status, 'bounced')
  assert.equal(denbigh?.batch_date, '2026-11-27')
  assert.equal(rows.find((r) => r.code === 'll-plaza-little-league')?.batch_date, '2026-12-04')
})

test('forward secret tolerates a stray newline but nothing else', () => {
  assert.equal(forwardSecretMatches('abc123\n', 'abc123'), true)
  assert.equal(forwardSecretMatches(' abc123 ', 'abc123\n'), true)
  assert.equal(forwardSecretMatches('abc124', 'abc123'), false)
  assert.equal(forwardSecretMatches('', 'abc123'), false)
  assert.equal(forwardSecretMatches('abc123', ''), false)
})
