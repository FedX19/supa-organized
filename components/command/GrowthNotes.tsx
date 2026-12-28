'use client'

import { useCallback, useEffect, useState } from 'react'
import { createSupabaseClient } from '@/lib/supabase'
import { KIND_LABEL, NOTE_KINDS } from '@/lib/command/growth-notes'
import type { GrowthNote } from '@/lib/command/types'

const FIELD = 'mt-1 h-11 w-full rounded-lg bg-[var(--cc-raised)] px-3 text-base text-[var(--cc-text)] ring-1 ring-[var(--cc-line)] sm:text-sm'

async function call(method: 'GET' | 'POST' | 'DELETE', query = '', body?: unknown) {
  const { data } = await createSupabaseClient().auth.getSession()
  const res = await fetch(`/api/command/notes${query}`, {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'Could not reach the notes. Try again.')
  return json
}

export function useGrowthNotes() {
  const [notes, setNotes] = useState<GrowthNote[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'off' | 'failed'>('loading')
  const load = useCallback(async () => {
    try { const r = await call('GET'); setNotes(r.notes); setState(r.ready ? 'ready' : 'off') } catch { setState('failed') }
  }, [])
  useEffect(() => { void load() }, [load])
  const add = async (note: { title: string; kind: string; happenedAt: string; campaign: string }) => {
    const r = await call('POST', '', note)
    setNotes((list) => [r.note as GrowthNote, ...list])
  }
  const remove = async (id: string) => { await call('DELETE', `?id=${id}`); setNotes((list) => list.filter((n) => n.id !== id)) }
  return { notes, state, load, add, remove }
}

const pad = (n: number) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

/** Write down something that did not go out on a tagged link. */
export function NoteForm({ onAdd, onDone }: { onAdd: ReturnType<typeof useGrowthNotes>['add']; onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<string>('post')
  const [day, setDay] = useState(today)
  const [campaign, setCampaign] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError(null)
    // Noon, so the note stays on the chosen day in every nearby time zone.
    try { await onAdd({ title, kind, campaign, happenedAt: new Date(`${day}T12:00:00`).toISOString() }); onDone() }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not save. Try again.') } finally { setBusy(false) }
  }
  return (
    <form onSubmit={(e) => void save(e)} className="mb-4 rounded-lg p-3 ring-1 ring-[var(--cc-line)]">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-[var(--cc-muted)]">What you did
          <input required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Posted the FundyBall video" className={FIELD} />
        </label>
        <label className="text-xs text-[var(--cc-muted)]">Type
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}>{NOTE_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
        </label>
        <label className="text-xs text-[var(--cc-muted)]">Day
          <input required type="date" max={today()} value={day} onChange={(e) => setDay(e.target.value)} className={FIELD} />
        </label>
        <label className="text-xs text-[var(--cc-muted)]">Link name, if it had one
          <input maxLength={60} value={campaign} onChange={(e) => setCampaign(e.target.value)} placeholder="rules-quiz-video" autoCapitalize="none" className={FIELD} />
        </label>
      </div>
      {error ? <p role="alert" className="mt-2 text-xs text-[#fca5a5]">{error}</p> : null}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy} className="h-11 rounded-lg bg-[var(--cc-text)] px-4 text-sm font-semibold text-black disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onDone} className="h-11 rounded-lg px-4 text-sm text-[var(--cc-muted)] hover:text-[var(--cc-text)]">Cancel</button>
      </div>
    </form>
  )
}
