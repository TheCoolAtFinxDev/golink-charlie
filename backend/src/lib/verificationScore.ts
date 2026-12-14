import prisma from './prisma';

export const VERIFICATION_THRESHOLD = 200;

// Trending score — a challenge is trending when its score >= this threshold.
// Formula inspired by Twitter velocity model + Reddit log-decay:
//   backerCount  × 15  — breadth of reach
//   followerPot  × 0.3 — financial commitment signal
//   recentBackers× 25  — velocity: backers from the last 48 h count more than total
//   likes        × 3   — passive engagement
//   comments     × 2   — active engagement
//
// This is a continuous score, not a binary check — sorted by score in the feed
// so the hottest challenges surface naturally.
export const TRENDING_SCORE_THRESHOLD = 100;

export async function computeTrendingScore(challengeId: string): Promise<number> {
  const cutoff48h = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const [follows, recentFollows, likes, comments] = await Promise.all([
    prisma.challengeFollow.findMany({ where: { challengeId }, select: { amountCents: true } }),
    prisma.challengeFollow.count({ where: { challengeId, createdAt: { gte: cutoff48h } } }),
    prisma.challengeLike.count({ where: { challengeId } }),
    prisma.challengeComment.count({ where: { challengeId } }),
  ]);
  const backerCount = follows.length;
  const followerPot = follows.reduce((s, f) => s + f.amountCents, 0) / 100; // Maloti
  return (backerCount * 15) + (followerPot * 0.3) + (recentFollows * 25) + (likes * 3) + (comments * 2);
}

// Verification score for a user
// friends×5 + completedChallenges×10 + deposits×0.05 + likesReceived×2 + commentsReceived×1
export async function computeVerificationScore(userId: string): Promise<number> {
  const [friends, completed, deposits, likesReceived, commentsReceived] = await Promise.all([
    prisma.friendship.count({
      where: { OR: [{ requesterId: userId }, { addresseeId: userId }], status: 'ACCEPTED' },
    }),
    prisma.challenge.count({
      where: { OR: [{ senderId: userId }, { receiverId: userId }], status: 'RESOLVED' },
    }),
    prisma.transaction.aggregate({
      where: { userId, type: 'DEPOSIT', status: 'COMPLETED' },
      _sum: { amountCents: true },
    }),
    prisma.challengeLike.count({
      where: { challenge: { OR: [{ senderId: userId }, { receiverId: userId }] } },
    }),
    prisma.challengeComment.count({
      where: { challenge: { OR: [{ senderId: userId }, { receiverId: userId }] } },
    }),
  ]);

  return (
    friends              * 5  +
    completed            * 10 +
    ((deposits._sum.amountCents ?? 0) / 100) * 0.05 +
    likesReceived        * 2  +
    commentsReceived     * 1
  );
}

export function isEligibleForVerification(score: number): boolean {
  return score >= VERIFICATION_THRESHOLD;
}
