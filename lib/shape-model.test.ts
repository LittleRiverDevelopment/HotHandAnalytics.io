import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { OddsEvent } from './types'
import { buildShapeReport, formatKickoff, mlbInSeason, slamName } from './shape-model'
import { readBoardLink } from './board-link'

const NOW = Date.parse('2026-12-08T20:00:00.000Z')
const KICK = '2026-12-10T02:00:00.000Z'

function game(input: {
  id?: string
  sport?: string
  title?: string
  home?: string
  away?: string
  commence?: string
  books: OddsEvent['bookmakers']
}): OddsEvent {
  return {
    id: input.id ?? 'g1',
    sport_key: input.sport ?? 'americanfootball_nfl',
    sport_title: input.title ?? 'NFL',
    commence_time: input.commence ?? KICK,
    home_team: input.home ?? 'Home',
    away_team: input.away ?? 'Away',
    bookmakers: input.books,
  }
}

function book(key: string, title: string, markets: OddsEvent['bookmakers'][number]['markets']): OddsEvent['bookmakers'][number] {
  return { key, title, last_update: KICK, markets }
}

function report(boards: Parameters<typeof buildShapeReport>[0]['boards']) {
  return buildShapeReport({ boards, now: NOW })
}

test('December is out of season for MLB and has no Slam', () => {
  assert.equal(mlbInSeason(NOW), false)
  assert.equal(slamName(NOW), null)
  assert.equal(mlbInSeason(Date.parse('2026-06-15T18:00:00.000Z')), true)
  assert.equal(slamName(Date.parse('2027-01-20T18:00:00.000Z')), 'Australian Open')
  assert.match(formatKickoff(KICK), /MST|MDT/)
})

test('an NFL key-number dog at a short price stays, and a plus-money dog needs a 5% model edge', () => {
  const kept = report({
    americanfootball_nfl: [game({
      books: [
        book('draftkings', 'DraftKings', [{
          key: 'spreads', last_update: KICK,
          outcomes: [
            { name: 'Away', price: -110, point: 3 },
            { name: 'Home', price: -110, point: -3 },
          ],
        }]),
        book('pinnacle', 'Pinnacle', [{
          key: 'spreads', last_update: KICK,
          outcomes: [
            { name: 'Away', price: -102, point: 3 },
            { name: 'Home', price: -118, point: -3 },
          ],
        }]),
      ],
    })],
  })
  assert.equal(kept.candidates.length, 1)
  assert.equal(kept.candidates[0].book, 'DraftKings')
  assert.equal(kept.candidates[0].bet, 'Away +3')
  assert.equal(kept.candidates[0].angle, 'Key number dog')
  assert.match(kept.candidates[0].edgeLabel, /model estimate/)

  const dropped = report({
    americanfootball_nfl: [game({
      books: [book('betmgm', 'BetMGM', [{
        key: 'spreads', last_update: KICK,
        outcomes: [
          { name: 'Away', price: 120, point: 7 },
          { name: 'Home', price: -140, point: -7 },
        ],
      }])],
    })],
  })
  assert.equal(dropped.candidates.length, 0)
  assert.match(dropped.notes.find(note => note.sport === 'NFL')?.reason ?? '', /No key-number/)
})

test('a plus-money NFL dog stays when Pinnacle shows at least a 5% edge, and Pinnacle is never the bet', () => {
  const result = report({
    americanfootball_nfl: [game({
      books: [
        book('pinnacle', 'Pinnacle', [{
          key: 'spreads', last_update: KICK,
          outcomes: [
            { name: 'Away', price: 180, point: 14.5 },
            { name: 'Home', price: -200, point: -14.5 },
          ],
        }]),
        book('fanduel', 'FanDuel', [{
          key: 'spreads', last_update: KICK,
          outcomes: [
            { name: 'Away', price: 250, point: 14.5 },
            { name: 'Home', price: -160, point: -14.5 },
          ],
        }]),
      ],
    })],
  })
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].book, 'FanDuel')
  assert.equal(result.candidates[0].stake, '1.5u')
  assert.equal(result.candidates.some(row => row.book === 'Pinnacle'), false)
})

test('NHL plus-one-and-a-half shorter than -200 needs an edge, and a normal price stays', () => {
  const priced = report({
    icehockey_nhl: [game({
      sport: 'icehockey_nhl',
      title: 'NHL',
      books: [book('betrivers', 'BetRivers', [{
        key: 'spreads', last_update: KICK,
        outcomes: [
          { name: 'Away', price: -165, point: 1.5 },
          { name: 'Home', price: 140, point: -1.5 },
        ],
      }])],
    })],
  })
  assert.equal(priced.candidates[0]?.bet, 'Away +1.5')
  assert.equal(priced.candidates[0]?.sport, 'NHL')

  const short = report({
    icehockey_nhl: [game({
      sport: 'icehockey_nhl',
      books: [book('draftkings', 'DraftKings', [{
        key: 'spreads', last_update: KICK,
        outcomes: [
          { name: 'Away', price: -220, point: 1.5 },
          { name: 'Home', price: 180, point: -1.5 },
        ],
      }])],
    })],
  })
  assert.equal(short.candidates.length, 0)
})

test('NBA keeps a plus-money alternate on a large favorite and skips a dog with no model edge', () => {
  const result = report({
    basketball_nba: [game({
      sport: 'basketball_nba',
      title: 'NBA',
      home: 'Los Angeles Lakers',
      away: 'Boston Celtics',
      books: [book('draftkings', 'DraftKings', [
        {
          key: 'spreads', last_update: KICK,
          outcomes: [
            { name: 'Los Angeles Lakers', price: -110, point: -10.5 },
            { name: 'Boston Celtics', price: -110, point: 10.5 },
          ],
        },
        {
          key: 'alternate_spreads', last_update: KICK,
          outcomes: [
            { name: 'Los Angeles Lakers', price: 160, point: -14.5 },
            { name: 'Boston Celtics', price: -155, point: 14.5 },
            { name: 'Los Angeles Lakers', price: 180, point: -16.5 },
          ],
        },
        {
          key: 'h2h', last_update: KICK,
          outcomes: [
            { name: 'Los Angeles Lakers', price: -450 },
            { name: 'Boston Celtics', price: 360 },
          ],
        },
      ])],
    })],
  })
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].bet, 'Los Angeles Lakers -14.5')
  assert.equal(result.candidates[0].angle, 'Alt spread on a large favorite')
})

test('MLB in December is skipped, and a summer dog at +130 is half a unit', () => {
  const winter = report({
    baseball_mlb: [game({
      sport: 'baseball_mlb',
      books: [book('fanduel', 'FanDuel', [{
        key: 'h2h', last_update: KICK,
        outcomes: [{ name: 'Away', price: 150 }, { name: 'Home', price: -170 }],
      }])],
    })],
  })
  assert.equal(winter.candidates.length, 0)
  assert.match(winter.notes.find(note => note.sport === 'MLB')?.reason ?? '', /Out of season/)

  const summer = buildShapeReport({
    now: Date.parse('2026-06-15T18:00:00.000Z'),
    boards: {
      baseball_mlb: [game({
        sport: 'baseball_mlb',
        commence: '2026-06-16T20:00:00.000Z',
        books: [book('betmgm', 'BetMGM', [{
          key: 'h2h', last_update: '2026-06-16T20:00:00.000Z',
          outcomes: [{ name: 'Away', price: 160 }, { name: 'Home', price: -180 }],
        }])],
      })],
    },
  })
  assert.equal(summer.candidates.length, 1)
  assert.equal(summer.candidates[0].stake, '0.5u')
  assert.equal(summer.candidates[0].bet, 'Away ML')
})

test('the board keeps the eight strongest candidates', () => {
  const events = Array.from({ length: 10 }, (_, index) => game({
    id: `g${index}`,
    away: `Away ${index}`,
    books: [book('draftkings', 'DraftKings', [{
      key: 'spreads', last_update: KICK,
      outcomes: [
        { name: `Away ${index}`, price: -110, point: 3 },
        { name: 'Home', price: -110, point: -3 },
      ],
    }])],
  }))
  const result = report({ americanfootball_nfl: events })
  assert.equal(result.candidates.length, 8)
})

test('a model link opens Model, and an old backtest link does too', () => {
  assert.equal(readBoardLink('?tab=model').tab, 'model')
  assert.equal(readBoardLink('?tab=backtest').tab, 'model')
})

test('a missing cache is named and no sport is fetched by the report itself', () => {
  const result = report({})
  assert.equal(result.candidates.length, 0)
  assert.match(result.notes.find(note => note.sport === 'NFL')?.reason ?? '', /will not fetch/)
  assert.match(result.notes.find(note => note.sport === 'Tennis')?.reason ?? '', /No Slam/)
  assert.match(result.reminder, /not proven edges/)
})
