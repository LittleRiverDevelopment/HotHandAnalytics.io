import type { LineDiscrepancy } from './types'
import {
  LINE_SHOP_ODDS_CEILING,
  LINE_SHOP_ODDS_FLOOR,
  formatOdds,
  oddsSliderLabel,
} from './odds-utils'
import type { BoardMarketFilter } from './board-link'

export const SHARE_ROW_LIMIT = 5

/** Live Pages address. Printed on every export so the image can be traced back. */
export const HOT_HAND_NAME = 'Hot Hand'
export const HOT_HAND_URL = 'littleriverdevelopment.github.io/HotHandAnalytics.io'

export const SHARE_FORMATS = {
  landscape: { width: 1200, height: 675, label: 'X image 1200×675' },
  square: { width: 1200, height: 1200, label: 'Square 1200×1200' },
} as const

export type ShareFormat = keyof typeof SHARE_FORMATS

/** One full-width row per shop, sized so the book list still fits five rows. */
export const SHARE_TYPE = {
  landscape: { matchup: 18, market: 15, price: 18 },
  square: { matchup: 32, market: 22, price: 28 },
} as const

export interface ShareQuote {
  book: string
  odds: number
  /** The book to take. Exactly one quote on a row is marked. */
  best: boolean
}

export interface BoardShareRow {
  awayTeam: string
  homeTeam: string
  sportTitle?: string
  marketLabel: string
  quotes: ShareQuote[]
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
  clip?(): void
  arc?(x: number, y: number, radius: number, startAngle: number, endAngle: number): void
  drawImage?(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void
}

const MARKET_LABELS: Record<BoardMarketFilter, string> = {
  all: 'All markets',
  moneyline: 'Moneyline',
  spread: 'Spread',
  total: 'Total',
  alt: 'Alt lines',
}

export function shareQuotes(row: Pick<LineDiscrepancy, 'allBookOdds' | 'bestBook' | 'bestOdds'>): ShareQuote[] {
  const source = row.allBookOdds.map(book => ({ book: book.book, odds: book.odds }))
  if (!source.some(quote => quote.book === row.bestBook && quote.odds === row.bestOdds)) {
    source.push({ book: row.bestBook, odds: row.bestOdds })
  }
  const sorted = source.sort((a, b) => b.odds - a.odds || a.book.localeCompare(b.book))
  const bestIndex = Math.max(0, sorted.findIndex(quote => quote.book === row.bestBook && quote.odds === row.bestOdds))
  return sorted.map((quote, index) => ({ ...quote, best: index === bestIndex }))
}

export function toBoardShareRows(rows: LineDiscrepancy[], limit = SHARE_ROW_LIMIT): BoardShareRow[] {
  return rows.slice(0, limit).map(row => ({
    awayTeam: row.awayTeam,
    homeTeam: row.homeTeam,
    ...(row.sportTitle ? { sportTitle: row.sportTitle } : {}),
    marketLabel: [row.market, row.isAltLine ? 'Alt' : '', row.betType].filter(Boolean).join(' · '),
    quotes: shareQuotes(row),
  }))
}

export function takeLabel(quote: ShareQuote): string {
  return `Take ${quote.book} ${formatOdds(quote.odds)}`
}

export function quoteLabel(quote: ShareQuote): string {
  return `${quote.book}  ${formatOdds(quote.odds)}`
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

export interface PlacedQuote {
  text: string
  x: number
  y: number
  width: number
  kind: 'quote' | 'more'
}

/** Wrap book prices onto as many lines as fit. Labels that still overflow are shortened. */
export function layoutQuoteLabels(
  measure: (text: string) => number,
  labels: string[],
  width: number,
  lineHeight: number,
  maxLines: number,
  startX = 0
): { placed: PlacedQuote[]; hidden: number } {
  const gap = 16
  const placed: PlacedQuote[] = []
  let line = 0
  let x = Math.max(0, startX)
  for (let index = 0; index < labels.length; index += 1) {
    let text = labels[index]
    let textWidth = measure(text)
    if (textWidth > width) {
      text = fitText(measure, text, width)
      textWidth = measure(text)
    }
    if (x > 0 && x + textWidth > width) {
      if (line + 1 >= maxLines) {
        const hidden = labels.length - index
        const more = `+${hidden}`
        const moreWidth = measure(more)
        if (x + moreWidth <= width) {
          placed.push({ text: more, x, y: line * lineHeight, width: moreWidth, kind: 'more' })
        }
        return { placed, hidden }
      }
      line += 1
      x = 0
    }
    placed.push({ text, x, y: line * lineHeight, width: textWidth, kind: 'quote' })
    x += textWidth + gap
  }
  return { placed, hidden: 0 }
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
  return width - 28 * 2 - 28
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

  const footerH = 44
  const top = 116
  const bottom = height - footerH
  const colW = width - pad * 2
  const rowH = (bottom - top) / SHARE_ROW_LIMIT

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
    const x = pad
    const y = top + index * rowH
    ctx.fillStyle = '#12141a'
    roundRect(ctx, x, y + 3, colW, rowH - 6, 12)
    ctx.fill()

    const innerX = x + 14
    const innerW = colW - 28
    const innerBottom = y + rowH - 8
    let cursor = y + 7
    const matchup = row.sportTitle
      ? `${row.sportTitle} · ${row.awayTeam} @ ${row.homeTeam}`
      : `${row.awayTeam} @ ${row.homeTeam}`
    const marketFont = `500 ${type.market}px Inter, system-ui, sans-serif`
    if (spec.format === 'square') {
      drawFitted(ctx, matchup, innerX, cursor, innerW, `700 ${type.matchup}px Inter, system-ui, sans-serif`, '#f8fafc')
      cursor += type.matchup + 4
      drawFitted(ctx, row.marketLabel, innerX, cursor, innerW, marketFont, '#94a3b8')
      cursor += type.market + 8
    } else {
      ctx.font = marketFont
      const marketBudget = Math.min(innerW * 0.42, 420)
      const marketText = fitText(value => ctx.measureText(value).width, row.marketLabel, marketBudget)
      const marketWidth = ctx.measureText(marketText).width
      ctx.fillStyle = '#94a3b8'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(marketText, innerX + innerW - marketWidth, cursor + 2)
      drawFitted(
        ctx,
        matchup,
        innerX,
        cursor,
        Math.max(40, innerW - marketWidth - 16),
        `700 ${type.matchup}px Inter, system-ui, sans-serif`,
        '#f8fafc'
      )
      cursor += type.matchup + 6
    }

    const best = row.quotes.find(quote => quote.best)
    const others = row.quotes.filter(quote => !quote.best)
    const pillH = type.price + 10
    const lineHeight = pillH + 4
    const maxLines = Math.max(1, Math.floor((innerBottom - cursor) / lineHeight))
    let startX = 0
    if (best) {
      const font = `700 ${type.price}px Inter, system-ui, sans-serif`
      ctx.font = font
      const label = fitText(value => ctx.measureText(value).width, takeLabel(best), innerW - 20)
      const labelWidth = ctx.measureText(label).width
      const pillW = Math.min(labelWidth + 20, innerW)
      ctx.fillStyle = '#14532d'
      roundRect(ctx, innerX, cursor, pillW, pillH, 8)
      ctx.fill()
      ctx.font = font
      ctx.fillStyle = '#4ade80'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(label, innerX + 10, cursor + 5)
      startX = pillW + 16
    }

    const otherSize = Math.max(14, type.price - 2)
    const otherFont = `600 ${otherSize}px Inter, system-ui, sans-serif`
    ctx.font = otherFont
    const measure = (text: string) => ctx.measureText(text).width
    const { placed } = layoutQuoteLabels(
      measure,
      others.map(quoteLabel),
      innerW,
      lineHeight,
      maxLines,
      startX
    )
    const textOffset = Math.max(0, (pillH - otherSize) / 2)
    for (const chip of placed) {
      ctx.font = otherFont
      ctx.fillStyle = chip.kind === 'more' ? '#94a3b8' : '#e2e8f0'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(chip.text, innerX + chip.x, cursor + chip.y + textOffset)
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

/** One row, wide enough to read in a message and short enough to send as that row. */
export const EDGE_SHARE_SIZE = { width: 1200, height: 400, label: 'Send this row 1200×400' } as const

export interface EdgeShareSpec {
  width: number
  height: number
  matchup: string
  marketLabel: string
  takeLabel: string
  edgeLabel: string
  fairLabel: string
  timestampLabel: string
}

export function buildEdgeShareSpec(input: {
  awayTeam: string
  homeTeam: string
  market: string
  selection: string
  odds: number
  book: string
  fairOdds: number
  edgeCents: number
  pricedAt: Date
}): EdgeShareSpec {
  return {
    width: EDGE_SHARE_SIZE.width,
    height: EDGE_SHARE_SIZE.height,
    matchup: `${input.awayTeam} @ ${input.homeTeam}`,
    marketLabel: `${input.market} · ${input.selection}`,
    takeLabel: `Take ${input.book} ${formatOdds(input.odds)}`,
    edgeLabel: `${input.edgeCents.toFixed(1)}¢ edge`,
    fairLabel: `Pinnacle fair ${formatOdds(input.fairOdds)}`,
    timestampLabel: `Prices as of ${formatShareTimestamp(input.pricedAt)}`,
  }
}

export function edgeShareFileName(pricedAt: Date): string {
  const stamp = pricedAt.toISOString().slice(0, 16).replace(/[:-]/g, '').replace('T', '-')
  return `hot-hand-one-row-${stamp}.png`
}

/** One sendable row: the price, the cents, and the book. Hot Hand mark and the site URL only. */
export function drawEdgeShare(ctx: ShareDrawContext, spec: EdgeShareSpec) {
  const { width, height } = spec
  const pad = 32
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#0a0b0f'
  ctx.fillRect(0, 0, width, height)

  const mark = 72
  drawHotHandMark(ctx, pad, 24, mark)
  const brandX = pad + mark + 16
  const rightX = Math.round(width * 0.48)
  drawFitted(ctx, HOT_HAND_NAME, brandX, 40, rightX - brandX - 16, '700 40px Inter, system-ui, sans-serif', '#f8fafc')

  const rightW = width - pad - rightX
  drawFitted(ctx, 'Best price vs Pinnacle fair', rightX, 28, rightW, '700 28px Inter, system-ui, sans-serif', '#f8fafc')
  drawFitted(ctx, 'Same number, vig removed', rightX, 64, rightW, '500 18px Inter, system-ui, sans-serif', '#cbd5e1')
  drawFitted(ctx, spec.timestampLabel, rightX, 90, rightW, '600 16px Inter, system-ui, sans-serif', '#e2e8f0')

  ctx.fillStyle = '#22c55e'
  ctx.fillRect(pad, 124, width - pad * 2, 3)

  const footerH = 56
  const cardY = 144
  const cardH = height - footerH - cardY
  ctx.fillStyle = '#12141a'
  roundRect(ctx, pad, cardY, width - pad * 2, cardH, 16)
  ctx.fill()

  const innerX = pad + 28
  const innerW = width - pad * 2 - 56
  let cursor = cardY + 28
  drawFitted(ctx, spec.matchup, innerX, cursor, innerW, '700 40px Inter, system-ui, sans-serif', '#f8fafc')
  cursor += 52
  drawFitted(ctx, spec.marketLabel, innerX, cursor, innerW, '500 24px Inter, system-ui, sans-serif', '#94a3b8')
  cursor += 44

  const pillFont = '700 32px Inter, system-ui, sans-serif'
  ctx.font = pillFont
  const take = fitText(value => ctx.measureText(value).width, spec.takeLabel, innerW - 24)
  const takeWidth = ctx.measureText(take).width
  const pillW = Math.min(takeWidth + 28, innerW)
  const pillH = 52
  ctx.fillStyle = '#14532d'
  roundRect(ctx, innerX, cursor, pillW, pillH, 10)
  ctx.fill()
  ctx.font = pillFont
  ctx.fillStyle = '#4ade80'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(take, innerX + 14, cursor + 10)

  const metaX = innerX + pillW + 24
  const metaW = Math.max(40, innerX + innerW - metaX)
  if (metaX < innerX + innerW - 80) {
    drawFitted(ctx, spec.edgeLabel, metaX, cursor + 2, metaW, '700 28px Inter, system-ui, sans-serif', '#f8fafc')
    drawFitted(ctx, spec.fairLabel, metaX, cursor + 34, metaW, '600 18px Inter, system-ui, sans-serif', '#67e8f9')
  } else {
    cursor += pillH + 12
    drawFitted(ctx, spec.edgeLabel, innerX, cursor, innerW, '700 28px Inter, system-ui, sans-serif', '#f8fafc')
    cursor += 34
    drawFitted(ctx, spec.fairLabel, innerX, cursor, innerW, '600 18px Inter, system-ui, sans-serif', '#67e8f9')
  }

  const footerY = height - footerH + 10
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

export async function downloadEdgeShare(spec: EdgeShareSpec, filename: string): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = spec.width
  canvas.height = spec.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not build the image')
  drawEdgeShare(context, spec)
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
