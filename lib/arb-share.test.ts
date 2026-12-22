import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ArbitrageOpportunity, OddsEvent } from './types'
import { findArbitrageOpportunities, formatOdds } from './odds-utils'
import { SHARE_FORMATS, HOT_HAND_NAME, type ShareDrawContext } from './board-share'
import {
  ARB_SHARE_MAX_HEIGHT,
  ARB_SHARE_MIN_HEIGHT,
  ARB_SHARE_WIDTH,
  arbShareFileName,
  arbShareHeight,
  buildArbShareSpec,
  drawArbShare,
  drawPhoneHandMark,
  formatShareMoney,
  legStakeDollars,
} from './arb-share'

function leg(overrides: Partial<ArbitrageOpportunity['legs'][number]> = {}): ArbitrageOpportunity['legs'][number] {
  return {
    selection: 'Boston Celtics',
    odds: 110,
    book: 'DraftKings',
    stakePercent: 48.2,
    lastUpdate: '2026-12-21T18:00:00.000Z',
    ...overrides,
  }
}

function opportunity(overrides: Partial<ArbitrageOpportunity> = {}): ArbitrageOpportunity {
  return {
    eventId: 'arb-1',
    homeTeam: 'Los Angeles Lakers',
    awayTeam: 'Boston Celtics',
    market: 'Moneyline',
    commenceTime: '2026-12-22T02:00:00.000Z',
    legs: [
      leg(),
      leg({
        selection: 'Los Angeles Lakers',
        odds: -102,
        book: 'FanDuel',
        stakePercent: 51.8,
        lastUpdate: '2026-12-21T18:04:00.000Z',
      }),
    ],
    impliedProbabilitySum: 0.981,
    profitPercent: 1.92,
    confidenceScore: 62,
    ...overrides,
  }
}

interface DrawnText {
  text: string
  x: number
  y: number
  font: string
}

function fontSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font)
  return match ? Number(match[1]) : 16
}

function recordingContext(): { ctx: ShareDrawContext; texts: DrawnText[] } {
  const texts: DrawnText[] = []
  const state = {
    fillStyle: '#000000',
    font: '16px sans-serif',
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'top' as CanvasTextBaseline,
  }
  const stack: (typeof state)[] = []
  const ctx: ShareDrawContext = {
    get fillStyle() { return state.fillStyle },
    set fillStyle(value: string | CanvasGradient | CanvasPattern) { state.fillStyle = String(value) },
    get font() { return state.font },
    set font(value: string) { state.font = value },
    get textAlign() { return state.textAlign },
    set textAlign(value: CanvasTextAlign) { state.textAlign = value },
    get textBaseline() { return state.textBaseline },
    set textBaseline(value: CanvasTextBaseline) { state.textBaseline = value },
    fillRect() {},
    fillText(text, x, y) {
      texts.push({ text, x, y, font: state.font })
    },
    measureText(text) {
      return { width: text.length * fontSize(state.font) * 0.56 }
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    fill() {},
    save() { stack.push({ ...state }) },
    restore() {
      const previous = stack.pop()
      if (previous) Object.assign(state, previous)
    },
    translate() {},
    rotate() {},
  }
  return { ctx, texts }
}

function assertInside(texts: DrawnText[], width: number, height: number) {
  for (const text of texts) {
    const size = fontSize(text.font)
    const textWidth = text.text.length * size * 0.56
    assert.ok(text.x >= -0.5, `${text.text} starts left of the canvas`)
    assert.ok(text.x + textWidth <= width + 0.5, `${text.text} runs past the right edge`)
    assert.ok(text.y >= -0.5, `${text.text} starts above the canvas`)
    assert.ok(text.y + size <= height + 0.5, `${text.text} runs past the bottom edge`)
  }
}

test('the phone image is not a Line Shop card', () => {
  const spec = buildArbShareSpec(opportunity(), 1000, new Date('2026-12-21T16:00:00.000Z'))
  assert.equal(spec.width, ARB_SHARE_WIDTH)
  assert.equal(spec.width, 390)
  assert.equal(spec.height, arbShareHeight(2))
  assert.ok(spec.height >= ARB_SHARE_MIN_HEIGHT)
  assert.ok(spec.height <= ARB_SHARE_MAX_HEIGHT)
  assert.ok(spec.height < SHARE_FORMATS.landscape.width)
  assert.notEqual(spec.width, SHARE_FORMATS.landscape.width)
  assert.notEqual(spec.height, SHARE_FORMATS.landscape.height)
  assert.notEqual(spec.width, SHARE_FORMATS.square.width)
  assert.notEqual(spec.height, SHARE_FORMATS.square.height)
  assert.equal(arbShareFileName(spec.pricedAt), 'hot-hand-arbitrage-20261221-1804.png')
})

test('each leg keeps the book and the price already on screen', () => {
  const spec = buildArbShareSpec(opportunity(), 1000, new Date('2026-12-21T16:00:00.000Z'))
  assert.deepEqual(
    spec.legs.map(item => [item.selection, item.book, item.odds]),
    [
      ['Boston Celtics', 'DraftKings', 110],
      ['Los Angeles Lakers', 'FanDuel', -102],
    ]
  )
  assert.equal(spec.legs[0].stake, legStakeDollars(1000, 48.2))
  assert.equal(spec.legs[1].stake, legStakeDollars(1000, 51.8))
  assert.equal(spec.profitLabel, '+1.92%')
  assert.equal(spec.stakeLabel, '$1,000.00 stake · $19.20 guaranteed')
  assert.equal(spec.pricedAt.toISOString(), '2026-12-21T18:04:00.000Z')

  const swapped = buildArbShareSpec(opportunity({
    legs: [
      leg({ selection: 'Boston Celtics', book: 'FanDuel', odds: 110, stakePercent: 40 }),
      leg({ selection: 'Los Angeles Lakers', book: 'DraftKings', odds: -102, stakePercent: 60 }),
    ],
  }), 250, new Date('2026-12-21T16:00:00.000Z'))
  assert.equal(swapped.legs[0].book, 'FanDuel')
  assert.equal(swapped.legs[0].stake, 100)
  assert.equal(swapped.legs[1].book, 'DraftKings')
  assert.equal(swapped.legs[1].stake, 150)
  assert.equal(swapped.stakeLabel.startsWith('$250.00 stake'), true)
})

test('the drawing names each book in plain text beside its own price', () => {
  const spec = buildArbShareSpec(opportunity(), 1000, new Date('2026-12-21T16:00:00.000Z'))
  const { ctx, texts } = recordingContext()
  drawArbShare(ctx, spec)
  assertInside(texts, spec.width, spec.height)
  assert.ok(texts.some(text => text.text === HOT_HAND_NAME))
  assert.equal(texts.some(text => /github\.io|HotHandAnalytics/i.test(text.text)), false)
  assert.ok(texts.some(text => text.text === 'Arbitrage'))
  assert.ok(texts.some(text => text.text.startsWith('Prices as of ')))
  assert.equal(texts.some(text => /https?:|www\./i.test(text.text)), false)

  const marketAt = texts.findIndex(text => text.text === spec.marketLabel)
  assert.ok(marketAt >= 0)
  let cursor = marketAt + 1
  for (const item of spec.legs) {
    const start = texts.findIndex((text, index) => index >= cursor && text.text === item.selection)
    assert.ok(start >= 0, item.selection)
    assert.equal(texts[start + 1].text, item.book)
    assert.equal(texts[start + 2].text, formatOdds(item.odds))
    assert.equal(texts[start + 3].text, formatShareMoney(item.stake))
    cursor = start + 4
  }
  assert.equal(texts.some(text => text.text === 'BetMGM'), false)
  assert.equal(texts.some(text => text.text === 'Pinnacle'), false)
})

test('the share image keeps the books the prices were fetched from', () => {
  const kick = '2026-12-21T20:00:00.000Z'
  const event: OddsEvent = {
    id: 'share-arb',
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: kick,
    home_team: 'Los Angeles Lakers',
    away_team: 'Boston Celtics',
    bookmakers: [
      {
        key: 'draftkings',
        title: 'DraftKings',
        last_update: kick,
        markets: [{
          key: 'h2h',
          last_update: '2026-12-21T18:00:00.000Z',
          outcomes: [
            { name: 'Boston Celtics', price: 110, link: 'https://sportsbook.draftkings.com/bet/celtics' },
            { name: 'Los Angeles Lakers', price: -130, link: 'https://sportsbook.draftkings.com/bet/lakers' },
          ],
        }],
      },
      {
        key: 'fanduel',
        title: 'FanDuel',
        last_update: kick,
        markets: [{
          key: 'h2h',
          last_update: '2026-12-21T18:04:00.000Z',
          outcomes: [
            { name: 'Boston Celtics', price: -120, link: 'https://sportsbook.fanduel.com/bet/celtics' },
            { name: 'Los Angeles Lakers', price: -102, link: 'https://sportsbook.fanduel.com/bet/lakers' },
          ],
        }],
      },
      {
        key: 'betmgm',
        title: 'BetMGM',
        last_update: kick,
        markets: [{
          key: 'h2h',
          last_update: kick,
          outcomes: [
            { name: 'Boston Celtics', price: -110 },
            { name: 'Los Angeles Lakers', price: -110 },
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
            { name: 'Boston Celtics', price: 200, link: 'https://www.pinnacle.com/celtics' },
            { name: 'Los Angeles Lakers', price: 180, link: 'https://www.pinnacle.com/lakers' },
          ],
        }],
      },
    ],
  }

  const moneyline = findArbitrageOpportunities([event], 0).find(arb => arb.market === 'Moneyline')
  assert.ok(moneyline)
  const spec = buildArbShareSpec(moneyline, 1000, new Date('2026-12-21T16:00:00.000Z'))
  const bySelection = new Map(spec.legs.map(item => [item.selection, item]))
  assert.equal(bySelection.get('Boston Celtics')?.book, 'DraftKings')
  assert.equal(bySelection.get('Boston Celtics')?.odds, 110)
  assert.equal(bySelection.get('Los Angeles Lakers')?.book, 'FanDuel')
  assert.equal(bySelection.get('Los Angeles Lakers')?.odds, -102)
  assert.equal(spec.legs.some(item => item.book === 'BetMGM' || item.book === 'Pinnacle'), false)

  const { ctx, texts } = recordingContext()
  drawArbShare(ctx, spec)
  assertInside(texts, spec.width, spec.height)
  const drawn = texts.map(text => text.text).join('\n')
  assert.match(drawn, /DraftKings/)
  assert.match(drawn, /FanDuel/)
  assert.equal(drawn.includes('BetMGM'), false)
  assert.equal(drawn.includes('Pinnacle'), false)
  assert.equal(drawn.includes('draftkings.com'), false)
  assert.equal(drawn.includes('pinnacle.com'), false)
  assert.equal(/github\.io|HotHandAnalytics/i.test(drawn), false)
  assert.ok(texts.some(text => text.text === HOT_HAND_NAME))
})

test('a three-leg price and an alt line stay on the books that quoted them', () => {
  const spec = buildArbShareSpec(opportunity({
    awayTeam: 'Portland Timbers',
    homeTeam: 'Seattle Sounders',
    market: 'Moneyline',
    isAltLine: true,
    profitPercent: 4.5,
    legs: [
      leg({ selection: 'Portland Timbers', odds: 180, book: 'DraftKings', stakePercent: 30 }),
      leg({ selection: 'Seattle Sounders', odds: 160, book: 'FanDuel', stakePercent: 32 }),
      leg({ selection: 'Draw', odds: 210, book: 'Polymarket US', stakePercent: 38, lastUpdate: '2026-12-21T18:10:00.000Z' }),
    ],
  }), 1000, new Date('2026-12-21T16:00:00.000Z'))
  assert.equal(spec.marketLabel, 'Moneyline · Alt')
  assert.equal(spec.height, arbShareHeight(3))
  assert.deepEqual(spec.legs.map(item => item.book), ['DraftKings', 'FanDuel', 'Polymarket US'])
  const { ctx, texts } = recordingContext()
  drawArbShare(ctx, spec)
  assertInside(texts, spec.width, spec.height)
  assert.ok(texts.some(text => text.text === 'Polymarket US'))
  assert.ok(texts.some(text => text.text === 'Draw'))
  assert.ok(texts.some(text => text.text === '+210'))
  assert.equal(spec.pricedAt.toISOString(), '2026-12-21T18:10:00.000Z')
})

test('long names stay inside the phone frame and a missing time uses the screen clock', () => {
  const fallback = new Date('2026-12-21T16:30:00.000Z')
  const away = 'Northwestern State Demons of Natchitoches Parish'
  const home = 'Southeast Missouri State Redhawks Basketball Club'
  const spec = buildArbShareSpec(opportunity({
    awayTeam: away,
    homeTeam: home,
    legs: [
      leg({ selection: away, book: 'A'.repeat(80), lastUpdate: 'nope' }),
      leg({ selection: home, book: 'FanDuel', odds: -102, lastUpdate: '' }),
    ],
  }), Number.NaN, fallback)
  assert.equal(spec.pricedAt.toISOString(), fallback.toISOString())
  assert.equal(spec.legs[0].stake, 0)
  assert.equal(spec.stakeLabel.startsWith('$0.00 stake'), true)
  const { ctx, texts } = recordingContext()
  drawArbShare(ctx, spec)
  assertInside(texts, spec.width, spec.height)
  const shortened = texts.filter(text => text.text.includes('…'))
  assert.ok(shortened.length >= 2)
  assert.ok(shortened.some(text => text.text.startsWith('Northwestern')))
  assert.equal(texts.some(text => /github\.io|HotHandAnalytics/i.test(text.text)), false)
  assert.ok(texts.some(text => text.text === HOT_HAND_NAME))
})

test('eight legs still name every book inside the phone frame', () => {
  const legs = Array.from({ length: 8 }, (_, index) => leg({
    selection: `Side ${index + 1}`,
    book: `Book ${index + 1}`,
    odds: 100 + index,
    stakePercent: 12.5,
  }))
  const spec = buildArbShareSpec(opportunity({ legs, market: 'Moneyline' }), 1000, new Date('2026-12-21T16:00:00.000Z'))
  assert.equal(spec.height, ARB_SHARE_MAX_HEIGHT)
  const { ctx, texts } = recordingContext()
  drawArbShare(ctx, spec)
  assertInside(texts, spec.width, spec.height)
  for (const item of legs) {
    assert.ok(texts.some(text => text.text === item.book), item.book)
    assert.ok(texts.some(text => text.text === item.selection), item.selection)
  }
})

test('the phone hand keeps separated fingers at footer size', () => {
  const boxes: { x: number; y: number; w: number; h: number; color: string }[] = []
  let color = '#000000'
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const include = (x: number, y: number) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  const ctx = recordingContext().ctx
  ctx.fillStyle = '#000000'
  const mark = (x: number, y: number) => { include(x, y) }
  ctx.beginPath = () => { minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity }
  ctx.moveTo = mark
  ctx.lineTo = mark
  ctx.quadraticCurveTo = (cpx, cpy, x, y) => { mark(cpx, cpy); mark(x, y) }
  ctx.fill = () => {
    boxes.push({ x: minX, y: minY, w: maxX - minX, h: maxY - minY, color: String(ctx.fillStyle) })
  }
  drawPhoneHandMark(ctx, 0, 0, 28)
  assert.ok(boxes.some(box => box.color === '#f97316'))
  assert.ok(boxes.some(box => box.color === '#fde047'))
  const fingers = boxes
    .filter(box => box.color === '#22c55e' && box.h > box.w * 1.4 && box.w <= 10)
    .sort((a, b) => a.x - b.x)
  assert.equal(fingers.length, 4)
  for (let index = 1; index < fingers.length; index += 1) {
    const gap = fingers[index].x - (fingers[index - 1].x + fingers[index - 1].w)
    assert.ok(gap >= 2, `finger gap ${gap}px`)
  }
  const share = readFileSync(new URL('./arb-share.ts', import.meta.url), 'utf8')
  assert.equal(share.includes('drawHotHandMark'), false)
})

test('sharing does not reach the odds API', () => {
  const share = readFileSync(new URL('./arb-share.ts', import.meta.url), 'utf8')
  const button = readFileSync(new URL('../components/ShareArbitrageButton.tsx', import.meta.url), 'utf8')
  for (const source of [share, button]) {
    assert.equal(source.includes('the-odds-api'), false)
    assert.equal(source.includes('acesapi'), false)
    assert.equal(source.includes('github.io'), false)
    assert.equal(/fetch\s*\(/.test(source), false)
  }
})
