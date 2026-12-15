import type { LineDiscrepancy } from './types'
import { computeLineShopConfidence } from './odds-utils'

/** AcesAPI tennis client. Calls happen only when a person asks. */
export const ACES_API_ORIGIN = 'https://mcp.acesapi.com/v1'
export const ACES_SCHEDULE_CREDITS = 2
export const ACES_ODDS_CREDITS = 5
export const ACES_FREE_MONTHLY_CREDITS = 500
export const ACES_SCHEDULE_DAYS = 3
/** One get_odds call per tournament, capped so a Tennis click cannot walk the whole month. */
export const ACES_MAX_ODDS_CALLS = 6
export const ACES_SHOP_CACHE_MS = 30 * 60 * 1000
export const ACES_SHOP_CACHE_KEY = 'linesnipe_aces_line_shop'

export const ACES_TOURS = [
  { league: 'tennis', label: 'ATP' },
  { league: 'wta', label: 'WTA' },
] as const

export type AcesLeague = (typeof ACES_TOURS)[number]['league']

/** ATP plus WTA. Each tour is its own 2-credit schedule call. */
export const ACES_UPCOMING_CREDITS = ACES_SCHEDULE_CREDITS * ACES_TOURS.length

export interface AcesMatch {
  matchId: string
  tour: string
  tournament: string
  tournamentId: string
  round: string
  court: string
  surface: string
  startsAt: string
  player1: string
  player2: string
  status: string
}

export interface AcesSchedule {
  league: AcesLeague | ''
  tour: string
  days: number
  matches: AcesMatch[]
}

export interface AcesSuccess {
  ok: true
  schedule: AcesSchedule
  creditsUsed: number | null
  creditsRemaining: number | null
}

export interface AcesFailure {
  ok: false
  error: string
  creditsRemaining: number | null
}

export type AcesResult = AcesSuccess | AcesFailure

export interface UpcomingTennis {
  ok: true
  tours: AcesSchedule[]
  creditsUsed: number | null
  creditsRemaining: number | null
  notice: string
}

function tourLabel(league: AcesLeague): string {
  return ACES_TOURS.find(tour => tour.league === league)?.label || league
}

export function acesScheduleUrl(): string {
  return `${ACES_API_ORIGIN}/get_schedule`
}

export function acesScheduleBody(league: AcesLeague, days = ACES_SCHEDULE_DAYS): { days: number; league: AcesLeague } {
  const span = Math.min(7, Math.max(1, Math.trunc(days)))
  return { days: span, league }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function unwrap(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return {}
  const record = payload as Record<string, unknown>
  const data = record.data
  if (data && typeof data === 'object') return data as Record<string, unknown>
  return record
}

export function parseAcesSchedule(payload: unknown, fallbackTour: string, league: AcesLeague | '' = ''): AcesSchedule {
  const root = unwrap(payload)
  const tour = text(root.tour) || fallbackTour
  const days = typeof root.days === 'number' && Number.isFinite(root.days) ? root.days : ACES_SCHEDULE_DAYS
  const rows = Array.isArray(root.matches) ? root.matches : []
  const matches = rows.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    const player1 = text(row.player1)
    const player2 = text(row.player2)
    if (!player1 || !player2) return []
    return [{
      matchId: text(row.match_id),
      tour,
      tournament: text(row.tournament),
      tournamentId: text(row.tournament_id),
      round: text(row.round),
      court: text(row.court),
      surface: text(row.surface),
      startsAt: text(row.starts_at),
      player1,
      player2,
      status: text(row.status),
    }]
  })
  return { league, tour, days, matches }
}

function headerNumber(response: Response, name: string): number | null {
  const raw = response.headers.get(name)
  if (!raw) return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function failure(error: string, creditsRemaining: number | null = null): AcesFailure {
  return { ok: false, error, creditsRemaining }
}

export async function fetchAcesSchedule(input: {
  key: string
  league: AcesLeague
  days?: number
  fetchImpl?: typeof fetch
}): Promise<AcesResult> {
  const key = input.key.trim()
  if (!key) return failure('Save an AcesAPI key before loading tennis.')
  const body = acesScheduleBody(input.league, input.days)
  try {
    const response = await (input.fetchImpl ?? fetch)(acesScheduleUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
      },
      body: JSON.stringify(body),
    })
    const creditsRemaining = headerNumber(response, 'X-Credits-Remaining')
    const creditsUsed = headerNumber(response, 'X-Credits-Used')
    if (response.status === 401 || response.status === 403) {
      return failure('AcesAPI rejected the key. Nothing else was requested.', creditsRemaining)
    }
    if (response.status === 402) {
      return failure('AcesAPI has no credits left for this month.', creditsRemaining)
    }
    if (!response.ok) return failure('AcesAPI could not load the schedule.', creditsRemaining)
    const payload = await response.json() as unknown
    return {
      ok: true,
      schedule: parseAcesSchedule(payload, tourLabel(input.league), input.league),
      creditsUsed,
      creditsRemaining,
    }
  } catch {
    return failure('Could not reach AcesAPI. No schedule was loaded.')
  }
}

/** Loads ATP, then WTA. A rejected key or an empty balance stops before the second tour. */
export async function loadUpcomingTennis(input: {
  key: string
  days?: number
  fetchImpl?: typeof fetch
}): Promise<UpcomingTennis | AcesFailure> {
  const tours: AcesSchedule[] = []
  let creditsUsed = 0
  let sawCredits = false
  let creditsRemaining: number | null = null
  for (const tour of ACES_TOURS) {
    const result = await fetchAcesSchedule({ ...input, league: tour.league })
    if (!result.ok) {
      if (tours.length === 0) return result
      return {
        ok: true,
        tours,
        creditsUsed: sawCredits ? creditsUsed : null,
        creditsRemaining: result.creditsRemaining ?? creditsRemaining,
        notice: result.error,
      }
    }
    tours.push(result.schedule)
    if (result.creditsUsed != null) {
      sawCredits = true
      creditsUsed += result.creditsUsed
    }
    if (result.creditsRemaining != null) creditsRemaining = result.creditsRemaining
  }
  return {
    ok: true,
    tours,
    creditsUsed: sawCredits ? creditsUsed : null,
    creditsRemaining,
    notice: '',
  }
}

export interface AcesQuotedBook {
  book: string
  bookKey: string
  player1Price: number | null
  player2Price: number | null
}

export interface AcesOddsMatch {
  matchId: string
  player1: string
  player2: string
  status: string
  startsAt: string
  books: AcesQuotedBook[]
}

export interface TennisShopSuccess {
  ok: true
  rows: LineDiscrepancy[]
  creditsRemaining: number | null
  creditsUsed: number | null
  cached: boolean
  at: number
  notice: string
}

export type TennisShopResult = TennisShopSuccess | AcesFailure

type ShopStore = Pick<Storage, 'getItem' | 'setItem'>

interface ShopCacheRecord {
  mark: string
  at: number
  rows: LineDiscrepancy[]
  creditsRemaining: number | null
  notice: string
}

interface TournamentJob {
  league: AcesLeague
  tournamentId: string
  tour: string
  matches: AcesMatch[]
}

const FINISHED_STATUS = /\b(final|completed|complete|retired|walkover|cancelled|canceled|withdrawn|bye)\b/i

function isFinishedStatus(status: string): boolean {
  return FINISHED_STATUS.test(status)
}

function americanPrice(value: unknown): number | null {
  const numeric = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim()
      ? Number(value)
      : NaN
  if (!Number.isFinite(numeric) || numeric === 0) return null
  return numeric
}

function latestAmerican(open: unknown, close: unknown): number | null {
  return americanPrice(close) ?? americanPrice(open)
}

export function acesOddsUrl(): string {
  return `${ACES_API_ORIGIN}/get_odds`
}

export function acesOddsBody(league: AcesLeague, tournamentId: string, offset = 0): {
  league: AcesLeague
  tournament_id: string
  limit: number
  offset: number
} {
  return { league, tournament_id: tournamentId, limit: 50, offset }
}

export function parseAcesOdds(payload: unknown): { matches: AcesOddsMatch[]; nextOffset: number | null } {
  const root = unwrap(payload)
  const rows = Array.isArray(root.matches)
    ? root.matches
    : Array.isArray(root.odds)
      ? root.odds
      : []
  const matches = rows.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    const matchId = text(row.match_id)
    if (!matchId) return []
    const bookRows = Array.isArray(row.books)
      ? row.books
      : Array.isArray(row.bookmakers)
        ? row.bookmakers
        : []
    const byBook = new Map<string, { book: AcesQuotedBook; at: string }>()
    for (const entry of bookRows) {
      if (!entry || typeof entry !== 'object') continue
      const bookRow = entry as Record<string, unknown>
      const book = text(bookRow.book)
      const bookKey = text(bookRow.book_key)
      const name = book || bookKey
      if (!name) continue
      const quoted: AcesQuotedBook = {
        book: name,
        bookKey,
        player1Price: latestAmerican(bookRow.p1_open, bookRow.p1_close),
        player2Price: latestAmerican(bookRow.p2_open, bookRow.p2_close),
      }
      if (quoted.player1Price == null && quoted.player2Price == null) continue
      const at = text(bookRow.captured_at)
      const prev = byBook.get(name.toLowerCase())
      if (!prev || at >= prev.at) byBook.set(name.toLowerCase(), { book: quoted, at })
    }
    return [{
      matchId,
      player1: text(row.player1),
      player2: text(row.player2),
      status: text(row.status),
      startsAt: text(row.starts_at),
      books: Array.from(byBook.values()).map(saved => saved.book),
    }]
  })
  const next = root.next_offset
  const nextOffset = typeof next === 'number' && Number.isFinite(next) ? next : null
  return { matches, nextOffset }
}

function sideQuotes(books: AcesQuotedBook[], side: 1 | 2): { book: string; odds: number }[] {
  return books.flatMap(book => {
    const odds = side === 1 ? book.player1Price : book.player2Price
    if (odds == null) return []
    return [{ book: book.book, odds }]
  }).sort((a, b) => b.odds - a.odds || a.book.localeCompare(b.book))
}

/** Moneyline rows for open matches that at least two books priced. The latest price is the close, then the open. */
export function tennisMoneylineRows(matches: Array<{
  matchId: string
  tour: string
  player1: string
  player2: string
  startsAt: string
  status: string
  books: AcesQuotedBook[]
}>): LineDiscrepancy[] {
  const rows: LineDiscrepancy[] = []
  for (const match of matches) {
    if (!match.player1 || !match.player2 || isFinishedStatus(match.status)) continue
    const sides = [
      { player: match.player1, quotes: sideQuotes(match.books, 1) },
      { player: match.player2, quotes: sideQuotes(match.books, 2) },
    ]
    for (const side of sides) {
      if (side.quotes.length < 2) continue
      const best = side.quotes[0]
      const worst = side.quotes[side.quotes.length - 1]
      const spread = best.odds - worst.odds
      rows.push({
        eventId: `${match.matchId}:${side.player}`,
        homeTeam: match.player2,
        awayTeam: match.player1,
        market: 'Moneyline',
        betType: side.player,
        bestOdds: best.odds,
        bestBook: best.book,
        worstOdds: worst.odds,
        worstBook: worst.book,
        spread,
        confidenceScore: computeLineShopConfidence(side.quotes.length, spread),
        commenceTime: match.startsAt,
        allBookOdds: side.quotes.map(quote => ({ book: quote.book, odds: quote.odds })),
        sportTitle: match.tour || 'Tennis',
      })
    }
  }
  rows.sort((a, b) => b.spread - a.spread || a.commenceTime.localeCompare(b.commenceTime))
  return rows
}

function shopStore(storage?: ShopStore): ShopStore | null {
  if (storage) return storage
  try {
    if (typeof sessionStorage === 'undefined') return null
    return sessionStorage
  } catch {
    return null
  }
}

function keyMark(key: string): string {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16)
}

function isShopRow(value: unknown): value is LineDiscrepancy {
  if (!value || typeof value !== 'object') return false
  const row = value as LineDiscrepancy
  return typeof row.eventId === 'string'
    && typeof row.bestBook === 'string'
    && typeof row.bestOdds === 'number'
    && Array.isArray(row.allBookOdds)
}

function readShopCache(key: string, now: number, storage: ShopStore | null): ShopCacheRecord | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(ACES_SHOP_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ShopCacheRecord
    if (!parsed || parsed.mark !== keyMark(key)) return null
    if (typeof parsed.at !== 'number' || now - parsed.at > ACES_SHOP_CACHE_MS || now < parsed.at) return null
    if (!Array.isArray(parsed.rows) || parsed.rows.some(row => !isShopRow(row))) return null
    return parsed
  } catch {
    return null
  }
}

function writeShopCache(record: ShopCacheRecord, storage: ShopStore | null) {
  if (!storage) return
  try {
    storage.setItem(ACES_SHOP_CACHE_KEY, JSON.stringify(record))
  } catch {
    // A failed cache write still leaves the prices on screen.
  }
}

/** Age in ms when this browser already has tennis prices for the key. */
export function tennisShopCacheAge(key: string, now = Date.now(), storage?: ShopStore): number | null {
  const hit = readShopCache(key.trim(), now, shopStore(storage))
  if (!hit) return null
  return Math.max(0, now - hit.at)
}

/** Tennis rows already saved for this key. Reads the browser cache and does not call Aces. */
export function peekTennisShopRows(key: string, now = Date.now(), storage?: ShopStore): LineDiscrepancy[] | null {
  const hit = readShopCache(key.trim(), now, shopStore(storage))
  if (!hit) return null
  return hit.rows
}

function readStoredShopRecord(key: string, storage: ShopStore | null): ShopCacheRecord | null {
  if (!storage || !key) return null
  try {
    const raw = storage.getItem(ACES_SHOP_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ShopCacheRecord
    if (!parsed || parsed.mark !== keyMark(key)) return null
    if (!Array.isArray(parsed.rows)) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Last Aces balance saved with this key. Does not call Aces.
 * The 30-minute price cache can expire without forgetting the balance.
 */
export function peekTennisCreditsRemaining(key: string, storage?: ShopStore): number | null {
  const hit = readStoredShopRecord(key.trim(), shopStore(storage))
  if (!hit || typeof hit.creditsRemaining !== 'number' || !Number.isFinite(hit.creditsRemaining)) return null
  return hit.creditsRemaining
}

function tournamentJobs(tours: AcesSchedule[]): { jobs: TournamentJob[]; skipped: number } {
  const map = new Map<string, TournamentJob>()
  let skipped = 0
  for (const tour of tours) {
    if (tour.league !== 'tennis' && tour.league !== 'wta') continue
    for (const match of tour.matches) {
      if (isFinishedStatus(match.status)) continue
      if (!match.matchId || !match.player1 || !match.player2) continue
      if (!match.tournamentId) {
        skipped += 1
        continue
      }
      const id = `${tour.league}:${match.tournamentId}`
      const job = map.get(id) ?? {
        league: tour.league,
        tournamentId: match.tournamentId,
        tour: tour.tour,
        matches: [],
      }
      job.matches.push(match)
      map.set(id, job)
    }
  }
  const jobs = Array.from(map.values()).sort((a, b) => {
    const start = (job: TournamentJob) => job.matches.reduce(
      (min, match) => (match.startsAt && match.startsAt < min ? match.startsAt : min),
      '9999',
    )
    const byTime = start(a) < start(b) ? -1 : start(a) > start(b) ? 1 : 0
    return byTime || a.tournamentId.localeCompare(b.tournamentId)
  })
  return { jobs, skipped }
}

async function postAces(input: {
  url: string
  body: unknown
  key: string
  fetchImpl?: typeof fetch
  failMessage: string
  reachMessage: string
}): Promise<
  | { ok: true; payload: unknown; creditsUsed: number | null; creditsRemaining: number | null }
  | AcesFailure
> {
  try {
    const response = await (input.fetchImpl ?? fetch)(input.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': input.key,
      },
      body: JSON.stringify(input.body),
    })
    const creditsRemaining = headerNumber(response, 'X-Credits-Remaining')
    const creditsUsed = headerNumber(response, 'X-Credits-Used')
    if (response.status === 401 || response.status === 403) {
      return failure('AcesAPI rejected the key. Nothing else was requested.', creditsRemaining)
    }
    if (response.status === 402) {
      return failure('AcesAPI has no credits left for this month.', creditsRemaining)
    }
    if (!response.ok) return failure(input.failMessage, creditsRemaining)
    const payload = await response.json() as unknown
    return { ok: true, payload, creditsUsed, creditsRemaining }
  } catch {
    return failure(input.reachMessage)
  }
}

async function fetchTournamentOdds(input: {
  key: string
  job: TournamentJob
  budget: number
  fetchImpl?: typeof fetch
}): Promise<
  | { ok: true; matches: AcesOddsMatch[]; creditsUsed: number | null; creditsRemaining: number | null; calls: number }
  | (AcesFailure & { calls: number })
> {
  const wanted = new Set(input.job.matches.map(match => match.matchId))
  const matches: AcesOddsMatch[] = []
  let offset = 0
  let calls = 0
  let creditsUsed = 0
  let sawCredits = false
  let creditsRemaining: number | null = null
  while (calls < 2 && calls < input.budget) {
    calls += 1
    const posted = await postAces({
      url: acesOddsUrl(),
      body: acesOddsBody(input.job.league, input.job.tournamentId, offset),
      key: input.key,
      fetchImpl: input.fetchImpl,
      failMessage: 'AcesAPI could not load tennis prices.',
      reachMessage: 'Could not reach AcesAPI. No tennis prices were loaded.',
    })
    if (!posted.ok) return { ...posted, calls }
    if (posted.creditsUsed != null) {
      sawCredits = true
      creditsUsed += posted.creditsUsed
    }
    if (posted.creditsRemaining != null) creditsRemaining = posted.creditsRemaining
    const parsed = parseAcesOdds(posted.payload)
    matches.push(...parsed.matches)
    const found = new Set(matches.map(match => match.matchId))
    const missing = Array.from(wanted).some(id => !found.has(id))
    if (!missing || parsed.nextOffset == null) break
    offset = parsed.nextOffset
  }
  return {
    ok: true,
    matches,
    creditsUsed: sawCredits ? creditsUsed : null,
    creditsRemaining,
    calls,
  }
}

function rowsForJob(job: TournamentJob, quotes: AcesOddsMatch[]): LineDiscrepancy[] {
  const byId = new Map(quotes.map(match => [match.matchId, match]))
  return tennisMoneylineRows(job.matches.map(match => {
    const quoted = byId.get(match.matchId)
    return {
      matchId: match.matchId,
      tour: job.tour,
      player1: match.player1,
      player2: match.player2,
      startsAt: match.startsAt || quoted?.startsAt || '',
      status: quoted?.status || match.status,
      books: quoted?.books ?? [],
    }
  }))
}

const HARD_STOP = /rejected the key|no credits|could not reach|could not load/i

/**
 * Schedule ATP and WTA, then one odds call per tournament.
 * A fresh session cache answers without another credit.
 */
export async function loadTennisLineShop(input: {
  key: string
  force?: boolean
  days?: number
  now?: number
  fetchImpl?: typeof fetch
  storage?: ShopStore
}): Promise<TennisShopResult> {
  const key = input.key.trim()
  const now = input.now ?? Date.now()
  const storage = shopStore(input.storage)
  if (!key) return failure('Save an AcesAPI key in Admin, then choose Tennis again.')
  if (!input.force) {
    const cached = readShopCache(key, now, storage)
    if (cached) {
      return {
        ok: true,
        rows: cached.rows,
        creditsRemaining: cached.creditsRemaining,
        creditsUsed: 0,
        cached: true,
        at: cached.at,
        notice: cached.notice,
      }
    }
  }

  const schedule = await loadUpcomingTennis({ key, days: input.days, fetchImpl: input.fetchImpl })
  if (!schedule.ok) return schedule

  const { jobs, skipped } = tournamentJobs(schedule.tours)
  const rows: LineDiscrepancy[] = []
  let creditsUsed = schedule.creditsUsed ?? 0
  let sawCredits = schedule.creditsUsed != null
  let creditsRemaining = schedule.creditsRemaining
  let notice = schedule.notice
  let budget = ACES_MAX_ODDS_CALLS
  let covered = 0
  let stopped = false
  for (const job of jobs) {
    if (budget <= 0) break
    covered += 1
    const odds = await fetchTournamentOdds({
      key,
      job,
      budget,
      fetchImpl: input.fetchImpl,
    })
    budget -= odds.calls
    if (odds.creditsRemaining != null) creditsRemaining = odds.creditsRemaining
    if (!odds.ok) {
      notice = odds.error
      stopped = true
      break
    }
    if (odds.creditsUsed != null) {
      sawCredits = true
      creditsUsed += odds.creditsUsed
    }
    rows.push(...rowsForJob(job, odds.matches))
  }
  rows.sort((a, b) => b.spread - a.spread || a.commenceTime.localeCompare(b.commenceTime))

  const notes = [notice]
  if (!stopped && covered < jobs.length) notes.push(`Loaded the first ${covered} tournaments to limit credits.`)
  if (skipped > 0) notes.push('Some matches had no tournament id, so their prices were not requested.')
  const combined = notes.filter(Boolean).join(' ')
  if (HARD_STOP.test(combined) && rows.length === 0) {
    return failure(combined, creditsRemaining)
  }
  const result: TennisShopSuccess = {
    ok: true,
    rows,
    creditsRemaining,
    creditsUsed: sawCredits ? creditsUsed : null,
    cached: false,
    at: now,
    notice: combined,
  }
  if (!(HARD_STOP.test(combined) && rows.length === 0)) {
    writeShopCache({
      mark: keyMark(key),
      at: now,
      rows,
      creditsRemaining,
      notice: combined,
    }, storage)
  }
  return result
}
