import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { apiFootball, mapStatus, mapOutcome } from './matches';
import { DomainError, debit, sendError } from '../lib/money';
import { settleMatch } from '../lib/settlement';

const router = Router();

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

    if (!receiverId || !matchId || !prediction) {
      res.status(400).json({ error: 'receiverId, matchId, and prediction are required' });
      return;
    }

    const validPredictions = ['HOME_WIN', 'AWAY_WIN', 'DRAW'];
    if (!validPredictions.includes(prediction)) {
      res.status(400).json({ error: `prediction must be one of: ${validPredictions.join(', ')}` });
      return;
    }

    let match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      res.status(400).json({ error: 'Match not found' });
      return;
    }

    // Live status check: 1 API call to verify this specific fixture hasn't changed
    // Only for API-sourced matches (manual matches have no apiFootballId)
    if (match.apiFootballId) {
      try {
        const response = await apiFootball.get('/fixtures', { params: { id: match.apiFootballId } });
        const fixtures: any[] = response.data.response;
        if (fixtures?.length) {
          const liveStatus = mapStatus(fixtures[0].fixture.status.short);
          const liveOutcome = mapOutcome(fixtures[0].teams);
          if (liveStatus !== match.status) {
            match = await prisma.match.update({
              where: { id: matchId },
              data: { status: liveStatus, outcome: liveOutcome ?? undefined },
            });
          }
        }
      } catch (e) {
        // Non-fatal: if the API call fails, proceed with cached status
        console.warn('[challenge create] Live status check failed, using cached status:', e);
      }
    }

    if (!['SCHEDULED'].includes(match.status)) {
      const reason = match.status === 'LIVE' ? 'Match has already started'
        : match.status === 'FINISHED' ? 'Match has already ended'
        : 'Match is not available for challenges';
      res.status(400).json({ error: reason });
      return;
    }

    if (receiverId === req.userId) {
      res.status(400).json({ error: 'You cannot challenge yourself' });
      return;
    }
    const receiverExists = await prisma.user.findUnique({ where: { id: receiverId }, select: { id: true } });
    if (!receiverExists) {
      res.status(404).json({ error: 'Receiver not found' });
      return;
    }

    const wager = wagerAmount ?? 0;
    if (typeof wager !== 'number' || !Number.isFinite(wager) || wager < 0) {
      res.status(400).json({ error: 'wagerAmount must be a non-negative number' });
      return;
    }

    const challenge = await prisma.$transaction(async (tx) => {
      const newChallenge = await tx.challenge.create({
        data: {
          senderId: req.userId as string,
          receiverId,
          matchId,
          prediction,
          wagerAmount: wager,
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
          data: { userId: req.userId as string, type: 'STAKE_LOCK', amount: -wager, challengeId: newChallenge.id, description: `Wager locked` }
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

    if (!receiverId || !matchId || !prediction) {
      res.status(400).json({ error: 'receiverId, matchId, and prediction are required' });
      return;
    }

    let match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }

    // Live status check — 1 API call for API-sourced matches
    if (match.apiFootballId) {
      try {
        const response = await apiFootball.get('/fixtures', { params: { id: match.apiFootballId } });
        const fixtures: any[] = response.data.response;
        if (fixtures?.length) {
          const liveStatus = mapStatus(fixtures[0].fixture.status.short);
          const liveOutcome = mapOutcome(fixtures[0].teams);
          if (liveStatus !== match.status) {
            match = await prisma.match.update({
              where: { id: matchId },
              data: { status: liveStatus, outcome: liveOutcome ?? undefined },
            });
          }
        }
      } catch {
        // Non-fatal: proceed with cached status
      }
    }

    if (match.status !== 'SCHEDULED') {
      const reason = match.status === 'LIVE' ? 'Match has already started'
        : match.status === 'FINISHED' ? 'Match has already ended'
        : 'Match is not available for challenges';
      res.status(400).json({ error: reason });
      return;
    }

    const receiver = await prisma.user.findUnique({
      where: { id: receiverId },
      select: { id: true, username: true },
    });
    if (!receiver) { res.status(404).json({ error: 'Receiver not found' }); return; }

    const sender = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, username: true, winningsBalance: true },
    });
    const wager = wagerAmount || 0;
    if (wager > 0 && (!sender || sender.winningsBalance < wager)) {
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
      prediction,
      wagerAmount: wager,
      potentialWinnings: wager > 0 ? +(wager * 2 * 0.9).toFixed(2) : 0,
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
    if (action === 'ACCEPTED' && match && ['LIVE', 'FINISHED', 'CANCELLED'].includes(match.status)) {
      res.status(400).json({ error: 'Cannot accept — the match has already started or ended' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Atomic PENDING → ACCEPTED/DECLINED. A second concurrent request (double tap, retry)
      // finds count 0 and aborts, so the stake is locked or refunded exactly once.
      const claimed = await tx.challenge.updateMany({
        where: { id: id as string, status: 'PENDING', receiverId: req.userId as string },
        data: { status: action },
      });
      if (claimed.count !== 1) throw new DomainError(409, 'Challenge is no longer pending');

      if (challenge.wagerAmount > 0) {
        if (action === 'ACCEPTED') {
          await debit(tx, req.userId as string, challenge.wagerAmount, 'Insufficient balance to accept challenge');
          await tx.transaction.create({
            data: { userId: req.userId as string, type: 'STAKE_LOCK', amount: -challenge.wagerAmount, challengeId: challenge.id, description: `Wager locked` },
          });
        } else {
          await tx.user.update({ where: { id: challenge.senderId }, data: { winningsBalance: { increment: challenge.wagerAmount } } });
          await tx.transaction.create({
            data: { userId: challenge.senderId, type: 'REFUND', amount: challenge.wagerAmount, challengeId: challenge.id, description: `Refund: challenge declined` },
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
    // Re-run settlement for every finished match. settleMatch is idempotent, so this only
    // picks up challenges that are still ACCEPTED (e.g. after a crash mid-poll).
    const finishedMatches = await prisma.match.findMany({
      where: { status: 'FINISHED', outcome: { not: null } },
      select: { id: true, outcome: true },
    });

    let resolved = 0;
    for (const match of finishedMatches) {
      const s = await settleMatch(match.id, match.outcome as string);
      resolved += s.oneVsOne;
    }

    res.json({ message: `Resolved ${resolved} challenges` });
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
const SCORE_QUERY_COST = 0.55;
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
      await debit(tx, req.userId as string, SCORE_QUERY_COST, `Insufficient balance. Score query costs M ${SCORE_QUERY_COST.toFixed(2)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'SCORE_QUERY', amount: -SCORE_QUERY_COST, challengeId: challenge.id, description: `Live score query: ${challenge.match.homeTeam} vs ${challenge.match.awayTeam}` },
      });
    });

    const f = fixtures[0];
    res.json({
      homeTeam: f.teams.home.name,
      awayTeam: f.teams.away.name,
      homeScore: f.goals.home,
      awayScore: f.goals.away,
      status: f.fixture.status.long,
      elapsed: f.fixture.status.elapsed,
      cost: SCORE_QUERY_COST,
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
