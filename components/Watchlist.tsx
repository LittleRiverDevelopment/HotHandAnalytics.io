'use client'

import { useEffect } from 'react'
import { Bookmark, X } from 'lucide-react'
import { formatOdds } from '@/lib/odds-utils'
import { formatKickoff } from '@/lib/shape-model'
import { CLV_TEST_SIZE, clvPoints, latestPrice, summarize, type SavedPick } from '@/lib/watchlist'
import { syncWatchlist, useWatchlist } from '@/lib/use-watchlist'

function timeLabel(ms: number): string {
  return new Date(ms).toLocaleString('en-US', {
    timeZone: 'America/Denver',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

function beforeKickoff(pick: SavedPick): string {
  const start = Date.parse(pick.commenceTime)
  const minutes = Math.max(0, Math.round((start - (pick.closing?.at ?? pick.lastSeenAt)) / 60000))
  if (minutes < 60) return `${minutes} min before kickoff`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}h ${minutes % 60}m before kickoff`
  return `${Math.floor(hours / 24)} days before kickoff`
}

function signed(value: number, digits = 1): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`
}

function moveClass(value: number): string {
  if (value > 0.05) return 'text-green-400'
  if (value < -0.05) return 'text-red-400'
  return 'text-slate-400'
}

export default function Watchlist() {
  const { picks, remove } = useWatchlist()

  useEffect(() => {
    syncWatchlist()
  }, [])

  const summary = summarize(picks)
  const ordered = [...picks].sort((a, b) => {
    if (!!a.closing !== !!b.closing) return a.closing ? 1 : -1
    return a.closing
      ? Date.parse(b.commenceTime) - Date.parse(a.commenceTime)
      : Date.parse(a.commenceTime) - Date.parse(b.commenceTime)
  })

  return (
    <div className="space-y-4">
      <div className="card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Bookmark className="w-5 h-5 text-green-400 shrink-0 mt-0.5" />
          <div className="space-y-2 min-w-0">
            <h2 className="text-lg font-semibold text-slate-100">Watchlist</h2>
            <p className="text-sm text-slate-300">
              Picks you saved from Model, Line Shop, or Positive EV. Each one keeps the price you saved, every change seen since, and the last price before kickoff as its close.
            </p>
            <p className="text-sm text-slate-400">
              Prices update when a board refreshes on another screen. This page makes no odds call. Refresh a sport close to game time for a true close.
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          <div className="rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Watching</p>
            <p className="text-lg font-semibold text-slate-100">{summary.watching}</p>
          </div>
          <div className="rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Closed</p>
            <p className="text-lg font-semibold text-slate-100">{summary.closed} <span className="text-xs font-normal text-slate-500">of {CLV_TEST_SIZE}</span></p>
          </div>
          <div className="rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Beat the close</p>
            <p className="text-lg font-semibold text-slate-100">{summary.closed > 0 ? `${summary.beatClose} of ${summary.closed}` : '—'}</p>
          </div>
          <div className="rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Average CLV</p>
            <p className={`text-lg font-semibold ${summary.averageClv == null ? 'text-slate-100' : moveClass(summary.averageClv)}`}>
              {summary.averageClv == null ? '—' : `${signed(summary.averageClv)} pts`}
            </p>
          </div>
        </div>
      </div>

      {ordered.length === 0 ? (
        <div className="card p-6 text-center">
          <p className="text-slate-200">No saved picks yet.</p>
          <p className="mt-1 text-sm text-slate-500">Hit Save on a Model row, or open a Line Shop or Positive EV row and save it there.</p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-[860px] w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-3 font-medium">Game</th>
                <th className="px-3 py-3 font-medium">Bet</th>
                <th className="px-3 py-3 font-medium">Saved</th>
                <th className="px-3 py-3 font-medium">Latest or close</th>
                <th className="px-3 py-3 font-medium">CLV</th>
                <th className="px-3 py-3 font-medium">Changes</th>
                <th className="px-3 py-3 font-medium sr-only">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {ordered.map(pick => {
                const current = pick.closing ?? latestPrice(pick)
                const clv = clvPoints(pick.savedPrice, current.price)
                return (
                  <tr key={pick.id} className="align-top">
                    <td className="px-3 py-3">
                      <div className="text-[10px] uppercase tracking-wide text-slate-500">{pick.sportTitle}</div>
                      <div className="text-slate-100">{pick.matchup}</div>
                      <div className="text-xs text-slate-500">{formatKickoff(pick.commenceTime)}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-slate-200">{pick.label}</div>
                      <div className="text-xs text-slate-500">From {pick.source}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-100">{formatOdds(pick.savedPrice)}</div>
                      <div className="text-xs text-slate-400">{pick.savedBook}</div>
                      <div className="text-[11px] text-slate-500">{timeLabel(pick.savedAt)}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-100">{formatOdds(current.price)}</div>
                      <div className="text-xs text-slate-400">{current.book}</div>
                      <div className="text-[11px] text-slate-500">
                        {pick.closing ? `Closed. Last seen ${beforeKickoff(pick)}` : `Watching. Last seen ${timeLabel(pick.lastSeenAt)}`}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className={`font-semibold ${moveClass(clv)}`}>{signed(clv)} pts</div>
                      <div className="text-[11px] text-slate-500">{pick.closing ? 'At the close' : 'So far'}</div>
                    </td>
                    <td className="px-3 py-3">
                      {pick.history.length === 0 ? (
                        <span className="text-xs text-slate-500">None seen</span>
                      ) : (
                        <details>
                          <summary className="cursor-pointer text-xs text-slate-300">{pick.history.length} change{pick.history.length === 1 ? '' : 's'}</summary>
                          <ul className="mt-1 space-y-0.5 text-[11px] text-slate-400">
                            {pick.history.map(row => (
                              <li key={row.at}>{formatOdds(row.price)} {row.book} · {timeLabel(row.at)}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => remove(pick.id)}
                        aria-label={`Remove ${pick.label}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-slate-500">
        CLV is the change in implied probability from your saved price to the close, in points. Positive means you got a better number than the market closed at. Saved picks stay in this browser.
      </p>
    </div>
  )
}
