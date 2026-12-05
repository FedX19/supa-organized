'use client'

import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_BUCKETS, VISITOR_BUCKETS, type VisitorBucket } from '@/lib/attribution/visitor-kind'

const KEY = 'pb:visitor-buckets'

/** Which visitor types to count. Real only by default; remembered per browser. */
export function useVisitorBuckets(): [VisitorBucket[], (next: VisitorBucket[]) => void] {
  const [buckets, setBuckets] = useState<VisitorBucket[]>(DEFAULT_BUCKETS)
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(KEY) || 'null')
      if (Array.isArray(saved)) {
        const known = new Set(VISITOR_BUCKETS.map((b) => b.key))
        const valid = saved.filter((b): b is VisitorBucket => known.has(b))
        if (valid.length) setBuckets(valid)
      }
    } catch {
      /* private mode: keep the default */
    }
  }, [])
  const update = useCallback((next: VisitorBucket[]) => {
    const value = next.length ? next : DEFAULT_BUCKETS
    setBuckets(value)
    try {
      window.localStorage.setItem(KEY, JSON.stringify(value))
    } catch {
      /* not remembered */
    }
  }, [])
  return [buckets, update]
}

/** One chip per visitor type, each with its count. Tap to include or leave out. */
export function VisitorFilter({
  value,
  onChange,
  counts,
}: {
  value: VisitorBucket[]
  onChange: (next: VisitorBucket[]) => void
  counts?: Partial<Record<VisitorBucket, number>> | null
}) {
  const on = new Set(value)
  return (
    <div role="group" aria-label="Which visitors to count" className="flex flex-wrap gap-1.5">
      {VISITOR_BUCKETS.map((b) => {
        const active = on.has(b.key)
        const n = counts?.[b.key]
        return (
          <button
            key={b.key}
            type="button"
            title={b.hint}
            aria-pressed={active}
            onClick={() => onChange(active ? value.filter((v) => v !== b.key) : [...value, b.key])}
            className={`min-h-[32px] rounded-full px-3 text-xs font-medium ring-1 transition-colors ${
              active
                ? 'bg-[var(--cc-text)] text-black ring-transparent'
                : 'text-[var(--cc-muted)] ring-[var(--cc-line)] hover:text-[var(--cc-text)]'
            }`}
          >
            {active ? <span aria-hidden>✓ </span> : null}
            {b.label}
            {typeof n === 'number' ? <span className="ml-1 cc-num opacity-70">{n.toLocaleString('en-US')}</span> : null}
          </button>
        )
      })}
    </div>
  )
}
