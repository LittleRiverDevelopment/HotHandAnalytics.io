import { peekTennisShopRows, tennisShopCacheAge } from './aces-api'
import { readAcesApiKey } from './admin-settings'
import { getCacheAge, oddsBooksQuery, peekCachedOdds } from './odds-api'
import { findMatchingScore } from './odds-utils'
import { includeMatchup } from './show-live-matchups'
import { ODDS_API_BOOKMAKERS, TENNIS_SPORT_KEY, type BoardSportKey, type LineDiscrepancy, type OddsEvent, type ScoreEvent } from './types'

/** Featured markets only. Alternate spreads and totals are left off this board. */
export type FullOddsMarket = 'moneyline' | 'spread' | 'total'
export type FullOddsMarketFilter = 'all' | FullOddsMarket

const FEATURED_MARKET: Record<string, FullOddsMarket> = {
  h2h: 'moneyline',
  spreads: 'spread',
  totals: 'total',
}

const BOOK_ORDER = new Map<string, number>(ODDS_API_BOOKMAKERS.map((key, index) => [key, index]))

export interface FullOddsQuote {
  price: number
  point?: number
  link?: string
}

export interface FullOddsSide {
  key: string
  label: string
}

export interface FullOddsBook {
  bookKey: string
  book: string
  link?: string
  moneyline: Record<string, FullOddsQuote>
  spread: Record<string, FullOddsQuote>
  total: Record<string, FullOddsQuote>
}

export interface FullOddsGame {
  id: string
  sportKey: string
  sportTitle: string
  awayTeam: string
  homeTeam: string
  commenceTime: string
  sides: Record<FullOddsMarket, FullOddsSide[]>
  books: FullOddsBook[]
}

export interface CachedFullOdds {
  cached: boolean
  games: FullOddsGame[]
  ageMs: number | null
}

export function missingCacheMessage(sportTitle: string): string {
  return `${sportTitle} is not cached in this browser. Refresh it on Line Shop.`
}

export function isPinnacleBook(bookKey: string, bookTitle: string): boolean {
  return bookKey.trim().toLowerCase() === 'pinnacle' || bookTitle.trim().toLowerCase() === 'pinnacle'
}

export interface FullOddsTakeTarget {
  take: boolean
  link?: string
}

/**
 * A price can be taken the same way Line Shop opens a book.
 * Pinnacle is never the bet. Tennis uses a stored book link only.
 */
export function fullOddsTakeTarget(input: {
  bookKey: string
  book: string
  link?: string
  tennis: boolean
}): FullOddsTakeTarget {
  if (isPinnacleBook(input.bookKey, input.book)) return { take: false }
  const trimmed = input.link?.trim()
  const link = trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : undefined
  if (input.tennis) return link ? { take: true, link } : { take: false }
  return link ? { take: true, link } : { take: true }
}

export function formatQuotePoint(point: number, market: FullOddsMarket): string {
  if (market === 'spread' && point > 0) return `+${point}`
  return `${point}`
}

export interface BothSideFill {
  market: FullOddsMarket
  urls: [string, string]
}

/**
 * One desktop click opens both sides at one book. Each side needs its own
 * http link, and the two links have to differ so the second bet is not the
 * same page. Pinnacle is never filled. A market with a draw is not a pair.
 */
export function bothSideFills(
  book: FullOddsBook,
  sides: FullOddsGame['sides'],
  markets: FullOddsMarket[],
  tennis: boolean
): BothSideFill[] {
  const fills: BothSideFill[] = []
  for (const market of markets) {
    const pair = sides[market]
    if (pair.length !== 2) continue
    const urls: string[] = []
    for (const side of pair) {
      const quote = book[market][side.key]
      const target = quote
        ? fullOddsTakeTarget({
          bookKey: book.bookKey,
          book: book.book,
          link: quote.link,
          tennis,
        })
        : { take: false as const }
      if (!target.take || !target.link) {
        urls.length = 0
        break
      }
      urls.push(target.link)
    }
    if (urls.length === 2 && urls[0] !== urls[1]) {
      fills.push({ market, urls: [urls[0], urls[1]] })
    }
  }
  return fills
}

function blankBook(bookKey: string, book: string, link?: string): FullOddsBook {
  return { bookKey, book, link, moneyline: {}, spread: {}, total: {} }
}

function rememberLink(book: FullOddsBook, link?: string) {
  if (!book.link && link) book.link = link
}

function hasQuote(book: FullOddsBook, market: FullOddsMarketFilter): boolean {
  const kinds: FullOddsMarket[] = market === 'all' ? ['moneyline', 'spread', 'total'] : [market]
  return kinds.some(kind => Object.keys(book[kind]).length > 0)
}

function compareBooks(a: FullOddsBook, b: FullOddsBook): number {
  const ai = BOOK_ORDER.get(a.bookKey.toLowerCase()) ?? 1000
  const bi = BOOK_ORDER.get(b.bookKey.toLowerCase()) ?? 1000
  if (ai !== bi) return ai - bi
  return a.book.localeCompare(b.book) || a.bookKey.localeCompare(b.bookKey)
}

function orderSides(kind: FullOddsMarket, names: string[], away: string, home: string): FullOddsSide[] {
  const rank = (name: string) => {
    if (kind === 'total') {
      if (/^over$/i.test(name)) return 0
      if (/^under$/i.test(name)) return 1
      return 2
    }
    if (name === away) return 0
    if (name === home) return 1
    if (/^draw$/i.test(name)) return 2
    return 3
  }
  return Array.from(new Set(names))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(name => ({ key: name, label: name }))
}

function sidesWithQuotes(game: FullOddsGame, books: FullOddsBook[], market: FullOddsMarket): FullOddsSide[] {
  return game.sides[market].filter(side => books.some(book => book[market][side.key]))
}

/** Every featured quote already on these events. Does not add a book or an alt line. */
export function buildFullOdds(events: OddsEvent[]): FullOddsGame[] {
  const games: FullOddsGame[] = []
  for (const event of events) {
    const byKey = new Map<string, FullOddsBook>()
    const sideNames: Record<FullOddsMarket, string[]> = { moneyline: [], spread: [], total: [] }

    for (const bookmaker of event.bookmakers || []) {
      const bookKey = bookmaker.key?.trim()
      if (!bookKey) continue
      let row = byKey.get(bookKey)
      if (!row) {
        row = blankBook(bookKey, bookmaker.title?.trim() || bookKey, bookmaker.link)
        byKey.set(bookKey, row)
      } else {
        rememberLink(row, bookmaker.link)
      }

      for (const market of bookmaker.markets || []) {
        const kind = FEATURED_MARKET[market.key]
        if (!kind) continue
        for (const outcome of market.outcomes || []) {
          if (!outcome?.name || typeof outcome.price !== 'number' || !Number.isFinite(outcome.price)) continue
          const link = outcome.link || market.link || bookmaker.link
          rememberLink(row, link)
          const quote: FullOddsQuote = { price: outcome.price, link }
          if (typeof outcome.point === 'number' && Number.isFinite(outcome.point)) quote.point = outcome.point
          const existing = row[kind][outcome.name]
          if (!existing || outcome.price > existing.price) row[kind][outcome.name] = quote
          if (!sideNames[kind].includes(outcome.name)) sideNames[kind].push(outcome.name)
        }
      }
    }

    const books = Array.from(byKey.values()).filter(book => hasQuote(book, 'all')).sort(compareBooks)
    if (books.length === 0) continue
    games.push({
      id: event.id,
      sportKey: event.sport_key,
      sportTitle: event.sport_title,
      awayTeam: event.away_team,
      homeTeam: event.home_team,
      commenceTime: event.commence_time,
      sides: {
        moneyline: orderSides('moneyline', sideNames.moneyline, event.away_team, event.home_team),
        spread: orderSides('spread', sideNames.spread, event.away_team, event.home_team),
        total: orderSides('total', sideNames.total, event.away_team, event.home_team),
      },
      books,
    })
  }

  games.sort((a, b) => a.commenceTime.localeCompare(b.commenceTime) || a.awayTeam.localeCompare(b.awayTeam) || a.id.localeCompare(b.id))
  return games
}

/** Tennis cache is moneylines. Spreads and totals stay empty because that feed has no price for them. */
export function fullOddsFromTennisRows(rows: LineDiscrepancy[]): FullOddsGame[] {
  const groups = new Map<string, LineDiscrepancy[]>()
  for (const row of rows) {
    if (row.market.toLowerCase() !== 'moneyline') continue
    const id = `${row.awayTeam}\0${row.homeTeam}\0${row.commenceTime}`
    const list = groups.get(id) ?? []
    list.push(row)
    groups.set(id, list)
  }

  const games: FullOddsGame[] = []
  for (const list of Array.from(groups.values())) {
    const first = list[0]
    const byBook = new Map<string, FullOddsBook>()
    const sideNames: string[] = []
    for (const row of list) {
      const side = row.selectionName || row.betType
      if (!side) continue
      if (!sideNames.includes(side)) sideNames.push(side)
      for (const quote of row.allBookOdds || []) {
        if (!quote?.book || typeof quote.odds !== 'number' || !Number.isFinite(quote.odds)) continue
        const bookKey = quote.book.trim().toLowerCase()
        let book = byBook.get(bookKey)
        if (!book) {
          book = blankBook(bookKey, quote.book.trim(), quote.link)
          byBook.set(bookKey, book)
        }
        rememberLink(book, quote.link)
        const existing = book.moneyline[side]
        if (!existing || quote.odds > existing.price) {
          book.moneyline[side] = { price: quote.odds, link: quote.link }
        }
      }
    }
    const books = Array.from(byBook.values()).filter(book => hasQuote(book, 'all')).sort(compareBooks)
    if (books.length === 0) continue
    games.push({
      id: `${first.eventId}`,
      sportKey: TENNIS_SPORT_KEY,
      sportTitle: first.sportTitle || 'Tennis',
      awayTeam: first.awayTeam,
      homeTeam: first.homeTeam,
      commenceTime: first.commenceTime,
      sides: {
        moneyline: orderSides('moneyline', sideNames, first.awayTeam, first.homeTeam),
        spread: [],
        total: [],
      },
      books,
    })
  }

  games.sort((a, b) => a.commenceTime.localeCompare(b.commenceTime) || a.awayTeam.localeCompare(b.awayTeam))
  return games
}

export function filterFullOddsGames(
  games: FullOddsGame[],
  input: {
    market?: FullOddsMarketFilter
    book?: string
    showLive?: boolean
    scores?: ScoreEvent[]
    now?: number
  } = {}
): FullOddsGame[] {
  const market = input.market ?? 'all'
  const bookName = input.book && input.book !== 'all' ? input.book : ''
  const showLive = input.showLive !== false
  const filtered: FullOddsGame[] = []

  for (const game of games) {
    if (!includeMatchup(
      showLive,
      game.commenceTime,
      findMatchingScore({
        id: game.id,
        home_team: game.homeTeam,
        away_team: game.awayTeam,
        commence_time: game.commenceTime,
      }, input.scores),
      input.now
    )) continue

    const books = game.books.filter(book => {
      if (bookName && book.book !== bookName) return false
      return hasQuote(book, market)
    })
    if (books.length === 0) continue

    const sides: FullOddsGame['sides'] = {
      moneyline: market === 'all' || market === 'moneyline' ? sidesWithQuotes(game, books, 'moneyline') : [],
      spread: market === 'all' || market === 'spread' ? sidesWithQuotes(game, books, 'spread') : [],
      total: market === 'all' || market === 'total' ? sidesWithQuotes(game, books, 'total') : [],
    }
    const kinds: FullOddsMarket[] = market === 'all' ? ['moneyline', 'spread', 'total'] : [market]
    if (kinds.every(kind => sides[kind].length === 0)) continue
    filtered.push({ ...game, books, sides })
  }

  return filtered
}

/** Featured odds already stored for this sport. Does not call The Odds API or Aces. */
export function readCachedFullOdds(sport: BoardSportKey, now = Date.now()): CachedFullOdds {
  if (sport === TENNIS_SPORT_KEY) {
    const saved = readAcesApiKey()
    if (!saved.key) return { cached: false, games: [], ageMs: null }
    const rows = peekTennisShopRows(saved.key, now)
    if (!rows) return { cached: false, games: [], ageMs: null }
    return {
      cached: true,
      games: fullOddsFromTennisRows(rows),
      ageMs: tennisShopCacheAge(saved.key, now),
    }
  }

  const events = peekCachedOdds(sport)
  if (!events) return { cached: false, games: [], ageMs: null }
  return { cached: true, games: buildFullOdds(events), ageMs: getCacheAge(sport) }
}

/** The featured request this screen is not allowed to change: 10 books, 3 markets, no alt lines. */
export function featuredOddsQuery(): string {
  return oddsBooksQuery(['h2h', 'spreads', 'totals'], { includeLinks: true })
}
