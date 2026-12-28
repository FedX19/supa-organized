'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { FullLogo } from '@/components/Logo'
import { BotToggle } from '@/components/attribution/BotToggle'

/**
 * The one sidebar for the whole app. Every page — Command Center, marketing
 * (MDC Track) and admin — renders this same nav, so moving between them never
 * changes the frame around the content.
 */

export type ProductId = 'command' | 'ops' | 'attribution'

interface SidebarProps {
  userEmail: string
  onLogout: () => void
  activeView?: string
  connectionName?: string
  isOpen?: boolean
  onClose?: () => void
  product?: ProductId
}

interface NavItem {
  product: ProductId
  view: string
  name: string
  href: string
  icon: string
  live?: boolean
}

const ICON = {
  grid: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  people: 'M17 20h5v-2a4 4 0 00-5-3.87M9 20H2v-2a4 4 0 015-3.87m6-5.13a4 4 0 11-8 0 4 4 0 018 0zm6 2a3 3 0 11-6 0 3 3 0 016 0z',
  play: 'M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  list: 'M4 6h16M4 12h10M4 18h13',
  money: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8V6m0 12v-2m9-4a9 9 0 11-18 0 9 9 0 0118 0z',
  bolt: 'M13 10V3L4 14h7v7l9-11h-7z',
  clock: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  trend: 'M3 3v18h18M7 15l4-4 3 2 5-7',
  globe: 'M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9',
  screen: 'M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  funnel: 'M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z',
  pie: 'M11 3.055A9.001 9.001 0 1020.945 13H11V3.055zM20.488 9H15V3.512A9.025 9.025 0 0120.488 9z',
  mail: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  gear: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
  search: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
  bars: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
  card: 'M3 10h18M7 15h2m4 0h4M5 6h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z',
  link: 'M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1',
} as const

export const NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Command center',
    items: [
      { product: 'command', view: 'overview', name: 'Overview', href: '/command', icon: ICON.grid },
      { product: 'command', view: 'people', name: 'People', href: '/command/people', icon: ICON.people },
      { product: 'command', view: 'trials', name: 'League trials', href: '/command/trials', icon: ICON.clock },
      { product: 'command', view: 'arcade', name: 'Arcade', href: '/command/arcade', icon: ICON.play },
      { product: 'command', view: 'tools', name: 'Tools', href: '/command/tools', icon: ICON.list },
      { product: 'command', view: 'revenue', name: 'Revenue', href: '/command/revenue', icon: ICON.money },
      { product: 'command', view: 'live', name: 'Live', href: '/command/live', icon: ICON.bolt, live: true },
    ],
  },
  {
    title: 'Marketing',
    items: [
      { product: 'attribution', view: 'command', name: 'Traffic', href: '/attribution', icon: ICON.trend },
      { product: 'attribution', view: 'sources', name: 'Sources', href: '/attribution/sources', icon: ICON.pie },
      { product: 'attribution', view: 'funnel', name: 'Funnel', href: '/attribution/funnel', icon: ICON.funnel },
      { product: 'attribution', view: 'website', name: 'MDC website', href: '/attribution/website', icon: ICON.globe },
      { product: 'attribution', view: 'unite', name: 'UniteHQ traffic', href: '/attribution/unite', icon: ICON.screen },
      { product: 'attribution', view: 'ecosystem', name: 'Ecosystem', href: '/attribution/ecosystem', icon: ICON.bars },
      { product: 'attribution', view: 'orgs', name: 'Orgs emailed', href: '/attribution/orgs', icon: ICON.mail },
      { product: 'attribution', view: 'live', name: 'Visitor feed', href: '/attribution/live', icon: ICON.bolt },
      { product: 'attribution', view: 'setup', name: 'Tracking setup', href: '/attribution/setup', icon: ICON.gear },
    ],
  },
  {
    title: 'Admin',
    items: [
      { product: 'ops', view: 'dashboard', name: 'Support tools', href: '/dashboard?view=dashboard', icon: ICON.search },
      { product: 'ops', view: 'pulse', name: 'Usage detail', href: '/dashboard?view=pulse', icon: ICON.bolt },
      { product: 'ops', view: 'analytics', name: 'Analytics', href: '/dashboard?view=analytics', icon: ICON.bars },
      { product: 'ops', view: 'revenue', name: 'Stripe detail', href: '/dashboard?view=revenue', icon: ICON.card },
      { product: 'ops', view: 'connections', name: 'Connection', href: '/dashboard?view=connections', icon: ICON.link },
    ],
  },
]

const DEFAULT_VIEW: Record<ProductId, string> = { command: 'overview', ops: 'pulse', attribution: 'command' }

/** The nav label for the current page — used as the header title. */
export function navTitle(product: ProductId, activeView?: string): string {
  const view = activeView || DEFAULT_VIEW[product]
  for (const section of NAV_SECTIONS) {
    const hit = section.items.find((i) => i.product === product && i.view === view)
    if (hit) return hit.name
  }
  return 'Press Box'
}

export function Sidebar({
  userEmail,
  onLogout,
  activeView,
  connectionName,
  isOpen = false,
  onClose,
  product = 'ops',
}: SidebarProps) {
  const current = activeView || DEFAULT_VIEW[product]
  const close = () => onClose?.()

  // 19 destinations don't fit a short laptop screen, so keep the current one in view.
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [product, current])

  return (
    <>
      {isOpen ? <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={close} /> : null}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 shrink-0 flex-col border-r border-[#262626] bg-[#0f0f0f] transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <Link href="/command" onClick={close} aria-label="Command center home">
            <FullLogo className="h-10 w-40" />
          </Link>
          <button
            type="button"
            onClick={close}
            className="grid h-9 w-9 place-items-center rounded-lg text-[#9c9c9c] hover:text-[#efefef] lg:hidden"
            aria-label="Close menu"
          >
            ✕
          </button>
        </div>

        <nav ref={navRef} className="flex-1 overflow-y-auto px-3 pb-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="mt-3 first:mt-0">
              <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#6b6b6b]">
                {section.title}
              </p>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const active = item.product === product && item.view === current
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={close}
                        aria-current={active ? 'page' : undefined}
                        className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors lg:min-h-[36px] ${
                          active
                            ? 'bg-[#1e1e1e] text-[#efefef]'
                            : 'text-[#9c9c9c] hover:bg-[#161616] hover:text-[#efefef]'
                        }`}
                      >
                        <svg className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={item.icon} />
                        </svg>
                        {item.name}
                        {item.live ? <span className="cc-live-dot ml-auto h-1.5 w-1.5 rounded-full bg-[#0aac23]" /> : null}
                      </Link>
                    </li>
                  )
                })}
              </ul>
              {section.title === 'Marketing' && product === 'attribution' ? (
                <div className="mt-2 px-1">
                  <BotToggle />
                </div>
              ) : null}
            </div>
          ))}
        </nav>

        <div className="border-t border-[#262626] p-4">
          {connectionName ? (
            <p className="mb-2 flex items-center gap-2 text-[11px] text-[#9c9c9c]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#0aac23]" />
              <span className="truncate">Connected · {connectionName}</span>
            </p>
          ) : null}
          <p className="truncate text-xs text-[#efefef]">{userEmail}</p>
          <button
            type="button"
            onClick={() => {
              onLogout()
              close()
            }}
            className="mt-1 min-h-[28px] text-xs text-[#9c9c9c] hover:text-[#efefef]"
          >
            Log out
          </button>
        </div>
      </aside>
    </>
  )
}

export function MobileMenuButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[#9c9c9c] hover:text-[#efefef] lg:hidden"
      aria-label="Open menu"
    >
      <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    </button>
  )
}

/**
 * Sidebar + sticky title bar + content column. Every page in the app sits in
 * this frame; `controls` is whatever that page needs in the bar.
 */
export function AppFrame({
  product,
  activeView,
  title,
  userEmail,
  onLogout,
  connectionName,
  isOpen,
  onOpen,
  onClose,
  controls,
  children,
}: {
  product: ProductId
  activeView?: string
  title?: string
  userEmail: string
  onLogout: () => void
  connectionName?: string
  isOpen: boolean
  onOpen: () => void
  onClose: () => void
  controls?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="cc flex min-h-screen bg-[#0a0a0a]">
      <Sidebar
        product={product}
        activeView={activeView}
        userEmail={userEmail}
        onLogout={onLogout}
        connectionName={connectionName}
        isOpen={isOpen}
        onClose={onClose}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#262626] bg-[#0a0a0a]/90 backdrop-blur">
          <div className="mx-auto flex min-h-[60px] w-full max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
            <MobileMenuButton onClick={onOpen} />
            <h1 className="mr-auto text-lg font-semibold tracking-tight text-[#efefef]">
              {title ?? navTitle(product, activeView)}
            </h1>
            {controls}
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  )
}
