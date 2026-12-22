/** One stored side of an arbitrage. The book is the book that quoted this price. */
export interface ArbFillSide {
  book: string
  selection: string
  deepLink?: string
}

export type ArbFillPlan =
  | { ready: true; urls: string[] }
  | { ready: false; message: string }

/** The https link stored for this side, or nothing. A homepage is not filled in. */
export function storedHttpsLink(link?: string): string | undefined {
  const trimmed = link?.trim()
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return undefined
  return trimmed
}

function isPinnacle(book: string): boolean {
  return book.trim().toLowerCase() === 'pinnacle'
}

/**
 * The stored https link a phone tap should open for this leg.
 * A missing link, an http link, or Pinnacle is not a tap. No homepage is filled in.
 */
export function phoneArbLegHref(leg: ArbFillSide): string | undefined {
  if (isPinnacle(leg.book)) return undefined
  return storedHttpsLink(leg.deepLink)
}

function joinBooks(books: string[]): string {
  if (books.length === 2) return `${books[0]} and ${books[1]}`
  if (books.length < 2) return books[0] ?? ''
  return `${books.slice(0, -1).join(', ')}, and ${books[books.length - 1]}`
}

/**
 * One click opens every leg, each in its own tab, at the https link stored
 * for that leg's book and side. A missing link or a link shared with another
 * leg is not a second bet, and this does not invent a homepage. Pinnacle is
 * never a bet leg.
 */
export function planArbitrageFill(legs: readonly ArbFillSide[]): ArbFillPlan {
  if (legs.some(leg => isPinnacle(leg.book))) {
    return { ready: false, message: 'Pinnacle is not a bet.' }
  }
  if (legs.length < 2) {
    return { ready: false, message: 'Both sides need a stored link.' }
  }

  const urls = legs.map(leg => storedHttpsLink(leg.deepLink))
  const counts = new Map<string, number>()
  for (const url of urls) {
    if (!url) continue
    counts.set(url, (counts.get(url) ?? 0) + 1)
  }

  const missing = legs.filter((_, index) => !urls[index])
  const shared = legs.filter((_, index) => {
    const url = urls[index]
    return !!url && (counts.get(url) ?? 0) > 1
  })

  if (missing.length === 0 && shared.length === 0) {
    return { ready: true, urls: urls as string[] }
  }

  const parts: string[] = []
  if (shared.length > 0) {
    const names = Array.from(new Set(shared.map(leg => leg.book)))
    parts.push(`${joinBooks(names)} share one link, so the bets cannot open separately.`)
  }
  for (const leg of missing) {
    parts.push(`${leg.book} has no https link for ${leg.selection}.`)
  }
  return { ready: false, message: parts.join(' ') }
}
