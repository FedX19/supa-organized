import assert from 'node:assert/strict'
import test from 'node:test'
import { advanceStatus, domainOf, normalizeStatus, parseReply } from './send-status.ts'
import { buildOrgEvents, sendBefore, type OrgEventInput } from './org-events.ts'
import type { SendRecord } from './sends.ts'

test('a status only moves forward and is safe to repeat', () => {
  assert.deepEqual(advanceStatus(null, 'auto_reply'), { status: 'auto_reply', changed: true })
  assert.deepEqual(advanceStatus('auto_reply', 'replied'), { status: 'replied', changed: true })
  assert.deepEqual(advanceStatus('replied', 'auto_reply'), { status: 'replied', changed: false })
  assert.deepEqual(advanceStatus('replied', 'replied'), { status: 'replied', changed: false })
  assert.deepEqual(advanceStatus('replied', 'opted_out'), { status: 'opted_out', changed: true })
  assert.equal(normalizeStatus('Auto-reply'), 'auto_reply')
  assert.equal(normalizeStatus('unsubscribed'), 'opted_out')
  assert.equal(normalizeStatus('opened'), null)
})

test('a reply keeps the sender domain, never the address', () => {
  assert.equal(domainOf('Jane Smith <president@csll.org>'), 'csll.org')
  assert.equal(domainOf('csll.org'), 'csll.org')
  assert.equal(domainOf('not an address'), null)
  const r = parseReply({ gmail_message_id: 'm1', org_code: 'll-steele-creek-little-league', kind: 'auto-reply', from: 'info@steelecreek.org', received_at: '2026-12-07T14:00:00Z' })
  assert.ok('row' in r)
  assert.equal(r.row.kind, 'auto_reply')
  assert.equal(r.row.from_domain, 'steelecreek.org')
  assert.equal(JSON.stringify(r.row).includes('info@'), false)
  assert.ok('error' in parseReply({ org_code: 'll-a', kind: 'human' }))
  assert.ok('error' in parseReply({ gmail_message_id: 'm2', org_code: 'll-a', kind: 'opened' }))
})

const send = (step: string, at: string, campaign = 'll-2026-12-07'): SendRecord => ({
  org_code: 'll-steele', campaign, step, sent_at: at, sender: 'tim', link_tracked: true, landing_path: '/leagues#free-trial',
})
const ev = (id: string, at: string, type = 'page_view', session = 's1'): OrgEventInput => ({
  id, created_at: at, event_type: type, path: '/leagues', property: 'website', session_id: session,
  landing_url: 'https://www.modern-day-coach.com/leagues?o=ll-steele&c=ll-2026-12-07&utm_content=button', campaign: null,
  content: null, device: 'mobile', city: 'Charlotte', region: 'NC', country: 'US', is_bot: false, meta: { ua_class: 'browser' },
})

test('each event says how long after which email it came', () => {
  const sends = [send('E1', '2026-12-07T13:58:00Z'), send('E2', '2026-12-10T14:00:00Z', 'll-2026-12-07-e2')]
  assert.equal(sendBefore(sends, '2026-12-07T13:57:30Z')?.step, 'E1', 'one minute of clock skew allowed')
  assert.equal(sendBefore(sends, '2026-12-01T00:00:00Z'), null)
  const scanner = { bucket: 'scanner', kind: 'scanner', confidence: 'confirmed', reason: 'Silent hit right after the send' }
  const real = { bucket: 'real', kind: 'human', confidence: 'confirmed', reason: 'Interacted with the page' }
  const { events, funnels } = buildOrgEvents(
    [
      { ev: ev('a', '2026-12-07T13:58:40Z', 'page_view', 'scan'), org_code: 'll-steele', verdict: scanner },
      { ev: ev('b', '2026-12-07T16:28:00Z'), org_code: 'll-steele', verdict: real },
      { ev: ev('c', '2026-12-07T16:29:00Z', 'cta_click'), org_code: 'll-steele', verdict: real },
    ],
    new Map([['ll-steele', sends]])
  )
  assert.equal(events[0].event_type, 'cta_click', 'newest first')
  assert.equal(events[2].minutes_since_send, 0.7)
  assert.equal(events[1].minutes_since_send, 150)
  assert.deepEqual(events[1].send, { step: 'E1', campaign: 'll-2026-12-07', sent_at: '2026-12-07T13:58:00Z' })
  assert.equal(events[1].utm_content, 'button')
  assert.equal(events[1].campaign, 'll-2026-12-07')
  const [f] = funnels
  assert.deepEqual(
    [f.sends, f.sessions, f.by_bucket, f.first_visit, f.first_real_visit, f.cta_click],
    [2, 2, { scanner: 1, real: 1 }, '2026-12-07T13:58:40Z', '2026-12-07T16:28:00Z', '2026-12-07T16:29:00Z']
  )
})
