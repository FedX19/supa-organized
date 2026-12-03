'use client'

import { FeedItem, timeAgo } from '@/lib/command/aggregate'
import { useCommand } from './CommandProvider'
import { Avatar, Empty, ToolDot } from './ui'
import { TOOL_BY_KEY } from '@/lib/command/types'

export function ActivityFeed({ items, limit = 12 }: { items: FeedItem[]; limit?: number }) {
  const { openPerson } = useCommand()
  if (items.length === 0) {
    return <Empty title="Nothing yet in this range" body="As soon as someone signs in and does something, it shows up here." />
  }
  return (
    <ul className="divide-y divide-[var(--cc-line)]">
      {items.slice(0, limit).map((e, i) => (
        <li key={`${e.t}-${e.p}-${i}`}>
          <button
            type="button"
            onClick={() => e.p && openPerson(e.p)}
            className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-[var(--cc-raised)]"
          >
            <Avatar name={e.name} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                <span className="font-medium">{e.name}</span>{' '}
                <span className="text-[var(--cc-muted)]">{e.a.charAt(0).toLowerCase() + e.a.slice(1)}</span>
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--cc-faint)]">
                <ToolDot tool={e.tool} size={6} />
                {TOOL_BY_KEY[e.tool].label}
                {e.d ? ` · ${e.d}` : ''}
              </span>
            </span>
            <span className="shrink-0 text-[11px] text-[var(--cc-faint)] cc-num">{timeAgo(e.t)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
