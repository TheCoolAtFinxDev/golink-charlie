import { describe, it, expect, beforeEach } from 'vitest';
import {
  api, prisma, resetDb, makeUser, makeMatch, balance, platformBalance, expectBooksBalance, TestUser,
} from './helpers';
import { marketOutcome, receiverPrediction } from '../src/lib/markets';
import { readFixture } from '../src/lib/apiFootball';
import { applyFixtureUpdate } from '../src/lib/matchPoller';

let admin: TestUser, a: TestUser, b: TestUser;
beforeEach(async () => {
  await resetDb();
  admin = await makeUser({ admin: true });
  a = await makeUser({ balance: 100 });
  b = await makeUser({ balance: 100 });
});

async function challenge(market: string, prediction: string, matchId: string, wager = 40) {
  const c = await api().post('/api/challenges').set(...a.auth).send({ receiverId: b.id, matchId, market, prediction, wagerAmount: wager });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const r = await api().patch(`/api/challenges/${c.body.id}/respond`).set(...b.auth).send({ action: 'ACCEPTED' });
  expect(r.status).toBe(200);
  return c.body.id as string;
}
const result = (matchId: string, body: object) => api().patch(`/api/matches/${matchId}/result`).set(...admin.auth).send(body);

describe('market rules', () => {
  it('marketOutcome', () => {
    const m = (h: number | null, w: number | null, outcome: string | null = null) => ({ outcome, homeGoals: h, awayGoals: w });
    expect(marketOutcome('BOTH_TEAMS_SCORE', m(1, 1))).toBe('YES');
    expect(marketOutcome('BOTH_TEAMS_SCORE', m(3, 0))).toBe('NO');
    expect(marketOutcome('OVER_UNDER_2_5', m(2, 1))).toBe('OVER');
    expect(marketOutcome('OVER_UNDER_2_5', m(1, 1))).toBe('UNDER');
    expect(marketOutcome('OVER_UNDER_2_5', m(null, null))).toBeNull();
    expect(marketOutcome('MATCH_RESULT', m(1, 1, 'HOME_WIN'))).toBe('HOME_WIN'); // penalties decide the result market
  });
  it('receiver side of a 2-way market is the other option', () => {
    expect(receiverPrediction('BOTH_TEAMS_SCORE', 'YES')).toBe('NO');
    expect(receiverPrediction('OVER_UNDER_2_5', 'UNDER')).toBe('OVER');
    expect(receiverPrediction('MATCH_RESULT', 'DRAW')).toBe('NOT_DRAW');
  });
  it('readFixture uses the 90-minute score for goal markets (AET/PEN)', () => {
    const f = {
      fixture: { status: { short: 'PEN' } },
      teams: { home: { winner: false }, away: { winner: true } },
      goals: { home: 2, away: 2 },
      score: { fulltime: { home: 1, away: 1 }, extratime: { home: 1, away: 1 }, penalty: { home: 3, away: 4 } },
    };
    expect(readFixture(f)).toEqual({ status: 'FINISHED', outcome: 'AWAY_WIN', homeGoals: 1, awayGoals: 1 });
  });
});

describe('1v1 on goal markets', () => {
  it('BTTS YES wins on 2–1; books balance', async () => {
    const m = await makeMatch();
    const id = await challenge('BOTH_TEAMS_SCORE', 'YES', m.id);
    expect((await result(m.id, { homeGoals: 2, awayGoals: 1 })).status).toBe(200);
    expect(await balance(a.id)).toBe(132);
    expect(await balance(b.id)).toBe(60);
    expect(await platformBalance()).toBe(8);
    expect((await prisma.challenge.findUnique({ where: { id } }))?.result).toBe('SENDER_WON');
    expect((await prisma.match.findUnique({ where: { id: m.id } }))?.outcome).toBe('HOME_WIN');
    await expectBooksBalance();
  });

  it('OVER loses on 1–1 → receiver wins', async () => {
    const m = await makeMatch();
    await challenge('OVER_UNDER_2_5', 'OVER', m.id);
    await result(m.id, { homeGoals: 1, awayGoals: 1 });
    expect(await balance(b.id)).toBe(132);
  });

  it('result without goals is refused while goal-market stakes exist', async () => {
    const m = await makeMatch();
    await challenge('BOTH_TEAMS_SCORE', 'NO', m.id);
    const r = await result(m.id, { outcome: 'DRAW' });
    expect(r.status).toBe(400);
    expect((await prisma.match.findUnique({ where: { id: m.id } }))?.status).toBe('SCHEDULED');
  });

  it('explicit outcome (penalties) + 90-minute goals: result and goal markets settle independently', async () => {
    const m = await makeMatch();
    const res = await challenge('MATCH_RESULT', 'AWAY_WIN', m.id, 10);
    const ou = await challenge('OVER_UNDER_2_5', 'UNDER', m.id, 10);
    await result(m.id, { homeGoals: 1, awayGoals: 1, outcome: 'AWAY_WIN' });
    expect((await prisma.challenge.findUnique({ where: { id: res } }))?.result).toBe('SENDER_WON');
    expect((await prisma.challenge.findUnique({ where: { id: ou } }))?.result).toBe('SENDER_WON');
    await expectBooksBalance();
  });

  it('poller FINISHED without a score leaves goal-market stakes open, never refunds them', async () => {
    const m = await makeMatch();
    const id = await challenge('BOTH_TEAMS_SCORE', 'YES', m.id);
    await applyFixtureUpdate(m.id, { fixture: { status: { short: 'FT' } }, teams: { home: { winner: true }, away: { winner: false } }, goals: { home: null, away: null } });
    expect((await prisma.challenge.findUnique({ where: { id } }))?.status).toBe('ACCEPTED');
    expect(await balance(a.id)).toBe(60);
  });

  it('rejects predictions that do not belong to the market', async () => {
    const m = await makeMatch();
    const bad = await api().post('/api/challenges').set(...a.auth).send({ receiverId: b.id, matchId: m.id, market: 'BOTH_TEAMS_SCORE', prediction: 'HOME_WIN', wagerAmount: 1 });
    expect(bad.status).toBe(400);
    const unknown = await api().post('/api/challenges').set(...a.auth).send({ receiverId: b.id, matchId: m.id, market: 'CORNERS', prediction: 'YES', wagerAmount: 1 });
    expect(unknown.status).toBe(400);
  });
});

describe('group pools on goal markets (2-way)', () => {
  it('YES/NO pool: breakdown by option, winners split 90%', async () => {
    const c = await makeUser({ balance: 100 });
    const m = await makeMatch();
    const gc = await api().post('/api/group-challenges').set(...admin.auth).send({ matchId: m.id, title: 'BTTS pool', minEntryFee: 5, market: 'BOTH_TEAMS_SCORE' });
    expect(gc.status, JSON.stringify(gc.body)).toBe(201);
    const join = (u: TestUser, prediction: string, amount: number) => api().post(`/api/group-challenges/${gc.body.id}/join`).set(...u.auth).send({ prediction, amount });
    expect((await join(a, 'DRAW', 10)).status).toBe(400); // not a BTTS option
    expect((await join(a, 'YES', 10)).status).toBe(201);
    expect((await join(b, 'YES', 30)).status).toBe(201);
    expect((await join(c, 'NO', 60)).status).toBe(201);

    const view = await api().get(`/api/group-challenges/${gc.body.id}`).set(...a.auth);
    expect(view.body.options).toEqual(['YES', 'NO']);
    expect(view.body.breakdown).toEqual({ YES: 40, NO: 60 });
    expect(view.body.totalPot).toBe(100);

    await result(m.id, { homeGoals: 1, awayGoals: 2 });
    expect(await balance(a.id)).toBe(112.5); // 90 + 22.50
    expect(await balance(b.id)).toBe(137.5); // 70 + 67.50
    expect(await balance(c.id)).toBe(40);
    await expectBooksBalance();
  });
});
