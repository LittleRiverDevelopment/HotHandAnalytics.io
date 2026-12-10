'use client'

import { useCallback, useEffect, useState } from 'react'
import { cachedOddsSnapshots } from './odds-api'
import {
  WATCHLIST_EVENT,
  WATCHLIST_STORAGE_KEY,
  canSave,
  newPick,
  observePicks,
  pickId,
  readWatchlist,
  writeWatchlist,
  type PickInput,
  type SavedPick,
} from './watchlist'

/** Update saved picks from the odds already cached in this browser. Makes no request. */
export function syncWatchlist(now: number = Date.now()): void {
  const picks = readWatchlist()
  if (picks.length === 0) return
  const sports = Array.from(new Set(picks.map(pick => pick.sportKey)))
  const snapshots = sports.flatMap(sport => cachedOddsSnapshots(sport))
  const next = observePicks(picks, snapshots, now)
  if (JSON.stringify(next) !== JSON.stringify(picks)) writeWatchlist(next)
}

export function useWatchlist() {
  const [picks, setPicks] = useState<SavedPick[]>([])

  useEffect(() => {
    const read = () => setPicks(readWatchlist())
    const onStorage = (event: StorageEvent) => {
      if (event.key === WATCHLIST_STORAGE_KEY) read()
    }
    read()
    window.addEventListener(WATCHLIST_EVENT, read)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(WATCHLIST_EVENT, read)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const isSaved = useCallback(
    (input: Pick<PickInput, 'eventId' | 'kind' | 'name' | 'point'>) =>
      picks.some(pick => pick.id === pickId(input.eventId, input.kind, input.name, input.point)),
    [picks],
  )

  const toggle = useCallback((input: PickInput) => {
    const current = readWatchlist()
    const id = pickId(input.eventId, input.kind, input.name, input.point)
    if (current.some(pick => pick.id === id)) {
      writeWatchlist(current.filter(pick => pick.id !== id))
      return
    }
    const now = Date.now()
    if (!canSave(input.commenceTime, now)) return
    writeWatchlist([...current, newPick(input, now)])
  }, [])

  const remove = useCallback((id: string) => {
    writeWatchlist(readWatchlist().filter(pick => pick.id !== id))
  }, [])

  return { picks, isSaved, toggle, remove }
}
