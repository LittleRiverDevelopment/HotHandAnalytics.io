import type { EVBet, LineDiscrepancy } from './types'
import { SPORTS } from './types'
import type { ShapeCandidate } from './shape-model'
import type { PickInput } from './watchlist'

const TRACKED = new Map<string, string>(SPORTS.map(sport => [sport.key, sport.title]))

function sportTitle(sportKey: string | undefined): string | null {
  return sportKey ? TRACKED.get(sportKey) ?? null : null
}

/** Line Shop can rank Pinnacle best, so the saved price is the best bettable book on the row. */
export function pickFromLineShop(row: LineDiscrepancy): PickInput | null {
  const title = sportTitle(row.sportKey)
  if (!title || !row.kind || row.selectionName === undefined) return null
  const best = row.allBookOdds
    .filter(quote => quote.book.toLowerCase() !== 'pinnacle')
    .sort((a, b) => b.odds - a.odds)[0]
  if (!best) return null
  return {
    sportKey: row.sportKey!,
    sportTitle: title,
    eventId: row.eventId,
    matchup: `${row.awayTeam} @ ${row.homeTeam}`,
    commenceTime: row.commenceTime,
    kind: row.kind,
    name: row.selectionName,
    ...(row.point !== undefined ? { point: row.point } : {}),
    label: row.betType,
    source: 'Line Shop',
    price: best.odds,
    book: best.book,
  }
}

export function pickFromEv(bet: EVBet): PickInput | null {
  const title = sportTitle(bet.sportKey)
  if (!title || !bet.kind || bet.selectionName === undefined) return null
  return {
    sportKey: bet.sportKey!,
    sportTitle: title,
    eventId: bet.eventId,
    matchup: `${bet.awayTeam} @ ${bet.homeTeam}`,
    commenceTime: bet.commenceTime,
    kind: bet.kind,
    name: bet.selectionName,
    ...(bet.point !== undefined ? { point: bet.point } : {}),
    label: bet.selection,
    source: 'Positive EV',
    price: bet.odds,
    book: bet.book,
  }
}

export function pickFromModel(row: ShapeCandidate): PickInput | null {
  const title = sportTitle(row.sportKey)
  if (!title) return null
  return {
    sportKey: row.sportKey,
    sportTitle: title,
    eventId: row.eventId,
    matchup: row.matchup,
    commenceTime: row.commenceTime,
    kind: row.kind,
    name: row.selectionName,
    ...(row.point !== undefined ? { point: row.point } : {}),
    label: row.bet,
    source: 'Model',
    price: row.price,
    book: row.book,
  }
}
