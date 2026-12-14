import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';
import { DomainError, debit, isUniqueViolation, sendError } from '../lib/money';
import { computeTrendingScore, TRENDING_SCORE_THRESHOLD } from '../lib/verificationScore';

const router = Router();

const PLATFORM_FEE  = 0.10;
const CREATOR_CUT   = 0.02; // kickback to winning participant
const BACKER_SHARE  = 0.88;

// Include shape reused across routes
const CHALLENGE_INCLUDE = {
  match: true,
  sender:   { select: { id: true, username: true, isVerified: true } },
  receiver: { select: { id: true, username: true, isVerified: true } },
  follows:  { select: { id: true, userId: true, supportedId: true, prediction: true, amount: true, result: true, payout: true } },
  likes:    { select: { userId: true } },
  comments: { include: { user: { select: { id: true, username: true, isVerified: true } } }, orderBy: { createdAt: 'asc' as const } },
};

function buildPublicChallenge(c: any, userId: string) {
  const myFollow = c.follows?.find((f: any) => f.userId === userId) ?? null;
  const followerPot = c.follows?.reduce((s: number, f: any) => s + f.amount, 0) ?? 0;
  const followerCount = c.follows?.length ?? 0;
  const breakdown = {
    [c.senderId]:   c.follows?.filter((f: any) => f.supportedId === c.senderId).reduce((s: number, f: any) => s + f.amount, 0) ?? 0,
    [c.receiverId]: c.follows?.filter((f: any) => f.supportedId === c.receiverId).reduce((s: number, f: any) => s + f.amount, 0) ?? 0,
  };
  return { ...c, myFollow, followerPot, followerCount, breakdown };
}

// GET /api/public-challenges — public feed, sorted by trending score then pot size
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const challenges = await prisma.challenge.findMany({
      where: { isPublic: true, status: { in: ['PENDING', 'ACCEPTED', 'RESOLVED'] } },
      include: CHALLENGE_INCLUDE,
      orderBy: [{ isTrending: 'desc' }, { followerPot: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    });

    // Enrich each challenge with its live trending score for display
    const enriched = await Promise.all(
      challenges.map(async (c) => {
        const trendingScore = await computeTrendingScore(c.id);
        return { ...buildPublicChallenge(c, req.userId as string), trendingScore };
      })
    );
    // Sort by trendingScore descending
    enriched.sort((a, b) => b.trendingScore - a.trendingScore);

    res.json(enriched);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/public-challenges/:id/visibility — verified user makes challenge public
router.patch('/:id/visibility', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { isPublic, minFollowerBet } = req.body as { isPublic: boolean; minFollowerBet?: number };

    const challenge = await prisma.challenge.findUnique({ where: { id: req.params.id as string } });
    if (!challenge) { res.status(404).json({ error: 'Challenge not found' }); return; }

    const isParticipant = challenge.senderId === req.userId || challenge.receiverId === req.userId;
    if (!isParticipant) { res.status(403).json({ error: 'Only participants can change visibility' }); return; }

    if (challenge.status === 'DECLINED' || challenge.status === 'CANCELLED') {
      res.status(400).json({ error: 'Cannot make a cancelled or declined challenge public' }); return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user?.isVerified && !user?.isAdmin) {
      res.status(403).json({ error: 'Only verified users can make challenges public' }); return;
    }

    const updated = await prisma.challenge.update({
      where: { id: req.params.id as string },
      data: {
        isPublic,
        minFollowerBet: minFollowerBet ?? challenge.minFollowerBet,
      },
      include: CHALLENGE_INCLUDE,
    });

    res.json(buildPublicChallenge(updated, req.userId as string));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/public-challenges/:id/back — back a side
router.post('/:id/back', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { supportedId, amount } = req.body as { supportedId: string; amount: number };

    const challenge = await prisma.challenge.findUnique({
      where: { id: req.params.id as string },
      include: { match: true },
    });
    if (!challenge) { res.status(404).json({ error: 'Challenge not found' }); return; }
    if (!challenge.isPublic) { res.status(400).json({ error: 'This challenge is not public' }); return; }
    if (challenge.status === 'RESOLVED' || challenge.status === 'CANCELLED' || challenge.status === 'DECLINED') {
      res.status(400).json({ error: 'Challenge is no longer open for backing' }); return;
    }

    const kickoffMins = (new Date(challenge.match.startTime).getTime() - Date.now()) / 60000;
    if (kickoffMins < 10) {
      res.status(400).json({ error: 'Backing locked — less than 10 minutes to kickoff' }); return;
    }

    if (supportedId !== challenge.senderId && supportedId !== challenge.receiverId) {
      res.status(400).json({ error: 'supportedId must be the sender or receiver of the challenge' }); return;
    }

    if (supportedId === req.userId) {
      res.status(400).json({ error: 'You cannot back yourself' }); return;
    }

    if (challenge.senderId === req.userId || challenge.receiverId === req.userId) {
      res.status(400).json({ error: 'Participants cannot back their own challenge' }); return;
    }

    const betAmount = typeof amount === 'number' && amount > 0 ? amount : challenge.minFollowerBet;
    if (betAmount < challenge.minFollowerBet) {
      res.status(400).json({ error: `Minimum bet is M ${challenge.minFollowerBet.toFixed(2)}` }); return;
    }

    const existing = await prisma.challengeFollow.findUnique({
      where: { challengeId_userId: { challengeId: challenge.id, userId: req.userId as string } },
    });
    if (existing) { res.status(409).json({ error: 'You have already backed this challenge' }); return; }

    // Determine prediction from supported participant
    const prediction = supportedId === challenge.senderId ? challenge.prediction : _oppositePrediction(challenge.prediction);

    const follow = await prisma.$transaction(async (tx) => {
      const stillOpen = await tx.challenge.count({ where: { id: challenge.id, status: { in: ['PENDING', 'ACCEPTED'] } } });
      if (!stillOpen) throw new DomainError(400, 'Challenge is no longer open for backing');
      await debit(tx, req.userId as string, betAmount, `Insufficient balance. You need M ${betAmount.toFixed(2)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'STAKE_LOCK', amount: -betAmount, challengeId: challenge.id, description: `Backed @${supportedId === challenge.senderId ? 'sender' : 'receiver'}` },
      });
      const f = await tx.challengeFollow.create({
        data: { challengeId: challenge.id, userId: req.userId as string, supportedId, prediction, amount: betAmount },
        include: { user: { select: { id: true, username: true } }, supported: { select: { id: true, username: true } } },
      });

      // Recompute pot + count + trending score
      const allFollows = await tx.challengeFollow.findMany({ where: { challengeId: challenge.id }, select: { amount: true } });
      const newPot   = allFollows.reduce((s, f) => s + f.amount, 0);
      const newCount = allFollows.length;
      await tx.challenge.update({
        where: { id: challenge.id },
        data: { followerPot: newPot, followerCount: newCount },
      });

      return f;
    });

    // Update trending score after transaction (needs committed data for accurate counts)
    const score = await computeTrendingScore(challenge.id);
    await prisma.challenge.update({
      where: { id: challenge.id },
      data: { isTrending: score >= TRENDING_SCORE_THRESHOLD },
    });

    res.status(201).json({ ...follow, trendingScore: score });
  } catch (err) {
    if (isUniqueViolation(err)) { res.status(409).json({ error: 'You have already backed this challenge' }); return; }
    sendError(res, err);
  }
});

// ─── Resolution helper — called by match poller ───────────────────────────────

export async function resolvePublicChallengeFollows(challengeId: string, winnerUserId: string): Promise<void> {
  // Only unsettled follows; settled ones carry a result and are skipped on re-runs.
  const follows = await prisma.challengeFollow.findMany({ where: { challengeId, result: null } });
  if (!follows.length) return;

  const challenge = await prisma.challenge.findUnique({ where: { id: challengeId } });
  if (!challenge) return;

  const winners    = follows.filter((f) => f.supportedId === winnerUserId);
  const totalPot   = follows.reduce((s, f) => s + f.amount, 0);
  const winnerStake = winners.reduce((s, f) => s + f.amount, 0);
  const platformFee = +(totalPot * PLATFORM_FEE).toFixed(2);
  const creatorCut  = +(totalPot * CREATOR_CUT).toFixed(2);
  const backerPool  = +(totalPot * BACKER_SHARE).toFixed(2);

  await prisma.$transaction(async (tx) => {
    // Atomic claim of exactly the follows read above; if any were settled concurrently, abort.
    const claimed = await tx.challengeFollow.updateMany({
      where: { id: { in: follows.map((f: { id: string }) => f.id) }, result: null },
      data: { result: 'PROCESSING' },
    });
    if (claimed.count !== follows.length) return;

    if (winners.length === 0) {
      // No backers on winning side — refund everyone
      for (const f of follows) {
        await tx.user.update({ where: { id: f.userId }, data: { winningsBalance: { increment: f.amount } } });
        await tx.challengeFollow.update({ where: { id: f.id }, data: { result: 'REFUNDED', payout: f.amount } });
        await tx.transaction.create({ data: { userId: f.userId, type: 'REFUND', amount: f.amount, challengeId, description: 'No backers on winning side refund' } });
      }
      return;
    }

    // Winning creator gets 2% kickback
    await tx.user.update({ where: { id: winnerUserId }, data: { winningsBalance: { increment: creatorCut } } });
    await tx.transaction.create({ data: { userId: winnerUserId, type: 'WINNING', amount: creatorCut, challengeId, description: `Creator kickback (2%) from public challenge` } });

    // Platform fee recorded against first winner
    await tx.transaction.create({ data: { userId: winners[0].userId, type: 'PLATFORM_FEE', amount: -platformFee, challengeId, description: 'Platform fee (10%)' } });

    // Winning backers split 88% proportionally
    for (const f of follows) {
      if (f.supportedId === winnerUserId) {
        const payout = +((f.amount / winnerStake) * backerPool).toFixed(2);
        await tx.user.update({ where: { id: f.userId }, data: { winningsBalance: { increment: payout } } });
        await tx.challengeFollow.update({ where: { id: f.id }, data: { result: 'WON', payout } });
        await tx.transaction.create({ data: { userId: f.userId, type: 'WINNING', amount: payout, challengeId, description: `Won backing @${winnerUserId}` } });
      } else {
        await tx.challengeFollow.update({ where: { id: f.id }, data: { result: 'LOST', payout: 0 } });
      }
    }
  });
}

function _oppositePrediction(pred: string): string {
  if (pred === 'HOME_WIN') return 'AWAY_WIN';
  if (pred === 'AWAY_WIN') return 'HOME_WIN';
  return 'DRAW';
}

export default router;
