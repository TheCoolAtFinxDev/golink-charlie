import request from 'supertest';
import jwt from 'jsonwebtoken';
import { expect } from 'vitest';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { PLATFORM_USER_ID } from '../src/lib/settlement';

export { prisma, app };
export const api = () => request(app);

let seq = 0;

export async function resetDb() {
  await prisma.challengeFollow.deleteMany();
  await prisma.challengeLike.deleteMany();
  await prisma.challengeComment.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.groupChallengeEntry.deleteMany();
  await prisma.groupChallenge.deleteMany();
  await prisma.challenge.deleteMany();
  await prisma.match.deleteMany();
  await prisma.verificationRequest.deleteMany();
  await prisma.friendship.deleteMany();
  await prisma.user.deleteMany();
}

export interface TestUser { id: string; token: string; auth: [string, string] }

/** A user funded through a real ledger row, so balance == ledger from the start. */
export async function makeUser(opts: { balance?: number; admin?: boolean; verified?: boolean } = {}): Promise<TestUser> {
  const n = ++seq;
  const u = await prisma.user.create({
    data: {
      email: `u${n}-${Date.now()}@test.local`,
      username: `u${n}_${Date.now()}`,
      passwordHash: '!',
      isAdmin: !!opts.admin,
      isVerified: !!opts.verified,
      winningsBalanceCents: Math.round((opts.balance ?? 0) * 100),
      dateOfBirth: '1990-01-01',
    },
  });
  if (opts.balance) {
    await prisma.transaction.create({ data: { userId: u.id, type: 'DEPOSIT', amountCents: Math.round(opts.balance * 100), description: 'test funding' } });
  }
  const token = jwt.sign({ userId: u.id }, process.env.JWT_SECRET as string);
  return { id: u.id, token, auth: ['Authorization', `Bearer ${token}`] };
}

export async function makeMatch(opts: { startInMinutes?: number; status?: string; apiFootballId?: number } = {}) {
  return prisma.match.create({
    data: {
      homeTeam: 'Home FC',
      awayTeam: 'Away United',
      startTime: new Date(Date.now() + (opts.startInMinutes ?? 24 * 60) * 60_000),
      status: opts.status ?? 'SCHEDULED',
      apiFootballId: opts.apiFootballId ?? null,
    },
  });
}

export async function balance(userId: string): Promise<number> {
  const u = await prisma.user.findUnique({ where: { id: userId } });
  return (u?.winningsBalanceCents ?? 0) / 100; // Maloti, exact to the cent
}

export const platformBalance = () => balance(PLATFORM_USER_ID);

/** Sum of every balance in the system, platform included. Settlement must not change it. */
export async function totalMoney(): Promise<number> {
  const r = await prisma.user.aggregate({ _sum: { winningsBalanceCents: true } });
  return (r._sum.winningsBalanceCents ?? 0) / 100;
}

export const round = (n: number) => Math.round(n * 100) / 100;

/** Core invariant: every account's balance equals the sum of its completed ledger rows. */
export async function expectBooksBalance() {
  const users = await prisma.user.findMany({ select: { id: true, username: true, winningsBalanceCents: true } });
  for (const u of users) {
    const s = await prisma.transaction.aggregate({ where: { userId: u.id, status: 'COMPLETED' }, _sum: { amountCents: true } });
    expect(s._sum.amountCents ?? 0, `ledger vs balance for ${u.username}`).toBe(u.winningsBalanceCents); // exact integers
  }
}

/** Create a 1v1 challenge via the API and (optionally) accept it. */
export async function makeChallenge(sender: TestUser, receiver: TestUser, matchId: string, prediction: string, wager: number, accept = true) {
  const c = await api().post('/api/challenges').set(...sender.auth).send({ receiverId: receiver.id, matchId, prediction, wagerAmount: wager });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  if (accept) {
    const a = await api().patch(`/api/challenges/${c.body.id}/respond`).set(...receiver.auth).send({ action: 'ACCEPTED' });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
  }
  return c.body.id as string;
}

export async function setResult(admin: TestUser, matchId: string, outcome: string) {
  const r = await api().patch(`/api/matches/${matchId}/result`).set(...admin.auth).send({ outcome });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}
