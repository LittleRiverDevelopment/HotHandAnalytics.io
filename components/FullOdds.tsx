'use client'

import { useMemo, useState } from 'react'
import { AlertCircle, Table2 } from 'lucide-react'
import BookFilter, { bookOptions } from './BookFilter'
import BookOpenLink from './BookOpenLink'
import { StartTime, findScoreForGame } from './LiveScore'
import LiveMatchupsToggle, { useShowLiveMatchups } from './LiveMatchupsToggle'
import FillBothSidesButton from './FillBothSidesButton'
import {
  bothSideFills,
  filterFullOddsGames,
  formatQuotePoint,
  fullOddsTakeTarget,
  missingCacheMessage,
  readCachedFullOdds,
  type FullOddsBook,
  type FullOddsGame,
  type FullOddsMarket,
  type FullOddsMarketFilter,
  type FullOddsQuote,
} from '@/lib/full-odds'
import { formatOdds } from '@/lib/odds-utils'
import { TENNIS_SPORT_KEY, type BoardSportKey, type ScoreEvent } from '@/lib/types'

const MARKETS: { id: FullOddsMarketFilter; label: string }[] = [
  { id: 'all', label: 'All markets' },
  { id: 'moneyline', label: 'Moneyline' },
  { id: 'spread', label: 'Spread' },
  { id: 'total', label: 'Total' },
]

const MARKET_LABEL: Record<FullOddsMarket, string> = {
  moneyline: 'Moneyline',
  spread: 'Spread',
  total: 'Total',
}

interface Props {
  sportKey: BoardSportKey
  sportTitle: string
  scores?: ScoreEvent[]
}

function formatSavedAge(ms: number | null): string | null {
  if (ms === null || ms < 0) return null
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return 'Saved just now'
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `Saved ${hours}h ${minutes % 60}m ago`
  return `Saved ${minutes}m ago`
}

function shownMarkets(game: FullOddsGame): FullOddsMarket[] {
  return (['moneyline', 'spread', 'total'] as const).filter(kind => game.sides[kind].length > 0)
}

function bestPrice(books: FullOddsBook[], market: FullOddsMarket, side: string): number | null {
  let best: number | null = null
  for (const book of books) {
    const quote = book[market][side]
    if (!quote) continue
    if (best === null || quote.price > best) best = quote.price
  }
  return best
}

function PriceBits({
  quote,
  market,
  best,
}: {
  quote: FullOddsQuote
  market: FullOddsMarket
  best: boolean
}) {
  return (
    <div className="leading-tight">
      <div className={`odds-badge text-sm ${best ? 'text-green-400 font-semibold' : 'text-slate-200'}`}>
        {formatOdds(quote.price)}
      </div>
      {market !== 'moneyline' && quote.point !== undefined && (
        <div className="text-[10px] text-slate-500 mt-0.5">{formatQuotePoint(quote.point, market)}</div>
      )}
    </div>
  )
}

function BookName({ book, link, tennis }: { book: FullOddsBook; link?: string; tennis: boolean }) {
  const target = fullOddsTakeTarget({ bookKey: book.bookKey, book: book.book, link, tennis })
  return (
    <span className="inline-flex items-center gap-1 min-w-0">
      <span className="truncate">{book.book}</span>
      {target.take && <BookOpenLink bookTitle={book.book} deepLink={target.link} />}
    </span>
  )
}

function TakePrice({
  book,
  quote,
  market,
  side,
  best,
  tennis,
  surface,
}: {
  book: FullOddsBook
  quote: FullOddsQuote | undefined
  market: FullOddsMarket
  side: string
  best: boolean
  tennis: boolean
  surface: 'table' | 'card'
}) {
  if (!quote) return <span className="text-slate-600">—</span>
  const bits = <PriceBits quote={quote} market={market} best={best} />
  const target = fullOddsTakeTarget({
    bookKey: book.bookKey,
    book: book.book,
    link: quote.link,
    tennis,
  })
  if (!target.take) return bits
  return (
    <BookOpenLink
      bookTitle={book.book}
      deepLink={target.link}
      preserveColor
      testId={`odds-take-${surface}-${book.bookKey}-${market}-${side}`}
      className="flex-col"
    >
      {bits}
    </BookOpenLink>
  )
}

function GameTable({ game, scores }: { game: FullOddsGame; scores?: ScoreEvent[] }) {
  const markets = shownMarkets(game)
  const tennis = game.sportKey === TENNIS_SPORT_KEY
  const score = findScoreForGame(scores, game.id, game.homeTeam, game.awayTeam, game.commenceTime)
  const columns = markets.flatMap(market => game.sides[market].map(side => ({ market, side })))

  return (
    <div className="hidden md:block card overflow-hidden">
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-800">
        <div className="min-w-0">
          <p className="font-medium text-sm">{game.awayTeam}</p>
          <p className="text-sm text-slate-400">@ {game.homeTeam}</p>
        </div>
        <StartTime commenceTime={game.commenceTime} score={score} datePattern="MMM d" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead>
            <tr className="table-header border-b border-slate-700/50">
              <th className="text-left py-2 px-4 text-xs font-medium text-slate-400 uppercase tracking-wider" rowSpan={2}>
                Book
              </th>
              {markets.map(market => (
                <th
                  key={market}
                  colSpan={game.sides[market].length}
                  className="text-center py-2 px-2 text-xs font-medium text-slate-400 uppercase tracking-wider border-l border-slate-800"
                >
                  {MARKET_LABEL[market]}
                </th>
              ))}
            </tr>
            <tr className="table-header border-b border-slate-700/50">
              {columns.map(column => (
                <th
                  key={`${column.market}-${column.side.key}`}
                  className="text-center py-2 px-2 text-[11px] font-medium text-slate-500 border-l border-slate-800"
                >
                  {column.side.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {game.books.map(book => (
              <tr key={book.bookKey} className="table-row">
                <td className="py-2.5 px-4 text-sm text-slate-200 align-top">
                  <div className="flex min-w-[9.5rem] flex-col items-start gap-1.5">
                    <BookName book={book} link={book.link} tennis={tennis} />
                    {bothSideFills(book, game.sides, markets, tennis).map(fill => (
                      <FillBothSidesButton
                        key={fill.market}
                        fill={fill}
                        book={book.book}
                        bookKey={book.bookKey}
                        sole={markets.length === 1}
                      />
                    ))}
                  </div>
                </td>
                {columns.map(column => {
                  const quote = book[column.market][column.side.key]
                  const best = quote !== undefined && quote.price === bestPrice(game.books, column.market, column.side.key)
                  return (
                    <td key={`${book.bookKey}-${column.market}-${column.side.key}`} className="py-2.5 px-2 text-center border-l border-slate-800/80">
                      <TakePrice
                        book={book}
                        quote={quote}
                        market={column.market}
                        side={column.side.key}
                        best={best}
                        tennis={tennis}
                        surface="table"
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function GameCards({ game, scores }: { game: FullOddsGame; scores?: ScoreEvent[] }) {
  const markets = shownMarkets(game)
  const tennis = game.sportKey === TENNIS_SPORT_KEY
  const score = findScoreForGame(scores, game.id, game.homeTeam, game.awayTeam, game.commenceTime)

  return (
    <div className="md:hidden card p-3 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-sm">{game.awayTeam}</p>
          <p className="text-sm text-slate-400">@ {game.homeTeam}</p>
        </div>
        <StartTime commenceTime={game.commenceTime} score={score} datePattern="MMM d" />
      </div>
      {markets.map(market => (
        <div key={market} className="space-y-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">{MARKET_LABEL[market]}</p>
          {game.sides[market].map(side => (
            <div key={side.key}>
              <p className="text-xs text-slate-300 mb-1.5">{side.label}</p>
              <div className="grid grid-cols-2 gap-2">
                {game.books.filter(book => book[market][side.key]).map(book => {
                  const quote = book[market][side.key]
                  const best = quote.price === bestPrice(game.books, market, side.key)
                  return (
                    <div
                      key={`${book.bookKey}-${side.key}`}
                      className={`rounded-lg border px-2.5 py-2 ${
                        best ? 'border-green-500/50 bg-green-500/10' : 'border-slate-700/50 bg-slate-800/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-xs text-slate-400">
                        <BookName book={book} link={quote.link} tennis={tennis} />
                      </div>
                      <TakePrice
                        book={book}
                        quote={quote}
                        market={market}
                        side={side.key}
                        best={best}
                        tennis={tennis}
                        surface="card"
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function FullOdds({ sportKey, sportTitle, scores }: Props) {
  const [market, setMarket] = useState<FullOddsMarketFilter>('all')
  const [bookFilter, setBookFilter] = useState('all')
  const { showLiveMatchups, setShowLiveMatchups } = useShowLiveMatchups()
  const cached = useMemo(() => readCachedFullOdds(sportKey), [sportKey])
  const books = useMemo(
    () => bookOptions(cached.games.flatMap(game => game.books.map(book => book.book))),
    [cached.games]
  )
  const activeBook = books.includes(bookFilter) ? bookFilter : 'all'
  const games = useMemo(
    () => filterFullOddsGames(cached.games, {
      market,
      book: activeBook,
      showLive: showLiveMatchups,
      scores,
    }),
    [cached.games, market, activeBook, showLiveMatchups, scores]
  )
  const saved = formatSavedAge(cached.ageMs)
  const marketMissing = market !== 'all' && cached.games.length > 0 && cached.games.every(game => game.sides[market].length === 0)

  return (
    <div className="space-y-4" data-testid="full-odds">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <Table2 className="w-5 h-5 text-green-400 shrink-0" />
            <h2 className="text-lg font-semibold">Odds</h2>
            {cached.cached && (
              <span className="text-sm text-slate-400">
                {games.length} game{games.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Every book&apos;s point and price for {sportTitle}, from odds already saved in this browser.
            {saved ? ` ${saved}.` : ''} Refresh on Line Shop to update them.
          </p>
        </div>
        {cached.cached && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <LiveMatchupsToggle checked={showLiveMatchups} onChange={setShowLiveMatchups} />
            <BookFilter value={activeBook} books={books} onChange={setBookFilter} />
            <select
              aria-label="Market"
              value={market}
              onChange={event => setMarket(event.target.value as FullOddsMarketFilter)}
              className="flex-1 sm:flex-none min-h-[44px] bg-slate-800/50 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-green-500"
            >
              {MARKETS.map(option => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!cached.cached && (
        <div className="card flex flex-col items-center justify-center py-12 px-4 text-center text-slate-300" role="status">
          <AlertCircle className="w-8 h-8 mb-2 text-slate-400" />
          <p>{missingCacheMessage(sportTitle)}</p>
          <p className="mt-1 text-sm text-slate-500">This screen does not call The Odds API or Aces.</p>
        </div>
      )}

      {cached.cached && games.length === 0 && (
        <div className="card flex flex-col items-center justify-center py-12 px-4 text-center text-slate-400" role="status">
          <AlertCircle className="w-8 h-8 mb-2" />
          <p>{cached.games.length === 0 ? `No games are saved for ${sportTitle}.` : 'No prices match these filters.'}</p>
          {cached.games.length === 0 && (
            <p className="mt-1 text-sm text-slate-500">Refresh on Line Shop when a slate is posted.</p>
          )}
          {market !== 'all' && marketMissing && (
            <p className="mt-1 text-sm text-slate-500">This cache has no {MARKET_LABEL[market].toLowerCase()} prices.</p>
          )}
        </div>
      )}

      {games.map(game => (
        <div key={game.id} className="space-y-2">
          <GameCards game={game} scores={scores} />
          <GameTable game={game} scores={scores} />
        </div>
      ))}
    </div>
  )
}
