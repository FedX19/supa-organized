import { NextRequest, NextResponse } from 'next/server'
import { getCustomerClient, errorStatus, errorMessage } from '@/lib/customer-client'
import { collectPayments } from '@/lib/command/payments'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Live Stripe read: charges plus every subscription. `days=all` (the default)
 * reads every charge so lifetime and year-to-date totals are complete.
 */
export async function GET(request: NextRequest) {
  try {
    const raw = request.nextUrl.searchParams.get('days') ?? 'all'
    const days = raw === 'all' ? null : Math.min(Math.max(Number(raw) || 180, 14), 3650)
    const client = await getCustomerClient(request)
    const payload = await collectPayments(client, { windowDays: days })
    return NextResponse.json(payload)
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorMessage(error) },
      { status: errorStatus(error) }
    )
  }
}
