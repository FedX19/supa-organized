import Stripe from 'stripe'
import { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll } from '@/lib/metrics/fetch-all'
import type { Payment, PaymentsPayload, SubscriptionRow } from './types'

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

async function readAccount(
  stripe: Stripe,
  account: string,
  stripeAccount: string | null,
  sinceSeconds: number | null,
  lookup: Lookup
): Promise<{ payments: Payment[]; subscriptions: SubscriptionRow[]; error?: string }> {
  const opts: Stripe.RequestOptions | undefined = stripeAccount ? { stripeAccount } : undefined
  const payments: Payment[] = []
  const subscriptions: SubscriptionRow[] = []
  let truncated = false

  const profileFor = (customerId: string | null, email: string | null) =>
    (customerId && lookup.byCustomer.get(customerId)) ||
    (email && lookup.byEmail.get(email.toLowerCase())) ||
    null

  try {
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
      const customerId = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id ?? null
      const email = charge.billing_details?.email ?? charge.receipt_email ?? null
      const fullyRefunded = charge.refunded || (charge.amount_refunded ?? 0) >= charge.amount
      payments.push({
        id: charge.id,
        t: iso(charge.created)!,
        amountCents: charge.amount,
        refundedCents: charge.amount_refunded ?? 0,
        status: charge.status === 'failed' ? 'failed' : fullyRefunded ? 'refunded' : 'paid',
        email,
        name: charge.billing_details?.name ?? null,
        description: charge.description ?? null,
        profileId: profileFor(customerId, email),
        account,
        failure: charge.failure_message ?? null,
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
      error: err instanceof Error ? err.message : 'Unknown Stripe error',
    }
  }
  return {
    payments,
    subscriptions,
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

  if (directKey) {
    const stripe = new Stripe(directKey, { apiVersion: API_VERSION })
    const res = await readAccount(stripe, 'Modern Day Coach', null, sinceSeconds, lookup)
    payments.push(...res.payments)
    subscriptions.push(...res.subscriptions)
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
    warnings,
  }
}
