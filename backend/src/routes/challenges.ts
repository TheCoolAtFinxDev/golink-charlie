import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { apiFootball } from '../lib/apiFootball';
import { DomainError, debit, sendError, parseMoney, fmt } from '../lib/money';
import { reconcileClosedMatches, declineChallengeTx, hasKickedOff, creditPlatform, PLATFORM_USER_ID } from '../lib/settlement';
import { applyFixtureUpdate } from '../lib/matchPoller';
import { isMarket, isValidPrediction, MARKETS } from '../lib/markets';

const router = Router();

/**
 * Refresh one API-sourced match from API-Football (1 call) through the same transition logic
 * the poller uses, so a status change here also expires/settles/voids correctly.
 * Non-fatal: on API failure the cached row is returned.
 */
async function refreshMatch(matchId: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match?.apiFootballId) return match;
  try {
    const response = await apiFootball.get('/fixtures', { params: { id: match.apiFootballId } });
    const fixtures: any[] = response.data.response;
    if (fixtures?.length) await applyFixtureUpdate(match.id, fixtures[0]);
  } catch (e) {
    console.warn('[challenge] Live status check failed, using cached status:', (e as Error).message);
  }
  return prisma.match.findUnique({ where: { id: matchId } });
}

/** Why a match can't take new 1v1 action, or null if it can. Kickoff time is authoritative. */
function closedReason(match: { status: string; startTime: Date }): string | null {
  if (match.status === 'LIVE' || (match.status === 'SCHEDULED' && hasKickedOff(match.startTime))) return 'Match has already started';
  if (match.status === 'FINISHED') return 'Match has already ended';
  if (match.status !== 'SCHEDULED') return 'Match is not available for challenges';
  return null;
}

/**
 * @openapi
 * /api/challenges:
 *   post:
 *     summary: Create a new peer-to-peer match challenge
 *     tags: [Challenges]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - receiverId
 *               - matchId
 *               - prediction
 *               - wagerAmount
 *             properties:
 *               receiverId:
 *                 type: string
 *               matchId:
 *                 type: string
 *               prediction:
 *                 type: string
 *                 enum: [HOME_WIN, AWAY_WIN, DRAW]
 *               wagerAmount:
 *                 type: number
 *                 minimum: 0
 *     responses:
 *       201:
 *         description: Challenge created successfully
 *       400:
 *         description: Invalid parameters or insufficient balance
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
router.post('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { receiverId, matchId, prediction, wagerAmount } = req.body;
    const market = req.body.market ?? 'MATCH_RESULT';

    if (!receiverId || !matchId || !prediction) {
      res.status(400).json({ error: 'receiverId, matchId, and prediction are required' });
      return;
    }
    if (!isMarket(market)) {
      res.status(400).json({ error: `market must be one of: ${Object.keys(MARKETS).join(', ')}` });
      return;
    }
    if (!isValidPrediction(market, prediction)) {
      res.status(400).json({ error: `prediction for ${market} must be one of: ${MARKETS[market].options.join(', ')}` });
      return;
    }

    const match = await refreshMatch(matchId);
    if (!match) {
      res.status(400).json({ error: 'Match not found' });
      return;
    }
    const closed = closedReason(match);
    if (closed) {
      res.status(400).json({ error: closed });
      return;
    }

    if (receiverId === req.userId || receiverId === PLATFORM_USER_ID) {
      res.status(400).json({ error: 'You cannot challenge yourself' });
      return;
    }
    const receiverExists = await prisma.user.findUnique({ where: { id: receiverId }, select: { id: true } });
    if (!receiverExists) {
      res.status(404).json({ error: 'Receiver not found' });
      return;
    }

    const wager = parseMoney(wagerAmount ?? 0, { allowZero: true }); // cents
    if (wager === null) {
      res.status(400).json({ error: 'wagerAmount must be a non-negative amount with at most 2 decimals' });
      return;
    }

    const challenge = await prisma.$transaction(async (tx) => {
      const newChallenge = await tx.challenge.create({
        data: {
          senderId: req.userId as string,
          receiverId,
          matchId,
          market,
          prediction,
          wagerAmountCents: wager,
        },
        include: {
          match: true,
          sender: { select: { id: true, username: true } },
          receiver: { select: { id: true, username: true } },
        },
      });

      if (wager > 0) {
        await debit(tx, req.userId as string, wager, 'Insufficient balance to place wager');
        await tx.transaction.create({
          data: { userId: req.userId as string, type: 'STAKE_LOCK', amountCents: -wager, challengeId: newChallenge.id, description: `Wager locked` }
        });
      }

      return newChallenge;
    });

    res.status(201).json(challenge);
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/challenges/preview — live status check without creating the challenge
// Returns verified match data + challenge summary for the user to confirm
router.post('/preview', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { receiverId, matchId, prediction, wagerAmount } = req.body;
    const market = req.body.market ?? 'MATCH_RESULT';

    if (!receiverId || !matchId || !prediction) {
      res.status(400).json({ error: 'receiverId, matchId, and prediction are required' });
      return;
    }
    if (!isMarket(market) || !isValidPrediction(market, prediction)) {
      res.status(400).json({ error: 'Invalid market or prediction' });
      return;
    }

    const match = await refreshMatch(matchId);
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }
    const closed = closedReason(match);
    if (closed) { res.status(400).json({ error: closed }); return; }

    const receiver = await prisma.user.findUnique({
      where: { id: receiverId },
      select: { id: true, username: true },
    });
    if (!receiver) { res.status(404).json({ error: 'Receiver not found' }); return; }

    const sender = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, username: true, winningsBalanceCents: true },
    });
    const wager = parseMoney(wagerAmount ?? 0, { allowZero: true });
    if (wager === null) { res.status(400).json({ error: 'wagerAmount must be a non-negative amount with at most 2 decimals' }); return; }
    if (wager > 0 && (!sender || sender.winningsBalanceCents < wager)) {
      res.status(400).json({ error: 'Insufficient balance to place wager' });
      return;
    }

    res.json({
      match: {
        id: match.id,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        startTime: match.startTime,
        status: match.status,
      },
      sender: { id: sender?.id, username: sender?.username },
      receiver,
      market,
      prediction,
      wagerAmountCents: wager,
      potentialWinningsCents: wager * 2 - Math.round(wager * 2 * 0.1),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/challenges - Get all challenges for the current user (sent + received)
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const challenges = await prisma.challenge.findMany({
      where: {
        OR: [{ senderId: req.userId }, { receiverId: req.userId }],
      },
      include: {
        match: true,
        sender: { select: { id: true, username: true } },
        receiver: { select: { id: true, username: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(challenges);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/challenges/:id/respond - Accept or decline a challenge
router.patch('/:id/respond', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { action } = req.body; // 'ACCEPTED' | 'DECLINED'

    if (!['ACCEPTED', 'DECLINED'].includes(action)) {
      res.status(400).json({ error: 'action must be ACCEPTED or DECLINED' });
      return;
    }

    const challenge = await prisma.challenge.findUnique({ where: { id: id as string } });

    if (!challenge || challenge.receiverId !== req.userId) {
      res.status(404).json({ error: 'Challenge not found' });
      return;
    }

    if (challenge.status !== 'PENDING') {
      res.status(400).json({ error: 'Challenge is no longer pending' });
      return;
    }

    // Reject acceptance if the match has already started or finished
    const match = await prisma.match.findUnique({ where: { id: challenge.matchId } });
    if (action === 'ACCEPTED' && (!match || closedReason(match))) {
      res.status(400).json({ error: 'Cannot accept — the match has already started or ended' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (action === 'DECLINED') {
        // Refunds the sender and any public backers.
        await declineChallengeTx(tx, id as string, req.userId as string);
      } else {
        // Atomic PENDING → ACCEPTED. A second concurrent request (double tap, retry)
        // finds count 0 and aborts, so the stake is locked exactly once.
        const claimed = await tx.challenge.updateMany({
          where: { id: id as string, status: 'PENDING', receiverId: req.userId as string },
          data: { status: 'ACCEPTED' },
        });
        if (claimed.count !== 1) throw new DomainError(409, 'Challenge is no longer pending');
        if (challenge.wagerAmountCents > 0) {
          await debit(tx, req.userId as string, challenge.wagerAmountCents, 'Insufficient balance to accept challenge');
          await tx.transaction.create({
            data: { userId: req.userId as string, type: 'STAKE_LOCK', amountCents: -challenge.wagerAmountCents, challengeId: challenge.id, description: `Wager locked` },
          });
        }
      }
      return tx.challenge.findUnique({ where: { id: id as string } });
    });

    res.json(updated);
  } catch (err) {
    sendError(res, err);
  }
});

/**
 * @openapi
 * /api/challenges/resolve:
 *   post:
 *     summary: Resolve all accepted challenges for finished matches (Admin tool)
 *     tags: [Challenges]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Resolution process completed
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
router.post('/resolve', authenticate, requireAdmin, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    // Recovery sweep: settles FINISHED matches and voids CANCELLED ones that still hold stakes
    // (e.g. after a crash mid-settlement). Idempotent.
    const before = await prisma.challenge.count({ where: { status: 'ACCEPTED' } });
    const r = await reconcileClosedMatches();
    const resolved = before - await prisma.challenge.count({ where: { status: 'ACCEPTED' } });

    res.json({ message: `Resolved ${resolved} challenges`, matchesSettled: r.settled, matchesVoided: r.voided });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/challenges/:id — single challenge with full details
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const challenge = await prisma.challenge.findUnique({
      where: { id: req.params.id as string },
      include: {
        match: true,
        sender: { select: { id: true, username: true } },
        receiver: { select: { id: true, username: true } },
        comments: {
          include: { user: { select: { id: true, username: true } } },
          orderBy: { createdAt: 'asc' },
        },
        likes: { select: { userId: true, user: { select: { username: true } } } },
      },
    });
    if (!challenge) { res.status(404).json({ error: 'Challenge not found' }); return; }
    const isMember = challenge.senderId === req.userId || challenge.receiverId === req.userId;
    if (!isMember) { res.status(403).json({ error: 'Forbidden' }); return; }
    res.json(challenge);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/challenges/:id/query-score — live score query, charges 55 cents
const SCORE_QUERY_COST_CENTS = 55;
router.post('/:id/query-score', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const challenge = await prisma.challenge.findUnique({
      where: { id: req.params.id as string },
      include: { match: true },
    });
    if (!challenge) { res.status(404).json({ error: 'Challenge not found' }); return; }
    const isMember = challenge.senderId === req.userId || challenge.receiverId === req.userId;
    if (!isMember) { res.status(403).json({ error: 'Forbidden' }); return; }

    if (!challenge.match.apiFootballId) {
      res.status(400).json({ error: 'Live scores are not available for this match' });
      return;
    }

    // Fetch first; the user is only charged when a score is actually delivered.
    const response = await apiFootball.get('/fixtures', { params: { id: challenge.match.apiFootballId } });
    const fixtures: any[] = response.data.response;
    if (!fixtures?.length) {
      res.json({ score: null, status: challenge.match.status, message: 'No live data available', cost: 0 });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await debit(tx, req.userId as string, SCORE_QUERY_COST_CENTS, `Insufficient balance. Score query costs ${fmt(SCORE_QUERY_COST_CENTS)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'SCORE_QUERY', amountCents: -SCORE_QUERY_COST_CENTS, challengeId: challenge.id, description: `Live score query: ${challenge.match.homeTeam} vs ${challenge.match.awayTeam}` },
      });
      await creditPlatform(tx, SCORE_QUERY_COST_CENTS, 'SCORE_QUERY', { challengeId: challenge.id }, 'Live score query revenue');
    });

    const f = fixtures[0];
    res.json({
      homeTeam: f.teams.home.name,
      awayTeam: f.teams.away.name,
      homeScore: f.goals.home,
      awayScore: f.goals.away,
      status: f.fixture.status.long,
      elapsed: f.fixture.status.elapsed,
      costCents: SCORE_QUERY_COST_CENTS,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/challenges/:id/comments
router.post('/:id/comments', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { content } = req.body as { content: string };
    if (!content?.trim()) { res.status(400).json({ error: 'Comment cannot be empty' }); return; }
    const challenge = await prisma.challenge.findUnique({ where: { id: req.params.id as string } });
    if (!challenge) { res.status(404).json({ error: 'Challenge not found' }); return; }
    const isMember = challenge.senderId === req.userId || challenge.receiverId === req.userId;
    if (!isMember) { res.status(403).json({ error: 'Forbidden' }); return; }
    const comment = await prisma.challengeComment.create({
      data: { challengeId: req.params.id as string, userId: req.userId as string, content: content.trim() },
      include: { user: { select: { id: true, username: true } } },
    });
    res.status(201).json(comment);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/challenges/:id/like — toggle like
router.post('/:id/like', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const challengeId = req.params.id as string;
    const userId = req.userId as string;
    const existing = await prisma.challengeLike.findUnique({ where: { challengeId_userId: { challengeId, userId } } });
    if (existing) {
      await prisma.challengeLike.delete({ where: { challengeId_userId: { challengeId, userId } } });
      res.json({ liked: false });
    } else {
      await prisma.challengeLike.create({ data: { challengeId, userId } });
      res.json({ liked: true });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
