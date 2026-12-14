import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { DomainError, debit, isUniqueViolation, sendError } from '../lib/money';

const router = Router();

const PLATFORM_FEE_RATE = 0.10;
const LOCK_MINUTES_BEFORE_KICKOFF = 10;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function minutesToKickoff(startTime: Date): number {
  return (new Date(startTime).getTime() - Date.now()) / 1000 / 60;
}

function isEntryLocked(startTime: Date): boolean {
  return minutesToKickoff(startTime) < LOCK_MINUTES_BEFORE_KICKOFF;
}

function buildResponse(gc: any, userId: string) {
  const totalPot = gc.entries.reduce((s: number, e: any) => s + e.amount, 0);
  const myEntry  = gc.entries.find((e: any) => e.userId === userId) ?? null;
  const breakdown = {
    HOME_WIN: gc.entries.filter((e: any) => e.prediction === 'HOME_WIN').reduce((s: number, e: any) => s + e.amount, 0),
    AWAY_WIN: gc.entries.filter((e: any) => e.prediction === 'AWAY_WIN').reduce((s: number, e: any) => s + e.amount, 0),
    DRAW:     gc.entries.filter((e: any) => e.prediction === 'DRAW').reduce((s: number, e: any) => s + e.amount, 0),
  };
  const locked = isEntryLocked(gc.match.startTime);
  return { ...gc, myEntry, entryCount: gc.entries.length, totalPot, breakdown, entryLocked: locked };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// POST /api/group-challenges — admin creates
router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { matchId, title, description, minEntryFee } = req.body as {
      matchId: string; title: string; description?: string; minEntryFee: number;
    };
    if (!matchId || !title || !minEntryFee || minEntryFee <= 0) {
      res.status(400).json({ error: 'matchId, title and minEntryFee are required' }); return;
    }
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }
    if (match.status !== 'SCHEDULED') { res.status(400).json({ error: 'Can only create group challenges for upcoming matches' }); return; }

    const gc = await prisma.groupChallenge.create({
      data: { matchId, title, description, minEntryFee, status: 'OPEN' },
      include: { match: true, entries: true },
    });
    res.status(201).json(gc);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/group-challenges — list with breakdown by amount
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { status } = req.query as { status?: string };
    const where = status ? { status } : { status: { in: ['OPEN', 'CLOSED', 'RESOLVED'] } };

    const gcs = await prisma.groupChallenge.findMany({
      where,
      include: {
        match: true,
        entries: { select: { id: true, userId: true, prediction: true, amount: true, result: true, payout: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(gcs.map((gc) => buildResponse(gc, req.userId as string)));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/group-challenges/:id — detail
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const gc = await prisma.groupChallenge.findUnique({
      where: { id: req.params.id as string },
      include: {
        match: true,
        entries: {
          include: { user: { select: { id: true, username: true } } },
          orderBy: { amount: 'desc' },
        },
      },
    });
    if (!gc) { res.status(404).json({ error: 'Group challenge not found' }); return; }
    res.json(buildResponse(gc, req.userId as string));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/group-challenges/:id/join — join with chosen amount (>= minEntryFee)
router.post('/:id/join', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { prediction, amount } = req.body as { prediction: string; amount: number };
    if (!['HOME_WIN', 'AWAY_WIN', 'DRAW'].includes(prediction)) {
      res.status(400).json({ error: 'prediction must be HOME_WIN, AWAY_WIN or DRAW' }); return;
    }

    const gc = await prisma.groupChallenge.findUnique({
      where: { id: req.params.id as string },
      include: { match: true },
    });
    if (!gc) { res.status(404).json({ error: 'Group challenge not found' }); return; }
    if (gc.status !== 'OPEN') { res.status(400).json({ error: 'This group challenge is no longer open' }); return; }
    if (isEntryLocked(gc.match.startTime)) {
      res.status(400).json({ error: `Entries locked — less than ${LOCK_MINUTES_BEFORE_KICKOFF} minutes to kickoff` }); return;
    }

    const entryAmount = typeof amount === 'number' && amount > 0 ? amount : gc.minEntryFee;
    if (entryAmount < gc.minEntryFee) {
      res.status(400).json({ error: `Minimum entry is M ${gc.minEntryFee.toFixed(2)}` }); return;
    }

    const existing = await prisma.groupChallengeEntry.findUnique({
      where: { groupChallengeId_userId: { groupChallengeId: gc.id, userId: req.userId as string } },
    });
    if (existing) { res.status(400).json({ error: 'You have already joined. Use the top-up endpoint to increase your entry.' }); return; }

    const entry = await prisma.$transaction(async (tx) => {
      const stillOpen = await tx.groupChallenge.count({ where: { id: gc.id, status: 'OPEN' } });
      if (!stillOpen) throw new DomainError(400, 'This group challenge is no longer open');
      await debit(tx, req.userId as string, entryAmount, `Insufficient balance. You need M ${entryAmount.toFixed(2)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'STAKE_LOCK', amount: -entryAmount, groupChallengeId: gc.id, description: `Entry: ${gc.title}` },
      });
      return tx.groupChallengeEntry.create({
        data: { groupChallengeId: gc.id, userId: req.userId as string, prediction, amount: entryAmount },
        include: { user: { select: { id: true, username: true } } },
      });
    });

    res.status(201).json(entry);
  } catch (err) {
    if (isUniqueViolation(err)) { res.status(409).json({ error: 'You have already joined this group challenge' }); return; }
    sendError(res, err);
  }
});

// POST /api/group-challenges/:id/topup — increase existing entry amount
router.post('/:id/topup', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { topUpAmount } = req.body as { topUpAmount: number };
    if (!topUpAmount || topUpAmount <= 0) {
      res.status(400).json({ error: 'topUpAmount must be greater than 0' }); return;
    }

    const gc = await prisma.groupChallenge.findUnique({
      where: { id: req.params.id as string },
      include: { match: true },
    });
    if (!gc) { res.status(404).json({ error: 'Group challenge not found' }); return; }
    if (gc.status !== 'OPEN') { res.status(400).json({ error: 'This group challenge is no longer open' }); return; }
    if (isEntryLocked(gc.match.startTime)) {
      res.status(400).json({ error: `Top-up locked — less than ${LOCK_MINUTES_BEFORE_KICKOFF} minutes to kickoff` }); return;
    }

    const entry = await prisma.groupChallengeEntry.findUnique({
      where: { groupChallengeId_userId: { groupChallengeId: gc.id, userId: req.userId as string } },
    });
    if (!entry) { res.status(404).json({ error: 'You have not joined this group challenge yet' }); return; }

    if (typeof topUpAmount !== 'number' || !Number.isFinite(topUpAmount)) {
      res.status(400).json({ error: 'topUpAmount must be a number' }); return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const stillOpen = await tx.groupChallenge.count({ where: { id: gc.id, status: 'OPEN' } });
      if (!stillOpen) throw new DomainError(400, 'This group challenge is no longer open');
      await debit(tx, req.userId as string, topUpAmount, `Insufficient balance. Top-up requires M ${topUpAmount.toFixed(2)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'STAKE_LOCK', amount: -topUpAmount, groupChallengeId: gc.id, description: `Top-up: ${gc.title}` },
      });
      return tx.groupChallengeEntry.update({
        where: { groupChallengeId_userId: { groupChallengeId: gc.id, userId: req.userId as string } },
        data: { amount: { increment: topUpAmount } },
        include: { user: { select: { id: true, username: true } } },
      });
    });

    res.json(updated);
  } catch (err) { sendError(res, err); }
});

// PATCH /api/group-challenges/:id — admin updates status
router.patch('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { status } = req.body as { status: string };
    if (!['OPEN', 'CLOSED', 'CANCELLED'].includes(status)) {
      res.status(400).json({ error: 'status must be OPEN, CLOSED or CANCELLED' }); return;
    }
    const gc = await prisma.groupChallenge.update({
      where: { id: req.params.id as string },
      data: { status },
      include: { match: true },
    });
    res.json(gc);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ─── Resolution (called by match poller) ─────────────────────────────────────

export async function resolveGroupChallenges(matchId: string, outcome: string): Promise<number> {
  const gcs = await prisma.groupChallenge.findMany({
    where: { matchId, status: { in: ['OPEN', 'CLOSED'] } },
    include: { entries: true },
  });

  let resolved = 0;
  for (const gc of gcs) {
    if (!gc.entries.length) {
      const r = await prisma.groupChallenge.updateMany({ where: { id: gc.id, status: { in: ['OPEN', 'CLOSED'] } }, data: { status: 'RESOLVED' } });
      if (r.count === 1) resolved++;
      continue;
    }

    const winners    = gc.entries.filter((e) => e.prediction === outcome);
    const totalPot   = gc.entries.reduce((s, e) => s + e.amount, 0);
    const fee        = +(totalPot * PLATFORM_FEE_RATE).toFixed(2);
    const prizePool  = +(totalPot - fee).toFixed(2);
    const winnerStake = winners.reduce((s, e) => s + e.amount, 0);

    const settled = await prisma.$transaction(async (tx) => {
      // Atomic claim — a concurrent or repeated call sees count 0 and pays nothing.
      const claimed = await tx.groupChallenge.updateMany({
        where: { id: gc.id, status: { in: ['OPEN', 'CLOSED'] } },
        data: { status: 'RESOLVED' },
      });
      if (claimed.count !== 1) return false;

      if (winners.length === 0) {
        // No correct prediction — everyone refunded
        for (const entry of gc.entries) {
          await tx.user.update({ where: { id: entry.userId }, data: { winningsBalance: { increment: entry.amount } } });
          await tx.groupChallengeEntry.update({ where: { id: entry.id }, data: { result: 'REFUNDED', payout: entry.amount } });
          await tx.transaction.create({
            data: { userId: entry.userId, type: 'REFUND', amount: entry.amount, groupChallengeId: gc.id, description: `Refund: ${gc.title}` },
          });
        }
      } else {
        // Platform fee transaction (from first winner for record-keeping)
        await tx.transaction.create({
          data: { userId: winners[0].userId, type: 'PLATFORM_FEE', amount: -fee, groupChallengeId: gc.id, description: `Platform fee (10%): ${gc.title}` },
        });

        for (const entry of gc.entries) {
          if (entry.prediction === outcome) {
            // Proportional payout: your share of winners' stake × prize pool
            const payout = +((entry.amount / winnerStake) * prizePool).toFixed(2);
            await tx.user.update({ where: { id: entry.userId }, data: { winningsBalance: { increment: payout } } });
            await tx.groupChallengeEntry.update({ where: { id: entry.id }, data: { result: 'WON', payout } });
            await tx.transaction.create({
              data: { userId: entry.userId, type: 'WINNING', amount: payout, groupChallengeId: gc.id, description: `Won: ${gc.title}` },
            });
          } else {
            await tx.groupChallengeEntry.update({ where: { id: entry.id }, data: { result: 'LOST', payout: 0 } });
          }
        }
      }
      return true;
    });
    if (settled) resolved++;
  }
  return resolved;
}

export default router;
