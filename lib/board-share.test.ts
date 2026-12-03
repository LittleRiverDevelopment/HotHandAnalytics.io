import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SPORTS, type LineDiscrepancy } from './types'
import { mergeBoardLink, readBoardLink } from './board-link'
import {
  HOT_HAND_NAME,
  HOT_HAND_URL,
  SHARE_FORMATS,
  SHARE_ROW_LIMIT,
  SHARE_TYPE,
  buildBoardShareSpec,
  drawBoardShare,
  fitText,
  formatShareTimestamp,
  layoutPriceLine,
  shareColumnInnerWidth,
  toBoardShareRows,
  typicalMarketOdds,
  type ShareDrawContext,
} from './board-share'

function row(overrides: Partial<LineDiscrepancy> = {}): LineDiscrepancy {
  return {
    eventId: 'e1',
    homeTeam: 'Los Angeles Clippers',
    awayTeam: 'Golden State Warriors',
    market: 'Spread',
    betType: 'Golden State Warriors +3.5',
    bestOdds: -102,
    bestBook: 'DraftKings',
    worstOdds: -115,
    worstBook: 'FanDuel',
    spread: 13,
    confidenceScore: 70,
    commenceTime: '2026-12-03T02:00:00.000Z',
    allBookOdds: [
      { book: 'DraftKings', odds: -102 },
      { book: 'FanDuel', odds: -110 },
      { book: 'BetMGM', odds: -110 },
      { book: 'Caesars', odds: -115 },
    ],
    ...overrides,
  }
}

function measureOf(size: number) {
  return (text: string) => text.length * size * 0.56
}

interface DrawnText {
  text: string
  x: number
  y: number
  font: string
  color: string
}

function fontSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font)
  return match ? Number(match[1]) : 16
}

function recordingContext(charFactor = 0.56): { ctx: ShareDrawContext; texts: DrawnText[]; colors: string[] } {
  const texts: DrawnText[] = []
  const colors: string[] = []
  const state = { fillStyle: '#000000', font: '16px sans-serif', textAlign: 'left' as CanvasTextAlign, textBaseline: 'top' as CanvasTextBaseline }
  const stack: (typeof state)[] = []
  const ctx: ShareDrawContext = {
    get fillStyle() { return state.fillStyle },
    set fillStyle(value: string | CanvasGradient | CanvasPattern) {
      state.fillStyle = String(value)
      colors.push(String(value))
    },
    get font() { return state.font },
    set font(value: string) { state.font = value },
    get textAlign() { return state.textAlign },
    set textAlign(value: CanvasTextAlign) { state.textAlign = value },
    get textBaseline() { return state.textBaseline },
    set textBaseline(value: CanvasTextBaseline) { state.textBaseline = value },
    fillRect() {},
    fillText(text, x, y) {
      texts.push({ text, x, y, font: state.font, color: state.fillStyle })
    },
    measureText(text) {
      return { width: text.length * fontSize(state.font) * charFactor }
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
  return { ctx, texts, colors }
}

function assertInside(texts: DrawnText[], width: number, height: number, charFactor = 0.56) {
  for (const text of texts) {
    const size = fontSize(text.font)
    const textWidth = text.text.length * size * charFactor
    assert.ok(text.x >= -0.5, `${text.text} starts left of the canvas`)
    assert.ok(text.x + textWidth <= width + 0.5, `${text.text} runs past the right edge`)
    assert.ok(text.y >= -0.5, `${text.text} starts above the canvas`)
    assert.ok(text.y + size <= height + 0.5, `${text.text} runs past the bottom edge`)
  }
}

test('typical price sits with the crowd and the gap is best minus that price', () => {
  const typical = typicalMarketOdds([-102, -110, -110, -115])
  assert.ok(typical < -102 && typical > -115)
  const [shared] = toBoardShareRows([row()])
  assert.equal(shared.gap, shared.bestOdds - shared.typicalOdds)
  assert.ok(shared.gap > 0)
  assert.equal(shared.marketLabel, 'Spread · Golden State Warriors +3.5')
})

test('share rows keep the top 8 and carry the sport on an all-sports board', () => {
  const rows = Array.from({ length: 10 }, (_, index) => row({
    eventId: `e${index}`,
    awayTeam: `Away ${index}`,
    sportTitle: index % 2 === 0 ? 'NBA' : 'NFL',
  }))
  const shared = toBoardShareRows(rows)
  assert.equal(shared.length, SHARE_ROW_LIMIT)
  assert.equal(shared[0].sportTitle, 'NBA')
  assert.equal(shared[1].sportTitle, 'NFL')
  assert.equal(shared.some(item => item.awayTeam === 'Away 9'), false)
})

test('normal price is placed before the best price and a long book name is shortened', () => {
  const width = 360
  const parts = {
    market: 'Market -110',
    best: 'Best -102',
    book: 'Polymarket US International Desk',
    gap: '+8',
  }
  const chunks = layoutPriceLine(measureOf(22), parts, width)
  const market = chunks.find(chunk => chunk.role === 'market')!
  const best = chunks.find(chunk => chunk.role === 'best')!
  const book = chunks.find(chunk => chunk.role === 'book')!
  assert.ok(market.x < best.x)
  assert.equal(market.text, 'Market -110')
  assert.equal(best.text, 'Best -102')
  assert.match(book.text, /…$/)
  assert.ok(book.x > best.x)
  for (const chunk of chunks) {
    const right = chunk.x + measureOf(22)(chunk.text)
    assert.ok(right <= width + 0.5)
  }
})

test('long team names fit a column and absurd names stop at the column edge', () => {
  for (const format of ['landscape', 'square'] as const) {
    const width = shareColumnInnerWidth(format)
    const size = SHARE_TYPE[format].matchup
    const measure = measureOf(size)
    const away = format === 'landscape' ? 'NBA · Golden State Warriors' : 'NCAAB · Northern Kentucky Norse'
    const home = '@ Los Angeles Clippers'
    assert.equal(fitText(measure, away, width), away)
    assert.equal(fitText(measure, home, width), home)
    const absurd = 'A'.repeat(90)
    const fitted = fitText(measure, absurd, width)
    assert.match(fitted, /…$/)
    assert.ok(measure(fitted) <= width)
  }
})

test('each sport and the all-sports view draw inside the frame with the Hot Hand mark text', () => {
  const pricedAt = new Date('2026-12-02T23:46:00.000Z')
  for (const sport of SPORTS) {
    for (const format of ['landscape', 'square'] as const) {
      const spec = buildBoardShareSpec({
        format,
        rows: [row({ sportTitle: sport.title, awayTeam: `${sport.title} Visitors`, homeTeam: `${sport.title} Hosts` })],
        sportTitle: sport.title,
        allSports: false,
        rowSport: 'all',
        market: 'spread',
        book: 'Kalshi',
        oddsMin: -150,
        oddsMax: 200,
        pricedAt,
      })
      assert.equal(spec.width, SHARE_FORMATS[format].width)
      assert.equal(spec.height, SHARE_FORMATS[format].height)
      assert.match(spec.title, new RegExp(sport.title.replace('/', '\\/')))
      const { ctx, texts, colors } = recordingContext()
      drawBoardShare(ctx, spec)
      assertInside(texts, spec.width, spec.height)
      assert.ok(texts.some(text => text.text === HOT_HAND_NAME))
      assert.ok(texts.some(text => text.text.includes(HOT_HAND_URL)))
      assert.ok(texts.some(text => text.text.startsWith('Prices as of ')))
      assert.ok(texts.some(text => text.text.includes(sport.title)))
      assert.equal(colors.includes('#22c55e'), true)
      const market = texts.find(text => text.text.startsWith('Market '))
      const best = texts.find(text => text.text.startsWith('Best '))
      assert.ok(market && best)
      assert.equal(market.y, best.y)
      assert.ok(market.x < best.x)
      assert.ok(texts.some(text => text.text.includes('DraftKings')))
      assert.ok(texts.some(text => text.text.includes('Kalshi')))
    }
  }

  const allSports = buildBoardShareSpec({
    format: 'landscape',
    rows: SPORTS.map(sport => row({
      eventId: sport.key,
      sportTitle: sport.title,
      awayTeam: `${sport.title} Away Team`,
      homeTeam: `${sport.title} Home Team`,
      bestBook: 'Polymarket US',
    })),
    sportTitle: 'NBA',
    allSports: true,
    rowSport: 'all',
    market: 'all',
    book: 'all',
    oddsMin: -500,
    oddsMax: 500,
    pricedAt,
  })
  assert.match(allSports.title, /All sports/)
  assert.equal(allSports.rows.length, SHARE_ROW_LIMIT)
  const drawn = recordingContext()
  drawBoardShare(drawn.ctx, allSports)
  assertInside(drawn.texts, allSports.width, allSports.height)
  assert.equal(drawn.texts.filter(text => text.text.startsWith('Best ')).length, SHARE_ROW_LIMIT)
  assert.ok(drawn.texts.some(text => text.text.includes('NBA ·')))
  assert.ok(drawn.texts.some(text => text.text.includes('NFL ·')))
})

test('a very long matchup is shortened inside the landscape card', () => {
  const spec = buildBoardShareSpec({
    format: 'landscape',
    rows: [row({
      awayTeam: 'Northwestern State Demons of Natchitoches Parish',
      homeTeam: 'Southeast Missouri State Redhawks Basketball Club',
      bestBook: 'Polymarket US',
    })],
    sportTitle: 'NCAAB',
    allSports: false,
    rowSport: 'all',
    market: 'all',
    book: 'all',
    oddsMin: -500,
    oddsMax: 500,
    pricedAt: new Date('2026-12-02T23:46:00.000Z'),
  })
  const { ctx, texts } = recordingContext()
  drawBoardShare(ctx, spec)
  assertInside(texts, spec.width, spec.height)
  const away = texts.find(text => text.text.includes('Northwestern') || text.text.includes('Natchitoches'))
  assert.ok(away)
  assert.match(away.text, /…$/)
  assert.ok(texts.some(text => text.text === 'Polymarket US'))
})

test('timestamp includes the clock and a timezone name', () => {
  const label = formatShareTimestamp(new Date('2026-12-02T23:46:00.000Z'))
  assert.match(label, /2026/)
  assert.match(label, /Dec/)
  assert.match(label, /\d/)
  assert.match(label, /[A-Z]{2,5}/)
})

test('copy link keeps the current sport, all-sports scope, and filters', () => {
  const patch = {
    tab: 'discrepancies' as const,
    sport: 'icehockey_nhl' as const,
    scope: 'all' as const,
    market: 'total' as const,
    book: 'Polymarket US',
    rowSport: 'UFC/MMA',
    oddsMin: -150,
    oddsMax: 200,
    live: false,
    sort: 'book' as const,
    dir: 'asc' as const,
  }
  const search = mergeBoardLink('', patch, 'share')
  const read = readBoardLink(search)
  assert.equal(read.tab, 'discrepancies')
  assert.equal(read.sport, 'icehockey_nhl')
  assert.equal(read.scope, 'all')
  assert.equal(read.market, 'total')
  assert.equal(read.book, 'Polymarket US')
  assert.equal(read.rowSport, 'UFC/MMA')
  assert.equal(read.oddsMin, -150)
  assert.equal(read.oddsMax, 200)
  assert.equal(read.live, false)
  assert.equal(read.sort, 'book')
  assert.equal(read.dir, 'asc')

  const compact = mergeBoardLink(search, {
    tab: 'ev',
    sport: 'basketball_nba',
    scope: 'sport',
    market: 'all',
    book: 'all',
    rowSport: 'all',
    oddsMin: -500,
    oddsMax: 500,
    live: true,
    sort: 'spread',
    dir: 'desc',
  })
  assert.equal(compact, '')
})

test('a bad query does not invent a sport or a backwards odds range', () => {
  const read = readBoardLink('?sport=curling&market=prop&min=400&max=-400&tab=nope')
  assert.equal(read.sport, undefined)
  assert.equal(read.market, undefined)
  assert.equal(read.tab, undefined)
  assert.equal(read.oddsMin, undefined)
  assert.equal(read.oddsMax, undefined)
})
