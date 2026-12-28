'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AppFrame } from '@/components/Sidebar'
import { timeAgo } from '@/lib/command/aggregate'
import { useCommand } from './CommandProvider'
import { PersonDrawer } from './PersonDrawer'
import { Segmented } from './ui'

const VIEW_BY_PATH: Record<string, string> = {
  '/command': 'overview',
  '/command/people': 'people',
  '/command/trials': 'trials',
  '/command/marketing': 'marketing',
  '/command/apps': 'apps',
  '/command/activity': 'activity',
  '/command/more': 'more',
  '/command/tools': 'tools',
  '/command/revenue': 'revenue',
  '/command/live': 'live',
}

export function CommandShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const cc = useCommand()
  const [open, setOpen] = useState(false)

  return (
    <>
      <AppFrame
        product="command"
        activeView={VIEW_BY_PATH[pathname ?? ''] ?? 'overview'}
        userEmail={cc.userEmail}
        onLogout={cc.logout}
        isOpen={open}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        controls={
          <>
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
          </>
        }
      >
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
      </AppFrame>
      <PersonDrawer />
    </>
  )
}
