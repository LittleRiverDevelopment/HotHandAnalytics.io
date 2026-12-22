import { OddsEvent, ODDS_API_BOOKMAKERS, ScoreEvent, SPORTS, SportKey } from './types'
import { pruneDistantAltOutcomes, rankEventsForAltFetch } from './odds-utils'
import { withExchangeTakerPrices, withExchangeTakerPricesList } from './exchange-fees'
import { isAdminUnlocked, readKeyOverrides } from './admin-settings'

const BASE_URL = 'https://api.the-odds-api.com/v4'
const EXHAUSTED_KEYS_STORAGE_KEY = 'linesnipe_exhausted_odds_keys'
const CACHE_STORAGE_KEY = 'linesnipe_odds_cache'
const SCORES_CACHE_STORAGE_KEY = 'linesnipe_scores_cache'
const ALT_CACHE_STORAGE_KEY = 'linesnipe_alt_odds_cache'
const INCLUDE_ALT_LINES_KEY = 'linesnipe_include_alt_lines'
// Scores change constantly while games are live, so cached scores go stale fast.
const SCORES_CACHE_TTL_MS = 60 * 1000

/** Alternate lines are non-featured: one event-odds call per game. Cap to protect API quota. */
export const ALT_EVENT_CAP = 4
export const ALT_LINE_MARKETS = ['alternate_spreads', 'alternate_totals']

function quotaMonth(): string {
  const now = new Date()
  return `${now.getUTCFullYear()}-${now.getUTCMonth() + 1}`
}

function keyTag(key: string): string {
  return key.slice(-8)
}

function readExhaustedKeys(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(EXHAUSTED_KEYS_STORAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function isKeyOutOfCredits(key: string): boolean {
  return readExhaustedKeys()[keyTag(key)] === quotaMonth()
}

function markKeyOutOfCredits(key: string): void {
  if (typeof window === 'undefined') return
  const map = readExhaustedKeys()
  map[keyTag(key)] = quotaMonth()
  try {
    localStorage.setItem(EXHAUSTED_KEYS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Quota bookkeeping must not prevent trying the backup key.
  }
}

function markKeyHasCredits(key: string): void {
  if (typeof window === 'undefined') return
  const map = readExhaustedKeys()
  if (!map[keyTag(key)]) return
  delete map[keyTag(key)]
  try {
    localStorage.setItem(EXHAUSTED_KEYS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // A successful API response remains usable even if storage is blocked.
  }
}

/**
 * Positive EV, Line Shop, and Arbitrage need the primary key, so it is used
 * without the admin password. The backup key is sent only while admin is unlocked.
 * A key saved in this browser replaces the matching site key.
 */
export function listOddsApiKeys(): string[] {
  const { keys: overrides } = readKeyOverrides()
  const primary = overrides[0] || process.env.NEXT_PUBLIC_ODDS_API_KEY || ''
  const backup = isAdminUnlocked()
    ? (overrides[1] || process.env.NEXT_PUBLIC_ODDS_API_KEY_2 || '')
    : ''
  const keys = [primary.trim(), backup.trim()].filter(Boolean)
  return keys.filter((key, index) => keys.indexOf(key) === index)
}

export function oddsKeyState(slot: 1 | 2): 'missing' | 'ready' | 'spent' {
  if (slot === 2 && !isAdminUnlocked()) return 'missing'
  const saved = readKeyOverrides().keys[slot - 1]
  const site = slot === 1 ? process.env.NEXT_PUBLIC_ODDS_API_KEY : process.env.NEXT_PUBLIC_ODDS_API_KEY_2
  const key = (saved || site || '').trim()
  if (!key) return 'missing'
  return isKeyOutOfCredits(key) ? 'spent' : 'ready'
}

/** Configuration and last recorded quota flag, not a live validity check. */
export function oddsKeyDetails(slot: 1 | 2): {
  source: 'browser' | 'site' | 'none' | 'unavailable'
  state: 'missing' | 'ready' | 'spent'
} {
  if (slot === 2 && !isAdminUnlocked()) return { source: 'none', state: 'missing' }
  const overrides = readKeyOverrides()
  const site = slot === 1 ? process.env.NEXT_PUBLIC_ODDS_API_KEY : process.env.NEXT_PUBLIC_ODDS_API_KEY_2
  return {
    source: !overrides.ok ? 'unavailable' : overrides.keys[slot - 1]
      ? 'browser' : site?.trim() ? 'site' : 'none',
    state: oddsKeyState(slot),
  }
}

function keysToTry(): string[] {
  const keys = listOddsApiKeys()
  const fresh = keys.filter(key => !isKeyOutOfCredits(key))
  return fresh.length > 0 ? fresh : keys
}

function withApiKey(pathAndQuery: string, apiKey: string): string {
  const join = pathAndQuery.includes('?') ? '&' : '?'
  return `${BASE_URL}${pathAndQuery}${join}apiKey=${encodeURIComponent(apiKey)}`
}

async function fetchWithApiKeys<T>(
  pathAndQuery: string,
  cached: { data: T; etag?: string } | null
): Promise<{
  ok: boolean
  status: number
  data: T | null
  etag?: string
  remainingRequests?: number
  notModified: boolean
  error: string | null
}> {
  const keys = keysToTry()
  if (keys.length === 0) {
    return { ok: false, status: 0, data: null, notModified: false, error: 'Odds are unavailable right now.' }
  }

  let lastStatus = 0
  let lastRemaining: number | undefined

  for (let i = 0; i < keys.length; i++) {
    const apiKey = keys[i]
    const result = await fetchJsonWithEtag<T>(withApiKey(pathAndQuery, apiKey), cached)
    lastStatus = result.status
    lastRemaining = result.remainingRequests

    if (result.status === 401) continue

    const outOfCredits = result.status === 429 || result.remainingRequests === 0
    if (outOfCredits) markKeyOutOfCredits(apiKey)
    else if (result.ok && (result.remainingRequests ?? 1) > 0) markKeyHasCredits(apiKey)

    if (result.ok && result.data) {
      return { ...result, error: null }
    }

    const anotherKey = i < keys.length - 1
    if (result.status === 429 && anotherKey) continue

    if (result.status === 429) {
      return { ...result, error: 'API rate limit exceeded' }
    }
    if (result.status === 404) {
      return { ...result, error: 'No events found for this sport' }
    }
    if (!result.ok) {
      return { ...result, error: `API error: ${result.status}` }
    }
    return { ...result, error: 'No events found for this sport' }
  }

  if (lastStatus === 401) {
    return {
      ok: false,
      status: 401,
      data: null,
      remainingRequests: lastRemaining,
      notModified: false,
      error: 'Invalid API key',
    }
  }
  return {
    ok: false,
    status: lastStatus,
    data: null,
    remainingRequests: lastRemaining,
    notModified: false,
    error: 'API rate limit exceeded',
  }
}

/**
 * `bookmakers` selects across regions, so the request does not also send `regions`.
 * The Odds API bills one region per 10 bookmakers, then one credit per market.
 */
export function oddsBooksQuery(markets: string[], options?: { includeLinks?: boolean }): string {
  const params = [
    `markets=${markets.join(',')}`,
    'oddsFormat=american',
    `bookmakers=${ODDS_API_BOOKMAKERS.join(',')}`,
  ]
  if (options?.includeLinks) params.push('includeLinks=true')
  return params.join('&')
}

// Persistent cache in localStorage
interface CacheEntry {
  data: OddsEvent[]
  timestamp: number
  remainingRequests?: number
  etag?: string
}

interface CacheStore {
  [key: string]: CacheEntry
}

function getCache(): CacheStore {
  if (typeof window === 'undefined') return {}
  try {
    const stored = localStorage.getItem(CACHE_STORAGE_KEY)
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}

function setCache(key: string, entry: CacheEntry): void {
  if (typeof window === 'undefined') return
  try {
    const cache = getCache()
    cache[key] = entry
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cache))
  } catch {
    // localStorage full or unavailable
  }
}

function getCacheEntry(key: string): CacheEntry | null {
  const cache = getCache()
  return cache[key] || null
}

function oddsCacheKey(sport: string, markets: string[]): string {
  return `${sport}-${markets.join(',')}-${ODDS_API_BOOKMAKERS.join('+')}`
}

export function getCacheAge(sport: string): number | null {
  const entry = getCacheEntry(oddsCacheKey(sport, ['h2h', 'spreads', 'totals']))
  if (!entry) return null
  return Date.now() - entry.timestamp
}

export function hasCachedData(sport: string): boolean {
  return !!getCacheEntry(oddsCacheKey(sport, ['h2h', 'spreads', 'totals']))
}

/** Last stored featured-odds payload, if any. Used to paint immediately while a refresh is in flight. */
export function peekCachedOdds(sport: string): OddsEvent[] | null {
  return getCacheEntry(oddsCacheKey(sport, ['h2h', 'spreads', 'totals']))?.data ?? null
}

function newerRemaining(
  best: { at: number; remaining: number } | null,
  entry: { timestamp?: number; remainingRequests?: number } | null | undefined,
): { at: number; remaining: number } | null {
  if (!entry || typeof entry.remainingRequests !== 'number' || !Number.isFinite(entry.remainingRequests)) return best
  const at = typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp) ? entry.timestamp : 0
  if (!best || at >= best.at) return { at, remaining: entry.remainingRequests }
  return best
}

/** Newest Odds API balance already stored on this browser. Does not call The Odds API. */
export function peekLatestRemainingRequests(): number | null {
  let best: { at: number; remaining: number } | null = null
  for (const entry of Object.values(getCache())) best = newerRemaining(best, entry)
  for (const entry of Object.values(getAltCache())) best = newerRemaining(best, entry)
  return best ? best.remaining : null
}

export interface ApiResponse<T> {
  data: T | null
  error: string | null
  remainingRequests?: number
  cached?: boolean
  /** True when the API returned 304 Not Modified (zero credits, reuse cache). */
  notModified?: boolean
}

function headerInt(response: Response, name: string): number | undefined {
  const raw = response.headers.get(name)
  if (raw == null || raw === '') return undefined
  const n = parseInt(raw, 10)
  return Number.isNaN(n) ? undefined : n
}

async function fetchJsonWithEtag<T>(
  url: string,
  cached: { data: T; etag?: string } | null
): Promise<{
  ok: boolean
  status: number
  data: T | null
  etag?: string
  remainingRequests?: number
  notModified: boolean
}> {
  const headers: Record<string, string> = {}
  if (cached?.etag) headers['If-None-Match'] = cached.etag

  const response = await fetch(url, { headers })
  const remainingRequests = headerInt(response, 'x-requests-remaining')
  const etag = response.headers.get('etag') || undefined

  if (response.status === 304 && cached) {
    return {
      ok: true,
      status: 304,
      data: cached.data,
      etag: etag || cached.etag,
      remainingRequests,
      notModified: true,
    }
  }

  if (!response.ok) {
    return { ok: false, status: response.status, data: null, remainingRequests, etag, notModified: false }
  }

  return {
    ok: true,
    status: response.status,
    data: (await response.json()) as T,
    etag,
    remainingRequests,
    notModified: false,
  }
}

export async function fetchOddsClient(
  sport: SportKey,
  markets: string[] = ['h2h', 'spreads', 'totals'],
  forceRefresh: boolean = false
): Promise<ApiResponse<OddsEvent[]>> {
  const cacheKey = oddsCacheKey(sport, markets)
  const cached = getCacheEntry(cacheKey)
  
  // Check cache first (unless force refresh)
  if (!forceRefresh) {
    if (cached) {
      return { 
        data: cached.data, 
        error: null, 
        remainingRequests: cached.remainingRequests,
        cached: true 
      }
    }
  }

  try {
    const path = `/sports/${sport}/odds/?${oddsBooksQuery(markets, { includeLinks: true })}`
    const result = await fetchWithApiKeys<OddsEvent[]>(path, cached)

    if (!result.ok || !result.data) {
      return { data: null, error: result.error, remainingRequests: result.remainingRequests }
    }

    // Sample a few links to see what The Odds API is actually returning
    if (result.data.length > 0) {
      const firstEvent = result.data[0]
      if (firstEvent.bookmakers.length > 0) {
        const firstBook = firstEvent.bookmakers[0]
        console.log('[Odds API Links Sample]', {
          event: `${firstEvent.away_team} @ ${firstEvent.home_team}`,
          bookmaker: firstBook.title,
          bookmakerLink: firstBook.link,
          sampleMarket: firstBook.markets[0]?.key,
          marketLink: firstBook.markets[0]?.link,
          sampleOutcome: firstBook.markets[0]?.outcomes[0]?.name,
          outcomeLink: firstBook.markets[0]?.outcomes[0]?.link,
        })
      }
    }

    const data = result.notModified ? result.data : withExchangeTakerPricesList(result.data)

    setCache(cacheKey, {
      data,
      timestamp: Date.now(),
      remainingRequests: result.remainingRequests,
      etag: result.etag,
    })

    return {
      data,
      error: null,
      remainingRequests: result.remainingRequests,
      cached: false,
      notModified: result.notModified,
    }
  } catch (error) {
    return { data: null, error: 'Network request failed. Check your connection and try again.' }
  }
}

interface ScoresCacheEntry {
  data: ScoreEvent[]
  timestamp: number
  etag?: string
}

interface ScoresCacheStore {
  [key: string]: ScoresCacheEntry
}

function getScoresCache(): ScoresCacheStore {
  if (typeof window === 'undefined') return {}
  try {
    const stored = localStorage.getItem(SCORES_CACHE_STORAGE_KEY)
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}

function setScoresCache(key: string, entry: ScoresCacheEntry): void {
  if (typeof window === 'undefined') return
  try {
    const cache = getScoresCache()
    cache[key] = entry
    localStorage.setItem(SCORES_CACHE_STORAGE_KEY, JSON.stringify(cache))
  } catch {
    // localStorage full or unavailable
  }
}

export interface CachedScoresSnapshot {
  sport: string
  timestamp: number
  scores: ScoreEvent[]
}

export interface CachedOddsSnapshot {
  sport: string
  timestamp: number
  events: OddsEvent[]
}

/**
 * Scores already stored for every sport. Ignores the short live TTL so a ticker
 * can keep showing the last saved numbers. Does not call The Odds API.
 */
export function peekCachedScores(): CachedScoresSnapshot[] {
  const snapshots: CachedScoresSnapshot[] = []
  for (const [sport, entry] of Object.entries(getScoresCache())) {
    if (!entry || !Array.isArray(entry.data)) continue
    const timestamp = typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp) ? entry.timestamp : 0
    snapshots.push({ sport, timestamp, scores: entry.data })
  }
  return snapshots
}

/** Featured odds already stored for every board sport. Does not call The Odds API. */
export function peekCachedOddsSports(): CachedOddsSnapshot[] {
  const snapshots: CachedOddsSnapshot[] = []
  for (const sport of SPORTS) {
    const entry = getCacheEntry(oddsCacheKey(sport.key, ['h2h', 'spreads', 'totals']))
    if (!entry || !Array.isArray(entry.data)) continue
    const timestamp = typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp) ? entry.timestamp : 0
    snapshots.push({ sport: sport.key, timestamp, events: entry.data })
  }
  return snapshots
}

/**
 * Live/recent scores for a sport. Uses The Odds API `/scores` endpoint, which
 * returns in-progress and completed games from the last `daysFrom` days.
 * Cached briefly since scores are only refreshed on demand (no polling).
 */
export async function fetchScoresClient(
  sport: SportKey,
  forceRefresh: boolean = false
): Promise<ApiResponse<ScoreEvent[]>> {
  const cacheKey = sport

  if (!forceRefresh) {
    const cached = getScoresCache()[cacheKey]
    if (cached && Date.now() - cached.timestamp < SCORES_CACHE_TTL_MS) {
      return { data: cached.data, error: null, cached: true }
    }
  }

  try {
    const cached = getScoresCache()[cacheKey] || null
    const result = await fetchWithApiKeys<ScoreEvent[]>(`/sports/${sport}/scores/?daysFrom=2`, cached)

    if (!result.ok || !result.data) {
      return { data: null, error: result.error, remainingRequests: result.remainingRequests }
    }

    setScoresCache(cacheKey, { data: result.data, timestamp: Date.now(), etag: result.etag })

    return {
      data: result.data,
      error: null,
      remainingRequests: result.remainingRequests,
      cached: false,
      notModified: result.notModified,
    }
  } catch (error) {
    return { data: null, error: 'Network request failed. Check your connection and try again.' }
  }
}

const BATCH_STOP_ERRORS = new Set([
  'API rate limit exceeded',
  'Invalid API key',
  'Odds are unavailable right now.',
])

export interface BoardSportRefresh {
  key: SportKey
  title: string
  status: 'cached' | 'empty' | 'failed'
  error?: string
  events?: OddsEvent[]
  scores?: ScoreEvent[]
}

export interface BoardRefreshResult {
  sports: BoardSportRefresh[]
  stoppedEarly: boolean
  stopReason?: string
  remainingRequests?: number
}

/**
 * Pull featured odds and scores for every sport on the board, one sport at a time.
 * Each sport is written to the same cache a single refresh uses. Returned events feed
 * the Line Shop all-sports list. Alt lines stay on the single-sport refresh.
 */
export async function refreshAllBoardSports(
  onSport?: (title: string, index: number, total: number) => void,
  shouldStop?: () => boolean
): Promise<BoardRefreshResult> {
  const sports: BoardSportRefresh[] = []
  let remainingRequests: number | undefined
  const total = SPORTS.length

  for (let i = 0; i < SPORTS.length; i++) {
    if (shouldStop?.()) {
      return { sports, stoppedEarly: true, stopReason: 'Refresh cancelled.', remainingRequests }
    }
    const sport = SPORTS[i]
    onSport?.(sport.title, i + 1, total)

    const odds = await fetchOddsClient(sport.key, ['h2h', 'spreads', 'totals'], true)
    if (odds.remainingRequests !== undefined) remainingRequests = odds.remainingRequests
    if (odds.error && BATCH_STOP_ERRORS.has(odds.error)) {
      sports.push({ key: sport.key, title: sport.title, status: 'failed', error: odds.error })
      return { sports, stoppedEarly: true, stopReason: odds.error, remainingRequests }
    }
    if (odds.error || !odds.data) {
      sports.push({ key: sport.key, title: sport.title, status: 'failed', error: odds.error || 'No odds returned' })
      if (remainingRequests === 0) {
        return { sports, stoppedEarly: true, stopReason: 'API rate limit exceeded', remainingRequests }
      }
      continue
    }

    const scores = await fetchScoresClient(sport.key, true)
    if (scores.remainingRequests !== undefined) remainingRequests = scores.remainingRequests
    if (scores.error && BATCH_STOP_ERRORS.has(scores.error)) {
      sports.push({
        key: sport.key,
        title: sport.title,
        status: odds.data.length > 0 ? 'cached' : 'empty',
        error: scores.error,
        events: odds.data,
        ...(scores.data ? { scores: scores.data } : {}),
      })
      return { sports, stoppedEarly: true, stopReason: scores.error, remainingRequests }
    }

    sports.push({
      key: sport.key,
      title: sport.title,
      status: odds.data.length > 0 ? 'cached' : 'empty',
      events: odds.data,
      ...(scores.data ? { scores: scores.data } : {}),
    })
    if (remainingRequests === 0) {
      return { sports, stoppedEarly: true, stopReason: 'API rate limit exceeded', remainingRequests }
    }
  }

  return { sports, stoppedEarly: false, remainingRequests }
}

export async function fetchSports(): Promise<ApiResponse<{ key: string; title: string; active: boolean }[]>> {
  try {
    const result = await fetchWithApiKeys<{ key: string; title: string; active: boolean }[]>('/sports/', null)
    if (!result.ok || !result.data) {
      return { data: null, error: result.error, remainingRequests: result.remainingRequests }
    }
    return { data: result.data, error: null, remainingRequests: result.remainingRequests }
  } catch (error) {
    return { data: null, error: 'Network request failed. Check your connection and try again.' }
  }
}

export async function fetchPlayerProps(
  sport: SportKey,
  eventId: string,
  markets: string[] = ['player_points', 'player_rebounds', 'player_assists']
): Promise<ApiResponse<OddsEvent>> {
  try {
    const path = `/sports/${sport}/events/${eventId}/odds/?${oddsBooksQuery(markets)}`
    const result = await fetchWithApiKeys<OddsEvent>(path, null)
    if (!result.ok || !result.data) {
      return { data: null, error: result.error, remainingRequests: result.remainingRequests }
    }
    const data = result.notModified ? result.data : withExchangeTakerPrices(result.data)
    return { data, error: null, remainingRequests: result.remainingRequests }
  } catch (error) {
    return { data: null, error: 'Network request failed. Check your connection and try again.' }
  }
}

export function getIncludeAltLines(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return localStorage.getItem(INCLUDE_ALT_LINES_KEY) === '1'
  } catch {
    return false
  }
}

export function setIncludeAltLines(on: boolean): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(INCLUDE_ALT_LINES_KEY, on ? '1' : '0')
  } catch {
    // The current page can still use the preference without persisting it.
  }
}

interface AltCacheEntry {
  data: OddsEvent
  timestamp: number
  remainingRequests?: number
  etag?: string
}

function getAltCache(): Record<string, AltCacheEntry> {
  if (typeof window === 'undefined') return {}
  try {
    const stored = localStorage.getItem(ALT_CACHE_STORAGE_KEY)
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}

function setAltCacheEntry(key: string, entry: AltCacheEntry): void {
  if (typeof window === 'undefined') return
  try {
    const cache = getAltCache()
    cache[key] = entry
    localStorage.setItem(ALT_CACHE_STORAGE_KEY, JSON.stringify(cache))
  } catch {
    // localStorage full or unavailable
  }
}

function altCacheKey(sport: string, eventId: string): string {
  return `${sport}-${eventId}-alt-${ODDS_API_BOOKMAKERS.join('+')}`
}

function cachedAltEntries(sport: string): AltCacheEntry[] {
  const suffix = `-alt-${ODDS_API_BOOKMAKERS.join('+')}`
  return Object.entries(getAltCache())
    .filter(([key]) => key.startsWith(`${sport}-`) && key.endsWith(suffix))
    .map(([, entry]) => entry)
}

/** Featured odds with any cached alternate lines merged in. Reads the cache only. */
export function peekCachedBoard(sport: string): OddsEvent[] | null {
  const events = peekCachedOdds(sport)
  if (!events) return null
  const alts = new Map(cachedAltEntries(sport).map(entry => [entry.data.id, entry.data]))
  return events.map(event => {
    const alt = alts.get(event.id)
    return alt ? mergeEventMarkets(event, alt) : event
  })
}

/** Every cached snapshot for a sport with the time it was fetched. Reads the cache only. */
export function cachedOddsSnapshots(sport: string): { sportKey: string; timestamp: number; events: OddsEvent[] }[] {
  const snapshots: { sportKey: string; timestamp: number; events: OddsEvent[] }[] = []
  const main = getCacheEntry(oddsCacheKey(sport, ['h2h', 'spreads', 'totals']))
  if (main) snapshots.push({ sportKey: sport, timestamp: main.timestamp, events: main.data })
  for (const entry of cachedAltEntries(sport)) {
    snapshots.push({ sportKey: sport, timestamp: entry.timestamp, events: [entry.data] })
  }
  return snapshots
}

export function mergeEventMarkets(base: OddsEvent, extra: OddsEvent): OddsEvent {
  const books = new Map(
    base.bookmakers.map(b => [b.key, { ...b, markets: [...b.markets] }])
  )

  for (const book of extra.bookmakers) {
    const existing = books.get(book.key)
    if (!existing) {
      books.set(book.key, { ...book, markets: [...(book.markets || [])] })
      continue
    }
    for (const market of book.markets || []) {
      const idx = existing.markets.findIndex(m => m.key === market.key)
      if (idx >= 0) existing.markets[idx] = market
      else existing.markets.push(market)
    }
  }

  return { ...base, bookmakers: Array.from(books.values()) }
}

function pickEventsForAltFetch(events: OddsEvent[], scores?: ScoreEvent[]): OddsEvent[] {
  return rankEventsForAltFetch(events, ALT_EVENT_CAP, scores)
}

async function fetchEventAltLines(
  sport: SportKey,
  eventId: string,
  forceRefresh: boolean
): Promise<ApiResponse<OddsEvent>> {
  const key = altCacheKey(sport, eventId)

  if (!forceRefresh) {
    const cached = getAltCache()[key]
    if (cached) {
      return {
        data: cached.data,
        error: null,
        remainingRequests: cached.remainingRequests,
        cached: true,
      }
    }
    // Don't spend credits unless the user explicitly refreshes.
    return { data: null, error: null }
  }

  try {
    const path = `/sports/${sport}/events/${eventId}/odds/?${oddsBooksQuery(ALT_LINE_MARKETS)}`
    const cached = getAltCache()[key] || null
    const result = await fetchWithApiKeys<OddsEvent>(path, cached)

    if (!result.ok || !result.data) {
      return { data: null, error: result.error, remainingRequests: result.remainingRequests }
    }

    const data = result.notModified ? result.data : withExchangeTakerPrices(result.data)
    setAltCacheEntry(key, {
      data,
      timestamp: Date.now(),
      remainingRequests: result.remainingRequests,
      etag: result.etag,
    })
    return {
      data,
      error: null,
      remainingRequests: result.remainingRequests,
      cached: false,
      notModified: result.notModified,
    }
  } catch (error) {
    return { data: null, error: 'Network request failed. Check your connection and try again.' }
  }
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0

  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker())
  await Promise.all(workers)
  return results
}

export interface AltLinesAttachResult {
  events: OddsEvent[]
  remainingRequests?: number
  altGames: number
  altFetched: number
  altCached: number
}

/**
 * Fetches alternate_spreads / alternate_totals per upcoming or live event (Odds API
 * non-featured markets) and merges them onto the featured-odds events. Uses its own
 * localStorage cache.
 */
export async function attachAltLines(
  sport: SportKey,
  events: OddsEvent[],
  forceRefresh: boolean = false,
  scores?: ScoreEvent[]
): Promise<AltLinesAttachResult> {
  const targets = pickEventsForAltFetch(events, scores)
  if (targets.length === 0) {
    return { events, altGames: 0, altFetched: 0, altCached: 0 }
  }

  let remainingRequests: number | undefined
  let altFetched = 0
  let altCached = 0
  const mergedById = new Map(events.map(e => [e.id, e]))

  const results = await mapPool(targets, 4, async event => {
    const result = await fetchEventAltLines(sport, event.id, forceRefresh)
    return { event, result }
  })

  for (const { event, result } of results) {
    if (result.remainingRequests !== undefined) remainingRequests = result.remainingRequests
    if (!result.data) continue
    if (result.cached) altCached++
    else altFetched++
    const current = mergedById.get(event.id) || event
    mergedById.set(event.id, mergeEventMarkets(current, result.data))
  }

  const merged = pruneDistantAltOutcomes(events.map(e => mergedById.get(e.id) || e))

  return {
    events: merged,
    remainingRequests,
    altGames: altFetched + altCached,
    altFetched,
    altCached,
  }
}
