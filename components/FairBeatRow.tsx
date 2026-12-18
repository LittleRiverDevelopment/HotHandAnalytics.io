'use client'

import { useMemo, useState } from 'react'
import { Share2 } from 'lucide-react'
import BookOpenLink from './BookOpenLink'
import {
  buildEdgeShareSpec,
  downloadEdgeShare,
  edgeShareFileName,
} from '@/lib/board-share'
import { findBestFairBeat, formatEdgeCents, formatOdds } from '@/lib/odds-utils'
import type { OddsEvent } from '@/lib/types'

interface Props {
  events: OddsEvent[]
  pricedAt: Date
}

/** One row: the best same-number price that beats Pinnacle with the vig removed. */
export default function FairBeatRow({ events, pricedAt }: Props) {
  const beat = useMemo(() => findBestFairBeat(events), [events])
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    if (!beat || beat.book.toLowerCase() === 'pinnacle') return
    setBusy(true)
    setStatus(null)
    try {
      const spec = buildEdgeShareSpec({ ...beat, pricedAt })
      await downloadEdgeShare(spec, edgeShareFileName(pricedAt))
      setStatus('Saved this row')
    } catch {
      setStatus('Could not build the image')
    } finally {
      setBusy(false)
    }
  }

  if (!beat) {
    return (
      <div className="card px-4 py-3 text-sm text-slate-400" data-testid="fair-beat-row" role="status">
        No same-number price beats Pinnacle with the vig removed.
      </div>
    )
  }

  return (
    <div className="card px-4 py-3" data-testid="fair-beat-row">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Best price vs Pinnacle fair</p>
          <p className="font-medium text-sm truncate">{beat.awayTeam} @ {beat.homeTeam}</p>
          <p className="text-xs text-slate-400 mt-0.5">{beat.market} · {beat.selection}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Price</p>
            <p className="odds-badge text-green-400 font-semibold" data-testid="fair-beat-price">{formatOdds(beat.odds)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Cents</p>
            <p className="font-mono text-sm font-semibold text-slate-100" data-testid="fair-beat-cents">{formatEdgeCents(beat.edgeCents)}</p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Book</p>
            <BookOpenLink bookTitle={beat.book} deepLink={beat.link} testId="fair-beat-book">
              {beat.book}
            </BookOpenLink>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => { void save() }}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/60 text-slate-100 hover:border-green-500/40 disabled:opacity-50"
          >
            <Share2 className="w-4 h-4" />
            Save this row
          </button>
        </div>
      </div>
      {status && <p role="status" className="mt-2 text-sm text-green-300">{status}</p>}
    </div>
  )
}
