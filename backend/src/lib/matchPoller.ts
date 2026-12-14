import prisma from './prisma';
import { apiFootball, mapStatus, mapOutcome } from '../routes/matches';
import { settleMatch, expirePendingChallenges } from './settlement';

const POLL_INTERVAL_MS = 5 * 60 * 1000;

async function pollActiveMatches() {
  const now = new Date();

  // Matches past kickoff that have active individual challenges OR open group challenges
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
      const response = await apiFootball.get('/fixtures', {
        params: { id: match.apiFootballId },
      });

      const fixtures: any[] = response.data.response;
      if (!fixtures?.length) continue;

      const fixture = fixtures[0];
      const newStatus = mapStatus(fixture.fixture.status.short);
      const outcome = mapOutcome(fixture.teams);

      if (newStatus === match.status) continue;

      await prisma.match.update({
        where: { id: match.id },
        data: { status: newStatus, outcome: outcome ?? undefined },
      });

      console.log(`[poller] ${match.homeTeam} vs ${match.awayTeam}: ${match.status} → ${newStatus}`);

      // Any transition out of SCHEDULED closes acceptance. Handles LIVE and also the case where
      // the poller was down for the whole match and sees SCHEDULED → FINISHED directly.
      if (newStatus !== 'SCHEDULED') {
        const expired = await expirePendingChallenges(match.id, 'Expired: match kicked off');
        if (expired) console.log(`[poller] Cancelled ${expired} expired challenge(s)`);

        await prisma.groupChallenge.updateMany({
          where: { matchId: match.id, status: 'OPEN' },
          data: { status: 'CLOSED' },
        });
      }

      if (newStatus === 'FINISHED' && outcome) {
        const s = await settleMatch(match.id, outcome);
        console.log(`[poller] Settled: ${s.oneVsOne} 1v1, ${s.group} group, ${s.publicFollows} public`);
      }
      // TODO(step 3): CANCELLED/abandoned matches should refund ACCEPTED stakes.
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
