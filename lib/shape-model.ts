import type { OddsEvent, SportKey } from './types'
import { SPORTSBOOKS } from './types'
import { calculateEV, calculateNoVigFromPair, formatOdds, type MarketKind } from './odds-utils'

/**
 * "Price the shape" candidates from odds already cached in the browser.
 * This module never fetches. Pinnacle is the model only and is never the bet.
 */

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const BETTABLE = new Set(SPORTSBOOKS.map(book => book.key))

export const SHAPE_NOTE = 'These are hypotheses for a 50-bet closing-line test, not proven edges. Nothing here places a bet.'

export interface ShapeCandidate {
  id: string
  sport: string
  sportKey: string
  eventId: string
  kind: MarketKind
  selectionName: string
  point?: number
  commenceTime: string
  matchup: string
  kickoff: string
  bet: string
  priceLabel: string
  price: number
  book: string
  link?: string
  angle: string
  edgeLabel: string
  stake: '0.5u' | '1u' | '1.5u'
  invalidation: string
  source: string
  score: number
}

export interface ShapeNote {
  sport: string
  reason: string
}

export interface ShapeReport {
  candidates: ShapeCandidate[]
  notes: ShapeNote[]
  reminder: string
}

type BoardMap = Partial<Record<SportKey, OddsEvent[] | null>>

interface Draft {
  id: string
  sport: string
  sportKey: string
  eventId: string
  kind: MarketKind
  selectionName: string
  point?: number
  matchup: string
  kickoff: string
  bet: string
  price: number
  book: string
  link?: string
  angle: string
  edge: number | null
  invalidation: string
  score: number
}

export function mlbInSeason(now: number): boolean {
  const { month, day } = monthDay(now)
  if (month >= 4 && month <= 10) return true
  if (month === 3 && day >= 20) return true
  if (month === 11 && day <= 5) return true
  return false
}

export function slamName(now: number): string | null {
  const { month, day } = monthDay(now)
  if (month === 1 && day >= 17 && day <= 31) return 'Australian Open'
  if ((month === 5 && day >= 24) || (month === 6 && day <= 8)) return 'French Open'
  if ((month === 6 && day >= 29) || (month === 7 && day <= 14)) return 'Wimbledon'
  if ((month === 8 && day >= 24) || (month === 9 && day <= 14)) return 'US Open'
  return null
}

export function formatKickoff(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Time not on the board'
  return date.toLocaleString('en-US', {
    timeZone: 'America/Denver',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

export function buildShapeReport(input: { boards: BoardMap; now?: number }): ShapeReport {
  const now = input.now ?? Date.now()
  const drafts: Draft[] = []
  const notes: ShapeNote[] = []

  scanSpreadDogs(input.boards.americanfootball_nfl, 'NFL', nflAngle, now, drafts, notes, {
    missing: 'Not cached. Open it on Line Shop once. This tab will not fetch it.',
    empty: 'No key-number dog or +14 dog on the cached board.',
  })
  scanNhl(input.boards.icehockey_nhl, now, drafts, notes)
  scanNba(input.boards.basketball_nba, now, drafts, notes)
  scanMlb(input.boards.baseball_mlb, now, drafts, notes)
  notes.push(tennisNote(now))

  const candidates = drafts
    .sort((a, b) => b.score - a.score || a.kickoff.localeCompare(b.kickoff))
    .slice(0, 8)
    .map(toCandidate)

  return { candidates, notes, reminder: SHAPE_NOTE }
}

function tennisNote(now: number): ShapeNote {
  const slam = slamName(now)
  if (!slam) {
    return { sport: 'Tennis', reason: 'No Slam is live, so tennis stays off.' }
  }
  return {
    sport: 'Tennis',
    reason: `${slam} is on the calendar. The cached board has no set handicap or live first-set score, so no tennis bet is listed.`,
  }
}

function scanNhl(events: OddsEvent[] | null | undefined, now: number, drafts: Draft[], notes: ShapeNote[]) {
  if (events == null) {
    notes.push({ sport: 'NHL', reason: 'Not cached. Open it on Line Shop once. This tab will not fetch it.' })
    return
  }
  const before = drafts.length
  for (const event of events) {
    if (!thisWeek(event, now)) continue
    consider(event, 'NHL', 'spreads', event.home_team, 1.5, event.away_team, -1.5, 'Puck line +1.5', 'The price goes shorter than -200, or the game is pulled.', 3, drafts, true)
    consider(event, 'NHL', 'spreads', event.away_team, 1.5, event.home_team, -1.5, 'Puck line +1.5', 'The price goes shorter than -200, or the game is pulled.', 3, drafts, true)
    consider(event, 'NHL', 'alternate_spreads', event.home_team, 1.5, event.away_team, -1.5, 'Puck line +1.5', 'The price goes shorter than -200, or the game is pulled.', 3, drafts, true)
    consider(event, 'NHL', 'alternate_spreads', event.away_team, 1.5, event.home_team, -1.5, 'Puck line +1.5', 'The price goes shorter than -200, or the game is pulled.', 3, drafts, true)
  }
  if (drafts.length === before) notes.push({ sport: 'NHL', reason: 'No puck-line +1.5 at a usable price on the cached board.' })
}

function scanNba(events: OddsEvent[] | null | undefined, now: number, drafts: Draft[], notes: ShapeNote[]) {
  if (events == null) {
    notes.push({ sport: 'NBA', reason: 'Not cached. Open it on Line Shop once. This tab will not fetch it.' })
    return
  }
  const before = drafts.length
  for (const event of events) {
    if (!thisWeek(event, now)) continue
    const favorite = largeFavorite(event)
    if (favorite) {
      const point = closestAlt(altFavoritePoints(event, favorite.name, favorite.point))
      if (point != null) {
        consider(
          event,
          'NBA',
          'alternate_spreads',
          favorite.name,
          point,
          favorite.other,
          -point,
          'Alt spread on a large favorite',
          'The alternate number comes off the board.',
          2,
          drafts,
          false,
          true,
        )
      }
    }
    const dog = moneylineDog(event)
    if (dog) {
      consider(
        event,
        'NBA',
        'h2h',
        dog.name,
        undefined,
        dog.other,
        undefined,
        'Plus-money underdog',
        'The model edge falls under 5%.',
        1,
        drafts,
        false,
        false,
        true,
      )
    }
  }
  if (drafts.length === before) notes.push({ sport: 'NBA', reason: 'No plus-money alt on a large favorite, and no underdog with a 5% model edge.' })
}

function scanMlb(events: OddsEvent[] | null | undefined, now: number, drafts: Draft[], notes: ShapeNote[]) {
  if (!mlbInSeason(now)) {
    notes.push({ sport: 'MLB', reason: 'Out of season.' })
    return
  }
  if (events == null) {
    notes.push({ sport: 'MLB', reason: 'Not cached. Open it on Line Shop once. This tab will not fetch it.' })
    return
  }
  const before = drafts.length
  for (const event of events) {
    if (!thisWeek(event, now)) continue
    for (const name of [event.home_team, event.away_team]) {
      const other = name === event.home_team ? event.away_team : event.home_team
      consider(event, 'MLB', 'h2h', name, undefined, other, undefined, 'Moneyline underdog +130 or longer', 'The price shortens inside +130.', 1, drafts, false, false, false, true)
    }
  }
  if (drafts.length === before) notes.push({ sport: 'MLB', reason: 'No moneyline underdog at +130 or longer on the cached board.' })
}

function scanSpreadDogs(
  events: OddsEvent[] | null | undefined,
  sport: string,
  angleFor: (point: number) => { angle: string; invalidation: string; score: number } | null,
  now: number,
  drafts: Draft[],
  notes: ShapeNote[],
  copy: { missing: string; empty: string },
) {
  if (events == null) {
    notes.push({ sport, reason: copy.missing })
    return
  }
  const before = drafts.length
  for (const event of events) {
    if (!thisWeek(event, now)) continue
    for (const name of [event.home_team, event.away_team]) {
      const other = name === event.home_team ? event.away_team : event.home_team
      for (const point of dogPoints(event, name)) {
        const shape = angleFor(point)
        if (!shape) continue
        consider(event, sport, 'spreads', name, point, other, -point, shape.angle, shape.invalidation, shape.score, drafts)
        consider(event, sport, 'alternate_spreads', name, point, other, -point, shape.angle, shape.invalidation, shape.score, drafts)
      }
    }
  }
  if (drafts.length === before) notes.push({ sport, reason: copy.empty })
}

function nflAngle(point: number): { angle: string; invalidation: string; score: number } | null {
  if ((point >= 2.5 && point <= 3.5) || (point >= 6.5 && point <= 7.5)) {
    return { angle: 'Key number dog', invalidation: 'A move through 3 or 7 before close.', score: 3 }
  }
  if (point >= 14) {
    return { angle: 'Large dog, blowouts are rare', invalidation: 'The number shortens inside +14.', score: 2 }
  }
  return null
}

function consider(
  event: OddsEvent,
  sport: string,
  market: string,
  name: string,
  point: number | undefined,
  other: string,
  otherPoint: number | undefined,
  angle: string,
  invalidation: string,
  shapeScore: number,
  drafts: Draft[],
  nhl = false,
  plusOnly = false,
  requireEdge = false,
  mlbLong = false,
) {
  const quote = bestQuote(event, market, name, point)
  if (!quote) return
  if (mlbLong && quote.price < 130) return
  if (plusOnly && quote.price < 100) return
  const edge = pinnacleEdge(event, market, name, point, other, otherPoint, quote.price)
  if (quote.price >= 100 && quote.price <= 150 && (edge == null || edge < 5)) return
  if (nhl && quote.price < -200 && (edge == null || edge < 5)) return
  if (requireEdge && (edge == null || edge < 5)) return
  const id = `${event.id}:${name}:${point ?? 'ml'}:${angle}`
  const next: Draft = {
    id,
    sport,
    sportKey: event.sport_key,
    eventId: event.id,
    kind: market === 'h2h' ? 'h2h' : 'spreads',
    selectionName: name,
    ...(point !== undefined ? { point } : {}),
    matchup: `${event.away_team} @ ${event.home_team}`,
    kickoff: event.commence_time,
    bet: point == null ? `${name} ML` : `${name} ${point > 0 ? '+' : ''}${point}`,
    price: quote.price,
    book: quote.book,
    link: quote.link,
    angle,
    edge,
    invalidation,
    score: shapeScore + (edge ?? 0),
  }
  const existing = drafts.findIndex(row => row.id === id)
  if (existing >= 0) {
    if (quote.price > drafts[existing].price) drafts[existing] = next
    return
  }
  drafts.push(next)
}

function toCandidate(row: Draft): ShapeCandidate {
  const edgeLabel = row.edge == null ? 'Shape only. No Pinnacle pair on this number.' : `${row.edge.toFixed(1)}% model estimate vs Pinnacle`
  return {
    id: row.id,
    sport: row.sport,
    sportKey: row.sportKey,
    eventId: row.eventId,
    kind: row.kind,
    selectionName: row.selectionName,
    ...(row.point !== undefined ? { point: row.point } : {}),
    commenceTime: row.kickoff,
    matchup: row.matchup,
    kickoff: formatKickoff(row.kickoff),
    bet: row.bet,
    priceLabel: formatOdds(row.price),
    price: row.price,
    book: row.book,
    link: row.link,
    angle: row.angle,
    edgeLabel,
    stake: stakeFor(row.sport, row.edge),
    invalidation: row.invalidation,
    source: row.link ? `${row.book} link on the cached board` : `Cached LineSnipe board · ${row.book}`,
    score: row.score,
  }
}

function stakeFor(sport: string, edge: number | null): '0.5u' | '1u' | '1.5u' {
  if (sport === 'MLB') return '0.5u'
  if (edge != null && edge >= 8) return '1.5u'
  if (edge != null && edge >= 5) return '1u'
  return '0.5u'
}

function thisWeek(event: OddsEvent, now: number): boolean {
  const start = Date.parse(event.commence_time)
  return Number.isFinite(start) && start >= now && start <= now + WEEK_MS
}

function bestQuote(event: OddsEvent, market: string, name: string, point: number | undefined) {
  let best: { book: string; price: number; link?: string } | null = null
  for (const book of event.bookmakers) {
    if (!BETTABLE.has(book.key)) continue
    for (const row of book.markets) {
      if (row.key !== market) continue
      for (const outcome of row.outcomes) {
        if (outcome.name !== name) continue
        if (point !== undefined && outcome.point !== point) continue
        if (!best || outcome.price > best.price) {
          best = { book: book.title, price: outcome.price, link: outcome.link }
        }
      }
    }
  }
  return best
}

function pinnacleEdge(
  event: OddsEvent,
  market: string,
  name: string,
  point: number | undefined,
  other: string,
  otherPoint: number | undefined,
  price: number,
): number | null {
  const pin = event.bookmakers.find(book => book.key.toLowerCase() === 'pinnacle')
  if (!pin) return null
  let side: number | null = null
  let opposite: number | null = null
  for (const row of pin.markets) {
    if (row.key !== market) continue
    for (const outcome of row.outcomes) {
      if (outcome.name === name && (point === undefined || outcome.point === point)) side = outcome.price
      if (outcome.name === other && (otherPoint === undefined || outcome.point === otherPoint)) opposite = outcome.price
    }
  }
  if (side == null || opposite == null) return null
  const [fair] = calculateNoVigFromPair(side, opposite)
  return calculateEV(price, fair) * 100
}

function dogPoints(event: OddsEvent, name: string): number[] {
  const points = new Set<number>()
  for (const book of event.bookmakers) {
    if (!BETTABLE.has(book.key) && book.key.toLowerCase() !== 'pinnacle') continue
    for (const market of book.markets) {
      if (market.key !== 'spreads' && market.key !== 'alternate_spreads') continue
      for (const outcome of market.outcomes) {
        if (outcome.name === name && typeof outcome.point === 'number' && outcome.point > 0) points.add(outcome.point)
      }
    }
  }
  return Array.from(points)
}

function closestAlt(points: number[]): number | null {
  if (points.length === 0) return null
  return points.sort((a, b) => b - a)[0]
}

function largeFavorite(event: OddsEvent): { name: string; point: number; other: string } | null {
  for (const book of event.bookmakers) {
    if (!BETTABLE.has(book.key)) continue
    const market = book.markets.find(row => row.key === 'spreads')
    if (!market) continue
    const home = market.outcomes.find(outcome => outcome.name === event.home_team && typeof outcome.point === 'number')
    const away = market.outcomes.find(outcome => outcome.name === event.away_team && typeof outcome.point === 'number')
    if (!home || !away || home.point == null || away.point == null) continue
    if (home.point <= -8) return { name: event.home_team, point: home.point, other: event.away_team }
    if (away.point <= -8) return { name: event.away_team, point: away.point, other: event.home_team }
    return null
  }
  return null
}

function altFavoritePoints(event: OddsEvent, name: string, mainPoint: number): number[] {
  const points = new Set<number>()
  for (const book of event.bookmakers) {
    if (!BETTABLE.has(book.key)) continue
    for (const market of book.markets) {
      if (market.key !== 'alternate_spreads') continue
      for (const outcome of market.outcomes) {
        if (outcome.name !== name || typeof outcome.point !== 'number') continue
        if (outcome.point <= mainPoint - 1 && outcome.price >= 100) points.add(outcome.point)
      }
    }
  }
  return Array.from(points)
}

function moneylineDog(event: OddsEvent): { name: string; other: string } | null {
  for (const book of event.bookmakers) {
    if (!BETTABLE.has(book.key)) continue
    const market = book.markets.find(row => row.key === 'h2h')
    if (!market) continue
    const plus = market.outcomes.filter(outcome => outcome.price >= 100)
    if (plus.length !== 1) continue
    const name = plus[0].name
    const other = name === event.home_team ? event.away_team : event.home_team
    return { name, other }
  }
  return null
}

function monthDay(now: number): { month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date(now))
  const month = Number(parts.find(part => part.type === 'month')?.value)
  const day = Number(parts.find(part => part.type === 'day')?.value)
  return { month, day }
}
