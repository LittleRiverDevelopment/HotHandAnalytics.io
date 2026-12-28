import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HOT_HAND_NAME, HOT_HAND_URL, type ShareDrawContext } from './board-share'
import type { BuiltParlay } from './parlay'
import {
  PARLAY_SLOT_SHARE,
  buildParlaySlotShareSpec,
  drawParlaySlotShare,
  parlaySlotShareFileName,
} from './parlay-slot-share'

function ticket(): BuiltParlay {
  return {
    book: 'BetMGM',
    decimalOdds: 10.09,
    americanOdds: 909,
    priceEdge: 3.1,
    fairProbability: 0.09,
    evPercent: -5.2,
    legs: [
      {
        eventId: 'g1',
        homeTeam: 'Los Angeles Lakers',
        awayTeam: 'Boston Celtics',
        market: 'Moneyline',
        selection: 'Boston Celtics',
        odds: -105,
        book: 'BetMGM',
        edge: 1.2,
        evPercent: -3.3,
        fairProbability: 0.5,
        commenceTime: '2026-12-23T20:35:00.000Z',
      },
      {
        eventId: 'g2',
        homeTeam: 'Golden State Warriors',
        awayTeam: 'Phoenix Suns',
        market: 'Moneyline',
        selection: 'Phoenix Suns',
        odds: 120,
        book: 'BetMGM',
        edge: 1.1,
        evPercent: -1.1,
        fairProbability: 0.45,
        commenceTime: '2026-12-23T22:35:00.000Z',
      },
      {
        eventId: 'g3',
        homeTeam: 'Denver Nuggets',
        awayTeam: 'Oklahoma City Thunder',
        market: 'Moneyline',
        selection: 'Oklahoma City Thunder',
        odds: 135,
        book: 'BetMGM',
        edge: 0.9,
        evPercent: -0.9,
        fairProbability: 0.4,
        commenceTime: '2026-12-23T23:35:00.000Z',
      },
    ],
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
    clip() {},
    arc() {},
    drawImage() {},
  }
  return { ctx, texts }
}

test('the parlay slot card is the Line Shop X size', () => {
  const spec = buildParlaySlotShareSpec(ticket(), new Date('2026-12-27T20:00:00.000Z'))
  assert.equal(spec.width, 1200)
  assert.equal(spec.height, 675)
  assert.equal(spec.width, PARLAY_SLOT_SHARE.width)
  assert.equal(spec.height, PARLAY_SLOT_SHARE.height)
  assert.equal(parlaySlotShareFileName(spec.pricedAt), 'hot-hand-parlay-slot-20261227-2000.png')
  assert.equal(spec.detail, '3-leg · BetMGM · +909')
  assert.equal(spec.oddsLabel, '+909')
})

test('the card uses the Hot Hand name, site URL, and plain-text book names', () => {
  const spec = buildParlaySlotShareSpec(ticket(), new Date('2026-12-27T20:00:00.000Z'))
  const { ctx, texts } = recordingContext()
  drawParlaySlotShare(ctx, spec)
  const drawn = texts.map(item => item.text)
  assert.equal(drawn.includes(HOT_HAND_NAME), true)
  assert.equal(drawn.some(text => text.includes(HOT_HAND_URL)), true)
  assert.equal(drawn.includes('BetMGM'), true)
  assert.equal(drawn.some(text => /draftkings\.com|fanduel\.com|logo/i.test(text)), false)
  assert.equal(spec.legs.every(leg => leg.book === 'BetMGM'), true)
})

test('the card draws the provided Hot Hand JPG insignia in the header and footer', () => {
  const spec = buildParlaySlotShareSpec(ticket(), new Date('2026-12-27T20:00:00.000Z'))
  const { ctx } = recordingContext()
  const draws: Array<{ x: number; y: number; size: number }> = []
  ctx.drawImage = (_image, x, y, w) => {
    draws.push({ x, y, size: w })
  }
  drawParlaySlotShare(ctx, spec, {} as CanvasImageSource)
  assert.equal(draws.length, 2)
  assert.equal(draws[0].size, 128)
  assert.equal(draws[1].size, 52)
})
