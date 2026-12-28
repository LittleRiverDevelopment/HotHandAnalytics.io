'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Lock, Share2 } from 'lucide-react'
import { format } from 'date-fns'
import { formatOdds } from '@/lib/odds-utils'
import type { BuiltParlay, ParlayLeg } from '@/lib/parlay'
import {
  PARLAY_SLOT_STAKE,
  pullParlaySlot,
  readParlaySlotBoard,
  slotSpinPool,
  type SlotBoard,
} from '@/lib/parlay-slot'
import {
  buildParlaySlotShareSpec,
  downloadParlaySlotShare,
  parlaySlotShareFileName,
} from '@/lib/parlay-slot-share'
import { HOT_HAND_INSIGNIA_PATH, publicAsset } from '@/lib/public-asset'
import type { BoardSportKey } from '@/lib/types'
import ParlayFillWalkthrough, {
  ParlayFillStartButton,
  scrollParlayFillChecklistIntoView,
} from './ParlayFillWalkthrough'

interface Props {
  sportKey: BoardSportKey
  sportTitle: string
  allSports: boolean
  pricedAt?: Date
}

const STOP_AT_MS = [1100, 1650, 2200]
const LEVER_MS = 420

function money(amount: number): string {
  return amount.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function prefersReduceMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function ReelFace({ leg, spinning }: { leg: ParlayLeg | null; spinning: boolean }) {
  if (!leg) {
    return (
      <div className="h-full flex flex-col items-center justify-center px-2 text-center text-amber-100/40">
        <p className="text-xs sm:text-sm tracking-wide uppercase">Pull</p>
      </div>
    )
  }

  return (
    <div className={`parlay-reel-face h-full flex flex-col justify-center px-1 sm:px-3 py-2 ${spinning ? 'opacity-80' : ''}`}>
      <p className="parlay-reel-selection text-[11px] sm:text-sm font-bold text-amber-50 leading-snug break-words">{leg.selection}</p>
      <p className="parlay-reel-matchup mt-1.5 text-[10px] sm:text-xs text-amber-100/80 leading-snug break-words" data-testid="parlay-slot-matchup">
        <span className="block">{leg.awayTeam}</span>
        <span className="block">@ {leg.homeTeam}</span>
      </p>
      <p className="parlay-reel-market hidden sm:block mt-1.5 text-[11px] text-amber-100/55 leading-snug break-words">
        {leg.market}
      </p>
      <p className="parlay-reel-time hidden sm:block text-[11px] text-amber-100/55 leading-snug">
        {format(new Date(leg.commenceTime), 'MMM d, h:mm a')}
      </p>
      <p className="sm:hidden text-[10px] text-amber-100/55">{leg.market}</p>
      <div className="parlay-reel-price mt-2 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
        <span className="text-[10px] sm:text-xs text-amber-100/85 leading-tight">{leg.book}</span>
        <span className="mono text-sm sm:text-lg font-semibold text-amber-300">{formatOdds(leg.odds)}</span>
      </div>
    </div>
  )
}

export default function ParlaySlot({ sportKey, sportTitle, allSports, pricedAt }: Props) {
  const [board, setBoard] = useState<SlotBoard>(() =>
    readParlaySlotBoard({ sportKey, sportTitle, allSports })
  )
  const [ticket, setTicket] = useState<BuiltParlay | null>(null)
  const [faces, setFaces] = useState<(ParlayLeg | null)[]>([null, null, null])
  const [spinning, setSpinning] = useState<boolean[]>([false, false, false])
  const [leverDown, setLeverDown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [shareStatus, setShareStatus] = useState<string | null>(null)
  const [fillStarted, setFillStarted] = useState(false)
  const [fillBlocked, setFillBlocked] = useState(false)
  const [spinPool, setSpinPool] = useState<ParlayLeg[]>([])
  const timers = useRef<number[]>([])
  const spinningMask = useRef<boolean[]>([false, false, false])
  const insigniaSrc = publicAsset(HOT_HAND_INSIGNIA_PATH)

  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id)
    timers.current = []
  }, [])

  useEffect(() => {
    const nextBoard = readParlaySlotBoard({ sportKey, sportTitle, allSports })
    setBoard(nextBoard)
    setTicket(null)
    const count = nextBoard.kind === 'ready' ? nextBoard.reelCount : 3
    setFaces(Array.from({ length: count }, () => null))
    setSpinning(Array.from({ length: count }, () => false))
    spinningMask.current = Array.from({ length: count }, () => false)
    setBusy(false)
    setShareStatus(null)
    setFillStarted(false)
    setFillBlocked(false)
    setSpinPool([])
    clearTimers()
  }, [sportKey, sportTitle, allSports, pricedAt, clearTimers])

  useEffect(() => () => clearTimers(), [clearTimers])

  useEffect(() => {
    if (!ticket || busy) return
    document.querySelector('[data-testid="parlay-fill-start"]')?.scrollIntoView({
      block: 'center',
      behavior: 'smooth',
    })
  }, [ticket, busy])

  useEffect(() => {
    if (!fillStarted) return
    scrollParlayFillChecklistIntoView()
    const onReturn = () => {
      if (document.visibilityState === 'hidden') return
      scrollParlayFillChecklistIntoView()
    }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [fillStarted])

  const locked = board.kind === 'locked'
  const reelCount = board.kind === 'ready' ? board.reelCount : 3
  const toWin = ticket ? PARLAY_SLOT_STAKE * (ticket.decimalOdds - 1) : 0

  const idleFaces = useMemo(() => Array.from({ length: reelCount }, () => null), [reelCount])

  const landTicket = (next: BuiltParlay) => {
    spinningMask.current = next.legs.map(() => false)
    setTicket(next)
    setFaces(next.legs)
    setSpinning(next.legs.map(() => false))
    setBusy(false)
    setLeverDown(false)
  }

  const onPull = () => {
    if (board.kind !== 'ready' || busy) return
    clearTimers()
    setShareStatus(null)
    setFillStarted(false)
    setFillBlocked(false)
    setTicket(null)
    setBusy(true)
    setLeverDown(true)

    const next = pullParlaySlot(board)
    const pool = slotSpinPool(board, next.book)
    const reduce = prefersReduceMotion()

    const leverUp = window.setTimeout(() => setLeverDown(false), reduce ? 80 : LEVER_MS)
    timers.current.push(leverUp)

    if (reduce) {
      landTicket(next)
      return
    }

    const strip = pool.length > 0 ? pool : next.legs
    spinningMask.current = Array.from({ length: next.legs.length }, () => true)
    setSpinPool(strip)
    setSpinning(Array.from({ length: next.legs.length }, () => true))
    setFaces(next.legs.map((_, index) => strip[index % strip.length] ?? next.legs[index]))

    next.legs.forEach((leg, index) => {
      const stopAt = STOP_AT_MS[index] ?? STOP_AT_MS[STOP_AT_MS.length - 1] + index * 400
      const id = window.setTimeout(() => {
        spinningMask.current = spinningMask.current.map((value, reel) => (reel === index ? false : value))
        setSpinning(current => current.map((value, reel) => (reel === index ? false : value)))
        setFaces(current => current.map((face, reel) => (reel === index ? leg : face)))
        if (index === next.legs.length - 1) {
          landTicket(next)
        }
      }, stopAt)
      timers.current.push(id)
    })
  }

  const onShare = async () => {
    if (!ticket || board.kind !== 'ready') return
    setShareStatus(null)
    try {
      const spec = buildParlaySlotShareSpec(ticket, board.pricedAt)
      await downloadParlaySlotShare(spec, parlaySlotShareFileName(board.pricedAt))
      setShareStatus('Saved')
    } catch {
      setShareStatus('Could not build the image')
    }
  }

  const shownFaces = faces.length >= reelCount ? faces.slice(0, reelCount) : idleFaces
  const baseLabel = ticket && !busy
    ? `${ticket.legs.length}-leg parlay`
    : `${reelCount}-leg parlay`

  return (
    <section
      className="relative space-y-3"
      data-testid="parlay-slot"
      data-locked={locked ? 'true' : 'false'}
      data-busy={busy ? 'true' : 'false'}
      aria-label="Parlay slot"
    >
      <svg className="pointer-events-none absolute h-0 w-0" aria-hidden="true" focusable="false">
        <filter id="parlay-reel-vblur" x="-10%" y="-40%" width="120%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="0 2.4" />
        </filter>
      </svg>
      <p className="text-xs text-slate-400">
        Pull the lever for a same-book parlay from prices already saved for Line Shop.
        This machine does not call The Odds API or Aces.
      </p>

      {locked && (
        <div
          className="flex flex-col items-center justify-center py-4 text-center text-slate-300"
          role="status"
          data-testid="parlay-slot-locked"
        >
          <Lock className="w-7 h-7 mb-2 text-slate-400" />
          <p>{board.message}</p>
          <p className="mt-1 text-sm text-slate-500">Demo prices do not unlock the slot.</p>
        </div>
      )}

      <div className={`parlay-machine ${locked ? 'opacity-60 pointer-events-none' : ''}`}>
        <div className="parlay-cabinet">
          <div className="parlay-marquee">
            <img
              src={insigniaSrc}
              alt=""
              width={84}
              height={84}
              className="parlay-marquee-mark"
              data-testid="parlay-slot-insignia"
            />
            <h3 className="parlay-cabinet-title">Parlay slot</h3>
          </div>

          <div className="parlay-cabinet-body">
            <div
              className={`parlay-reel-bank grid gap-1.5 sm:gap-2 ${reelCount === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}
              data-testid="parlay-slot-reels"
            >
              {shownFaces.map((leg, index) => (
                <div
                  key={index}
                  className="parlay-reel-window"
                  data-testid={`parlay-slot-reel-${index}`}
                  data-spinning={spinning[index] ? 'true' : 'false'}
                  data-landed={ticket && !spinning[index] ? 'true' : 'false'}
                >
                  <div className="absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-black/75 to-transparent z-10" />
                  <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/75 to-transparent z-10" />
                  {spinning[index] && spinPool.length > 0 ? (
                    <div className="parlay-reel-strip">
                      {[...spinPool, ...spinPool].map((spinLeg, stripIndex) => (
                        <div key={`${index}-${stripIndex}`} className="parlay-reel-cell">
                          <ReelFace leg={spinLeg} spinning />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="h-full">
                      <ReelFace leg={locked ? null : leg} spinning={false} />
                    </div>
                  )}
                  <div className="parlay-reel-glass" />
                </div>
              ))}
            </div>

            <div className="parlay-cabinet-base" data-testid={ticket && !busy ? 'parlay-slot-ticket' : undefined}>
              <p className="text-lg sm:text-2xl font-extrabold tracking-[0.14em] uppercase text-amber-200">
                {baseLabel}
              </p>
              {ticket && !busy ? (
                <>
                  <p className="mono text-2xl font-bold text-amber-300 mt-1">{formatOdds(ticket.americanOdds)}</p>
                  <p className="text-xs text-amber-100/70 mt-1">
                    {ticket.book} · +{ticket.priceEdge.toFixed(1)}% price edge · {money(toWin)} to win on {money(PARLAY_SLOT_STAKE)}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      data-testid="parlay-slot-share"
                      onClick={() => { void onShare() }}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-amber-500/50 bg-black/30 text-amber-100 hover:border-amber-300"
                    >
                      <Share2 className="w-4 h-4" />
                      Share
                    </button>
                    <ParlayFillStartButton
                      ticket={ticket}
                      onStarted={blocked => {
                        if (blocked) setFillBlocked(true)
                        setFillStarted(true)
                      }}
                    />
                  </div>
                  {shareStatus && (
                    <p role="status" className={`mt-1 text-xs ${shareStatus === 'Saved' ? 'text-green-300' : 'text-amber-300'}`}>
                      {shareStatus}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-amber-100/55 mt-1">Same book, one game each, from the Line Shop cache.</p>
              )}
            </div>

            <div className="parlay-coin-tray" aria-hidden="true" />
          </div>
          <div className="parlay-plinth" aria-hidden="true" />
          <div className="parlay-lever-mount" aria-hidden="true" />
          <span className="parlay-lever-hint" aria-hidden="true">SPIN ME</span>
          <button
            type="button"
            data-testid="parlay-slot-lever"
            aria-label="Pull the parlay lever"
            disabled={locked || busy}
            onClick={onPull}
            className={`parlay-lever disabled:opacity-40 ${leverDown ? 'is-down' : ''}`}
          >
            <span className={`parlay-lever-arm ${leverDown ? 'is-down' : ''}`}>
              <span
                data-testid="parlay-slot-lever-knob"
                className="parlay-lever-knob"
              />
              <span className="parlay-lever-stem" />
            </span>
            <span className="parlay-lever-pivot" />
          </button>
        </div>
      </div>

      {ticket && !busy && fillStarted && (
        <ParlayFillWalkthrough
          key={`${ticket.book}-${ticket.legs.map(leg => leg.eventId).join('-')}`}
          ticket={ticket}
          blockedOnStart={fillBlocked}
        />
      )}
    </section>
  )
}
