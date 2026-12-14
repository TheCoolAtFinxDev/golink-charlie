import { describe, it, expect, beforeEach } from 'vitest';
import {
  api, prisma, resetDb, makeUser, makeMatch, makeChallenge, setResult,
  balance, platformBalance, totalMoney, expectBooksBalance, TestUser,
} from './helpers';
import { settleMatch } from '../src/lib/settlement';

let admin: TestUser;

beforeEach(async () => {
  await resetDb();
  admin = await makeUser({ admin: true });
});

async function makeGroup(matchId: string, minEntryFee = 5) {
  const r = await api().post('/api/group-challenges').set(...admin.auth).send({ matchId, title: 'Pool', minEntryFee });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}
async function join(u: TestUser, gcId: string, prediction: string, amount: number) {
  const r = await api().post(`/api/group-challenges/${gcId}/join`).set(...u.auth).send({ prediction, amount });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
}

describe('group pools', () => {
  it('winners split 90% pro-rata, platform keeps fee + remainder, money conserved', async () => {
    const [a, b, c] = [await makeUser({ balance: 100 }), await makeUser({ balance: 100 }), await makeUser({ balance: 100 })];
    const m = await makeMatch();
    const gc = await makeGroup(m.id);
    const before = await totalMoney();
    await join(a, gc, 'HOME_WIN', 10);
    await join(b, gc, 'HOME_WIN', 20);
    await join(c, gc, 'AWAY_WIN', 70);

    await setResult(admin, m.id, 'HOME_WIN');

    // pot 100, prize 90 → a 30, b 60
    expect(await balance(a.id)).toBe(120);
    expect(await balance(b.id)).toBe(140);
    expect(await balance(c.id)).toBe(30);
    expect(await platformBalance()).toBe(10);
    expect(await totalMoney()).toBe(before);
    await expectBooksBalance();
  });

  it('rounding remainder goes to the platform, never lost', async () => {
    const users = [await makeUser({ balance: 100 }), await makeUser({ balance: 100 }), await makeUser({ balance: 100 })];
    const m = await makeMatch();
    const gc = await makeGroup(m.id, 1);
    const before = await totalMoney();
    for (const u of users) await join(u, gc, 'DRAW', 3.33);
    await join(await makeUser({ balance: 100 }), gc, 'HOME_WIN', 1);
    await setResult(admin, m.id, 'DRAW');
    expect(await totalMoney()).toBe(before + 100); // + the 4th user's funding
    await expectBooksBalance();
  });

  it('nobody right → full refund, no fee', async () => {
    const [a, b] = [await makeUser({ balance: 100 }), await makeUser({ balance: 100 })];
    const m = await makeMatch();
    const gc = await makeGroup(m.id);
    await join(a, gc, 'HOME_WIN', 10);
    await join(b, gc, 'AWAY_WIN', 10);
    await setResult(admin, m.id, 'DRAW');
    expect(await balance(a.id)).toBe(100);
    expect(await balance(b.id)).toBe(100);
    expect(await platformBalance()).toBe(0);
    await expectBooksBalance();
  });

  it('admin cancel refunds every entry (was: stakes kept)', async () => {
    const [a, b] = [await makeUser({ balance: 100 }), await makeUser({ balance: 100 })];
    const m = await makeMatch();
    const gc = await makeGroup(m.id);
    await join(a, gc, 'HOME_WIN', 10);
    await join(b, gc, 'AWAY_WIN', 25);
    const r = await api().patch(`/api/group-challenges/${gc}`).set(...admin.auth).send({ status: 'CANCELLED' });
    expect(r.status).toBe(200);
    expect(await balance(a.id)).toBe(100);
    expect(await balance(b.id)).toBe(100);
    const again = await api().patch(`/api/group-challenges/${gc}`).set(...admin.auth).send({ status: 'CANCELLED' });
    expect(again.status).toBe(400);
    expect(await balance(a.id)).toBe(100);
    await expectBooksBalance();
  });

  it('settlement replay pays once', async () => {
    const [a, b] = [await makeUser({ balance: 100 }), await makeUser({ balance: 100 })];
    const m = await makeMatch();
    const gc = await makeGroup(m.id);
    await join(a, gc, 'HOME_WIN', 10);
    await join(b, gc, 'AWAY_WIN', 10);
    await setResult(admin, m.id, 'HOME_WIN');
    await Promise.all([settleMatch(m.id, 'HOME_WIN'), settleMatch(m.id, 'HOME_WIN')]);
    expect(await balance(a.id)).toBe(108);
    await expectBooksBalance();
  });
});

describe('public challenge backers', () => {
  let sender: TestUser, receiver: TestUser;
  beforeEach(async () => {
    sender = await makeUser({ balance: 100, verified: true, admin: true }); // admin: bypasses the public-challenge score gate
    receiver = await makeUser({ balance: 100 });
  });

  async function publicChallenge(prediction: string, accept = true) {
    const m = await makeMatch();
    const id = await makeChallenge(sender, receiver, m.id, prediction, 40, accept);
    const v = await api().patch(`/api/public-challenges/${id}/visibility`).set(...sender.auth).send({ isPublic: true, minFollowerBet: 5 });
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    return { m, id };
  }
  async function back(u: TestUser, challengeId: string, supportedId: string, amount: number) {
    const r = await api().post(`/api/public-challenges/${challengeId}/back`).set(...u.auth).send({ supportedId, amount });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  }

  it('sender wins: backers split 88%, creator 2%, platform 10% (+1v1 fee)', async () => {
    const before0 = await totalMoney();
    const [b1, b2, b3] = [await makeUser({ balance: 100 }), await makeUser({ balance: 100 }), await makeUser({ balance: 100 })];
    const before = before0 + 300;
    const { m, id } = await publicChallenge('HOME_WIN');
    await back(b1, id, sender.id, 30);
    await back(b2, id, sender.id, 10);
    await back(b3, id, receiver.id, 60);

    await setResult(admin, m.id, 'HOME_WIN');

    expect(await balance(b1.id)).toBe(136); // 70 + 66
    expect(await balance(b2.id)).toBe(112); // 90 + 22
    expect(await balance(b3.id)).toBe(40);
    expect(await balance(sender.id)).toBe(134); // 60 + 72 + 2 creator cut
    expect(await platformBalance()).toBe(18); // 8 (1v1) + 10 (backers)
    expect(await totalMoney()).toBe(before);
    await expectBooksBalance();
  });

  it('draw with sender on a team → receiver backers win (was: stakes never settled)', async () => {
    const [b1, b2] = [await makeUser({ balance: 100 }), await makeUser({ balance: 100 })];
    const { m, id } = await publicChallenge('HOME_WIN');
    await back(b1, id, sender.id, 50);
    await back(b2, id, receiver.id, 50);
    await setResult(admin, m.id, 'DRAW');
    expect(await balance(b2.id)).toBe(138); // 50 + 88
    expect(await balance(b1.id)).toBe(50);
    const unsettled = await prisma.challengeFollow.count({ where: { OR: [{ result: null }, { result: 'PROCESSING' }] } });
    expect(unsettled).toBe(0);
    await expectBooksBalance();
  });

  it('declined challenge refunds its backers (was: stakes stuck)', async () => {
    const b1 = await makeUser({ balance: 100 });
    const { id } = await publicChallenge('HOME_WIN', false);
    await back(b1, id, sender.id, 25);
    const r = await api().patch(`/api/challenges/${id}/respond`).set(...receiver.auth).send({ action: 'DECLINED' });
    expect(r.status).toBe(200);
    expect(await balance(b1.id)).toBe(100);
    expect(await balance(sender.id)).toBe(100);
    await expectBooksBalance();
  });

  it('expired (never accepted) challenge refunds its backers', async () => {
    const b1 = await makeUser({ balance: 100 });
    const { m, id } = await publicChallenge('HOME_WIN', false);
    await back(b1, id, receiver.id, 25);
    await setResult(admin, m.id, 'AWAY_WIN');
    expect(await balance(b1.id)).toBe(100);
    expect(await balance(sender.id)).toBe(100);
    await expectBooksBalance();
  });

  it('nobody backed the winner → backers refunded, no fee', async () => {
    const b1 = await makeUser({ balance: 100 });
    const { m, id } = await publicChallenge('HOME_WIN');
    await back(b1, id, receiver.id, 25);
    await setResult(admin, m.id, 'HOME_WIN');
    expect(await balance(b1.id)).toBe(100);
    expect(await platformBalance()).toBe(8); // 1v1 fee only
    await expectBooksBalance();
  });

  it('recovers legacy stuck follows (PROCESSING / old DRAW result) with a refund', async () => {
    const b1 = await makeUser({ balance: 100 });
    const { m, id } = await publicChallenge('HOME_WIN');
    await back(b1, id, sender.id, 25);
    // Simulate the old bugs: challenge resolved as DRAW, follow left PROCESSING, no money moved.
    await prisma.match.update({ where: { id: m.id }, data: { status: 'FINISHED', outcome: 'DRAW' } });
    await prisma.challenge.update({ where: { id }, data: { status: 'RESOLVED', result: 'DRAW' } });
    await prisma.challengeFollow.updateMany({ data: { result: 'PROCESSING' } });

    const s = await settleMatch(m.id, 'DRAW');
    expect(s.publicFollows).toBe(1);
    expect(await balance(b1.id)).toBe(100);
    expect((await prisma.challengeFollow.findFirstOrThrow()).result).toBe('REFUNDED');
  });
});
