import type { LineDiscrepancy } from './types'
import {
  LINE_SHOP_ODDS_CEILING,
  LINE_SHOP_ODDS_FLOOR,
  decimalToAmerican,
  formatOdds,
  impliedProbability,
  oddsSliderLabel,
} from './odds-utils'
import type { BoardMarketFilter } from './board-link'

export const SHARE_ROW_LIMIT = 8

/** Live Pages address. Printed on every export so the image can be traced back. */
export const HOT_HAND_NAME = 'Hot Hand'
export const HOT_HAND_URL = 'littleriverdevelopment.github.io/HotHandAnalytics.io'

export const SHARE_FORMATS = {
  landscape: { width: 1200, height: 675, label: 'X image 1200×675' },
  square: { width: 1200, height: 1200, label: 'Square 1200×1200' },
} as const

export type ShareFormat = keyof typeof SHARE_FORMATS

/**
 * Matchup is two lines (away, then @ home) so long team names keep their own width.
 * Sizes are the largest that fit 8 rows in each format.
 */
export const SHARE_TYPE = {
  landscape: { matchup: 26, market: 18, price: 22 },
  square: { matchup: 28, market: 20, price: 24 },
} as const

export interface BoardShareRow {
  awayTeam: string
  homeTeam: string
  sportTitle?: string
  marketLabel: string
  typicalOdds: number
  bestOdds: number
  bestBook: string
  gap: number
}

export interface BoardShareSpec {
  format: ShareFormat
  width: number
  height: number
  title: string
  detail: string
  timestampLabel: string
  rows: BoardShareRow[]
  totalCount: number
}

export interface ShareDrawContext {
  fillStyle: string | CanvasGradient | CanvasPattern
  font: string
  textAlign: CanvasTextAlign
  textBaseline: CanvasTextBaseline
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): { width: number }
  beginPath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void
  closePath(): void
  fill(): void
  save(): void
  restore(): void
  translate(x: number, y: number): void
  rotate(angle: number): void
}

const MARKET_LABELS: Record<BoardMarketFilter, string> = {
  all: 'All markets',
  moneyline: 'Moneyline',
  spread: 'Spread',
  total: 'Total',
  alt: 'Alt lines',
}

/** Median no-vig-free price across the books quoting this side, in American odds. */
export function typicalMarketOdds(prices: number[]): number {
  const usable = prices.filter(price => Number.isFinite(price) && price !== 0)
  if (usable.length === 0) return 0
  const probs = usable.map(impliedProbability).sort((a, b) => a - b)
  const mid = Math.floor(probs.length / 2)
  const median = probs.length % 2 === 1 ? probs[mid] : (probs[mid - 1] + probs[mid]) / 2
  if (!Number.isFinite(median) || median <= 0 || median >= 1) return usable[0]
  return decimalToAmerican(1 / median)
}

export function toBoardShareRows(rows: LineDiscrepancy[], limit = SHARE_ROW_LIMIT): BoardShareRow[] {
  return rows.slice(0, limit).map(row => {
    const typicalOdds = typicalMarketOdds(row.allBookOdds.map(book => book.odds))
    const marketLabel = [row.market, row.isAltLine ? 'Alt' : '', row.betType].filter(Boolean).join(' · ')
    return {
      awayTeam: row.awayTeam,
      homeTeam: row.homeTeam,
      ...(row.sportTitle ? { sportTitle: row.sportTitle } : {}),
      marketLabel,
      typicalOdds,
      bestOdds: row.bestOdds,
      bestBook: row.bestBook,
      gap: row.bestOdds - typicalOdds,
    }
  })
}

export function fitText(measure: (text: string) => number, text: string, maxWidth: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (maxWidth <= 0 || !clean) return ''
  if (measure(clean) <= maxWidth) return clean
  const ellipsis = '…'
  if (measure(ellipsis) > maxWidth) return ''
  let best = 0
  let lo = 0
  let hi = clean.length
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    const candidate = `${clean.slice(0, mid).trimEnd()}${ellipsis}`
    if (measure(candidate) <= maxWidth) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  const cut = clean.slice(0, best).trimEnd()
  return cut ? `${cut}${ellipsis}` : ellipsis
}

export function formatShareTimestamp(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date)
}

export function gapLabel(gap: number): string {
  if (gap > 0) return `+${gap}`
  return String(gap)
}

export interface PriceChunk {
  text: string
  x: number
  role: 'market' | 'best' | 'book' | 'gap'
}

/** Lay the normal price to the left of the best price, then the book name and the gap. */
export function layoutPriceLine(
  measure: (text: string) => number,
  parts: { market: string; best: string; book: string; gap: string },
  width: number
): PriceChunk[] {
  const marketW = measure(parts.market)
  const bestW = measure(parts.best)
  const gapW = measure(parts.gap)
  const gapX = Math.max(0, width - gapW)
  const bestX = marketW + 14
  const bookX = bestX + bestW + 14
  const bookMax = Math.max(0, gapX - 12 - bookX)
  const book = bookMax >= 8 ? fitText(measure, parts.book, bookMax) : ''
  const chunks: PriceChunk[] = [
    { text: parts.market, x: 0, role: 'market' },
    { text: parts.best, x: bestX, role: 'best' },
  ]
  if (book) chunks.push({ text: book, x: bookX, role: 'book' })
  chunks.push({ text: parts.gap, x: gapX, role: 'gap' })
  return chunks
}

const PRICE_FONTS = [28, 26, 22, 18, 16]

export function priceLineFontSize(
  measureAt: (size: number, text: string) => number,
  parts: { market: string; best: string; gap: string },
  width: number
): number {
  for (const size of PRICE_FONTS) {
    const needed = measureAt(size, parts.market) + measureAt(size, parts.best) + measureAt(size, parts.gap) + 42 + 72
    if (needed <= width) return size
  }
  return PRICE_FONTS[PRICE_FONTS.length - 1]
}

function marketCaption(market: string): string {
  if (market in MARKET_LABELS) return MARKET_LABELS[market as BoardMarketFilter]
  return 'All markets'
}

export function buildBoardShareSpec(input: {
  format: ShareFormat
  rows: LineDiscrepancy[]
  sportTitle: string
  allSports: boolean
  rowSport: string
  market: string
  book: string
  oddsMin: number
  oddsMax: number
  pricedAt: Date
}): BoardShareSpec {
  const size = SHARE_FORMATS[input.format]
  const scope = input.allSports
    ? input.rowSport && input.rowSport !== 'all' ? input.rowSport : 'All sports'
    : input.sportTitle
  const shown = Math.min(SHARE_ROW_LIMIT, input.rows.length)
  const count = input.rows.length === 0 ? 'No lines in this view' : `Top ${shown} of ${input.rows.length}`
  const detail = [
    count,
    marketCaption(input.market),
    input.book && input.book !== 'all' ? input.book : '',
    oddsSliderLabel(input.oddsMin, input.oddsMax, LINE_SHOP_ODDS_FLOOR, LINE_SHOP_ODDS_CEILING),
  ].filter(Boolean).join(' · ')
  return {
    format: input.format,
    width: size.width,
    height: size.height,
    title: `Line Shop · ${scope}`,
    detail,
    timestampLabel: `Prices as of ${formatShareTimestamp(input.pricedAt)}`,
    rows: toBoardShareRows(input.rows),
    totalCount: input.rows.length,
  }
}

export function shareColumnInnerWidth(format: ShareFormat): number {
  const { width } = SHARE_FORMATS[format]
  const columns = format === 'landscape' ? 2 : 1
  const colW = (width - 28 * 2 - 16 * (columns - 1)) / columns
  return colW - 28
}

export function shareFileName(spec: BoardShareSpec, pricedAt: Date): string {
  const stamp = pricedAt.toISOString().slice(0, 16).replace(/[:-]/g, '').replace('T', '-')
  return `hot-hand-line-shop-${spec.format}-${stamp}.png`
}

function roundRect(ctx: ShareDrawContext, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

/** Geometric Hot Hand mark. Drawn in canvas so the export does not pull in any other logo. */
export function drawHotHandMark(ctx: ShareDrawContext, x: number, y: number, size: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = '#22c55e'
  const fingerW = size * 0.13
  const gap = size * 0.04
  const heights = [0.34, 0.46, 0.44, 0.32]
  let cursor = size * 0.24
  for (const ratio of heights) {
    const height = size * ratio
    const top = size * 0.48 - height
    roundRect(ctx, cursor, top, fingerW, height, fingerW / 2)
    ctx.fill()
    cursor += fingerW + gap
  }
  roundRect(ctx, size * 0.2, size * 0.42, size * 0.58, size * 0.46, size * 0.16)
  ctx.fill()
  ctx.translate(size * 0.16, size * 0.62)
  ctx.rotate(-0.65)
  roundRect(ctx, 0, -fingerW / 2, size * 0.3, fingerW, fingerW / 2)
  ctx.fill()
  ctx.restore()
}

function drawFitted(
  ctx: ShareDrawContext,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  font: string,
  color: string
): string {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const fitted = fitText(value => ctx.measureText(value).width, text, maxWidth)
  if (fitted) ctx.fillText(fitted, x, y)
  return fitted
}

export function drawBoardShare(ctx: ShareDrawContext, spec: BoardShareSpec) {
  const { width, height } = spec
  const type = SHARE_TYPE[spec.format]
  const pad = 28
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#0a0b0f'
  ctx.fillRect(0, 0, width, height)

  const mark = 72
  drawHotHandMark(ctx, pad, 20, mark)
  const brandX = pad + mark + 16
  const rightX = Math.round(width * 0.46)
  const brandW = rightX - brandX - 16
  drawFitted(ctx, HOT_HAND_NAME, brandX, 36, brandW, '700 40px Inter, system-ui, sans-serif', '#f8fafc')

  const rightW = width - pad - rightX
  drawFitted(ctx, spec.title, rightX, 24, rightW, '700 28px Inter, system-ui, sans-serif', '#f8fafc')
  drawFitted(ctx, spec.detail, rightX, 58, rightW, '500 16px Inter, system-ui, sans-serif', '#cbd5e1')
  drawFitted(ctx, spec.timestampLabel, rightX, 82, rightW, '600 16px Inter, system-ui, sans-serif', '#e2e8f0')

  ctx.fillStyle = '#22c55e'
  ctx.fillRect(pad, 112, width - pad * 2, 3)

  const footerH = 48
  const top = 122
  const bottom = height - footerH
  const columns = spec.format === 'landscape' ? 2 : 1
  const rowsPerColumn = spec.format === 'landscape' ? 4 : SHARE_ROW_LIMIT
  const colGap = 16
  const colW = (width - pad * 2 - colGap * (columns - 1)) / columns
  const rowH = (bottom - top) / rowsPerColumn

  if (spec.rows.length === 0) {
    drawFitted(
      ctx,
      'No line discrepancies in this view',
      pad,
      top + 24,
      width - pad * 2,
      '600 32px Inter, system-ui, sans-serif',
      '#cbd5e1'
    )
  }

  spec.rows.forEach((row, index) => {
    const column = Math.floor(index / rowsPerColumn)
    const rowIndex = index % rowsPerColumn
    const x = pad + column * (colW + colGap)
    const y = top + rowIndex * rowH
    ctx.fillStyle = '#12141a'
    roundRect(ctx, x, y + 4, colW, rowH - 8, 12)
    ctx.fill()

    const innerX = x + 14
    const innerW = colW - 28
    const innerBottom = y + rowH - 8
    let cursor = y + 8
    const awayLine = row.sportTitle ? `${row.sportTitle} · ${row.awayTeam}` : row.awayTeam
    drawFitted(
      ctx,
      awayLine,
      innerX,
      cursor,
      innerW,
      `700 ${type.matchup}px Inter, system-ui, sans-serif`,
      '#f8fafc'
    )
    cursor += type.matchup + 2
    drawFitted(
      ctx,
      `@ ${row.homeTeam}`,
      innerX,
      cursor,
      innerW,
      `700 ${type.matchup}px Inter, system-ui, sans-serif`,
      '#f8fafc'
    )
    cursor += type.matchup + 4
    drawFitted(
      ctx,
      row.marketLabel,
      innerX,
      cursor,
      innerW,
      `500 ${type.market}px Inter, system-ui, sans-serif`,
      '#cbd5e1'
    )
    cursor += type.market + 4

    const parts = {
      market: `Market ${formatOdds(row.typicalOdds)}`,
      best: `Best ${formatOdds(row.bestOdds)}`,
      book: row.bestBook,
      gap: gapLabel(row.gap),
    }
    const measureAt = (size: number, text: string) => {
      ctx.font = `700 ${size}px Inter, system-ui, sans-serif`
      return ctx.measureText(text).width
    }
    let priceSize = Math.min(type.price, priceLineFontSize(measureAt, parts, innerW))
    if (cursor + priceSize > innerBottom) {
      priceSize = Math.max(16, innerBottom - cursor)
    }
    ctx.font = `700 ${priceSize}px Inter, system-ui, sans-serif`
    const measure = (text: string) => ctx.measureText(text).width
    const chunks = layoutPriceLine(measure, parts, innerW)
    for (const chunk of chunks) {
      const color = chunk.role === 'best' || chunk.role === 'gap' ? '#4ade80' : chunk.role === 'book' ? '#e2e8f0' : '#cbd5e1'
      ctx.font = `700 ${priceSize}px Inter, system-ui, sans-serif`
      ctx.fillStyle = color
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(chunk.text, innerX + chunk.x, cursor)
    }
  })

  const footerY = height - footerH + 6
  drawHotHandMark(ctx, pad, footerY, 32)
  drawFitted(
    ctx,
    `${HOT_HAND_NAME}  ·  ${HOT_HAND_URL}`,
    pad + 44,
    footerY + 4,
    width - pad * 2 - 44,
    '600 20px Inter, system-ui, sans-serif',
    '#e2e8f0'
  )
}

export async function downloadBoardShare(spec: BoardShareSpec, filename: string): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = spec.width
  canvas.height = spec.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not build the image')
  drawBoardShare(context, spec)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not build the image')
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
