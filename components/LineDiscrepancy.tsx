'use client'

import { useState, useMemo, useEffect, Fragment } from 'react'
import { motion } from 'framer-motion'
import { ArrowUpDown, TrendingUp, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { LineDiscrepancy as LineDiscrepancyType, OddsEvent, ScoreEvent, SPORTS, type BoardSportKey } from '@/lib/types'
import { readBoardLink, replaceBoardLink, type BoardLinkState, type BoardMarketFilter } from '@/lib/board-link'
import ShareBoard from './ShareBoard'
import { LINE_SHOP_ODDS_CEILING, LINE_SHOP_ODDS_FLOOR, bestOddsInSliderRange, formatOdds } from '@/lib/odds-utils'
import OddsRangeSlider from './OddsRangeSlider'
import { format } from 'date-fns'
import BookOpenLink from './BookOpenLink'
import LiveScoreBadge, { findScoreForGame, isLiveGame, StartTime } from './LiveScore'
import AltLineBadge from './AltLineBadge'
import { downloadCsv, lineDiscrepanciesToCsvRows } from '@/lib/csv-export'
import BookFilter, { bookOptions } from './BookFilter'
import FairOddsTile, { BlendFairTile } from './FairOddsTile'
import FairBeatRow from './FairBeatRow'
import SavePickButton from './SavePickButton'
import { pickFromLineShop } from '@/lib/pick-inputs'
import LiveMatchupsToggle, { useShowLiveMatchups } from './LiveMatchupsToggle'
import { includeMatchup } from '@/lib/show-live-matchups'
import BoardFiltersMenu, { BOARD_FILTER_CONTROL } from './BoardFiltersMenu'
import ParlaySlot from './ParlaySlot'

interface Props {
  discrepancies: LineDiscrepancyType[]
  scores?: ScoreEvent[]
  /** Signed-in viewers can refresh every sport onto this tab. */
  signedIn?: boolean
  sportTitle?: string
  allSports?: boolean
  /** True after Refresh has run for the all-sports view. */
  allSportsReady?: boolean
  onShowThisSport?: () => void
  onShowAllSports?: () => void
  allSportsProgress?: string | null
  allSportsNote?: string | null
  sportKey?: BoardSportKey
  pricedAt?: Date
  /** Odds already on this board. The share row does not fetch. */
  events?: OddsEvent[]
}

type SortField = 'spread' | 'confidence' | 'game' | 'market' | 'time' | 'odds'
type SortDirection = 'asc' | 'desc'

const VISIBLE_ROW_CAP = 40

export default function LineDiscrepancyTable({
  discrepancies,
  scores,
  signedIn = false,
  sportTitle = 'This sport',
  allSports = false,
  allSportsReady = false,
  onShowThisSport,
  onShowAllSports,
  allSportsProgress = null,
  allSportsNote = null,
  sportKey = 'basketball_nba',
  pricedAt,
  events = [],
}: Props) {
  const [sortField, setSortField] = useState<SortField>(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).sort ?? 'spread')
  const [sortDirection, setSortDirection] = useState<SortDirection>(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).dir ?? 'desc')
  const [expandedRow, setExpandedRow] = useState<string | null>(null)
  const [filterMarket, setFilterMarket] = useState<BoardMarketFilter>(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).market ?? 'all')
  const [bookFilter, setBookFilter] = useState(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).book ?? 'all')
  const [sportFilter, setSportFilter] = useState(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).rowSport ?? 'all')
  const [oddsMin, setOddsMin] = useState(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).oddsMin ?? LINE_SHOP_ODDS_FLOOR)
  const [oddsMax, setOddsMax] = useState(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).oddsMax ?? LINE_SHOP_ODDS_CEILING)
  const { showLiveMatchups, setShowLiveMatchups } = useShowLiveMatchups()

  useEffect(() => {
    const live = readBoardLink(window.location.search).live
    if (live !== undefined) setShowLiveMatchups(live)
  }, [])
  const books = useMemo(
    () => bookOptions(discrepancies.map(d => d.bestBook)),
    [discrepancies]
  )
  const sportChoices = useMemo(() => {
    const present = new Set(discrepancies.map(row => row.sportTitle).filter((title): title is string => !!title))
    const known: string[] = SPORTS.map(sport => sport.title).filter(title => present.has(title))
    const extras = Array.from(present).filter(title => !known.includes(title)).sort()
    return [...known, ...extras]
  }, [discrepancies])
  const showEveryRow = sportChoices.length > 0

  const sortedDiscrepancies = useMemo(() => {
    return [...discrepancies].sort((a, b) => {
      let comparison = 0
      switch (sortField) {
        case 'spread':
          comparison = a.spread - b.spread
          break
        case 'confidence':
          comparison = a.confidenceScore - b.confidenceScore
          break
        case 'game':
          comparison = `${a.homeTeam} vs ${a.awayTeam}`.localeCompare(`${b.homeTeam} vs ${b.awayTeam}`)
          break
        case 'market':
          comparison = a.market.localeCompare(b.market)
          break
        case 'time':
          comparison = new Date(a.commenceTime).getTime() - new Date(b.commenceTime).getTime()
          break
        case 'odds':
          comparison = a.bestOdds - b.bestOdds
          break
      }
      return sortDirection === 'desc' ? -comparison : comparison
    })
  }, [discrepancies, sortField, sortDirection])

  const activeSportFilter = sportChoices.some(title => title === sportFilter) ? sportFilter : 'all'
  const activeFilterCount = [
    !showLiveMatchups,
    bookFilter !== 'all',
    filterMarket !== 'all',
    sportChoices.length > 1 && activeSportFilter !== 'all',
  ].filter(Boolean).length

  useEffect(() => {
    replaceBoardLink({
      market: filterMarket,
      book: bookFilter,
      ...(sportChoices.length > 0 || sportFilter === 'all' ? { rowSport: activeSportFilter } : {}),
      oddsMin,
      oddsMax,
      live: showLiveMatchups,
      sort: sortField,
      dir: sortDirection,
    })
  }, [filterMarket, bookFilter, activeSportFilter, sportChoices.length, sportFilter, oddsMin, oddsMax, showLiveMatchups, sortField, sortDirection])

  const shareLink: BoardLinkState = {
    tab: 'discrepancies',
    sport: sportKey,
    scope: allSports ? 'all' : 'sport',
    market: filterMarket,
    book: bookFilter,
    rowSport: activeSportFilter,
    oddsMin,
    oddsMax,
    live: showLiveMatchups,
    sort: sortField,
    dir: sortDirection,
  }

  const filteredDiscrepancies = useMemo(() => {
    return sortedDiscrepancies.filter(d => {
      if (!includeMatchup(
        showLiveMatchups,
        d.commenceTime,
        findScoreForGame(scores, d.eventId, d.homeTeam, d.awayTeam, d.commenceTime)
      )) return false
      if (activeSportFilter !== 'all' && d.sportTitle !== activeSportFilter) return false
      if (bookFilter !== 'all' && d.bestBook !== bookFilter) return false
      if (!bestOddsInSliderRange(d.bestOdds, oddsMin, oddsMax)) return false
      if (filterMarket === 'all') return true
      if (filterMarket === 'alt') return !!d.isAltLine
      return d.market.toLowerCase() === filterMarket.toLowerCase()
    })
  }, [sortedDiscrepancies, filterMarket, bookFilter, activeSportFilter, oddsMin, oddsMax, showLiveMatchups, scores])

  const visibleDiscrepancies = showEveryRow
    ? filteredDiscrepancies
    : filteredDiscrepancies.slice(0, VISIBLE_ROW_CAP)
  
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('desc')
    }
  }
  
  const getEdgeClass = (spread: number) => {
    if (spread >= 15) return 'edge-tag-high'
    if (spread >= 8) return 'edge-tag-medium'
    return 'edge-tag-low'
  }

  const getConfidenceClass = (score: number) => {
    if (score >= 70) return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
    if (score >= 45) return 'text-amber-300 bg-amber-500/10 border-amber-500/25'
    return 'text-slate-400 bg-slate-800/80 border-slate-600/50'
  }
  
  return (
    <div className="space-y-4">
      <FairBeatRow events={events} pricedAt={pricedAt ?? new Date()} />
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <TrendingUp className="w-5 h-5 text-green-400 shrink-0" />
            <h2 className="board-label text-xl font-semibold tracking-wide">Line Shop</h2>
            <span className="text-sm text-slate-400">
              {filteredDiscrepancies.length}
              {!showEveryRow && filteredDiscrepancies.length > VISIBLE_ROW_CAP && (
                <span className="text-slate-500"> · top {VISIBLE_ROW_CAP}</span>
              )}
            </span>
            {signedIn && (
              <div className="flex rounded-lg border border-slate-700 overflow-hidden" role="group" aria-label="Line Shop sports">
                <button
                  type="button"
                  aria-pressed={!allSports}
                  onClick={onShowThisSport}
                  className={`min-h-[44px] px-3 py-2 text-sm ${allSports ? 'text-slate-300 hover:bg-slate-800' : 'bg-slate-800 text-slate-100'}`}
                >
                  {sportTitle}
                </button>
                <button
                  type="button"
                  aria-pressed={allSports}
                  onClick={onShowAllSports}
                  className={`min-h-[44px] px-3 py-2 text-sm border-l border-slate-700 ${allSports ? 'bg-green-500/15 text-green-300' : 'text-slate-300 hover:bg-slate-800'}`}
                >
                  All sports
                </button>
              </div>
            )}
          </div>
          {signedIn && allSports && (
            <p className="text-xs text-slate-400">
              Hit Refresh to pull every sport onto this tab. About 5 credits for each sport that has games.
            </p>
          )}
          {allSports && allSportsNote && <p className="text-sm text-green-300" role="status">{allSportsNote}</p>}
        </div>
        
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <BoardFiltersMenu activeCount={activeFilterCount}>
            <LiveMatchupsToggle
              checked={showLiveMatchups}
              onChange={setShowLiveMatchups}
              className="flex items-center gap-2 min-h-[44px] text-sm text-slate-300 cursor-pointer select-none"
            />
            {sportChoices.length > 1 && (
              <select
                value={activeSportFilter}
                onChange={event => setSportFilter(event.target.value)}
                aria-label="Sport"
                className={BOARD_FILTER_CONTROL}
              >
                <option value="all">All sports</option>
                {sportChoices.map(title => (
                  <option key={title} value={title}>{title}</option>
                ))}
              </select>
            )}
            <BookFilter
              value={bookFilter}
              books={books}
              onChange={setBookFilter}
              className={BOARD_FILTER_CONTROL}
            />
            <select
              aria-label="Market"
              value={filterMarket}
              onChange={(e) => setFilterMarket(e.target.value as BoardMarketFilter)}
              className={BOARD_FILTER_CONTROL}
            >
              <option value="all">All Markets</option>
              <option value="moneyline">Moneyline</option>
              <option value="spread">Spread</option>
              <option value="total">Total</option>
              <option value="alt">Alt lines only</option>
            </select>
          </BoardFiltersMenu>
          <ShareBoard
            rows={filteredDiscrepancies}
            sportTitle={sportTitle}
            allSports={allSports}
            rowSport={activeSportFilter}
            market={filterMarket}
            book={bookFilter}
            oddsMin={oddsMin}
            oddsMax={oddsMax}
            pricedAt={pricedAt ?? new Date()}
            link={shareLink}
            onExportCsv={() =>
              downloadCsv(
                `line-shop-${format(new Date(), 'yyyy-MM-dd-HHmm')}.csv`,
                lineDiscrepanciesToCsvRows(filteredDiscrepancies)
              )
            }
          />
        </div>
      </div>

      <OddsRangeSlider
        minimum={oddsMin}
        maximum={oddsMax}
        onChange={(minimum, maximum) => {
          setOddsMin(minimum)
          setOddsMax(maximum)
        }}
      />

      <ParlaySlot
        sportKey={sportKey}
        sportTitle={sportTitle}
        allSports={allSports}
        pricedAt={pricedAt}
      />

      <div className="md:hidden space-y-2">
        {visibleDiscrepancies.map(disc => {
          const rowKey = `${disc.eventId}-${disc.market}-${disc.betType}`
          const isExpanded = expandedRow === rowKey
          const sortedBooks = [...disc.allBookOdds].sort((a, b) => b.odds - a.odds)
          const liveScore = findScoreForGame(scores, disc.eventId, disc.homeTeam, disc.awayTeam, disc.commenceTime)
          return (
            <div
              key={rowKey}
              role="button"
              tabIndex={0}
              onClick={() => setExpandedRow(isExpanded ? null : rowKey)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setExpandedRow(isExpanded ? null : rowKey)
                }
              }}
              className="card w-full text-left p-3 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {disc.sportTitle && <p className="text-[10px] uppercase tracking-wide text-slate-500">{disc.sportTitle}</p>}
                  <p className="font-medium text-sm truncate">{disc.awayTeam} @ {disc.homeTeam}</p>
                  <p className="text-xs text-slate-400 mt-0.5 inline-flex items-center gap-1.5 flex-wrap">
                    <span>{disc.betType}</span>
                    <span className="text-slate-600">·</span>
                    <span>{disc.market}</span>
                    {disc.isAltLine && <AltLineBadge />}
                  </p>
                  {(isLiveGame(disc.commenceTime, liveScore) || liveScore?.completed) && (
                    <div className="mt-1">
                      <LiveScoreBadge
                        score={liveScore}
                        homeTeam={disc.homeTeam}
                        awayTeam={disc.awayTeam}
                        commenceTime={disc.commenceTime}
                      />
                    </div>
                  )}
                </div>
                <span className={`edge-tag shrink-0 ${getEdgeClass(disc.spread)}`}>+{disc.spread}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-green-500/10 border border-green-500/20 px-2.5 py-2">
                  <p className="board-label text-xs text-green-400/80">Best</p>
                  <p className="odds-badge odds-price-phone text-green-400 font-semibold">{formatOdds(disc.bestOdds)}</p>
                  <p className="text-xs text-slate-400 truncate">{disc.bestBook}</p>
                </div>
                <div className="rounded-lg bg-slate-800/50 border border-slate-700/50 px-2.5 py-2">
                  <p className="board-label text-xs text-slate-500">Worst</p>
                  <p className="odds-badge odds-price-phone text-slate-300">{formatOdds(disc.worstOdds)}</p>
                  <p className="text-xs text-slate-500 truncate">{disc.worstBook}</p>
                </div>
              </div>
              {isExpanded && (
                <div className="mt-3 flex justify-end" onClick={e => e.stopPropagation()}>
                  <SavePickButton pick={pickFromLineShop(disc)} compact />
                </div>
              )}
              {isExpanded && (
                <div className="mt-3 grid grid-cols-2 gap-2" onClick={e => e.stopPropagation()}>
                  {disc.fairOdds !== undefined && (
                    <FairOddsTile odds={disc.fairOdds} point={sortedBooks[0]?.point} />
                  )}
                  {disc.blendFairOdds !== undefined && (
                    <BlendFairTile odds={disc.blendFairOdds} point={sortedBooks[0]?.point} />
                  )}
                  {sortedBooks.map((row, i) => {
                    const isBest = row.odds === disc.bestOdds
                    return (
                      <div
                        key={`${row.book}-${i}`}
                        className={`rounded-lg border px-2.5 py-2 ${
                          isBest ? 'border-green-500/50 bg-green-500/10' : 'border-slate-700/50 bg-slate-800/30'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs text-slate-400">
                          <span className="truncate">{row.book}</span>
                          <BookOpenLink bookTitle={row.book} deepLink={row.link} />
                        </div>
                        <p className={`odds-badge text-sm ${isBest ? 'text-green-400' : 'text-slate-200'}`}>
                          {formatOdds(row.odds)}
                        </p>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
        {filteredDiscrepancies.length === 0 && (
          <div className="card flex flex-col items-center justify-center py-12 text-slate-400">
            <AlertCircle className="w-8 h-8 mb-2" />
            <p>{allSportsProgress ? allSportsProgress : allSports && !allSportsReady ? 'Hit Refresh to load every sport.' : 'No line discrepancies found'}</p>
            {!allSportsProgress && (allSportsReady || !allSports) && <p className="text-sm text-slate-500">Check back closer to game time</p>}
          </div>
        )}
      </div>
      
      <div className="hidden md:block card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="table-header border-b border-slate-700/50">
                <th 
                  className="board-label text-left py-3 px-4 text-sm text-slate-400 cursor-pointer hover:text-slate-200"
                  onClick={() => handleSort('game')}
                >
                  <div className="flex items-center gap-1">
                    Game
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  className="board-label text-left py-3 px-4 text-sm text-slate-400 cursor-pointer hover:text-slate-200"
                  onClick={() => handleSort('market')}
                >
                  <div className="flex items-center gap-1">
                    Market
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th className="board-label text-left py-3 px-4 text-sm text-slate-400">
                  Bet
                </th>
                <th
                  className="board-label text-center py-3 px-4 text-sm text-slate-400 cursor-pointer hover:text-slate-200"
                  onClick={() => handleSort('odds')}
                  title="Sort by the best price"
                >
                  <div className="flex items-center justify-center gap-1">
                    Best Odds
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th className="board-label text-center py-3 px-4 text-sm text-slate-400">
                  Worst Odds
                </th>
                <th 
                  className="board-label text-center py-3 px-4 text-sm text-slate-400 cursor-pointer hover:text-slate-200"
                  onClick={() => handleSort('spread')}
                >
                  <div className="flex items-center justify-center gap-1">
                    Edge
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  className="board-label text-center py-3 px-4 text-sm text-slate-400 cursor-pointer hover:text-slate-200"
                  onClick={() => handleSort('confidence')}
                  title="Based on how many books post this outcome and the size of the price gap"
                >
                  <div className="flex items-center justify-center gap-1">
                    Confidence
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  className="board-label text-right py-3 px-4 text-sm text-slate-400 cursor-pointer hover:text-slate-200"
                  onClick={() => handleSort('time')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Time
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
                {visibleDiscrepancies.map(disc => {
                  const rowKey = `${disc.eventId}-${disc.market}-${disc.betType}`
                  const isExpanded = expandedRow === rowKey
                  const sortedBooks = [...disc.allBookOdds].sort((a, b) => b.odds - a.odds)
                  const liveScore = findScoreForGame(scores, disc.eventId, disc.homeTeam, disc.awayTeam, disc.commenceTime)
                  
                  return (
                    <Fragment key={rowKey}>
                    <tr
                      className={`table-row cursor-pointer hover:bg-slate-800/40 ${isExpanded ? 'bg-slate-800/30' : ''}`}
                      onClick={() => setExpandedRow(isExpanded ? null : rowKey)}
                      aria-expanded={isExpanded}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-start gap-2">
                          <span className="text-slate-500 mt-0.5 shrink-0" aria-hidden>
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </span>
                          <div className="flex flex-col min-w-0 gap-1">
                            {disc.sportTitle && <span className="text-[10px] uppercase tracking-wide text-slate-500">{disc.sportTitle}</span>}
                            <span className="font-medium text-sm">{disc.awayTeam}</span>
                            <span className="text-slate-400 text-sm">@ {disc.homeTeam}</span>
                            <LiveScoreBadge
                              score={liveScore}
                              homeTeam={disc.homeTeam}
                              awayTeam={disc.awayTeam}
                              commenceTime={disc.commenceTime}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-1 bg-slate-800 rounded text-xs font-medium inline-flex items-center gap-1.5">
                          {disc.market}
                          {disc.isAltLine && <AltLineBadge />}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-sm">
                        {disc.bestDeepLink ? (
                          <BookOpenLink
                            bookTitle={disc.bestBook}
                            deepLink={disc.bestDeepLink}
                            stopPropagation
                          >
                            <span>{disc.betType}</span>
                          </BookOpenLink>
                        ) : (
                          <span>{disc.betType}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex flex-col items-center">
                          <span className="odds-badge odds-price text-green-400 font-semibold">
                            {formatOdds(disc.bestOdds)}
                          </span>
                          <div className="flex items-center justify-center gap-1 mt-0.5">
                            <span className="text-xs text-slate-500">{disc.bestBook}</span>
                            <BookOpenLink
                              bookTitle={disc.bestBook}
                              deepLink={disc.bestDeepLink}
                              stopPropagation
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex flex-col items-center">
                          <span className="odds-badge odds-price text-slate-400">
                            {formatOdds(disc.worstOdds)}
                          </span>
                          <div className="flex items-center justify-center gap-1 mt-0.5">
                            <span className="text-xs text-slate-500">{disc.worstBook}</span>
                            <BookOpenLink
                              bookTitle={disc.worstBook}
                              deepLink={disc.worstDeepLink}
                              stopPropagation
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`edge-tag ${getEdgeClass(disc.spread)}`}>
                          +{disc.spread}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex min-w-[3rem] justify-center rounded-md border px-2 py-1 font-mono text-sm font-semibold tabular-nums ${getConfidenceClass(disc.confidenceScore)}`}
                        >
                          {disc.confidenceScore}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <StartTime commenceTime={disc.commenceTime} score={liveScore} datePattern="MMM d" />
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr key={`${rowKey}-detail`} className="bg-slate-900/50">
                        <td colSpan={8} className="p-0 border-b border-slate-800">
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            className="px-4 py-4"
                          >
                            <div className="flex items-center justify-between gap-2 mb-3">
                              <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                                All lines — {disc.betType} ({disc.market})
                              </p>
                              <SavePickButton pick={pickFromLineShop(disc)} compact />
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                              {disc.fairOdds !== undefined && (
                                <FairOddsTile odds={disc.fairOdds} point={sortedBooks[0]?.point} />
                              )}
                              {disc.blendFairOdds !== undefined && (
                                <BlendFairTile odds={disc.blendFairOdds} point={sortedBooks[0]?.point} />
                              )}
                              {sortedBooks.map((row, i) => {
                                const isBest = row.odds === disc.bestOdds
                                const isWorst = row.odds === disc.worstOdds
                                return (
                                  <div
                                    key={`${row.book}-${i}`}
                                    className={`rounded-lg border px-3 py-2.5 text-center ${
                                      isBest
                                        ? 'border-green-500/50 bg-green-500/10'
                                        : isWorst
                                          ? 'border-slate-600 bg-slate-800/40'
                                          : 'border-slate-700/50 bg-slate-800/30'
                                    }`}
                                  >
                                    <div className="text-[10px] text-slate-500 truncate flex items-center justify-center gap-1" title={row.book}>
                                      <span className="truncate">{row.book}</span>
                                      <BookOpenLink bookTitle={row.book} deepLink={row.link} />
                                    </div>
                                    <div className={`font-mono text-sm font-semibold mt-1 ${isBest ? 'text-green-400' : 'text-slate-200'}`}>
                                      {formatOdds(row.odds)}
                                    </div>
                                    {row.point !== undefined && (
                                      <div className="text-[10px] text-slate-500 mt-0.5">
                                        Line {row.point > 0 ? '+' : ''}{row.point}
                                      </div>
                                    )}
                                    {isBest && (
                                      <span className="text-[10px] text-green-400/90">Best</span>
                                    )}
                                    {isWorst && !isBest && (
                                      <span className="text-[10px] text-slate-500">Worst</span>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          </motion.div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  )
                })}
            </tbody>
          </table>
        </div>
        
        {filteredDiscrepancies.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-slate-400">
            <AlertCircle className="w-8 h-8 mb-2" />
            <p>{allSportsProgress ? allSportsProgress : allSports && !allSportsReady ? 'Hit Refresh to load every sport.' : 'No line discrepancies found'}</p>
            {!allSportsProgress && (allSportsReady || !allSports) && <p className="text-sm text-slate-500">Check back closer to game time</p>}
          </div>
        )}
      </div>
    </div>
  )
}
