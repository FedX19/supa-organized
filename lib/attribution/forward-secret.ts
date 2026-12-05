import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * True when the request carries MDC_TRACK_FORWARD_SECRET. Both sides are trimmed
 * (a stray newline pasted into Vercel or a shell export is the usual cause of a
 * 401), then compared in constant time. The secret itself is never logged.
 */
export function forwardSecretMatches(given: string | null | undefined, expected = process.env.MDC_TRACK_FORWARD_SECRET): boolean {
  const want = (expected || '').trim()
  const got = (given || '').trim()
  if (!want || !got) return false
  const a = createHash('sha256').update(want).digest()
  const b = createHash('sha256').update(got).digest()
  return timingSafeEqual(a, b)
}
