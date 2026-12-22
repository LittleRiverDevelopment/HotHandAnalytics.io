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
  EDGE_SHARE_SIZE,
  buildBoardShareSpec,
  buildEdgeShareSpec,
  drawBoardShare,
  drawEdgeShare,
  fitText,
  formatShareTimestamp,
  layoutQuoteLabels,
  quoteLabel,
  shareColumnInnerWidth,
  shareQuotes,
  takeLabel,
  toBoardShareRows,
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

test('the take quote is the best book, and every other book keeps its price', () => {
  const [shared] = toBoardShareRows([row()])
  const best = shared.quotes.find(quote => quote.best)
  assert.ok(best)
  assert.equal(best.book, 'DraftKings')
  assert.equal(best.odds, -102)
  assert.equal(takeLabel(best), 'Take DraftKings -102')
  assert.equal(shared.quotes.filter(quote => quote.best).length, 1)
  assert.deepEqual(
    shared.quotes.filter(quote => !quote.best).map(quoteLabel).sort(),
    ['BetMGM  -110', 'Caesars  -115', 'FanDuel  -110']
  )
  assert.equal(shared.marketLabel, 'Spread · Golden State Warriors +3.5')
  const marked = shareQuotes(row({ bestBook: 'Polymarket US', bestOdds: 120, allBookOdds: [
    { book: 'DraftKings', odds: -102 },
    { book: 'FanDuel', odds: -110 },
  ] }))
  assert.equal(marked.find(quote => quote.best)?.book, 'Polymarket US')
})

test('share rows keep the top 5 and carry the sport on an all-sports board', () => {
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

test('book prices wrap inside the row and a crowded line keeps a remainder count', () => {
  const width = 280
  const measure = measureOf(18)
  const labels = ['FanDuel  -110', 'BetMGM  -108', 'Caesars  -115', 'DraftKings  -120', 'Kalshi  +105']
  const { placed, hidden } = layoutQuoteLabels(measure, labels, width, 22, 2)
  assert.ok(placed.length >= 2)
  assert.ok(hidden > 0)
  assert.ok(placed.some(chip => chip.text.startsWith('+')))
  for (const chip of placed) {
    assert.ok(chip.x >= 0)
    assert.ok(chip.x + chip.width <= width + 0.5)
    assert.ok(chip.y < 22 * 2)
  }
  const wide = layoutQuoteLabels(measure, ['Polymarket US International Desk  -110'], 180, 22, 1)
  assert.match(wide.placed[0].text, /…$/)
  assert.ok(wide.placed[0].width <= 180)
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
    const absurd = 'A'.repeat(200)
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
      const take = texts.find(text => text.text.startsWith('Take DraftKings'))
      assert.ok(take)
      assert.ok(texts.some(text => text.text.includes('FanDuel')))
      assert.ok(texts.some(text => text.text.includes('Caesars')))
      assert.equal(texts.some(text => text.text.startsWith('Market ')), false)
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
  assert.equal(drawn.texts.filter(text => text.text.startsWith('Take ')).length, SHARE_ROW_LIMIT)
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
  assert.ok(texts.some(text => text.text.includes('Polymarket US')))
})

test('one share row draws the price, the cents, and the book inside a sendable frame', () => {
  const spec = buildEdgeShareSpec({
    awayTeam: 'Boston Celtics',
    homeTeam: 'Los Angeles Lakers',
    market: 'Spread',
    selection: 'Boston Celtics +3.5',
    odds: 130,
    book: 'DraftKings',
    fairOdds: 100,
    edgeCents: 6.521,
    pricedAt: new Date('2026-12-18T18:00:00.000Z'),
  })
  assert.equal(spec.width, EDGE_SHARE_SIZE.width)
  assert.equal(spec.height, EDGE_SHARE_SIZE.height)
  assert.equal(spec.width, 1200)
  assert.equal(spec.height, 400)
  assert.equal(spec.takeLabel, 'Take DraftKings +130')
  assert.equal(spec.edgeLabel, '6.5¢ edge')
  const { ctx, texts } = recordingContext()
  drawEdgeShare(ctx, spec)
  assertInside(texts, spec.width, spec.height)
  assert.ok(texts.some(text => text.text === HOT_HAND_NAME))
  assert.ok(texts.some(text => text.text.includes(HOT_HAND_URL)))
  assert.ok(texts.some(text => text.text === 'Take DraftKings +130'))
  assert.ok(texts.some(text => text.text === '6.5¢ edge'))
  assert.ok(texts.some(text => text.text.includes('Boston Celtics @ Los Angeles Lakers') || text.text.includes('Boston Celtics')))
  assert.equal(texts.some(text => text.text.startsWith('Take Pinnacle')), false)
  assert.equal(texts.some(text => /draftkings\.com|logo/i.test(text.text)), false)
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
    sort: 'odds' as const,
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
  assert.equal(read.sort, 'odds')
  assert.equal(readBoardLink('?sort=book').sort, 'odds')
  assert.equal(read.dir, 'asc')

  const compact = mergeBoardLink(search, {
    tab: 'discrepancies',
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
  assert.equal(mergeBoardLink('', { tab: 'ev' }), '?tab=ev')
})

test('a bad query does not invent a sport or a backwards odds range', () => {
  const read = readBoardLink('?sport=curling&market=prop&min=400&max=-400&tab=nope')
  assert.equal(read.sport, undefined)
  assert.equal(read.market, undefined)
  assert.equal(read.tab, undefined)
  assert.equal(read.oddsMin, undefined)
  assert.equal(read.oddsMax, undefined)
})
