'use client'

import { useState } from 'react'
import type { BothSideFill, FullOddsMarket } from '@/lib/full-odds'

const MARKET_NAME: Record<FullOddsMarket, string> = {
  moneyline: 'Moneyline',
  spread: 'Spread',
  total: 'Total',
}

/** Open both bet links in this click. A blocked second window returns false. */
export function openBothSideWindows(urls: readonly [string, string]): boolean {
  const opened: Window[] = []
  for (const url of urls) {
    const child = window.open(url, '_blank')
    if (!child) return false
    opened.push(child)
  }
  for (const child of opened) {
    try {
      child.opener = null
    } catch {
      // The slip can navigate before this page clears the opener.
    }
  }
  return true
}

export default function FillBothSidesButton({
  fill,
  book,
  bookKey,
  sole,
}: {
  fill: BothSideFill
  book: string
  bookKey: string
  sole: boolean
}) {
  const [blocked, setBlocked] = useState(false)
  const market = MARKET_NAME[fill.market]
  const label = sole ? 'Fill both sides' : `Fill both · ${market}`

  return (
    <div className="whitespace-normal">
      <button
        type="button"
        data-testid={`fill-both-${bookKey}-${fill.market}`}
        title={`Open both ${market} bets at ${book}`}
        onClick={() => setBlocked(!openBothSideWindows(fill.urls))}
        className="inline-flex items-center rounded-md border border-green-500/40 bg-green-500/10 px-2 py-1 text-[11px] font-semibold leading-none text-green-300 hover:bg-green-500/20"
      >
        {label}
      </button>
      {blocked && (
        <p className="mt-1 max-w-[11rem] text-[10px] leading-snug text-amber-300">
          Allow pop-ups to open both bets at {book}.
        </p>
      )}
    </div>
  )
}
