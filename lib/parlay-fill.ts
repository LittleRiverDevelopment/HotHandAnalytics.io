import type { BuiltParlay, ParlayLeg } from './parlay'
import { getSportsbookHomeUrlFromTitle } from './sportsbook-links'

/** One same-book leg the user still has to add on the sportsbook. */
export interface ParlayFillStep {
  index: number
  book: string
  selection: string
  market: string
  matchup: string
  odds: number
  href: string | null
  usedStoredLink: boolean
}

export type ParlayFillPlan =
  | {
      ready: true
      book: string
      steps: ParlayFillStep[]
      openUrl: string | null
    }
  | { ready: false; message: string }

function storedBookLink(link?: string): string | undefined {
  const trimmed = link?.trim()
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return undefined
  return trimmed
}

function isPinnacle(book: string): boolean {
  return book.trim().toLowerCase() === 'pinnacle'
}

function sameBook(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase()
}

/**
 * Walkthrough for a landed same-book ticket.
 * Each step opens that leg's stored book link when one is cached, otherwise
 * the book's homepage. This does not build a multi-leg URL.
 */
export function planParlayFill(
  ticket: BuiltParlay,
  opts?: { mobile?: boolean }
): ParlayFillPlan {
  if (ticket.legs.length < 2) {
    return { ready: false, message: 'A parlay needs at least two legs.' }
  }
  if (isPinnacle(ticket.book) || ticket.legs.some(leg => isPinnacle(leg.book))) {
    return { ready: false, message: 'Pinnacle is not a bet.' }
  }
  if (ticket.legs.some(leg => !sameBook(leg.book, ticket.book))) {
    return { ready: false, message: 'Every leg has to be on the same book.' }
  }

  const home = getSportsbookHomeUrlFromTitle(ticket.book, { mobile: opts?.mobile })
  const steps = ticket.legs.map((leg, index) => stepFromLeg(leg, index, home))
  return {
    ready: true,
    book: ticket.book,
    steps,
    openUrl: steps[0]?.href ?? home,
  }
}

function stepFromLeg(leg: ParlayLeg, index: number, home: string | null): ParlayFillStep {
  const stored = storedBookLink(leg.bookDeepLink)
  return {
    index,
    book: leg.book,
    selection: leg.selection,
    market: leg.market,
    matchup: `${leg.awayTeam} @ ${leg.homeTeam}`,
    odds: leg.odds,
    href: stored ?? home,
    usedStoredLink: !!stored,
  }
}
