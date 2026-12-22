'use client'

import { useEffect, useState } from 'react'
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

export default function ScoresTicker() {
  const [items, setItems] = useState<TickerItem[]>([])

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

  if (items.length === 0) return null

  const duration = Math.max(18, items.length * 6)
  const loop = items.length === 1 ? [...items, ...items] : items

  return (
    <div
      className="scores-ticker"
      data-testid="scores-ticker"
      aria-label="Cached scores and games"
    >
      <div
        className="scores-ticker-track"
        style={{ animationDuration: `${duration}s` }}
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
