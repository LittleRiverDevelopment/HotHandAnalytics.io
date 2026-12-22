import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { peekCachedOddsSports, peekCachedScores } from './odds-api'
import { readCachedTickerItems, tickerScoreLabel, tickerTeamLabel } from './scores-ticker'
import { ODDS_API_BOOKMAKERS, type OddsEvent, type ScoreEvent } from './types'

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

const KICK = '2026-12-21T02:00:00.000Z'

function score(partial: Partial<ScoreEvent> & Pick<ScoreEvent, 'id' | 'home_team' | 'away_team'>): ScoreEvent {
  return {
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: KICK,
    completed: false,
    scores: null,
    last_update: KICK,
    ...partial,
  }
}

function game(partial: Partial<OddsEvent> & Pick<OddsEvent, 'id' | 'home_team' | 'away_team'>): OddsEvent {
  return {
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: KICK,
    bookmakers: [],
    ...partial,
  }
}

function seedScores(sport: string, scores: ScoreEvent[], timestamp: number) {
  const current = JSON.parse(storage.getItem('linesnipe_scores_cache') || '{}') as Record<string, unknown>
  current[sport] = { data: scores, timestamp }
  storage.setItem('linesnipe_scores_cache', JSON.stringify(current))
}

function seedOdds(sport: string, events: OddsEvent[], timestamp: number) {
  const cacheKey = `${sport}-h2h,spreads,totals-${ODDS_API_BOOKMAKERS.join('+')}`
  const current = JSON.parse(storage.getItem('linesnipe_odds_cache') || '{}') as Record<string, unknown>
  current[cacheKey] = { data: events, timestamp }
  storage.setItem('linesnipe_odds_cache', JSON.stringify(current))
}

test('the ticker reads cached scores and games and does not call The Odds API', () => {
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input))
    throw new Error('Synthetic odds host')
  }) as typeof fetch

  seedScores('basketball_nba', [
    score({
      id: 'nba-1',
      away_team: 'Boston Celtics',
      home_team: 'Los Angeles Lakers',
      completed: true,
      scores: [
        { name: 'Boston Celtics', score: '112' },
        { name: 'Los Angeles Lakers', score: '108' },
      ],
    }),
  ], 200)
  seedOdds('basketball_nba', [
    game({ id: 'nba-1', away_team: 'Boston Celtics', home_team: 'Los Angeles Lakers' }),
    game({ id: 'nba-2', away_team: 'Denver Nuggets', home_team: 'Phoenix Suns', commence_time: '2026-12-22T03:00:00.000Z' }),
  ], 180)
  seedScores('americanfootball_nfl', [
    score({
      id: 'nfl-1',
      sport_key: 'americanfootball_nfl',
      sport_title: 'NFL',
      away_team: 'Kansas City Chiefs',
      home_team: 'Buffalo Bills',
      scores: [
        { name: 'Kansas City Chiefs', score: '17' },
        { name: 'Buffalo Bills', score: '14' },
      ],
    }),
  ], 300)

  const items = readCachedTickerItems(Date.parse('2026-12-21T03:00:00.000Z'))
  assert.equal(items[0].id, 'nfl-1')
  assert.equal(items[0].sportTitle, 'NFL')
  assert.equal(tickerScoreLabel(items[0]), '17-14')
  assert.equal(items[0].status, 'live')
  const celtics = items.find(item => item.id === 'nba-1')
  assert.equal(celtics?.status, 'final')
  assert.equal(tickerScoreLabel(celtics!), '112-108')
  assert.equal(tickerTeamLabel(celtics!.awayTeam), 'Boston Celtics')
  const nuggets = items.find(item => item.id === 'nba-2')
  assert.equal(nuggets?.awayTeam, 'Denver Nuggets')
  assert.equal(nuggets?.status, 'upcoming')
  assert.equal(peekCachedScores().length, 2)
  assert.equal(peekCachedOddsSports().length, 1)
  assert.equal(calls.length, 0)
})

test('no cached scores means an empty ticker, even when games are cached', () => {
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input))
    throw new Error('Synthetic odds host')
  }) as typeof fetch

  seedOdds('basketball_nba', [
    game({ id: 'nba-1', away_team: 'Boston Celtics', home_team: 'Los Angeles Lakers' }),
  ], Date.now())

  assert.deepEqual(readCachedTickerItems(), [])
  assert.equal(calls.length, 0)
})

test('stale cached scores still show and a broken cache stays empty', () => {
  seedScores('basketball_nba', [
    score({
      id: 'nba-1',
      away_team: 'Boston Celtics',
      home_team: 'Los Angeles Lakers',
      completed: true,
      scores: [
        { name: 'Boston Celtics', score: '99' },
        { name: 'Los Angeles Lakers', score: '90' },
      ],
    }),
  ], Date.now() - 10 * 60 * 1000)

  const items = readCachedTickerItems()
  assert.equal(items.length, 1)
  assert.equal(tickerScoreLabel(items[0]), '99-90')

  storage.setItem('linesnipe_scores_cache', '{')
  assert.deepEqual(readCachedTickerItems(), [])
})
