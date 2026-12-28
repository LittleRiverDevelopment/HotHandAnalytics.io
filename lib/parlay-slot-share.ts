import type { BuiltParlay } from './parlay'
import { formatOdds } from './odds-utils'
import {
  HOT_HAND_NAME,
  HOT_HAND_URL,
  fitText,
  formatShareTimestamp,
  type ShareDrawContext,
} from './board-share'
import { PARLAY_SLOT_STAKE } from './parlay-slot'
import { HOT_HAND_INSIGNIA_PATH, publicAsset } from './public-asset'

export const PARLAY_SLOT_SHARE = { width: 1200, height: 675 } as const

export interface ParlaySlotShareLeg {
  matchup: string
  selection: string
  market: string
  odds: number
  book: string
}

export interface ParlaySlotShareSpec {
  width: number
  height: number
  title: string
  detail: string
  legs: ParlaySlotShareLeg[]
  oddsLabel: string
  payoutLabel: string
  timestampLabel: string
  pricedAt: Date
}

function money(amount: number): string {
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function buildParlaySlotShareSpec(ticket: BuiltParlay, pricedAt: Date, stake = PARLAY_SLOT_STAKE): ParlaySlotShareSpec {
  const toWin = stake * (ticket.decimalOdds - 1)
  return {
    width: PARLAY_SLOT_SHARE.width,
    height: PARLAY_SLOT_SHARE.height,
    title: 'Parlay slot',
    detail: `${ticket.legs.length}-leg · ${ticket.book} · ${formatOdds(ticket.americanOdds)}`,
    legs: ticket.legs.map(leg => ({
      matchup: `${leg.awayTeam} @ ${leg.homeTeam}`,
      selection: leg.selection,
      market: leg.market,
      odds: leg.odds,
      book: leg.book,
    })),
    oddsLabel: formatOdds(ticket.americanOdds),
    payoutLabel: `${money(stake)} stake · ${money(toWin)} to win`,
    timestampLabel: `Prices as of ${formatShareTimestamp(pricedAt)}`,
    pricedAt,
  }
}

export function parlaySlotShareFileName(pricedAt: Date): string {
  const stamp = pricedAt.toISOString().slice(0, 16).replace(/[:-]/g, '').replace('T', '-')
  return `hot-hand-parlay-slot-${stamp}.png`
}

function drawFitted(
  ctx: ShareDrawContext,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  font: string,
  color: string
): void {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const fitted = fitText(value => ctx.measureText(value).width, text, maxWidth)
  if (fitted) ctx.fillText(fitted, x, y)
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

function drawInsignia(ctx: ShareDrawContext, image: CanvasImageSource | null | undefined, x: number, y: number, size: number) {
  if (!image || !ctx.drawImage) return
  ctx.save()
  if (ctx.clip && ctx.arc) {
    ctx.beginPath()
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
    ctx.clip()
  }
  ctx.drawImage(image, x, y, size, size)
  ctx.restore()
}

/** 1200×675 X card. Provided Hot Hand JPG insignia, site URL, plain-text book names, no sportsbook logos. */
export function drawParlaySlotShare(
  ctx: ShareDrawContext,
  spec: ParlaySlotShareSpec,
  insignia?: CanvasImageSource | null
) {
  const { width, height } = spec
  const pad = 28
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#0a0b0f'
  ctx.fillRect(0, 0, width, height)

  const mark = 128
  drawInsignia(ctx, insignia, pad, 12, mark)
  const brandX = pad + mark + 18
  const rightX = Math.round(width * 0.48)
  drawFitted(ctx, HOT_HAND_NAME, brandX, 54, rightX - brandX - 16, '700 40px Inter, system-ui, sans-serif', '#f8fafc')

  const rightW = width - pad - rightX
  drawFitted(ctx, spec.title, rightX, 30, rightW, '700 28px Inter, system-ui, sans-serif', '#f8fafc')
  drawFitted(ctx, spec.detail, rightX, 68, rightW, '500 16px Inter, system-ui, sans-serif', '#cbd5e1')
  drawFitted(ctx, spec.timestampLabel, rightX, 96, rightW, '600 16px Inter, system-ui, sans-serif', '#e2e8f0')

  ctx.fillStyle = '#22c55e'
  ctx.fillRect(pad, 152, width - pad * 2, 3)

  const footerH = 68
  const top = 168
  const gap = 12
  const rowH = spec.legs.length === 0 ? 80 : (height - footerH - top - gap * Math.max(0, spec.legs.length - 1) - 16) / Math.max(spec.legs.length, 1)

  spec.legs.forEach((leg, index) => {
    const y = top + index * (rowH + gap)
    ctx.fillStyle = '#12141a'
    roundRect(ctx, pad, y, width - pad * 2, rowH, 14)
    ctx.fill()

    const innerX = pad + 24
    const innerW = width - pad * 2 - 48
    drawFitted(ctx, `${index + 1}  ${leg.selection}`, innerX, y + 16, innerW - 180, '700 28px Inter, system-ui, sans-serif', '#f8fafc')
    drawFitted(ctx, `${leg.matchup} · ${leg.market}`, innerX, y + 52, innerW - 180, '500 18px Inter, system-ui, sans-serif', '#94a3b8')
    ctx.font = '700 28px JetBrains Mono, ui-monospace, monospace'
    ctx.fillStyle = '#4ade80'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'top'
    ctx.fillText(formatOdds(leg.odds), width - pad - 24, y + 16)
    ctx.font = '600 16px Inter, system-ui, sans-serif'
    ctx.fillStyle = '#cbd5e1'
    ctx.fillText(leg.book, width - pad - 24, y + 52)
    ctx.textAlign = 'left'
  })

  const footerY = height - footerH + 8
  drawInsignia(ctx, insignia, pad, footerY, 52)
  drawFitted(
    ctx,
    `${HOT_HAND_NAME}  ·  ${HOT_HAND_URL}`,
    pad + 64,
    footerY + 14,
    width - pad * 2 - 300,
    '600 20px Inter, system-ui, sans-serif',
    '#e2e8f0'
  )
  ctx.font = '600 16px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#e2e8f0'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'top'
  ctx.fillText(spec.payoutLabel, width - pad, footerY + 14)
  ctx.textAlign = 'left'
}

function loadInsignia(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not load the Hot Hand insignia'))
    image.src = publicAsset(HOT_HAND_INSIGNIA_PATH)
  })
}

export async function downloadParlaySlotShare(spec: ParlaySlotShareSpec, filename: string): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = spec.width
  canvas.height = spec.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not build the image')
  const insignia = await loadInsignia()
  drawParlaySlotShare(context, spec, insignia)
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
