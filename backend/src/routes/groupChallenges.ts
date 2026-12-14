import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { DomainError, debit, isUniqueViolation, sendError, parseMoney, fmt } from '../lib/money';
import { cancelGroupChallenge } from '../lib/settlement';
import { isMarket, isValidPrediction, MARKETS } from '../lib/markets';

const router = Router();

const LOCK_MINUTES_BEFORE_KICKOFF = 10;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function minutesToKickoff(startTime: Date): number {
  return (new Date(startTime).getTime() - Date.now()) / 1000 / 60;
}

function isEntryLocked(startTime: Date): boolean {
  return minutesToKickoff(startTime) < LOCK_MINUTES_BEFORE_KICKOFF;
}

function buildResponse(gc: any, userId: string) {
  const totalPotCents = gc.entries.reduce((s: number, e: any) => s + e.amountCents, 0);
  const myEntry  = gc.entries.find((e: any) => e.userId === userId) ?? null;
  // Stake per option (Maloti), keyed by the pool's market options (3-way or YES/NO-style 2-way).
  const market: string = gc.market;
  const options: readonly string[] = isMarket(market) ? MARKETS[market].options : MARKETS.MATCH_RESULT.options;
  const breakdown = Object.fromEntries(options.map((o) => [
    o, gc.entries.filter((e: any) => e.prediction === o).reduce((s: number, e: any) => s + e.amountCents, 0) / 100,
  ]));
  const locked = isEntryLocked(gc.match.startTime);
  return { ...gc, options, myEntry, entryCount: gc.entries.length, totalPotCents, breakdown, entryLocked: locked };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// POST /api/group-challenges — admin creates
router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { matchId, title, description, minEntryFee } = req.body as {
      matchId: string; title: string; description?: string; minEntryFee: number;
    };
    const market = (req.body as any).market ?? 'MATCH_RESULT';
    if (!isMarket(market)) {
      res.status(400).json({ error: `market must be one of: ${Object.keys(MARKETS).join(', ')}` }); return;
    }
    const minEntryFeeCents = parseMoney(minEntryFee);
    if (!matchId || !title || minEntryFeeCents === null) {
      res.status(400).json({ error: 'matchId, title and a positive minEntryFee are required' }); return;
    }
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }
    if (match.status !== 'SCHEDULED') { res.status(400).json({ error: 'Can only create group challenges for upcoming matches' }); return; }

    const gc = await prisma.groupChallenge.create({
      data: { matchId, title, description, market, minEntryFeeCents, status: 'OPEN' },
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
        entries: { select: { id: true, userId: true, prediction: true, amountCents: true, result: true, payoutCents: true } },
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
          orderBy: { amountCents: 'desc' },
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

    const gc = await prisma.groupChallenge.findUnique({
      where: { id: req.params.id as string },
      include: { match: true },
    });
    if (!gc) { res.status(404).json({ error: 'Group challenge not found' }); return; }
    if (!isValidPrediction(gc.market, prediction)) {
      const opts = isMarket(gc.market) ? MARKETS[gc.market].options.join(', ') : '';
      res.status(400).json({ error: `prediction must be one of: ${opts}` }); return;
    }
    if (gc.status !== 'OPEN') { res.status(400).json({ error: 'This group challenge is no longer open' }); return; }
    if (isEntryLocked(gc.match.startTime)) {
      res.status(400).json({ error: `Entries locked — less than ${LOCK_MINUTES_BEFORE_KICKOFF} minutes to kickoff` }); return;
    }

    const entryAmount = amount === undefined || amount === null ? gc.minEntryFeeCents : parseMoney(amount); // cents
    if (entryAmount === null) { res.status(400).json({ error: 'amount must be positive with at most 2 decimals' }); return; }
    if (entryAmount < gc.minEntryFeeCents) {
      res.status(400).json({ error: `Minimum entry is ${fmt(gc.minEntryFeeCents)}` }); return;
    }

    const existing = await prisma.groupChallengeEntry.findUnique({
      where: { groupChallengeId_userId: { groupChallengeId: gc.id, userId: req.userId as string } },
    });
    if (existing) { res.status(400).json({ error: 'You have already joined. Use the top-up endpoint to increase your entry.' }); return; }

    const entry = await prisma.$transaction(async (tx) => {
      const stillOpen = await tx.groupChallenge.count({ where: { id: gc.id, status: 'OPEN' } });
      if (!stillOpen) throw new DomainError(400, 'This group challenge is no longer open');
      await debit(tx, req.userId as string, entryAmount, `Insufficient balance. You need ${fmt(entryAmount)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'STAKE_LOCK', amountCents: -entryAmount, groupChallengeId: gc.id, description: `Entry: ${gc.title}` },
      });
      return tx.groupChallengeEntry.create({
        data: { groupChallengeId: gc.id, userId: req.userId as string, prediction, amountCents: entryAmount },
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
    const topUpCents = parseMoney(topUpAmount);
    if (topUpCents === null) {
      res.status(400).json({ error: 'topUpAmount must be positive with at most 2 decimals' }); return;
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


    const updated = await prisma.$transaction(async (tx) => {
      const stillOpen = await tx.groupChallenge.count({ where: { id: gc.id, status: 'OPEN' } });
      if (!stillOpen) throw new DomainError(400, 'This group challenge is no longer open');
      await debit(tx, req.userId as string, topUpCents, `Insufficient balance. Top-up requires ${fmt(topUpCents)}`);
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'STAKE_LOCK', amountCents: -topUpCents, groupChallengeId: gc.id, description: `Top-up: ${gc.title}` },
      });
      return tx.groupChallengeEntry.update({
        where: { groupChallengeId_userId: { groupChallengeId: gc.id, userId: req.userId as string } },
        data: { amountCents: { increment: topUpCents } },
        include: { user: { select: { id: true, username: true } } },
      });
    });

    res.json(updated);
  } catch (err) { sendError(res, err); }
});

// PATCH /api/group-challenges/:id — admin updates status
//   OPEN → CLOSED, CLOSED → OPEN (only before the entry lock), OPEN/CLOSED → CANCELLED (refunds all entries)
router.patch('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { status } = req.body as { status: string };
    if (!['OPEN', 'CLOSED', 'CANCELLED'].includes(status)) {
      res.status(400).json({ error: 'status must be OPEN, CLOSED or CANCELLED' }); return;
    }
    const gc = await prisma.groupChallenge.findUnique({ where: { id }, include: { match: true } });
    if (!gc) { res.status(404).json({ error: 'Group challenge not found' }); return; }

    if (status === 'CANCELLED') {
      const done = await cancelGroupChallenge(id, `Refund: ${gc.title} cancelled`);
      if (!done) { res.status(400).json({ error: `Group challenge is ${gc.status.toLowerCase()} — cannot cancel` }); return; }
    } else {
      if (status === 'OPEN' && isEntryLocked(gc.match.startTime)) {
        res.status(400).json({ error: 'Cannot reopen — entries are locked for this match' }); return;
      }
      const from = status === 'OPEN' ? 'CLOSED' : 'OPEN';
      const r = await prisma.groupChallenge.updateMany({ where: { id, status: from }, data: { status } });
      if (r.count !== 1) { res.status(400).json({ error: `Cannot move from ${gc.status} to ${status}` }); return; }
    }
    res.json(await prisma.groupChallenge.findUnique({ where: { id }, include: { match: true } }));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// Resolution lives in src/lib/settlement.ts (settleMatch / voidMatch).

export default router;
