'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { ExternalLink } from 'lucide-react'
import { formatOdds } from '@/lib/odds-utils'
import { planParlayFill, type ParlayFillStep } from '@/lib/parlay-fill'
import type { BuiltParlay } from '@/lib/parlay'

export function scrollParlayFillChecklistIntoView() {
  const panel = document.querySelector('[data-testid="parlay-fill-walkthrough"]')
  if (!(panel instanceof HTMLElement)) return
  const header = document.querySelector('.sticky.top-0')
  const headerHeight = header instanceof HTMLElement ? header.getBoundingClientRect().height : 0
  const top = Math.max(0, panel.getBoundingClientRect().top + window.scrollY - headerHeight - 12)
  const html = document.documentElement
  const previous = html.style.scrollBehavior
  html.style.scrollBehavior = 'auto'
  html.scrollTop = top
  document.body.scrollTop = top
  html.style.scrollBehavior = previous
}

function subscribeMobileLayout(cb: () => void) {
  const mq = window.matchMedia('(max-width: 640px), (pointer: coarse)')
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

function getMobileLayoutSnapshot() {
  return window.matchMedia('(max-width: 640px), (pointer: coarse)').matches
}

function getServerMobileLayoutSnapshot() {
  return false
}

function openBookWindow(url: string): boolean {
  const child = window.open(url, '_blank')
  if (!child) return false
  try {
    child.opener = null
  } catch {
    // The book can navigate before this page clears the opener.
  }
  return true
}

function useFillPlan(ticket: BuiltParlay) {
  const useMobileLayout = useSyncExternalStore(
    subscribeMobileLayout,
    getMobileLayoutSnapshot,
    getServerMobileLayoutSnapshot
  )
  return useMemo(
    () => planParlayFill(ticket, { mobile: useMobileLayout }),
    [ticket, useMobileLayout]
  )
}

export function ParlayFillStartButton({
  ticket,
  onStarted,
}: {
  ticket: BuiltParlay
  onStarted: (blocked: boolean) => void
}) {
  const plan = useFillPlan(ticket)
  if (!plan.ready) {
    return (
      <p className="text-xs text-amber-300" data-testid="parlay-fill-blocked">
        {plan.message}
      </p>
    )
  }

  return (
    <button
      type="button"
      data-testid="parlay-fill-start"
      onClick={() => {
        flushSync(() => {
          onStarted(false)
        })
        scrollParlayFillChecklistIntoView()
        const opened = plan.openUrl ? openBookWindow(plan.openUrl) : false
        if (!opened) onStarted(true)
      }}
      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-green-500/50 bg-green-500/15 text-green-200 hover:border-green-300 scroll-mb-24"
    >
      <ExternalLink className="w-4 h-4" />
      Fill on {plan.book}
    </button>
  )
}

export default function ParlayFillWalkthrough({
  ticket,
  blockedOnStart,
}: {
  ticket: BuiltParlay
  blockedOnStart: boolean
}) {
  const plan = useFillPlan(ticket)
  const [stepIndex, setStepIndex] = useState(0)
  const [blocked, setBlocked] = useState(blockedOnStart)

  useEffect(() => {
    scrollParlayFillChecklistIntoView()
    const onReturn = () => scrollParlayFillChecklistIntoView()
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [])

  if (!plan.ready) return null

  const current = plan.steps[Math.min(stepIndex, plan.steps.length - 1)]
  const last = stepIndex >= plan.steps.length - 1

  const openStep = (step: ParlayFillStep) => {
    if (!step.href) {
      setBlocked(true)
      return
    }
    setBlocked(!openBookWindow(step.href))
  }

  return (
    <div
      className="w-full max-w-xl mx-auto rounded-lg border border-amber-500/40 bg-slate-950/80 px-3 py-3 text-left scroll-mt-28 scroll-mb-24"
      data-testid="parlay-fill-walkthrough"
    >
      <p className="text-sm font-semibold text-amber-100">
        Add these legs on {plan.book}, in order
      </p>
      <p className="mt-1 text-xs text-amber-100/70 leading-snug">
        This site cannot load the full parlay onto the slip. Open {plan.book} and add each leg, then switch the slip to Parlay.
      </p>

      <ol className="mt-3 space-y-2">
        {plan.steps.map(step => {
          const active = step.index === stepIndex
          const done = step.index < stepIndex
          return (
            <li
              key={`${step.index}-${step.selection}`}
              data-testid={`parlay-fill-step-${step.index}`}
              data-active={active ? 'true' : 'false'}
              className={`rounded-md border px-2.5 py-2 ${
                active
                  ? 'border-green-400/60 bg-green-500/10'
                  : done
                    ? 'border-amber-500/20 bg-black/20 opacity-70'
                    : 'border-amber-500/20 bg-black/20'
              }`}
            >
              <p className="text-[11px] uppercase tracking-wide text-amber-100/55">
                Leg {step.index + 1} of {plan.steps.length}
                {done ? ' · added' : active ? ' · add this now' : ''}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-amber-50">{step.selection}</p>
              <p className="text-xs text-amber-100/70">{step.matchup}</p>
              <p className="text-xs text-amber-100/55">
                {step.market} · {formatOdds(step.odds)}
              </p>
              {active && (
                <button
                  type="button"
                  data-testid="parlay-fill-open-leg"
                  onClick={() => openStep(step)}
                  className="mt-2 inline-flex items-center justify-center gap-1.5 min-h-[44px] w-full sm:w-auto px-3 py-2 text-sm rounded-lg border border-amber-500/50 bg-black/30 text-amber-100 hover:border-amber-300"
                >
                  <ExternalLink className="w-4 h-4" />
                  {step.usedStoredLink ? 'Open this leg' : `Open ${plan.book}`}
                </button>
              )}
            </li>
          )
        })}
      </ol>

      <div className="mt-3 flex flex-col sm:flex-row gap-2">
        {!last ? (
          <button
            type="button"
            data-testid="parlay-fill-next"
            onClick={() => setStepIndex(index => Math.min(index + 1, plan.steps.length - 1))}
            className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 text-sm rounded-lg border border-green-500/50 bg-green-500/15 text-green-200 hover:border-green-300"
          >
            Added, next leg
          </button>
        ) : (
          <p className="text-xs text-green-300" data-testid="parlay-fill-done" role="status">
            After the last leg is on the slip, switch {plan.book} to Parlay and confirm the price.
          </p>
        )}
      </div>

      {blocked && (
        <p className="mt-2 text-xs text-amber-300" data-testid="parlay-fill-popup" role="status">
          Allow pop-ups to open {plan.book}.
        </p>
      )}
      {current && !current.href && (
        <p className="mt-2 text-xs text-amber-300">
          No stored link for this book. Open {plan.book} and add the legs yourself.
        </p>
      )}
    </div>
  )
}
