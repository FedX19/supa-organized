import { NextRequest, NextResponse } from 'next/server'
import { getCustomerClient, errorStatus, errorMessage } from '@/lib/customer-client'
import { collectPayments } from '@/lib/command/payments'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Live Stripe read: charges in the window plus every subscription. */
export async function GET(request: NextRequest) {
  try {
    const days = Math.min(Math.max(Number(request.nextUrl.searchParams.get('days') ?? 180), 14), 365)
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
