import { NextRequest, NextResponse } from 'next/server'
import { getCustomerClient, errorStatus, errorMessage } from '@/lib/customer-client'
import { collectOverview } from '@/lib/command/collect'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Everything the Command Center needs except money: people, sign-ins and the
 * activity stream. Payments are a separate route because they call Stripe
 * live — a Stripe hiccup should cost one panel, not the whole dashboard.
 *
 * The window is twice the longest range the UI offers so every range has a
 * full "previous period" to compare against.
 */
export async function GET(request: NextRequest) {
  try {
    const days = Math.min(Math.max(Number(request.nextUrl.searchParams.get('days') ?? 180), 14), 365)
    const client = await getCustomerClient(request)
    const payload = await collectOverview(client, { windowDays: days })
    return NextResponse.json(payload)
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorMessage(error) },
      { status: errorStatus(error) }
    )
  }
}
