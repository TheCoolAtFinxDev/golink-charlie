import { Router, Response } from 'express';
import axios from 'axios';
import prisma from '../lib/prisma';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { settleMatch, expirePendingChallenges } from '../lib/settlement';

const router = Router();

export const apiFootball = axios.create({
  baseURL: process.env.API_FOOTBALL_BASE_URL,
  headers: { 'x-apisports-key': process.env.API_FOOTBALL_KEY },
});

// POST /api/matches/seed — one-time tournament import
// Body: { leagueId: number, season: number, uatShiftYears?: number }
// uatShiftYears shifts all fixture dates forward N years (e.g. 2 to turn 2024 data into 2026)
router.post('/seed', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { leagueId, season, tournament } = req.body as { leagueId: number; season: number; tournament?: string };

    if (!leagueId || !season) {
      res.status(400).json({ error: 'leagueId and season are required' });
      return;
    }

    const response = await apiFootball.get('/fixtures', {
      params: { league: leagueId, season },
    });

    const fixtures: any[] = response.data.response;
    if (!fixtures?.length) {
      res.status(502).json({ error: 'No fixtures returned — check league/season and API key' });
      return;
    }

    let seeded = 0;
    for (const fixture of fixtures) {
      // Proxy has already shifted dates to current year and set correct status
      const status = mapStatus(fixture.fixture.status.short);
      const outcome = mapOutcome(fixture.teams);

      await prisma.match.upsert({
        where: { apiFootballId: fixture.fixture.id },
        update: { startTime: new Date(fixture.fixture.date), status, outcome: outcome ?? undefined, tournament: tournament ?? null },
        create: {
          apiFootballId: fixture.fixture.id,
          tournament: tournament ?? null,
          homeTeam: fixture.teams.home.name,
          awayTeam: fixture.teams.away.name,
          startTime: new Date(fixture.fixture.date),
          status,
          outcome: outcome ?? undefined,
        },
      });
      seeded++;
    }

    res.json({ message: `Seeded ${seeded} fixtures from league ${leagueId} season ${season}` });
  } catch (err: any) {
    console.error(err);
    const msg = err?.response?.data?.errors
      ? JSON.stringify(err.response.data.errors)
      : err?.message ?? 'Failed to seed fixtures';
    res.status(500).json({ error: msg });
  }
});

// GET /api/matches/tournaments — distinct tournament names for filter UI
router.get('/tournaments', authenticate, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rows = await prisma.match.findMany({
      where: { tournament: { not: null } },
      select: { tournament: true },
      distinct: ['tournament'],
      orderBy: { tournament: 'asc' },
    });
    res.json(rows.map((r) => r.tournament).filter(Boolean));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/matches — browse matches with optional filters
// Query params: search (team name), from (ISO date), to (ISO date), status
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { search, from, to, status, tournament } = req.query as Record<string, string | undefined>;

    const where: any = {
      status: status ? status : { in: ['SCHEDULED', 'LIVE'] },
    };

    if (tournament) where.tournament = tournament;

    if (search) {
      // Use raw LOWER() for reliable case-insensitive search on SQLite
      const s = `%${search.toLowerCase()}%`;
      const ids = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Match" WHERE LOWER(homeTeam) LIKE ${s} OR LOWER(awayTeam) LIKE ${s}
      `;
      where.id = { in: ids.map((r) => r.id) };
    }

    if (from || to) {
      where.startTime = {};
      if (from) where.startTime.gte = new Date(from);
      if (to) where.startTime.lte = new Date(to);
    }

    const matches = await prisma.match.findMany({
      where,
      orderBy: { startTime: 'asc' },
    });

    res.json(matches);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/matches — manually create a match (no external API needed)
router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { homeTeam, awayTeam, startTime } = req.body;
    if (!homeTeam || !awayTeam || !startTime) {
      res.status(400).json({ error: 'homeTeam, awayTeam, and startTime are required' });
      return;
    }
    const match = await prisma.match.create({
      data: {
        apiFootballId: null, // manual match — no external ID
        homeTeam,
        awayTeam,
        startTime: new Date(startTime),
        status: 'SCHEDULED',
      },
    });
    res.status(201).json(match);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/matches/:id — remove a match (only if no challenges attached)
router.delete('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const match = await prisma.match.findUnique({ where: { id: id as string } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }
    if (match.status === 'FINISHED') { res.status(400).json({ error: 'Cannot delete a finished match' }); return; }
    const linked = await prisma.challenge.count({ where: { matchId: id as string } });
    if (linked > 0) { res.status(400).json({ error: 'Cannot delete a match with active challenges' }); return; }
    await prisma.match.delete({ where: { id: id as string } });
    res.json({ message: 'Match deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/matches/:id
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id as string } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }
    res.json(match);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/matches/:id/result — manually set match outcome and resolve all accepted challenges
router.patch('/:id/result', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { outcome } = req.body as { outcome: string };

    if (!['HOME_WIN', 'AWAY_WIN', 'DRAW'].includes(outcome)) {
      res.status(400).json({ error: 'outcome must be HOME_WIN, AWAY_WIN, or DRAW' });
      return;
    }

    const match = await prisma.match.findUnique({ where: { id: id as string } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }
    if (match.status === 'FINISHED') { res.status(400).json({ error: 'Match result already set' }); return; }

    const updatedMatch = await prisma.match.update({
      where: { id: id as string },
      data: { status: 'FINISHED', outcome },
    });

    await expirePendingChallenges(id as string, 'Expired: result entered before acceptance');
    const settled = await settleMatch(id as string, outcome);
    res.json({ match: updatedMatch, resolved: settled.oneVsOne, settled });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Shared helper: resolve all ACCEPTED challenges for a finished match
export async function resolveMatchChallenges(matchId: string, outcome: string): Promise<number> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return 0;

  const challenges = await prisma.challenge.findMany({
    where: { matchId, status: 'ACCEPTED' },
  });

  let resolved = 0;
  for (const challenge of challenges) {
    const senderWon = challenge.prediction === outcome;
    const isDraw = outcome === 'DRAW';
    const result: 'SENDER_WON' | 'RECEIVER_WON' | 'DRAW' = isDraw
      ? 'DRAW'
      : senderWon ? 'SENDER_WON' : 'RECEIVER_WON';

    const settled = await prisma.$transaction(async (tx) => {
      // Atomic claim: only one caller can move ACCEPTED → RESOLVED, so settlement is idempotent.
      const claimed = await tx.challenge.updateMany({
        where: { id: challenge.id, status: 'ACCEPTED' },
        data: { status: 'RESOLVED', result },
      });
      if (claimed.count !== 1) return false;
      const wager = challenge.wagerAmount;
      if (wager > 0) {
        if (isDraw) {
          for (const uid of [challenge.senderId, challenge.receiverId]) {
            await tx.user.update({ where: { id: uid }, data: { winningsBalance: { increment: wager } } });
            await tx.transaction.create({ data: { userId: uid, type: 'REFUND', amount: wager, challengeId: challenge.id, description: `Draw refund: ${match.homeTeam} vs ${match.awayTeam}` } });
          }
        } else {
          const winnerId = senderWon ? challenge.senderId : challenge.receiverId;
          const totalPot = wager * 2;
          const fee = +(totalPot * 0.10).toFixed(2);
          const payout = +(totalPot - fee).toFixed(2);
          await tx.user.update({ where: { id: winnerId }, data: { winningsBalance: { increment: payout } } });
          await tx.transaction.create({ data: { userId: winnerId, type: 'WINNING', amount: payout, challengeId: challenge.id, description: `Won: ${match.homeTeam} vs ${match.awayTeam}` } });
          await tx.transaction.create({ data: { userId: winnerId, type: 'PLATFORM_FEE', amount: -fee, challengeId: challenge.id, description: 'Platform fee (10%)' } });
        }
      }
      return true;
    });
    if (settled) resolved++;
  }
  return resolved;
}

export function mapStatus(short: string): 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'CANCELLED' {
  if (['1H', '2H', 'HT', 'ET', 'BT', 'P', 'LIVE'].includes(short)) return 'LIVE';
  if (['FT', 'AET', 'PEN'].includes(short)) return 'FINISHED';
  if (['CANC', 'ABD', 'AWD', 'WO'].includes(short)) return 'CANCELLED';
  return 'SCHEDULED';
}

export function mapOutcome(teams: { home: { winner: boolean | null }; away: { winner: boolean | null } }): 'HOME_WIN' | 'AWAY_WIN' | 'DRAW' | null {
  if (teams.home.winner === true) return 'HOME_WIN';
  if (teams.away.winner === true) return 'AWAY_WIN';
  if (teams.home.winner === false && teams.away.winner === false) return 'DRAW';
  return null;
}

export default router;
