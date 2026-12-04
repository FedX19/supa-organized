'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createSupabaseClient } from '@/lib/supabase'
import { AppFrame } from '@/components/Sidebar'

export function AttributionShell({
  children,
  activeNav,
}: {
  children: React.ReactNode
  activeNav: string
}) {
  const router = useRouter()
  const [userEmail, setUserEmail] = useState('')
  const [ready, setReady] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    const supabase = createSupabaseClient()
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.replace('/login')
        return
      }
      setUserEmail(session.user.email || 'user')
      setReady(true)
    })
  }, [router])

  const handleLogout = async () => {
    const supabase = createSupabaseClient()
    await supabase.auth.signOut()
    router.replace('/login')
  }

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center text-sm text-[#9c9c9c]">
        Loading…
      </div>
    )
  }

  return (
    <AppFrame
      product="attribution"
      activeView={activeNav}
      userEmail={userEmail}
      onLogout={handleLogout}
      isOpen={mobileOpen}
      onOpen={() => setMobileOpen(true)}
      onClose={() => setMobileOpen(false)}
    >
      {children}
    </AppFrame>
  )
}
