import Stripe from 'stripe'
import { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll } from '@/lib/metrics/fetch-all'
import type { OutstandingInvoice, Payment, PaymentsPayload, SubscriptionRow } from './types'
import { classify, InvoiceFacts, isLeagueInvoice } from './revenue-sources'
import { classifyIdentity, rulesFromEnv } from '../identity'

/**
 * Payments for the Command Center, read live from Stripe.
 *
 * Two billing arrangements exist (see lib/metrics/revenue.ts):
 *   - direct   — STRIPE_SECRET_KEY, MDC's own account
 *   - platform — STRIPE_PLATFORM_SECRET_KEY, coach Connect accounts
 * Either may be missing; the payload says which so the UI can show
 * "not connected" instead of a confident $0.
 */

const API_VERSION = '2025-12-15.clover' as const
/** Lifetime reads every charge; this is a safety stop, reported if hit. */
const MAX_CHARGES = 10000
const MAX_CONNECTED = 50

function monthlyCents(sub: Stripe.Subscription): number {
  let total = 0
  for (const item of sub.items?.data ?? []) {
    const price = item.price
    if (!price?.unit_amount) continue
    const amount = price.unit_amount * (item.quantity ?? 1)
    const count = price.recurring?.interval_count ?? 1
    switch (price.recurring?.interval) {
      case 'year':
        total += Math.round(amount / (12 * count))
        break
      case 'week':
        total += Math.round((amount * 4.333) / count)
        break
      case 'day':
        total += Math.round((amount * 30) / count)
        break
      default:
        total += Math.round(amount / count)
    }
  }
  return total
}

const iso = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toISOString() : null

interface Lookup {
  byCustomer: Map<string, string>
  byEmail: Map<string, string>
}

type Row = Record<string, any>

interface InvoiceIndex {
  /** PaymentIntent / Charge id → the invoice it paid. */
  byPayment: Map<string, InvoiceFacts>
  /** Emails and customer ids we invoice as a league → league name. */
  leagueContacts: Map<string, string>
  /** Money on paid invoices that never went through Stripe (check, bank transfer). */
  outside: { invoice: Row; facts: InvoiceFacts; cents: number; paidAt: number }[]
  outstanding: { invoice: Row; facts: InvoiceFacts }[]
}

/**
 * Stripe stamps "paid outside Stripe" with the moment it was marked, not the
 * day the check cleared. Putting `paid_on: YYYY-MM-DD` in the invoice's
 * metadata dates the revenue correctly.
 */
function paidOnFromMetadata(inv: Row): number | null {
  const raw = inv.metadata?.paid_on
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return null
  const [y, m, d] = raw.trim().split('-').map(Number)
  // Noon Eastern keeps the date the same in every US time zone.
  const ms = Date.UTC(y, m - 1, d, 17, 0, 0)
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000)
}

function invoiceFacts(inv: Row): InvoiceFacts {
  const lines: Row[] = inv.lines?.data ?? []
  const subscription = Boolean(
    inv.subscription ||
      inv.parent?.subscription_details?.subscription ||
      lines.some((l) => l.parent?.subscription_item_details || l.subscription)
  )
  return {
    customerName: inv.customer_name || inv.customer_email || null,
    lineText: [inv.description, ...lines.map((l) => l.description)].filter(Boolean).join(' '),
    subscription,
  }
}

/**
 * Reads every invoice once. Invoices tell us what a payment was for, which
 * contacts are leagues, which invoices were settled outside Stripe, and which
 * are still waiting to be paid.
 */
async function indexInvoices(
  stripe: Stripe,
  opts: Stripe.RequestOptions | undefined,
  warnings: string[]
): Promise<InvoiceIndex> {
  const index: InvoiceIndex = { byPayment: new Map(), leagueContacts: new Map(), outside: [], outstanding: [] }
  const read = async (expandPayments: boolean) => {
    const params: Row = { limit: 100 }
    if (expandPayments) params.expand = ['data.payments']
    for await (const raw of stripe.invoices.list(params as Stripe.InvoiceListParams, opts)) {
      const inv = raw as unknown as Row
      if (!inv.livemode) continue
      const facts = invoiceFacts(inv)
      if (!facts.subscription && isLeagueInvoice(facts.customerName, facts.lineText)) {
        const name = facts.customerName ?? 'League'
        if (typeof inv.customer === 'string') index.leagueContacts.set(inv.customer, name)
        if (inv.customer_email) index.leagueContacts.set(String(inv.customer_email).toLowerCase(), name)
      }
      if (inv.status === 'open' && (inv.amount_remaining ?? 0) > 0) {
        index.outstanding.push({ invoice: inv, facts })
      }
      if (inv.status !== 'paid') continue
      let throughStripe = 0
      for (const pay of (inv.payments?.data ?? []) as Row[]) {
        if (pay.status !== 'paid') continue
        const ref = pay.payment?.payment_intent || pay.payment?.charge
        if (ref) {
          index.byPayment.set(typeof ref === 'string' ? ref : ref.id, facts)
          throughStripe += pay.amount_paid ?? 0
        }
      }
      // Legacy field on older invoices.
      if (typeof inv.payment_intent === 'string') index.byPayment.set(inv.payment_intent, facts)
      if (typeof inv.charge === 'string') index.byPayment.set(inv.charge, facts)
      // Without the payments list we cannot tell, so only trust Stripe's own flag.
      const outsideCents = expandPayments
        ? (inv.amount_paid ?? 0) - throughStripe
        : inv.paid_out_of_band
          ? inv.amount_paid ?? 0
          : 0
      // Subscriptions can be part-paid by account credit; only manual invoices are settled by check or bank transfer.
      if (outsideCents > 0 && !facts.subscription) {
        index.outside.push({
          invoice: inv,
          facts,
          cents: outsideCents,
          paidAt: paidOnFromMetadata(inv) ?? inv.status_transitions?.paid_at ?? inv.effective_at ?? inv.created,
        })
      }
    }
  }
  try {
    await read(true)
  } catch (err) {
    // A key that can read invoices but not invoice payments still gives most of the picture.
    Object.assign(index, { byPayment: new Map(), leagueContacts: new Map(), outside: [], outstanding: [] })
    warnings.push(
      `Stripe would not list invoice payments (${err instanceof Error ? err.message : 'unknown error'}), so invoices paid outside Stripe may be missing.`
    )
    try {
      await read(false)
    } catch (err2) {
      Object.assign(index, { byPayment: new Map(), leagueContacts: new Map(), outside: [], outstanding: [] })
      warnings.push(
        `Stripe would not list invoices (${err2 instanceof Error ? err2.message : 'unknown error'}). Add "Invoices: Read" to the key to see invoiced programs and outstanding invoices.`
      )
    }
  }
  return index
}

export async function readAccount(
  stripe: Stripe,
  account: string,
  stripeAccount: string | null,
  sinceSeconds: number | null,
  lookup: Lookup
): Promise<{
  payments: Payment[]
  subscriptions: SubscriptionRow[]
  outstanding: OutstandingInvoice[]
  warnings: string[]
  error?: string
}> {
  const opts: Stripe.RequestOptions | undefined = stripeAccount ? { stripeAccount } : undefined
  const identityRules = rulesFromEnv()
  const payments: Payment[] = []
  const subscriptions: SubscriptionRow[] = []
  const outstanding: OutstandingInvoice[] = []
  const warnings: string[] = []
  let truncated = false

  const profileFor = (customerId: string | null, email: string | null) =>
    (customerId && lookup.byCustomer.get(customerId)) ||
    (email && lookup.byEmail.get(email.toLowerCase())) ||
    null

  try {
    const invoices = await indexInvoices(stripe, opts, warnings)

    for await (const charge of stripe.charges.list(
      sinceSeconds === null ? { limit: 100 } : { created: { gte: sinceSeconds }, limit: 100 },
      opts
    )) {
      if (payments.length >= MAX_CHARGES) {
        truncated = true
        break
      }
      if (charge.status === 'pending') continue
      // Live money only. A test-mode charge is never revenue.
      if (!charge.livemode) continue
      // A card check (e.g. "$1 authorization") that was never captured is not money.
      if (charge.status === 'succeeded' && !charge.captured) continue
      const customerId = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id ?? null
      const email = charge.billing_details?.email ?? charge.receipt_email ?? null
      const fullyRefunded = charge.refunded || (charge.amount_refunded ?? 0) >= charge.amount
      const piId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id ?? null
      const invoice = (piId && invoices.byPayment.get(piId)) || invoices.byPayment.get(charge.id) || null
      const { source, payer } = classify({
        description: charge.description ?? null,
        invoice,
        payerName: charge.billing_details?.name ?? null,
        payerEmail: email,
        customerId,
        leagueContacts: invoices.leagueContacts,
      })
      payments.push({
        id: charge.id,
        t: iso(charge.created)!,
        amountCents: charge.amount,
        refundedCents: charge.amount_refunded ?? 0,
        status: charge.status === 'failed' ? 'failed' : fullyRefunded ? 'refunded' : 'paid',
        email,
        name: charge.billing_details?.name ?? null,
        description: charge.description || (invoice ? invoice.lineText.slice(0, 120) || null : null),
        profileId: profileFor(customerId, email),
        account,
        failure: charge.failure_message ?? null,
        source,
        payer,
        method: 'card',
        identity: classifyIdentity(email, null, identityRules),
      })
    }

    for (const o of invoices.outside) {
      if (sinceSeconds !== null && o.paidAt < sinceSeconds) continue
      const customerId = typeof o.invoice.customer === 'string' ? o.invoice.customer : null
      const email = o.invoice.customer_email ?? null
      const { source, payer } = classify({
        description: null,
        invoice: o.facts,
        payerName: o.facts.customerName,
        payerEmail: email,
        customerId,
        leagueContacts: invoices.leagueContacts,
      })
      payments.push({
        id: `${o.invoice.id}:outside`,
        t: iso(o.paidAt)!,
        amountCents: o.cents,
        refundedCents: 0,
        status: 'paid',
        email,
        name: o.facts.customerName,
        description: o.invoice.description || o.facts.lineText.slice(0, 120) || `Invoice ${o.invoice.number ?? ''}`.trim(),
        profileId: profileFor(customerId, email),
        account,
        failure: null,
        source,
        payer,
        method: 'outside',
        identity: classifyIdentity(email, null, identityRules),
      })
    }

    for (const o of invoices.outstanding) {
      const { source } = classify({
        description: null,
        invoice: o.facts,
        payerName: o.facts.customerName,
        payerEmail: o.invoice.customer_email ?? null,
        customerId: typeof o.invoice.customer === 'string' ? o.invoice.customer : null,
        leagueContacts: invoices.leagueContacts,
      })
      outstanding.push({
        id: o.invoice.id,
        number: o.invoice.number ?? null,
        customer: o.facts.customerName ?? 'Customer',
        source,
        amountCents: o.invoice.amount_remaining ?? 0,
        sentAt: iso(o.invoice.status_transitions?.finalized_at ?? o.invoice.created)!,
        dueAt: iso(o.invoice.due_date),
        summary: (o.invoice.description || o.facts.lineText || '').split('\n')[0].slice(0, 120) || null,
        account,
      })
    }

    for await (const sub of stripe.subscriptions.list(
      { status: 'all', limit: 100, expand: ['data.customer'] },
      opts
    )) {
      if (!sub.livemode) continue
      const customer = sub.customer
      const live = typeof customer === 'object' && customer && !('deleted' in customer && customer.deleted)
      const email = live ? (customer as Stripe.Customer).email ?? null : null
      const name = live ? (customer as Stripe.Customer).name ?? null : null
      const customerId = typeof customer === 'string' ? customer : customer?.id ?? null
      const periodEnd = (sub.items?.data?.[0] as { current_period_end?: number } | undefined)
        ?.current_period_end
      subscriptions.push({
        id: sub.id,
        email,
        name,
        profileId: profileFor(customerId, email),
        status: sub.status,
        monthlyCents: monthlyCents(sub),
        startedAt: iso(sub.start_date),
        canceledAt: iso(sub.canceled_at),
        cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
        currentPeriodEnd: iso(periodEnd),
        account,
      })
    }
  } catch (err) {
    return {
      payments,
      subscriptions,
      outstanding,
      warnings,
      error: err instanceof Error ? err.message : 'Unknown Stripe error',
    }
  }
  return {
    payments,
    subscriptions,
    outstanding,
    warnings,
    ...(truncated ? { error: `stopped after ${MAX_CHARGES.toLocaleString('en-US')} charges, so older payments are missing from lifetime totals` } : {}),
  }
}

export async function collectPayments(
  client: SupabaseClient,
  /** windowDays null = every charge ever (lifetime revenue). */
  options: { windowDays: number | null; now?: Date }
): Promise<PaymentsPayload> {
  const now = options.now ?? new Date()
  const sinceSeconds =
    options.windowDays === null ? null : Math.floor((now.getTime() - options.windowDays * 864e5) / 1000)
  const warnings: string[] = []
  // A test-mode key (sk_test_ / rk_test_) can only ever return test data, so it
  // is treated as "not connected" rather than read and filtered to nothing.
  const liveKey = (name: string): string | undefined => {
    const key = process.env[name]?.trim()
    if (!key) return undefined
    if (/^(sk|rk)_test_/.test(key)) {
      warnings.push(`${name} is a Stripe test-mode key. Test payments are not counted — swap in the live key to see real payments.`)
      return undefined
    }
    return key
  }
  const directKey = liveKey('STRIPE_SECRET_KEY')
  const platformKey = liveKey('STRIPE_PLATFORM_SECRET_KEY')

  // Who is who: Stripe customer id → profile, then email as a fallback.
  const [memberships, clients, profiles, workspaces] = await Promise.all([
    fetchAll<{ profile_id: string; stripe_customer_id: string | null }>(client, 'profile_memberships', {
      columns: 'profile_id, stripe_customer_id',
      orderBy: 'profile_id',
    }),
    fetchAll<{ subscriber_profile_id: string | null; stripe_customer_id: string | null }>(
      client,
      'consultant_clients',
      { columns: 'id, subscriber_profile_id, stripe_customer_id' }
    ),
    fetchAll<{ id: string; email: string | null }>(client, 'profiles', { columns: 'id, email' }),
    platformKey
      ? fetchAll<{ display_name: string | null; stripe_account_id: string | null }>(
          client,
          'consultant_workspaces',
          { columns: 'id, display_name, stripe_account_id' }
        )
      : Promise.resolve({ rows: [], truncated: false } as {
          rows: { display_name: string | null; stripe_account_id: string | null }[]
          truncated: boolean
          error?: string
        }),
  ])

  const lookup: Lookup = { byCustomer: new Map(), byEmail: new Map() }
  for (const m of memberships.rows) {
    if (m.stripe_customer_id) lookup.byCustomer.set(m.stripe_customer_id, m.profile_id)
  }
  for (const c of clients.rows) {
    if (c.stripe_customer_id && c.subscriber_profile_id) {
      lookup.byCustomer.set(c.stripe_customer_id, c.subscriber_profile_id)
    }
  }
  for (const p of profiles.rows) {
    if (p.email) lookup.byEmail.set(String(p.email).toLowerCase(), p.id)
  }

  const payments: Payment[] = []
  const subscriptions: SubscriptionRow[] = []
  const outstanding: OutstandingInvoice[] = []

  if (directKey) {
    const stripe = new Stripe(directKey, { apiVersion: API_VERSION })
    const res = await readAccount(stripe, 'Modern Day Coach', null, sinceSeconds, lookup)
    payments.push(...res.payments)
    subscriptions.push(...res.subscriptions)
    outstanding.push(...res.outstanding)
    warnings.push(...res.warnings)
    if (res.error) warnings.push(`Stripe (direct): ${res.error}`)
  } else {
    if (!process.env.STRIPE_SECRET_KEY?.trim()) {
      warnings.push('STRIPE_SECRET_KEY is not set, so direct MDC payments are not shown.')
    }
  }

  if (platformKey) {
    const platform = new Stripe(platformKey, { apiVersion: API_VERSION })
    const accounts = workspaces.rows.filter((w) => w.stripe_account_id).slice(0, MAX_CONNECTED)
    // Sequential on purpose — parallel per-account reads trip Stripe rate limits.
    for (const ws of accounts) {
      const label = ws.display_name?.trim() || 'Coach account'
      const res = await readAccount(platform, label, ws.stripe_account_id!, sinceSeconds, lookup)
      payments.push(...res.payments)
      subscriptions.push(...res.subscriptions)
      outstanding.push(...res.outstanding)
      warnings.push(...res.warnings.map((w) => `${label}: ${w}`))
      if (res.error) warnings.push(`Stripe (${label}): ${res.error}`)
    }
  }

  payments.sort((a, b) => (a.t < b.t ? 1 : -1))

  return {
    success: true,
    generatedAt: now.toISOString(),
    windowDays: options.windowDays,
    configured: { direct: Boolean(directKey), platform: Boolean(platformKey) },
    payments,
    subscriptions,
    outstanding: outstanding.sort((a, b) => (a.dueAt ?? a.sentAt).localeCompare(b.dueAt ?? b.sentAt)),
    warnings,
  }
}
