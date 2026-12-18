import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MOCK_EVENTS } from './mock-data'
import type { Bookmaker, OddsEvent } from './types'
import { ODDS_API_BOOKMAKERS } from './types'
import { oddsBooksQuery } from './odds-api'
import {
  calculateNoVigFromPair,
  decimalToAmerican,
  findBestFairBeat,
  findEVBets,
  findLineDiscrepancies,
  findLowHoldMarkets,
  formatEdgeCents,
  impliedProbability,
} from './odds-utils'

const NOW = new Date().toISOString()
const LATER = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString()

function h2h(home: string, away: string, homePrice: number, awayPrice: number) {
  return {
    key: 'h2h',
    last_update: NOW,
    outcomes: [
      { name: home, price: homePrice },
      { name: away, price: awayPrice },
    ],
  }
}

function book(key: string, title: string, markets: Bookmaker['markets']): Bookmaker {
  return { key, title, last_update: NOW, markets }
}

function game(
  id: string,
  home: string,
  away: string,
  bookmakers: Bookmaker[],
): OddsEvent {
  return {
    id,
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: LATER,
    home_team: home,
    away_team: away,
    bookmakers,
  }
}

test('the featured pull stays ten books and does not ask for alt lines', () => {
  assert.equal(ODDS_API_BOOKMAKERS.length, 10)
  const query = oddsBooksQuery(['h2h', 'spreads', 'totals'], { includeLinks: true })
  assert.match(query, /^markets=h2h,spreads,totals&/)
  assert.equal(query.includes('alternate_'), false)
  assert.equal(query.includes('bookmakers='), true)
})

test('the line shop edge stays the best price minus the worst price', () => {
  const rows = findLineDiscrepancies(MOCK_EVENTS)
  assert.ok(rows.length > 0)
  for (const row of rows) {
    assert.equal(row.spread, row.bestOdds - row.worstOdds)
  }
})

test('Pinnacle fair stays its own price when both sides are cached, and the blend sits beside it', () => {
  const bets = findEVBets(MOCK_EVENTS)
  const priced = bets.filter(bet => bet.fairSource === 'pinnacle')
  assert.ok(priced.length > 0)
  assert.ok(priced.some(bet => typeof bet.blendFairOdds === 'number' && bet.blendFairOdds !== bet.fairOdds))
  assert.equal(bets.some(bet => bet.book === 'Pinnacle'), false)
  const shop = findLineDiscrepancies(MOCK_EVENTS).filter(row => row.fairOdds !== undefined && row.blendFairOdds !== undefined)
  assert.ok(shop.length > 0)
})

test('Positive EV uses the no-vig blend when Pinnacle is missing one side', () => {
  const home = 'Golden State Warriors'
  const away = 'Phoenix Suns'
  const event = game('blend-game', home, away, [
    book('draftkings', 'DraftKings', [h2h(home, away, -200, 150)]),
    book('fanduel', 'FanDuel', [h2h(home, away, -200, 155)]),
    book('betmgm', 'BetMGM', [{
      key: 'h2h',
      last_update: NOW,
      outcomes: [{ name: away, price: 180, link: 'https://sports.betmgm.com/event' }],
    }]),
    book('pinnacle', 'Pinnacle', [{
      key: 'h2h',
      last_update: NOW,
      outcomes: [{ name: home, price: -190 }],
    }]),
  ])
  const sunsFair = (
    calculateNoVigFromPair(-200, 150)[1] + calculateNoVigFromPair(-200, 155)[1]
  ) / 2
  const hits = findEVBets([event]).filter(bet => bet.selection === away)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].book, 'BetMGM')
  assert.equal(hits[0].odds, 180)
  assert.equal(hits[0].fairSource, 'blend')
  assert.equal(hits[0].fairOdds, decimalToAmerican(1 / sunsFair))
  assert.equal(hits[0].blendFairOdds, hits[0].fairOdds)
  assert.equal(hits[0].pinnacleLastUpdate, '')
  assert.ok(hits[0].evPercent >= 2)
  assert.ok(impliedProbability(180) < sunsFair)
  assert.equal(findEVBets([event]).some(bet => bet.book === 'Pinnacle'), false)
})

test('a future Pinnacle pair does not fall through to the blend', () => {
  const home = 'Denver Nuggets'
  const away = 'Oklahoma City Thunder'
  const future = new Date(Date.now() + 50 * 60 * 1000).toISOString()
  const event = game('stale-pin', home, away, [
    book('draftkings', 'DraftKings', [h2h(home, away, -110, -110)]),
    book('fanduel', 'FanDuel', [h2h(home, away, -110, -110)]),
    book('betmgm', 'BetMGM', [h2h(home, away, 140, -180)]),
    book('pinnacle', 'Pinnacle', [{
      key: 'h2h',
      last_update: future,
      outcomes: [
        { name: home, price: -110 },
        { name: away, price: -110 },
      ],
    }]),
  ])
  event.bookmakers.find(item => item.key === 'pinnacle')!.last_update = future
  assert.equal(findEVBets([event]).length, 0)
})

test('the share row is the best same-number price that beats Pinnacle fair', () => {
  const home = 'Los Angeles Lakers'
  const away = 'Boston Celtics'
  const event = game('share-game', home, away, [
    book('pinnacle', 'Pinnacle', [
      {
        key: 'spreads',
        last_update: NOW,
        outcomes: [
          { name: away, price: -110, point: 3.5 },
          { name: home, price: -110, point: -3.5 },
        ],
      },
      h2h(home, away, -110, -110),
    ]),
    book('draftkings', 'DraftKings', [{
      key: 'spreads',
      last_update: NOW,
      outcomes: [
        { name: away, price: 130, point: 3.5, link: 'https://sportsbook.draftkings.com/event' },
        { name: home, price: -150, point: -3.5 },
      ],
    }]),
    book('fanduel', 'FanDuel', [
      {
        key: 'spreads',
        last_update: NOW,
        outcomes: [
          { name: away, price: -105, point: 3.5 },
          { name: home, price: -115, point: -3.5 },
        ],
      },
      {
        key: 'spreads',
        last_update: NOW,
        outcomes: [
          { name: away, price: 300, point: 4.5 },
          { name: home, price: -400, point: -4.5 },
        ],
      },
    ]),
    book('betmgm', 'BetMGM', [h2h(home, away, -130, 105)]),
  ])
  const beat = findBestFairBeat([event])
  assert.ok(beat)
  assert.equal(beat.book, 'DraftKings')
  assert.equal(beat.odds, 130)
  assert.equal(beat.selection, 'Boston Celtics +3.5')
  assert.equal(beat.link, 'https://sportsbook.draftkings.com/event')
  assert.equal(beat.book.toLowerCase() === 'pinnacle', false)
  const fair = calculateNoVigFromPair(-110, -110)[0]
  assert.equal(formatEdgeCents(beat.edgeCents), formatEdgeCents((fair - impliedProbability(130)) * 100))
  assert.ok(beat.edgeCents > (fair - impliedProbability(105)) * 100)
})

test('low hold is the game whose two bettable sides take the least juice', () => {
  const tight = game('tight', 'Miami Heat', 'Chicago Bulls', [
    book('draftkings', 'DraftKings', [h2h('Miami Heat', 'Chicago Bulls', -102, -102)]),
    book('fanduel', 'FanDuel', [h2h('Miami Heat', 'Chicago Bulls', -108, -108)]),
    book('pinnacle', 'Pinnacle', [h2h('Miami Heat', 'Chicago Bulls', -101, -101)]),
  ])
  const wide = game('wide', 'Golden State Warriors', 'Phoenix Suns', [
    book('draftkings', 'DraftKings', [h2h('Golden State Warriors', 'Phoenix Suns', -200, 150)]),
    book('fanduel', 'FanDuel', [h2h('Golden State Warriors', 'Phoenix Suns', -200, 155)]),
    book('betmgm', 'BetMGM', [{
      key: 'h2h',
      last_update: NOW,
      outcomes: [{ name: 'Phoenix Suns', price: 180 }],
    }]),
    book('pinnacle', 'Pinnacle', [{
      key: 'h2h',
      last_update: NOW,
      outcomes: [{ name: 'Golden State Warriors', price: -190 }],
    }]),
  ])
  const rows = findLowHoldMarkets([wide, tight])
  assert.equal(rows[0].eventId, 'tight')
  assert.equal(rows[0].market, 'Moneyline')
  assert.ok(rows[0].juicePercent < rows.find(row => row.eventId === 'wide')!.juicePercent)
  assert.deepEqual(rows[0].sides.map(side => side.book), ['DraftKings', 'DraftKings'])
  assert.equal(rows.some(row => row.sides.some(side => side.book === 'Pinnacle')), false)
  const expected = (impliedProbability(-102) * 2 - 1) * 100
  assert.ok(Math.abs(rows[0].juicePercent - expected) < 1e-9)
})

test('the least juice can be the best price on each side from two different books', () => {
  const home = 'Los Angeles Lakers'
  const away = 'Boston Celtics'
  const event = game('cross', home, away, [
    book('draftkings', 'DraftKings', [{
      key: 'spreads',
      last_update: NOW,
      outcomes: [
        { name: away, price: 130, point: 3.5 },
        { name: home, price: -150, point: -3.5 },
      ],
    }]),
    book('fanduel', 'FanDuel', [{
      key: 'spreads',
      last_update: NOW,
      outcomes: [
        { name: away, price: -105, point: 3.5 },
        { name: home, price: -115, point: -3.5 },
      ],
    }]),
    book('pinnacle', 'Pinnacle', [{
      key: 'spreads',
      last_update: NOW,
      outcomes: [
        { name: away, price: -110, point: 3.5 },
        { name: home, price: -110, point: -3.5 },
      ],
    }]),
  ])
  const tight = game('tight-2', 'Miami Heat', 'Chicago Bulls', [
    book('draftkings', 'DraftKings', [h2h('Miami Heat', 'Chicago Bulls', -102, -102)]),
  ])
  const rows = findLowHoldMarkets([tight, event])
  assert.equal(rows[0].eventId, 'cross')
  assert.equal(rows[0].market, 'Spread')
  assert.deepEqual(rows[0].sides.map(side => `${side.book} ${side.odds}`).sort(), ['DraftKings 130', 'FanDuel -115'])
  assert.ok(rows[0].juicePercent < 0)
  assert.ok(rows[0].juicePercent < rows.find(row => row.eventId === 'tight-2')!.juicePercent)
})
