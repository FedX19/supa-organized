import type { GrowthNote } from './types'

export const NOTE_KINDS = ['post', 'ad', 'email', 'event', 'release', 'other'] as const
export const KIND_LABEL: Record<string, string> = { post: 'Social post', ad: 'Ad', email: 'Email or text', event: 'In person', release: 'New feature', other: 'Something else', link: 'Tagged link' }

export type NoteInput = Omit<GrowthNote, 'id'>

/** A note as sent by the form, or the reason it can't be saved. */
export function readNote(body: unknown, now = Date.now()): { note: NoteInput } | { error: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
  if (!title) return { error: 'Say what you did.' }
  const at = typeof b.happenedAt === 'string' ? Date.parse(b.happenedAt) : NaN
  if (Number.isNaN(at) || at > now + 864e5 || at < now - 400 * 864e5) return { error: 'Pick a day in the last year.' }
  const kind = (NOTE_KINDS as readonly string[]).includes(String(b.kind)) ? String(b.kind) : 'other'
  const campaign = typeof b.campaign === 'string' ? b.campaign.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '').slice(0, 60) : ''
  return { note: { title, happenedAt: new Date(at).toISOString(), kind, campaign: campaign || null } }
}
