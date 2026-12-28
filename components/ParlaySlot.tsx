'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dices, Lock, Share2 } from 'lucide-react'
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
import type { BoardSportKey } from '@/lib/types'

interface Props {
  sportKey: BoardSportKey
  sportTitle: string
  allSports: boolean
  pricedAt?: Date
}

const SPIN_MS = 80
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
      <div className="h-full flex flex-col items-center justify-center px-3 text-center text-slate-500">
        <p className="text-sm">Pull the lever</p>
      </div>
    )
  }

  return (
    <div className={`h-full flex flex-col justify-center px-2 sm:px-3 py-2 sm:py-3 ${spinning ? 'opacity-80' : ''}`}>
      <p className="text-xs sm:text-sm font-bold text-slate-50 leading-tight line-clamp-2">{leg.selection}</p>
      <p className="mt-1 text-[10px] sm:text-xs text-slate-400 leading-tight line-clamp-2">
        {leg.awayTeam} @ {leg.homeTeam}
      </p>
      <p className="hidden sm:block text-[11px] text-slate-500 truncate">
        {leg.market} · {format(new Date(leg.commenceTime), 'MMM d, h:mm a')}
      </p>
      <p className="sm:hidden text-[10px] text-slate-500 truncate">{leg.market}</p>
      <div className="mt-1.5 sm:mt-2 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-0.5">
        <span className="text-[10px] sm:text-xs text-slate-300 leading-tight">{leg.book}</span>
        <span className="mono text-sm sm:text-lg font-semibold text-green-400">{formatOdds(leg.odds)}</span>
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
  const timers = useRef<number[]>([])
  const spinTimer = useRef<number | null>(null)
  const spinningMask = useRef<boolean[]>([false, false, false])

  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id)
    timers.current = []
    if (spinTimer.current !== null) {
      window.clearInterval(spinTimer.current)
      spinTimer.current = null
    }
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
    clearTimers()
  }, [sportKey, sportTitle, allSports, pricedAt, clearTimers])

  useEffect(() => () => clearTimers(), [clearTimers])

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

    spinningMask.current = Array.from({ length: next.legs.length }, () => true)
    setSpinning(Array.from({ length: next.legs.length }, () => true))
    setFaces(next.legs.map((_, index) => pool[index % Math.max(pool.length, 1)] ?? next.legs[index]))

    let tick = 0
    spinTimer.current = window.setInterval(() => {
      tick += 1
      setFaces(current =>
        current.map((face, index) => {
          if (!spinningMask.current[index]) return face
          if (pool.length === 0) return next.legs[index]
          return pool[(tick + index * 2) % pool.length]
        })
      )
    }, SPIN_MS)

    next.legs.forEach((leg, index) => {
      const stopAt = STOP_AT_MS[index] ?? STOP_AT_MS[STOP_AT_MS.length - 1] + index * 400
      const id = window.setTimeout(() => {
        spinningMask.current = spinningMask.current.map((value, reel) => (reel === index ? false : value))
        setSpinning(current => current.map((value, reel) => (reel === index ? false : value)))
        setFaces(current => current.map((face, reel) => (reel === index ? leg : face)))
        if (index === next.legs.length - 1) {
          if (spinTimer.current !== null) {
            window.clearInterval(spinTimer.current)
            spinTimer.current = null
          }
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

  return (
    <section
      className="card p-4 space-y-4"
      data-testid="parlay-slot"
      data-locked={locked ? 'true' : 'false'}
      data-busy={busy ? 'true' : 'false'}
      aria-label="Parlay slot"
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Dices className="w-5 h-5 text-green-400 shrink-0" />
            <h3 className="text-lg font-semibold">Parlay slot</h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Pull the lever for a same-book parlay from prices already saved for Line Shop.
            This machine does not call The Odds API or Aces.
          </p>
        </div>
      </div>

      {locked && (
        <div
          className="flex flex-col items-center justify-center py-10 text-center text-slate-300"
          role="status"
          data-testid="parlay-slot-locked"
        >
          <Lock className="w-8 h-8 mb-2 text-slate-400" />
          <p>{board.message}</p>
          <p className="mt-1 text-sm text-slate-500">Demo prices do not unlock the slot.</p>
        </div>
      )}

      <div className={`flex flex-col lg:flex-row gap-4 items-stretch ${locked ? 'opacity-60 pointer-events-none' : ''}`}>
        <div
          className={`grid gap-2 sm:gap-3 flex-1 ${reelCount === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}
          data-testid="parlay-slot-reels"
        >
          {shownFaces.map((leg, index) => (
            <div
              key={index}
              className="relative h-32 sm:h-36 overflow-hidden rounded-xl border border-slate-700 bg-slate-950/70"
              data-testid={`parlay-slot-reel-${index}`}
              data-spinning={spinning[index] ? 'true' : 'false'}
              data-landed={ticket && !spinning[index] ? 'true' : 'false'}
            >
              <div className="absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-slate-950 to-transparent z-10" />
              <div className="absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-slate-950 to-transparent z-10" />
              <div className={spinning[index] ? 'h-full parlay-reel-spin' : 'h-full'}>
                <ReelFace leg={locked ? null : leg} spinning={!!spinning[index]} />
              </div>
            </div>
          ))}
        </div>

        <div className="flex lg:flex-col items-center justify-center gap-3 lg:w-24 shrink-0">
          <button
            type="button"
            data-testid="parlay-slot-lever"
            aria-label="Pull the parlay lever"
            disabled={locked || busy}
            onClick={onPull}
            className="relative h-32 w-14 lg:h-40 lg:w-14 rounded-full border border-slate-500 bg-slate-900 disabled:opacity-40"
          >
            <span className="absolute left-1/2 top-3 bottom-3 w-1.5 -translate-x-1/2 rounded-full bg-slate-500" />
            <span
              data-testid="parlay-slot-lever-knob"
              className="absolute left-1/2 h-9 w-9 -translate-x-1/2 rounded-full bg-green-400 shadow-[0_0_16px_rgba(34,197,94,0.45)] transition-[top,transform] duration-300 ease-out"
              style={{
                top: leverDown ? 'calc(100% - 2.75rem)' : '0.55rem',
                transform: `translateX(-50%) rotate(${leverDown ? 22 : 0}deg)`,
              }}
            />
          </button>
          <span className="text-xs uppercase tracking-wider text-slate-400">Pull</span>
        </div>
      </div>

      {ticket && !busy && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3" data-testid="parlay-slot-ticket">
          <div>
            <p className="text-sm text-slate-400">
              {ticket.legs.length}-leg {ticket.book} parlay
            </p>
            <p className="mono text-2xl font-bold text-green-400">{formatOdds(ticket.americanOdds)}</p>
            <p className="text-xs text-slate-500">
              +{ticket.priceEdge.toFixed(1)}% price edge · {money(toWin)} to win on {money(PARLAY_SLOT_STAKE)}
            </p>
          </div>
          <div>
            <button
              type="button"
              data-testid="parlay-slot-share"
              onClick={() => { void onShare() }}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/50 text-slate-300 hover:text-green-400 hover:border-green-500/40"
            >
              <Share2 className="w-4 h-4" />
              Share
            </button>
            {shareStatus && (
              <p role="status" className={`mt-1 text-xs ${shareStatus === 'Saved' ? 'text-green-300' : 'text-amber-300'}`}>
                {shareStatus}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
