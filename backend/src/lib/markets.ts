/**
 * Betting markets.
 *   MATCH_RESULT      HOME_WIN | AWAY_WIN | DRAW — from Match.outcome (winner incl. extra time / penalties)
 *   BOTH_TEAMS_SCORE  YES | NO                  — from the 90-minute score
 *   OVER_UNDER_2_5    OVER | UNDER              — total goals after 90 minutes vs 2.5
 *
 * 1v1 challenges are always "sender vs the field": the sender wins only if their prediction
 * matches the market outcome. Group pools are 3-way for MATCH_RESULT and YES/NO-style 2-way
 * for the goal markets.
 */

export const MARKETS = {
  MATCH_RESULT: { options: ['HOME_WIN', 'AWAY_WIN', 'DRAW'], needsGoals: false, label: 'Match result' },
  BOTH_TEAMS_SCORE: { options: ['YES', 'NO'], needsGoals: true, label: 'Both teams to score' },
  OVER_UNDER_2_5: { options: ['OVER', 'UNDER'], needsGoals: true, label: 'Over/Under 2.5 goals' },
} as const;

export type Market = keyof typeof MARKETS;
export const MARKET_NAMES = Object.keys(MARKETS) as Market[];
export const GOAL_MARKETS = MARKET_NAMES.filter((m) => MARKETS[m].needsGoals);

export function isMarket(m: unknown): m is Market {
  return typeof m === 'string' && m in MARKETS;
}

export function isValidPrediction(market: string, prediction: unknown): boolean {
  return isMarket(market) && (MARKETS[market].options as readonly string[]).includes(prediction as string);
}

export interface MatchResultData {
  outcome: string | null;
  homeGoals: number | null;
  awayGoals: number | null;
}

/** Winning option for a market, or null if the match data needed to decide it is missing. */
export function marketOutcome(market: string, m: MatchResultData): string | null {
  const goals = typeof m.homeGoals === 'number' && typeof m.awayGoals === 'number';
  switch (market) {
    case 'MATCH_RESULT':
      return m.outcome;
    case 'BOTH_TEAMS_SCORE':
      return goals ? (m.homeGoals! > 0 && m.awayGoals! > 0 ? 'YES' : 'NO') : null;
    case 'OVER_UNDER_2_5':
      return goals ? (m.homeGoals! + m.awayGoals! > 2.5 ? 'OVER' : 'UNDER') : null;
    default:
      return null;
  }
}

/** What a backer of the receiver is effectively predicting (sender vs the field). */
export function receiverPrediction(market: string, senderPrediction: string): string {
  if (isMarket(market)) {
    const opts = MARKETS[market].options as readonly string[];
    if (opts.length === 2) return opts.find((o) => o !== senderPrediction) ?? `NOT_${senderPrediction}`;
  }
  return `NOT_${senderPrediction}`;
}

/** Outcome implied by a score (used when an admin enters goals without an explicit outcome). */
export function outcomeFromGoals(home: number, away: number): 'HOME_WIN' | 'AWAY_WIN' | 'DRAW' {
  return home > away ? 'HOME_WIN' : away > home ? 'AWAY_WIN' : 'DRAW';
}
