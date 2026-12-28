'use client'

import Link from 'next/link'
import { NAV_MORE } from '@/components/Sidebar'
import { Card } from '@/components/command/ui'

export default function MorePage() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {NAV_MORE.map((section) => (
        <Card key={section.title} title={section.title}>
          <ul className="divide-y divide-[var(--cc-line)]">
            {section.items.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="block min-h-[44px] py-2.5 hover:text-white">
                  <span className="block text-sm font-medium">{item.name}</span>
                  <span className="block text-xs text-[var(--cc-muted)]">{item.about}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  )
}
