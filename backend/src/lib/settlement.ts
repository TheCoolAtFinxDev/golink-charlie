import { Prisma } from '@prisma/client';
import prisma from './prisma';
import { DomainError } from './money';
import { marketOutcome, MatchResultData } from './markets';

/**
 * Settlement engine — the only place that pays out, refunds or voids stakes.
 * All amounts are integer cents.
 *
 * Rules
 *  - 1v1 is "sender vs the field": the sender wins if their prediction matches the outcome,
 *    otherwise the receiver wins (including a draw when the sender picked a team). There is
 *    no draw refund. Public backers follow the side they backed.
 *  - Each challenge / pool settles on its own market (see markets.ts). Goal markets need the
 *    90-minute score; without it they stay open (never refunded) until goals are entered.
 *  - Group pools: winners split the pool pro-rata; nobody right → full refund.
 *  - Fees and rounding remainders go to the platform account, so every settlement conserves
 *    money exactly: stakes in == payouts + platform revenue.
 *  - Every balance change has a matching COMPLETED Transaction row for the same user, so
 *    balance == SUM(completed ledger rows) for every account, including the platform.
 *  - Every money-moving state change is claimed with updateMany + count check; a repeated or
 *    concurrent call is a no-op. All entry points are idempotent.
 */

type Tx = Prisma.TransactionClient;
type Refs = { challengeId?: string; groupChallengeId?: string; paymentId?: string };

export const PLATFORM_USER_ID = 'platform';
export const PLATFORM_FEE_RATE = 0.10;
export const CREATOR_CUT_RATE = 0.02; // public challenges: kickback to the winning participant
export const BACKER_SHARE_RATE = 0.88; // public challenges: pool for winning backers

export interface SettlementSummary {
  expired: number;
  oneVsOne: number;
  group: number;
  publicFollows: number;
}

export interface VoidSummary {
  expired: number;
  oneVsOne: number;
  group: number;
}

// ─── Ledger primitives ────────────────────────────────────────────────────────

/** Credit a user (cents) and write the matching ledger row. */
export async function credit(tx: Tx, userId: string, cents: number, type: string, refs: Refs, description: string) {
  if (cents <= 0) return;
  await tx.user.update({ where: { id: userId }, data: { winningsBalanceCents: { increment: cents } } });
  await tx.transaction.create({ data: { userId, type, amountCents: cents, description, ...refs } });
}

/** The platform's own account. Created on first use; it cannot log in (unusable password hash). */
export async function ensurePlatformAccount(tx: Tx | typeof prisma = prisma) {
  await tx.user.upsert({
    where: { id: PLATFORM_USER_ID },
    create: {
      id: PLATFORM_USER_ID,
      email: 'platform@golink.invalid',
      username: '__platform__',
      passwordHash: '!',
    },
    update: {},
  });
}

/** Book platform revenue (fees, rounding remainders, paid queries) as a real credit. */
export async function creditPlatform(tx: Tx, cents: number, type: string, refs: Refs, description: string) {
  if (cents <= 0) return;
  await ensurePlatformAccount(tx);
  await credit(tx, PLATFORM_USER_ID, cents, type, refs, description);
}

/** Split `poolCents` pro-rata by stake (floored to the cent). The caller books the remainder. */
function splitProRata(entries: { amountCents: number }[], poolCents: number): number[] {
  const totalStake = entries.reduce((s, e) => s + e.amountCents, 0);
  return entries.map((e) => Math.floor((e.amountCents * poolCents) / totalStake));
}

const feeOf = (potCents: number) => Math.round(potCents * PLATFORM_FEE_RATE);

// ─── Public-challenge backers ─────────────────────────────────────────────────

// 'PROCESSING' counts as unsettled for recovery: the old resolver could commit a PROCESSING
// claim without moving any money, so those rows are safe to settle again.
const UNSETTLED_FOLLOW = { OR: [{ result: null }, { result: 'PROCESSING' }] };

/** Claim all unsettled follows of a challenge, or abort the whole transaction. */
async function claimFollows(tx: Tx, challengeId: string, as: string) {
  const follows = await tx.challengeFollow.findMany({ where: { challengeId, ...UNSETTLED_FOLLOW } });
  if (!follows.length) return follows;
  const claimed = await tx.challengeFollow.updateMany({
    where: { id: { in: follows.map((f) => f.id) }, ...UNSETTLED_FOLLOW },
    data: { result: as },
  });
  // Throwing (not returning) rolls back the partial claim — never leave rows half-claimed.
  if (claimed.count !== follows.length) throw new DomainError(409, 'Follows were settled concurrently');
  return follows;
}

/** Refund every unsettled backer of a challenge (decline, expiry, void, legacy draw). */
export async function refundFollows(tx: Tx, challengeId: string, reason: string): Promise<number> {
  const follows = await claimFollows(tx, challengeId, 'REFUNDED');
  for (const f of follows) {
    await tx.challengeFollow.update({ where: { id: f.id }, data: { payoutCents: f.amountCents } });
    await credit(tx, f.userId, f.amountCents, 'REFUND', { challengeId }, reason);
  }
  return follows.length;
}

/** Pay out backers once the 1v1 winner is known. */
async function settleFollows(tx: Tx, challengeId: string, winnerUserId: string | null): Promise<number> {
  if (!winnerUserId) return refundFollows(tx, challengeId, 'Refund: challenge had no winner');

  const follows = await claimFollows(tx, challengeId, 'PROCESSING');
  if (!follows.length) return 0;

  const winners = follows.filter((f) => f.supportedId === winnerUserId);
  if (!winners.length) {
    // Nobody backed the winning side — refund everyone, no fee.
    for (const f of follows) {
      await tx.challengeFollow.update({ where: { id: f.id }, data: { result: 'REFUNDED', payoutCents: f.amountCents } });
      await credit(tx, f.userId, f.amountCents, 'REFUND', { challengeId }, 'Refund: no backers on the winning side');
    }
    return follows.length;
  }

  const potCents = follows.reduce((s, f) => s + f.amountCents, 0);
  const creatorCents = Math.floor(potCents * CREATOR_CUT_RATE);
  const shares = splitProRata(winners, Math.floor(potCents * BACKER_SHARE_RATE));
  const platformCents = potCents - creatorCents - shares.reduce((s, c) => s + c, 0); // 10% fee + remainder

  await credit(tx, winnerUserId, creatorCents, 'WINNING', { challengeId }, 'Creator kickback (2%) from public challenge');
  for (const f of follows) {
    const i = winners.indexOf(f);
    if (i >= 0) {
      await tx.challengeFollow.update({ where: { id: f.id }, data: { result: 'WON', payoutCents: shares[i] } });
      await credit(tx, f.userId, shares[i], 'WINNING', { challengeId }, 'Won backing a public challenge');
    } else {
      await tx.challengeFollow.update({ where: { id: f.id }, data: { result: 'LOST', payoutCents: 0 } });
    }
  }
  await creditPlatform(tx, platformCents, 'PLATFORM_FEE', { challengeId }, 'Platform fee (10%): public challenge backers');
  return follows.length;
}

// ─── 1v1 challenges ───────────────────────────────────────────────────────────

/** Sender vs the field: the sender wins only if their prediction is exactly right. */
export function oneVsOneResult(prediction: string, outcome: string): 'SENDER_WON' | 'RECEIVER_WON' {
  return prediction === outcome ? 'SENDER_WON' : 'RECEIVER_WON';
}

async function resolveChallenge(challengeId: string, match: MatchResultData, label: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const c = await tx.challenge.findUnique({ where: { id: challengeId } });
    if (!c) return false;
    const outcome = marketOutcome(c.market, match);
    if (!outcome) return false; // e.g. goal market without a recorded score — stays ACCEPTED
    const result = oneVsOneResult(c.prediction, outcome);
    const claimed = await tx.challenge.updateMany({
      where: { id: c.id, status: 'ACCEPTED' },
      data: { status: 'RESOLVED', result },
    });
    if (claimed.count !== 1) return false;

    const winnerId = result === 'SENDER_WON' ? c.senderId : c.receiverId;
    if (c.wagerAmountCents > 0) {
      const potCents = c.wagerAmountCents * 2;
      const feeCents = feeOf(potCents);
      await credit(tx, winnerId, potCents - feeCents, 'WINNING', { challengeId: c.id }, `Won: ${label}`);
      await creditPlatform(tx, feeCents, 'PLATFORM_FEE', { challengeId: c.id }, `Platform fee (10%): ${label}`);
    }
    await settleFollows(tx, c.id, winnerId);
    return true;
  });
}

/**
 * Cancel every still-PENDING 1v1 challenge on a match, refund the sender and any backers.
 * Called once a match is no longer open for acceptance (LIVE, FINISHED or CANCELLED).
 */
export async function expirePendingChallenges(matchId: string, reason: string): Promise<number> {
  const pending = await prisma.challenge.findMany({ where: { matchId, status: 'PENDING' }, select: { id: true } });
  let expired = 0;
  for (const { id } of pending) {
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.challenge.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
      if (claimed.count !== 1) return false;
      const c = await tx.challenge.findUniqueOrThrow({ where: { id } });
      await credit(tx, c.senderId, c.wagerAmountCents, 'REFUND', { challengeId: id }, reason);
      await refundFollows(tx, id, reason);
      return true;
    });
    if (done) expired++;
  }
  return expired;
}

/** Decline a PENDING challenge (receiver only): refund the sender and any backers. Runs inside the caller's tx. */
export async function declineChallengeTx(tx: Tx, challengeId: string, receiverId: string): Promise<void> {
  const claimed = await tx.challenge.updateMany({
    where: { id: challengeId, status: 'PENDING', receiverId },
    data: { status: 'DECLINED' },
  });
  if (claimed.count !== 1) throw new DomainError(409, 'Challenge is no longer pending');
  const c = await tx.challenge.findUniqueOrThrow({ where: { id: challengeId } });
  await credit(tx, c.senderId, c.wagerAmountCents, 'REFUND', { challengeId }, 'Refund: challenge declined');
  await refundFollows(tx, challengeId, 'Refund: challenge declined');
}

// ─── Group pools ──────────────────────────────────────────────────────────────

async function resolveGroup(gcId: string, match: MatchResultData): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const pool = await tx.groupChallenge.findUnique({ where: { id: gcId }, select: { market: true } });
    const outcome = pool && marketOutcome(pool.market, match);
    if (!outcome) return false; // goal market without a recorded score — stays OPEN/CLOSED
    const claimed = await tx.groupChallenge.updateMany({
      where: { id: gcId, status: { in: ['OPEN', 'CLOSED'] } },
      data: { status: 'RESOLVED' },
    });
    if (claimed.count !== 1) return false;

    const gc = await tx.groupChallenge.findUniqueOrThrow({ where: { id: gcId }, include: { entries: true } });
    const refs = { groupChallengeId: gc.id };
    const winners = gc.entries.filter((e) => e.prediction === outcome);

    if (!winners.length) {
      for (const e of gc.entries) {
        await tx.groupChallengeEntry.update({ where: { id: e.id }, data: { result: 'REFUNDED', payoutCents: e.amountCents } });
        await credit(tx, e.userId, e.amountCents, 'REFUND', refs, `Refund: ${gc.title} (no correct predictions)`);
      }
      return true;
    }

    const potCents = gc.entries.reduce((s, e) => s + e.amountCents, 0);
    const shares = splitProRata(winners, potCents - feeOf(potCents));
    const paidCents = shares.reduce((s, c) => s + c, 0);

    for (const e of gc.entries) {
      const i = winners.indexOf(e);
      if (i >= 0) {
        await tx.groupChallengeEntry.update({ where: { id: e.id }, data: { result: 'WON', payoutCents: shares[i] } });
        await credit(tx, e.userId, shares[i], 'WINNING', refs, `Won: ${gc.title}`);
      } else {
        await tx.groupChallengeEntry.update({ where: { id: e.id }, data: { result: 'LOST', payoutCents: 0 } });
      }
    }
    await creditPlatform(tx, potCents - paidCents, 'PLATFORM_FEE', refs, `Platform fee (10%): ${gc.title}`);
    return true;
  });
}

/** Cancel an OPEN/CLOSED group pool and refund every entry. Idempotent. */
export async function cancelGroupChallenge(gcId: string, reason: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.groupChallenge.updateMany({
      where: { id: gcId, status: { in: ['OPEN', 'CLOSED'] } },
      data: { status: 'CANCELLED' },
    });
    if (claimed.count !== 1) return false;
    const entries = await tx.groupChallengeEntry.findMany({ where: { groupChallengeId: gcId, result: null } });
    for (const e of entries) {
      await tx.groupChallengeEntry.update({ where: { id: e.id }, data: { result: 'REFUNDED', payoutCents: e.amountCents } });
      await credit(tx, e.userId, e.amountCents, 'REFUND', { groupChallengeId: gcId }, reason);
    }
    return true;
  });
}

// ─── Match-level entry points ─────────────────────────────────────────────────

/**
 * Single settlement entry point for a finished match (poller, manual result, admin resolve,
 * recovery sweep). Idempotent: calling it again only picks up whatever is still unsettled.
 */
export async function settleMatch(matchId: string): Promise<SettlementSummary> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match || match.status !== 'FINISHED') return { expired: 0, oneVsOne: 0, group: 0, publicFollows: 0 };
  const label = `${match.homeTeam} vs ${match.awayTeam}`;

  const expired = await expirePendingChallenges(matchId, 'Expired: match finished before acceptance');

  let oneVsOne = 0;
  const accepted = await prisma.challenge.findMany({ where: { matchId, status: 'ACCEPTED' }, select: { id: true } });
  for (const { id } of accepted) if (await resolveChallenge(id, match, label)) oneVsOne++;

  let group = 0;
  const gcs = await prisma.groupChallenge.findMany({ where: { matchId, status: { in: ['OPEN', 'CLOSED'] } }, select: { id: true } });
  for (const { id } of gcs) if (await resolveGroup(id, match)) group++;

  // Recovery: resolved challenges whose backers were never settled (crash, legacy draw, or the
  // old PROCESSING bug). Legacy results of 'DRAW' have no winner, so backers are refunded.
  let publicFollows = 0;
  const orphaned = await prisma.challenge.findMany({
    where: { matchId, status: 'RESOLVED', follows: { some: UNSETTLED_FOLLOW } },
    select: { id: true, result: true, senderId: true, receiverId: true },
  });
  for (const c of orphaned) {
    const winner = c.result === 'SENDER_WON' ? c.senderId : c.result === 'RECEIVER_WON' ? c.receiverId : null;
    publicFollows += await prisma.$transaction((tx) => settleFollows(tx, c.id, winner));
  }

  return { expired, oneVsOne, group, publicFollows };
}

/**
 * Void everything on a cancelled / abandoned match: expire pending challenges, refund both
 * stakes of accepted ones (status CANCELLED, result VOID), refund group entries and backers.
 */
export async function voidMatch(matchId: string, reason = 'Refund: match cancelled'): Promise<VoidSummary> {
  const expired = await expirePendingChallenges(matchId, reason);

  let oneVsOne = 0;
  const accepted = await prisma.challenge.findMany({ where: { matchId, status: 'ACCEPTED' }, select: { id: true } });
  for (const { id } of accepted) {
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.challenge.updateMany({
        where: { id, status: 'ACCEPTED' },
        data: { status: 'CANCELLED', result: 'VOID' },
      });
      if (claimed.count !== 1) return false;
      const c = await tx.challenge.findUniqueOrThrow({ where: { id } });
      await credit(tx, c.senderId, c.wagerAmountCents, 'REFUND', { challengeId: id }, reason);
      await credit(tx, c.receiverId, c.wagerAmountCents, 'REFUND', { challengeId: id }, reason);
      await refundFollows(tx, id, reason);
      return true;
    });
    if (done) oneVsOne++;
  }

  let group = 0;
  const gcs = await prisma.groupChallenge.findMany({ where: { matchId, status: { in: ['OPEN', 'CLOSED'] } }, select: { id: true } });
  for (const { id } of gcs) if (await cancelGroupChallenge(id, reason)) group++;

  return { expired, oneVsOne, group };
}

/**
 * Recovery sweep: settle or void matches that reached a final state but still hold live
 * stakes — e.g. the process crashed between saving FINISHED and settling. Safe to run often.
 */
export async function reconcileClosedMatches(): Promise<{ settled: number; voided: number }> {
  const live = {
    OR: [
      { challenges: { some: { status: { in: ['PENDING', 'ACCEPTED'] } } } },
      { challenges: { some: { status: 'RESOLVED', follows: { some: UNSETTLED_FOLLOW } } } },
      { groupChallenges: { some: { status: { in: ['OPEN', 'CLOSED'] } } } },
    ],
  };
  const finished = await prisma.match.findMany({ where: { status: 'FINISHED', ...live } });
  for (const m of finished) await settleMatch(m.id);
  const cancelled = await prisma.match.findMany({ where: { status: 'CANCELLED', ...live } });
  for (const m of cancelled) await voidMatch(m.id);
  return { settled: finished.length, voided: cancelled.length };
}

/** True once kickoff time has passed — independent of how fresh the cached match status is. */
export function hasKickedOff(startTime: Date, now = new Date()): boolean {
  return new Date(startTime).getTime() <= now.getTime();
}

