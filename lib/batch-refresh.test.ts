import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { SPORTS } from './types'
import { refreshAllBoardSports } from './odds-api'

class FakeStorage {
  data = new Map<string, string>()
  getItem(key: string) { return this.data.get(key) ?? null }
  setItem(key: string, value: string) { this.data.set(key, value) }
  removeItem(key: string) { this.data.delete(key) }
}

const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const oldSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
const oldFetch = globalThis.fetch
const oldPrimary = process.env.NEXT_PUBLIC_ODDS_API_KEY
let requests: string[]
let nextStatus: (url: string) => number

beforeEach(() => {
  const storage = new FakeStorage()
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: storage, sessionStorage: new FakeStorage() },
  })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: new FakeStorage() })
  process.env.NEXT_PUBLIC_ODDS_API_KEY = 'synthetic-site-primary'
  requests = []
  nextStatus = () => 200
  globalThis.fetch = async input => {
    const url = String(input)
    requests.push(url)
    const status = nextStatus(url)
    const body = status === 200
      ? (url.includes('/scores/') ? '[]' : url.includes('basketball_nba') ? '[{"id":"g1","bookmakers":[]}]' : '[]')
      : '{}'
    return new Response(body, {
      status,
      headers: { 'x-requests-remaining': '40' },
    })
  }
})

afterEach(() => {
  if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
  else Reflect.deleteProperty(globalThis, 'window')
  if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
  if (oldSession) Object.defineProperty(globalThis, 'sessionStorage', oldSession)
  else Reflect.deleteProperty(globalThis, 'sessionStorage')
  globalThis.fetch = oldFetch
  if (oldPrimary === undefined) delete process.env.NEXT_PUBLIC_ODDS_API_KEY
  else process.env.NEXT_PUBLIC_ODDS_API_KEY = oldPrimary
})

test('batch refresh caches every board sport and skips alt lines', async () => {
  const seen: string[] = []
  const result = await refreshAllBoardSports(title => seen.push(title))
  assert.equal(result.stoppedEarly, false)
  assert.equal(result.sports.length, SPORTS.length)
  assert.deepEqual(seen, SPORTS.map(sport => sport.title))
  assert.equal(result.sports[0].status, 'cached')
  assert.equal(result.sports[0].events?.length, 1)
  assert.deepEqual(result.sports[0].scores, [])
  assert.equal(result.sports.filter(sport => sport.status === 'empty').length, SPORTS.length - 1)
  const oddsCalls = requests.filter(url => url.includes('/odds/'))
  const scoreCalls = requests.filter(url => url.includes('/scores/'))
  assert.equal(oddsCalls.length, SPORTS.length)
  assert.equal(scoreCalls.length, SPORTS.length)
  assert.equal(requests.some(url => url.includes('alternate_')), false)
  assert.ok(oddsCalls.every(url => url.includes('bookmakers=')))
})

test('batch refresh stops when the key is rate limited', async () => {
  nextStatus = url => url.includes('basketball_ncaab') ? 429 : 200
  const result = await refreshAllBoardSports()
  assert.equal(result.stoppedEarly, true)
  assert.equal(result.stopReason, 'API rate limit exceeded')
  assert.equal(result.sports.at(-1)?.key, 'basketball_ncaab')
  assert.equal(requests.some(url => url.includes('americanfootball_nfl')), false)
})
