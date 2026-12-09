/** AcesAPI tennis client. Calls happen only when a person asks. */
export const ACES_API_ORIGIN = 'https://mcp.acesapi.com/v1'
export const ACES_SCHEDULE_CREDITS = 2
export const ACES_FREE_MONTHLY_CREDITS = 500
export const ACES_SCHEDULE_DAYS = 3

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
  round: string
  court: string
  surface: string
  startsAt: string
  player1: string
  player2: string
  status: string
}

export interface AcesSchedule {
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

export function parseAcesSchedule(payload: unknown, fallbackTour: string): AcesSchedule {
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
      round: text(row.round),
      court: text(row.court),
      surface: text(row.surface),
      startsAt: text(row.starts_at),
      player1,
      player2,
      status: text(row.status),
    }]
  })
  return { tour, days, matches }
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
      schedule: parseAcesSchedule(payload, tourLabel(input.league)),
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
