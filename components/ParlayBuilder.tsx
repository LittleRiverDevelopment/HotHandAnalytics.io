'use client'

import { Dices } from 'lucide-react'
import ParlaySlot from './ParlaySlot'
import type { BoardSportKey } from '@/lib/types'

interface Props {
  sportKey: BoardSportKey
  sportTitle: string
}

/** Cache-only parlay machine. Opening this tab does not pull odds, Aces, or scores. */
export default function ParlayBuilder({ sportKey, sportTitle }: Props) {
  return (
    <div className="space-y-4" data-testid="parlay-builder">
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <Dices className="w-5 h-5 text-green-400 shrink-0" />
          <h2 className="text-lg font-semibold">Parlay Builder</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Same-book parlays from odds already saved for {sportTitle}.
          Refresh on Line Shop to update them. After a ticket lands, Fill on the book opens that sportsbook and walks each leg.
          This screen does not call The Odds API, Aces, or scores.
        </p>
      </div>
      <ParlaySlot sportKey={sportKey} sportTitle={sportTitle} allSports={false} />
    </div>
  )
}
