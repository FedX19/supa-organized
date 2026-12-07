import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCampaignReport, type CampaignEventFacts } from './campaigns.ts'
import type { SendRecord } from './sends.ts'

const send = (org: string, campaign: string, step: string, at: string, tracked = true, path = '/leagues#free-trial'): SendRecord => ({
  org_code: org, campaign, step, sent_at: at, sender: 'tim', link_tracked: tracked, landing_path: path,
})
const ev = (org: string, at: string, type = 'page_view', clicked = false): CampaignEventFacts => ({
  org_code: org, created_at: at, event_type: type, property: 'website', clicked,
})

test('a batch with no visits still shows, with its campaign and step', () => {
  const sends = [
    ...['ll-a', 'll-b', 'll-c'].map((o) => send(o, 'll-2026-12-01-e2', 'E2 (visual v7)', '2026-12-06T18:15:12Z')),
  ]
  const [row] = buildCampaignReport(sends, [])
  assert.equal(row.campaign, 'll-2026-12-01-e2')
  assert.equal(row.step, 'E2 (visual v7)')
  assert.equal(row.emailed, 3)
  assert.equal(row.visited, 0)
  assert.equal(row.trial_offer, true)
})

test('a visit goes to the latest email before it, once per league', () => {
  const sends = [
    send('ll-a', 'll-2026-12-01', 'E1', '2026-12-01T16:58:00Z', true, '/leagues'),
    send('ll-a', 'll-2026-12-01-e2', 'E2 (visual v7)', '2026-12-06T18:15:12Z'),
    send('ll-b', 'll-2026-12-01', 'E1', '2026-12-01T16:58:00Z', true, '/leagues'),
  ]
  const events = [
    ev('ll-a', '2026-12-02T10:00:00Z'),
    ev('ll-a', '2026-12-06T19:00:00Z'),
    ev('ll-a', '2026-12-06T19:01:00Z'),
    ev('ll-a', '2026-12-06T19:02:00Z', 'cta_click', true),
    ev('ll-a', '2026-12-06T19:05:00Z', 'trial_requested'),
    ev('ll-b', '2026-11-30T10:00:00Z'),
  ]
  const rows = buildCampaignReport(sends, events)
  const e1 = rows.find((r) => r.step === 'E1')!
  const e2 = rows.find((r) => r.step.startsWith('E2'))!
  assert.deepEqual([e1.emailed, e1.visited, e1.clicked], [2, 1, 0])
  assert.deepEqual([e2.emailed, e2.visited, e2.clicked, e2.trials], [1, 1, 1, 1])
  assert.equal(rows[0], e2, 'newest batch first')
})

test('plain-link emails never collect visits', () => {
  const sends = [
    send('ll-a', '', 'E1', '2026-11-23T17:20:00Z', false, '/leagues'),
    send('ll-a', 'll-2026-11-23-e2', 'E2', '2026-12-04T20:42:39Z'),
  ]
  const rows = buildCampaignReport(sends, [ev('ll-a', '2026-11-25T12:00:00Z'), ev('ll-a', '2026-12-05T12:00:00Z')])
  const plain = rows.find((r) => r.campaign === '')!
  const e2 = rows.find((r) => r.step === 'E2')!
  assert.equal(plain.tracked, false)
  assert.equal(plain.visited, 0)
  assert.equal(e2.visited, 1)
})
