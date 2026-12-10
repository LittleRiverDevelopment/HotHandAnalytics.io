import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { OddsEvent } from './types'
import {
  MAX_HISTORY,
  bestBettableQuote,
  canSave,
  clvPoints,
  newPick,
  observePicks,
  summarize,
  type OddsSnapshot,
  type PickInput,
} from './watchlist'
import { pickFromEv, pickFromLineShop } from './pick-inputs'
import { findEVBets, findLineDiscrepancies } from './odds-utils'

const KICK = Date.parse('2026-12-13T18:00:00.000Z')
const SAVED_AT = Date.parse('2026-12-10T18:00:00.000Z')

function board(price: number, book = 'draftkings', title = 'DraftKings', point = 3, market = 'spreads'): OddsEvent {
  return {
    id: 'nfl-1',
    sport_key: 'americanfootball_nfl',
    sport_title: 'NFL',
    commence_time: new Date(KICK).toISOString(),
    home_team: 'Buffalo Bills',
    away_team: 'Kansas City Chiefs',
    bookmakers: [
      {
        key: book,
        title,
        last_update: '',
        markets: [{
          key: market,
          last_update: '',
          outcomes: [
            { name: 'Kansas City Chiefs', price, point },
            { name: 'Buffalo Bills', price: -110, point: -point },
          ],
        }],
      },
      {
        key: 'pinnacle',
        title: 'Pinnacle',
        last_update: '',
        markets: [{
          key: market,
          last_update: '',
          outcomes: [
            { name: 'Kansas City Chiefs', price: 200, point },
            { name: 'Buffalo Bills', price: -240, point: -point },
          ],
        }],
      },
    ],
  }
}

function snap(at: number, event: OddsEvent): OddsSnapshot {
  return { sportKey: 'americanfootball_nfl', timestamp: at, events: [event] }
}

const input: PickInput = {
  sportKey: 'americanfootball_nfl',
  sportTitle: 'NFL',
  eventId: 'nfl-1',
  matchup: 'Kansas City Chiefs @ Buffalo Bills',
  commenceTime: new Date(KICK).toISOString(),
  kind: 'spreads',
  name: 'Kansas City Chiefs',
  point: 3,
  label: 'Kansas City Chiefs +3',
  source: 'Model',
  price: -110,
  book: 'DraftKings',
}

test('a pick saves only before kickoff', () => {
  assert.equal(canSave(input.commenceTime, SAVED_AT), true)
  assert.equal(canSave(input.commenceTime, KICK), false)
})

test('the best price ignores Pinnacle and matches the exact number', () => {
  assert.deepEqual(bestBettableQuote(board(-105), 'spreads', 'Kansas City Chiefs', 3), { price: -105, book: 'DraftKings' })
  assert.equal(bestBettableQuote(board(-105), 'spreads', 'Kansas City Chiefs', 3.5), null)
  assert.equal(bestBettableQuote(board(-105, 'pinnacle', 'Pinnacle'), 'spreads', 'Kansas City Chiefs', 3), null)
})

test('newer snapshots record changes, and older or same prices add nothing', () => {
  const pick = newPick(input, SAVED_AT)
  const [after] = observePicks([pick], [
    snap(SAVED_AT - 60_000, board(-130)),
    snap(SAVED_AT + 60_000, board(-110)),
    snap(SAVED_AT + 120_000, board(-120)),
    snap(SAVED_AT + 180_000, board(-125)),
  ], SAVED_AT + 200_000)
  assert.deepEqual(after.history.map(row => row.price), [-120, -125])
  assert.equal(after.lastSeenAt, SAVED_AT + 180_000)
  assert.equal(after.closing, undefined)
})

test('an alternate line is tracked at the same number', () => {
  const pick = newPick(input, SAVED_AT)
  const [after] = observePicks([pick], [snap(SAVED_AT + 60_000, board(-102, 'fanduel', 'FanDuel', 3, 'alternate_spreads'))], SAVED_AT + 70_000)
  assert.deepEqual(after.history[0], { at: SAVED_AT + 60_000, price: -102, book: 'FanDuel' })
})

test('kickoff closes the pick at the last price seen before the start', () => {
  const pick = newPick(input, SAVED_AT)
  const [closed] = observePicks([pick], [
    snap(KICK - 600_000, board(-125)),
    snap(KICK + 60_000, board(+150)),
  ], KICK + 120_000)
  assert.deepEqual(closed.closing, { at: KICK - 600_000, price: -125, book: 'DraftKings' })
  const [again] = observePicks([closed], [snap(KICK + 300_000, board(-200))], KICK + 400_000)
  assert.deepEqual(again, closed)
})

test('a pick never seen again closes at the saved price', () => {
  const [closed] = observePicks([newPick(input, SAVED_AT)], [], KICK + 1)
  assert.deepEqual(closed.closing, { at: SAVED_AT, price: -110, book: 'DraftKings' })
})

test('history keeps the newest thirty changes', () => {
  const snapshots = Array.from({ length: 40 }, (_, index) => snap(SAVED_AT + (index + 1) * 1000, board(index % 2 === 0 ? -111 : -112)))
  const [after] = observePicks([newPick(input, SAVED_AT)], snapshots, SAVED_AT + 50_000)
  assert.equal(after.history.length, MAX_HISTORY)
  assert.equal(after.history[MAX_HISTORY - 1].at, SAVED_AT + 40_000)
})

test('CLV is positive when the close is shorter than the saved price', () => {
  assert.ok(clvPoints(-110, -125) > 0)
  assert.ok(clvPoints(150, 130) > 0)
  assert.ok(clvPoints(-110, -105) < 0)
  assert.equal(clvPoints(-110, -110), 0)
})

test('the summary counts closed picks, picks that beat the close, and the average', () => {
  const open = newPick(input, SAVED_AT)
  const beat = { ...newPick({ ...input, eventId: 'a' }, SAVED_AT), closing: { at: KICK, price: -125, book: 'DraftKings' } }
  const lost = { ...newPick({ ...input, eventId: 'b' }, SAVED_AT), closing: { at: KICK, price: -105, book: 'DraftKings' } }
  const summary = summarize([open, beat, lost])
  assert.equal(summary.saved, 3)
  assert.equal(summary.watching, 1)
  assert.equal(summary.closed, 2)
  assert.equal(summary.beatClose, 1)
  assert.ok(summary.averageClv != null)
})

test('Line Shop and Positive EV rows carry the exact pick, and Line Shop saves a bettable book', () => {
  const event = board(-105)
  event.bookmakers.splice(1, 0, {
    key: 'fanduel',
    title: 'FanDuel',
    last_update: '',
    markets: [{
      key: 'spreads',
      last_update: '',
      outcomes: [
        { name: 'Kansas City Chiefs', price: -120, point: 3 },
        { name: 'Buffalo Bills', price: -100, point: -3 },
      ],
    }],
  })
  const shop = findLineDiscrepancies([event]).find(row => row.betType === 'Kansas City Chiefs +3')!
  const fromShop = pickFromLineShop(shop)!
  assert.equal(fromShop.kind, 'spreads')
  assert.equal(fromShop.name, 'Kansas City Chiefs')
  assert.equal(fromShop.point, 3)
  assert.equal(fromShop.book, 'DraftKings')
  assert.equal(fromShop.price, -105)

  const ev = findEVBets([event], -1).find(row => row.selection === 'Kansas City Chiefs +3')!
  const fromEv = pickFromEv(ev)!
  assert.equal(fromEv.sportKey, 'americanfootball_nfl')
  assert.equal(fromEv.source, 'Positive EV')
})

test('a row from an untracked feed has no save', () => {
  assert.equal(pickFromLineShop({
    eventId: 't1', homeTeam: 'A', awayTeam: 'B', market: 'Moneyline', betType: 'A', bestOdds: 120, bestBook: 'X',
    worstOdds: 100, worstBook: 'Y', spread: 20, confidenceScore: 50, commenceTime: new Date(KICK).toISOString(),
    allBookOdds: [{ book: 'X', odds: 120 }],
  }), null)
})
