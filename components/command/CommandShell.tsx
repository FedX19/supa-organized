'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FullLogo } from '@/components/Logo'
import { timeAgo } from '@/lib/command/aggregate'
import { useCommand } from './CommandProvider'
import { PersonDrawer } from './PersonDrawer'
import { Segmented } from './ui'

const NAV = [
  { href: '/command', label: 'Overview', icon: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z' },
  { href: '/command/people', label: 'People', icon: 'M17 20h5v-2a4 4 0 00-5-3.87M9 20H2v-2a4 4 0 015-3.87m6-5.13a4 4 0 11-8 0 4 4 0 018 0zm6 2a3 3 0 11-6 0 3 3 0 016 0z' },
  { href: '/command/tools', label: 'Tools', icon: 'M4 6h16M4 12h10M4 18h13' },
  { href: '/command/revenue', label: 'Revenue', icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8V6m0 12v-2m9-4a9 9 0 11-18 0 9 9 0 0118 0z' },
  { href: '/command/live', label: 'Live', icon: 'M13 10V3L4 14h7v7l9-11h-7z' },
] as const

const MORE = [
  { href: '/attribution', label: 'Marketing & traffic' },
  { href: '/dashboard?view=dashboard', label: 'Support tools' },
  { href: '/dashboard?view=connections', label: 'Setup' },
] as const

function Icon({ d }: { d: string }) {
  return (
    <svg className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={d} />
    </svg>
  )
}

export function CommandShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const cc = useCommand()
  const [open, setOpen] = useState(false)
  const current = NAV.find((n) => n.href === pathname) ?? NAV[0]

  return (
    <div className="cc flex min-h-screen bg-[var(--cc-bg)]">
      {open ? <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setOpen(false)} /> : null}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[var(--cc-line)] bg-[#0f0f0f] transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Link href="/command" className="block px-5 pb-4 pt-5" onClick={() => setOpen(false)}>
          <FullLogo className="h-10 w-40" />
        </Link>
        <p className="px-5 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--cc-faint)]">Command center</p>
        <nav className="flex-1 overflow-y-auto px-3">
          <ul className="space-y-0.5">
            {NAV.map((n) => {
              const active = n.href === current.href
              return (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[var(--cc-raised)] text-[var(--cc-text)]'
                        : 'text-[var(--cc-muted)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)]'
                    }`}
                  >
                    <Icon d={n.icon} />
                    {n.label}
                    {n.href === '/command/live' ? (
                      <span className="cc-live-dot ml-auto h-1.5 w-1.5 rounded-full bg-[var(--cc-good)]" />
                    ) : null}
                  </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-6 px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--cc-faint)]">More</p>
          <ul className="space-y-0.5">
            {MORE.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  className="flex min-h-[40px] items-center rounded-lg px-3 text-sm text-[var(--cc-muted)] hover:bg-[var(--cc-surface)] hover:text-[var(--cc-text)]"
                >
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="border-t border-[var(--cc-line)] p-4">
          <p className="truncate text-xs text-[var(--cc-text)]">{cc.userEmail}</p>
          <button type="button" onClick={cc.logout} className="mt-1 min-h-[28px] text-xs text-[var(--cc-muted)] hover:text-[var(--cc-text)]">
            Log out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[var(--cc-line)] bg-[#0a0a0a]/90 backdrop-blur">
          <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="-ml-2 grid h-10 w-10 place-items-center rounded-lg text-[var(--cc-muted)] hover:text-[var(--cc-text)] lg:hidden"
              aria-label="Open menu"
            >
              <Icon d="M4 6h16M4 12h16M4 18h16" />
            </button>
            <h1 className="mr-auto text-lg font-semibold tracking-tight">{current.label}</h1>

            <button
              type="button"
              onClick={() => cc.setIncludeTeam(!cc.filters.includeTeam)}
              aria-pressed={cc.filters.includeTeam}
              className="order-3 flex min-h-[36px] items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-[var(--cc-muted)] ring-1 ring-[var(--cc-line)] hover:text-[var(--cc-text)] sm:order-none"
              title="Platform admins and test accounts"
            >
              <span
                className={`relative h-4 w-7 rounded-full transition-colors ${cc.filters.includeTeam ? 'bg-[#338ced]' : 'bg-[#3a3a3a]'}`}
              >
                <span
                  className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${cc.filters.includeTeam ? 'left-3.5' : 'left-0.5'}`}
                />
              </span>
              Include team
            </button>
            <Segmented
              label="Date range"
              value={cc.filters.days}
              onChange={cc.setDays}
              options={[
                { value: 7, label: '7 days' },
                { value: 30, label: '30 days' },
                { value: 90, label: '90 days' },
              ]}
            />
            <button
              type="button"
              onClick={cc.refresh}
              disabled={cc.refreshing}
              className="grid h-9 w-9 place-items-center rounded-lg text-[var(--cc-muted)] ring-1 ring-[var(--cc-line)] hover:text-[var(--cc-text)] disabled:opacity-50"
              aria-label="Refresh"
              title={cc.lastLoadedAt ? `Updated ${timeAgo(cc.lastLoadedAt.toISOString())}` : 'Refresh'}
            >
              <svg className={`h-4 w-4 ${cc.refreshing ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h5M20 20v-5h-5M5.5 15a7 7 0 0011.9 2.5L20 15M4 9l2.6-2.5A7 7 0 0118.5 9" />
              </svg>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
          {cc.needsConnection ? (
            <div className="cc-card mx-auto mt-10 max-w-md p-6 text-center">
              <p className="text-base font-semibold">Connect UniteHQ first</p>
              <p className="mt-1 text-sm text-[var(--cc-muted)]">
                This account has no saved UniteHQ database connection, so there is nothing to read yet.
              </p>
              <Link href="/dashboard?view=connections" className="mt-4 inline-flex min-h-[40px] items-center rounded-lg bg-[var(--cc-text)] px-4 text-sm font-semibold text-black">
                Open setup
              </Link>
            </div>
          ) : (
            <>
              {cc.error ? (
                <div className="mb-4 rounded-xl border border-[#5a2323] bg-[#2a1414] px-4 py-3 text-sm text-[#fca5a5]">
                  <span aria-hidden>⚠ </span>
                  {cc.error}
                </div>
              ) : null}
              {cc.view && cc.view.hiddenTeam.actions > 0 ? (
                <p className="mb-4 text-xs text-[var(--cc-muted)]">
                  Hiding {cc.view.hiddenTeam.actions.toLocaleString()} actions from {cc.view.hiddenTeam.people} team and test
                  accounts.{' '}
                  <button type="button" className="underline hover:text-[var(--cc-text)]" onClick={() => cc.setIncludeTeam(true)}>
                    Show them
                  </button>
                </p>
              ) : null}
              {children}
            </>
          )}
        </main>
      </div>

      <PersonDrawer />
    </div>
  )
}
