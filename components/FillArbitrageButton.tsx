'use client'

import { useState } from 'react'
import { planArbitrageFill, type ArbFillSide } from '@/lib/arb-fill'

/** Open each stored bet link in this click. A blocked later window returns false. */
export function openLegWindows(urls: readonly string[]): boolean {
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

export default function FillArbitrageButton({
  legs,
  testId,
}: {
  legs: readonly ArbFillSide[]
  testId: string
}) {
  const plan = planArbitrageFill(legs)
  const [blocked, setBlocked] = useState(false)

  if (!plan.ready) {
    return (
      <p className="text-[11px] leading-snug text-amber-300" data-testid={`${testId}-note`}>
        {plan.message}
      </p>
    )
  }

  const pair = plan.urls.length === 2
  return (
    <div>
      <button
        type="button"
        data-testid={testId}
        title={pair ? 'Open both bets' : 'Open every bet'}
        onClick={() => setBlocked(!openLegWindows(plan.urls))}
        className="inline-flex items-center rounded-md border border-green-500/40 bg-green-500/10 px-2.5 py-2 sm:py-1 min-h-[44px] sm:min-h-0 text-xs font-semibold text-green-300 hover:bg-green-500/20"
      >
        {pair ? 'Fill both sides' : 'Open all legs'}
      </button>
      {blocked && (
        <p className="mt-1 text-[11px] leading-snug text-amber-300" data-testid={`${testId}-blocked`}>
          {pair ? 'Allow pop-ups to open both bets.' : 'Allow pop-ups to open every bet.'}
        </p>
      )}
    </div>
  )
}
