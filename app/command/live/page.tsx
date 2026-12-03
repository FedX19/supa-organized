'use client'

import { useCommand } from '@/components/command/CommandProvider'
import { ActivityFeed } from '@/components/command/ActivityFeed'
import { Card, Empty, Skeleton } from '@/components/command/ui'
import { timeAgo } from '@/lib/command/aggregate'
import { useAttributionEvents } from '@/lib/attribution/use-attribution'

const EVENT_LABEL: Record<string, string> = {
  page_view: 'Viewed',
  cta_click: 'Clicked a button on',
  cta_to_unite: 'Clicked through to UniteHQ from',
  form_submit: 'Submitted a form on',
  checkout_started: 'Started checkout on',
  purchase_completed: 'Completed a purchase',
  invoice_paid: 'Paid an invoice',
  game_opened: 'Opened a game',
}

export default function LivePage() {
  const { view, loading, lastLoadedAt } = useCommand()
  const visitors = useAttributionEvents(undefined, 15000)

  if (loading || !view) return <Skeleton className="h-96" />

  const humans = visitors.events.filter((e) => !e.is_bot).slice(0, 40)

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card
        title="People in the apps"
        hint={`Signed-in accounts · refreshes every minute${lastLoadedAt ? ` · updated ${timeAgo(lastLoadedAt.toISOString()).toLowerCase()}` : ''}`}
        action={<span className="cc-live-dot mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--cc-good)]" />}
      >
        <ActivityFeed items={view.feed} limit={60} />
      </Card>

      <Card
        title="Visitors on the sites"
        hint="Anonymous traffic on modern-day-coach.com and UniteHQ · bots hidden"
        action={<span className="cc-live-dot mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--cc-good)]" />}
      >
        {visitors.error ? (
          <Empty title="Visitor feed unavailable" body={visitors.error} />
        ) : humans.length === 0 ? (
          <Empty title={visitors.loading ? 'Loading visitors…' : 'No visitors yet'} />
        ) : (
          <ul className="divide-y divide-[var(--cc-line)]">
            {humans.map((e) => {
              const place = [e.city, e.region].filter(Boolean).join(', ')
              return (
                <li key={e.id} className="flex items-center gap-3 px-1 py-2.5">
                  <span
                    className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-[var(--cc-raised)] text-[10px] font-semibold text-[var(--cc-muted)] ring-1 ring-[var(--cc-line)]"
                    title={e.property === 'website' ? 'modern-day-coach.com' : 'UniteHQ'}
                  >
                    {e.property === 'website' ? 'MDC' : 'UHQ'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">
                      <span className="text-[var(--cc-muted)]">{EVENT_LABEL[e.event_type] ?? e.event_type.replace(/_/g, ' ')}</span>{' '}
                      {e.path && !/purchase|invoice/.test(e.event_type) ? <span className="font-medium">{e.path}</span> : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-[var(--cc-faint)]">
                      {[e.source_label || e.source || 'Direct', e.device, place].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--cc-faint)] cc-num">{timeAgo(e.created_at)}</span>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
