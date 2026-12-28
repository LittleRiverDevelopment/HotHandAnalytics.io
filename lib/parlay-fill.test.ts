import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildParlay, type ParlayLeg } from './parlay'
import { planParlayFill } from './parlay-fill'

function leg(partial: Partial<ParlayLeg> & Pick<ParlayLeg, 'eventId' | 'selection'>): ParlayLeg {
  return {
    homeTeam: 'Los Angeles Lakers',
    awayTeam: 'Boston Celtics',
    market: 'Moneyline',
    odds: -110,
    book: 'DraftKings',
    edge: 1,
    evPercent: null,
    fairProbability: null,
    commenceTime: '2026-12-29T01:00:00.000Z',
    ...partial,
  }
}

test('a same-book fill walks every leg in ticket order and keeps stored links', () => {
  const ticket = buildParlay('DraftKings', [
    leg({
      eventId: 'g1',
      selection: 'Boston Celtics',
      bookDeepLink: 'https://sportsbook.draftkings.com/event/1?outcomes=aaa',
    }),
    leg({
      eventId: 'g2',
      selection: 'Over 224.5',
      market: 'Total',
      homeTeam: 'Miami Heat',
      awayTeam: 'New York Knicks',
      bookDeepLink: 'https://sportsbook.draftkings.com/event/2?outcomes=bbb',
    }),
    leg({
      eventId: 'g3',
      selection: 'Denver Nuggets +3.5',
      market: 'Spread',
      homeTeam: 'Denver Nuggets',
      awayTeam: 'Phoenix Suns',
    }),
  ])

  const plan = planParlayFill(ticket)
  assert.equal(plan.ready, true)
  if (!plan.ready) return
  assert.equal(plan.book, 'DraftKings')
  assert.equal(plan.steps.length, 3)
  assert.deepEqual(plan.steps.map(step => step.selection), [
    'Boston Celtics',
    'Over 224.5',
    'Denver Nuggets +3.5',
  ])
  assert.equal(plan.steps[0].href, 'https://sportsbook.draftkings.com/event/1?outcomes=aaa')
  assert.equal(plan.steps[0].usedStoredLink, true)
  assert.equal(plan.steps[1].href, 'https://sportsbook.draftkings.com/event/2?outcomes=bbb')
  assert.equal(plan.steps[2].usedStoredLink, false)
  assert.equal(plan.steps[2].href, 'https://sportsbook.draftkings.com/')
  assert.equal(plan.openUrl, plan.steps[0].href)
  assert.equal(plan.steps.every(step => step.book === 'DraftKings'), true)
  assert.equal(
    plan.steps.some(step => (step.href ?? '').includes('outcomes=aaa') && (step.href ?? '').includes('outcomes=bbb')),
    false
  )
})

test('a missing stored link opens the book homepage and does not invent a parlay URL', () => {
  const ticket = buildParlay('FanDuel', [
    leg({ eventId: 'g1', selection: 'Boston Celtics', book: 'FanDuel' }),
    leg({ eventId: 'g2', selection: 'Miami Heat', book: 'FanDuel', homeTeam: 'Miami Heat', awayTeam: 'New York Knicks' }),
  ])
  const plan = planParlayFill(ticket)
  assert.equal(plan.ready, true)
  if (!plan.ready) return
  assert.equal(plan.openUrl, 'https://sportsbook.fanduel.com/')
  assert.equal(plan.steps.every(step => step.href === 'https://sportsbook.fanduel.com/'), true)
  assert.equal(plan.steps.every(step => step.usedStoredLink === false), true)
})

test('a mixed-book ticket is not a fill', () => {
  const ticket = buildParlay('DraftKings', [
    leg({ eventId: 'g1', selection: 'Boston Celtics', book: 'DraftKings' }),
    leg({ eventId: 'g2', selection: 'Miami Heat', book: 'FanDuel' }),
  ])
  const plan = planParlayFill(ticket)
  assert.equal(plan.ready, false)
  if (plan.ready) return
  assert.match(plan.message, /same book/)
})

test('Pinnacle is not a fill book', () => {
  const ticket = buildParlay('Pinnacle', [
    leg({ eventId: 'g1', selection: 'Boston Celtics', book: 'Pinnacle' }),
    leg({ eventId: 'g2', selection: 'Miami Heat', book: 'Pinnacle' }),
  ])
  const plan = planParlayFill(ticket)
  assert.equal(plan.ready, false)
  if (plan.ready) return
  assert.match(plan.message, /Pinnacle/)
})
