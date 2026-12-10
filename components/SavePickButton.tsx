'use client'

import { BookmarkCheck, BookmarkPlus } from 'lucide-react'
import { canSave, type PickInput } from '@/lib/watchlist'
import { useWatchlist } from '@/lib/use-watchlist'

interface Props {
  pick: PickInput | null
  compact?: boolean
}

export default function SavePickButton({ pick, compact = false }: Props) {
  const { isSaved, toggle } = useWatchlist()
  if (!pick) return null
  const saved = isSaved(pick)
  if (!saved && !canSave(pick.commenceTime, Date.now())) return null
  const Icon = saved ? BookmarkCheck : BookmarkPlus
  const label = saved ? 'Saved' : 'Save'
  return (
    <button
      type="button"
      onClick={event => {
        event.stopPropagation()
        toggle(pick)
      }}
      aria-pressed={saved}
      aria-label={`${saved ? 'Remove' : 'Save'} ${pick.label} ${saved ? 'from' : 'to'} the watchlist`}
      title={saved ? 'On your watchlist. Click to remove.' : 'Watch this price until kickoff'}
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium transition-colors ${
        compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-sm'
      } ${
        saved
          ? 'border-green-500/40 bg-green-500/10 text-green-400'
          : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:text-slate-100 hover:border-slate-500'
      }`}
    >
      <Icon className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      {label}
    </button>
  )
}
