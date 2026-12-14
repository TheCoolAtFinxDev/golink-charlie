import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHmac } from 'crypto';
import { api, prisma, resetDb, makeUser, balance, expectBooksBalance, TestUser } from './helpers';
import {
  setPaymentProvider, reconcilePayments, normalizePhone, verifyWebhookSignature, applyStatus,
} from '../src/lib/payments/service';
import { PaymentProvider, ProviderPaymentRequest, ProviderResult, ProviderRejected } from '../src/lib/payments/provider';
import { GolinkTransactProvider } from '../src/lib/payments/golinkTransact';

/** Scriptable provider: queue submit outcomes, set status per ref, record every request. */
class FakeProvider implements PaymentProvider {
  readonly name = 'GOLINK_TRANSACT' as const;
  submits: ProviderPaymentRequest[] = [];
  next: Array<ProviderResult | Error> = [];
  statuses = new Map<string, ProviderResult>();
  async submit(req: ProviderPaymentRequest) {
    this.submits.push(req);
    const n = this.next.shift() ?? { providerRef: `ref_${req.idempotencyKey}`, status: 'PROCESSING' as const };
    if (n instanceof Error) throw n;
    return n;
  }
  async status(ref: string) {
    return this.statuses.get(ref) ?? { providerRef: ref, status: 'PROCESSING' as const };
  }
}

const SECRET = 'whsec_test_secret';
function webhook(body: object, secret = SECRET) {
  const raw = JSON.stringify(body);
  const sig = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  return api().post('/api/payments/webhooks/golink-transact')
    .set('Content-Type', 'application/json').set('X-Golink-Signature', sig).set('X-Golink-Event', 'payment.succeeded')
    .send(raw);
}

let fake: FakeProvider;
let user: TestUser, verified: TestUser;

beforeEach(async () => {
  await resetDb();
  fake = new FakeProvider();
  setPaymentProvider(fake);
  process.env.GOLINK_TRANSACT_WEBHOOK_SECRET = SECRET;
  user = await makeUser({ balance: 0 });
  verified = await makeUser({ balance: 100, verified: true });
});
afterEach(() => {
  setPaymentProvider(undefined);
  vi.restoreAllMocks();
});

describe('deposits', () => {
  it('async deposit: nothing credited until the provider confirms; webhook credits exactly once', async () => {
    const r = await api().post('/api/users/deposit').set(...user.auth).send({ amount: 50.25, phone: '5012 3456', rail: 'MPESA' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: 'PROCESSING', amount: 50.25, phone: '26650123456', winningsBalance: 0 });
    expect(r.body.idempotencyKey).toBeUndefined();
    expect(fake.submits[0]).toMatchObject({ direction: 'DEPOSIT', rail: 'MPESA', amountCents: 5025, currency: 'LSL' });
    expect(await balance(user.id)).toBe(0);

    const ref = (await prisma.payment.findFirstOrThrow()).providerRef as string;
    fake.statuses.set(ref, { providerRef: ref, status: 'SUCCEEDED' });
    const body = { event: 'payment.succeeded', data: { id: ref, status: 'SUCCEEDED' } };
    expect((await webhook(body)).status).toBe(200);
    expect((await webhook(body)).status).toBe(200); // retry delivery
    await reconcilePayments(0); // and the reconciler racing it
    expect(await balance(user.id)).toBe(50.25);
    const p = await prisma.payment.findFirstOrThrow();
    expect(p.status).toBe('SUCCEEDED');
    expect(await prisma.transaction.count({ where: { paymentId: p.id, type: 'DEPOSIT' } })).toBe(1);
    await expectBooksBalance();
  });

  it('webhook body is not trusted — status is re-read from the provider', async () => {
    await api().post('/api/users/deposit').set(...user.auth).send({ amount: 20, phone: '26650123456', rail: 'ECOCASH' });
    const ref = (await prisma.payment.findFirstOrThrow()).providerRef as string;
    // Body claims success, provider still says PROCESSING
    await webhook({ event: 'payment.succeeded', data: { id: ref, status: 'SUCCEEDED' } });
    expect(await balance(user.id)).toBe(0);
  });

  it('rejects webhooks with a bad signature', async () => {
    await api().post('/api/users/deposit').set(...user.auth).send({ amount: 20, phone: '26650123456', rail: 'MPESA' });
    const ref = (await prisma.payment.findFirstOrThrow()).providerRef as string;
    fake.statuses.set(ref, { providerRef: ref, status: 'SUCCEEDED' });
    const r = await webhook({ data: { id: ref } }, 'wrong-secret');
    expect(r.status).toBe(401);
    expect(await balance(user.id)).toBe(0);
  });

  it('failed deposit credits nothing', async () => {
    await api().post('/api/users/deposit').set(...user.auth).send({ amount: 20, phone: '26650123456', rail: 'MPESA' });
    const p = await prisma.payment.findFirstOrThrow();
    fake.statuses.set(p.providerRef!, { providerRef: p.providerRef!, status: 'FAILED', reason: 'Customer cancelled' });
    const r = await api().get(`/api/payments/${p.id}`).set(...user.auth);
    expect(r.body).toMatchObject({ status: 'FAILED', failureReason: 'Customer cancelled', winningsBalance: 0 });
    await expectBooksBalance();
  });

  it('legacy confirm endpoint maps SUCCEEDED → COMPLETED', async () => {
    const d = await api().post('/api/users/deposit').set(...user.auth).send({ amount: 10, phone: '26650123456', rail: 'MPESA' });
    const p = await prisma.payment.findFirstOrThrow();
    fake.statuses.set(p.providerRef!, { providerRef: p.providerRef!, status: 'SUCCEEDED' });
    const r = await api().get(`/api/users/deposit/confirm/${d.body.requestId}`).set(...user.auth);
    expect(r.body).toMatchObject({ status: 'COMPLETED', winningsBalance: 10 });
  });

  it('requires a date of birth on file (legacy accounts)', async () => {
    await prisma.user.update({ where: { id: user.id }, data: { dateOfBirth: null } });
    const r = await api().post('/api/users/deposit').set(...user.auth).send({ amount: 10, phone: '26650123456', rail: 'MPESA' });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('DOB_REQUIRED');
  });

  it('validates amount, phone and rail', async () => {
    const bad = [
      { amount: 10.555, phone: '26650123456', rail: 'MPESA' },
      { amount: 10, phone: '123', rail: 'MPESA' },
      { amount: 10, phone: '26650123456', rail: 'CARD' },
      { amount: 0.5, phone: '26650123456', rail: 'MPESA' },
    ];
    for (const b of bad) expect((await api().post('/api/users/deposit').set(...user.auth).send(b)).status).toBe(400);
    expect(fake.submits).toHaveLength(0);
  });

  it('not configured → 503', async () => {
    setPaymentProvider(null);
    const r = await api().post('/api/users/deposit').set(...user.auth).send({ amount: 10, phone: '26650123456', rail: 'MPESA' });
    expect(r.status).toBe(503);
  });
});

describe('withdrawals', () => {
  it('holds funds immediately; success keeps them out', async () => {
    const r = await api().post('/api/users/withdraw').set(...verified.auth).send({ amount: 40, phone: '62227190', rail: 'MPESA' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: 'PROCESSING', winningsBalance: 60 });
    expect(fake.submits[0]).toMatchObject({ direction: 'WITHDRAWAL', rail: 'MPESA', amountCents: 4000, phone: '26662227190' });
    const p = await prisma.payment.findFirstOrThrow();
    fake.statuses.set(p.providerRef!, { providerRef: p.providerRef!, status: 'SUCCEEDED' });
    await reconcilePayments(0);
    expect(await balance(verified.id)).toBe(60);
    await expectBooksBalance();
  });

  it('failed payout is refunded exactly once', async () => {
    await api().post('/api/users/withdraw').set(...verified.auth).send({ amount: 40, phone: '62227190', rail: 'MPESA' });
    const p = await prisma.payment.findFirstOrThrow();
    fake.statuses.set(p.providerRef!, { providerRef: p.providerRef!, status: 'FAILED', reason: 'Wallet limit exceeded' });
    await Promise.all([reconcilePayments(0), api().get(`/api/payments/${p.id}`).set(...verified.auth)]);
    await reconcilePayments(0);
    expect(await balance(verified.id)).toBe(100);
    expect(await prisma.transaction.count({ where: { paymentId: p.id, type: 'WITHDRAWAL_REVERSAL' } })).toBe(1);
    await expectBooksBalance();
  });

  it('two status updates applied at once still move money once (claim guard)', async () => {
    await api().post('/api/users/withdraw').set(...verified.auth).send({ amount: 40, phone: '62227190', rail: 'MPESA' });
    const p = await prisma.payment.findFirstOrThrow();
    const failed = { providerRef: p.providerRef!, status: 'FAILED' as const, reason: 'x' };
    await Promise.all([applyStatus(p.id, failed), applyStatus(p.id, failed), applyStatus(p.id, failed)]);
    expect(await balance(verified.id)).toBe(100);
    await expectBooksBalance();
  });

  it('definitive provider rejection (4xx) fails and refunds immediately', async () => {
    fake.next.push(new ProviderRejected('No active PSP config for rail', 422));
    const r = await api().post('/api/users/withdraw').set(...verified.auth).send({ amount: 40, phone: '62227190', rail: 'MPESA' });
    expect(r.status).toBe(402);
    expect(r.body.status).toBe('FAILED');
    expect(await balance(verified.id)).toBe(100);
    await expectBooksBalance();
  });

  it('unknown outcome (timeout) keeps funds held and resubmits with the SAME idempotency key', async () => {
    fake.next.push(new Error('timeout of 30000ms exceeded'));
    const r = await api().post('/api/users/withdraw').set(...verified.auth).send({ amount: 40, phone: '62227190', rail: 'MPESA' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('PENDING');
    expect(await balance(verified.id)).toBe(60); // held, not refunded — the payout may have gone out
    fake.next.push({ providerRef: 'ref_after_retry', status: 'SUCCEEDED' });
    await reconcilePayments(0);
    expect(fake.submits).toHaveLength(2);
    expect(fake.submits[1].idempotencyKey).toBe(fake.submits[0].idempotencyKey);
    expect((await prisma.payment.findFirstOrThrow()).status).toBe('SUCCEEDED');
    expect(await balance(verified.id)).toBe(60);
    await expectBooksBalance();
  });

  it('same requestId twice → one payment, one debit', async () => {
    const body = { amount: 40, phone: '62227190', rail: 'MPESA', requestId: 'tap-1234-abcd' };
    await api().post('/api/users/withdraw').set(...verified.auth).send(body);
    await api().post('/api/users/withdraw').set(...verified.auth).send(body);
    expect(await prisma.payment.count()).toBe(1);
    expect(await balance(verified.id)).toBe(60);
  });

  it('EcoCash withdrawal goes out via C-Pay cross-network', async () => {
    await api().post('/api/users/withdraw').set(...verified.auth).send({ amount: 10, phone: '62227190', rail: 'ECOCASH' });
    expect(fake.submits[0]).toMatchObject({ rail: 'CPAY', walletOperator: 'ecocash' });
  });

  it('insufficient balance → 400, nothing created', async () => {
    const r = await api().post('/api/users/withdraw').set(...verified.auth).send({ amount: 500, phone: '62227190', rail: 'MPESA' });
    expect(r.status).toBe(400);
    expect(await prisma.payment.count()).toBe(0);
    expect(fake.submits).toHaveLength(0);
  });

  it('unverified users cannot withdraw', async () => {
    const r = await api().post('/api/users/withdraw').set(...user.auth).send({ amount: 10, phone: '62227190', rail: 'MPESA' });
    expect(r.status).toBe(403);
  });
});

describe('Golink Transact adapter (request shapes per the sandbox OpenAPI spec)', () => {
  const base: ProviderPaymentRequest = {
    paymentId: 'pay-1', idempotencyKey: 'charlie:dep:u1:k', direction: 'DEPOSIT', rail: 'MPESA', amountCents: 1000,
    currency: 'LSL', phone: '26662227190', name: 'Test User', description: 'GoLink wallet top-up', userId: 'u1',
  };

  it('deposit → DEBIT with payer phone, amountMinor, no payee', () => {
    const b = new GolinkTransactProvider('glk_test_x').buildBody(base);
    expect(b).toMatchObject({ direction: 'DEBIT', rail: 'MPESA', idempotencyKey: 'charlie:dep:u1:k', amountMinor: 1000, currency: 'LSL', sourceReference: 'pay-1', payer: { phone: '26662227190', name: 'Test User' } });
    expect((b as any).payee).toBeUndefined();
  });

  it('withdrawal → CREDIT with payee phone (+ walletOperator for C-Pay cross-network)', () => {
    const b = new GolinkTransactProvider('glk_test_x').buildBody({ ...base, direction: 'WITHDRAWAL', rail: 'CPAY', walletOperator: 'ecocash' });
    expect(b).toMatchObject({ direction: 'CREDIT', rail: 'CPAY', payee: { phone: '26662227190', name: 'Test User', walletOperator: 'ecocash' } });
  });

  it('sends X-Api-Key, maps status, 422 → ProviderRejected, network error → rethrow', async () => {
    const p = new GolinkTransactProvider('glk_test_key');
    expect(p.http.defaults.headers['X-Api-Key']).toBe('glk_test_key');
    const post = vi.spyOn(p.http, 'post');
    post.mockResolvedValueOnce({ data: { id: 'tx-1', status: 'PROCESSING' } } as any);
    expect(await p.submit(base)).toEqual({ providerRef: 'tx-1', status: 'PROCESSING', reason: undefined });
    post.mockRejectedValueOnce({ response: { status: 422, data: { message: 'No active PSP config' } } });
    await expect(p.submit(base)).rejects.toBeInstanceOf(ProviderRejected);
    post.mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(p.submit(base)).rejects.not.toBeInstanceOf(ProviderRejected);
    vi.spyOn(p.http, 'get').mockResolvedValueOnce({ data: { id: 'tx-1', status: 'FAILED', executions: [{ status: 'FAILED', failureReason: 'Insufficient funds' }] } } as any);
    expect(await p.status('tx-1')).toMatchObject({ status: 'FAILED', reason: 'Insufficient funds' });
  });
});

describe('helpers', () => {
  it('normalizePhone', () => {
    expect(normalizePhone('5012 3456')).toBe('26650123456');
    expect(normalizePhone('+266 6222 7190')).toBe('26662227190');
    expect(normalizePhone('26350123456')).toBeNull();
    expect(normalizePhone('123')).toBeNull();
  });
  it('verifyWebhookSignature is exact', () => {
    const raw = Buffer.from('{"a":1}');
    const sig = 'sha256=' + createHmac('sha256', 's').update(raw).digest('hex');
    expect(verifyWebhookSignature(raw, sig, 's')).toBe(true);
    expect(verifyWebhookSignature(raw, sig, 't')).toBe(false);
    expect(verifyWebhookSignature(raw, sig.slice(0, -1), 's')).toBe(false);
    expect(verifyWebhookSignature(raw, sig, '')).toBe(false);
  });
});
