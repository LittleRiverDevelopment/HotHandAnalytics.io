'use client'

import { useMemo } from 'react'
import { Target } from 'lucide-react'
import { peekCachedBoard } from '@/lib/odds-api'
import { buildShapeReport } from '@/lib/shape-model'
import { pickFromModel } from '@/lib/pick-inputs'
import SavePickButton from './SavePickButton'

export default function ShapeModel() {
  const report = useMemo(() => buildShapeReport({
    boards: {
      americanfootball_nfl: peekCachedBoard('americanfootball_nfl'),
      icehockey_nhl: peekCachedBoard('icehockey_nhl'),
      basketball_nba: peekCachedBoard('basketball_nba'),
      baseball_mlb: peekCachedBoard('baseball_mlb'),
    },
  }), [])

  return (
    <div className="space-y-4">
      <div className="card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Target className="w-5 h-5 text-green-400 shrink-0 mt-0.5" />
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-100">Price the shape</h2>
            <p className="text-sm text-slate-300">
              This week&apos;s bets that meet the model, strongest first, from odds already cached in this browser. NFL key numbers and big dogs, NHL +1.5, NBA alts on large favorites, and in-season MLB dogs at +130 or longer. A price from +100 to +150 still needs a 5% model edge. Tennis only during a Slam, and this feed has no set handicap.
            </p>
            <p className="text-sm text-slate-400">
              No new Odds API or Aces call. Pinnacle is the model when both sides are cached, and it is never the bet. Colorado books on the board, plus Kalshi and Polymarket.
            </p>
          </div>
        </div>
      </div>

      {report.candidates.length > 0 ? (
        <div className="card overflow-x-auto">
          <table className="min-w-[880px] w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-3 font-medium">Sport</th>
                <th className="px-3 py-3 font-medium">Game</th>
                <th className="px-3 py-3 font-medium">Bet</th>
                <th className="px-3 py-3 font-medium">Best price</th>
                <th className="px-3 py-3 font-medium">Angle</th>
                <th className="px-3 py-3 font-medium">Edge</th>
                <th className="px-3 py-3 font-medium">Stake</th>
                <th className="px-3 py-3 font-medium">Could fail if</th>
                <th className="px-3 py-3 font-medium">Watch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {report.candidates.map(row => (
                <tr key={row.id} className="align-top">
                  <td className="px-3 py-3 text-slate-200">{row.sport}</td>
                  <td className="px-3 py-3">
                    <div className="text-slate-100">{row.matchup}</div>
                    <div className="text-xs text-slate-500">{row.kickoff}</div>
                  </td>
                  <td className="px-3 py-3 text-slate-200">{row.bet}</td>
                  <td className="px-3 py-3">
                    <div className="text-green-400 font-semibold">{row.priceLabel}</div>
                    <div className="text-xs text-slate-400">{row.book}</div>
                  </td>
                  <td className="px-3 py-3 text-slate-300">{row.angle}</td>
                  <td className="px-3 py-3 text-slate-300">{row.edgeLabel}</td>
                  <td className="px-3 py-3 text-slate-200">{row.stake}</td>
                  <td className="px-3 py-3 text-slate-400">{row.invalidation}</td>
                  <td className="px-3 py-3">
                    <SavePickButton pick={pickFromModel(row)} compact />
                    {row.link ? (
                      <a href={row.link} target="_blank" rel="noreferrer" className="mt-1 block text-[11px] text-green-400/80 hover:text-green-300">{row.source}</a>
                    ) : (
                      <div className="mt-1 text-[11px] text-slate-500">{row.source}</div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card p-6 text-center">
          <p className="text-slate-200">No clean candidates on the cached boards.</p>
          <p className="mt-1 text-sm text-slate-500">Open a sport on Line Shop to cache it. This tab will not spend a credit to do that.</p>
        </div>
      )}

      <div className="card p-4 space-y-2">
        {report.notes.map(note => (
          <p key={note.sport} className="text-sm text-slate-400">
            <span className="text-slate-200">{note.sport}.</span> {note.reason}
          </p>
        ))}
        <p className="text-sm text-slate-500">{report.reminder} Key-number moves are not checked here. Save a pick to track its price and closing line on Watchlist.</p>
      </div>
    </div>
  )
}
