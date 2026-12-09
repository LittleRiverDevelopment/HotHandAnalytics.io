import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { ACES_KEY_STORAGE_KEY, readAcesApiKey, saveAcesApiKey, saveKeyOverrides } from './admin-settings'
import {
  ACES_FREE_MONTHLY_CREDITS,
  ACES_SCHEDULE_DAYS,
  ACES_UPCOMING_CREDITS,
  acesScheduleBody,
  acesScheduleUrl,
  fetchAcesSchedule,
  loadUpcomingTennis,
  parseAcesSchedule,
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
  if (both.ok) assert.equal(both.schedule.tour, 'WTA')
})
