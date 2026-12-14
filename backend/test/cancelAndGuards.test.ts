import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  api, prisma, resetDb, makeUser, makeMatch, makeChallenge,
  balance, platformBalance, totalMoney, expectBooksBalance, TestUser,
} from './helpers';
import { apiFootball } from '../src/lib/apiFootball';
import { applyFixtureUpdate, pollActiveMatches } from '../src/lib/matchPoller';
import { PLATFORM_USER_ID } from '../src/lib/settlement';

let admin: TestUser, sender: TestUser, receiver: TestUser, backer: TestUser, entrant: TestUser;

beforeEach(async () => {
  await resetDb();
  admin = await makeUser({ admin: true });
  sender = await makeUser({ balance: 100, verified: true });
  receiver = await makeUser({ balance: 100 });
  backer = await makeUser({ balance: 100 });
  entrant = await makeUser({ balance: 100 });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.WITHDRAWALS_MOCK;
});

const fixture = (short: string, home: boolean | null, away: boolean | null, gh: number | null = null, ga: number | null = null) => ({
  fixture: { status: { short, long: short, elapsed: 90 } },
  teams: { home: { name: 'Home FC', winner: home }, away: { name: 'Away United', winner: away } },
  goals: { home: gh, away: ga },
});

/** Accepted public 1v1 with a backer, a pending 1v1 and a group entry — every kind of stake. */
async function stakeEverything(matchId: string) {
  const accepted = await makeChallenge(sender, receiver, matchId, 'HOME_WIN', 20);
  await api().patch(`/api/public-challenges/${accepted}/visibility`).set(...sender.auth).send({ isPublic: true });
  const b = await api().post(`/api/public-challenges/${accepted}/back`).set(...backer.auth).send({ supportedId: sender.id, amount: 15 });
  expect(b.status, JSON.stringify(b.body)).toBe(201);
  const pending = await makeChallenge(sender, receiver, matchId, 'AWAY_WIN', 10, false);
  const gc = await api().post('/api/group-challenges').set(...admin.auth).send({ matchId, title: 'Pool', minEntryFee: 5 });
  const j = await api().post(`/api/group-challenges/${gc.body.id}/join`).set(...entrant.auth).send({ prediction: 'DRAW', amount: 30 });
  expect(j.status).toBe(201);
  return { accepted, pending, gcId: gc.body.id as string };
}

async function expectEveryoneWhole() {
  for (const u of [sender, receiver, backer, entrant]) expect(await balance(u.id)).toBe(100);
  expect(await platformBalance()).toBe(0);
  await expectBooksBalance();
}

describe('cancelled / abandoned matches refund everything', () => {
  it('admin cancel: accepted, pending, group and backers all refunded (was: stakes kept)', async () => {
    const m = await makeMatch();
    const before = await totalMoney();
    const { accepted, pending, gcId } = await stakeEverything(m.id);

    const r = await api().patch(`/api/matches/${m.id}/cancel`).set(...admin.auth);
    expect(r.status, JSON.stringify(r.body)).toBe(200);

    await expectEveryoneWhole();
    expect(await totalMoney()).toBe(before);
    expect((await prisma.challenge.findUnique({ where: { id: accepted } }))).toMatchObject({ status: 'CANCELLED', result: 'VOID' });
    expect((await prisma.challenge.findUnique({ where: { id: pending } }))?.status).toBe('CANCELLED');
    expect((await prisma.groupChallenge.findUnique({ where: { id: gcId } }))?.status).toBe('CANCELLED');

    // idempotent
    await api().patch(`/api/matches/${m.id}/cancel`).set(...admin.auth);
    await expectEveryoneWhole();
  });

  it('poller sees CANC/ABD → voids the match', async () => {
    const m = await makeMatch();
    await stakeEverything(m.id);
    await prisma.match.update({ where: { id: m.id }, data: { status: 'LIVE' } });
    await applyFixtureUpdate(m.id, fixture('ABD', null, null));
    expect((await prisma.match.findUnique({ where: { id: m.id } }))?.status).toBe('CANCELLED');
    await expectEveryoneWhole();
  });

  it('a finished match cannot be cancelled', async () => {
    const m = await makeMatch();
    await prisma.match.update({ where: { id: m.id }, data: { status: 'FINISHED', outcome: 'DRAW' } });
    const r = await api().patch(`/api/matches/${m.id}/cancel`).set(...admin.auth);
    expect(r.status).toBe(400);
  });
});

describe('poller', () => {
  it('FINISHED without an outcome is not recorded (was: match dropped from polling, never settled)', async () => {
    const m = await makeMatch();
    await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 20);
    await applyFixtureUpdate(m.id, fixture('FT', null, null)); // no flags, no goals
    expect((await prisma.match.findUnique({ where: { id: m.id } }))?.status).toBe('LIVE');
    await applyFixtureUpdate(m.id, fixture('FT', true, false, 2, 1));
    expect(await balance(sender.id)).toBe(116); // 80 + 36
    await expectBooksBalance();
  });

  it('draw reported with null winner flags settles from the score', async () => {
    const m = await makeMatch();
    await makeChallenge(sender, receiver, m.id, 'DRAW', 20);
    await applyFixtureUpdate(m.id, fixture('FT', null, null, 1, 1));
    expect((await prisma.match.findUnique({ where: { id: m.id } }))?.outcome).toBe('DRAW');
    expect(await balance(sender.id)).toBe(116);
  });

  it('recovery sweep settles a FINISHED match that still holds stakes (crash between save and settle)', async () => {
    const m = await makeMatch();
    await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 20);
    await prisma.match.update({ where: { id: m.id }, data: { status: 'FINISHED', outcome: 'HOME_WIN' } });
    vi.spyOn(apiFootball, 'get').mockRejectedValue(new Error('offline'));
    await pollActiveMatches();
    expect(await balance(sender.id)).toBe(116);
    await expectBooksBalance();
  });
});

describe('guards', () => {
  it('cannot create a 1v1 after kickoff even if the cached status is stale (was: past-posting)', async () => {
    const m = await makeMatch({ startInMinutes: -1 }); // status still SCHEDULED
    const r = await api().post('/api/challenges').set(...sender.auth).send({ receiverId: receiver.id, matchId: m.id, prediction: 'HOME_WIN', wagerAmount: 10 });
    expect(r.status).toBe(400);
    expect(await balance(sender.id)).toBe(100);
  });

  it('cannot accept after kickoff even if the cached status is stale', async () => {
    const m = await makeMatch();
    const id = await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 10, false);
    await prisma.match.update({ where: { id: m.id }, data: { startTime: new Date(Date.now() - 60_000) } });
    const r = await api().patch(`/api/challenges/${id}/respond`).set(...receiver.auth).send({ action: 'ACCEPTED' });
    expect(r.status).toBe(400);
    expect(await balance(receiver.id)).toBe(100);
  });

  it('withdrawals are off unless WITHDRAWALS_MOCK=true', async () => {
    const r = await api().post('/api/users/withdraw').set(...sender.auth).send({ amount: 10 });
    expect(r.status).toBe(501);
    expect(await balance(sender.id)).toBe(100);
    process.env.WITHDRAWALS_MOCK = 'true';
    const ok = await api().post('/api/users/withdraw').set(...sender.auth).send({ amount: 10 });
    expect(ok.status).toBe(200);
    expect(await balance(sender.id)).toBe(90);
    await expectBooksBalance();
  });

  it('score-query charge is booked as platform revenue', async () => {
    const m = await makeMatch({ apiFootballId: 4242 });
    vi.spyOn(apiFootball, 'get').mockResolvedValue({ data: { response: [fixture('NS', null, null)] } } as any);
    const id = await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 0);
    const r = await api().post(`/api/challenges/${id}/query-score`).set(...sender.auth);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await balance(sender.id)).toBe(99.45);
    expect(await platformBalance()).toBe(0.55);
    await expectBooksBalance();
  });

  it('platform account is hidden from search, cannot be challenged or log in', async () => {
    const m = await makeMatch();
    await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 0);
    await api().patch(`/api/matches/${m.id}/result`).set(...admin.auth).send({ outcome: 'HOME_WIN' });
    await prisma.user.upsert({ where: { id: PLATFORM_USER_ID }, create: { id: PLATFORM_USER_ID, email: 'platform@golink.invalid', username: '__platform__', passwordHash: '!' }, update: {} });

    const s = await api().get('/api/users/search?username=platform').set(...sender.auth);
    expect(s.body).toEqual([]);
    const c = await api().post('/api/challenges').set(...sender.auth).send({ receiverId: PLATFORM_USER_ID, matchId: (await makeMatch()).id, prediction: 'HOME_WIN', wagerAmount: 0 });
    expect(c.status).toBe(400);
    const l = await api().post('/api/auth/login').send({ email: 'platform@golink.invalid', password: '!' });
    expect(l.status).toBe(401);
  });
});
