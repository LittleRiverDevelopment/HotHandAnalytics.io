import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { peekLatestRemainingRequests } from './odds-api'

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

test('the credit balance is the newest stored remaining and does not call The Odds API', () => {
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input))
    throw new Error('Synthetic odds host')
  }) as typeof fetch

  storage.setItem('linesnipe_odds_cache', JSON.stringify({
    nba: { data: [], timestamp: 100, remainingRequests: 40 },
    nfl: { data: [], timestamp: 200, remainingRequests: 37 },
  }))
  storage.setItem('linesnipe_alt_odds_cache', JSON.stringify({
    alt: { data: { id: 'g' }, timestamp: 150, remainingRequests: 39 },
  }))
  assert.equal(peekLatestRemainingRequests(), 37)

  storage.setItem('linesnipe_alt_odds_cache', JSON.stringify({
    alt: { data: { id: 'g' }, timestamp: 250, remainingRequests: 0 },
  }))
  assert.equal(peekLatestRemainingRequests(), 0)
  assert.equal(calls.length, 0)
})

test('a missing or unreadable balance stays hidden', () => {
  assert.equal(peekLatestRemainingRequests(), null)
  storage.setItem('linesnipe_odds_cache', '{')
  assert.equal(peekLatestRemainingRequests(), null)
})
