import assert from 'node:assert/strict'
import test from 'node:test'
import { aggregateOrgs, codeForOrg, orgOutreachUrl } from './orgs.ts'
import type { AttributionEvent } from './types.ts'

test('codes and links stay free of email', () => {
  const code = codeForOrg('little_league', 'Westfield Little League')
  assert.equal(code, 'll-westfield-little-league')
  const url = orgOutreachUrl(code, 'll-nov-2026', '/leagues')
  assert.equal(url, 'https://www.modern-day-coach.com/leagues?o=ll-westfield-little-league&c=ll-nov-2026')
  assert.equal(url.includes('@'), false)
})

test('visited orgs roll up pages, sessions, and clicks', () => {
  const events: AttributionEvent[] = [
    {
      id: '1',
      created_at: '2026-11-27T15:00:00.000Z',
      property: 'website',
      event_type: 'page_view',
      path: '/leagues',
      session_id: 's1',
      campaign: 'll-nov-2026',
      meta: { org_code: 'll-westfield' },
    },
    {
      id: '2',
      created_at: '2026-11-27T15:05:00.000Z',
      property: 'website',
      event_type: 'page_view',
      path: '/contact',
      session_id: 's1',
      meta: { org_code: 'll-westfield' },
    },
    {
      id: '3',
      created_at: '2026-11-27T15:06:00.000Z',
      property: 'website',
      event_type: 'cta_click',
      path: '/leagues',
      session_id: 's1',
      meta: { org_code: 'll-westfield', href: 'https://app.unite-hq.com/onboard/league' },
    },
    {
      id: '4',
      created_at: '2026-11-27T16:00:00.000Z',
      property: 'website',
      event_type: 'page_view',
      path: '/leagues',
      session_id: 'bot',
      is_bot: true,
      meta: { org_code: 'tb-eastside' },
    },
  ]
  const rows = aggregateOrgs(events.filter((e) => !e.is_bot), [
    {
      code: 'll-westfield',
      name: 'Westfield Little League',
      org_type: 'little_league',
      email: 'president@westfield.example',
      batch_date: '2026-11-27',
      campaign: 'll-nov-2026',
      path: '/leagues',
    },
    {
      code: 'tb-eastside',
      name: 'Eastside Elite',
      org_type: 'travel',
      email: 'info@eastside.example',
      batch_date: '2026-11-27',
      campaign: 'tb-nov-2026',
      path: '/leagues',
    },
  ])
  const west = rows.find((r) => r.code === 'll-westfield')
  const east = rows.find((r) => r.code === 'tb-eastside')
  assert.ok(west)
  assert.equal(west.visited, true)
  assert.equal(west.page_views, 2)
  assert.equal(west.sessions, 1)
  assert.deepEqual(west.pages, ['/contact', '/leagues'])
  assert.equal(west.clicked_signup, true)
  assert.equal(west.clicked_unite, true)
  assert.equal(west.in_registry, true)
  assert.ok(east)
  assert.equal(east.visited, false)
  assert.equal(rows[0]?.code, 'll-westfield')
})

test('the free league trial funnel rolls up by outreach code', () => {
  const at = (minute: number) => `2026-12-05T15:${String(minute).padStart(2, '0')}:00.000Z`
  const trial = (id: string, event_type: string, minute: number, code: string): AttributionEvent => ({
    id, created_at: at(minute), property: 'unite', event_type, path: '/onboard/league/trial',
    meta: { org_code: code, form_type: 'league_trial' },
  })
  const rows = aggregateOrgs(
    [
      trial('1', 'form_start', 1, 'll-garner'),
      trial('2', 'form_submit', 2, 'll-garner'),
      trial('3', 'trial_requested', 3, 'll-garner'),
      trial('4', 'trial_activated', 9, 'll-garner'),
      trial('5', 'form_start', 4, 'll-apex'),
      trial('6', 'trial_requested', 5, 'll-cary'),
      // A contact form submit is a signup click, not a trial.
      { id: '7', created_at: at(6), property: 'website', event_type: 'form_submit', path: '/contact', meta: { org_code: 'll-wake', form_type: 'league' } },
    ],
    [],
  )
  const by = (code: string) => rows.find((row) => row.code === code)!
  assert.equal(by('ll-garner').trial_form_started, true)
  assert.equal(by('ll-garner').trial_requested, at(2))
  assert.equal(by('ll-garner').trial_activated, at(9))
  assert.equal(by('ll-garner').clicked_signup, true)
  assert.equal(by('ll-apex').trial_form_started, true)
  assert.equal(by('ll-apex').trial_requested, null)
  assert.equal(by('ll-cary').trial_requested, at(5))
  assert.equal(by('ll-cary').trial_activated, null)
  assert.equal(by('ll-wake').trial_form_started, false)
  assert.equal(by('ll-wake').trial_requested, null)
  assert.equal(by('ll-wake').clicked_signup, true)
})
