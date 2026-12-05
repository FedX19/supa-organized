/**
 * Who is who. One pure rule set for every page, so a test signup or an
 * internal account is hidden the same way on People, Trials, Revenue and Orgs.
 *
 *   test      Tim's test inboxes (federowt@gmail.com and any +tag of it),
 *             and anything using an outreach code that starts with "test"
 *   admin     Tim's admin account
 *   internal  anyone else at modern-day-coach.com
 *   real      everyone else
 *
 * To add a person or a domain, edit IDENTITY_RULES below. On the server the
 * comma-separated env vars PRESS_BOX_TEST_EMAILS, PRESS_BOX_ADMIN_EMAILS,
 * PRESS_BOX_INTERNAL_EMAILS and PRESS_BOX_INTERNAL_DOMAINS add to these lists
 * without a code change. Emails are compared by mailbox: lowercased, +tag
 * removed, and dots ignored for Gmail.
 */

export type IdentityKind = 'real' | 'test' | 'admin' | 'internal'

export const IDENTITY_LABEL: Record<IdentityKind, string> = {
  real: 'Real',
  test: 'Test',
  admin: 'Admin',
  internal: 'Internal',
}

export interface IdentityRules {
  testEmails: string[]
  adminEmails: string[]
  internalEmails: string[]
  internalDomains: string[]
  /** Outreach codes (?o=) starting with any of these are test links. */
  testOrgPrefixes: string[]
}

export const IDENTITY_RULES: IdentityRules = {
  testEmails: ['federowt@gmail.com'],
  adminEmails: ['tfederowicz@modern-day-coach.com'],
  internalEmails: [],
  internalDomains: ['modern-day-coach.com'],
  testOrgPrefixes: ['test'],
}

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com'])

/** The mailbox an address really delivers to: "Fed.Erowt+jy19@gmail.com" → "federowt@gmail.com". */
export function canonicalEmail(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  const at = email.lastIndexOf('@')
  if (at <= 0 || at === email.length - 1) return null
  let local = email.slice(0, at)
  let domain = email.slice(at + 1)
  local = local.split('+')[0]
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replace(/\./g, '')
    domain = 'gmail.com'
  }
  return local ? `${local}@${domain}` : null
}

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

/** The built-in rules plus any added through env vars (server only). */
export function rulesFromEnv(env: Record<string, string | undefined> = process.env): IdentityRules {
  return {
    testEmails: [...IDENTITY_RULES.testEmails, ...list(env.PRESS_BOX_TEST_EMAILS)],
    adminEmails: [...IDENTITY_RULES.adminEmails, ...list(env.PRESS_BOX_ADMIN_EMAILS)],
    internalEmails: [...IDENTITY_RULES.internalEmails, ...list(env.PRESS_BOX_INTERNAL_EMAILS)],
    internalDomains: [...IDENTITY_RULES.internalDomains, ...list(env.PRESS_BOX_INTERNAL_DOMAINS)],
    testOrgPrefixes: IDENTITY_RULES.testOrgPrefixes,
  }
}

export function classifyIdentity(
  email: string | null | undefined,
  orgCode?: string | null,
  rules: IdentityRules = IDENTITY_RULES
): IdentityKind {
  const mailbox = canonicalEmail(email)
  if (mailbox) {
    const has = (emails: string[]) => emails.some((item) => canonicalEmail(item) === mailbox)
    if (has(rules.adminEmails)) return 'admin'
    if (has(rules.testEmails)) return 'test'
    if (has(rules.internalEmails)) return 'internal'
    const domain = mailbox.slice(mailbox.indexOf('@') + 1)
    if (rules.internalDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) return 'internal'
  }
  const code = (orgCode ?? '').trim().toLowerCase()
  if (code && rules.testOrgPrefixes.some((prefix) => code.startsWith(prefix))) return 'test'
  return 'real'
}

/** Stronger of two kinds: anything not real wins, so a known admin stays admin. */
export function mergeIdentity(a: IdentityKind, b: IdentityKind): IdentityKind {
  if (a !== 'real') return a
  return b
}
