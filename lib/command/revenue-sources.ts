/**
 * Where revenue comes from. One place, in plain rules, so a new kind of
 * payment is a one-line change here rather than a hunt through the UI.
 *
 * Rules run in order on each payment; the first match wins.
 *   1. Memberships        — anything billed by a subscription (MDC Individual, MD Membership)
 *   2. Next Level Swings  — session payments whose description names Next Level Swings
 *   3. Invoices           — a league invoice → Leagues, any other invoice → Programs
 *                           (e.g. Town of Cary offseason programs)
 *   4. League contacts    — a direct payment from the same email or Stripe customer
 *                           we invoice as a league → Leagues
 *   5. Everything else    — Other
 *
 * Order is also colour order: slots from the validated chart palette, fixed per
 * source, so a colour always means the same source.
 */

export type SourceKey = 'leagues' | 'programs' | 'nls' | 'memberships' | 'other'

export interface SourceDef {
  key: SourceKey
  label: string
  color: string
  blurb: string
}

export const REVENUE_SOURCES: SourceDef[] = [
  { key: 'leagues', label: 'Leagues', color: '#338ced', blurb: 'Little League packages and league payments' },
  { key: 'programs', label: 'Programs', color: '#e76624', blurb: 'Invoiced programs, like the Town of Cary offseason sessions' },
  { key: 'nls', label: 'Next Level Swings', color: '#00a888', blurb: 'Session payments taken for Next Level Swings' },
  { key: 'memberships', label: 'Memberships', color: '#d28e05', blurb: 'MDC Individual and MD Membership subscriptions' },
  { key: 'other', label: 'Other', color: '#9887ef', blurb: 'One-off payments that match none of the above' },
]

export const SOURCE_BY_KEY: Record<SourceKey, SourceDef> = Object.fromEntries(
  REVENUE_SOURCES.map((s) => [s.key, s])
) as Record<SourceKey, SourceDef>

/** What we know about the invoice a payment settled, if any. */
export interface InvoiceFacts {
  customerName: string | null
  lineText: string
  subscription: boolean
}

export interface ClassifyInput {
  description: string | null
  invoice: InvoiceFacts | null
  payerName: string | null
  payerEmail: string | null
  customerId: string | null
  /** Emails and Stripe customer ids we invoice as a league → that league's name. */
  leagueContacts: Map<string, string>
}

const LEAGUE = /\bleague\b/i
const NLS = /next level swing/i
const MEMBERSHIP = /\b(subscription|membership)\b/i

export function isLeagueInvoice(customerName: string | null, lineText: string): boolean {
  return LEAGUE.test(`${customerName ?? ''} ${lineText}`)
}

/** "1607997427 - Jesse Yeager - Next Level Swings – …" → "Jesse Yeager" */
function nlsPayer(description: string): string | null {
  const parts = description.split(/\s+-\s+/)
  return parts.length >= 3 ? parts[1].trim() || null : null
}

export function classify(input: ClassifyInput): { source: SourceKey; payer: string } {
  const desc = input.description ?? ''
  const person = input.payerName || input.payerEmail || 'Unknown payer'

  if (input.invoice?.subscription || MEMBERSHIP.test(desc)) {
    return { source: 'memberships', payer: input.invoice?.customerName || person }
  }
  if (NLS.test(desc)) {
    return { source: 'nls', payer: nlsPayer(desc) || person }
  }
  if (input.invoice) {
    const who = input.invoice.customerName || person
    return { source: isLeagueInvoice(input.invoice.customerName, input.invoice.lineText) ? 'leagues' : 'programs', payer: who }
  }
  const league =
    (input.customerId && input.leagueContacts.get(input.customerId)) ||
    (input.payerEmail && input.leagueContacts.get(input.payerEmail.toLowerCase()))
  if (league) return { source: 'leagues', payer: league }
  return { source: 'other', payer: person }
}
