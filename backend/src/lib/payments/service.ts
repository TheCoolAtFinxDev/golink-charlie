import { createHmac, timingSafeEqual } from 'crypto';
import prisma from '../prisma';
import { DomainError, debit, fmt } from '../money';
import { credit } from '../settlement';
import { GolinkTransactProvider, TRANSACT_SANDBOX_URL } from './golinkTransact';
import { MockProvider } from './mock';
import { FINAL_STATUSES, PaymentProvider, ProviderRejected, ProviderResult } from './provider';

/**
 * Deposits and withdrawals. All amounts are integer cents.
 *
 * Money moves only on claimed Payment status transitions (updateMany + count === 1):
 *   DEPOSIT     PENDING/PROCESSING → SUCCEEDED   credit balance  (ledger: DEPOSIT +x)
 *   WITHDRAWAL  request                          debit balance   (ledger: WITHDRAWAL −x, funds held)
 *   WITHDRAWAL  PENDING/PROCESSING → FAILED      refund balance  (ledger: WITHDRAWAL_REVERSAL +x)
 * Every path is idempotent: webhooks, client polling and the background reconciler can all
 * race on the same payment and money still moves exactly once.
 *
 * Unknown outcomes (timeouts, 5xx) are never treated as failures: the Payment stays open and is
 * resubmitted with the SAME idempotency key, or queried, until the provider gives a final status.
 */

export const MIN_DEPOSIT_CENTS = 100; // M 1.00
export const MIN_WITHDRAWAL_CENTS = 500; // M 5.00
export const DEPOSIT_RAILS = ['MPESA', 'ECOCASH', 'CPAY'] as const;
// EcoCash cannot disburse; an EcoCash withdrawal goes out via C-Pay cross-network.
export const WITHDRAWAL_RAILS = ['MPESA', 'CPAY', 'ECOCASH'] as const;

let override: PaymentProvider | null | undefined;
let cached: { key: string; provider: PaymentProvider | null } | undefined;

/** Test hook: force a provider (or null = "not configured"). Pass undefined to reset. */
export function setPaymentProvider(p: PaymentProvider | null | undefined) {
  override = p;
}

export function getPaymentProvider(): PaymentProvider | null {
  if (override !== undefined) return override;
  const key = `${process.env.PAYMENTS_MOCK}|${process.env.GOLINK_TRANSACT_API_KEY}|${process.env.GOLINK_TRANSACT_BASE_URL}`;
  if (cached?.key !== key) {
    let provider: PaymentProvider | null = null;
    if (process.env.PAYMENTS_MOCK === 'true') provider = new MockProvider();
    else if (process.env.GOLINK_TRANSACT_API_KEY) {
      provider = new GolinkTransactProvider(process.env.GOLINK_TRANSACT_API_KEY, process.env.GOLINK_TRANSACT_BASE_URL || TRANSACT_SANDBOX_URL);
    }
    cached = { key, provider };
  }
  return cached.provider;
}

/** Lesotho MSISDN → 266XXXXXXXX. Accepts "5012 3456", "+266 5012 3456", "26650123456". */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const d = raw.replace(/\D/g, '');
  const full = d.length === 8 ? `266${d}` : d;
  return /^266\d{8}$/.test(full) ? full : null;
}

async function payerName(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, include: { verificationRequest: true } });
  if (u?.verificationRequest?.status === 'APPROVED') return u.verificationRequest.fullName;
  return u?.username ?? 'GoLink customer';
}

// ─── Starting payments ────────────────────────────────────────────────────────

/** Idempotency key per Payment. A client-supplied requestId makes retries/double-taps return the same Payment. */
function keyFor(userId: string, kind: 'dep' | 'wd', requestId?: string) {
  return requestId
    ? `charlie:${kind}:${userId}:${requestId}`
    : `charlie:${kind}:${userId}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

async function byRequestId(userId: string, kind: 'dep' | 'wd', requestId?: string) {
  if (!requestId) return null;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) throw new DomainError(400, 'requestId must be 8–64 letters, digits, - or _');
  return prisma.payment.findUnique({ where: { idempotencyKey: keyFor(userId, kind, requestId) } });
}

export async function startDeposit(userId: string, amountCents: number, rail: string, phone: string, requestId?: string) {
  const existing = await byRequestId(userId, 'dep', requestId);
  if (existing) return existing;
  const provider = getPaymentProvider();
  if (!provider) throw new DomainError(503, 'Deposits are not available right now');
  if (!DEPOSIT_RAILS.includes(rail as any)) throw new DomainError(400, `rail must be one of: ${DEPOSIT_RAILS.join(', ')}`);
  if (amountCents < MIN_DEPOSIT_CENTS) throw new DomainError(400, `Minimum deposit is ${fmt(MIN_DEPOSIT_CENTS)}`);

  const payment = await prisma.payment.create({
    data: {
      userId, direction: 'DEPOSIT', rail, amountCents, phone, provider: provider.name,
      idempotencyKey: keyFor(userId, 'dep', requestId),
    },
  });
  return submitPayment(payment.id);
}

export async function startWithdrawal(userId: string, amountCents: number, rail: string, phone: string, requestId?: string) {
  const existing = await byRequestId(userId, 'wd', requestId);
  if (existing) return existing;
  const provider = getPaymentProvider();
  if (!provider) throw new DomainError(503, 'Withdrawals are not available right now');
  if (!WITHDRAWAL_RAILS.includes(rail as any)) throw new DomainError(400, `rail must be one of: ${WITHDRAWAL_RAILS.join(', ')}`);
  if (amountCents < MIN_WITHDRAWAL_CENTS) throw new DomainError(400, `Minimum withdrawal is ${fmt(MIN_WITHDRAWAL_CENTS)}`);

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isVerified: true } });
  if (!user?.isVerified) throw new DomainError(403, 'Verify your identity (KYC) before withdrawing');

  // EcoCash has no disbursement API — route via C-Pay cross-network into the EcoCash wallet.
  const [providerRail, walletOperator] = rail === 'ECOCASH' ? ['CPAY', 'ecocash'] : [rail, null];

  // Hold the funds and create the Payment atomically.
  const payment = await prisma.$transaction(async (tx) => {
    await debit(tx, userId, amountCents, `Insufficient balance. Available balance is lower than ${fmt(amountCents)}`);
    const p = await tx.payment.create({
      data: {
        userId, direction: 'WITHDRAWAL', rail: providerRail, walletOperator, amountCents, phone, provider: provider.name,
        idempotencyKey: keyFor(userId, 'wd', requestId),
      },
    });
    await tx.transaction.create({
      data: { userId, type: 'WITHDRAWAL', amountCents: -amountCents, paymentId: p.id, description: `Withdrawal to ${rail} ${phone}` },
    });
    return p;
  });
  return submitPayment(payment.id);
}

/** Submit (or idempotently resubmit) an open Payment and apply whatever status comes back. */
async function submitPayment(paymentId: string) {
  const provider = getPaymentProvider();
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (!provider || FINAL_STATUSES.includes(p.status as any)) return p;

  let result: ProviderResult;
  try {
    result = await provider.submit({
      paymentId: p.id,
      idempotencyKey: p.idempotencyKey,
      direction: p.direction as 'DEPOSIT' | 'WITHDRAWAL',
      rail: p.rail,
      walletOperator: p.walletOperator,
      amountCents: p.amountCents,
      currency: p.currency,
      phone: p.phone,
      name: await payerName(p.userId),
      description: p.direction === 'DEPOSIT' ? 'GoLink wallet top-up' : 'GoLink winnings withdrawal',
      userId: p.userId,
    });
  } catch (err) {
    if (err instanceof ProviderRejected) {
      return applyStatus(p.id, { status: 'FAILED', reason: err.message });
    }
    // Unknown outcome — keep it open; the reconciler resubmits with the same key.
    console.warn(`[payments] submit ${p.id} outcome unknown:`, (err as Error).message);
    await prisma.payment.update({ where: { id: p.id }, data: { lastCheckedAt: new Date() } });
    return prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
  }
  return applyStatus(p.id, result);
}

// ─── Applying provider status (the only place payment money moves after the request) ─

export async function applyStatus(paymentId: string, r: ProviderResult) {
  const open = { in: ['PENDING', 'PROCESSING'] };
  const now = new Date();

  if (r.status === 'PENDING' || r.status === 'PROCESSING') {
    await prisma.payment.updateMany({
      where: { id: paymentId, status: open },
      data: { status: r.status, lastCheckedAt: now, ...(r.providerRef ? { providerRef: r.providerRef } : {}) },
    });
    return prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  }

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({
      where: { id: paymentId, status: open },
      data: {
        status: r.status, settledAt: now, lastCheckedAt: now, failureReason: r.reason ?? null,
        ...(r.providerRef ? { providerRef: r.providerRef } : {}),
      },
    });
    if (claimed.count !== 1) return; // already final — webhook/poll/reconciler raced, nothing to do
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });

    if (p.direction === 'DEPOSIT' && r.status === 'SUCCEEDED') {
      await credit(tx, p.userId, p.amountCents, 'DEPOSIT', { paymentId: p.id }, `${p.rail} deposit from ${p.phone}`);
    }
    if (p.direction === 'WITHDRAWAL' && r.status !== 'SUCCEEDED') {
      await credit(tx, p.userId, p.amountCents, 'WITHDRAWAL_REVERSAL', { paymentId: p.id }, `Withdrawal ${r.status.toLowerCase()}: ${r.reason ?? 'refunded'}`);
    }
  });
  return prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
}

/** Bring one payment up to date with the provider. Safe to call any time, from anywhere. */
export async function refreshPayment(paymentId: string) {
  const provider = getPaymentProvider();
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (!provider || FINAL_STATUSES.includes(p.status as any)) return p;
  if (!p.providerRef) return submitPayment(p.id); // never reached the provider (or we never heard back)
  try {
    return applyStatus(p.id, await provider.status(p.providerRef));
  } catch (err) {
    console.warn(`[payments] status ${p.id} failed:`, (err as Error).message);
    return p;
  }
}

/** Background reconciler: every open payment older than a minute gets refreshed. */
export async function reconcilePayments(olderThanMs = 60_000): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const open = await prisma.payment.findMany({
    where: { status: { in: ['PENDING', 'PROCESSING'] }, updatedAt: { lte: cutoff } },
    select: { id: true },
    take: 100,
    orderBy: { updatedAt: 'asc' },
  });
  for (const { id } of open) await refreshPayment(id);
  return open.length;
}

// ─── Webhook (Golink Transact → Charlie) ───────────────────────────────────────

/** Verify `X-Golink-Signature: sha256=<hex hmac of raw body>` in constant time. */
export function verifyWebhookSignature(rawBody: Buffer | undefined, header: unknown, secret: string): boolean {
  if (!rawBody || typeof header !== 'string' || !secret) return false;
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'));
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Handle a verified webhook. The event body only tells us WHICH payment changed; the status is
 * always re-read from the provider API (never trusted from the body).
 */
export async function handleWebhook(body: any): Promise<{ matched: boolean }> {
  const d = body?.data ?? body?.payment ?? body;
  const ref = d?.id ?? d?.paymentId;
  const ourId = d?.sourceReference ?? d?.metadata?.paymentId;
  const p = await prisma.payment.findFirst({
    where: { OR: [...(ref ? [{ providerRef: String(ref) }] : []), ...(ourId ? [{ id: String(ourId) }] : [])] },
  });
  if (!p) return { matched: false };
  if (!p.providerRef && ref) await prisma.payment.updateMany({ where: { id: p.id, providerRef: null }, data: { providerRef: String(ref) } });
  await refreshPayment(p.id);
  return { matched: true };
}
