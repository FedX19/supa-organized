'use client'

import { Suspense, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useCommand } from '@/components/command/CommandProvider'
import { Avatar, IdentityBadge, Card, Empty, KindTag, Skeleton, StatusPill, ToolDot } from '@/components/command/ui'
import { fmtInt, fmtMoney, PersonRow, timeAgo, rangeText } from '@/lib/command/aggregate'

type Show = 'all' | 'active' | 'new' | 'paying' | 'quiet' | 'never'

const PAGE = 60

function matches(row: PersonRow, show: Show): boolean {
  switch (show) {
    case 'active':
      return row.status === 'active' || (row.status === 'new' && (row.actions > 0 || Boolean(row.lastSeenAt)))
    case 'new':
      return row.status === 'new'
    case 'paying':
      return row.person.paying || row.paidCents > 0
    case 'quiet':
      return row.status === 'quiet'
    case 'never':
      return !row.person.lastSignInAt
    default:
      return true
  }
}

function PeopleInner() {
  const { view, loading, filters, openPerson } = useCommand()
  const params = useSearchParams()
  const initial = (params.get('show') as Show) || 'all'
  const [show, setShow] = useState<Show>(initial)
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const counts = useMemo(() => {
    const c: Record<Show, number> = { all: 0, active: 0, new: 0, paying: 0, quiet: 0, never: 0 }
    for (const r of view?.people ?? []) {
      for (const key of Object.keys(c) as Show[]) if (matches(r, key)) c[key]++
    }
    return c
  }, [view])

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (view?.people ?? []).filter(
      (r) =>
        matches(r, show) &&
        (!needle ||
          r.person.name.toLowerCase().includes(needle) ||
          (r.person.email ?? '').toLowerCase().includes(needle) ||
          r.person.orgs.some((o) => o.toLowerCase().includes(needle)))
    )
  }, [view, show, q])

  if (loading || !view) return <Skeleton className="h-96" />

  const maxActions = Math.max(1, ...view.people.map((r) => r.actions))
  const chips: { key: Show; label: string }[] = [
    { key: 'all', label: 'Everyone' },
    { key: 'active', label: 'Active' },
    { key: 'new', label: 'New' },
    { key: 'paying', label: 'Paying' },
    { key: 'quiet', label: 'Gone quiet' },
    { key: 'never', label: 'Never signed in' },
  ]

  return (
    <Card pad={false}>
      <div className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center">
        <div className="relative lg:w-72">
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setLimit(PAGE)
            }}
            placeholder="Search name, email or organization"
            aria-label="Search people"
            className="h-10 w-full rounded-lg bg-[var(--cc-raised)] px-3 text-sm text-[var(--cc-text)] placeholder:text-[var(--cc-faint)] ring-1 ring-[var(--cc-line)] focus:ring-[#338ced]"
          />
        </div>
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:pb-0">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => {
                setShow(c.key)
                setLimit(PAGE)
              }}
              aria-pressed={show === c.key}
              className={`min-h-[36px] shrink-0 rounded-full px-3 text-xs font-medium ring-1 transition-colors ${
                show === c.key
                  ? 'bg-[var(--cc-text)] text-black ring-transparent'
                  : 'text-[var(--cc-muted)] ring-[var(--cc-line)] hover:text-[var(--cc-text)]'
              }`}
            >
              {c.label} <span className="cc-num opacity-70">{fmtInt(counts[c.key])}</span>
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty title="No one matches" body="Try a different filter or a longer date range." />
      ) : (
        <>
          {/* Desktop: table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-[var(--cc-line)] text-[11px] uppercase tracking-wide text-[var(--cc-faint)]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Person</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Last seen</th>
                  <th className="px-3 py-2.5 font-medium">Actions · {rangeText(filters)}</th>
                  <th className="px-3 py-2.5 font-medium">Tools</th>
                  <th className="px-5 py-2.5 font-medium">Access</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((r) => (
                  <tr
                    key={r.person.id}
                    onClick={() => openPerson(r.person.id)}
                    className="cursor-pointer border-b border-[var(--cc-line)] hover:bg-[var(--cc-raised)]"
                  >
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.person.name} size={32} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            {r.person.name}
                            <IdentityBadge identity={r.person.identity ?? (r.person.internal ? 'internal' : 'real')} />
                          </p>
                          <p className="truncate text-xs text-[var(--cc-muted)]">
                            <KindTag kind={r.person.kind} />
                            {r.person.email ? ` · ${r.person.email}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusPill status={r.person.lastSignInAt || r.actions ? r.status : 'never'} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[var(--cc-muted)]">
                      {timeAgo(r.lastSeenAt)}
                      {r.lastAction ? <span className="block text-[var(--cc-faint)]">{r.lastAction}</span> : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="w-8 text-right text-sm font-semibold cc-num">{fmtInt(r.actions)}</span>
                        <span className="h-1.5 w-20 rounded-full bg-[var(--cc-raised)]">
                          <span
                            className="block h-1.5 rounded-full bg-[#338ced]"
                            style={{ width: `${r.actions ? Math.max(4, (r.actions / maxActions) * 100) : 0}%` }}
                          />
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="flex gap-1">
                        {r.tools.length ? r.tools.map((t) => <ToolDot key={t} tool={t} size={9} />) : <span className="text-xs text-[var(--cc-faint)]">—</span>}
                      </span>
                    </td>
                    <td className="px-5 py-2.5 text-xs text-[var(--cc-muted)]">
                      {r.person.paying ? <span className="font-medium text-[#4ade80]">$ Paying</span> : (r.person.access ?? 'Free account')}
                      {r.paidCents > 0 ? <span className="block text-[var(--cc-faint)] cc-num">{fmtMoney(r.paidCents)} in range</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: cards */}
          <ul className="divide-y divide-[var(--cc-line)] border-t border-[var(--cc-line)] md:hidden">
            {rows.slice(0, limit).map((r) => (
              <li key={r.person.id}>
                <button type="button" onClick={() => openPerson(r.person.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                  <Avatar name={r.person.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.person.name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--cc-muted)]">
                      <StatusPill status={r.person.lastSignInAt || r.actions ? r.status : 'never'} />
                      <span>· {timeAgo(r.lastSeenAt)}</span>
                    </span>
                    {r.tools.length ? (
                      <span className="mt-1.5 flex gap-1">
                        {r.tools.map((t) => (
                          <ToolDot key={t} tool={t} size={8} />
                        ))}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold cc-num">{fmtInt(r.actions)}</span>
                    <span className="block text-[10px] text-[var(--cc-faint)]">actions</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between px-5 py-3 text-xs text-[var(--cc-muted)]">
            <span>
              Showing {fmtInt(Math.min(limit, rows.length))} of {fmtInt(rows.length)}
            </span>
            {rows.length > limit ? (
              <button type="button" onClick={() => setLimit(limit + PAGE)} className="min-h-[36px] rounded-lg px-3 font-medium ring-1 ring-[var(--cc-line)] hover:text-[var(--cc-text)]">
                Show more
              </button>
            ) : null}
          </div>
        </>
      )}
    </Card>
  )
}

export default function PeoplePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <PeopleInner />
    </Suspense>
  )
}
