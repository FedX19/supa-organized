import assert from 'node:assert/strict'
import test from 'node:test'
import { canonicalEmail, classifyIdentity, rulesFromEnv } from './identity.ts'

test('mailboxes ignore case, +tags and Gmail dots', () => {
  assert.equal(canonicalEmail(' Fed.Erowt+JY19@GMail.com '), 'federowt@gmail.com')
  assert.equal(canonicalEmail('jo.smith+x@league.org'), 'jo.smith@league.org')
  assert.equal(canonicalEmail('not-an-email'), null)
})

test("Tim's inboxes, admin and staff are never real", () => {
  assert.equal(classifyIdentity('federowt@gmail.com'), 'test')
  assert.equal(classifyIdentity('federowt+jy19@gmail.com'), 'test')
  assert.equal(classifyIdentity('fed.erowt+anything@gmail.com'), 'test')
  assert.equal(classifyIdentity('tfederowicz@modern-day-coach.com'), 'admin')
  assert.equal(classifyIdentity('zvincej@modern-day-coach.com'), 'internal')
  assert.equal(classifyIdentity('ZVincej@Modern-Day-Coach.com'), 'internal')
})

test('a test outreach code marks an otherwise real signup as test', () => {
  assert.equal(classifyIdentity('director@league.org', 'test1234'), 'test')
  assert.equal(classifyIdentity(null, 'test-ll'), 'test')
  assert.equal(classifyIdentity('director@league.org', 'll-westfield'), 'real')
  // "test" in the middle of a code is not a test link.
  assert.equal(classifyIdentity('director@league.org', 'll-contest-park'), 'real')
})

test('real people stay real, including look-alikes', () => {
  assert.equal(classifyIdentity('federowt2@gmail.com'), 'real')
  assert.equal(classifyIdentity('federowt@yahoo.com'), 'real')
  assert.equal(classifyIdentity('coach@modern-day-coach.co'), 'real')
  assert.equal(classifyIdentity(null), 'real')
})

test('env vars add people without a code change', () => {
  const rules = rulesFromEnv({ PRESS_BOX_TEST_EMAILS: 'second.inbox@gmail.com, qa@league.org', PRESS_BOX_INTERNAL_DOMAINS: 'nextlevelswings.com' })
  assert.equal(classifyIdentity('secondinbox+a@gmail.com', null, rules), 'test')
  assert.equal(classifyIdentity('qa@league.org', null, rules), 'test')
  assert.equal(classifyIdentity('taylor@nextlevelswings.com', null, rules), 'internal')
  assert.equal(classifyIdentity('federowt@gmail.com', null, rules), 'test')
})
