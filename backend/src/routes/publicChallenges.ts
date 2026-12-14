import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';
import { DomainError, debit, isUniqueViolation, sendError, parseMoney, fmt } from '../lib/money';
import { receiverPrediction } from '../lib/markets';
import { computeTrendingScore, TRENDING_SCORE_THRESHOLD, computeVerificationScore, isEligibleForVerification, VERIFICATION_THRESHOLD } from '../lib/verificationScore';

const router = Router();

// Fee split for backers (10% platform / 2% creator / 88% winning backers) lives in src/lib/settlement.ts.

// Include shape reused across routes
const CHALLENGE_INCLUDE = {
  match: true,
  sender:   { select: { id: true, username: true, isVerified: true } },
  receiver: { select: { id: true, username: true, isVerified: true } },
  follows:  { select: { id: true, userId: true, supportedId: true, prediction: true, amountCents: true, result: true, payoutCents: true } },
  likes:    { select: { userId: true } },
  comments: { include: { user: { select: { id: true, username: true, isVerified: true } } }, orderBy: { createdAt: 'asc' as const } },
};

function buildPublicChallenge(c: any, userId: string) {
  const myFollow = c.follows?.find((f: any) => f.userId === userId) ?? null;
  const followerPotCents = c.follows?.reduce((s: number, f: any) => s + f.amountCents, 0) ?? 0;
  const followerCount = c.follows?.length ?? 0;
  const breakdown = {
    [c.senderId]:   (c.follows?.filter((f: any) => f.supportedId === c.senderId).reduce((s: number, f: any) => s + f.amountCents, 0) ?? 0) / 100,
    [c.receiverId]: (c.follows?.filter((f: any) => f.supportedId === c.receiverId).reduce((s: number, f: any) => s + f.amountCents, 0) ?? 0) / 100,
  };
  return { ...c, myFollow, followerPotCents, followerCount, breakdown };
}

// GET /api/public-challenges — public feed, sorted by trending score then pot size
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const challenges = await prisma.challenge.findMany({
      where: { isPublic: true, status: { in: ['PENDING', 'ACCEPTED', 'RESOLVED'] } },
      include: CHALLENGE_INCLUDE,
      orderBy: [{ isTrending: 'desc' }, { followerPotCents: 'desc' }, { createdAt: 'desc' }],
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

    const minFollowerBetCents = minFollowerBet === undefined ? undefined : parseMoney(minFollowerBet);
    if (minFollowerBetCents === null) {
      res.status(400).json({ error: 'minFollowerBet must be positive with at most 2 decimals' }); return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user?.isAdmin) {
      if (!user?.isVerified) {
        res.status(403).json({ error: 'Only verified users can make challenges public' }); return;
      }
      const score = await computeVerificationScore(req.userId as string);
      if (!isEligibleForVerification(score)) {
        res.status(403).json({ error: `Public challenges unlock at an engagement score of ${VERIFICATION_THRESHOLD} (yours: ${Math.round(score)})` }); return;
      }
    }

    const updated = await prisma.challenge.update({
      where: { id: req.params.id as string },
      data: {
        isPublic,
        minFollowerBetCents: minFollowerBetCents ?? challenge.minFollowerBetCents,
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

    const betAmount = amount === undefined || amount === null ? challenge.minFollowerBetCents : parseMoney(amount); // cents
    if (betAmount === null) { res.status(400).json({ error: 'amount must be positive with at most 2 decimals' }); return; }
    if (betAmount < challenge.minFollowerBetCents) {
      res.status(400).json({ error: `Minimum bet is ${fmt(challenge.minFollowerBetCents)}` }); return;
    }

    const existing = await prisma.challengeFollow.findUnique({
      where: { challengeId_userId: { challengeId: challenge.id, userId: req.userId as string } },
    });
    if (existing) { res.status(409).json({ error: 'You have already backed this challenge' }); return; }

    // Sender vs the field: backing the receiver means "anything but the sender's prediction".
    const prediction = supportedId === challenge.senderId ? challenge.prediction : receiverPrediction(challenge.market, challenge.prediction);

    const follow = await prisma.$transaction(async (tx) => {
      const stillOpen = await tx.challenge.count({ where: { id: challenge.id, status: { in: ['PENDING', 'ACCEPTED'] } } });
      if (!stillOpen) throw new DomainError(400, 'Challenge is no longer open for backing');
      await debit(tx, req.userId as string, betAmount, `Insufficient balance. You need ${fmt(betAmount)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'STAKE_LOCK', amountCents: -betAmount, challengeId: challenge.id, description: `Backed @${supportedId === challenge.senderId ? 'sender' : 'receiver'}` },
      });
      const f = await tx.challengeFollow.create({
        data: { challengeId: challenge.id, userId: req.userId as string, supportedId, prediction, amountCents: betAmount },
        include: { user: { select: { id: true, username: true } }, supported: { select: { id: true, username: true } } },
      });

      // Recompute pot + count + trending score
      const allFollows = await tx.challengeFollow.findMany({ where: { challengeId: challenge.id }, select: { amountCents: true } });
      const newPot   = allFollows.reduce((s, f) => s + f.amountCents, 0);
      const newCount = allFollows.length;
      await tx.challenge.update({
        where: { id: challenge.id },
        data: { followerPotCents: newPot, followerCount: newCount },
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

// Resolution lives in src/lib/settlement.ts (settled together with the 1v1 challenge).

export default router;
