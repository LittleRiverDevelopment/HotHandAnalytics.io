'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, Link2, Share2 } from 'lucide-react'
import type { LineDiscrepancy } from '@/lib/types'
import type { BoardLinkState } from '@/lib/board-link'
import { copyBoardLink } from '@/lib/board-link'
import {
  SHARE_FORMATS,
  SHARE_ROW_LIMIT,
  buildBoardShareSpec,
  downloadBoardShare,
  shareFileName,
  type ShareFormat,
} from '@/lib/board-share'

interface Props {
  rows: LineDiscrepancy[]
  sportTitle: string
  allSports: boolean
  rowSport: string
  market: string
  book: string
  oddsMin: number
  oddsMax: number
  pricedAt: Date
  link: BoardLinkState
  onExportCsv: () => void
}

export default function ShareBoard({
  rows,
  sportTitle,
  allSports,
  rowSport,
  market,
  book,
  oddsMin,
  oddsMax,
  pricedAt,
  link,
  onExportCsv,
}: Props) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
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

  const exportImage = async (format: ShareFormat) => {
    setBusy(true)
    setStatus(null)
    try {
      const spec = buildBoardShareSpec({
        format,
        rows,
        sportTitle,
        allSports,
        rowSport,
        market,
        book,
        oddsMin,
        oddsMax,
        pricedAt,
      })
      await downloadBoardShare(spec, shareFileName(spec, pricedAt))
      setStatus(`Saved ${SHARE_FORMATS[format].label}`)
    } catch {
      setStatus('Could not build the image')
    } finally {
      setBusy(false)
    }
  }

  const copyLink = async () => {
    setStatus(null)
    const ok = await copyBoardLink(link)
    setStatus(ok ? 'Link copied' : 'Could not copy the link')
  }

  const exportCsv = () => {
    setStatus(null)
    onExportCsv()
    setStatus('Saved CSV')
  }

  return (
    <div ref={rootRef} className={`relative ${open ? 'w-full sm:w-auto' : ''}`}>
      <button
        type="button"
        data-testid="share-download"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(current => !current)
          setStatus(null)
        }}
        className="flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/50 text-slate-300 hover:text-green-400 hover:border-green-500/40 transition-colors"
      >
        <Share2 className="w-4 h-4" />
        Share / download
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Share or download board"
          className="mt-2 w-full sm:absolute sm:right-0 sm:z-30 sm:mt-2 sm:w-72 card p-3 flex flex-col gap-2"
        >
          <p className="text-xs text-slate-400">
            Top {Math.min(SHARE_ROW_LIMIT, rows.length)} of {rows.length} in this view.
          </p>
          <button
            type="button"
            onClick={exportCsv}
            className="min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/60 text-slate-100 hover:border-green-500/40 inline-flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          {(Object.keys(SHARE_FORMATS) as ShareFormat[]).map(format => (
            <button
              key={format}
              type="button"
              disabled={busy}
              onClick={() => { void exportImage(format) }}
              className="min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/60 text-slate-100 hover:border-green-500/40 disabled:opacity-50"
            >
              Save {SHARE_FORMATS[format].label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => { void copyLink() }}
            className="min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-600 bg-slate-800/60 text-slate-100 hover:border-green-500/40 inline-flex items-center justify-center gap-1.5"
          >
            <Link2 className="w-4 h-4" />
            Copy link
          </button>
          {status && <p role="status" className="text-sm text-green-300">{status}</p>}
        </div>
      )}
    </div>
  )
}
