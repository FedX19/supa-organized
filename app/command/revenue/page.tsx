'use client'

import { useMemo, useState } from 'react'
import { useCommand } from '@/components/command/CommandProvider'
import { RevenueBars } from '@/components/command/charts'
import { Card, Empty, KpiTile, Segmented, Skeleton, Sparkline } from '@/components/command/ui'
import { fmtInt, fmtMoney, Grain, PeriodKey, PeriodTotal, revenueSummary, SourceTotal, rangeText, compareText } from '@/lib/command/aggregate'
import type { OutstandingInvoice, SubscriptionRow } from '@/lib/command/types'
import { SOURCE_BY_KEY } from '@/lib/command/revenue-sources'

const PERIODS: { value: PeriodKey; label: string; name: string }[] = [
  { value: 'lifetime', label: 'Lifetime', name: 'all time' },
  { value: 'year', label: 'Year', name: 'this year' },
  { value: 'month', label: 'Month', name: 'this month' },
  { value: 'week', label: 'Week', name: 'this week' },
  { value: 'today', label: 'Today', name: 'today' },
]

/** Revenue by source for one period: share bar per source, tap to see who paid. */
function SourceBreakdown({ sources, periodName }: { sources: SourceTotal[]; periodName: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const total = sources.reduce((a, s) => a + s.cents, 0)
  if (total === 0) return <Empty title={`No revenue ${periodName}`} />
  return (
    <div>
      {/* One bar showing the whole mix at a glance */}
      <div className="mb-5 flex h-3 w-full overflow-hidden rounded-full bg-[var(--cc-raised)]" role="img" aria-label="Share of revenue by source">
        {sources.map((s) => (
          <span
            key={s.key}
            className="h-full border-r-2 border-[var(--cc-surface)] last:border-r-0"
            style={{ width: `${(s.cents / total) * 100}%`, background: s.color }}
            title={`${s.label}: ${fmtMoney(s.cents)} (${Math.round((s.cents / total) * 100)}%)`}
          />
        ))}
      </div>
      <ul className="divide-y divide-[var(--cc-line)]">
        {sources.map((s) => {
          const pct = Math.round((s.cents / total) * 100)
          const isOpen = open === s.key
          return (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : s.key)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-3 py-3 text-left"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{s.label}</span>
                  <span className="block truncate text-[11px] text-[var(--cc-faint)]">
                    {s.payers.length === 1 ? s.payers[0].name : `${fmtInt(s.payers.length)} payers`} · {fmtInt(s.count)}{' '}
                    {s.count === 1 ? 'payment' : 'payments'}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-semibold cc-num">{fmtMoney(s.cents)}</span>
                  <span className="block text-[11px] text-[var(--cc-muted)] cc-num">{pct}%</span>
                </span>
                <span className="w-4 shrink-0 text-center text-[var(--cc-faint)]" aria-hidden>
                  {isOpen ? '−' : '+'}
                </span>
              </button>
              {isOpen ? (
                <div className="pb-3 pl-6">
                  <p className="mb-2 text-[11px] text-[var(--cc-faint)]">{s.blurb}</p>
                  <ul className="space-y-1.5">
                    {s.payers.slice(0, 12).map((p) => (
                      <li key={p.name} className="flex items-baseline justify-between gap-3 text-xs">
                        <span className="truncate text-[var(--cc-muted)]">
                          {p.name} <span className="text-[var(--cc-faint)]">· {fmtInt(p.count)}</span>
                        </span>
                        <span className="shrink-0 font-medium cc-num">{fmtMoney(p.cents)}</span>
                      </li>
                    ))}
                    {s.payers.length > 12 ? (
                      <li className="text-[11px] text-[var(--cc-faint)]">and {fmtInt(s.payers.length - 12)} more</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const DAY_MS = 864e5

/** Sent invoices nobody has paid. Shown apart from revenue: it is not money yet. */
function Outstanding({ invoices }: { invoices: OutstandingInvoice[] }) {
  const now = Date.now()
  const total = invoices.reduce((a, i) => a + i.amountCents, 0)
  const overdue = invoices.filter((i) => i.dueAt && Date.parse(i.dueAt) < now)
  const byCustomer = new Map<string, { cents: number; count: number }>()
  for (const i of invoices) {
    const c = byCustomer.get(i.customer) ?? { cents: 0, count: 0 }
    c.cents += i.amountCents
    c.count++
    byCustomer.set(i.customer, c)
  }
  return (
    <Card
      title="Invoices waiting to be paid"
      hint="Sent from Stripe but not paid there yet. Not counted as revenue until they are."
      action={
        <span className="text-right">
          <span className="block text-lg font-semibold cc-num">{fmtMoney(total)}</span>
          <span className="block text-[11px] text-[var(--cc-muted)]">
            {fmtInt(invoices.length)} {invoices.length === 1 ? 'invoice' : 'invoices'}
            {overdue.length ? ` · ${fmtInt(overdue.length)} past due` : ''}
          </span>
        </span>
      }
    >
      <ul className="mb-4 flex flex-wrap gap-2">
        {Array.from(byCustomer.entries()).map(([name, c]) => (
          <li key={name} className="rounded-lg bg-[var(--cc-raised)] px-3 py-2 text-xs ring-1 ring-[var(--cc-line)]">
            <span className="font-medium">{name}</span>
            <span className="ml-2 text-[var(--cc-muted)] cc-num">
              {fmtMoney(c.cents)} · {fmtInt(c.count)}
            </span>
          </li>
        ))}
      </ul>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-[var(--cc-surface)] text-[11px] uppercase tracking-wide text-[var(--cc-faint)]">
            <tr>
              <th className="py-2 pr-3 font-medium">Invoice</th>
              <th className="px-3 py-2 font-medium">For</th>
              <th className="px-3 py-2 font-medium">Due</th>
              <th className="py-2 pl-3 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((i) => {
              const late = i.dueAt ? Math.floor((now - Date.parse(i.dueAt)) / DAY_MS) : null
              return (
                <tr key={i.id} className="border-t border-[var(--cc-line)]">
                  <td className="py-2 pr-3">
                    <a
                      href={`https://dashboard.stripe.com/invoices/${i.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium underline-offset-2 hover:underline"
                    >
                      {i.customer}
                    </a>
                    <span className="block text-[var(--cc-faint)]">
                      {i.number ?? 'Invoice'} · sent {new Date(i.sentAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-[var(--cc-muted)]">
                    <span className="block max-w-[280px] truncate">{i.summary ?? '—'}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {i.dueAt ? new Date(i.dueAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                    {late !== null && late > 0 ? (
                      <span className="block text-[#fbb315]">
                        <span aria-hidden>! </span>
                        {fmtInt(late)} days past due
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pl-3 text-right font-medium cc-num">{fmtMoney(i.amountCents)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] text-[var(--cc-faint)]">
        Paid by check or bank transfer? In Stripe open the invoice, choose “Mark as paid”, then “Paid outside of Stripe”. It then counts here as revenue under its source.
      </p>
    </Card>
  )
}

const GRAINS: { value: Grain; label: string; title: string; hint: string }[] = [
  { value: 'day', label: 'Daily', title: 'Revenue per day', hint: 'Last 30 days' },
  { value: 'week', label: 'Weekly', title: 'Revenue per week', hint: 'Last 26 weeks · weeks start Monday' },
  { value: 'month', label: 'Monthly', title: 'Revenue per month', hint: 'Up to 24 months, from the first payment' },
  { value: 'year', label: 'Yearly', title: 'Revenue per year', hint: 'Every year since the first payment' },
]

function PeriodTile({ total }: { total: PeriodTotal }) {
  const prev = total.prevToDateCents
  const pct = prev === null || prev === 0 ? null : Math.round(((total.cents - prev) / prev) * 100)
  return (
    <div className="cc-card flex flex-col p-4">
      <p className="text-xs font-medium text-[var(--cc-muted)]">{total.label}</p>
      <p className="mt-1.5 text-[26px] font-semibold leading-none cc-num">{fmtMoney(total.cents)}</p>
      <p className="mt-2 min-h-[20px] text-xs text-[var(--cc-muted)]">
        {pct !== null ? (
          <span
            className="mr-1.5 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold cc-num"
            style={{
              color: pct === 0 ? 'var(--cc-muted)' : pct > 0 ? '#4ade80' : '#f87171',
              background: pct === 0 ? 'rgba(255,255,255,0.06)' : pct > 0 ? 'rgba(10,172,35,0.14)' : 'rgba(220,60,61,0.14)',
            }}
          >
            <span aria-hidden>{pct === 0 ? '→' : pct > 0 ? '↑' : '↓'}</span>
            {Math.abs(pct)}%
          </span>
        ) : null}
        {prev === null
          ? 'First period with payments'
          : prev === 0
            ? `$0 by this point ${total.prevName}`
            : `vs this point ${total.prevName}`}
      </p>
      <p className="mt-1 text-[11px] text-[var(--cc-faint)] cc-num">
        {fmtInt(total.count)} {total.count === 1 ? 'payment' : 'payments'}
        {total.prevFullCents !== null ? ` · ${total.prevName.replace(/^\w/, (c) => c.toUpperCase())} ${fmtMoney(total.prevFullCents)}` : ''}
      </p>
      <div className="mt-2">
        <Sparkline data={total.spark} color="#0aac23" height={28} />
      </div>
    </div>
  )
}

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—'

function SubList({ rows, empty, when, onPick }: { rows: SubscriptionRow[]; empty: string; when: (s: SubscriptionRow) => string; onPick: (id: string) => void }) {
  if (rows.length === 0) return <p className="py-3 text-xs text-[var(--cc-muted)]">{empty}</p>
  return (
    <ul className="divide-y divide-[var(--cc-line)]">
      {rows.slice(0, 8).map((s) => (
        <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-xs">
          <span className="min-w-0">
            {s.profileId ? (
              <button type="button" onClick={() => onPick(s.profileId!)} className="block truncate text-left font-medium underline-offset-2 hover:underline">
                {s.name || s.email || 'Customer'}
              </button>
            ) : (
              <span className="block truncate font-medium">{s.name || s.email || 'Customer'}</span>
            )}
            <span className="block text-[var(--cc-faint)]">{when(s)}</span>
          </span>
          <span className="shrink-0 cc-num">{fmtMoney(s.monthlyCents)}/mo</span>
        </li>
      ))}
    </ul>
  )
}

export default function RevenuePage() {
  const { view, overview, payments, paymentsError, loading, filters, openPerson } = useCommand()
  const [grain, setGrain] = useState<Grain>('month')
  const [mixPeriod, setMixPeriod] = useState<PeriodKey>('year')
  const summary = useMemo(
    () => (overview && payments ? revenueSummary(overview, payments, filters.includeTeam) : null),
    [overview, payments, filters.includeTeam]
  )

  if (loading || !view) return <Skeleton className="h-96" />
  if (!payments && !paymentsError) {
    return (
      <div className="space-y-4">
        <p className="text-xs text-[var(--cc-muted)]">Reading Stripe…</p>
        <Skeleton className="h-36" />
        <Skeleton className="h-72" />
      </div>
    )
  }
  if (!view.payments.configured) {
    return (
      <Card>
        <Empty
          title="No live Stripe account connected"
          body={
            paymentsError ??
            (payments?.warnings.length
              ? payments.warnings.join(' ')
              : 'Add the live STRIPE_SECRET_KEY to this project in Vercel and payments will appear. Until then this page shows nothing rather than a misleading $0.')
          }
        />
      </Card>
    )
  }

  const p = view.payments
  const k = view.kpis

  return (
    <div className="space-y-4">
      {payments?.warnings.length ? (
        <div className="rounded-xl border border-[#5a4a1a] bg-[#2a2410] px-4 py-3 text-xs text-[#fcd34d]">
          <span aria-hidden>⚠ </span>
          {payments.warnings.join(' ')}
        </div>
      ) : null}

      {summary ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="cc-card col-span-2 flex flex-col justify-between p-4 lg:col-span-1">
              <div>
                <p className="text-xs font-medium text-[var(--cc-muted)]">Lifetime</p>
                <p className="mt-1.5 text-[26px] font-semibold leading-none cc-num">{fmtMoney(summary.lifetime.cents)}</p>
                <p className="mt-2 text-xs text-[var(--cc-muted)] cc-num">
                  {fmtInt(summary.lifetime.count)} {summary.lifetime.count === 1 ? 'payment' : 'payments'}
                </p>
              </div>
              <p className="mt-3 text-[11px] text-[var(--cc-faint)]">
                {summary.lifetime.firstAt
                  ? `Since ${new Date(summary.lifetime.firstAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
                  : 'No payments yet'}
                {summary.lifetime.refundedCents ? ` · ${fmtMoney(summary.lifetime.refundedCents)} refunded` : ''}
              </p>
            </div>
            <PeriodTile total={summary.year} />
            <PeriodTile total={summary.month} />
            <PeriodTile total={summary.week} />
            <PeriodTile total={summary.today} />
          </div>

          <Card
            title={GRAINS.find((g) => g.value === grain)!.title}
            hint={`${GRAINS.find((g) => g.value === grain)!.hint} · net of refunds, your time zone`}
            action={<Segmented label="Revenue period" value={grain} onChange={setGrain} options={GRAINS.map(({ value, label }) => ({ value, label }))} />}
          >
            {summary.lifetime.count === 0 ? (
              <Empty title="No live payments yet" body="Once a real card is charged it shows up here." />
            ) : (
              <>
                <RevenueBars points={summary.series[grain]} />
                <details className="mt-3 group">
                  <summary className="min-h-[32px] cursor-pointer select-none text-xs text-[var(--cc-muted)] hover:text-[var(--cc-text)]">
                    Show as a table
                  </summary>
                  <div className="mt-2 max-h-80 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-[var(--cc-surface)] text-[11px] uppercase tracking-wide text-[var(--cc-faint)]">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Period</th>
                          <th className="px-3 py-2 text-right font-medium">Payments</th>
                          <th className="py-2 pl-3 text-right font-medium">Collected</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...summary.series[grain]].reverse().map((p) => (
                          <tr key={p.key} className="border-t border-[var(--cc-line)]">
                            <td className="py-1.5 pr-3 text-[var(--cc-muted)]">{p.full}</td>
                            <td className="px-3 py-1.5 text-right cc-num">{fmtInt(p.count)}</td>
                            <td className="py-1.5 pl-3 text-right font-medium cc-num">{fmtMoney(p.cents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </Card>
          {summary.lifetime.count > 0 ? (
            <Card
              title="Where it comes from"
              hint={`Net revenue by source, ${PERIODS.find((x) => x.value === mixPeriod)!.name} · tap a source to see who paid${
                summary.outsideCents ? ` · includes ${fmtMoney(summary.outsideCents)} paid outside Stripe` : ''
              }`}
              action={
                <Segmented
                  label="Period for revenue sources"
                  value={mixPeriod}
                  onChange={setMixPeriod}
                  options={PERIODS.map(({ value, label }) => ({ value, label }))}
                />
              }
            >
              <SourceBreakdown sources={summary.sources[mixPeriod]} periodName={PERIODS.find((x) => x.value === mixPeriod)!.name} />
            </Card>
          ) : null}
        </>
      ) : null}

      {payments?.outstanding?.length ? <Outstanding invoices={payments.outstanding} /> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Monthly recurring" value={fmtMoney(k.mrrCents ?? 0)} compareLabel="" footnote={`${fmtInt(k.activeSubs ?? 0)} active subscriptions`} />
        <KpiTile label={`New subscriptions · ${rangeText(filters)}`} value={fmtInt(p.newSubs.length)} compareLabel="" footnote={`${fmtInt(p.canceled.length)} canceled`} />
        <KpiTile label={`Failed payments · ${rangeText(filters)}`} value={fmtInt(p.failed)} compareLabel="" footnote={p.refundedCents ? `${fmtMoney(p.refundedCents)} refunded` : 'No refunds'} />
        {k.revenue ? (
          <KpiTile label={`Collected · ${rangeText(filters)}`} value={fmtMoney(k.revenue.value)} metric={k.revenue} compareLabel={compareText(filters)} color="#0aac23" />
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="New subscribers">
          <SubList rows={p.newSubs} empty="No new subscriptions in this range." when={(s) => `Started ${shortDate(s.startedAt)}`} onPick={openPerson} />
        </Card>
        <Card title="Needs attention" hint="Past due, or set to cancel">
          <SubList
            rows={p.atRisk}
            empty="Nothing at risk right now."
            when={(s) => (s.cancelAtPeriodEnd ? `Cancels ${shortDate(s.currentPeriodEnd)}` : `! ${s.status.replace('_', ' ')}`)}
            onPick={openPerson}
          />
        </Card>
        <Card title="Canceled">
          <SubList rows={p.canceled} empty="No cancellations in this range." when={(s) => `Canceled ${shortDate(s.canceledAt)}`} onPick={openPerson} />
        </Card>
      </div>

      <Card title="Payments" hint={`${fmtInt(p.inRange.length)} ${filters.days === 1 ? '' : 'in the '}${rangeText(filters)}`} pad={false}>
        {p.inRange.length === 0 ? (
          <Empty title="No payments in this range" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-[var(--cc-line)] text-[11px] uppercase tracking-wide text-[var(--cc-faint)]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Date</th>
                  <th className="px-3 py-2.5 font-medium">Customer</th>
                  <th className="px-3 py-2.5 font-medium">Source</th>
                  <th className="px-3 py-2.5 font-medium">For</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {p.inRange.slice(0, 100).map((pay) => (
                  <tr
                    key={pay.id}
                    onClick={() => pay.profileId && openPerson(pay.profileId)}
                    className={`border-b border-[var(--cc-line)] ${pay.profileId ? 'cursor-pointer hover:bg-[var(--cc-raised)]' : ''}`}
                  >
                    <td className="whitespace-nowrap px-5 py-2.5 text-xs text-[var(--cc-muted)]">{shortDate(pay.t)}</td>
                    <td className="px-3 py-2.5">
                      <span className="block max-w-[220px] truncate">{pay.payer || pay.name || pay.email || 'Unknown'}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ background: SOURCE_BY_KEY[pay.source ?? 'other'].color }} aria-hidden />
                        {SOURCE_BY_KEY[pay.source ?? 'other'].label}
                      </span>
                      {pay.method === 'outside' ? <span className="block text-[var(--cc-faint)]">Paid outside Stripe</span> : null}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[var(--cc-muted)]">
                      <span className="block max-w-[260px] truncate">{pay.description || pay.account}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                      {pay.status === 'paid' ? (
                        <span><span className="text-[#4ade80]" aria-hidden>✓ </span>Paid</span>
                      ) : pay.status === 'failed' ? (
                        <span title={pay.failure ?? undefined}><span className="text-[#f87171]" aria-hidden>✕ </span>Failed</span>
                      ) : (
                        <span><span className="text-[var(--cc-muted)]" aria-hidden>↩ </span>Refunded</span>
                      )}
                    </td>
                    <td className="px-5 py-2.5 text-right font-medium cc-num">{fmtMoney(pay.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
