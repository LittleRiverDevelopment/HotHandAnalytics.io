import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readBoardLink } from './board-link'
import {
  bothSideFills,
  buildFullOdds,
  featuredOddsQuery,
  filterFullOddsGames,
  formatQuotePoint,
  fullOddsFromTennisRows,
  fullOddsTakeTarget,
  missingCacheMessage,
  readCachedFullOdds,
} from './full-odds'
import { ODDS_API_BOOKMAKERS, type LineDiscrepancy, type OddsEvent } from './types'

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

const KICK = '2026-12-16T02:00:00.000Z'

function game(): OddsEvent {
  return {
    id: 'cache-game',
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: KICK,
    home_team: 'Cache Hosts',
    away_team: 'Cache Guests',
    bookmakers: [
      {
        key: 'draftkings',
        title: 'DraftKings',
        last_update: KICK,
        markets: [
          {
            key: 'h2h',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: 150 },
              { name: 'Cache Hosts', price: -170 },
            ],
          },
          {
            key: 'spreads',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: -110, point: 3.5 },
              { name: 'Cache Hosts', price: -105, point: -3.5 },
            ],
          },
          {
            key: 'totals',
            last_update: KICK,
            outcomes: [
              { name: 'Over', price: -108, point: 220.5 },
              { name: 'Under', price: -112, point: 220.5 },
            ],
          },
          {
            key: 'alternate_spreads',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: 180, point: 10.5 },
              { name: 'Cache Hosts', price: -220, point: -10.5 },
            ],
          },
        ],
      },
      {
        key: 'fanduel',
        title: 'FanDuel',
        last_update: KICK,
        markets: [
          {
            key: 'spreads',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: -108, point: 4 },
              { name: 'Cache Hosts', price: -112, point: -4 },
            ],
          },
          {
            key: 'h2h',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: 145 },
              { name: 'Cache Hosts', price: -165 },
            ],
          },
        ],
      },
      {
        key: 'polymarket_us',
        title: 'Polymarket US',
        last_update: KICK,
        markets: [
          {
            key: 'h2h',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: 140 },
              { name: 'Cache Hosts', price: -160 },
            ],
          },
        ],
      },
      {
        key: 'pinnacle',
        title: 'Pinnacle',
        last_update: KICK,
        markets: [
          {
            key: 'h2h',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: 148 },
              { name: 'Cache Hosts', price: -162 },
            ],
          },
          {
            key: 'spreads',
            last_update: KICK,
            outcomes: [
              { name: 'Cache Guests', price: -104, point: 3.5 },
              { name: 'Cache Hosts', price: -106, point: -3.5 },
            ],
          },
          {
            key: 'totals',
            last_update: KICK,
            outcomes: [
              { name: 'Over', price: -102, point: 221 },
              { name: 'Under', price: -108, point: 221 },
            ],
          },
        ],
      },
    ],
  }
}

function seedNba(events: OddsEvent[]) {
  const cacheKey = `basketball_nba-h2h,spreads,totals-${ODDS_API_BOOKMAKERS.join('+')}`
  storage.setItem('linesnipe_odds_cache', JSON.stringify({
    [cacheKey]: { data: events, timestamp: Date.now() },
  }))
}

test('a price opens that book, pinnacle is never the bet, and tennis does not invent a link', () => {
  const event = game()
  event.bookmakers[0].markets[0].outcomes[0].link = 'https://sportsbook.draftkings.com/event/cache-bet'
  const [board] = buildFullOdds([event])
  const draftkings = board.books.find(book => book.bookKey === 'draftkings')
  const pinnacle = board.books.find(book => book.bookKey === 'pinnacle')
  assert.equal(draftkings?.moneyline['Cache Guests'].link, 'https://sportsbook.draftkings.com/event/cache-bet')
  assert.deepEqual(fullOddsTakeTarget({
    bookKey: 'draftkings',
    book: 'DraftKings',
    link: draftkings?.moneyline['Cache Guests'].link,
    tennis: false,
  }), { take: true, link: 'https://sportsbook.draftkings.com/event/cache-bet' })
  assert.deepEqual(fullOddsTakeTarget({
    bookKey: 'fanduel',
    book: 'FanDuel',
    tennis: false,
  }), { take: true })
  assert.deepEqual(fullOddsTakeTarget({
    bookKey: 'pinnacle',
    book: 'Pinnacle',
    link: 'https://www.pinnacle.com/en/event',
    tennis: false,
  }), { take: false })
  assert.equal(pinnacle?.bookKey, 'pinnacle')
  assert.deepEqual(fullOddsTakeTarget({
    bookKey: 'betmgm',
    book: 'BetMGM',
    tennis: true,
  }), { take: false })
  assert.deepEqual(fullOddsTakeTarget({
    bookKey: 'betmgm',
    book: 'BetMGM',
    link: 'not a url',
    tennis: true,
  }), { take: false })
  assert.deepEqual(fullOddsTakeTarget({
    bookKey: 'betmgm',
    book: 'BetMGM',
    link: 'https://sports.betmgm.com/event/tennis-bet',
    tennis: true,
  }), { take: true, link: 'https://sports.betmgm.com/event/tennis-bet' })
})

test('fill both sides needs two different links at that book', () => {
  const event = game()
  const draftkingsBook = event.bookmakers[0]
  const moneyline = draftkingsBook.markets.find(market => market.key === 'h2h')
  assert.ok(moneyline)
  moneyline.outcomes[0].link = 'https://sportsbook.draftkings.com/bet/guests'
  moneyline.outcomes[1].link = 'https://sportsbook.draftkings.com/bet/hosts'
  const spread = draftkingsBook.markets.find(market => market.key === 'spreads')
  assert.ok(spread)
  spread.outcomes[0].link = 'https://sportsbook.draftkings.com/bet/spread-guests'
  spread.outcomes[1].link = 'https://sportsbook.draftkings.com/bet/spread-hosts'
  const [board] = buildFullOdds([event])
  const draftkings = board.books.find(book => book.bookKey === 'draftkings')
  const pinnacle = board.books.find(book => book.bookKey === 'pinnacle')
  const fanduel = board.books.find(book => book.bookKey === 'fanduel')
  assert.ok(draftkings && pinnacle && fanduel)

  assert.deepEqual(
    bothSideFills(draftkings, board.sides, ['moneyline', 'spread', 'total'], false).map(fill => fill.market),
    ['moneyline', 'spread']
  )
  assert.deepEqual(
    bothSideFills(draftkings, board.sides, ['moneyline'], false)[0].urls,
    ['https://sportsbook.draftkings.com/bet/guests', 'https://sportsbook.draftkings.com/bet/hosts']
  )
  assert.deepEqual(bothSideFills(pinnacle, board.sides, ['moneyline'], false), [])
  assert.deepEqual(bothSideFills(fanduel, board.sides, ['moneyline'], false), [])

  moneyline.outcomes[1].link = moneyline.outcomes[0].link
  const [sameLink] = buildFullOdds([event])
  const sameBook = sameLink.books.find(book => book.bookKey === 'draftkings')
  assert.ok(sameBook)
  assert.deepEqual(bothSideFills(sameBook, sameLink.sides, ['moneyline'], false), [])
})

test('the featured pull stays 10 books, 3 markets, and no alt lines', () => {
  const query = featuredOddsQuery()
  const books = query.split('bookmakers=')[1].split('&')[0].split(',')
  assert.equal(books.length, 10)
  assert.deepEqual(books, [...ODDS_API_BOOKMAKERS])
  assert.match(query, /markets=h2h,spreads,totals/)
  assert.equal(query.includes('alternate_'), false)
  assert.equal(query.includes('regions='), false)
  assert.equal(query.includes('fanatics'), false)
})

test('every cached book keeps its own point and price, and alt lines stay off', () => {
  const [board] = buildFullOdds([game()])
  assert.deepEqual(board.books.map(book => book.bookKey), ['draftkings', 'fanduel', 'polymarket_us', 'pinnacle'])
  assert.equal(board.books.some(book => book.bookKey === 'fanatics'), false)

  const draftkings = board.books[0]
  assert.equal(draftkings.moneyline['Cache Guests'].price, 150)
  assert.equal(draftkings.moneyline['Cache Guests'].point, undefined)
  assert.equal(draftkings.spread['Cache Guests'].point, 3.5)
  assert.equal(draftkings.spread['Cache Guests'].price, -110)
  assert.equal(draftkings.spread['Cache Hosts'].point, -3.5)
  assert.equal(draftkings.total.Over.point, 220.5)
  assert.equal(draftkings.total.Over.price, -108)
  assert.equal(Object.values(draftkings.spread).some(quote => quote.point === 10.5), false)
  assert.equal(Object.values(draftkings.moneyline).some(quote => quote.price === 180), false)

  const fanduel = board.books[1]
  assert.equal(fanduel.spread['Cache Guests'].point, 4)
  assert.equal(fanduel.spread['Cache Guests'].price, -108)
  assert.equal(fanduel.total.Over, undefined)

  const polymarket = board.books[2]
  assert.equal(polymarket.moneyline['Cache Guests'].price, 140)
  assert.equal(polymarket.spread['Cache Guests'], undefined)
  assert.equal(polymarket.total.Over, undefined)

  assert.equal(formatQuotePoint(3.5, 'spread'), '+3.5')
  assert.equal(formatQuotePoint(-3.5, 'spread'), '-3.5')
  assert.equal(formatQuotePoint(220.5, 'total'), '220.5')
})

test('market, book, and live filters only hide rows', () => {
  const board = buildFullOdds([game()])
  const spread = filterFullOddsGames(board, { market: 'spread' })
  assert.equal(spread.length, 1)
  assert.equal(spread[0].sides.moneyline.length, 0)
  assert.equal(spread[0].sides.total.length, 0)
  assert.equal(spread[0].books.some(book => book.book === 'Polymarket US'), false)
  assert.equal(spread[0].books.find(book => book.book === 'FanDuel')?.spread['Cache Guests'].point, 4)

  const polymarketSpread = filterFullOddsGames(board, { market: 'spread', book: 'Polymarket US' })
  assert.equal(polymarketSpread.length, 0)
  const polymarketMoneyline = filterFullOddsGames(board, { market: 'moneyline', book: 'Polymarket US' })
  assert.equal(polymarketMoneyline.length, 1)
  assert.equal(polymarketMoneyline[0].books.length, 1)
  assert.equal(polymarketMoneyline[0].books[0].moneyline['Cache Guests'].price, 140)

  const started = Date.parse(KICK) + 60_000
  assert.equal(filterFullOddsGames(board, { showLive: false, now: started }).length, 0)
  assert.equal(filterFullOddsGames(board, { showLive: true, now: started }).length, 1)
  assert.equal(filterFullOddsGames(board, { showLive: false, now: Date.parse(KICK) - 60_000 }).length, 1)
})

test('tennis cache is moneylines from the books already quoted', () => {
  const rows: LineDiscrepancy[] = [
    {
      eventId: 'a1:Alexander Zverev',
      homeTeam: 'Quentin Halys',
      awayTeam: 'Alexander Zverev',
      market: 'Moneyline',
      betType: 'Alexander Zverev',
      bestOdds: 130,
      bestBook: 'BetMGM',
      worstOdds: -110,
      worstBook: '888sport',
      spread: 240,
      confidenceScore: 40,
      commenceTime: KICK,
      allBookOdds: [
        { book: 'BetMGM', odds: 130 },
        { book: '888sport', odds: -110 },
      ],
      sportTitle: 'ATP',
    },
    {
      eventId: 'a1:Quentin Halys',
      homeTeam: 'Quentin Halys',
      awayTeam: 'Alexander Zverev',
      market: 'Moneyline',
      betType: 'Quentin Halys',
      bestOdds: -105,
      bestBook: '888sport',
      worstOdds: -150,
      worstBook: 'BetMGM',
      spread: 45,
      confidenceScore: 30,
      commenceTime: KICK,
      allBookOdds: [
        { book: '888sport', odds: -105 },
        { book: 'BetMGM', odds: -150 },
      ],
      sportTitle: 'ATP',
    },
  ]
  const [match] = fullOddsFromTennisRows(rows)
  assert.deepEqual(match.books.map(book => book.book), ['BetMGM', '888sport'])
  assert.equal(match.books[0].moneyline['Alexander Zverev'].price, 130)
  assert.equal(match.books[1].moneyline['Quentin Halys'].price, -105)
  assert.equal(match.sides.spread.length, 0)
  assert.equal(match.sides.total.length, 0)
  assert.equal(match.books.some(book => book.book === 'Fanatics'), false)
})

test('opening and filtering the cached sport does not call The Odds API or Aces', () => {
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input))
    throw new Error('Synthetic odds host')
  }) as typeof fetch

  seedNba([game()])
  const cached = readCachedFullOdds('basketball_nba')
  assert.equal(cached.cached, true)
  assert.equal(cached.games.length, 1)
  assert.equal(cached.games[0].awayTeam, 'Cache Guests')
  filterFullOddsGames(cached.games, { market: 'total', book: 'Pinnacle' })
  filterFullOddsGames(cached.games, { market: 'moneyline' })

  const missing = readCachedFullOdds('icehockey_nhl')
  assert.equal(missing.cached, false)
  assert.equal(missing.games.length, 0)
  assert.match(missingCacheMessage('NHL'), /Refresh it on Line Shop/)

  const tennis = readCachedFullOdds('tennis')
  assert.equal(tennis.cached, false)
  assert.equal(calls.length, 0)
  assert.equal(readBoardLink('?tab=odds&sport=basketball_nba').tab, 'odds')
})
