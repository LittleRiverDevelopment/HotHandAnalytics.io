'use client'

import { useState } from 'react'
import { Share2 } from 'lucide-react'
import type { ArbitrageOpportunity } from '@/lib/types'
import { arbShareFileName, buildArbShareSpec, downloadArbShare } from '@/lib/arb-share'

interface Props {
  arb: ArbitrageOpportunity
  /** Stake already typed on the Arbitrage view. The image splits this across the legs. */
  stakeTotal: number
  testId: string
}

export default function ShareArbitrageButton({ arb, stakeTotal, testId }: Props) {
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const onShare = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const spec = buildArbShareSpec(arb, stakeTotal, new Date())
      await downloadArbShare(spec, arbShareFileName(spec.pricedAt))
      setStatus('Saved')
    } catch {
      setStatus('Could not build the image')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button
        type="button"
        data-testid={testId}
        aria-label={`Share ${arb.awayTeam} at ${arb.homeTeam}`}
        disabled={busy}
        onClick={() => { void onShare() }}
        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/50 text-slate-300 hover:text-green-400 hover:border-green-500/40 transition-colors disabled:opacity-50"
      >
        <Share2 className="w-4 h-4" />
        Share
      </button>
      {status && (
        <p role="status" className={`mt-1 text-xs ${status === 'Saved' ? 'text-green-300' : 'text-amber-300'}`}>
          {status}
        </p>
      )}
    </div>
  )
}
