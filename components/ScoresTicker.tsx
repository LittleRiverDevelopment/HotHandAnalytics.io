'use client'

import { useEffect, useRef, useState } from 'react'
import { readCachedTickerItems, tickerScoreLabel, tickerTeamLabel, type TickerItem } from '@/lib/scores-ticker'

const CACHE_POLL_MS = 4000

function statusLabel(item: TickerItem): string {
  if (item.status === 'final') return 'FINAL'
  if (item.status === 'live') return 'LIVE'
  const when = new Date(item.commenceTime)
  if (Number.isNaN(when.getTime())) return ''
  return when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function TickerChip({ item }: { item: TickerItem }) {
  const score = tickerScoreLabel(item)
  const status = statusLabel(item)
  return (
    <span className="scores-ticker-chip" data-testid="scores-ticker-item">
      <span className="scores-ticker-sport">{item.sportTitle}</span>
      <span className="scores-ticker-match">
        {tickerTeamLabel(item.awayTeam)}
        {score ? ` ${item.awayScore}` : ''}
        <span className="scores-ticker-at"> @ </span>
        {tickerTeamLabel(item.homeTeam)}
        {score ? ` ${item.homeScore}` : ''}
      </span>
      {status && (
        <span className={item.status === 'live' ? 'scores-ticker-live' : 'scores-ticker-status'}>
          {status}
        </span>
      )}
    </span>
  )
}

function canPauseForMouse(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
}

export default function ScoresTicker() {
  const [items, setItems] = useState<TickerItem[]>([])
  const trackRef = useRef<HTMLDivElement>(null)
  const pausedRef = useRef(false)
  const progressRef = useRef(0)

  useEffect(() => {
    const read = () => setItems(readCachedTickerItems())
    read()
    const timer = window.setInterval(read, CACHE_POLL_MS)
    window.addEventListener('storage', read)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('storage', read)
    }
  }, [])

  const durationSec = Math.max(18, items.length * 6)

  useEffect(() => {
    if (items.length === 0) return
    const track = trackRef.current
    if (!track) return

    let frame = 0
    let last = performance.now()
    const durationMs = durationSec * 1000

    const paint = () => {
      const x = -50 + progressRef.current * 50
      track.style.transform = `translate3d(${x}%, 0, 0)`
    }

    paint()

    const tick = (now: number) => {
      const delta = now - last
      last = now
      if (!pausedRef.current) {
        progressRef.current = (progressRef.current + delta / durationMs) % 1
        paint()
      }
      frame = window.requestAnimationFrame(tick)
    }

    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [items.length, durationSec])

  if (items.length === 0) return null

  const loop = items.length === 1 ? [...items, ...items] : items

  return (
    <div
      className="scores-ticker"
      data-testid="scores-ticker"
      aria-label="Today's cached scores and games"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && canPauseForMouse()) pausedRef.current = true
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') pausedRef.current = false
      }}
    >
      <div
        ref={trackRef}
        className="scores-ticker-track"
        style={{ transform: 'translate3d(-50%, 0, 0)' }}
      >
        <div className="scores-ticker-group">
          {loop.map((item, index) => (
            <TickerChip key={`${item.id}-${index}`} item={item} />
          ))}
        </div>
        <div className="scores-ticker-group" aria-hidden="true">
          {loop.map((item, index) => (
            <TickerChip key={`dup-${item.id}-${index}`} item={item} />
          ))}
        </div>
      </div>
    </div>
  )
}
