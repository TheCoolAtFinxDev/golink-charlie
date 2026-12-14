import axios from 'axios';

export const apiFootball = axios.create({
  baseURL: process.env.API_FOOTBALL_BASE_URL,
  headers: { 'x-apisports-key': process.env.API_FOOTBALL_KEY },
});

export type MatchStatus = 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'CANCELLED';
export type MatchOutcome = 'HOME_WIN' | 'AWAY_WIN' | 'DRAW';

export function mapStatus(short: string): MatchStatus {
  if (['1H', '2H', 'HT', 'ET', 'BT', 'P', 'LIVE', 'SUSP', 'INT'].includes(short)) return 'LIVE';
  if (['FT', 'AET', 'PEN'].includes(short)) return 'FINISHED';
  if (['CANC', 'ABD', 'AWD', 'WO'].includes(short)) return 'CANCELLED';
  return 'SCHEDULED';
}

type Teams = { home: { winner: boolean | null }; away: { winner: boolean | null } };
type Goals = { home: number | null; away: number | null } | undefined;

/**
 * Outcome from API-Football winner flags. When the match is finished but the flags are not
 * conclusive (API-Football can report `null` for both sides on a draw), fall back to the final
 * score. Penalty shoot-outs are decided by the winner flags, which are checked first.
 */
export function mapOutcome(teams: Teams, goals?: Goals, finished = false): MatchOutcome | null {
  if (teams.home.winner === true) return 'HOME_WIN';
  if (teams.away.winner === true) return 'AWAY_WIN';
  if (teams.home.winner === false && teams.away.winner === false) return 'DRAW';
  if (finished && goals && typeof goals.home === 'number' && typeof goals.away === 'number') {
    if (goals.home > goals.away) return 'HOME_WIN';
    if (goals.away > goals.home) return 'AWAY_WIN';
    return 'DRAW';
  }
  return null;
}

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

/**
 * Status, outcome and 90-minute score for one API-Football fixture.
 * Goal markets settle on regular time, so goals come from score.fulltime (the 90-minute score,
 * even for AET/PEN), falling back to `goals` only for a plain FT finish.
 */
export function readFixture(fixture: any): {
  status: MatchStatus; outcome: MatchOutcome | null; homeGoals: number | null; awayGoals: number | null;
} {
  const status = mapStatus(fixture.fixture.status.short);
  const outcome = mapOutcome(fixture.teams, fixture.goals, status === 'FINISHED');
  let homeGoals: number | null = null;
  let awayGoals: number | null = null;
  if (status === 'FINISHED') {
    const ft = fixture.score?.fulltime;
    if (isInt(ft?.home) && isInt(ft?.away)) { homeGoals = ft.home; awayGoals = ft.away; }
    else if (fixture.fixture.status.short === 'FT' && isInt(fixture.goals?.home) && isInt(fixture.goals?.away)) {
      homeGoals = fixture.goals.home; awayGoals = fixture.goals.away;
    }
  }
  return { status, outcome, homeGoals, awayGoals };
}
