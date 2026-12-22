'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SlidersHorizontal } from 'lucide-react'

interface Props {
  activeCount?: number
  children: ReactNode
}

export const BOARD_FILTER_CONTROL =
  'w-full min-h-[44px] bg-slate-800/50 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-green-500'

export default function BoardFiltersMenu({ activeCount = 0, children }: Props) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className={`relative ${open ? 'w-full sm:w-auto' : ''}`}>
      <button
        type="button"
        data-testid="board-filters"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Board filters"
        onClick={() => setOpen(current => !current)}
        className="flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/50 text-slate-300 hover:text-green-400 hover:border-green-500/40 transition-colors"
      >
        <SlidersHorizontal className="w-4 h-4" />
        Filters
        {activeCount > 0 && (
          <span className="inline-flex min-w-[1.25rem] justify-center rounded-full bg-green-500/20 px-1.5 text-xs text-green-300">
            {activeCount}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Board filters"
          className="mt-2 w-full sm:absolute sm:left-0 sm:z-30 sm:mt-2 sm:w-72 card p-3 flex flex-col gap-3"
        >
          {children}
        </div>
      )}
    </div>
  )
}
