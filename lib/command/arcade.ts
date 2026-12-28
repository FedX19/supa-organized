import type { ActivityEvent, ArcadeData, ArcadeIssue, FundyTeamRow, Person } from './types'

/**
 * Everything the Arcade page shows, worked out from the shared payload: how far
 * new people get, what they play, whether teams fill up, and what broke.
 * Pure, so a test can hold it to account.
 */

export const GAME_LABEL: Record<string, string> = {
  infield: 'FundyBall infield', outfield: 'FundyBall outfield', hitting: 'FundyBall hitting', quiz: 'FundyBall rules quiz',
}
const FUNDY_PREFIX = 'Played '
export const fundyAction = (game: unknown) => FUNDY_PREFIX + (GAME_LABEL[String(game)] ?? 'FundyBall')

const QUIZ_BOOK: Record<string, string> = {
  hs: 'High school', ncaa: 'College', mlb: 'MLB', usssa: 'USSSA', pg: 'Perfect Game', usa: 'USA Softball',
}
/** "SS", "Baseball · College". Unknown books fall back to their own name. */
export function fundyDetail(game: unknown, detail: unknown): string | undefined {
  if (typeof detail !== 'string' || !detail) return undefined
  if (game !== 'quiz') return detail
  const [sport, book = ''] = detail.split(':')
  const name = QUIZ_BOOK[book] ?? (book.startsWith('ll') ? `Little League ${book.slice(3)}`.trim() : book)
  return [sport.charAt(0).toUpperCase() + sport.slice(1), name].filter(Boolean).join(' · ')
}

/** A FundyBall infield round can be saved in the old table and the new one. Keep the new one. */
export function dropDoubleRounds(events: ActivityEvent[]): ActivityEvent[] {
  const saved = new Map<string, number[]>()
  for (const e of events) {
    if (e.p && e.a === fundyAction('infield')) saved.set(e.p, [...(saved.get(e.p) ?? []), Date.parse(e.t)])
  }
  return events.filter((e) => e.a !== OLD_ROUND || !e.p || !(saved.get(e.p) ?? []).some((t) => Math.abs(t - Date.parse(e.t)) < 60_000))
}
export const OLD_ROUND = 'Played a Fundy Ball round'

const isGame = (e: ActivityEvent) => e.tool === 'arcade' || e.tool === 'fundy'
const isOpen = (e: ActivityEvent) => isGame(e) && e.a.startsWith('Opened ')
const isRound = (e: ActivityEvent) => isGame(e) && !e.a.startsWith('Opened ')

export interface ArcadeView {
  newAccounts: { signedUp: number; confirmed: number; opened: number; played: number }
  openedBy: number
  playedBy: number
  rounds: number
  games: { name: string; rounds: number; people: number; details: { name: string; rounds: number }[] }[]
  teams: (FundyTeamRow & { hidden: boolean })[]
  joined: number
  issues: ArcadeIssue[]
  signupFailures: number
}

export function buildArcade(
  input: { people: Person[]; events: ActivityEvent[]; arcade?: ArcadeData },
  range: { start: Date; end: Date; includeTeam: boolean }
): ArcadeView {
  const hidden = new Set(range.includeTeam ? [] : input.people.filter((p) => p.internal).map((p) => p.id))
  const from = range.start.getTime(), to = range.end.getTime()
  const inRange = (iso: string | null) => iso !== null && Date.parse(iso) >= from && Date.parse(iso) <= to
  const events = input.events.filter((e) => isGame(e) && inRange(e.t) && !(e.p && hidden.has(e.p)))
  const who = (list: ActivityEvent[]) => new Set(list.map((e) => e.p).filter((p): p is string => Boolean(p)))
  const rounds = events.filter(isRound)
  const played = who(rounds)
  // Someone who finished a round opened the game, whether or not the open was saved.
  const opened = new Set([...Array.from(who(events.filter(isOpen))), ...Array.from(played)])
  const fresh = input.people.filter((p) => inRange(p.signedUpAt) && !hidden.has(p.id))
  const confirmed = fresh.filter((p) => p.lastSignInAt !== null || opened.has(p.id))

  const byGame = new Map<string, ActivityEvent[]>()
  for (const e of rounds) {
    const name = e.a.replace(/^Played (a )?/, '').replace('Fundy Ball round', 'FundyBall (older version)')
    byGame.set(name, [...(byGame.get(name) ?? []), e])
  }
  const games = Array.from(byGame, ([name, list]) => {
    const details = new Map<string, number>()
    for (const e of list) if (e.d) details.set(e.d, (details.get(e.d) ?? 0) + 1)
    return {
      name, rounds: list.length, people: who(list).size,
      details: Array.from(details, ([d, n]) => ({ name: d, rounds: n })).sort((a, b) => b.rounds - a.rounds),
    }
  }).sort((a, b) => b.rounds - a.rounds)

  const teams = (input.arcade?.teams ?? []).map((t) => ({ ...t, hidden: hidden.has(t.coachId) })).filter((t) => !t.hidden)
  const issues = (input.arcade?.issues ?? []).filter((i) => Date.parse(i.lastSeenAt) >= from && Date.parse(i.firstSeenAt) <= to)
    .sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || b.count - a.count)
  return {
    newAccounts: {
      signedUp: fresh.length, confirmed: confirmed.length,
      opened: fresh.filter((p) => opened.has(p.id)).length, played: fresh.filter((p) => played.has(p.id)).length,
    },
    openedBy: opened.size, playedBy: played.size, rounds: rounds.length, games, teams,
    joined: teams.reduce((sum, t) => sum + t.members, 0),
    issues, signupFailures: issues.filter((i) => i.app === 'unitehq_web').reduce((sum, i) => sum + i.count, 0),
  }
}

export const isClosed = (issue: ArcadeIssue) => issue.status === 'fixed' || issue.status === 'wont_fix'

/** Where a problem happened, in plain words. */
export function issuePlace(issue: ArcadeIssue): string {
  if (issue.app === 'unitehq_web') return 'Sign-up'
  const app = issue.app === 'md_capture' ? 'MD Capture' : issue.app === 'unitehq_ios' ? 'UniteHQ' : 'MD Arcade'
  if (issue.build === 'web') return issue.activity === 'fundyball' ? 'FundyBall website' : 'Arcade website'
  return issue.build ? `${app} app, build ${issue.build}` : `${app} app`
}
