import { peekCachedOddsSports, peekCachedScores } from './odds-api'
import { findMatchingScore, gameDisplayStatus, teamScoreValue, type GameDisplayStatus } from './odds-utils'
import { SPORTS, type OddsEvent, type ScoreEvent } from './types'

export interface TickerItem {
  id: string
  sportKey: string
  sportTitle: string
  awayTeam: string
  homeTeam: string
  awayScore?: string
  homeScore?: string
  status: GameDisplayStatus
  commenceTime: string
  cachedAt: number
}

const SPORT_TITLE = new Map<string, string>(SPORTS.map(sport => [sport.key, sport.title]))

function sportTitle(sportKey: string, fallback?: string): string {
  return SPORT_TITLE.get(sportKey) || fallback || sportKey
}

/** True when commence time falls on the same local calendar day as `now`. */
export function isLocalCalendarDay(commenceTime: string, now: number): boolean {
  const when = new Date(commenceTime)
  if (Number.isNaN(when.getTime())) return false
  const today = new Date(now)
  return when.getFullYear() === today.getFullYear()
    && when.getMonth() === today.getMonth()
    && when.getDate() === today.getDate()
}

function itemFromScore(score: ScoreEvent, cachedAt: number, now: number): TickerItem {
  return {
    id: score.id,
    sportKey: score.sport_key,
    sportTitle: sportTitle(score.sport_key, score.sport_title),
    awayTeam: score.away_team,
    homeTeam: score.home_team,
    awayScore: teamScoreValue(score.scores, score.away_team),
    homeScore: teamScoreValue(score.scores, score.home_team),
    status: gameDisplayStatus(score.commence_time, score, now),
    commenceTime: score.commence_time,
    cachedAt,
  }
}

function itemFromGame(game: OddsEvent, scores: ScoreEvent[] | undefined, cachedAt: number, now: number): TickerItem {
  const score = findMatchingScore(game, scores)
  return {
    id: game.id,
    sportKey: game.sport_key,
    sportTitle: sportTitle(game.sport_key, game.sport_title),
    awayTeam: game.away_team,
    homeTeam: game.home_team,
    awayScore: teamScoreValue(score?.scores, game.away_team, score?.away_team),
    homeScore: teamScoreValue(score?.scores, game.home_team, score?.home_team),
    status: gameDisplayStatus(game.commence_time, score, now),
    commenceTime: game.commence_time,
    cachedAt,
  }
}

/**
 * Cached scores and games whose commence time is on the current local calendar day.
 * Returns an empty list when no scores are cached or none of those games are today.
 * Does not call The Odds API or AcesAPI.
 */
export function readCachedTickerItems(now = Date.now()): TickerItem[] {
  const scoreSports = peekCachedScores().filter(snapshot => snapshot.scores.length > 0)
  if (scoreSports.length === 0) return []

  const scoresBySport = new Map(scoreSports.map(snapshot => [snapshot.sport, snapshot]))
  const oddsSports = peekCachedOddsSports()
  const items: TickerItem[] = []
  const seen = new Set<string>()

  const sports = Array.from(new Set([
    ...scoreSports.map(snapshot => snapshot.sport),
    ...oddsSports.map(snapshot => snapshot.sport),
  ])).sort((a, b) => {
    const aAt = Math.max(scoresBySport.get(a)?.timestamp ?? 0, oddsSports.find(s => s.sport === a)?.timestamp ?? 0)
    const bAt = Math.max(scoresBySport.get(b)?.timestamp ?? 0, oddsSports.find(s => s.sport === b)?.timestamp ?? 0)
    return bAt - aAt
  })

  for (const sport of sports) {
    const scoreSnap = scoresBySport.get(sport)
    const oddsSnap = oddsSports.find(snapshot => snapshot.sport === sport)
    const cachedAt = Math.max(scoreSnap?.timestamp ?? 0, oddsSnap?.timestamp ?? 0)
    const scores = scoreSnap?.scores

    if (oddsSnap) {
      for (const game of oddsSnap.events) {
        if (seen.has(game.id)) continue
        seen.add(game.id)
        items.push(itemFromGame(game, scores, cachedAt, now))
      }
    }

    if (scores) {
      for (const score of scores) {
        if (seen.has(score.id)) continue
        seen.add(score.id)
        items.push(itemFromScore(score, cachedAt, now))
      }
    }
  }

  return items
    .filter(item => isLocalCalendarDay(item.commenceTime, now))
    .sort((a, b) => {
      if (b.cachedAt !== a.cachedAt) return b.cachedAt - a.cachedAt
      return Date.parse(b.commenceTime) - Date.parse(a.commenceTime)
    })
}

export function tickerTeamLabel(name: string): string {
  return name.trim()
}

export function tickerScoreLabel(item: TickerItem): string | null {
  if (item.awayScore === undefined || item.homeScore === undefined) return null
  return `${item.awayScore}-${item.homeScore}`
}
