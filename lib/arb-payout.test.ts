import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ArbitrageOpportunity } from './types'
import { findArbitrageOpportunities } from './odds-utils'
import {
  arbGuaranteedPayout,
  arbLegPayout,
  arbLegPayoutFromStake,
  arbLegStake,
  formatArbMoney,
} from './arb-payout'

function opportunity(overrides: Partial<ArbitrageOpportunity> = {}): ArbitrageOpportunity {
  return {
    eventId: 'arb-1',
    homeTeam: 'Los Angeles Lakers',
    awayTeam: 'Boston Celtics',
    market: 'Moneyline',
    commenceTime: '2026-12-22T02:00:00.000Z',
    legs: [
      {
        selection: 'Boston Celtics',
        odds: 110,
        book: 'DraftKings',
        stakePercent: 48.2,
        lastUpdate: '2026-12-21T18:00:00.000Z',
      },
      {
        selection: 'Los Angeles Lakers',
        odds: -102,
        book: 'FanDuel',
        stakePercent: 51.8,
        lastUpdate: '2026-12-21T18:04:00.000Z',
      },
    ],
    impliedProbabilitySum: 0.981,
    profitPercent: 1.92,
    confidenceScore: 62,
    ...overrides,
  }
}

test('payout uses the prices already on the arbitrage and scales with the stake', () => {
  const arb = opportunity()
  const at500 = arbGuaranteedPayout(arb, 500)
  const at1000 = arbGuaranteedPayout(arb, 1000)
  assert.ok(at500 > 500)
  assert.equal(Number(at1000.toFixed(2)), Number((at500 * 2).toFixed(2)))
  assert.equal(formatArbMoney(at500), `$${at500.toFixed(2)}`)
  assert.equal(arbLegStake(500, 48.2), 241)
  assert.ok(arbLegPayout(241, 110) > 241)
})

test('changing the stake does not change the prices used for the payout', () => {
  const arb = opportunity()
  const first = arb.legs.map(leg => [leg.book, leg.odds, leg.stakePercent])
  arbGuaranteedPayout(arb, 250)
  arbGuaranteedPayout(arb, 800)
  assert.deepEqual(arb.legs.map(leg => [leg.book, leg.odds, leg.stakePercent]), first)
})

test('a cleared or invalid stake pays nothing', () => {
  const arb = opportunity()
  assert.equal(arbGuaranteedPayout(arb, Number.NaN), 0)
  assert.equal(arbGuaranteedPayout(arb, 0), 0)
  assert.equal(arbGuaranteedPayout(arb, -20), 0)
  assert.equal(arbLegStake(Number.NaN, 50), 0)
  assert.equal(arbLegPayout(100, 0), 0)
})

test('payout comes from a found arbitrage without a network call', () => {
  const events = [{
    id: 'cache-game',
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: '2026-12-22T02:00:00.000Z',
    home_team: 'Los Angeles Lakers',
    away_team: 'Boston Celtics',
    bookmakers: [
      {
        key: 'draftkings',
        title: 'DraftKings',
        last_update: '2026-12-21T18:00:00.000Z',
        markets: [{
          key: 'h2h',
          last_update: '2026-12-21T18:00:00.000Z',
          outcomes: [
            { name: 'Boston Celtics', price: 110 },
            { name: 'Los Angeles Lakers', price: -130 },
          ],
        }],
      },
      {
        key: 'fanduel',
        title: 'FanDuel',
        last_update: '2026-12-21T18:04:00.000Z',
        markets: [{
          key: 'h2h',
          last_update: '2026-12-21T18:04:00.000Z',
          outcomes: [
            { name: 'Boston Celtics', price: -120 },
            { name: 'Los Angeles Lakers', price: -102 },
          ],
        }],
      },
    ],
  }]
  const [arb] = findArbitrageOpportunities(events, 0)
  assert.ok(arb)
  const payout = arbGuaranteedPayout(arb, 500)
  const profit = (500 * arb.profitPercent) / 100
  assert.ok(Math.abs(payout - (500 + profit)) < 0.02)
})

test('the arbitrage payout helpers do not reach the odds API', () => {
  const payout = readFileSync(new URL('./arb-payout.ts', import.meta.url), 'utf8')
  const finder = readFileSync(new URL('../components/ArbitrageFinder.tsx', import.meta.url), 'utf8')
  for (const source of [payout, finder]) {
    assert.equal(source.includes('the-odds-api'), false)
    assert.equal(source.includes('acesapi'), false)
    assert.equal(/fetch\s*\(/.test(source), false)
  }
  assert.equal(finder.includes('arbGuaranteedPayout'), true)
})
