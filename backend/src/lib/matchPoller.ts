import prisma from './prisma';
import { apiFootball, readFixture } from './apiFootball';
import { settleMatch, voidMatch, expirePendingChallenges, reconcileClosedMatches } from './settlement';

const POLL_INTERVAL_MS = 5 * 60 * 1000;

/** Apply one fixture update to a match and run whatever money movement the transition requires. */
export async function applyFixtureUpdate(matchId: string, fixture: any): Promise<void> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return;

  let { status, outcome, homeGoals, awayGoals } = readFixture(fixture);

  // Never record FINISHED without an outcome: the match would leave the poll set and its stakes
  // could never settle. Keep it LIVE and try again next cycle.
  if (status === 'FINISHED' && !outcome) {
    console.warn(`[poller] ${match.homeTeam} vs ${match.awayTeam}: FINISHED without an outcome — retrying later`);
    status = 'LIVE';
  }
  if (status === match.status) return;

  await prisma.match.update({
    where: { id: match.id },
    data: status === 'FINISHED' ? { status, outcome, homeGoals, awayGoals } : { status },
  });
  console.log(`[poller] ${match.homeTeam} vs ${match.awayTeam}: ${match.status} → ${status}`);

  if (status === 'CANCELLED') {
    const v = await voidMatch(match.id, 'Refund: match cancelled or abandoned');
    console.log(`[poller] Voided: ${v.expired} pending, ${v.oneVsOne} 1v1, ${v.group} group`);
    return;
  }

  // Any transition out of SCHEDULED closes acceptance — also when the poller missed LIVE entirely.
  if (status !== 'SCHEDULED') {
    const expired = await expirePendingChallenges(match.id, 'Expired: match kicked off');
    if (expired) console.log(`[poller] Cancelled ${expired} expired challenge(s)`);
    await prisma.groupChallenge.updateMany({ where: { matchId: match.id, status: 'OPEN' }, data: { status: 'CLOSED' } });
  }

  if (status === 'FINISHED' && outcome) {
    const s = await settleMatch(match.id);
    console.log(`[poller] Settled: ${s.oneVsOne} 1v1, ${s.group} group, ${s.publicFollows} public`);
  }
}

export async function pollActiveMatches(now = new Date()): Promise<void> {
  // Recovery first: anything already FINISHED/CANCELLED that still holds stakes.
  try {
    const r = await reconcileClosedMatches();
    if (r.settled || r.voided) console.log(`[poller] Recovery: settled ${r.settled}, voided ${r.voided} match(es)`);
  } catch (err) {
    console.error('[poller] Recovery sweep failed:', err);
  }

  const watchedMatches = await prisma.match.findMany({
    where: {
      status: { in: ['SCHEDULED', 'LIVE'] },
      startTime: { lte: now },
      NOT: [{ apiFootballId: null }],
      OR: [
        { challenges: { some: { status: { in: ['PENDING', 'ACCEPTED'] } } } },
        { groupChallenges: { some: { status: { in: ['OPEN', 'CLOSED'] } } } },
      ],
    },
  });
  if (!watchedMatches.length) return;
  console.log(`[poller] Checking ${watchedMatches.length} match(es)`);

  for (const match of watchedMatches) {
    try {
      const response = await apiFootball.get('/fixtures', { params: { id: match.apiFootballId } });
      const fixtures: any[] = response.data.response;
      if (!fixtures?.length) continue;
      await applyFixtureUpdate(match.id, fixtures[0]);
    } catch (err) {
      console.error(`[poller] Error checking match ${match.id}:`, err);
    }
  }
}

export function startMatchPoller() {
  setTimeout(pollActiveMatches, 10_000);
  setInterval(pollActiveMatches, POLL_INTERVAL_MS);
  console.log(`[poller] Started — checking every ${POLL_INTERVAL_MS / 60_000} minutes`);
}
