'use client'

import { useState } from 'react'
import {
  LINE_SHOP_ODDS_CEILING,
  LINE_SHOP_ODDS_FLOOR,
  formatOdds,
  oddsSliderLabel,
} from '@/lib/odds-utils'

interface Props {
  minimum: number
  maximum: number
  onChange: (minimum: number, maximum: number) => void
}

export default function OddsRangeSlider({ minimum, maximum, onChange }: Props) {
  const [active, setActive] = useState<'min' | 'max'>('max')
  const span = LINE_SHOP_ODDS_CEILING - LINE_SHOP_ODDS_FLOOR
  const start = ((minimum - LINE_SHOP_ODDS_FLOOR) / span) * 100
  const end = ((maximum - LINE_SHOP_ODDS_FLOOR) / span) * 100
  const narrowed = minimum > LINE_SHOP_ODDS_FLOOR || maximum < LINE_SHOP_ODDS_CEILING

  return (
    <div className="odds-range-simple w-full max-w-md" data-testid="odds-range">
      <div className="flex items-center gap-3">
        <span id="odds-range-label" className="sr-only">Best odds</span>
        <div className="odds-range relative h-11 flex-1 min-w-0">
          <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-slate-700" />
          <div
            className="absolute top-1/2 -translate-y-1/2 h-1 rounded-full bg-green-500"
            style={{ left: `${start}%`, width: `${Math.max(0, end - start)}%` }}
          />
          <input
            type="range"
            min={LINE_SHOP_ODDS_FLOOR}
            max={LINE_SHOP_ODDS_CEILING}
            step={10}
            value={minimum}
            aria-labelledby="odds-range-label"
            aria-label="Minimum best odds"
            aria-valuetext={formatOdds(minimum)}
            style={{ zIndex: active === 'min' ? 2 : 1 }}
            onPointerDown={() => setActive('min')}
            onChange={event => {
              const next = Number(event.target.value)
              onChange(Math.min(next, maximum), maximum)
            }}
          />
          <input
            type="range"
            min={LINE_SHOP_ODDS_FLOOR}
            max={LINE_SHOP_ODDS_CEILING}
            step={10}
            value={maximum}
            aria-labelledby="odds-range-label"
            aria-label="Maximum best odds"
            aria-valuetext={formatOdds(maximum)}
            style={{ zIndex: active === 'max' ? 2 : 1 }}
            onPointerDown={() => setActive('max')}
            onChange={event => {
              const next = Number(event.target.value)
              onChange(minimum, Math.max(next, minimum))
            }}
          />
        </div>
        <span className="shrink-0 text-xs text-slate-300 tabular-nums">{oddsSliderLabel(minimum, maximum)}</span>
        {narrowed && (
          <button
            type="button"
            onClick={() => onChange(LINE_SHOP_ODDS_FLOOR, LINE_SHOP_ODDS_CEILING)}
            className="shrink-0 min-h-[32px] px-2 text-xs text-slate-400 hover:text-green-400"
          >
            Any
          </button>
        )}
      </div>
    </div>
  )
}
