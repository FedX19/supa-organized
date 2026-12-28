'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createSupabaseClient } from '@/lib/supabase'
import { buildView, Filters, RangeDays, View } from '@/lib/command/aggregate'
import type { OverviewPayload, PaymentsPayload } from '@/lib/command/types'

/**
 * One load, shared by every Command Center page. Moving between Overview,
 * People, Tools, Revenue and Live never refetches — the data lives here and
 * each page is just a different cut of it.
 */

const WINDOW_DAYS = 180
const REFRESH_MS = 60_000
const PREFS_KEY = 'cc:filters'

interface CommandState {
  userEmail: string
  overview: OverviewPayload | null
  payments: PaymentsPayload | null
  view: View | null
  loading: boolean
  refreshing: boolean
  error: string | null
  needsConnection: boolean
  paymentsError: string | null
  lastLoadedAt: Date | null
  filters: Filters
  setDays: (d: RangeDays) => void
  /** Which day the Day view shows, counted back from today. */
  setDayBack: (n: number) => void
  setIncludeTeam: (v: boolean) => void
  refresh: () => void
  selectedPersonId: string | null
  openPerson: (id: string | null) => void
  logout: () => void
}

const Ctx = createContext<CommandState | null>(null)

export function useCommand(): CommandState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useCommand must be used inside CommandProvider')
  return v
}

async function getToken(): Promise<string | null> {
  const supabase = createSupabaseClient()
  const { data } = await supabase.auth.getSession()
  const session = data.session
  if (session?.access_token) {
    const expiresAt = (session.expires_at ?? 0) * 1000
    if (expiresAt - Date.now() > 60_000) return session.access_token
  }
  const refreshed = await supabase.auth.refreshSession()
  return refreshed.data.session?.access_token ?? session?.access_token ?? null
}

function readPrefs(): Filters {
  const fallback: Filters = { days: 30, includeTeam: false }
  try {
    const raw = window.localStorage.getItem(PREFS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<Filters>
    return {
      days: parsed.days === 1 || parsed.days === 7 || parsed.days === 90 ? parsed.days : 30,
      includeTeam: Boolean(parsed.includeTeam),
    }
  } catch {
    return fallback
  }
}

export function CommandProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [userEmail, setUserEmail] = useState('')
  const [ready, setReady] = useState(false)
  const [overview, setOverview] = useState<OverviewPayload | null>(null)
  const [payments, setPayments] = useState<PaymentsPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [needsConnection, setNeedsConnection] = useState(false)
  const [paymentsError, setPaymentsError] = useState<string | null>(null)
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null)
  const [filters, setFilters] = useState<Filters>({ days: 30, includeTeam: false })
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null)
  const inFlight = useRef(false)

  useEffect(() => {
    setFilters(readPrefs())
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

  const persist = useCallback((next: Filters) => {
    setFilters(next)
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ days: next.days, includeTeam: next.includeTeam }))
    } catch {
      /* private mode — the choice just won't be remembered */
    }
  }, [])

  const load = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setRefreshing(true)
    try {
      const token = await getToken()
      if (!token) {
        router.replace('/login')
        return
      }
      const headers = { Authorization: `Bearer ${token}` }

      // Activity first: it is the fast one and the page is useful without money.
      const res = await fetch(`/api/command/overview?days=${WINDOW_DAYS}`, { headers, cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        if (res.status === 404) setNeedsConnection(true)
        setError(data.error || `Could not load activity (HTTP ${res.status})`)
      } else {
        setOverview(data as OverviewPayload)
        setNeedsConnection(false)
        setError(null)
        setLastLoadedAt(new Date())
      }
      setLoading(false)

      if (res.ok) {
        const payRes = await fetch('/api/command/payments?days=all', { headers, cache: 'no-store' })
        const pay = await payRes.json().catch(() => ({}))
        if (!payRes.ok || !pay.success) {
          setPaymentsError(pay.error || `Could not load payments (HTTP ${payRes.status})`)
        } else {
          setPayments(pay as PaymentsPayload)
          setPaymentsError(null)
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load')
      setLoading(false)
    } finally {
      inFlight.current = false
      setRefreshing(false)
    }
  }, [router])

  useEffect(() => {
    if (!ready) return
    void load()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, REFRESH_MS)
    return () => window.clearInterval(id)
  }, [ready, load])

  const view = useMemo(
    () => (overview ? buildView(overview, payments, filters, lastLoadedAt ?? new Date()) : null),
    [overview, payments, filters, lastLoadedAt]
  )

  const logout = useCallback(async () => {
    const supabase = createSupabaseClient()
    await supabase.auth.signOut()
    router.replace('/login')
  }, [router])

  const value: CommandState = {
    userEmail,
    overview,
    payments,
    view,
    loading: loading || !ready,
    refreshing,
    error,
    needsConnection,
    paymentsError,
    lastLoadedAt,
    filters,
    // Opening the Day view always starts on today; the chosen day is not remembered between visits.
    setDays: (days) => persist({ ...filters, days, dayBack: 0 }),
    setDayBack: (n) => setFilters({ ...filters, dayBack: Math.min(89, Math.max(0, n)) }),
    setIncludeTeam: (includeTeam) => persist({ ...filters, includeTeam }),
    refresh: () => void load(),
    selectedPersonId,
    openPerson: setSelectedPersonId,
    logout: () => void logout(),
  }

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
