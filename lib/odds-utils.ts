import { OddsEvent, ScoreEvent, LineDiscrepancy, EVBet, ArbitrageOpportunity, ArbitrageLeg, Outcome, Market, Bookmaker, SPORTSBOOKS } from './types'

/** Positive EV and Arbitrage shop these books. Line Shop also shops Pinnacle. */
const COLORADO_BOOK_KEYS = SPORTSBOOKS.map(book => book.key)
const PINNACLE_BOOK_KEY = 'pinnacle'

/** If the book's market is updated much later than Pinnacle, no-vig fair odds are a stale reference. */
const STALE_PINNACLE_VS_BOOK_MS = 25 * 60 * 1000
/** Pinnacle timestamps this far in the future are treated as unusable clock skew. */
const FUTURE_PINNACLE_GRACE_MS = 60 * 1000

export type MarketKind = 'h2h' | 'spreads' | 'totals'

const MARKET_KINDS: MarketKind[] = ['h2h', 'spreads', 'totals']

export function marketKind(key: string): MarketKind | null {
  if (key === 'h2h') return 'h2h'
  if (key === 'spreads' || key === 'alternate_spreads') return 'spreads'
  if (key === 'totals' || key === 'alternate_totals') return 'totals'
  return null
}

export function isAlternateMarket(key: string): boolean {
  return key === 'alternate_spreads' || key === 'alternate_totals'
}

/** Drop alternate_spreads / alternate_totals so the rest of the pipeline sees main lines only. */
export function stripAltMarkets(events: OddsEvent[]): OddsEvent[] {
  return events.map(event => ({
    ...event,
    bookmakers: event.bookmakers.map(book => ({
      ...book,
      markets: book.markets.filter(m => !isAlternateMarket(m.key)),
    })),
  }))
}

/** Keep alt spreads/totals within this many points of a featured (main) number. */
export const ALT_SPREAD_BAND = 5
export const ALT_TOTAL_BAND = 8

function featuredPoints(event: OddsEvent, kind: MarketKind): number[] {
  const points: number[] = []
  for (const book of event.bookmakers) {
    for (const market of book.markets) {
      if (marketKind(market.key) !== kind || isAlternateMarket(market.key)) continue
      for (const outcome of market.outcomes) {
        if (outcome.point !== undefined) points.push(outcome.point)
      }
    }
  }
  return points
}

function nearFeatured(point: number, featured: number[], band: number): boolean {
  if (featured.length === 0) return true
  return featured.some(f => Math.abs(point - f) <= band)
}

/** Drop far-away alt numbers (e.g. +18.5) that explode tables and rarely beat closer +EV. */
export function pruneDistantAltOutcomes(events: OddsEvent[]): OddsEvent[] {
  return events.map(event => {
    const spreadPts = featuredPoints(event, 'spreads')
    const totalPts = featuredPoints(event, 'totals')

    return {
      ...event,
      bookmakers: event.bookmakers.map(book => ({
        ...book,
        markets: book.markets.map(market => {
          if (market.key === 'alternate_spreads') {
            return {
              ...market,
              outcomes: market.outcomes.filter(
                o => o.point === undefined || nearFeatured(o.point, spreadPts, ALT_SPREAD_BAND)
              ),
            }
          }
          if (market.key === 'alternate_totals') {
            return {
              ...market,
              outcomes: market.outcomes.filter(
                o => o.point === undefined || nearFeatured(o.point, totalPts, ALT_TOTAL_BAND)
              ),
            }
          }
          return market
        }),
      })),
    }
  })
}

/**
 * If a game has already started and scores have not marked it completed, keep it
 * this long (covers live games, delayed score feeds, and extra innings).
 */
export const STARTED_GAME_GRACE_MS = 8 * 60 * 60 * 1000

/** Team-name fallback only when commence times are this close (avoids yesterday's FINAL). */
const SCORE_TEAM_FALLBACK_MS = 90 * 60 * 1000

export function findMatchingScore(
  event: Pick<OddsEvent, 'id' | 'home_team' | 'away_team' | 'commence_time'>,
  scores: ScoreEvent[] | undefined
): ScoreEvent | undefined {
  if (!scores || scores.length === 0) return undefined
  const byId = scores.find(s => s.id === event.id)
  if (byId) return byId

  const sameTeams = scores.filter(
    s => s.home_team === event.home_team && s.away_team === event.away_team
  )
  if (sameTeams.length === 0) return undefined

  const eventStart = Date.parse(event.commence_time)
  if (Number.isNaN(eventStart)) {
    return sameTeams.length === 1 ? sameTeams[0] : undefined
  }

  let best: ScoreEvent | undefined
  let bestDelta = Infinity
  for (const s of sameTeams) {
    const start = Date.parse(s.commence_time)
    if (Number.isNaN(start)) continue
    const delta = Math.abs(start - eventStart)
    if (delta < bestDelta) {
      bestDelta = delta
      best = s
    }
  }
  return best && bestDelta <= SCORE_TEAM_FALLBACK_MS ? best : undefined
}

export type GameDisplayStatus = 'upcoming' | 'live' | 'final'

/**
 * The odds feed does not include finished games, so a commence time in the past
 * means the game is in play. That stays true when the scores feed has not posted
 * a number yet, or the team names on the score lines do not match the odds names.
 * A score marked completed is FINAL.
 */
export function gameDisplayStatus(
  commenceTime: string | undefined,
  score: Pick<ScoreEvent, 'completed' | 'scores'> | undefined,
  now: number = Date.now()
): GameDisplayStatus {
  if (score?.completed) return 'final'
  if (score?.scores && score.scores.length > 0) return 'live'
  const start = commenceTime ? Date.parse(commenceTime) : NaN
  if (!Number.isNaN(start) && start <= now) return 'live'
  return 'upcoming'
}

function normalizeTeamName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Score string for a team. Accepts the odds name or the score feed's own name. */
export function teamScoreValue(
  entries: ScoreEvent['scores'] | undefined,
  ...names: Array<string | undefined>
): string | undefined {
  if (!entries || entries.length === 0) return undefined
  const targets = new Set(
    names.filter((name): name is string => !!name && name.trim().length > 0).map(normalizeTeamName)
  )
  if (targets.size === 0) return undefined
  return entries.find(entry => targets.has(normalizeTeamName(entry.name)))?.score
}

/** Upcoming tip-offs, in-progress games, and recently started games without a FINAL score. */
export function isUpcomingOrLive(
  event: Pick<OddsEvent, 'id' | 'home_team' | 'away_team' | 'commence_time'>,
  scores?: ScoreEvent[],
  now: number = Date.now()
): boolean {
  const score = findMatchingScore(event, scores)
  if (score?.completed) return false

  const start = Date.parse(event.commence_time)
  if (Number.isNaN(start)) return true
  if (start > now) return true
  if (score && !score.completed) return true
  return now - start < STARTED_GAME_GRACE_MS
}

export function filterUpcomingOrLiveEvents(
  events: OddsEvent[],
  scores?: ScoreEvent[],
  now: number = Date.now()
): OddsEvent[] {
  return events.filter(event => isUpcomingOrLive(event, scores, now))
}

/**
 * Prefer games that already show the most +EV on the main line, then sooner tip-off.
 * Used to decide which events get the expensive per-game alt-line fetch.
 */
export function rankEventsForAltFetch(
  events: OddsEvent[],
  cap: number,
  scores?: ScoreEvent[],
  now: number = Date.now()
): OddsEvent[] {
  const pool = filterUpcomingOrLiveEvents(events, scores, now)
  if (pool.length === 0 || cap <= 0) return []

  const bestEv = new Map<string, number>()
  for (const e of pool) bestEv.set(e.id, 0)
  for (const bet of findEVBets(pool, 0)) {
    bestEv.set(bet.eventId, Math.max(bestEv.get(bet.eventId) ?? 0, bet.evPercent))
  }

  return [...pool]
    .sort((a, b) => {
      const evDelta = (bestEv.get(b.id) ?? 0) - (bestEv.get(a.id) ?? 0)
      if (evDelta !== 0) return evDelta
      return new Date(a.commence_time).getTime() - new Date(b.commence_time).getTime()
    })
    .slice(0, cap)
}

export function marketKindLabel(kind: MarketKind): string {
  if (kind === 'h2h') return 'Moneyline'
  if (kind === 'spreads') return 'Spread'
  return 'Total'
}

function formatSelectionLabel(name: string, point: number | undefined, kind: MarketKind): string {
  if (point === undefined) return name
  if (kind === 'spreads') return `${name} ${point > 0 ? '+' : ''}${point}`
  return `${name} ${point}`
}

export function outcomeKey(name: string, point?: number): string {
  return point !== undefined ? `${name}|${point}` : name
}

export interface QuotedLine {
  name: string
  price: number
  point?: number
  link?: string
  lastUpdate: string
  isAlt: boolean
  sourceMarketKey: string
}

/**
 * Flatten a book's featured + alternate markets of the same kind, preferring the main
 * line when the same number is quoted in both.
 */
export function collectQuotedLines(bookmaker: Bookmaker, kind: MarketKind): QuotedLine[] {
  const byKey = new Map<string, QuotedLine>()

  for (const market of bookmaker.markets) {
    if (marketKind(market.key) !== kind) continue
    const isAlt = isAlternateMarket(market.key)

    for (const outcome of market.outcomes) {
      const key = outcomeKey(outcome.name, outcome.point)
      const existing = byKey.get(key)
      if (existing && !existing.isAlt) continue
      if (existing && isAlt) continue

      byKey.set(key, {
        name: outcome.name,
        price: outcome.price,
        point: outcome.point,
        link: getDeepestBookmakerLink(outcome, market, bookmaker),
        lastUpdate: market.last_update || bookmaker.last_update || '',
        isAlt,
        sourceMarketKey: market.key,
      })
    }
  }

  return Array.from(byKey.values())
}

function featuredOutcomeKeys(event: OddsEvent, kind: MarketKind): Set<string> {
  const keys = new Set<string>()
  for (const bookmaker of event.bookmakers) {
    for (const line of collectQuotedLines(bookmaker, kind)) {
      if (!line.isAlt) keys.add(outcomeKey(line.name, line.point))
    }
  }
  return keys
}

/**
 * True counterparty for two-way no-vig (not "other index" — alt lines can reorder outcomes).
 */
export function getOpposingOutcomeForNoVig(
  marketKey: string,
  outcomes: Outcome[],
  outcome: Outcome
): Outcome | undefined {
  const kind = marketKind(marketKey)
  if (kind === 'h2h') {
    const others = outcomes.filter(o => o.name !== outcome.name)
    return others.length === 1 ? others[0] : undefined
  }
  if (kind === 'totals') {
    if (outcome.point === undefined) return undefined
    return outcomes.find(
      o =>
        o !== outcome &&
        o.point === outcome.point &&
        o.name !== outcome.name &&
        (o.name === 'Over' || o.name === 'Under')
    )
  }
  if (kind === 'spreads') {
    if (outcome.point === undefined) return undefined
    const p = outcome.point
    return outcomes.find(
      o =>
        o !== outcome &&
        o.point !== undefined &&
        o.name !== outcome.name &&
        Math.abs(o.point + p) < 0.001
    )
  }
  return undefined
}

function getOpposingQuotedLine(
  kind: MarketKind,
  lines: QuotedLine[],
  line: QuotedLine
): QuotedLine | undefined {
  if (kind === 'h2h') {
    const others = lines.filter(o => o.name !== line.name)
    return others.length === 1 ? others[0] : undefined
  }
  if (kind === 'totals') {
    if (line.point === undefined) return undefined
    return lines.find(
      o =>
        o !== line &&
        o.point === line.point &&
        o.name !== line.name &&
        (o.name === 'Over' || o.name === 'Under')
    )
  }
  if (kind === 'spreads') {
    if (line.point === undefined) return undefined
    const p = line.point
    return lines.find(
      o =>
        o !== line &&
        o.point !== undefined &&
        o.name !== line.name &&
        Math.abs(o.point + p) < 0.001
    )
  }
  return undefined
}

/** Odds API timestamps are UTC. Datetimes with no offset still mean UTC, not the browser's zone. */
export function parseOddsTimestamp(value: string | number | null | undefined): Date | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value
    const d = new Date(ms)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const raw = String(value).trim()
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw)
    if (!Number.isFinite(n)) return null
    const ms = n < 1e12 ? n * 1000 : n
    const d = new Date(ms)
    return Number.isNaN(d.getTime()) ? null : d
  }
  let iso = raw
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(iso)) {
    iso = `${iso}Z`
  }
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatOddsTimestamp(value: string | number | Date | null | undefined): string | null {
  const d = value instanceof Date ? value : parseOddsTimestamp(value)
  if (!d) return null
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  })
}

function isUnusablePinnacle(
  pinnacleIso: string,
  bookMarketIso: string,
  commenceTime: string,
  now: number = Date.now()
): boolean {
  const pin = parseOddsTimestamp(pinnacleIso)?.getTime()
  if (pin == null) return false
  const book = parseOddsTimestamp(bookMarketIso)?.getTime()
  const start = parseOddsTimestamp(commenceTime)?.getTime()

  if (pin > now + FUTURE_PINNACLE_GRACE_MS) return true
  if (book != null && book - pin > STALE_PINNACLE_VS_BOOK_MS) return true
  if (start != null && start < now - 2 * 60 * 1000 && pin < start) return true
  return false
}

/** Odds API: outcome → market → bookmaker event page (see includeLinks). */
function getDeepestBookmakerLink(
  outcome: Outcome,
  market: Market,
  bookmaker: Bookmaker
): string | undefined {
  const pick = (s: string | undefined) => {
    const t = s?.trim()
    return t && /^https?:\/\//i.test(t) ? t : undefined
  }
  return pick(outcome.link) ?? pick(market.link) ?? pick(bookmaker.link)
}

export function americanToDecimal(american: number): number {
  if (american > 0) {
    return (american / 100) + 1
  }
  return (100 / Math.abs(american)) + 1
}

export function decimalToAmerican(decimal: number): number {
  if (decimal >= 2) {
    return Math.round((decimal - 1) * 100)
  }
  return Math.round(-100 / (decimal - 1))
}

export function impliedProbability(american: number): number {
  if (american > 0) {
    return 100 / (american + 100)
  }
  return Math.abs(american) / (Math.abs(american) + 100)
}

export function calculateNoVigFromPair(odds1: number, odds2: number): [number, number] {
  const imp1 = impliedProbability(odds1)
  const imp2 = impliedProbability(odds2)
  const total = imp1 + imp2
  return [imp1 / total, imp2 / total]
}

export function calculateEV(odds: number, trueProbability: number): number {
  const decimalOdds = americanToDecimal(odds)
  return (trueProbability * (decimalOdds - 1)) - (1 - trueProbability)
}

export function calculateKellyCriterion(odds: number, trueProbability: number): number {
  const decimalOdds = americanToDecimal(odds)
  const kelly = (trueProbability * decimalOdds - 1) / (decimalOdds - 1)
  return Math.max(0, kelly)
}

export function formatOdds(american: number): string {
  return american > 0 ? `+${american}` : `${american}`
}

/** Open ends of the Line Shop best-odds slider. A thumb parked here does not filter that side. */
export const LINE_SHOP_ODDS_FLOOR = -500
export const LINE_SHOP_ODDS_CEILING = 500

/** Best price passes the slider. Thumbs at the floor or ceiling leave that side open, so prices beyond the track still show. */
export function bestOddsInSliderRange(
  odds: number,
  minimum: number,
  maximum: number,
  floor = LINE_SHOP_ODDS_FLOOR,
  ceiling = LINE_SHOP_ODDS_CEILING
): boolean {
  if (minimum > floor && odds < minimum) return false
  if (maximum < ceiling && odds > maximum) return false
  return true
}

export function oddsSliderLabel(
  minimum: number,
  maximum: number,
  floor = LINE_SHOP_ODDS_FLOOR,
  ceiling = LINE_SHOP_ODDS_CEILING
): string {
  const openLow = minimum <= floor
  const openHigh = maximum >= ceiling
  if (openLow && openHigh) return 'Any best odds'
  if (openLow) return `Best odds ${formatOdds(maximum)} or shorter`
  if (openHigh) return `Best odds ${formatOdds(minimum)} or better`
  return `Best odds ${formatOdds(minimum)} to ${formatOdds(maximum)}`
}

function isColoradoBook(bookKey: string): boolean {
  return COLORADO_BOOK_KEYS.includes(bookKey.toLowerCase())
}

/** Line Shop compares the board books and Pinnacle. +EV and arbitrage keep Pinnacle as the benchmark only. */
function isLineShopBook(bookKey: string): boolean {
  const key = bookKey.toLowerCase()
  return key === PINNACLE_BOOK_KEY || isColoradoBook(key)
}

/** How actionable the shop looks: more books + larger price gap → higher score (0–100). */
export function computeLineShopConfidence(bookCount: number, spread: number): number {
  const coverage = Math.min(60, 22 + Math.max(0, bookCount - 2) * 9.5)
  const edgeBoost = Math.min(40, Math.max(0, spread - 5) * 1.6)
  return Math.round(Math.min(100, coverage + edgeBoost))
}

/** +EV signal strength vs Pinnacle no-vig (0–100): larger EV% and Kelly fraction → higher score. */
export function computeEVConfidence(evPercent: number, kellyCriterion: number): number {
  const edgeScore = Math.min(58, 24 + evPercent * 2.4)
  const kellyScore = Math.min(42, kellyCriterion * 85)
  return Math.round(Math.min(100, edgeScore + kellyScore))
}

/**
 * Equal-weight no-vig probability from every cached book that quotes both sides.
 * Pinnacle stays out so this can sit next to the Pinnacle fair tile.
 */
function blendFairByKey(event: OddsEvent, kind: MarketKind): Map<string, number> {
  const samples = new Map<string, number[]>()
  for (const bookmaker of event.bookmakers) {
    if (!isColoradoBook(bookmaker.key)) continue
    const lines = collectQuotedLines(bookmaker, kind)
    for (const line of lines) {
      const opposing = getOpposingQuotedLine(kind, lines, line)
      if (!opposing) continue
      const key = outcomeKey(line.name, line.point)
      const bucket = samples.get(key) ?? []
      bucket.push(calculateNoVigFromPair(line.price, opposing.price)[0])
      samples.set(key, bucket)
    }
  }
  const fair = new Map<string, number>()
  for (const [key, probs] of Array.from(samples)) {
    if (probs.length < 2) continue
    const mean = probs.reduce((sum, value) => sum + value, 0) / probs.length
    if (mean > 0 && mean < 1) fair.set(key, mean)
  }
  return fair
}

export interface FairBeat {
  eventId: string
  awayTeam: string
  homeTeam: string
  commenceTime: string
  market: string
  selection: string
  odds: number
  book: string
  link?: string
  fairOdds: number
  /** Cents of implied probability versus Pinnacle with the vig removed. */
  edgeCents: number
  point?: number
}

export function formatEdgeCents(cents: number): string {
  return `${cents.toFixed(1)}¢`
}

/** The same-number price with the most cents versus Pinnacle no-vig. Pinnacle is never the bet. */
export function findBestFairBeat(events: OddsEvent[]): FairBeat | null {
  let best: FairBeat | null = null
  for (const event of events) {
    const pinnacle = event.bookmakers.find(book => book.key.toLowerCase() === PINNACLE_BOOK_KEY)
    if (!pinnacle) continue
    for (const kind of MARKET_KINDS) {
      const pinnacleLines = collectQuotedLines(pinnacle, kind)
      for (const bookmaker of event.bookmakers) {
        if (!isColoradoBook(bookmaker.key)) continue
        for (const line of collectQuotedLines(bookmaker, kind)) {
          const key = outcomeKey(line.name, line.point)
          const pin = pinnacleLines.find(item => outcomeKey(item.name, item.point) === key)
          if (!pin) continue
          const opposing = getOpposingQuotedLine(kind, pinnacleLines, pin)
          if (!opposing) continue
          if (
            pin.lastUpdate &&
            line.lastUpdate &&
            isUnusablePinnacle(pin.lastUpdate, line.lastUpdate, event.commence_time)
          ) continue
          const fairProb = calculateNoVigFromPair(pin.price, opposing.price)[0]
          const edgeCents = (fairProb - impliedProbability(line.price)) * 100
          if (!(edgeCents > 0)) continue
          const candidate: FairBeat = {
            eventId: event.id,
            awayTeam: event.away_team,
            homeTeam: event.home_team,
            commenceTime: event.commence_time,
            market: marketKindLabel(kind),
            selection: formatSelectionLabel(line.name, line.point, kind),
            odds: line.price,
            book: bookmaker.title,
            ...(line.link ? { link: line.link } : {}),
            fairOdds: decimalToAmerican(1 / fairProb),
            edgeCents,
            ...(line.point !== undefined ? { point: line.point } : {}),
          }
          if (
            !best ||
            edgeCents > best.edgeCents ||
            (edgeCents === best.edgeCents && (
              line.price > best.odds ||
              (line.price === best.odds && bookmaker.title.localeCompare(best.book) < 0)
            ))
          ) {
            best = candidate
          }
        }
      }
    }
  }
  return best
}

export function findLineDiscrepancies(events: OddsEvent[]): LineDiscrepancy[] {
  const discrepancies: LineDiscrepancy[] = []

  events.forEach(event => {
    MARKET_KINDS.forEach(kind => {
      const featuredKeys = featuredOutcomeKeys(event, kind)
      const pinnacle = event.bookmakers.find(b => b.key.toLowerCase() === 'pinnacle')
      const pinnacleLines = pinnacle ? collectQuotedLines(pinnacle, kind) : []
      const blendFair = blendFairByKey(event, kind)
      const bookOddsMap: Map<
        string,
        { book: string; bookKey: string; odds: number; point?: number; link?: string }[]
      > = new Map()

      event.bookmakers.forEach(bookmaker => {
        if (!isLineShopBook(bookmaker.key)) return

        collectQuotedLines(bookmaker, kind).forEach(line => {
          const key = outcomeKey(line.name, line.point)
          if (!bookOddsMap.has(key)) bookOddsMap.set(key, [])
          bookOddsMap.get(key)!.push({
            book: bookmaker.title,
            bookKey: bookmaker.key,
            odds: line.price,
            point: line.point,
            link: line.link,
          })
        })
      })

      bookOddsMap.forEach((bookOdds, betKey) => {
        if (bookOdds.length < 2) return

        const sorted = [...bookOdds].sort((a, b) => b.odds - a.odds)
        const best = sorted[0]
        const worst = sorted[sorted.length - 1]
        const spread = best.odds - worst.odds

        if (spread >= 5) {
          const [betType] = betKey.split('|')
          const pinnacleLine = pinnacleLines.find(line => outcomeKey(line.name, line.point) === betKey)
          const opposing = pinnacleLine
            ? getOpposingQuotedLine(kind, pinnacleLines, pinnacleLine)
            : undefined
          const fairOdds = pinnacleLine && opposing
            ? decimalToAmerican(1 / calculateNoVigFromPair(pinnacleLine.price, opposing.price)[0])
            : undefined
          const blendProb = blendFair.get(betKey)
          const blendFairOdds = blendProb !== undefined ? decimalToAmerican(1 / blendProb) : undefined
          discrepancies.push({
            eventId: event.id,
            homeTeam: event.home_team,
            awayTeam: event.away_team,
            market: marketKindLabel(kind),
            betType: formatSelectionLabel(betType, best.point, kind),
            bestOdds: best.odds,
            bestBook: best.book,
            worstOdds: worst.odds,
            worstBook: worst.book,
            spread,
            confidenceScore: computeLineShopConfidence(bookOdds.length, spread),
            commenceTime: event.commence_time,
            allBookOdds: bookOdds,
            bestDeepLink: best.link,
            worstDeepLink: worst.link,
            isAltLine: !featuredKeys.has(betKey),
            ...(fairOdds !== undefined ? { fairOdds } : {}),
            ...(blendFairOdds !== undefined ? { blendFairOdds } : {}),
            sportKey: event.sport_key,
            kind,
            selectionName: betType,
            ...(best.point !== undefined ? { point: best.point } : {}),
          })
        }
      })
    })
  })

  return discrepancies.sort((a, b) => b.spread - a.spread)
}

/** Line Shop rows for several sports, each tagged with the board's sport name. */
export function lineShopRowsForSports(
  groups: { title: string; events: OddsEvent[] }[]
): LineDiscrepancy[] {
  return groups.flatMap(group =>
    findLineDiscrepancies(group.events).map(row => ({ ...row, sportTitle: group.title }))
  )
}

export function findEVBets(events: OddsEvent[], minEV: number = 0.02): EVBet[] {
  const evBets: EVBet[] = []

  events.forEach(event => {
    const pinnacle = event.bookmakers.find(b => b.key.toLowerCase() === 'pinnacle')

    MARKET_KINDS.forEach(kind => {
      const featuredKeys = featuredOutcomeKeys(event, kind)
      const pinnacleLines = pinnacle ? collectQuotedLines(pinnacle, kind) : []
      const pinnacleOddsMap: Map<string, { odds: number; opposingOdds: number; lastUpdate: string }> = new Map()

      for (const line of pinnacleLines) {
        const opposing = getOpposingQuotedLine(kind, pinnacleLines, line)
        if (!opposing) continue
        pinnacleOddsMap.set(outcomeKey(line.name, line.point), {
          odds: line.price,
          opposingOdds: opposing.price,
          lastUpdate: line.lastUpdate,
        })
      }

      const blendFair = blendFairByKey(event, kind)
      const quotedByKey = new Map<string, EVBet['allBookOdds']>()
      event.bookmakers.forEach(bookmaker => {
        if (!isColoradoBook(bookmaker.key)) return
        collectQuotedLines(bookmaker, kind).forEach(line => {
          const key = outcomeKey(line.name, line.point)
          const rows = quotedByKey.get(key) ?? []
          rows.push({
            book: bookmaker.title,
            odds: line.price,
            point: line.point,
            ...(line.link ? { link: line.link } : {}),
          })
          quotedByKey.set(key, rows)
        })
      })

      event.bookmakers.forEach(bookmaker => {
        if (!isColoradoBook(bookmaker.key)) return

        collectQuotedLines(bookmaker, kind).forEach(line => {
          const key = outcomeKey(line.name, line.point)
          const pinnacleData = pinnacleOddsMap.get(key)
          const blendProb = blendFair.get(key)
          let fairProb: number | undefined
          let fairSource: EVBet['fairSource'] | undefined
          let pinnacleLastUpdate = ''

          if (pinnacleData) {
            if (
              pinnacleData.lastUpdate &&
              line.lastUpdate &&
              isUnusablePinnacle(pinnacleData.lastUpdate, line.lastUpdate, event.commence_time)
            ) {
              return
            }
            fairProb = calculateNoVigFromPair(pinnacleData.odds, pinnacleData.opposingOdds)[0]
            fairSource = 'pinnacle'
            pinnacleLastUpdate = pinnacleData.lastUpdate
          } else if (blendProb !== undefined) {
            fairProb = blendProb
            fairSource = 'blend'
          } else {
            return
          }

          const ev = calculateEV(line.price, fairProb)

          if (ev >= minEV && fairSource) {
            const [betType] = key.split('|')
            const kelly = calculateKellyCriterion(line.price, fairProb)
            const evPercent = ev * 100

            evBets.push({
              eventId: event.id,
              homeTeam: event.home_team,
              awayTeam: event.away_team,
              market: marketKindLabel(kind),
              selection: formatSelectionLabel(betType, line.point, kind),
              odds: line.price,
              book: bookmaker.title,
              fairOdds: decimalToAmerican(1 / fairProb),
              fairSource,
              ...(blendProb !== undefined ? { blendFairOdds: decimalToAmerican(1 / blendProb) } : {}),
              pinnacleLastUpdate,
              ev,
              evPercent,
              kellyCriterion: kelly,
              confidenceScore: computeEVConfidence(evPercent, kelly),
              commenceTime: event.commence_time,
              ...(line.link ? { bookDeepLink: line.link } : {}),
              isAltLine: !featuredKeys.has(key),
              allBookOdds: quotedByKey.get(key) ?? [],
              sportKey: event.sport_key,
              kind,
              selectionName: betType,
              ...(line.point !== undefined ? { point: line.point } : {}),
            })
          }
        })
      })
    })
  })

  return evBets.sort((a, b) => b.evPercent - a.evPercent)
}

/** Formats a point value into the same string used as a bookOddsMap key, so pairs match reliably. */
function pointKey(point: number): string {
  return `${point}`
}

/** For a given key (e.g. "Over|1.5" or "Lakers|-4.5"), returns the key of its true counterparty leg. */
function getOpposingArbKey(
  kind: MarketKind,
  key: string,
  homeTeam: string,
  awayTeam: string
): string | undefined {
  if (kind === 'totals') {
    const [name, pointStr] = key.split('|')
    if (pointStr === undefined) return undefined
    const other = name === 'Over' ? 'Under' : name === 'Under' ? 'Over' : undefined
    return other ? `${other}|${pointStr}` : undefined
  }
  if (kind === 'spreads') {
    const [name, pointStr] = key.split('|')
    if (pointStr === undefined) return undefined
    const point = parseFloat(pointStr)
    if (Number.isNaN(point)) return undefined
    const otherTeam = name === homeTeam ? awayTeam : name === awayTeam ? homeTeam : undefined
    if (!otherTeam) return undefined
    return `${otherTeam}|${pointKey(-point)}`
  }
  return undefined
}

export interface LowHoldSide {
  selection: string
  book: string
  odds: number
  link?: string
  point?: number
}

export interface LowHoldMarket {
  id: string
  eventId: string
  awayTeam: string
  homeTeam: string
  commenceTime: string
  market: string
  /** Implied probability of the two best prices, minus 100. Lower means less juice. */
  juicePercent: number
  sides: [LowHoldSide, LowHoldSide]
}

export function formatJuicePercent(percent: number): string {
  return `${percent.toFixed(1)}%`
}

function lowHoldSide(entry: LowHoldSide): LowHoldSide {
  return {
    selection: entry.selection,
    book: entry.book,
    odds: entry.odds,
    ...(entry.link ? { link: entry.link } : {}),
    ...(entry.point !== undefined ? { point: entry.point } : {}),
  }
}

/**
 * Featured two-way markets from odds already in hand, tightest pair first.
 * Each side is the best bettable price at that number. Pinnacle is not a side.
 */
export function findLowHoldMarkets(events: OddsEvent[]): LowHoldMarket[] {
  const rows: LowHoldMarket[] = []

  for (const event of events) {
    for (const kind of MARKET_KINDS) {
      const best = new Map<string, LowHoldSide & { name: string }>()
      for (const bookmaker of event.bookmakers) {
        if (!isColoradoBook(bookmaker.key)) continue
        for (const line of collectQuotedLines(bookmaker, kind)) {
          if (line.isAlt) continue
          const key = outcomeKey(line.name, line.point)
          const existing = best.get(key)
          const better = !existing
            || line.price > existing.odds
            || (line.price === existing.odds && bookmaker.title.localeCompare(existing.book) < 0)
          if (!better) continue
          best.set(key, {
            name: line.name,
            selection: formatSelectionLabel(line.name, line.point, kind),
            book: bookmaker.title,
            odds: line.price,
            ...(line.link ? { link: line.link } : {}),
            ...(line.point !== undefined ? { point: line.point } : {}),
          })
        }
      }

      const pushPair = (left: LowHoldSide, right: LowHoldSide, id: string) => {
        const ordered = [lowHoldSide(left), lowHoldSide(right)]
          .sort((a, b) => a.selection.localeCompare(b.selection))
        rows.push({
          id,
          eventId: event.id,
          awayTeam: event.away_team,
          homeTeam: event.home_team,
          commenceTime: event.commence_time,
          market: marketKindLabel(kind),
          juicePercent: (impliedProbability(left.odds) + impliedProbability(right.odds) - 1) * 100,
          sides: [ordered[0], ordered[1]],
        })
      }

      if (kind === 'h2h') {
        if (best.size !== 2) continue
        const entries = Array.from(best.values())
        pushPair(entries[0], entries[1], `${event.id}|h2h`)
        continue
      }

      const used = new Set<string>()
      for (const [key, entry] of Array.from(best)) {
        if (used.has(key)) continue
        const opposingKey = getOpposingArbKey(kind, key, event.home_team, event.away_team)
        if (!opposingKey || opposingKey === key) continue
        const opposing = best.get(opposingKey)
        if (!opposing) continue
        used.add(key)
        used.add(opposingKey)
        pushPair(entry, opposing, `${event.id}|${kind}|${key}`)
      }
    }
  }

  return rows.sort((a, b) => (
    a.juicePercent - b.juicePercent
    || `${a.awayTeam}@${a.homeTeam}`.localeCompare(`${b.awayTeam}@${b.homeTeam}`)
    || a.market.localeCompare(b.market)
  ))
}

/** Stronger with a bigger locked-in profit margin and closer-together book update times (less staleness risk). */
function computeArbConfidence(profitPercent: number, maxUpdateGapMinutes: number): number {
  const profitScore = Math.min(70, profitPercent * 16)
  const staleness = Math.min(45, maxUpdateGapMinutes * 1.2)
  return Math.round(Math.max(5, Math.min(100, 30 + profitScore - staleness)))
}

function buildArbLegs(
  entries: { book: string; odds: number; point?: number; link?: string; lastUpdate: string }[],
  names: string[]
): { legs: ArbitrageLeg[]; impliedProbabilitySum: number; profitPercent: number; maxUpdateGapMinutes: number } | null {
  const impliedProbs = entries.map(e => impliedProbability(e.odds))
  const impliedProbabilitySum = impliedProbs.reduce((a, b) => a + b, 0)
  if (impliedProbabilitySum >= 1) return null

  const profitPercent = (1 / impliedProbabilitySum - 1) * 100
  const legs: ArbitrageLeg[] = entries.map((e, i) => ({
    selection: names[i],
    odds: e.odds,
    book: e.book,
    point: e.point,
    stakePercent: (impliedProbs[i] / impliedProbabilitySum) * 100,
    lastUpdate: e.lastUpdate,
    deepLink: e.link,
  }))

  const updateTimes = entries
    .map(e => new Date(e.lastUpdate).getTime())
    .filter(t => !Number.isNaN(t))
  const maxUpdateGapMinutes =
    updateTimes.length >= 2
      ? (Math.max(...updateTimes) - Math.min(...updateTimes)) / 60000
      : 0

  return { legs, impliedProbabilitySum, profitPercent, maxUpdateGapMinutes }
}

/**
 * Finds guaranteed-profit spots: betting every side of a market across different books where the
 * combined implied probability is under 100%, locking in a profit no matter how the game ends.
 */
export function findArbitrageOpportunities(
  events: OddsEvent[],
  minProfitPercent: number = 0.1
): ArbitrageOpportunity[] {
  const opportunities: ArbitrageOpportunity[] = []

  events.forEach(event => {
    MARKET_KINDS.forEach(kind => {
      type Entry = { book: string; odds: number; point?: number; link?: string; lastUpdate: string }
      const bestByKey: Map<string, Entry> = new Map()
      const featuredKeys = featuredOutcomeKeys(event, kind)

      event.bookmakers.forEach(bookmaker => {
        if (!isColoradoBook(bookmaker.key)) return

        collectQuotedLines(bookmaker, kind).forEach(line => {
          const key = outcomeKey(line.name, line.point)
          const existing = bestByKey.get(key)
          if (!existing || line.price > existing.odds) {
            bestByKey.set(key, {
              book: bookmaker.title,
              odds: line.price,
              point: line.point,
              link: line.link,
              lastUpdate: line.lastUpdate,
            })
          }
        })
      })

      const marketLabel = marketKindLabel(kind)

      if (kind === 'h2h') {
        if (bestByKey.size < 2) return
        const names = Array.from(bestByKey.keys())
        const entries = names.map(n => bestByKey.get(n)!)
        const built = buildArbLegs(entries, names)
        if (!built || built.profitPercent < minProfitPercent) return

        opportunities.push({
          eventId: event.id,
          homeTeam: event.home_team,
          awayTeam: event.away_team,
          market: marketLabel,
          commenceTime: event.commence_time,
          legs: built.legs,
          impliedProbabilitySum: built.impliedProbabilitySum,
          profitPercent: built.profitPercent,
          confidenceScore: computeArbConfidence(built.profitPercent, built.maxUpdateGapMinutes),
        })
        return
      }

      const processed = new Set<string>()
      bestByKey.forEach((entry, key) => {
        if (processed.has(key)) return
        const opposingKey = getOpposingArbKey(kind, key, event.home_team, event.away_team)
        if (!opposingKey || opposingKey === key) return
        const opposingEntry = bestByKey.get(opposingKey)
        if (!opposingEntry) return

        processed.add(key)
        processed.add(opposingKey)

        const [nameA] = key.split('|')
        const [nameB] = opposingKey.split('|')

        const built = buildArbLegs(
          [entry, opposingEntry],
          [formatSelectionLabel(nameA, entry.point, kind), formatSelectionLabel(nameB, opposingEntry.point, kind)]
        )
        if (!built || built.profitPercent < minProfitPercent) return

        opportunities.push({
          eventId: event.id,
          homeTeam: event.home_team,
          awayTeam: event.away_team,
          market: marketLabel,
          commenceTime: event.commence_time,
          legs: built.legs,
          impliedProbabilitySum: built.impliedProbabilitySum,
          profitPercent: built.profitPercent,
          confidenceScore: computeArbConfidence(built.profitPercent, built.maxUpdateGapMinutes),
          isAltLine: !featuredKeys.has(key) && !featuredKeys.has(opposingKey),
        })
      })
    })
  })

  return opportunities.sort((a, b) => b.profitPercent - a.profitPercent)
}

export function getEdgeClass(spread: number): string {
  if (spread >= 15) return 'edge-tag-high'
  if (spread >= 8) return 'edge-tag-medium'
  return 'edge-tag-low'
}

export function getEVColor(ev: number): string {
  if (ev >= 5) return 'text-green-400'
  if (ev >= 3) return 'text-emerald-400'
  if (ev >= 1) return 'text-yellow-400'
  return 'text-orange-400'
}
