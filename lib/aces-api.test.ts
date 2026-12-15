import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { ACES_KEY_STORAGE_KEY, readAcesApiKey, saveAcesApiKey, saveKeyOverrides } from './admin-settings'
import { readBoardLink } from './board-link'
import { SPORTS, TENNIS_SPORT_KEY } from './types'
import {
  ACES_FREE_MONTHLY_CREDITS,
  ACES_MAX_ODDS_CALLS,
  ACES_ODDS_CREDITS,
  ACES_SCHEDULE_DAYS,
  ACES_SHOP_CACHE_KEY,
  ACES_UPCOMING_CREDITS,
  acesOddsUrl,
  acesScheduleBody,
  acesScheduleUrl,
  fetchAcesSchedule,
  loadTennisLineShop,
  loadUpcomingTennis,
  peekTennisCreditsRemaining,
  parseAcesOdds,
  parseAcesSchedule,
  tennisMoneylineRows,
  tennisShopCacheAge,
} from './aces-api'

class FakeStorage {
  data = new Map<string, string>()
  failRead = false
  failWrite = false
  getItem(key: string) {
    if (this.failRead) throw new Error('Synthetic denied read')
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    if (this.failWrite) throw new Error('Synthetic denied write')
    this.data.set(key, value)
  }
  removeItem(key: string) {
    if (this.failWrite) throw new Error('Synthetic denied remove')
    this.data.delete(key)
  }
}

const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
let storage: FakeStorage

beforeEach(() => {
  storage = new FakeStorage()
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
})

afterEach(() => {
  if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
  else Reflect.deleteProperty(globalThis, 'window')
  if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

test('saving the tennis key trims it and does not request tennis or change odds keys', () => {
  storage.setItem('linesnipe_odds_api_key', 'synthetic-odds-key')
  assert.deepEqual(saveAcesApiKey('  synthetic-aces-secret  '), { ok: true })
  assert.equal(readAcesApiKey().key, 'synthetic-aces-secret')
  assert.equal(storage.getItem('linesnipe_odds_api_key'), 'synthetic-odds-key')
  assert.equal(ACES_UPCOMING_CREDITS, 4)
  assert.equal(ACES_FREE_MONTHLY_CREDITS, 500)
})

test('the tennis key and the odds overrides are saved separately', () => {
  saveKeyOverrides(['synthetic-odds-key', 'synthetic-odds-backup'])
  saveAcesApiKey('synthetic-aces-secret')
  assert.deepEqual(saveKeyOverrides(['', '']), { ok: true })
  assert.equal(readAcesApiKey().key, 'synthetic-aces-secret')
  assert.equal(storage.getItem('linesnipe_odds_api_key'), null)
  assert.deepEqual(saveAcesApiKey('   '), { ok: true })
  assert.equal(storage.getItem(ACES_KEY_STORAGE_KEY), null)
})

test('a blocked write restores the previous tennis key and hides the new value', () => {
  saveAcesApiKey('synthetic-aces-old')
  storage.failWrite = true
  const result = saveAcesApiKey('synthetic-aces-secret')
  assert.equal(result.ok, false)
  if (!result.ok) assert.doesNotMatch(result.error, /synthetic-aces/)
  storage.failWrite = false
  assert.equal(readAcesApiKey().key, 'synthetic-aces-old')
})

test('schedule parsing keeps both players and drops a row that has neither', () => {
  const schedule = parseAcesSchedule({
    data: {
      tour: 'ATP',
      days: 3,
      matches: [
        {
          match_id: '184930',
          tournament: 'Rolex Shanghai Masters',
          round: 'Round 3',
          court: 'Stadium Court',
          surface: 'hard',
          starts_at: '2026-10-11T10:00:00.000Z',
          player1: 'Alexander Zverev',
          player2: 'Quentin Halys',
          status: 'scheduled',
        },
        { player1: 'Only One' },
      ],
    },
  }, 'ATP')
  assert.equal(schedule.matches.length, 1)
  assert.equal(schedule.matches[0].player2, 'Quentin Halys')
  assert.equal(schedule.matches[0].matchId, '184930')
  assert.deepEqual(acesScheduleBody('wta', 30), { days: 7, league: 'wta' })
  assert.equal(acesScheduleUrl(), 'https://mcp.acesapi.com/v1/get_schedule')
  assert.equal(ACES_SCHEDULE_DAYS, 3)
})

test('a missing key never calls AcesAPI', async () => {
  let calls = 0
  const fetchImpl: typeof fetch = async () => {
    calls += 1
    return new Response('{}', { status: 200 })
  }
  const result = await loadUpcomingTennis({ key: '  ', fetchImpl })
  assert.equal(result.ok, false)
  assert.equal(calls, 0)
})

test('the schedule posts the key as a header and stops after a rejected key', async () => {
  const seen: { url: string; header: string | null; body: string }[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers)
    seen.push({
      url: String(input),
      header: headers.get('x-api-key'),
      body: String(init?.body || ''),
    })
    return new Response(JSON.stringify({ error: 'nope' }), {
      status: 401,
      headers: { 'X-Credits-Remaining': '500' },
    })
  }
  const result = await loadUpcomingTennis({ key: 'synthetic-aces-secret', fetchImpl })
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.match(result.error, /rejected the key/)
    assert.doesNotMatch(result.error, /synthetic-aces-secret/)
    assert.equal(result.creditsRemaining, 500)
  }
  assert.equal(seen.length, 1)
  assert.equal(seen[0].url, 'https://mcp.acesapi.com/v1/get_schedule')
  assert.equal(seen[0].header, 'synthetic-aces-secret')
  assert.equal(seen[0].url.includes('synthetic-aces-secret'), false)
  assert.equal(seen[0].body.includes('synthetic-aces-secret'), false)
  assert.deepEqual(JSON.parse(seen[0].body), { days: 3, league: 'tennis' })
})

test('ATP is kept when WTA runs out of credits, and a spent first call skips WTA', async () => {
  const leagues: string[] = []
  const fetchImpl: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { league: string }
    leagues.push(body.league)
    if (body.league === 'wta') {
      return new Response('{}', { status: 402, headers: { 'X-Credits-Remaining': '0' } })
    }
    return new Response(JSON.stringify({
      data: {
        tour: 'ATP',
        days: 3,
        matches: [{
          match_id: '1',
          player1: 'Alexander Zverev',
          player2: 'Quentin Halys',
          tournament: 'Rolex Shanghai Masters',
          starts_at: '2026-10-11T10:00:00.000Z',
          status: 'scheduled',
        }],
      },
    }), {
      status: 200,
      headers: { 'X-Credits-Used': '2', 'X-Credits-Remaining': '498' },
    })
  }
  const partial = await loadUpcomingTennis({ key: 'synthetic-aces-secret', fetchImpl })
  assert.equal(partial.ok, true)
  if (partial.ok) {
    assert.equal(partial.tours.length, 1)
    assert.equal(partial.tours[0].matches[0].player1, 'Alexander Zverev')
    assert.equal(partial.creditsUsed, 2)
    assert.equal(partial.creditsRemaining, 0)
    assert.match(partial.notice, /no credits/)
  }
  assert.deepEqual(leagues, ['tennis', 'wta'])

  const spent: string[] = []
  const spentResult = await loadUpcomingTennis({
    key: 'synthetic-aces-secret',
    fetchImpl: async (_input, init) => {
      spent.push(JSON.parse(String(init?.body)).league)
      return new Response('{}', { status: 402, headers: { 'X-Credits-Remaining': '0' } })
    },
  })
  assert.equal(spentResult.ok, false)
  assert.deepEqual(spent, ['tennis'])

  const both = await fetchAcesSchedule({
    key: 'synthetic-aces-secret',
    league: 'wta',
    fetchImpl: async () => new Response(JSON.stringify({
      data: { tour: 'WTA', days: 3, matches: [] },
    }), { status: 200, headers: { 'X-Credits-Used': '2', 'X-Credits-Remaining': '496' } }),
  })
  assert.equal(both.ok, true)
  if (both.ok) {
    assert.equal(both.schedule.tour, 'WTA')
    assert.equal(both.schedule.league, 'wta')
  }
})

function memoryStore() {
  const data = new Map<string, string>()
  return {
    data,
    getItem(key: string) { return data.get(key) ?? null },
    setItem(key: string, value: string) { data.set(key, value) },
  }
}

test('tennis moneylines use the close and keep every quoted book', () => {
  const parsed = parseAcesOdds({
    data: {
      matches: [{
        match_id: '184930',
        status: 'scheduled',
        starts_at: '2026-10-11T10:00:00.000Z',
        books: [
          { book: 'BetMGM', book_key: 'betmgm', p1_open: 100, p1_close: 130, p2_open: -140, p2_close: -150, captured_at: '2026-10-10T12:00:00.000Z' },
          { book: '888sport', book_key: 'sport888', p1_open: -110, p1_close: null, p2_close: '-105', captured_at: '2026-10-10T18:00:00.000Z' },
          { book: 'BetMGM', book_key: 'betmgm', p1_close: 110, p2_close: -140, captured_at: '2026-10-10T08:00:00.000Z' },
          { book: 'DraftKings', book_key: 'draftkings', p1_close: 140, captured_at: '2026-10-10T18:00:00.000Z' },
        ],
      }, {
        match_id: 'done',
        status: 'final',
        player1: 'Old',
        player2: 'Match',
        books: [
          { book: 'BetMGM', p1_close: 200, p2_close: -200 },
          { book: '888sport', p1_close: 180, p2_close: -180 },
        ],
      }],
    },
  })
  assert.equal(parsed.matches[0].books.find(book => book.book === 'BetMGM')?.player1Price, 130)
  assert.equal(parsed.matches[0].books.find(book => book.book === '888sport')?.player1Price, -110)
  const rows = tennisMoneylineRows([{
    matchId: '184930',
    tour: 'ATP',
    player1: 'Alexander Zverev',
    player2: 'Quentin Halys',
    startsAt: '2026-10-11T10:00:00.000Z',
    status: 'scheduled',
    books: parsed.matches[0].books,
  }, {
    matchId: 'done',
    tour: 'ATP',
    player1: 'Old',
    player2: 'Match',
    startsAt: '2026-10-10T10:00:00.000Z',
    status: 'final',
    books: parsed.matches[1].books,
  }])
  assert.equal(rows.length, 2)
  const zverev = rows.find(row => row.betType === 'Alexander Zverev')
  assert.ok(zverev)
  assert.equal(zverev.market, 'Moneyline')
  assert.equal(zverev.bestBook, 'DraftKings')
  assert.equal(zverev.bestOdds, 140)
  assert.equal(zverev.worstBook, '888sport')
  assert.equal(zverev.worstOdds, -110)
  assert.equal(zverev.spread, 250)
  assert.equal(zverev.sportTitle, 'ATP')
  assert.deepEqual(zverev.allBookOdds.map(book => book.book), ['DraftKings', 'BetMGM', '888sport'])
  assert.equal(rows.some(row => row.betType === 'Old'), false)
  assert.equal(acesOddsUrl(), 'https://mcp.acesapi.com/v1/get_odds')
  assert.equal(ACES_ODDS_CREDITS, 5)
  assert.equal(ACES_MAX_ODDS_CALLS, 6)
  assert.equal(SPORTS.map(sport => sport.key as string).includes(TENNIS_SPORT_KEY), false)
  assert.equal(readBoardLink('?sport=tennis&tab=discrepancies').sport, 'tennis')
  assert.equal(readBoardLink('?sport=curling').sport, undefined)
})

test('line shop loads each tournament once, caches it, and stops when credits run out', async () => {
  const calls: { url: string; header: string | null; body: string }[] = []
  const store = memoryStore()
  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers)
    const url = String(input)
    const body = String(init?.body || '')
    calls.push({ url, header: headers.get('x-api-key'), body })
    const parsed = JSON.parse(body) as { league?: string; tournament_id?: string }
    if (url.endsWith('/get_schedule')) {
      const match = parsed.league === 'wta'
        ? {
          match_id: 'w1',
          tournament_id: 'wta-1',
          player1: 'Iga Swiatek',
          player2: 'Coco Gauff',
          starts_at: '2026-10-12T14:00:00.000Z',
          status: 'scheduled',
        }
        : {
          match_id: 'a1',
          tournament_id: 'atp-1',
          player1: 'Alexander Zverev',
          player2: 'Quentin Halys',
          starts_at: '2026-10-11T10:00:00.000Z',
          status: 'scheduled',
        }
      return new Response(JSON.stringify({ data: { tour: parsed.league === 'wta' ? 'WTA' : 'ATP', days: 3, matches: [match] } }), {
        status: 200,
        headers: { 'X-Credits-Used': '2', 'X-Credits-Remaining': parsed.league === 'wta' ? '496' : '498' },
      })
    }
    if (parsed.tournament_id === 'wta-1') {
      return new Response('{}', { status: 402, headers: { 'X-Credits-Remaining': '0' } })
    }
    return new Response(JSON.stringify({
      data: {
        matches: [{
          match_id: 'a1',
          status: 'scheduled',
          books: [
            { book: 'BetMGM', book_key: 'betmgm', p1_close: 130, p2_close: -150 },
            { book: '888sport', book_key: 'sport888', p1_close: -110, p2_close: -105 },
          ],
        }],
      },
    }), { status: 200, headers: { 'X-Credits-Used': '5', 'X-Credits-Remaining': '491' } })
  }

  const now = Date.parse('2026-10-10T12:00:00.000Z')
  const first = await loadTennisLineShop({
    key: 'synthetic-aces-secret',
    now,
    fetchImpl,
    storage: store,
  })
  assert.equal(first.ok, true)
  if (!first.ok) return
  assert.equal(first.cached, false)
  assert.equal(first.rows.length, 2)
  assert.equal(first.rows[0].awayTeam, 'Alexander Zverev')
  assert.equal(first.rows.some(row => row.bestBook === 'BetMGM' || row.bestBook === '888sport'), true)
  assert.match(first.notice, /no credits/)
  assert.equal(first.creditsRemaining, 0)
  assert.deepEqual(calls.map(call => call.url), [
    'https://mcp.acesapi.com/v1/get_schedule',
    'https://mcp.acesapi.com/v1/get_schedule',
    'https://mcp.acesapi.com/v1/get_odds',
    'https://mcp.acesapi.com/v1/get_odds',
  ])
  assert.deepEqual(calls.map(call => JSON.parse(call.body).league), ['tennis', 'wta', 'tennis', 'wta'])
  assert.equal(calls.every(call => call.header === 'synthetic-aces-secret'), true)
  assert.equal(calls.some(call => call.url.includes('synthetic-aces-secret') || call.body.includes('synthetic-aces-secret')), false)
  const cachedRaw = store.getItem(ACES_SHOP_CACHE_KEY) || ''
  assert.equal(cachedRaw.includes('synthetic-aces-secret'), false)
  assert.equal(tennisShopCacheAge('synthetic-aces-secret', now + 1000, store), 1000)
  assert.equal(peekTennisCreditsRemaining('synthetic-aces-secret', store), 0)
  assert.equal(tennisShopCacheAge('synthetic-aces-secret', now + 31 * 60 * 1000, store), null)
  assert.equal(peekTennisCreditsRemaining('synthetic-aces-secret', store), 0)
  assert.equal(calls.length, 4)

  const second = await loadTennisLineShop({
    key: 'synthetic-aces-secret',
    now: now + 1000,
    fetchImpl,
    storage: store,
  })
  assert.equal(second.ok, true)
  if (second.ok) assert.equal(second.cached, true)
  assert.equal(calls.length, 4)

  const otherKey = await loadTennisLineShop({
    key: 'synthetic-aces-other',
    now: now + 1000,
    fetchImpl: async () => new Response('{}', { status: 401 }),
    storage: store,
  })
  assert.equal(otherKey.ok, false)

  const empty = await loadTennisLineShop({
    key: '   ',
    fetchImpl,
    storage: store,
  })
  assert.equal(empty.ok, false)
  assert.equal(calls.length, 4)
})

test('a spent odds call does not request the next tournament', async () => {
  const leagues: string[] = []
  const result = await loadTennisLineShop({
    key: 'synthetic-aces-secret',
    storage: memoryStore(),
    fetchImpl: async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { league?: string; tournament_id?: string }
      leagues.push(body.tournament_id || body.league || '')
      if (body.tournament_id) {
        return new Response('{}', { status: 402, headers: { 'X-Credits-Remaining': '0' } })
      }
      return new Response(JSON.stringify({
        data: {
          tour: body.league === 'wta' ? 'WTA' : 'ATP',
          days: 3,
          matches: [{
            match_id: body.league === 'wta' ? 'w1' : 'a1',
            tournament_id: body.league === 'wta' ? 'wta-9' : 'atp-9',
            player1: 'Player One',
            player2: 'Player Two',
            starts_at: body.league === 'wta' ? '2026-10-12T00:00:00.000Z' : '2026-10-11T00:00:00.000Z',
            status: 'scheduled',
          }],
        },
      }), { status: 200, headers: { 'X-Credits-Used': '2', 'X-Credits-Remaining': '10' } })
    },
  })
  assert.equal(result.ok, false)
  if (!result.ok) assert.match(result.error, /no credits/)
  assert.deepEqual(leagues, ['tennis', 'wta', 'atp-9'])
})
