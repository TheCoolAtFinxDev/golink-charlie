import prisma from './prisma';
import { resolveMatchChallenges } from '../routes/matches';
import { resolveGroupChallenges } from '../routes/groupChallenges';
import { resolvePublicChallengeFollows } from '../routes/publicChallenges';

export interface SettlementSummary {
  oneVsOne: number;
  group: number;
  publicFollows: number;
}

/**
 * Single settlement entry point for a finished match. Used by the poller, manual result
 * entry and the admin "resolve" action, so every path settles 1v1, group and public-follower
 * stakes. Each underlying resolver claims rows atomically, so calling this twice is a no-op.
 */
export async function settleMatch(matchId: string, outcome: string): Promise<SettlementSummary> {
  const oneVsOne = await resolveMatchChallenges(matchId, outcome);
  const group = await resolveGroupChallenges(matchId, outcome);

  const publicChallenges = await prisma.challenge.findMany({
    where: { matchId, isPublic: true, status: 'RESOLVED', follows: { some: { result: null } } },
    select: { id: true, result: true, senderId: true, receiverId: true },
  });

  let publicFollows = 0;
  for (const pc of publicChallenges) {
    const winnerUserId =
      pc.result === 'SENDER_WON' ? pc.senderId : pc.result === 'RECEIVER_WON' ? pc.receiverId : null;
    // TODO(step 3): a draw currently leaves follower stakes unsettled — fix with the settlement engine rewrite.
    if (winnerUserId) {
      await resolvePublicChallengeFollows(pc.id, winnerUserId);
      publicFollows++;
    }
  }

  return { oneVsOne, group, publicFollows };
}

/**
 * Cancel every still-PENDING 1v1 challenge on a match and refund the sender.
 * Called once a match is no longer open for acceptance (LIVE, FINISHED or CANCELLED),
 * including when the poller missed the LIVE window entirely.
 */
export async function expirePendingChallenges(matchId: string, reason: string): Promise<number> {
  const pending = await prisma.challenge.findMany({ where: { matchId, status: 'PENDING' } });
  let expired = 0;
  for (const c of pending) {
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.challenge.updateMany({
        where: { id: c.id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      if (claimed.count !== 1) return false;
      if (c.wagerAmount > 0) {
        await tx.user.update({ where: { id: c.senderId }, data: { winningsBalance: { increment: c.wagerAmount } } });
        await tx.transaction.create({
          data: { userId: c.senderId, type: 'REFUND', amount: c.wagerAmount, challengeId: c.id, description: reason },
        });
      }
      return true;
    });
    if (done) expired++;
  }
  return expired;
}
