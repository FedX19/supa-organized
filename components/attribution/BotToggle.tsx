'use client'

import { useEffect, useState } from 'react'

export const BOTS_KEY = 'mdc_show_bots'
export const BOTS_EVENT = 'mdc-bots-toggle'

export function readShowBots(): boolean {
  try {
    return sessionStorage.getItem(BOTS_KEY) === '1'
  } catch {
    return false
  }
}

export function BotToggle() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    setShow(readShowBots())
  }, [])

  const onClick = () => {
    const next = !show
    setShow(next)
    try {
      sessionStorage.setItem(BOTS_KEY, next ? '1' : '0')
    } catch {
      /* private mode */
    }
    window.dispatchEvent(new Event(BOTS_EVENT))
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={show}
      className={`w-full rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
        show
          ? 'border-[#fbb315]/40 bg-[#fbb315]/10 text-[#efefef]'
          : 'border-[#262626] bg-[#161616] text-[#9c9c9c] hover:text-[#efefef]'
      }`}
    >
      {show ? 'Including bots' : 'Humans only'}
      <span className="mt-0.5 block font-normal text-[11px] text-[#6b6b6b]">
        {show ? 'Scanners, agents, and no-JS hits are in the totals.' : 'Bots stay in the feed when you turn this on.'}
      </span>
    </button>
  )
}
