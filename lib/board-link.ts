import { LINE_SHOP_ODDS_CEILING, LINE_SHOP_ODDS_FLOOR } from './odds-utils'
import { SPORTS, TENNIS_SPORT_KEY, type BoardSportKey } from './types'

export const BOARD_TABS = [
  'ev',
  'discrepancies',
  'arbitrage',
  'overview',
  'bonus',
  'analytics',
  'props',
  'tracker',
  'simulator',
  'exchanges',
  'model',
  'watchlist',
  'odds',
  'hold',
  'parlay',
] as const

export type BoardTab = (typeof BOARD_TABS)[number]
export type BoardScope = 'sport' | 'all'
export type BoardMarketFilter = 'all' | 'moneyline' | 'spread' | 'total' | 'alt'
export type BoardSortField = 'spread' | 'confidence' | 'game' | 'market' | 'time' | 'odds'
export type BoardSortDirection = 'asc' | 'desc'

export interface BoardLinkState {
  tab?: BoardTab
  sport?: BoardSportKey
  scope?: BoardScope
  market?: BoardMarketFilter
  book?: string
  rowSport?: string
  oddsMin?: number
  oddsMax?: number
  live?: boolean
  sort?: BoardSortField
  dir?: BoardSortDirection
}

const MARKETS = new Set<BoardMarketFilter>(['all', 'moneyline', 'spread', 'total', 'alt'])
const SORTS = new Set<BoardSortField>(['spread', 'confidence', 'game', 'market', 'time', 'odds'])
const SPORT_KEYS = new Set<string>([...SPORTS.map(sport => sport.key), TENNIS_SPORT_KEY])

function snapOdds(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return undefined
  const snapped = Math.round(parsed / 10) * 10
  if (snapped < LINE_SHOP_ODDS_FLOOR || snapped > LINE_SHOP_ODDS_CEILING) return undefined
  return snapped
}

function cleanLabel(value: string | null, max: number): string | undefined {
  if (!value) return undefined
  const text = value.replace(/\s+/g, ' ').trim()
  if (!text || text.length > max) return undefined
  return text
}

/** Read the Line Shop filters stored in a query string. Unknown values are ignored. */
export function readBoardLink(search: string): BoardLinkState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const state: BoardLinkState = {}

  const tab = params.get('tab')
  if (tab === 'backtest') state.tab = 'model'
  else if (tab && (BOARD_TABS as readonly string[]).includes(tab)) state.tab = tab as BoardTab

  const sport = params.get('sport')
  if (sport && SPORT_KEYS.has(sport)) state.sport = sport as BoardSportKey

  const scope = params.get('scope')
  if (scope === 'all' || scope === 'sport') state.scope = scope

  const market = params.get('market')
  if (market && MARKETS.has(market as BoardMarketFilter)) state.market = market as BoardMarketFilter

  const book = cleanLabel(params.get('book'), 80)
  if (book) state.book = book

  const rowSport = cleanLabel(params.get('rowsport'), 40)
  if (rowSport) state.rowSport = rowSport

  const oddsMin = snapOdds(params.get('min'))
  const oddsMax = snapOdds(params.get('max'))
  if (oddsMin === undefined || oddsMax === undefined || oddsMin <= oddsMax) {
    if (oddsMin !== undefined) state.oddsMin = oddsMin
    if (oddsMax !== undefined) state.oddsMax = oddsMax
  }

  const live = params.get('live')
  if (live === '0') state.live = false
  if (live === '1') state.live = true

  const sort = params.get('sort')
  if (sort === 'book') state.sort = 'odds'
  else if (sort && SORTS.has(sort as BoardSortField)) state.sort = sort as BoardSortField

  const dir = params.get('dir')
  if (dir === 'asc' || dir === 'desc') state.dir = dir

  return state
}

function writeText(params: URLSearchParams, key: string, value: string, omit: boolean) {
  if (omit) params.delete(key)
  else params.set(key, value)
}

/**
 * Merge a filter patch into a query string.
 * Compact mode drops values that match the board defaults. Share mode keeps
 * the tab, sport, and live flag so a copied link rebuilds the same view.
 * Keys left out of the patch stay as they are. Other query keys stay too.
 */
export function mergeBoardLink(search: string, patch: BoardLinkState, mode: 'compact' | 'share' = 'compact'): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const share = mode === 'share'

  if (patch.tab) writeText(params, 'tab', patch.tab, !share && patch.tab === 'discrepancies')
  if (patch.sport) writeText(params, 'sport', patch.sport, !share && patch.sport === 'basketball_nba')
  if (patch.scope) writeText(params, 'scope', patch.scope, patch.scope === 'sport')
  if (patch.market) writeText(params, 'market', patch.market, patch.market === 'all')
  if (patch.book !== undefined) writeText(params, 'book', patch.book, patch.book === 'all' || patch.book === '')
  if (patch.rowSport !== undefined) {
    writeText(params, 'rowsport', patch.rowSport, patch.rowSport === 'all' || patch.rowSport === '')
  }
  if (patch.oddsMin !== undefined) {
    writeText(params, 'min', String(patch.oddsMin), patch.oddsMin <= LINE_SHOP_ODDS_FLOOR)
  }
  if (patch.oddsMax !== undefined) {
    writeText(params, 'max', String(patch.oddsMax), patch.oddsMax >= LINE_SHOP_ODDS_CEILING)
  }
  if (patch.live !== undefined) writeText(params, 'live', patch.live ? '1' : '0', !share && patch.live)
  if (patch.sort) writeText(params, 'sort', patch.sort, patch.sort === 'spread')
  if (patch.dir) writeText(params, 'dir', patch.dir, patch.dir === 'desc')

  const query = params.toString()
  return query ? `?${query}` : ''
}

export function currentSearch(): string {
  if (typeof window === 'undefined') return ''
  return window.location.search
}

export function replaceBoardLink(patch: BoardLinkState, mode: 'compact' | 'share' = 'compact'): void {
  if (typeof window === 'undefined') return
  const search = mergeBoardLink(window.location.search, patch, mode)
  const next = `${window.location.pathname}${search}${window.location.hash}`
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (next === current) return
  window.history.replaceState(window.history.state, '', next)
}

export function boardLinkUrl(patch: BoardLinkState): string {
  const search = mergeBoardLink(window.location.search, patch, 'share')
  return `${window.location.origin}${window.location.pathname}${search}${window.location.hash}`
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the selection copy.
  }
  try {
    const input = document.createElement('textarea')
    input.value = text
    input.setAttribute('readonly', '')
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    document.body.appendChild(input)
    input.select()
    const ok = document.execCommand('copy')
    input.remove()
    return ok
  } catch {
    return false
  }
}

export async function copyBoardLink(patch: BoardLinkState): Promise<boolean> {
  const url = boardLinkUrl(patch)
  replaceBoardLink(patch, 'share')
  return copyText(url)
}
