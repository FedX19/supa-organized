'use client'

import { CommandProvider } from '@/components/command/CommandProvider'
import { CommandShell } from '@/components/command/CommandShell'

export default function CommandLayout({ children }: { children: React.ReactNode }) {
  return (
    <CommandProvider>
      <CommandShell>{children}</CommandShell>
    </CommandProvider>
  )
}
