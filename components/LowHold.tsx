'use client'

import { useMemo } from 'react'
import { AlertCircle, Percent } from 'lucide-react'
import BookOpenLink from './BookOpenLink'
import { missingCacheMessage } from '@/lib/full-odds'
import { getCacheAge, peekCachedOdds } from '@/lib/odds-api'
import { findLowHoldMarkets, formatJuicePercent, formatOdds } from '@/lib/odds-utils'
import { TENNIS_SPORT_KEY, type BoardSportKey } from '@/lib/types'

interface Props {
  sportKey: BoardSportKey
  sportTitle: string
}

function formatSavedAge(ms: number | null): string | null {
  if (ms === null || ms < 0) return null
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return 'Saved just now'
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `Saved ${hours}h ${minutes % 60}m ago`
  return `Saved ${minutes}m ago`
}

/** The cached game whose two best prices together take the least juice. */
export default function LowHold({ sportKey, sportTitle }: Props) {
  const cached = useMemo(() => {
    if (sportKey === TENNIS_SPORT_KEY) return { cached: false, rows: [], ageMs: null as number | null }
    const events = peekCachedOdds(sportKey)
    if (!events) return { cached: false, rows: [], ageMs: null as number | null }
    return { cached: true, rows: findLowHoldMarkets(events), ageMs: getCacheAge(sportKey) }
  }, [sportKey])
  const saved = formatSavedAge(cached.ageMs)
  const top = cached.rows[0]

  return (
    <div className="space-y-4" data-testid="low-hold">
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <Percent className="w-5 h-5 text-green-400 shrink-0" />
          <h2 className="text-lg font-semibold">Low hold</h2>
          {top && (
            <span className="text-sm text-slate-400">{formatJuicePercent(top.juicePercent)} juice</span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-400">
          The game where the two sides together take the least juice, from odds already saved for {sportTitle}.
          {saved ? ` ${saved}.` : ''} This screen does not call The Odds API or Aces.
        </p>
      </div>

      {!cached.cached && (
        <div className="card flex flex-col items-center justify-center py-12 px-4 text-center text-slate-300" role="status">
          <AlertCircle className="w-8 h-8 mb-2 text-slate-400" />
          <p>{sportKey === TENNIS_SPORT_KEY
            ? 'Low hold reads the cached Odds API board. Tennis prices stay on Line Shop.'
            : missingCacheMessage(sportTitle)}</p>
          <p className="mt-1 text-sm text-slate-500">This screen does not call The Odds API or Aces.</p>
        </div>
      )}

      {cached.cached && cached.rows.length === 0 && (
        <div className="card flex flex-col items-center justify-center py-12 px-4 text-center text-slate-300" role="status">
          <AlertCircle className="w-8 h-8 mb-2 text-slate-400" />
          <p>No two-sided prices in this cache.</p>
        </div>
      )}

      {cached.rows.map((row, index) => (
        <article
          key={row.id}
          className={`card p-4 ${index === 0 ? 'border-green-500/40' : ''}`}
          data-testid={index === 0 ? 'low-hold-game' : undefined}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wide text-green-400/80">
                {index === 0 ? 'Least juice' : 'Juice'}
              </p>
              <p className="font-medium text-sm truncate">{row.awayTeam} @ {row.homeTeam}</p>
              <p className="text-xs text-slate-400 mt-0.5">{row.market}</p>
            </div>
            <p className="font-mono text-lg font-semibold text-slate-100 shrink-0" data-testid={index === 0 ? 'low-hold-juice' : undefined}>
              {formatJuicePercent(row.juicePercent)}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {row.sides.map(side => (
              <div key={`${row.id}-${side.selection}`} className="rounded-lg border border-slate-700/60 bg-slate-800/40 px-3 py-2">
                <p className="text-xs text-slate-400 truncate">{side.selection}</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <BookOpenLink bookTitle={side.book} deepLink={side.link}>
                    {side.book}
                  </BookOpenLink>
                  <span className="odds-badge text-green-400 font-semibold">{formatOdds(side.odds)}</span>
                </div>
              </div>
            ))}
          </div>
        </article>
      ))}
    </div>
  )
}
