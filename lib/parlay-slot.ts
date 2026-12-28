import { peekCachedOdds, peekCachedOddsSports, peekCachedScores, getCacheAge } from './odds-api'
import { missingCacheMessage } from './full-odds'
import { findMatchingScore, stripAltMarkets } from './odds-utils'
import {
  bestLegsByBook,
  buildParlay,
  findAttractiveLines,
  type BuiltParlay,
  type ParlayLeg,
} from './parlay'
import { TENNIS_SPORT_KEY, type BoardSportKey, type OddsEvent, type ScoreEvent } from './types'

export const PARLAY_SLOT_STAKE = 50

export type SlotLockReason = 'empty' | 'tennis' | 'started' | 'thin'

export interface ReadySlotBoard {
  kind: 'ready'
  events: OddsEvent[]
  legs: ParlayLeg[]
  reelCount: 2 | 3
  pricedAt: Date
  books: { book: string; legs: ParlayLeg[] }[]
}

export interface LockedSlotBoard {
  kind: 'locked'
  reason: SlotLockReason
  message: string
}

export type SlotBoard = ReadySlotBoard | LockedSlotBoard

export interface SlotReadInput {
  sportKey: BoardSportKey
  sportTitle: string
  allSports: boolean
  now?: number
}

function cachedScores(): ScoreEvent[] {
  return peekCachedScores().flatMap(snapshot => snapshot.scores)
}

/** Upcoming only: commence time still ahead, and scores have not marked the game completed. */
export function upcomingSlotEvents(
  events: OddsEvent[],
  scores: ScoreEvent[] | undefined,
  now: number
): OddsEvent[] {
  return events.filter(event => {
    const score = findMatchingScore(event, scores)
    if (score?.completed) return false
    const start = Date.parse(event.commence_time)
    if (Number.isNaN(start)) return false
    return start > now
  })
}

function locked(reason: SlotLockReason, message: string): LockedSlotBoard {
  return { kind: 'locked', reason, message }
}

function readyFromEvents(events: OddsEvent[], scores: ScoreEvent[], pricedAt: Date, now: number): SlotBoard {
  const upcoming = upcomingSlotEvents(stripAltMarkets(events), scores, now)
  if (events.length > 0 && upcoming.length === 0) {
    return locked('started', 'The cached games have started. Refresh Line Shop for the next slate.')
  }

  const legs = findAttractiveLines(upcoming)
  const grouped = bestLegsByBook(legs)
  const books = Array.from(grouped.entries())
    .map(([book, bookLegs]) => ({ book, legs: bookLegs }))
    .filter(entry => entry.legs.length >= 2)

  if (books.length === 0) {
    return locked('thin', 'Need 2 upcoming games at one book.')
  }

  const reelCount: 2 | 3 = books.some(entry => entry.legs.length >= 3) ? 3 : 2
  const playable = books.filter(entry => entry.legs.length >= reelCount)
  return {
    kind: 'ready',
    events: upcoming,
    legs,
    reelCount,
    pricedAt,
    books: playable,
  }
}

/**
 * Featured Line Shop cache already in this browser.
 * Does not call The Odds API, Aces, or the scores endpoint, and does not use demo games.
 */
export function readParlaySlotBoard(input: SlotReadInput): SlotBoard {
  const now = input.now ?? Date.now()

  if (input.sportKey === TENNIS_SPORT_KEY && !input.allSports) {
    return locked('tennis', 'The parlay slot reads the cached Odds API board. Tennis prices stay on Line Shop.')
  }

  const scores = cachedScores()

  if (input.allSports) {
    const snapshots = peekCachedOddsSports()
    if (snapshots.length === 0) {
      return locked('empty', 'No sports are cached in this browser. Refresh them on Line Shop.')
    }
    const events = snapshots.flatMap(snapshot => snapshot.events)
    const newest = Math.max(...snapshots.map(snapshot => snapshot.timestamp))
    return readyFromEvents(events, scores, new Date(newest || now), now)
  }

  const events = peekCachedOdds(input.sportKey)
  if (!events) {
    return locked('empty', missingCacheMessage(input.sportTitle))
  }
  const age = getCacheAge(input.sportKey)
  const pricedAt = new Date(age === null ? now : now - age)
  return readyFromEvents(events, scores, pricedAt, now)
}

function randomIndex(length: number, rng: () => number): number {
  if (length <= 1) return 0
  const value = rng()
  const unit = Number.isFinite(value) ? Math.min(0.999999, Math.max(0, value)) : 0
  return Math.floor(unit * length)
}

export function shuffleLegs(legs: ParlayLeg[], rng: () => number = Math.random): ParlayLeg[] {
  const next = [...legs]
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1, rng)
    const swap = next[i]
    next[i] = next[j]
    next[j] = swap
  }
  return next
}

function pickWeightedBook(
  books: { book: string; legs: ParlayLeg[] }[],
  rng: () => number
): { book: string; legs: ParlayLeg[] } {
  const total = books.reduce((sum, entry) => sum + entry.legs.length, 0)
  let ticket = rng() * total
  for (const entry of books) {
    ticket -= entry.legs.length
    if (ticket <= 0) return entry
  }
  return books[books.length - 1]
}

/** One same-book ticket: one leg per game, 3 reels or 2 when that is all the cache can fill. */
export function pullParlaySlot(board: ReadySlotBoard, rng: () => number = Math.random): BuiltParlay {
  const chosen = pickWeightedBook(board.books, rng)
  const picked = shuffleLegs(chosen.legs, rng).slice(0, board.reelCount)
  return buildParlay(chosen.book, picked)
}

export function slotSpinPool(board: ReadySlotBoard, book: string): ParlayLeg[] {
  return board.books.find(entry => entry.book === book)?.legs ?? board.legs.filter(leg => leg.book === book)
}
