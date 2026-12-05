'use client'

import { useEffect, useMemo } from 'react'
import { fmtInt, fmtMoney, personTimeline, timeAgo } from '@/lib/command/aggregate'
import { TOOLS, ToolKey } from '@/lib/command/types'
import { useCommand } from './CommandProvider'
import { Avatar, Empty, KindTag, StatusPill, ToolDot } from './ui'

function dayHeading(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

/** One person's whole story: who they are, what they pay, everything they did. */
export function PersonDrawer() {
  const { selectedPersonId, openPerson, overview, view, payments } = useCommand()

  useEffect(() => {
    if (!selectedPersonId) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openPerson(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedPersonId, openPerson])

  const row = useMemo(
    () => view?.people.find((r) => r.person.id === selectedPersonId) ?? null,
    [view, selectedPersonId]
  )
  const person = row?.person ?? overview?.people.find((p) => p.id === selectedPersonId) ?? null
  const timeline = useMemo(
    () => (overview && selectedPersonId ? personTimeline(overview, selectedPersonId) : []),
    [overview, selectedPersonId]
  )

  if (!selectedPersonId || !person) return null

  const byTool = new Map<ToolKey, number>()
  for (const e of timeline) byTool.set(e.tool, (byTool.get(e.tool) ?? 0) + 1)
  const toolRows = TOOLS.filter((t) => byTool.has(t.key)).sort((a, b) => byTool.get(b.key)! - byTool.get(a.key)!)
  const maxTool = Math.max(1, ...Array.from(byTool.values()))
  const myPayments = (payments?.payments ?? []).filter((p) => p.profileId === person.id)
  const mySubs = (payments?.subscriptions ?? []).filter((s) => s.profileId === person.id)

  const groups: { day: string; items: typeof timeline }[] = []
  for (const e of timeline.slice(0, 300)) {
    const day = dayHeading(e.t)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(e)
    else groups.push({ day, items: [e] })
  }

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={`${person.name} activity`}>
      <div className="absolute inset-0 bg-black/60" onClick={() => openPerson(null)} />
      <div className="cc-drawer absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-[var(--cc-line)] bg-[#0f0f0f]">
        <header className="flex items-start gap-3 border-b border-[var(--cc-line)] p-5">
          <Avatar name={person.name} size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold">{person.name}</p>
            <p className="truncate text-xs text-[var(--cc-muted)]">{person.email ?? 'No email on file'}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <KindTag kind={person.kind} />
              {row ? <StatusPill status={row.status} /> : null}
              {person.internal ? (
                <span className="text-xs text-[var(--cc-warn)]">
                  {person.identity === 'admin' ? 'Admin account' : person.identity === 'test' ? 'Test account' : 'Internal account'} · hidden by default
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => openPerson(null)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--cc-muted)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)]"
            aria-label="Close"
          >
            ✕
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <dl className="grid grid-cols-2 gap-px border-b border-[var(--cc-line)] bg-[var(--cc-line)]">
            {[
              ['Last signed in', timeAgo(person.lastSignInAt)],
              ['Joined', person.signedUpAt ? new Date(person.signedUpAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Unknown'],
              ['Actions (last 180 days)', fmtInt(timeline.length)],
              ['Access', person.access ?? (person.paying ? 'Paying' : 'Free account')],
            ].map(([k, v]) => (
              <div key={k} className="bg-[#0f0f0f] px-5 py-3">
                <dt className="text-[11px] text-[var(--cc-muted)]">{k}</dt>
                <dd className="mt-0.5 text-sm font-medium">{v}</dd>
              </div>
            ))}
          </dl>

          {person.orgs.length ? (
            <div className="border-b border-[var(--cc-line)] px-5 py-3">
              <p className="text-[11px] text-[var(--cc-muted)]">Organizations</p>
              <p className="mt-0.5 text-sm">{person.orgs.join(' · ')}</p>
            </div>
          ) : null}

          {toolRows.length ? (
            <div className="border-b border-[var(--cc-line)] px-5 py-4">
              <p className="mb-2.5 text-xs font-semibold">Tools used</p>
              <ul className="space-y-2">
                {toolRows.map((t) => (
                  <li key={t.key} className="text-xs">
                    <div className="mb-1 flex justify-between">
                      <span>{t.label}</span>
                      <span className="text-[var(--cc-muted)] cc-num">{fmtInt(byTool.get(t.key)!)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--cc-raised)]">
                      <div className="h-1.5 rounded-full" style={{ width: `${(byTool.get(t.key)! / maxTool) * 100}%`, background: t.color }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {myPayments.length || mySubs.length ? (
            <div className="border-b border-[var(--cc-line)] px-5 py-4">
              <p className="mb-2.5 text-xs font-semibold">Payments</p>
              {mySubs.map((s) => (
                <p key={s.id} className="mb-1.5 text-xs text-[var(--cc-muted)]">
                  Subscription · <span className="text-[var(--cc-text)]">{s.status.replace('_', ' ')}</span> · {fmtMoney(s.monthlyCents)}/mo
                </p>
              ))}
              <ul className="space-y-1.5">
                {myPayments.slice(0, 12).map((p) => (
                  <li key={p.id} className="flex justify-between text-xs">
                    <span className="text-[var(--cc-muted)]">
                      {new Date(p.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ·{' '}
                      {p.status === 'paid' ? 'Paid' : p.status === 'failed' ? '✕ Failed' : '↩ Refunded'}
                    </span>
                    <span className="font-medium cc-num">{fmtMoney(p.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="px-5 py-4">
            <p className="mb-3 text-xs font-semibold">Activity timeline</p>
            {groups.length === 0 ? (
              <Empty
                title="No tracked activity"
                body={person.lastSignInAt ? 'They have signed in, but have not done anything that leaves a record in the last 180 days.' : 'This account has never signed in.'}
              />
            ) : (
              <div className="space-y-4">
                {groups.map((g) => (
                  <div key={g.day}>
                    <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--cc-faint)]">{g.day}</p>
                    <ul className="space-y-1.5 border-l border-[var(--cc-line)] pl-3">
                      {g.items.map((e, i) => (
                        <li key={`${e.t}-${i}`} className="flex items-baseline gap-2 text-xs">
                          <span className="translate-y-[1px]">
                            <ToolDot tool={e.tool} size={7} />
                          </span>
                          <span className="min-w-0 flex-1">
                            {e.a}
                            {e.d ? <span className="text-[var(--cc-muted)]"> · {e.d}</span> : null}
                          </span>
                          <span className="shrink-0 text-[var(--cc-faint)] cc-num">
                            {new Date(e.t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {timeline.length > 300 ? (
                  <p className="text-xs text-[var(--cc-faint)]">Showing the latest 300 of {fmtInt(timeline.length)}.</p>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
