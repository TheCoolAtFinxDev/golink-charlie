import { describe, it, expect, beforeEach } from 'vitest';
import {
  api, prisma, resetDb, makeUser, makeMatch, makeChallenge, setResult,
  balance, platformBalance, totalMoney, expectBooksBalance, TestUser,
} from './helpers';
import { settleMatch } from '../src/lib/settlement';

let admin: TestUser, sender: TestUser, receiver: TestUser;

beforeEach(async () => {
  await resetDb();
  admin = await makeUser({ admin: true });
  sender = await makeUser({ balance: 100 });
  receiver = await makeUser({ balance: 100 });
});

describe('1v1 settlement — sender vs the field', () => {
  it('sender wins: pot 80 → winner 72, platform 8, books balance', async () => {
    const m = await makeMatch();
    const before = await totalMoney(); // measured before stakes leave the balances
    const id = await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 40);

    await setResult(admin, m.id, 'HOME_WIN');

    expect(await balance(sender.id)).toBe(132);
    expect(await balance(receiver.id)).toBe(60);
    expect(await platformBalance()).toBe(8);
    expect(await totalMoney()).toBe(before);
    expect((await prisma.challenge.findUnique({ where: { id } }))?.result).toBe('SENDER_WON');
    await expectBooksBalance();
  });

  it('receiver wins when the sender picked the wrong team', async () => {
    const m = await makeMatch();
    await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 40);
    await setResult(admin, m.id, 'AWAY_WIN');
    expect(await balance(sender.id)).toBe(60);
    expect(await balance(receiver.id)).toBe(132);
    await expectBooksBalance();
  });

  it('a DRAW prediction can win (was: always refunded)', async () => {
    const m = await makeMatch();
    const id = await makeChallenge(sender, receiver, m.id, 'DRAW', 40);
    await setResult(admin, m.id, 'DRAW');
    expect(await balance(sender.id)).toBe(132);
    expect(await balance(receiver.id)).toBe(60);
    expect((await prisma.challenge.findUnique({ where: { id } }))?.result).toBe('SENDER_WON');
    await expectBooksBalance();
  });

  it('draw when the sender picked a team → receiver wins (no draw refund)', async () => {
    const m = await makeMatch();
    const id = await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 40);
    await setResult(admin, m.id, 'DRAW');
    expect(await balance(sender.id)).toBe(60);
    expect(await balance(receiver.id)).toBe(132);
    expect((await prisma.challenge.findUnique({ where: { id } }))?.result).toBe('RECEIVER_WON');
    await expectBooksBalance();
  });

  it('zero-wager challenge resolves without moving money', async () => {
    const m = await makeMatch();
    const id = await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 0);
    await setResult(admin, m.id, 'HOME_WIN');
    expect(await balance(sender.id)).toBe(100);
    expect(await platformBalance()).toBe(0);
    expect((await prisma.challenge.findUnique({ where: { id } }))?.status).toBe('RESOLVED');
    await expectBooksBalance();
  });

  it('odd cents: pot 0.06 → fee 0.01, winner 0.05, nothing lost', async () => {
    const m = await makeMatch();
    const before = await totalMoney();
    await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 0.03);
    await setResult(admin, m.id, 'HOME_WIN');
    expect(await totalMoney()).toBe(before);
    expect(await platformBalance()).toBe(0.01);
    await expectBooksBalance();
  });

  it('replay: settling twice (and concurrently) pays once', async () => {
    const m = await makeMatch();
    await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 40);
    await setResult(admin, m.id, 'HOME_WIN');
    await Promise.all([settleMatch(m.id, 'HOME_WIN'), settleMatch(m.id, 'HOME_WIN')]);
    const r = await api().post('/api/challenges/resolve').set(...admin.auth);
    expect(r.status).toBe(200);
    expect(await balance(sender.id)).toBe(132);
    expect(await platformBalance()).toBe(8);
    await expectBooksBalance();
  });

  it('result cannot be entered twice', async () => {
    const m = await makeMatch();
    await setResult(admin, m.id, 'HOME_WIN');
    const r = await api().patch(`/api/matches/${m.id}/result`).set(...admin.auth).send({ outcome: 'AWAY_WIN' });
    expect(r.status).toBe(400);
  });
});

describe('1v1 lifecycle refunds', () => {
  it('decline refunds the sender', async () => {
    const m = await makeMatch();
    const id = await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 40, false);
    expect(await balance(sender.id)).toBe(60);
    const r = await api().patch(`/api/challenges/${id}/respond`).set(...receiver.auth).send({ action: 'DECLINED' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('DECLINED');
    expect(await balance(sender.id)).toBe(100);
    await expectBooksBalance();
  });

  it('pending challenge expires and refunds when the result comes in', async () => {
    const m = await makeMatch();
    const id = await makeChallenge(sender, receiver, m.id, 'HOME_WIN', 40, false);
    await setResult(admin, m.id, 'HOME_WIN');
    expect((await prisma.challenge.findUnique({ where: { id } }))?.status).toBe('CANCELLED');
    expect(await balance(sender.id)).toBe(100);
    expect(await balance(receiver.id)).toBe(100);
    await expectBooksBalance();
  });

  it('accepting without enough balance fails and moves nothing', async () => {
    const poor = await makeUser({ balance: 10 });
    const m = await makeMatch();
    const id = await makeChallenge(sender, poor, m.id, 'HOME_WIN', 40, false);
    const r = await api().patch(`/api/challenges/${id}/respond`).set(...poor.auth).send({ action: 'ACCEPTED' });
    expect(r.status).toBe(400);
    expect((await prisma.challenge.findUnique({ where: { id } }))?.status).toBe('PENDING');
    expect(await balance(poor.id)).toBe(10);
    await expectBooksBalance();
  });
});
