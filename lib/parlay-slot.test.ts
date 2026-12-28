import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { MOCK_EVENTS } from './mock-data'
import { ODDS_API_BOOKMAKERS, type OddsEvent } from './types'
import { peekCachedOdds } from './odds-api'
import { readBoardLink } from './board-link'
import {
  pullParlaySlot,
  readParlaySlotBoard,
  upcomingSlotEvents,
} from './parlay-slot'

class FakeStorage {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const oldFetch = globalThis.fetch
let storage: FakeStorage

beforeEach(() => {
  storage = new FakeStorage()
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
})

afterEach(() => {
  globalThis.fetch = oldFetch
  if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
  else Reflect.deleteProperty(globalThis, 'window')
  if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

function seedOdds(sport: string, events: OddsEvent[], timestamp = Date.now()) {
  const cacheKey = `${sport}-h2h,spreads,totals-${ODDS_API_BOOKMAKERS.join('+')}`
  const current = JSON.parse(storage.getItem('linesnipe_odds_cache') || '{}') as Record<string, unknown>
  current[cacheKey] = { data: events, timestamp }
  storage.setItem('linesnipe_odds_cache', JSON.stringify(current))
}

function startedCopy(events: OddsEvent[]): OddsEvent[] {
  const past = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()
  return events.map(event => ({ ...event, commence_time: past }))
}

test('an empty Line Shop cache locks the slot and does not call The Odds API or Aces', () => {
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input))
    throw new Error('Synthetic odds host')
  }) as typeof fetch

  const board = readParlaySlotBoard({
    sportKey: 'basketball_nba',
    sportTitle: 'NBA',
    allSports: false,
  })
  assert.equal(board.kind, 'locked')
  if (board.kind === 'locked') {
    assert.equal(board.reason, 'empty')
    assert.match(board.message, /NBA is not cached in this browser/)
    assert.match(board.message, /Refresh it on Line Shop/)
  }
  assert.equal(peekCachedOdds('basketball_nba'), null)
  assert.equal(calls.length, 0)
})

test('tennis stays locked and demo games are not a cache', () => {
  const tennis = readParlaySlotBoard({
    sportKey: 'tennis',
    sportTitle: 'Tennis',
    allSports: false,
  })
  assert.equal(tennis.kind, 'locked')
  if (tennis.kind === 'locked') assert.equal(tennis.reason, 'tennis')

  const demoOnly = readParlaySlotBoard({
    sportKey: 'basketball_nba',
    sportTitle: 'NBA',
    allSports: false,
  })
  assert.equal(demoOnly.kind, 'locked')
})

test('started cached games lock the lever', () => {
  seedOdds('basketball_nba', startedCopy(MOCK_EVENTS))
  const board = readParlaySlotBoard({
    sportKey: 'basketball_nba',
    sportTitle: 'NBA',
    allSports: false,
  })
  assert.equal(board.kind, 'locked')
  if (board.kind === 'locked') {
    assert.equal(board.reason, 'started')
    assert.match(board.message, /cached games have started/)
  }
})

test('a pull uses cached upcoming games, one book, and one leg per game', () => {
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input))
    throw new Error('Synthetic odds host')
  }) as typeof fetch

  seedOdds('basketball_nba', MOCK_EVENTS)
  const board = readParlaySlotBoard({
    sportKey: 'basketball_nba',
    sportTitle: 'NBA',
    allSports: false,
  })
  assert.equal(board.kind, 'ready')
  if (board.kind !== 'ready') return
  assert.equal(board.reelCount, 3)
  assert.ok(board.books.length > 0)

  const ticket = pullParlaySlot(board, () => 0.2)
  assert.equal(ticket.legs.length, 3)
  assert.equal(ticket.book, ticket.legs[0].book)
  assert.equal(new Set(ticket.legs.map(leg => leg.eventId)).size, 3)
  assert.equal(ticket.legs.every(leg => leg.book === ticket.book), true)
  assert.equal(ticket.legs.some(leg => leg.book === 'Pinnacle'), false)
  assert.equal(calls.length, 0)
})

test('two cached games drop the machine to two reels', () => {
  seedOdds('basketball_nba', MOCK_EVENTS.slice(0, 2))
  const board = readParlaySlotBoard({
    sportKey: 'basketball_nba',
    sportTitle: 'NBA',
    allSports: false,
  })
  assert.equal(board.kind, 'ready')
  if (board.kind !== 'ready') return
  assert.equal(board.reelCount, 2)
  const ticket = pullParlaySlot(board, () => 0.7)
  assert.equal(ticket.legs.length, 2)
  assert.equal(new Set(ticket.legs.map(leg => leg.eventId)).size, 2)
})

test('Parlay Builder opens from its own tab link', () => {
  assert.equal(readBoardLink('?tab=parlay&sport=basketball_nba').tab, 'parlay')
})

test('upcomingSlotEvents drops games whose commence time has passed', () => {
  const now = Date.now()
  const mixed = [
    { ...MOCK_EVENTS[0], commence_time: new Date(now + 60_000).toISOString() },
    { ...MOCK_EVENTS[1], commence_time: new Date(now - 60_000).toISOString() },
  ]
  const upcoming = upcomingSlotEvents(mixed, [], now)
  assert.equal(upcoming.length, 1)
  assert.equal(upcoming[0].id, MOCK_EVENTS[0].id)
})
