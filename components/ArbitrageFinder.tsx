'use client'

import { useState, useMemo } from 'react'
import { Scale, TrendingUp, Zap, AlertTriangle, ArrowUpDown, Download, ExternalLink } from 'lucide-react'
import { ArbitrageOpportunity, ScoreEvent } from '@/lib/types'
import { formatOdds } from '@/lib/odds-utils'
import { format } from 'date-fns'
import { phoneArbLegHref, planArbitrageFill, storedHttpsLink } from '@/lib/arb-fill'
import {
  arbGuaranteedPayout,
  arbLegPayoutFromStake,
  arbLegStake,
  formatArbMoney,
} from '@/lib/arb-payout'
import BookOpenLink from './BookOpenLink'
import FillArbitrageButton from './FillArbitrageButton'
import ShareArbitrageButton from './ShareArbitrageButton'
import LiveScoreBadge, { findScoreForGame, isLiveGame, StartTime } from './LiveScore'
import AltLineBadge from './AltLineBadge'
import { downloadCsv, arbitrageToCsvRows } from '@/lib/csv-export'
import BookFilter, { bookOptions } from './BookFilter'
import LiveMatchupsToggle, { useShowLiveMatchups } from './LiveMatchupsToggle'
import { includeMatchup } from '@/lib/show-live-matchups'
import BoardFiltersMenu, { BOARD_FILTER_CONTROL } from './BoardFiltersMenu'

interface Props {
  arbs: ArbitrageOpportunity[]
  scores?: ScoreEvent[]
}

type SortField = 'profit' | 'confidence' | 'game' | 'time' | 'book'

function fillTestId(arb: ArbitrageOpportunity): string {
  const sides = arb.legs.map(leg => leg.selection).join('|')
  return `fill-arb-${arb.eventId}-${arb.market}-${sides}`
}

function shareTestId(arb: ArbitrageOpportunity): string {
  const sides = arb.legs.map(leg => leg.selection).join('|')
  return `share-arb-${arb.eventId}-${arb.market}-${sides}`
}

function phoneLegTestId(arb: ArbitrageOpportunity, selection: string): string {
  return `arb-phone-leg-${arb.eventId}-${arb.market}-${selection}`
}

export default function ArbitrageFinder({ arbs, scores }: Props) {
  const [sortField, setSortField] = useState<SortField>('profit')
  const [minProfit, setMinProfit] = useState(0)
  const [stakeInput, setStakeInput] = useState('1000')
  const stakeTotal = Number(stakeInput)
  const [bookFilter, setBookFilter] = useState('all')
  const { showLiveMatchups, setShowLiveMatchups } = useShowLiveMatchups()
  const activeFilterCount = [
    !showLiveMatchups,
    bookFilter !== 'all',
    minProfit !== 0,
    stakeInput !== '1000',
  ].filter(Boolean).length
  const books = useMemo(
    () => bookOptions(arbs.flatMap(arb => arb.legs.map(leg => leg.book))),
    [arbs]
  )

  const sortedArbs = useMemo(() => {
    return [...arbs]
      .filter(a => a.profitPercent >= minProfit)
      .filter(a => bookFilter === 'all' || a.legs.some(leg => leg.book === bookFilter))
      .filter(a => includeMatchup(
        showLiveMatchups,
        a.commenceTime,
        findScoreForGame(scores, a.eventId, a.homeTeam, a.awayTeam, a.commenceTime)
      ))
      .sort((a, b) => {
        switch (sortField) {
          case 'profit':
            return b.profitPercent - a.profitPercent
          case 'confidence':
            return b.confidenceScore - a.confidenceScore
          case 'game':
            return `${a.homeTeam} vs ${a.awayTeam}`.localeCompare(`${b.homeTeam} vs ${b.awayTeam}`)
          case 'time':
            return new Date(a.commenceTime).getTime() - new Date(b.commenceTime).getTime()
          case 'book':
            return a.legs.map(leg => leg.book).sort().join(', ').localeCompare(
              b.legs.map(leg => leg.book).sort().join(', ')
            )
          default:
            return 0
        }
      })
  }, [arbs, sortField, minProfit, bookFilter, showLiveMatchups, scores])

  const getProfitColor = (p: number) => {
    if (p >= 3) return 'text-green-400'
    if (p >= 1.5) return 'text-emerald-400'
    if (p >= 0.5) return 'text-yellow-400'
    return 'text-orange-400'
  }

  const getConfidenceClass = (score: number) => {
    if (score >= 70) return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
    if (score >= 45) return 'text-amber-300 bg-amber-500/10 border-amber-500/25'
    return 'text-slate-400 bg-slate-800/80 border-slate-600/50'
  }

  const stakeAmount = Number.isFinite(stakeTotal) && stakeTotal > 0 ? stakeTotal : 0

  const totalGuaranteedProfit = useMemo(() => {
    return sortedArbs.reduce((sum, a) => sum + (stakeAmount * a.profitPercent) / 100, 0)
  }, [sortedArbs, stakeAmount])

  const bestGuaranteedPayout = useMemo(() => {
    return sortedArbs.length > 0 ? arbGuaranteedPayout(sortedArbs[0], stakeAmount) : 0
  }, [sortedArbs, stakeAmount])

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Scale className="w-5 h-5 text-green-400 shrink-0" />
          <h2 className="text-lg font-semibold">Arbitrage</h2>
          <span className="text-sm text-slate-400">{sortedArbs.length}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <BoardFiltersMenu activeCount={activeFilterCount}>
            <LiveMatchupsToggle
              checked={showLiveMatchups}
              onChange={setShowLiveMatchups}
              className="flex items-center gap-2 min-h-[44px] text-sm text-slate-300 cursor-pointer select-none"
            />
            <BookFilter
              value={bookFilter}
              books={books}
              onChange={setBookFilter}
              className={BOARD_FILTER_CONTROL}
            />
            <label className="flex items-center justify-between gap-2 min-h-[44px] text-sm text-slate-400">
              Min %
              <input
                type="number"
                value={minProfit}
                onChange={(e) => setMinProfit(Number(e.target.value))}
                className="w-20 min-h-[44px] bg-slate-800/50 border border-slate-700 rounded-lg px-2 py-2 text-sm focus:outline-none focus:border-green-500 mono"
                min="0"
                max="20"
                step="0.1"
              />
            </label>
            <label className="flex items-center justify-between gap-2 min-h-[44px] text-sm text-slate-400">
              Stake
              <input
                type="number"
                data-testid="arb-stake"
                value={stakeInput}
                onChange={(e) => setStakeInput(e.target.value)}
                className="w-24 min-h-[44px] bg-slate-800/50 border border-slate-700 rounded-lg px-2 py-2 text-sm focus:outline-none focus:border-green-500 mono"
                min="10"
                step="10"
              />
            </label>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  `arbitrage-${format(new Date(), 'yyyy-MM-dd-HHmm')}.csv`,
                  arbitrageToCsvRows(sortedArbs)
                )
              }
              className="flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/50 text-slate-300 hover:text-green-400 hover:border-green-500/40 transition-colors"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          </BoardFiltersMenu>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-400">Opportunities</span>
            <Zap className="w-4 h-4 text-yellow-400" />
          </div>
          <p className="text-2xl font-bold mt-1">{sortedArbs.length}</p>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-400">Best Profit%</span>
            <TrendingUp className="w-4 h-4 text-green-400" />
          </div>
          <p className="text-2xl font-bold mt-1 text-green-400">
            {sortedArbs.length > 0 ? `+${sortedArbs[0].profitPercent.toFixed(2)}%` : '0.00%'}
          </p>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-400">Guaranteed Profit</span>
            <Scale className="w-4 h-4 text-cyan-400" />
          </div>
          <p className="text-2xl font-bold mt-1 text-cyan-400">
            ${totalGuaranteedProfit.toFixed(2)}
          </p>
          <p className="text-xs text-slate-500 mt-1">If {formatArbMoney(stakeAmount)} split across every leg below</p>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-400">Guaranteed Payout</span>
            <Scale className="w-4 h-4 text-green-400" />
          </div>
          <p className="text-2xl font-bold mt-1 text-green-400" data-testid="arb-best-payout">
            {formatArbMoney(bestGuaranteedPayout)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Returned on {formatArbMoney(stakeAmount)} for the best arb on screen
          </p>
        </div>
      </div>

      <div className="md:hidden space-y-2">
        {sortedArbs.map(arb => {
          const liveScore = findScoreForGame(scores, arb.eventId, arb.homeTeam, arb.awayTeam, arb.commenceTime)
          const fillPlan = planArbitrageFill(arb.legs)
          return (
            <div
              key={`${arb.eventId}-${arb.market}-${arb.legs.map(l => l.selection).join('|')}`}
              className="card p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-sm">{arb.awayTeam} @ {arb.homeTeam}</p>
                  <p className="text-xs text-slate-400 mt-0.5 inline-flex items-center gap-1.5">
                    {arb.market}
                    {arb.isAltLine && <AltLineBadge />}
                  </p>
                  {(isLiveGame(arb.commenceTime, liveScore) || liveScore?.completed) && (
                    <div className="mt-1">
                      <LiveScoreBadge
                        score={liveScore}
                        homeTeam={arb.homeTeam}
                        awayTeam={arb.awayTeam}
                        commenceTime={arb.commenceTime}
                      />
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <span className={`font-bold mono ${getProfitColor(arb.profitPercent)}`}>
                    +{arb.profitPercent.toFixed(2)}%
                  </span>
                  <p className="text-xs text-green-300 mono mt-0.5" data-testid={`arb-payout-${arb.eventId}-${arb.market}`}>
                    Payout {formatArbMoney(arbGuaranteedPayout(arb, stakeAmount))}
                  </p>
                </div>
              </div>
              <div className="mt-3 space-y-2">
                {arb.legs.map((leg, i) => {
                  const href = phoneArbLegHref(leg)
                  const body = (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{leg.selection}</p>
                        <p className="text-xs text-slate-500">{leg.book}</p>
                      </div>
                      <span className="odds-badge text-green-400 font-semibold">{formatOdds(leg.odds)}</span>
                      <div className="text-right shrink-0">
                        <p className="text-cyan-400 mono text-xs">
                          {formatArbMoney(arbLegStake(stakeAmount, leg.stakePercent))}
                        </p>
                        <p className="text-green-300 mono text-xs">
                          Pay {formatArbMoney(arbLegPayoutFromStake(leg, stakeAmount))}
                        </p>
                      </div>
                      {href && <ExternalLink className="w-4 h-4 text-slate-500 shrink-0" aria-hidden />}
                    </>
                  )
                  const rowClass = 'flex items-center gap-2 rounded-lg bg-slate-800/40 px-2.5 py-2 min-h-[44px]'
                  if (!href) {
                    return (
                      <div key={i} className={rowClass}>
                        {body}
                      </div>
                    )
                  }
                  return (
                    <a
                      key={i}
                      href={href}
                      rel="noopener noreferrer"
                      title={`Open ${leg.selection} at ${leg.book}`}
                      aria-label={`Open ${leg.selection} at ${leg.book}`}
                      data-testid={phoneLegTestId(arb, leg.selection)}
                      className={`${rowClass} touch-manipulation hover:bg-slate-800/70 active:bg-slate-700/70`}
                    >
                      {body}
                    </a>
                  )
                })}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {!fillPlan.ready && (
                  <p className="text-[11px] leading-snug text-amber-300" data-testid={`${fillTestId(arb)}-note`}>
                    {fillPlan.message}
                  </p>
                )}
                <ShareArbitrageButton arb={arb} stakeTotal={stakeAmount} testId={shareTestId(arb)} />
              </div>
            </div>
          )
        })}
        {sortedArbs.length === 0 && (
          <div className="card flex flex-col items-center justify-center py-12 text-slate-400">
            <AlertTriangle className="w-8 h-8 mb-2" />
            <p>No arbitrage opportunities right now</p>
            <p className="text-sm text-slate-500 px-4 text-center">True arbs are rare — try lowering the minimum profit%</p>
          </div>
        )}
      </div>

      <div className="hidden md:block card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="table-header border-b border-slate-700/50">
                <th
                  className="text-left py-3 px-4 text-xs font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200"
                  onClick={() => setSortField('game')}
                >
                  <div className="flex items-center gap-1">
                    Game
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th
                  className="text-left py-3 px-4 text-xs font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200"
                  onClick={() => setSortField('book')}
                  title="Sort by book"
                >
                  <div className="flex items-center gap-1">
                    Legs (stake split for {formatArbMoney(stakeAmount)})
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th
                  className="text-center py-3 px-4 text-xs font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200"
                  onClick={() => setSortField('profit')}
                >
                  <div className="flex items-center justify-center gap-1">
                    Profit%
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th
                  className="text-center py-3 px-4 text-xs font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200"
                  onClick={() => setSortField('confidence')}
                  title="Higher with a bigger locked-in margin and closer-together book update times"
                >
                  <div className="flex items-center justify-center gap-1">
                    Confidence
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th
                  className="text-right py-3 px-4 text-xs font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200"
                  onClick={() => setSortField('time')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Time
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
                {sortedArbs.map(arb => {
                  const liveScore = findScoreForGame(scores, arb.eventId, arb.homeTeam, arb.awayTeam, arb.commenceTime)
                  return (
                    <tr
                      key={`${arb.eventId}-${arb.market}-${arb.legs.map(l => l.selection).join('|')}`}
                      className="table-row align-top"
                    >
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-1">
                          <span className="font-medium text-sm">{arb.awayTeam}</span>
                          <span className="text-slate-400 text-sm">@ {arb.homeTeam}</span>
                          <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                            {arb.market}
                            {arb.isAltLine && <AltLineBadge />}
                          </span>
                          <LiveScoreBadge
                            score={liveScore}
                            homeTeam={arb.homeTeam}
                            awayTeam={arb.awayTeam}
                            commenceTime={arb.commenceTime}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-1.5">
                          {arb.legs.map((leg, i) => (
                            <div key={i} className="flex items-center gap-2">
                              <span className="text-sm font-medium min-w-[8rem]">{leg.selection}</span>
                              <span className="odds-badge text-green-400 font-semibold">
                                {formatOdds(leg.odds)}
                              </span>
                              <span className="px-2 py-0.5 bg-slate-800 rounded text-xs shrink-0">
                                {leg.book}
                              </span>
                              {storedHttpsLink(leg.deepLink) && (
                                <BookOpenLink bookTitle={leg.book} deepLink={leg.deepLink} stopPropagation />
                              )}
                              <div className="text-right ml-auto shrink-0">
                                <p className="text-cyan-400 mono text-xs">
                                  {formatArbMoney(arbLegStake(stakeAmount, leg.stakePercent))}
                                </p>
                                <p className="text-green-300 mono text-xs">
                                  Pay {formatArbMoney(arbLegPayoutFromStake(leg, stakeAmount))}
                                </p>
                              </div>
                            </div>
                          ))}
                          <div className="flex flex-wrap items-center gap-2">
                            <FillArbitrageButton legs={arb.legs} testId={fillTestId(arb)} />
                            <ShareArbitrageButton arb={arb} stakeTotal={stakeAmount} testId={shareTestId(arb)} />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`font-bold mono ${getProfitColor(arb.profitPercent)}`}>
                          +{arb.profitPercent.toFixed(2)}%
                        </span>
                        <p
                          className="text-xs text-green-300 mono mt-1"
                          data-testid={`arb-payout-${arb.eventId}-${arb.market}`}
                        >
                          Payout {formatArbMoney(arbGuaranteedPayout(arb, stakeAmount))}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex min-w-[3rem] justify-center rounded-md border px-2 py-1 font-mono text-sm font-semibold tabular-nums ${getConfidenceClass(arb.confidenceScore)}`}
                        >
                          {arb.confidenceScore}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <StartTime commenceTime={arb.commenceTime} score={liveScore} />
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>

        {sortedArbs.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-slate-400">
            <AlertTriangle className="w-8 h-8 mb-2" />
            <p>No arbitrage opportunities right now</p>
            <p className="text-sm text-slate-500">True arbs are rare and close fast — try lowering the minimum profit%</p>
          </div>
        )}
      </div>
    </div>
  )
}
