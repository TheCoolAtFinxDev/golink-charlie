import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { settleMatch, voidMatch } from '../lib/settlement';
import { apiFootball, readFixture } from '../lib/apiFootball';
import { GOAL_MARKETS, outcomeFromGoals } from '../lib/markets';

const router = Router();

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
      const { status, outcome, homeGoals, awayGoals } = readFixture(fixture);

      await prisma.match.upsert({
        where: { apiFootballId: fixture.fixture.id },
        update: { startTime: new Date(fixture.fixture.date), status, outcome: outcome ?? undefined, homeGoals, awayGoals, tournament: tournament ?? null },
        create: {
          apiFootballId: fixture.fixture.id,
          tournament: tournament ?? null,
          homeTeam: fixture.teams.home.name,
          awayTeam: fixture.teams.away.name,
          startTime: new Date(fixture.fixture.date),
          status,
          outcome: outcome ?? undefined,
          homeGoals,
          awayGoals,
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
    const linked = await prisma.challenge.count({ where: { matchId: id as string } })
      + await prisma.groupChallenge.count({ where: { matchId: id as string } });
    if (linked > 0) { res.status(400).json({ error: 'Cannot delete a match with challenges attached — cancel it instead' }); return; }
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

// PATCH /api/matches/:id/result — manually enter the result and settle everything on it
// Body: { homeGoals, awayGoals, outcome? }  — goals are the 90-minute score.
//   outcome defaults to the score; pass it explicitly when extra time / penalties decided the winner.
//   Goals may be omitted (outcome only) when no BOTH_TEAMS_SCORE / OVER_UNDER_2_5 stakes exist.
router.patch('/:id/result', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { homeGoals, awayGoals } = req.body as { homeGoals?: number; awayGoals?: number };
    let { outcome } = req.body as { outcome?: string };
    const hasGoals = homeGoals !== undefined || awayGoals !== undefined;
    const goalOk = (g: unknown) => typeof g === 'number' && Number.isInteger(g) && g >= 0 && g < 100;

    if (hasGoals && !(goalOk(homeGoals) && goalOk(awayGoals))) {
      res.status(400).json({ error: 'homeGoals and awayGoals must both be whole numbers ≥ 0' });
      return;
    }
    if (outcome === undefined && hasGoals) outcome = outcomeFromGoals(homeGoals!, awayGoals!);
    if (!outcome || !['HOME_WIN', 'AWAY_WIN', 'DRAW'].includes(outcome)) {
      res.status(400).json({ error: 'Provide homeGoals/awayGoals, or outcome HOME_WIN | AWAY_WIN | DRAW' });
      return;
    }

    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }

    if (!hasGoals) {
      const goalStakes = await prisma.challenge.count({ where: { matchId: id, market: { in: GOAL_MARKETS }, status: { in: ['PENDING', 'ACCEPTED'] } } })
        + await prisma.groupChallenge.count({ where: { matchId: id, market: { in: GOAL_MARKETS }, status: { in: ['OPEN', 'CLOSED'] } } });
      if (goalStakes) {
        res.status(400).json({ error: 'This match has goal-market stakes — homeGoals and awayGoals are required' });
        return;
      }
    }

    // Atomic claim: only SCHEDULED/LIVE matches can receive a result, and only once.
    const claimed = await prisma.match.updateMany({
      where: { id, status: { in: ['SCHEDULED', 'LIVE'] } },
      data: { status: 'FINISHED', outcome, ...(hasGoals ? { homeGoals, awayGoals } : {}) },
    });
    if (claimed.count !== 1) {
      res.status(400).json({ error: `Match is ${match.status.toLowerCase()} — result cannot be set` });
      return;
    }

    // If this crashes part-way, the poller's recovery sweep finishes the settlement.
    const settled = await settleMatch(id);
    const updatedMatch = await prisma.match.findUnique({ where: { id } });
    res.json({ match: updatedMatch, resolved: settled.oneVsOne, settled });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/matches/:id/cancel — admin voids a match: refunds every stake, entry and backer
router.patch('/:id/cancel', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) { res.status(404).json({ error: 'Match not found' }); return; }

    const claimed = await prisma.match.updateMany({
      where: { id, status: { in: ['SCHEDULED', 'LIVE'] } },
      data: { status: 'CANCELLED', outcome: null },
    });
    if (claimed.count !== 1 && match.status !== 'CANCELLED') {
      res.status(400).json({ error: `Match is ${match.status.toLowerCase()} — cannot cancel` });
      return;
    }

    const voided = await voidMatch(id, 'Refund: match cancelled');
    res.json({ match: await prisma.match.findUnique({ where: { id } }), voided });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
