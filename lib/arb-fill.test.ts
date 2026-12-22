import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phoneArbLegHref, planArbitrageFill } from './arb-fill'
import { findArbitrageOpportunities } from './odds-utils'
import { SPORTSBOOK_HOME_URLS } from './sportsbook-links'
import type { OddsEvent } from './types'

const homes = Object.values(SPORTSBOOK_HOME_URLS)

test('a fill opens each leg at the https link stored for that book and side', () => {
  const plan = planArbitrageFill([
    { book: 'DraftKings', selection: 'Cache Guests', deepLink: '  https://sportsbook.draftkings.com/bet/guests  ' },
    { book: 'FanDuel', selection: 'Cache Hosts', deepLink: 'https://sportsbook.fanduel.com/bet/hosts' },
  ])
  assert.deepEqual(plan, {
    ready: true,
    urls: [
      'https://sportsbook.draftkings.com/bet/guests',
      'https://sportsbook.fanduel.com/bet/hosts',
    ],
  })
  assert.equal(homes.some(home => plan.ready && plan.urls.includes(home)), false)
})

test('a leg without its own https link is named and no homepage is invented', () => {
  const plan = planArbitrageFill([
    { book: 'DraftKings', selection: 'Cache Guests', deepLink: 'https://sportsbook.draftkings.com/bet/guests' },
    { book: 'FanDuel', selection: 'Cache Hosts' },
    { book: 'BetMGM', selection: 'Draw', deepLink: 'not a url' },
  ])
  assert.equal(plan.ready, false)
  if (plan.ready) return
  assert.match(plan.message, /FanDuel has no https link for Cache Hosts/)
  assert.match(plan.message, /BetMGM has no https link for Draw/)
  assert.equal(plan.message.includes('draftkings.com'), false)
  assert.equal(homes.some(home => plan.message.includes(home)), false)
})

test('a shared page is not a distinct link for each leg', () => {
  const shared = 'https://sportsbook.draftkings.com/event/same'
  const plan = planArbitrageFill([
    { book: 'DraftKings', selection: 'Cache Guests', deepLink: shared },
    { book: 'FanDuel', selection: 'Cache Hosts', deepLink: shared },
  ])
  assert.deepEqual(plan, {
    ready: false,
    message: 'DraftKings and FanDuel share one link, so the bets cannot open separately.',
  })
})

test('an http link is not used as an https bet link', () => {
  const plan = planArbitrageFill([
    { book: 'DraftKings', selection: 'Cache Guests', deepLink: 'http://sportsbook.draftkings.com/bet/guests' },
    { book: 'FanDuel', selection: 'Cache Hosts', deepLink: 'https://sportsbook.fanduel.com/bet/hosts' },
  ])
  assert.equal(plan.ready, false)
  if (plan.ready) return
  assert.match(plan.message, /DraftKings has no https link for Cache Guests/)
  assert.equal(plan.message.includes('http://'), false)
})

test('a phone leg tap uses only the stored https link for that book and side', () => {
  assert.equal(
    phoneArbLegHref({
      book: 'DraftKings',
      selection: 'Cache Guests',
      deepLink: '  https://sportsbook.draftkings.com/bet/guests  ',
    }),
    'https://sportsbook.draftkings.com/bet/guests'
  )
  assert.equal(
    phoneArbLegHref({
      book: 'FanDuel',
      selection: 'Cache Hosts',
      deepLink: 'https://sportsbook.fanduel.com/bet/hosts',
    }),
    'https://sportsbook.fanduel.com/bet/hosts'
  )
  assert.equal(phoneArbLegHref({ book: 'DraftKings', selection: 'Cache Guests' }), undefined)
  assert.equal(
    phoneArbLegHref({
      book: 'DraftKings',
      selection: 'Cache Guests',
      deepLink: 'http://sportsbook.draftkings.com/bet/guests',
    }),
    undefined
  )
  assert.equal(
    phoneArbLegHref({ book: 'FanDuel', selection: 'Cache Hosts', deepLink: 'not a url' }),
    undefined
  )
  assert.equal(
    homes.some(home => phoneArbLegHref({ book: 'DraftKings', selection: 'Cache Guests' }) === home),
    false
  )
})

test('a phone tap never opens Pinnacle', () => {
  assert.equal(
    phoneArbLegHref({
      book: 'Pinnacle',
      selection: 'Cache Guests',
      deepLink: 'https://www.pinnacle.com/guests',
    }),
    undefined
  )
})

test('Pinnacle is never a bet leg', () => {
  const plan = planArbitrageFill([
    { book: 'Pinnacle', selection: 'Cache Guests', deepLink: 'https://www.pinnacle.com/guests' },
    { book: 'DraftKings', selection: 'Cache Hosts', deepLink: 'https://sportsbook.draftkings.com/bet/hosts' },
  ])
  assert.deepEqual(plan, { ready: false, message: 'Pinnacle is not a bet.' })
})

test('the books on an arbitrage stay the books the prices were fetched from', () => {
  const kick = '2026-12-18T20:00:00Z'
  const event: OddsEvent = {
    id: 'arb-links',
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: kick,
    home_team: 'Cache Hosts',
    away_team: 'Cache Guests',
    bookmakers: [
      {
        key: 'draftkings',
        title: 'DraftKings',
        last_update: kick,
        link: 'https://sportsbook.draftkings.com/event/shared',
        markets: [{
          key: 'h2h',
          last_update: kick,
          outcomes: [
            { name: 'Cache Guests', price: 150, link: 'https://sportsbook.draftkings.com/bet/guests' },
            { name: 'Cache Hosts', price: -110, link: 'https://sportsbook.draftkings.com/bet/hosts' },
          ],
        }],
      },
      {
        key: 'fanduel',
        title: 'FanDuel',
        last_update: kick,
        link: 'https://sportsbook.fanduel.com/event/shared',
        markets: [{
          key: 'h2h',
          last_update: kick,
          link: 'https://sportsbook.fanduel.com/event/shared',
          outcomes: [
            { name: 'Cache Guests', price: -120 },
            { name: 'Cache Hosts', price: 140 },
          ],
        }],
      },
      {
        key: 'pinnacle',
        title: 'Pinnacle',
        last_update: kick,
        markets: [{
          key: 'h2h',
          last_update: kick,
          outcomes: [
            { name: 'Cache Guests', price: 180, link: 'https://www.pinnacle.com/guests' },
            { name: 'Cache Hosts', price: 170, link: 'https://www.pinnacle.com/hosts' },
          ],
        }],
      },
    ],
  }

  const moneyline = findArbitrageOpportunities([event], 0).find(arb => arb.market === 'Moneyline')
  assert.ok(moneyline)
  assert.deepEqual(
    moneyline.legs.map(leg => ({ book: leg.book, selection: leg.selection, deepLink: leg.deepLink })),
    [
      {
        book: 'DraftKings',
        selection: 'Cache Guests',
        deepLink: 'https://sportsbook.draftkings.com/bet/guests',
      },
      {
        book: 'FanDuel',
        selection: 'Cache Hosts',
        deepLink: 'https://sportsbook.fanduel.com/event/shared',
      },
    ]
  )
  const plan = planArbitrageFill(moneyline.legs)
  assert.deepEqual(plan, {
    ready: true,
    urls: [
      'https://sportsbook.draftkings.com/bet/guests',
      'https://sportsbook.fanduel.com/event/shared',
    ],
  })
})
