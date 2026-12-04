'use client'

import { useCommand } from '@/components/command/CommandProvider'
import { DayBars } from '@/components/command/charts'
import { Card, Empty, KpiTile, Skeleton } from '@/components/command/ui'
import { fmtInt, fmtMoney } from '@/lib/command/aggregate'
import type { SubscriptionRow } from '@/lib/command/types'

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
  const { view, payments, paymentsError, loading, filters, openPerson } = useCommand()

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
  const prevLabel = `previous ${filters.days} days`

  return (
    <div className="space-y-4">
      {payments?.warnings.length ? (
        <div className="rounded-xl border border-[#5a4a1a] bg-[#2a2410] px-4 py-3 text-xs text-[#fcd34d]">
          <span aria-hidden>⚠ </span>
          {payments.warnings.join(' ')}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {k.revenue ? <KpiTile label="Money collected" value={fmtMoney(k.revenue.value)} metric={k.revenue} compareLabel={prevLabel} color="#0aac23" /> : null}
        <KpiTile label="Monthly recurring" value={fmtMoney(k.mrrCents ?? 0)} compareLabel="" footnote={`${fmtInt(k.activeSubs ?? 0)} active subscriptions`} />
        <KpiTile label="New subscriptions" value={fmtInt(p.newSubs.length)} compareLabel="" footnote={`${fmtInt(p.canceled.length)} canceled in range`} />
        <KpiTile
          label="Failed payments"
          value={fmtInt(p.failed)}
          compareLabel=""
          footnote={p.refundedCents ? `${fmtMoney(p.refundedCents)} refunded` : 'No refunds in range'}
        />
      </div>

      <Card title="Money collected per day" hint="Live charges only, net of refunds. Test-mode and team-account payments are left out.">
        {p.paidCents === 0 ? <Empty title="No payments in this range" /> : <DayBars days={view.days} dataKey="revenueCents" color="#0aac23" name="Collected" money />}
      </Card>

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

      <Card title="Payments" hint={`${fmtInt(p.inRange.length)} in the last ${filters.days} days`} pad={false}>
        {p.inRange.length === 0 ? (
          <Empty title="No payments in this range" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-[var(--cc-line)] text-[11px] uppercase tracking-wide text-[var(--cc-faint)]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Date</th>
                  <th className="px-3 py-2.5 font-medium">Customer</th>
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
                      <span className="block max-w-[220px] truncate">{pay.name || pay.email || 'Unknown'}</span>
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
