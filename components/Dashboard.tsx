'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  TrendingUp,
  Calculator,
  Crosshair,
  RefreshCw,
  AlertCircle,
  Wifi,
  WifiOff,
  Settings as SettingsIcon,
  Database,
  Clock,
  Scale,
  Activity,
  Gift,
  BarChart3,
  User,
  History,
  Dice5,
  Target,
  ArrowLeftRight,
  ChevronRight,
  FlaskConical,
  Bookmark,
  Table2,
  Percent,
  Dices,
} from 'lucide-react'
import LineDiscrepancyTable from './LineDiscrepancy'
import EVCalculator from './EVCalculator'
import ArbitrageFinder from './ArbitrageFinder'
import BonusParlays from './BonusParlays'
import EdgeHeatmap from './EdgeHeatmap'
import LineMovement, { recordOddsSnapshot } from './LineMovement'
import PlayerPropAnalyzer from './PlayerPropAnalyzer'
import BetTracker from './BetTracker'
import BankrollSimulator from './BankrollSimulator'
import ShapeModel from './ShapeModel'
import Watchlist from './Watchlist'
import FullOdds from './FullOdds'
import LowHold from './LowHold'
import ParlayBuilder from './ParlayBuilder'
import { syncWatchlist } from '@/lib/use-watchlist'
import ExchangeDeltaBoard from './ExchangeDelta'
import MobileBottomNav from './MobileBottomNav'
import LiveScoreBadge, { findScoreForGame } from './LiveScore'
import ScoresTicker from './ScoresTicker'
import { OddsEvent, ScoreEvent, LineDiscrepancy, EVBet, ArbitrageOpportunity, PlayerProp, BOARD_SPORTS, TENNIS_SPORT_KEY, type BoardSportKey } from '@/lib/types'
import { findLineDiscrepancies, findEVBets, findArbitrageOpportunities, stripAltMarkets, filterUpcomingOrLiveEvents, lineShopRowsForSports } from '@/lib/odds-utils'
import { MOCK_EVENTS } from '@/lib/mock-data'
import { withExchangeTakerPricesList } from '@/lib/exchange-fees'
import { PLAYER_GAMELOG_PLAYERS } from '@/lib/player-gamelogs'
import { readBoardLink, replaceBoardLink } from '@/lib/board-link'
import { readAcesApiKey } from '@/lib/admin-settings'
import { ACES_MAX_ODDS_CALLS, ACES_ODDS_CREDITS, ACES_SCHEDULE_DAYS, ACES_UPCOMING_CREDITS, loadTennisLineShop, peekTennisCreditsRemaining, tennisShopCacheAge } from '@/lib/aces-api'
import {
  fetchOddsClient,
  fetchScoresClient,
  refreshAllBoardSports,
  getCacheAge,
  hasCachedData,
  peekCachedOdds,
  peekLatestRemainingRequests,
  attachAltLines,
  getIncludeAltLines,
  setIncludeAltLines,
  ALT_EVENT_CAP,
} from '@/lib/odds-api'
import Settings from './Settings'
import AccountAuth from './AccountAuth'
import { useAuthSession } from './AuthSession'

type Tab = 'ev' | 'discrepancies' | 'arbitrage' | 'overview' | 'bonus' | 'analytics' | 'props' | 'tracker' | 'simulator' | 'exchanges' | 'model' | 'watchlist' | 'odds' | 'hold' | 'parlay'

/** Opening these tabs only reads odds already stored in the browser. */
const CACHE_ONLY_TABS: readonly Tab[] = ['odds', 'hold', 'parlay']

/** Tabs that paint the pulled board. Odds reads the browser cache on its own. */
const BOARD_PULL_TABS: readonly Tab[] = ['ev', 'discrepancies', 'arbitrage', 'overview', 'bonus', 'analytics', 'exchanges']

function formatCacheAge(ms: number): string {
  const minutes = Math.floor(ms / 60000)
  const hours = Math.floor(minutes / 60)

  if (hours > 0) {
    return `${hours}h ${minutes % 60}m ago`
  }
  if (minutes > 0) {
    return `${minutes}m ago`
  }
  return 'Just now'
}

interface DataFreshnessStripProps {
  isLive: boolean
  isCached: boolean
  cacheAge: number | null
  lastUpdated: Date
  isLoading: boolean
  onRefresh: () => void
  sport: string
  /** Replaces the live/cached/demo source while a multi-sport refresh is running or waiting. */
  sourceLabel?: string | null
  hideAltLines?: boolean
  includeAltLines: boolean
  onToggleAltLines: (on: boolean) => void
  altGames: number
  altLoading: boolean
  remainingRequests: number | null
  /** Replaces “API calls left” when the number is a different kind of balance. */
  requestsLabel?: string
  refreshTitle?: string
}

function DataFreshnessStrip({
  isLive,
  isCached,
  cacheAge,
  lastUpdated,
  isLoading,
  onRefresh,
  sport,
  sourceLabel = null,
  hideAltLines = false,
  includeAltLines,
  onToggleAltLines,
  altGames,
  altLoading,
  remainingRequests,
  requestsLabel,
  refreshTitle,
}: DataFreshnessStripProps) {
  const source = !isLive ? 'Demo data' : isCached ? 'Cached odds' : 'Live fetch'

  return (
    <div className="flex flex-col gap-3 p-3 mb-4 rounded-lg border border-slate-700/50 bg-slate-900/80">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-300">
          <div className="flex items-center gap-2">
            {isLive ? (
              <Wifi className="w-4 h-4 text-green-400 shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span className="font-medium text-slate-200">{sport}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">{sourceLabel || source}</span>
          </div>
          <div className="hidden sm:flex items-center gap-1.5 text-slate-400">
            <Database className="w-3.5 h-3.5 shrink-0 text-slate-500" />
            <span>
              {cacheAge !== null && isLive
                ? `Data age ${formatCacheAge(cacheAge)}`
                : isLive
                  ? 'Fresh pull'
                  : 'Not connected to live odds'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-400">
            <Clock className="w-3.5 h-3.5 shrink-0 text-slate-500" />
            <span className="sm:hidden">
              {lastUpdated.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' })}
            </span>
            <span className="hidden sm:inline">
              Updated {lastUpdated.toLocaleString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' })}
            </span>
          </div>
          {remainingRequests !== null && isLive && (
            <span className="inline-flex items-center text-slate-500">
              <span className="tabular-nums text-slate-400">{remainingRequests}</span>
              <span className="ml-1 sm:hidden">{requestsLabel ? 'credits' : 'API left'}</span>
              <span className="ml-1 hidden sm:inline">{requestsLabel ?? 'API calls left'}</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {!hideAltLines && <label
            className="flex items-center gap-2 min-h-[44px] sm:min-h-0 text-sm text-slate-300 cursor-pointer select-none"
            title={`Fetches alt spreads/totals for the ${ALT_EVENT_CAP} games with the highest main-line +EV. Extra Odds API credits (one call per game).`}
          >
            <input
              type="checkbox"
              checked={includeAltLines}
              onChange={e => onToggleAltLines(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800 text-green-500 focus:ring-green-500/40 w-4 h-4"
            />
            <span>Alt lines</span>
            {includeAltLines && (
              <span className="text-xs text-purple-300">
                {altLoading
                  ? 'loading…'
                  : isLive
                    ? altGames > 0
                      ? `${altGames} game${altGames === 1 ? '' : 's'}`
                      : 'refresh to fetch'
                    : 'on'}
              </span>
            )}
          </label>}
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            title={refreshTitle}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm bg-green-500/15 hover:bg-green-500/25 border border-green-500/30 text-green-400 rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<Tab>(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).tab ?? 'discrepancies')
  const [isLoading, setIsLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())
  const [scores, setScores] = useState<ScoreEvent[]>([])
  const [discrepancies, setDiscrepancies] = useState<LineDiscrepancy[]>([])
  const [evBets, setEvBets] = useState<EVBet[]>([])
  const [arbs, setArbs] = useState<ArbitrageOpportunity[]>([])
  const [events, setEvents] = useState<OddsEvent[]>([])
  const [playerProps] = useState<PlayerProp[]>(PLAYER_GAMELOG_PLAYERS)
  const [moreOpen, setMoreOpen] = useState(false)
  const [selectedSport, setSelectedSport] = useState<BoardSportKey>(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).sport ?? 'basketball_nba')
  const [tennisHold, setTennisHold] = useState(false)
  const tennisArmed = useRef(false)
  const [isLive, setIsLive] = useState(false)
  const [isCached, setIsCached] = useState(false)
  const [remainingRequests, setRemainingRequests] = useState<number | null>(null)
  const [remainingKind, setRemainingKind] = useState<'odds' | 'aces' | null>(null)
  const noteOddsCredits = (value: number | undefined) => {
    if (value === undefined) return
    setRemainingRequests(value)
    setRemainingKind('odds')
  }
  const noteAcesCredits = (value: number | null) => {
    setRemainingRequests(value)
    setRemainingKind(value === null ? null : 'aces')
  }
  const [error, setError] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const closeSettings = useCallback(() => setShowSettings(false), [])
  const { user, ready, isAdmin } = useAuthSession()
  const signedIn = ready && !!user
  const [cacheAge, setCacheAge] = useState<number | null>(null)
  const [includeAltLines, setIncludeAltLinesState] = useState(() => getIncludeAltLines())
  const [batchProgress, setBatchProgress] = useState<string | null>(null)
  const [batchNote, setBatchNote] = useState<string | null>(null)
  const [shopScope, setShopScope] = useState<'sport' | 'all'>(() => readBoardLink(typeof window === 'undefined' ? '' : window.location.search).scope ?? 'sport')
  const [allShopRows, setAllShopRows] = useState<LineDiscrepancy[]>([])
  const [allShopScores, setAllShopScores] = useState<ScoreEvent[]>([])
  const [allShopPulled, setAllShopPulled] = useState(false)
  const shopBatchRef = useRef(0)
  const [altGames, setAltGames] = useState(0)
  const [altLoading, setAltLoading] = useState(false)
  const loadGenRef = useRef(0)
  const activeTabRef = useRef(activeTab)
  activeTabRef.current = activeTab
  const hydratedSportRef = useRef<BoardSportKey | null>(null)
  const [boardLoadNonce, setBoardLoadNonce] = useState(0)
  const rawEventsRef = useRef<OddsEvent[]>([])
  const scoresRef = useRef<ScoreEvent[]>([])
  const sportForScoresRef = useRef<BoardSportKey>(selectedSport)
  const lastBoardIdsRef = useRef('')

  const handleToggleAltLines = (on: boolean) => {
    setIncludeAltLines(on)
    setIncludeAltLinesState(on)
  }

  const applyBoard = (eventData: OddsEvent[]) => {
    setEvents(eventData)
    setDiscrepancies(findLineDiscrepancies(eventData))
    setEvBets(findEVBets(eventData))
    setArbs(findArbitrageOpportunities(eventData))
    setLastUpdated(new Date())
  }

  const publishBoard = (
    eventData?: OddsEvent[],
    nextScores?: ScoreEvent[],
    opts?: { scoresOnly?: boolean }
  ) => {
    const sameEvents = eventData !== undefined && eventData === rawEventsRef.current
    if (eventData !== undefined) rawEventsRef.current = eventData
    if (nextScores !== undefined) scoresRef.current = nextScores
    const filtered = filterUpcomingOrLiveEvents(rawEventsRef.current, scoresRef.current)
    const ids = filtered.map(e => e.id).join('\0')
    if ((opts?.scoresOnly || sameEvents) && ids === lastBoardIdsRef.current) return
    lastBoardIdsRef.current = ids
    applyBoard(filtered)
  }

  const prepEvents = (eventData: OddsEvent[]) =>
    includeAltLines ? eventData : stripAltMarkets(eventData)

  const loadData = useCallback(async (forceRefresh: boolean = false) => {
    const loadId = ++loadGenRef.current
    if (sportForScoresRef.current !== selectedSport) {
      sportForScoresRef.current = selectedSport
      scoresRef.current = []
      lastBoardIdsRef.current = ''
      setScores([])
    }
    setIsLoading(true)
    setAltLoading(false)
    setError(null)

    if (selectedSport === TENNIS_SPORT_KEY) {
      rawEventsRef.current = []
      lastBoardIdsRef.current = ''
      setEvents([])
      setEvBets([])
      setArbs([])
      setDiscrepancies([])
      setAltGames(0)
      noteAcesCredits(null)
      try {
        const saved = readAcesApiKey()
        if (!saved.key) {
          setIsLive(false)
          setIsCached(false)
          setCacheAge(null)
          setError('Save an AcesAPI key in Admin, then choose Tennis again.')
          return
        }
        const result = await loadTennisLineShop({ key: saved.key, force: forceRefresh })
        if (loadId !== loadGenRef.current) return
        if (!result.ok) {
          setIsLive(false)
          setIsCached(false)
          setCacheAge(null)
          noteAcesCredits(result.creditsRemaining)
          setError(result.error)
          return
        }
        setDiscrepancies(result.rows)
        setIsLive(true)
        setIsCached(result.cached)
        setCacheAge(result.cached ? Math.max(0, Date.now() - result.at) : 0)
        setLastUpdated(new Date(result.at))
        noteAcesCredits(result.creditsRemaining)
        setError(result.rows.length === 0
          ? (result.notice || 'No upcoming tennis prices in the next 3 days.')
          : (result.notice || null))
      } catch {
        if (loadId !== loadGenRef.current) return
        setIsLive(false)
        setIsCached(false)
        setCacheAge(null)
        setError('Could not reach AcesAPI. No tennis prices were loaded.')
      } finally {
        if (loadId === loadGenRef.current) {
          setIsLoading(false)
          setAltLoading(false)
        }
      }
      return
    }

    if (forceRefresh) {
      const stale = peekCachedOdds(selectedSport)
      if (stale) {
        publishBoard(prepEvents(stale))
        setIsLive(true)
        setIsCached(true)
        setCacheAge(getCacheAge(selectedSport))
      }
    }

    try {
      const scoresPromise = fetchScoresClient(selectedSport, forceRefresh).then(scoresResult => {
        if (loadId !== loadGenRef.current) return scoresResult
        if (scoresResult.data) {
          scoresRef.current = scoresResult.data
          setScores(scoresResult.data)
          noteOddsCredits(scoresResult.remainingRequests)
          if (rawEventsRef.current.length > 0) {
            publishBoard(undefined, scoresResult.data, { scoresOnly: true })
          }
        }
        return scoresResult
      })

      const result = await fetchOddsClient(selectedSport, ['h2h', 'spreads', 'totals'], forceRefresh)
      if (loadId !== loadGenRef.current) return

      if (result.error && !result.data) {
        const cachedOdds = peekCachedOdds(selectedSport)
        if (cachedOdds) {
          setError(result.error)
          setIsLive(true)
          setIsCached(true)
          setCacheAge(getCacheAge(selectedSport))
          publishBoard(prepEvents(cachedOdds))
          setIsLoading(false)
          await scoresPromise
          return
        }
        setError(result.error)
        setIsLive(false)
        setIsCached(false)
        setCacheAge(null)
        scoresRef.current = []
        setScores([])
        publishBoard(prepEvents(withExchangeTakerPricesList(MOCK_EVENTS)), [])
        setAltGames(includeAltLines ? MOCK_EVENTS.filter(e =>
          e.bookmakers.some(b => b.markets.some(m => m.key.startsWith('alternate_')))
        ).length : 0)
        setIsLoading(false)
        return
      }

      if (result.error) setError(result.error)
      setIsLive(!!result.data)
      setIsCached(result.cached || false)
      noteOddsCredits(result.remainingRequests)
      setCacheAge(getCacheAge(selectedSport))

      const eventData = prepEvents(result.data || withExchangeTakerPricesList(MOCK_EVENTS))

      if (result.data) recordOddsSnapshot(result.data, { force: forceRefresh })
      publishBoard(eventData)
      setAltGames(0)
      setIsLoading(false)

      if (!result.data) {
        await scoresPromise
        return
      }

      const altsPromise = includeAltLines
        ? (setAltLoading(true), attachAltLines(selectedSport, result.data, forceRefresh, scoresRef.current))
        : Promise.resolve(null)

      const [, alt] = await Promise.all([scoresPromise, altsPromise])
      if (loadId !== loadGenRef.current) return

      if (alt) {
        publishBoard(alt.events, scoresRef.current)
        setAltGames(alt.altGames)
        noteOddsCredits(alt.remainingRequests)
      }
    } catch {
      if (loadId !== loadGenRef.current) return
      setError('Failed to fetch data')
      const fallback = prepEvents(withExchangeTakerPricesList(MOCK_EVENTS))
      publishBoard(fallback, [])
      setScores([])
      setIsLive(false)
      setAltGames(includeAltLines ? fallback.filter(e =>
        e.bookmakers.some(b => b.markets.some(m => m.key.startsWith('alternate_')))
      ).length : 0)
    } finally {
      if (loadId === loadGenRef.current) {
        setIsLoading(false)
        setAltLoading(false)
      }
    }
  }, [selectedSport, includeAltLines])

  useEffect(() => {
    void boardLoadNonce
    if (CACHE_ONLY_TABS.includes(activeTabRef.current)) {
      loadGenRef.current += 1
      setIsLoading(false)
      return
    }
    hydratedSportRef.current = selectedSport
    if (selectedSport === TENNIS_SPORT_KEY) {
      const key = readAcesApiKey().key
      const cached = key ? tennisShopCacheAge(key) !== null : false
      if (tennisArmed.current || cached) {
        setTennisHold(false)
        loadData(false)
      } else {
        setTennisHold(true)
        setIsLoading(false)
        setIsLive(false)
        setIsCached(false)
        setCacheAge(null)
        setDiscrepancies([])
        setEvBets([])
        setArbs([])
        setEvents([])
        setScores([])
        setError(null)
        noteAcesCredits(null)
      }
      return
    }
    setTennisHold(false)
    if (hasCachedData(selectedSport)) {
      loadData(false)
    } else {
      const fallback = withExchangeTakerPricesList(includeAltLines ? MOCK_EVENTS : stripAltMarkets(MOCK_EVENTS))
      scoresRef.current = []
      setScores([])
      publishBoard(fallback, [])
      setAltGames(includeAltLines ? fallback.filter(e =>
        e.bookmakers.some(b => b.markets.some(m => m.key.startsWith('alternate_')))
      ).length : 0)
      setIsLoading(false)
      setIsLive(false)
    }
  }, [selectedSport, loadData, boardLoadNonce])

  useEffect(() => {
    if (CACHE_ONLY_TABS.includes(activeTab) || !BOARD_PULL_TABS.includes(activeTab)) return
    if (hydratedSportRef.current === selectedSport) return
    setBoardLoadNonce(nonce => nonce + 1)
  }, [activeTab, selectedSport])

  useEffect(() => {
    if (!ready) return
    if (!user) {
      shopBatchRef.current += 1
      setShopScope('sport')
      setBatchProgress(null)
      return
    }
    if (readBoardLink(window.location.search).scope === 'all') setShopScope('all')
  }, [ready, user])

  useEffect(() => {
    replaceBoardLink({
      tab: activeTab,
      sport: selectedSport,
      ...(ready && user ? { scope: shopScope } : {}),
    })
  }, [activeTab, selectedSport, shopScope, ready, user])

  const showThisSportOnShop = useCallback(() => {
    shopBatchRef.current += 1
    setBatchProgress(null)
    setShopScope('sport')
  }, [])

  const showAllSportsOnShop = useCallback(() => {
    setShopScope('all')
  }, [])

  const refreshLineShopAll = useCallback(async () => {
    if (!signedIn) return
    const batchId = ++shopBatchRef.current
    setBatchProgress('Refreshing…')
    setBatchNote(null)
    setError(null)
    const result = await refreshAllBoardSports(
      (title, index, total) => setBatchProgress(`${title} · ${index} of ${total}`),
      () => batchId !== shopBatchRef.current
    )
    if (batchId !== shopBatchRef.current) return
    setBatchProgress(null)
    const rows = lineShopRowsForSports(
      result.sports
        .filter(sport => sport.events && sport.events.length > 0)
        .map(sport => ({
          title: sport.title,
          events: filterUpcomingOrLiveEvents(sport.events || [], sport.scores || []),
        }))
    )
    setAllShopRows(rows)
    setAllShopScores(result.sports.flatMap(sport => sport.scores || []))
    const cached = result.sports.filter(sport => sport.status === 'cached').length
    const empty = result.sports.filter(sport => sport.status === 'empty').length
    const failed = result.sports.filter(sport => sport.status === 'failed').length
    const parts = [`${rows.length} line${rows.length === 1 ? '' : 's'} across ${cached} sport${cached === 1 ? '' : 's'}`]
    if (empty > 0) parts.push(`${empty} with no games`)
    if (failed > 0) parts.push(`${failed} failed`)
    const summary = parts.join(', ') + '.'
    setBatchNote(result.stopReason ? `${result.stopReason}. ${summary}` : summary)
    setAllShopPulled(true)
    setLastUpdated(new Date())
    noteOddsCredits(result.remainingRequests)
    if (hasCachedData(selectedSport)) await loadData(false)
  }, [loadData, selectedSport, signedIn])

  useEffect(() => {
    syncWatchlist()
  }, [lastUpdated])

  const tabs = [
    { id: 'discrepancies', label: 'Line Shop', icon: TrendingUp },
    { id: 'parlay', label: 'Parlay Builder', icon: Dices },
    { id: 'ev', label: 'Positive EV', icon: Calculator },
    { id: 'arbitrage', label: 'Arbitrage', icon: Scale },
    { id: 'model', label: 'Model', icon: Target },
    { id: 'watchlist', label: 'Watchlist', icon: Bookmark },
    { id: 'odds', label: 'Odds', icon: Table2 },
    { id: 'hold', label: 'Low hold', icon: Percent },
    { id: 'tracker', label: 'Bet Tracker', icon: History },
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'bonus', label: 'Bonus', icon: Gift },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'exchanges', label: 'Exchanges', icon: ArrowLeftRight },
    { id: 'props', label: 'Player Props', icon: User },
    { id: 'simulator', label: 'Bankroll', icon: Dice5 },
  ] as const
  const primaryTabs = tabs.filter(tab => (
    tab.id === 'discrepancies' || tab.id === 'parlay' || tab.id === 'ev' || tab.id === 'arbitrage' || tab.id === 'model' || tab.id === 'watchlist' || tab.id === 'odds' || tab.id === 'hold' || tab.id === 'tracker'
  ))
  const labTabs = tabs.filter(tab => (
    tab.id === 'overview' || tab.id === 'bonus' || tab.id === 'analytics' || tab.id === 'exchanges' || tab.id === 'props' || tab.id === 'simulator'
  ))
  const labOpen = labTabs.some(tab => tab.id === activeTab)
  const topEVBets = evBets.slice(0, 3)
  const topDiscrepancies = discrepancies.slice(0, 3)

  const sportTitle = BOARD_SPORTS.find(s => s.key === selectedSport)?.title || selectedSport
  const tennisSelected = selectedSport === TENNIS_SPORT_KEY
  const sessionCredit = remainingRequests !== null && remainingKind === (tennisSelected ? 'aces' : 'odds')
    ? remainingRequests
    : null
  const storedCredit = tennisSelected
    ? peekTennisCreditsRemaining(readAcesApiKey().key)
    : peekLatestRemainingRequests()
  const creditValue = sessionCredit ?? storedCredit
  const creditShort = tennisSelected ? 'credits' : 'API left'
  const creditLong = tennisSelected ? 'credits left' : 'API calls left'
  const tennisCreditNote = `Reloads tennis. The next ${ACES_SCHEDULE_DAYS} days use ${ACES_UPCOMING_CREDITS} credits for the schedule, then ${ACES_ODDS_CREDITS} credits for each tournament, up to ${ACES_MAX_ODDS_CALLS}.`
  const freshness = (
    <DataFreshnessStrip
      isLive={isLive}
      isCached={isCached}
      cacheAge={cacheAge}
      lastUpdated={lastUpdated}
      isLoading={isLoading}
      onRefresh={() => {
        if (tennisSelected) {
          tennisArmed.current = true
          setTennisHold(false)
        }
        loadData(true)
      }}
      sport={sportTitle}
      sourceLabel={tennisSelected ? (isLoading ? 'Loading AcesAPI' : isCached ? 'Cached AcesAPI' : 'AcesAPI') : null}
      hideAltLines={tennisSelected}
      includeAltLines={includeAltLines}
      onToggleAltLines={handleToggleAltLines}
      altGames={altGames}
      altLoading={altLoading}
      remainingRequests={remainingRequests}
      requestsLabel={tennisSelected ? 'credits left' : undefined}
      refreshTitle={tennisSelected ? tennisCreditNote : undefined}
    />
  )
  const changeSport = (next: BoardSportKey) => {
    if (next === TENNIS_SPORT_KEY) {
      tennisArmed.current = true
      setActiveTab('discrepancies')
      setShopScope('sport')
      setTennisHold(false)
      setDiscrepancies([])
      setEvBets([])
      setArbs([])
      setEvents([])
      setIsLoading(true)
    }
    setSelectedSport(next)
  }

  const sportSelect = (className: string) => (
    <select
      value={selectedSport}
      onChange={(e) => changeSport(e.target.value as BoardSportKey)}
      aria-label="Sport"
      className={className}
    >
      {BOARD_SPORTS.map(sport => (
        <option key={sport.key} value={sport.key}>{sport.title}</option>
      ))}
    </select>
  )

  const adminButton = (className: string) => isAdmin ? (
    <button
      type="button"
      onClick={() => setShowSettings(true)}
      title="Admin"
      aria-label="Admin"
      className={className}
    >
      <SettingsIcon className="w-4 h-4" />
    </button>
  ) : null

  const allSportsFreshness = (
    <DataFreshnessStrip
      isLive={allShopPulled && allShopRows.length > 0}
      isCached={false}
      cacheAge={null}
      lastUpdated={lastUpdated}
      isLoading={!!batchProgress}
      onRefresh={() => { void refreshLineShopAll() }}
      sport="All sports"
      sourceLabel={batchProgress ?? (allShopPulled ? null : 'Hit Refresh to load every sport')}
      hideAltLines
      includeAltLines={includeAltLines}
      onToggleAltLines={handleToggleAltLines}
      altGames={altGames}
      altLoading={altLoading}
      remainingRequests={allShopPulled ? remainingRequests : null}
    />
  )

  return (
    <div className="min-h-screen">
      <div
        className="sticky top-0 z-50"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <ScoresTicker />
        <header className="backdrop-blur-xl bg-[#0a0b0f]/90 border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-2 sm:gap-3 h-12 lg:h-14">
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1 lg:p-1.5 bg-green-500/10 rounded-lg shrink-0">
                <Crosshair className="w-4 h-4 text-green-400" />
              </div>
              <div className="leading-tight min-w-0">
                <h1 className="font-bold text-base lg:text-lg tracking-tight truncate">
                  Line<span className="text-green-400">Snipe</span>
                </h1>
              </div>
              {creditValue !== null && (
                <span
                  data-testid="credit-balance"
                  className="inline-flex items-center shrink-0 text-xs text-slate-500"
                  title={creditLong}
                >
                  <span className="tabular-nums text-slate-300">{creditValue}</span>
                  <span className="ml-1 sm:hidden">{creditShort}</span>
                  <span className="ml-1 hidden sm:inline">{creditLong}</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <AccountAuth />
              <div className="hidden lg:block">
                {sportSelect('max-w-[11rem] bg-slate-800/50 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-green-500')}
              </div>
              {adminButton('hidden lg:flex p-2.5 min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-slate-800/50 hover:bg-slate-700/50 transition-colors')}
            </div>
          </div>

          <div className="lg:hidden flex items-center gap-2 pt-1 pb-2">
            {sportSelect('min-w-0 flex-1 min-h-[44px] bg-slate-800/50 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-green-500')}
            {adminButton('p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-slate-800/50 hover:bg-slate-700/50 transition-colors')}
          </div>

          <nav aria-label="Features" className="hidden lg:block pb-2">
            <div className="flex items-center gap-0.5 overflow-x-auto">
              {primaryTabs.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={(event) => {
                    setActiveTab(tab.id)
                    event.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' })
                  }}
                  className={`nav-item shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'active text-green-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <tab.icon className="w-4 h-4" />
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                role="tab"
                aria-selected={labOpen}
                aria-expanded={labOpen}
                onClick={() => {
                  if (!labOpen) setActiveTab('overview')
                }}
                className={`nav-item shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  labOpen
                    ? 'active text-green-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <FlaskConical className="w-4 h-4" />
                Lab
              </button>
            </div>
            {labOpen && (
              <div className="flex items-center gap-0.5 overflow-x-auto pt-1" aria-label="Lab">
                {labTabs.map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={(event) => {
                      setActiveTab(tab.id)
                      event.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' })
                    }}
                    className={`nav-item shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      activeTab === tab.id
                        ? 'active text-green-400'
                        : 'text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    <tab.icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </nav>
        </div>
        </header>
      </div>

      {error && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div className="card p-4 border-yellow-500/30 bg-yellow-500/5">
            <div className="flex items-center gap-2 text-yellow-400">
              <AlertCircle className="w-4 h-4" />
              <span className="text-sm">{tennisSelected ? error : `${error} - Showing demo data`}</span>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 lg:py-6 pb-28 lg:pb-8">
        <AnimatePresence mode="wait">
          {activeTab === 'watchlist' && (
            <motion.div
              key="watchlist"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Watchlist />
            </motion.div>
          )}

          {activeTab === 'hold' && (
            <motion.div
              key="hold"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <LowHold sportKey={selectedSport} sportTitle={sportTitle} />
            </motion.div>
          )}

          {activeTab === 'parlay' && (
            <motion.div
              key="parlay"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <ParlayBuilder sportKey={selectedSport} sportTitle={sportTitle} />
            </motion.div>
          )}

          {activeTab === 'odds' && (
            <motion.div
              key="odds"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <FullOdds sportKey={selectedSport} sportTitle={sportTitle} scores={scores} />
            </motion.div>
          )}

          {activeTab === 'model' && (
            <motion.div
              key="model"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <ShapeModel />
            </motion.div>
          )}

          {activeTab === 'overview' && (
            <motion.div
              key="overview"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              {freshness}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 lg:gap-4">
                <div className="card p-4 card-hover">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-400">Line Edges</span>
                    <TrendingUp className="w-4 h-4 text-green-400" />
                  </div>
                  <p className="text-2xl lg:text-3xl font-bold mt-2">{discrepancies.length}</p>
                  <p className="text-xs text-slate-500 mt-1">Active opportunities</p>
                </div>
                <div className="card p-4 card-hover">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-400">+EV Bets</span>
                    <Calculator className="w-4 h-4 text-cyan-400" />
                  </div>
                  <p className="text-2xl lg:text-3xl font-bold mt-2">{evBets.length}</p>
                  <p className="text-xs text-slate-500 mt-1">Positive expected value</p>
                </div>
                <div className="card p-4 card-hover">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-400">Arbitrage</span>
                    <Scale className="w-4 h-4 text-green-400" />
                  </div>
                  <p className="text-2xl lg:text-3xl font-bold mt-2">{arbs.length}</p>
                  <p className="text-xs text-slate-500 mt-1">Guaranteed profit spots</p>
                </div>
                <div className="card p-4 card-hover">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-400">Avg Edge</span>
                    <Target className="w-4 h-4 text-yellow-400" />
                  </div>
                  <p className="text-2xl lg:text-3xl font-bold mt-2 text-green-400">
                    {evBets.length > 0
                      ? `${(evBets.reduce((sum, bet) => sum + bet.evPercent, 0) / evBets.length).toFixed(1)}%`
                      : '0%'}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Expected value</p>
                </div>
                <div className="card p-4 card-hover">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-400">Games</span>
                    <BarChart3 className="w-4 h-4 text-purple-400" />
                  </div>
                  <p className="text-2xl lg:text-3xl font-bold mt-2">{events.length}</p>
                  <p className="text-xs text-slate-500 mt-1">With odds data</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="card overflow-hidden">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Calculator className="w-4 h-4 text-cyan-400" />
                      <span className="font-medium">Top +EV Bets</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('ev')}
                      className="flex items-center gap-1 min-h-[44px] px-2 text-sm text-slate-400 hover:text-green-400 transition-colors"
                    >
                      View all <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="divide-y divide-slate-800">
                    {topEVBets.length > 0 ? topEVBets.map((bet, idx) => (
                      <div key={idx} className="p-4 hover:bg-slate-800/30 transition-colors">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-medium text-sm">
                              {bet.selection}
                              {bet.isAltLine && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-purple-500/15 text-purple-300 border border-purple-500/30">Alt</span>
                              )}
                            </p>
                            <p className="text-xs text-slate-500">{bet.awayTeam} @ {bet.homeTeam}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-green-400 font-bold mono">+{bet.evPercent.toFixed(1)}% EV</p>
                            <p className="text-xs text-slate-500">{bet.book}</p>
                          </div>
                        </div>
                      </div>
                    )) : (
                      <div className="p-8 text-center text-slate-500">No +EV bets found</div>
                    )}
                  </div>
                </div>

                <div className="card overflow-hidden">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-green-400" />
                      <span className="font-medium">Best Line Shops</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('discrepancies')}
                      className="flex items-center gap-1 min-h-[44px] px-2 text-sm text-slate-400 hover:text-green-400 transition-colors"
                    >
                      View all <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="divide-y divide-slate-800">
                    {topDiscrepancies.length > 0 ? topDiscrepancies.map((disc, idx) => (
                      <div key={idx} className="p-4 hover:bg-slate-800/30 transition-colors">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-medium text-sm">{disc.betType}</p>
                            <p className="text-xs text-slate-500">{disc.awayTeam} @ {disc.homeTeam}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-bold mono">
                              <span className="text-green-400">{disc.bestOdds > 0 ? '+' : ''}{disc.bestOdds}</span>
                              <span className="text-slate-600"> / </span>
                              <span className="text-slate-400">{disc.worstOdds > 0 ? '+' : ''}{disc.worstOdds}</span>
                            </p>
                            <p className="text-xs text-slate-500">{disc.bestBook}</p>
                          </div>
                        </div>
                      </div>
                    )) : (
                      <div className="p-8 text-center text-slate-500">No line discrepancies found</div>
                    )}
                  </div>
                </div>
              </div>

              <div className="card p-4">
                <div className="flex items-center gap-2 mb-4">
                  <Activity className="w-4 h-4 text-slate-400" />
                  <span className="font-medium">Upcoming & live</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {events.slice(0, 6).map(event => {
                    const score = findScoreForGame(scores, event.id, event.home_team, event.away_team, event.commence_time)
                    return (
                      <div key={event.id} className="p-4 bg-slate-800/30 rounded-lg">
                        <div className="flex items-center justify-between mb-2 gap-2">
                          <span className="text-xs text-slate-500">{event.sport_title}</span>
                          {score ? (
                            <LiveScoreBadge score={score} homeTeam={event.home_team} awayTeam={event.away_team} commenceTime={event.commence_time} />
                          ) : (
                            <span className="text-xs text-green-400">
                              {new Date(event.commence_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          )}
                        </div>
                        <div className="space-y-1">
                          <p className="font-medium">{event.away_team}</p>
                          <p className="text-slate-400">@ {event.home_team}</p>
                        </div>
                      </div>
                    )
                  })}
                  {events.length === 0 && (
                    <div className="p-4 text-sm text-slate-500 md:col-span-3">No upcoming or live games right now.</div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'ev' && (
            <motion.div
              key="ev"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {freshness}
              <EVCalculator evBets={evBets} scores={scores} />
            </motion.div>
          )}

          {activeTab === 'discrepancies' && (
            <motion.div
              key="discrepancies"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {shopScope === 'all' ? allSportsFreshness : freshness}
              {tennisSelected && tennisHold && shopScope !== 'all' ? (
                <div className="card p-5">
                  <p className="text-sm text-slate-300">
                    {readAcesApiKey().key
                      ? `Tennis prices come from AcesAPI. The next ${ACES_SCHEDULE_DAYS} days use ${ACES_UPCOMING_CREDITS} credits for the ATP and WTA schedule, then ${ACES_ODDS_CREDITS} credits for each tournament, up to ${ACES_MAX_ODDS_CALLS}.`
                      : 'Save an AcesAPI key in Admin, then load tennis prices here.'}
                  </p>
                  {readAcesApiKey().key && (
                    <button
                      type="button"
                      onClick={() => {
                        tennisArmed.current = true
                        setTennisHold(false)
                        loadData(false)
                      }}
                      className="mt-4 min-h-[44px] px-4 py-2 text-sm bg-green-500/15 hover:bg-green-500/25 border border-green-500/30 text-green-400 rounded-lg"
                    >
                      Load tennis odds
                    </button>
                  )}
                </div>
              ) : (
              <LineDiscrepancyTable
                discrepancies={shopScope === 'all' ? allShopRows : discrepancies}
                scores={shopScope === 'all' ? allShopScores : scores}
                signedIn={signedIn}
                sportTitle={sportTitle}
                allSports={shopScope === 'all'}
                allSportsReady={allShopPulled}
                onShowThisSport={showThisSportOnShop}
                onShowAllSports={showAllSportsOnShop}
                allSportsProgress={shopScope === 'all' ? batchProgress : tennisSelected && isLoading ? 'Loading tennis prices…' : null}
                allSportsNote={batchNote}
                sportKey={selectedSport}
                pricedAt={lastUpdated}
                events={events}
              />
              )}
            </motion.div>
          )}

          {activeTab === 'arbitrage' && (
            <motion.div
              key="arbitrage"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {freshness}
              <ArbitrageFinder arbs={arbs} scores={scores} />
            </motion.div>
          )}

          {activeTab === 'bonus' && (
            <motion.div
              key="bonus"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {freshness}
              <BonusParlays events={events} scores={scores} />
            </motion.div>
          )}

          {activeTab === 'analytics' && (
            <motion.div
              key="analytics"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              {freshness}
              <EdgeHeatmap events={events} />
              <LineMovement events={events} />
            </motion.div>
          )}

          {activeTab === 'exchanges' && (
            <motion.div
              key="exchanges"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {freshness}
              <ExchangeDeltaBoard events={events} scores={scores} />
            </motion.div>
          )}

          {activeTab === 'props' && (
            <motion.div
              key="props"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <div className="flex items-center justify-between p-3 mb-4 bg-slate-800/30 rounded-lg border border-slate-700/50">
                <div className="flex items-center gap-3 text-sm">
                  <div className="w-2 h-2 bg-purple-400 rounded-full" />
                  <span className="text-slate-400">NBA game logs • line starts at the recent average, not a book price</span>
                </div>
              </div>
              <PlayerPropAnalyzer playerProps={playerProps} />
            </motion.div>
          )}

          {activeTab === 'tracker' && (
            <motion.div
              key="tracker"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <BetTracker />
            </motion.div>
          )}

          {activeTab === 'simulator' && (
            <motion.div
              key="simulator"
              role="tabpanel"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <BankrollSimulator />
            </motion.div>
          )}

        </AnimatePresence>
      </main>

      <MobileBottomNav
        tabs={tabs}
        activeTab={activeTab}
        moreOpen={moreOpen}
        onSelect={tab => {
          setActiveTab(tab)
          setMoreOpen(false)
        }}
        onToggleMore={() => setMoreOpen(open => !open)}
        onCloseMore={() => setMoreOpen(false)}
      />

      <footer className="hidden lg:block border-t border-slate-800 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-sm text-slate-500">
            <div className="flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-green-400" />
              <span>LineSnipe</span>
            </div>
            <div className="flex items-center gap-4">
              <span>Powered by The Odds API</span>
              <span>•</span>
              <span>Updated: {lastUpdated.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' })}</span>
            </div>
          </div>
        </div>
      </footer>

      <Settings
        isOpen={showSettings && isAdmin}
        onClose={closeSettings}
        onRefresh={() => loadData(true)}
        isRefreshing={isLoading || altLoading}
        refreshError={error}
        accountAdmin={isAdmin}
      />
    </div>
  )
}
