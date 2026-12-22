import type { ArbitrageLeg, ArbitrageOpportunity } from './types'
import { formatOdds } from './odds-utils'
import {
  HOT_HAND_NAME,
  fitText,
  formatShareTimestamp,
  type ShareDrawContext,
} from './board-share'

/** Phone viewport. Smaller than the Line Shop 1200×675 and 1200×1200 cards. */
export const ARB_SHARE_WIDTH = 390
export const ARB_SHARE_MIN_HEIGHT = 520
export const ARB_SHARE_MAX_HEIGHT = 844

const PAD = 20
const LEGS_TOP = 224
const FOOTER_H = 48
const LEG_GAP = 8
const LEG_H = 96

export interface ArbShareLeg {
  selection: string
  book: string
  odds: number
  /** Dollars for this leg at the stake already typed on the Arbitrage view. */
  stake: number
}

export interface ArbShareSpec {
  width: number
  height: number
  awayTeam: string
  homeTeam: string
  marketLabel: string
  profitLabel: string
  stakeLabel: string
  legs: ArbShareLeg[]
  pricedAt: Date
  timestampLabel: string
}

/** Dollars shown for one leg. Same split the Arbitrage card already uses. */
export function legStakeDollars(stakeTotal: number, stakePercent: number): number {
  if (!Number.isFinite(stakeTotal) || !Number.isFinite(stakePercent)) return 0
  return (stakeTotal * stakePercent) / 100
}

export function formatShareMoney(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0
  const sign = value < 0 ? '-' : ''
  const [dollars, cents] = Math.abs(value).toFixed(2).split('.')
  const grouped = dollars.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${sign}$${grouped}.${cents}`
}

/** Newest book update on the legs. Falls back to the clock already on screen. */
export function arbPricedAt(legs: readonly Pick<ArbitrageLeg, 'lastUpdate'>[], fallback: Date): Date {
  let latest = Number.NaN
  for (const leg of legs) {
    const time = new Date(leg.lastUpdate).getTime()
    if (!Number.isNaN(time) && (Number.isNaN(latest) || time > latest)) latest = time
  }
  return Number.isNaN(latest) ? fallback : new Date(latest)
}

export function arbShareHeight(legCount: number): number {
  const rows = Math.min(8, Math.max(legCount, 1))
  const legsBlock = rows * LEG_H + Math.max(0, rows - 1) * LEG_GAP
  const natural = LEGS_TOP + legsBlock + 12 + 26 + FOOTER_H
  return Math.min(ARB_SHARE_MAX_HEIGHT, Math.max(ARB_SHARE_MIN_HEIGHT, natural))
}

export function buildArbShareSpec(
  arb: ArbitrageOpportunity,
  stakeTotal: number,
  fallbackPricedAt: Date
): ArbShareSpec {
  const stake = Number.isFinite(stakeTotal) ? stakeTotal : 0
  const profit = Number.isFinite(arb.profitPercent) ? arb.profitPercent : 0
  const pricedAt = arbPricedAt(arb.legs, fallbackPricedAt)
  const guaranteed = legStakeDollars(stake, profit)
  return {
    width: ARB_SHARE_WIDTH,
    height: arbShareHeight(arb.legs.length),
    awayTeam: arb.awayTeam,
    homeTeam: arb.homeTeam,
    marketLabel: arb.isAltLine ? `${arb.market} · Alt` : arb.market,
    profitLabel: `${profit >= 0 ? '+' : ''}${profit.toFixed(2)}%`,
    stakeLabel: `${formatShareMoney(stake)} stake · ${formatShareMoney(guaranteed)} guaranteed`,
    legs: arb.legs.map(leg => ({
      selection: leg.selection,
      book: leg.book,
      odds: leg.odds,
      stake: legStakeDollars(stake, leg.stakePercent),
    })),
    pricedAt,
    timestampLabel: `Prices as of ${formatShareTimestamp(pricedAt)}`,
  }
}

export function arbShareFileName(pricedAt: Date): string {
  const stamp = pricedAt.toISOString().slice(0, 16).replace(/[:-]/g, '').replace('T', '-')
  return `hot-hand-arbitrage-${stamp}.png`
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

function oval(ctx: ShareDrawContext, cx: number, cy: number, rx: number, ry: number) {
  ctx.beginPath()
  ctx.moveTo(cx, cy - ry)
  ctx.quadraticCurveTo(cx + rx, cy - ry, cx + rx, cy)
  ctx.quadraticCurveTo(cx + rx, cy + ry, cx, cy + ry)
  ctx.quadraticCurveTo(cx - rx, cy + ry, cx - rx, cy)
  ctx.quadraticCurveTo(cx - rx, cy - ry, cx, cy - ry)
  ctx.closePath()
  ctx.fill()
}

/** Flame kept inside the mark box. The hand is drawn on top of it. */
function flame(ctx: ShareDrawContext, x: number, y: number, s: number) {
  const X = (u: number) => x + u * s
  const Y = (v: number) => y + v * s
  ctx.beginPath()
  ctx.moveTo(X(0.5), Y(0))
  ctx.quadraticCurveTo(X(0.68), Y(0.14), X(0.58), Y(0.32))
  ctx.quadraticCurveTo(X(0.88), Y(0.26), X(0.76), Y(0.48))
  ctx.quadraticCurveTo(X(1.02), Y(0.7), X(0.66), Y(0.96))
  ctx.quadraticCurveTo(X(0.5), Y(1.06), X(0.34), Y(0.96))
  ctx.quadraticCurveTo(X(-0.02), Y(0.7), X(0.24), Y(0.48))
  ctx.quadraticCurveTo(X(0.12), Y(0.26), X(0.42), Y(0.32))
  ctx.quadraticCurveTo(X(0.32), Y(0.14), X(0.5), Y(0))
  ctx.closePath()
  ctx.fill()
}

/**
 * Hot Hand mark for the phone card: a simple open hand in front of a flame.
 * Finger gaps stay at least two pixels so the hand still reads at 28px.
 */
export function drawPhoneHandMark(ctx: ShareDrawContext, x: number, y: number, size: number) {
  ctx.save()
  ctx.fillStyle = '#f97316'
  flame(ctx, x + size * 0.03, y + size * 0.01, size * 0.94)
  ctx.fillStyle = '#fde047'
  flame(ctx, x + size * 0.22, y + size * 0.02, size * 0.56)

  const gap = Math.max(2, Math.round(size * 0.05))
  const fingerW = Math.max(3, Math.round(size * 0.12))
  const fingersW = fingerW * 4 + gap * 3
  const left = x + Math.round((size - fingersW) * 0.58)
  const ratios = [0.72, 1, 0.86, 0.56]
  const tall = Math.round(size * 0.42)
  const palmCy = y + Math.round(size * 0.72)
  const join = y + Math.round(size * 0.56)
  const palmRx = Math.round(fingersW * 0.48)
  const palmRy = Math.round(size * 0.22)
  ctx.fillStyle = '#22c55e'
  oval(ctx, left + fingersW / 2, palmCy, palmRx, palmRy)
  ratios.forEach((ratio, index) => {
    const height = Math.max(fingerW + 3, Math.round(tall * ratio))
    const cx = left + index * (fingerW + gap) + fingerW / 2
    const cy = join - height / 2 + Math.round(fingerW * 0.2)
    oval(ctx, cx, cy, fingerW / 2, height / 2)
  })
  const thumbRx = Math.max(4, Math.round(size * 0.15))
  const thumbRy = Math.max(3, Math.round(fingerW * 0.85))
  ctx.save()
  ctx.translate(left + fingerW * 0.2, join + size * 0.08)
  ctx.rotate(-2.15)
  oval(ctx, thumbRx * 0.7, 0, thumbRx, thumbRy)
  ctx.restore()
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

function drawRight(
  ctx: ShareDrawContext,
  text: string,
  right: number,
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
  if (!fitted) return ''
  const width = ctx.measureText(fitted).width
  ctx.fillText(fitted, right - width, y)
  return fitted
}

/**
 * Phone image of one arbitrage already on screen.
 * Book names are plain text. Each leg keeps the book that quoted its price.
 * Nothing here loads a logo or calls the network.
 */
export function drawArbShare(ctx: ShareDrawContext, spec: ArbShareSpec) {
  const { width, height } = spec
  const innerW = width - PAD * 2
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#0a0b0f'
  ctx.fillRect(0, 0, width, height)

  const mark = 44
  drawPhoneHandMark(ctx, PAD, 16, mark)
  const brandX = PAD + mark + 12
  drawFitted(ctx, HOT_HAND_NAME, brandX, 20, width - brandX - PAD, '700 22px Inter, system-ui, sans-serif', '#f8fafc')
  drawFitted(ctx, 'Arbitrage', brandX, 46, width - brandX - PAD, '600 14px Inter, system-ui, sans-serif', '#94a3b8')

  ctx.fillStyle = '#22c55e'
  ctx.fillRect(PAD, 74, innerW, 3)

  drawFitted(ctx, spec.awayTeam, PAD, 90, innerW, '700 18px Inter, system-ui, sans-serif', '#f8fafc')
  drawFitted(ctx, `@ ${spec.homeTeam}`, PAD, 114, innerW, '700 18px Inter, system-ui, sans-serif', '#f8fafc')
  drawFitted(ctx, spec.marketLabel, PAD, 142, innerW, '500 14px Inter, system-ui, sans-serif', '#94a3b8')
  drawFitted(ctx, spec.profitLabel, PAD, 164, innerW, '700 28px Inter, system-ui, sans-serif', '#4ade80')
  drawFitted(ctx, spec.stakeLabel, PAD, 200, innerW, '600 14px Inter, system-ui, sans-serif', '#e2e8f0')

  const footerTop = height - FOOTER_H
  const timestampY = footerTop - 26
  const legsBottom = timestampY - 12
  const count = spec.legs.length

  if (count === 0) {
    drawFitted(
      ctx,
      'No legs on this arbitrage',
      PAD,
      LEGS_TOP,
      innerW,
      '600 16px Inter, system-ui, sans-serif',
      '#cbd5e1'
    )
  } else {
    const room = Math.max(0, legsBottom - LEGS_TOP)
    const cardH = Math.min(LEG_H, (room - LEG_GAP * (count - 1)) / count)
    const roomy = cardH >= 72
    const selectionSize = roomy ? 16 : 13
    const bookSize = roomy ? 14 : 12
    const oddsSize = roomy ? 18 : 14
    const stakeSize = roomy ? 13 : 11
    const textPad = 12
    const rightCol = 132

    spec.legs.forEach((leg, index) => {
      const cardY = LEGS_TOP + index * (cardH + LEG_GAP)
      if (cardY >= legsBottom || cardH < 28) return
      ctx.fillStyle = '#12141a'
      roundRect(ctx, PAD, cardY, innerW, Math.min(cardH, legsBottom - cardY), 12)
      ctx.fill()

      const textX = PAD + textPad
      const textRight = PAD + innerW - textPad
      const leftW = Math.max(48, textRight - textX - rightCol - 10)
      const topPad = roomy ? 16 : 6
      const selectionY = cardY + topPad
      const bookY = selectionY + selectionSize + (roomy ? 10 : 4)
      const selectionFont = `700 ${selectionSize}px Inter, system-ui, sans-serif`
      const bookFont = `500 ${bookSize}px Inter, system-ui, sans-serif`
      const oddsFont = `700 ${oddsSize}px Inter, system-ui, sans-serif`
      const stakeFont = `600 ${stakeSize}px Inter, system-ui, sans-serif`

      drawFitted(ctx, leg.selection, textX, selectionY, leftW, selectionFont, '#f8fafc')
      drawFitted(ctx, leg.book, textX, bookY, leftW, bookFont, '#cbd5e1')
      drawRight(ctx, formatOdds(leg.odds), textRight, selectionY, rightCol, oddsFont, '#4ade80')
      drawRight(ctx, formatShareMoney(leg.stake), textRight, bookY, rightCol, stakeFont, '#22d3ee')
    })
  }

  drawFitted(ctx, spec.timestampLabel, PAD, timestampY, innerW, '600 13px Inter, system-ui, sans-serif', '#94a3b8')

  drawPhoneHandMark(ctx, PAD, footerTop + 10, 28)
  drawFitted(ctx, HOT_HAND_NAME, PAD + 36, footerTop + 16, innerW - 36, '600 14px Inter, system-ui, sans-serif', '#f8fafc')
}

/** Save the phone image in the browser. Uses the canvas only — no odds request. */
export async function downloadArbShare(spec: ArbShareSpec, filename: string): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = spec.width
  canvas.height = spec.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not build the image')
  drawArbShare(context, spec)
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
