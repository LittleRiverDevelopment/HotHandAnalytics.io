import type { OddsEvent } from './types'
import { SPORTSBOOKS } from './types'
import { collectQuotedLines, impliedProbability, type MarketKind } from './odds-utils'

/**
 * Saved picks live in this browser. They update only from odds snapshots that are already
 * cached, using each snapshot's own time, so watching a pick never spends an odds credit.
 */

export const WATCHLIST_STORAGE_KEY = 'linesnipe_watchlist'
export const WATCHLIST_EVENT = 'linesnipe-watchlist'
export const MAX_HISTORY = 30
export const CLV_TEST_SIZE = 50

const BETTABLE = new Set(SPORTSBOOKS.map(book => book.key))

export type PickSource = 'Model' | 'Line Shop' | 'Positive EV'

export interface PriceSeen {
  at: number
  price: number
  book: string
}

export interface SavedPick {
  id: string
  sportKey: string
  sportTitle: string
  eventId: string
  matchup: string
  commenceTime: string
  kind: MarketKind
  name: string
  point?: number
  label: string
  source: PickSource
  savedAt: number
  savedPrice: number
  savedBook: string
  /** Each price change after the save, oldest first. */
  history: PriceSeen[]
  /** Time of the newest snapshot that quoted this pick, changed or not. */
  lastSeenAt: number
  /** Last price seen before kickoff. Set once the game starts. */
  closing?: PriceSeen
}

export interface PickInput {
  sportKey: string
  sportTitle: string
  eventId: string
  matchup: string
  commenceTime: string
  kind: MarketKind
  name: string
  point?: number
  label: string
  source: PickSource
  price: number
  book: string
}

export interface OddsSnapshot {
  sportKey: string
  timestamp: number
  events: OddsEvent[]
}

export function pickId(eventId: string, kind: MarketKind, name: string, point?: number): string {
  return `${eventId}|${kind}|${name}|${point ?? 'ml'}`
}

export function newPick(input: PickInput, now: number): SavedPick {
  return {
    id: pickId(input.eventId, input.kind, input.name, input.point),
    sportKey: input.sportKey,
    sportTitle: input.sportTitle,
    eventId: input.eventId,
    matchup: input.matchup,
    commenceTime: input.commenceTime,
    kind: input.kind,
    name: input.name,
    ...(input.point !== undefined ? { point: input.point } : {}),
    label: input.label,
    source: input.source,
    savedAt: now,
    savedPrice: input.price,
    savedBook: input.book,
    history: [],
    lastSeenAt: now,
  }
}

export function canSave(commenceTime: string, now: number): boolean {
  const start = Date.parse(commenceTime)
  return Number.isFinite(start) && start > now
}

/** Highest price for this side and number across the Colorado books and exchanges. Pinnacle is never the bet. */
export function bestBettableQuote(
  event: OddsEvent,
  kind: MarketKind,
  name: string,
  point?: number,
): { price: number; book: string } | null {
  let best: { price: number; book: string } | null = null
  for (const book of event.bookmakers) {
    if (!BETTABLE.has(book.key)) continue
    for (const line of collectQuotedLines(book, kind)) {
      if (line.name !== name) continue
      if ((line.point ?? null) !== (point ?? null)) continue
      if (!best || line.price > best.price) best = { price: line.price, book: book.title }
    }
  }
  return best
}

export function latestPrice(pick: SavedPick): PriceSeen {
  return pick.history[pick.history.length - 1] ?? { at: pick.savedAt, price: pick.savedPrice, book: pick.savedBook }
}

/**
 * Apply cached snapshots in time order. A snapshot counts only when it is newer than the
 * last one seen and older than kickoff. Once the game starts, the last price seen is the close.
 */
export function observePicks(picks: SavedPick[], snapshots: OddsSnapshot[], now: number): SavedPick[] {
  const ordered = [...snapshots].sort((a, b) => a.timestamp - b.timestamp)
  return picks.map(original => {
    if (original.closing) return original
    const start = Date.parse(original.commenceTime)
    let pick = original
    for (const snapshot of ordered) {
      if (snapshot.sportKey !== pick.sportKey) continue
      if (snapshot.timestamp <= pick.lastSeenAt) continue
      if (Number.isFinite(start) && snapshot.timestamp >= start) continue
      const event = snapshot.events.find(row => row.id === pick.eventId)
      if (!event) continue
      const quote = bestBettableQuote(event, pick.kind, pick.name, pick.point)
      if (!quote) continue
      const last = latestPrice(pick)
      const changed = quote.price !== last.price || quote.book !== last.book
      pick = {
        ...pick,
        lastSeenAt: snapshot.timestamp,
        history: changed
          ? [...pick.history, { at: snapshot.timestamp, price: quote.price, book: quote.book }].slice(-MAX_HISTORY)
          : pick.history,
      }
    }
    if (Number.isFinite(start) && now >= start) {
      const last = latestPrice(pick)
      pick = { ...pick, closing: { at: pick.lastSeenAt, price: last.price, book: last.book } }
    }
    return pick
  })
}

/** Percentage points of implied probability. Positive means the saved price beat the close. */
export function clvPoints(savedPrice: number, closePrice: number): number {
  return (impliedProbability(closePrice) - impliedProbability(savedPrice)) * 100
}

export interface WatchlistSummary {
  saved: number
  watching: number
  closed: number
  beatClose: number
  averageClv: number | null
}

export function summarize(picks: SavedPick[]): WatchlistSummary {
  const closed = picks.filter(pick => pick.closing)
  const clvs = closed.map(pick => clvPoints(pick.savedPrice, pick.closing!.price))
  return {
    saved: picks.length,
    watching: picks.length - closed.length,
    closed: closed.length,
    beatClose: clvs.filter(value => value > 0).length,
    averageClv: clvs.length > 0 ? clvs.reduce((sum, value) => sum + value, 0) / clvs.length : null,
  }
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function readWatchlist(): SavedPick[] {
  try {
    const raw = storage()?.getItem(WATCHLIST_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function writeWatchlist(picks: SavedPick[]): boolean {
  try {
    const store = storage()
    if (!store) return false
    store.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(picks))
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(WATCHLIST_EVENT))
    return true
  } catch {
    return false
  }
}
