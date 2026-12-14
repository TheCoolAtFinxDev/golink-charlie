import axios, { AxiosInstance } from 'axios';
import { PaymentProvider, ProviderPaymentRequest, ProviderResult, ProviderRejected, ProviderStatus } from './provider';

/**
 * Golink Transact — payment orchestration API 2.0
 * Docs: https://sandbox.transact.golink.co.ls/api/docs
 *
 *   POST /payments        DEBIT = collect (deposit, C2B USSD push), CREDIT = disburse (withdrawal, B2C)
 *   GET  /payments/:id    authoritative status
 * Auth: X-Api-Key (glk_test_… sandbox / glk_live_… production). Amounts in minor units (lisente).
 * Mobile-money rails are asynchronous: the response is PROCESSING and the final status comes via
 * webhook (payment.succeeded / payment.failed) or GET /payments/:id. Per the docs, an unknown
 * outcome is never treated as failure — the same idempotencyKey is reused until it resolves.
 */

export const TRANSACT_SANDBOX_URL = 'https://sandbox.transact.golink.co.ls/api';

const MERCHANT_NAME = process.env.GOLINK_TRANSACT_MERCHANT_NAME ?? 'GoLink Fan Challenge';

function mapStatus(s: string | undefined): ProviderStatus {
  switch ((s ?? '').toUpperCase()) {
    case 'SUCCEEDED': return 'SUCCEEDED';
    case 'FAILED': return 'FAILED';
    case 'CANCELLED': return 'CANCELLED';
    case 'PROCESSING': return 'PROCESSING';
    default: return 'PENDING';
  }
}

function toResult(data: any): ProviderResult {
  const status = mapStatus(data?.status);
  const lastExec = Array.isArray(data?.executions) ? data.executions[data.executions.length - 1] : undefined;
  const reason = status === 'FAILED' || status === 'CANCELLED'
    ? (data?.failureReason ?? lastExec?.failureReason ?? lastExec?.errorMessage ?? data?.statusReason ?? `Payment ${status.toLowerCase()}`)
    : undefined;
  return { providerRef: data?.id, status, reason };
}

export class GolinkTransactProvider implements PaymentProvider {
  readonly name = 'GOLINK_TRANSACT' as const;
  readonly http: AxiosInstance;

  constructor(apiKey: string, baseURL = TRANSACT_SANDBOX_URL) {
    this.http = axios.create({
      baseURL,
      timeout: 30_000,
      headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    });
  }

  /** Request body exactly as CreatePaymentDto in the Transact OpenAPI spec. */
  buildBody(req: ProviderPaymentRequest) {
    const base = {
      rail: req.rail,
      idempotencyKey: req.idempotencyKey,
      amountMinor: req.amountCents,
      currency: req.currency,
      sourceReference: req.paymentId,
      description: req.description,
      metadata: { app: 'golink-charlie', userId: req.userId, paymentId: req.paymentId },
    };
    if (req.direction === 'DEPOSIT') {
      // Collection (C2B): USSD push to the customer's phone. payee is set by the gateway.
      return { ...base, direction: 'DEBIT', payer: { phone: req.phone, name: req.name } };
    }
    // Disbursement (B2C) to the customer's wallet.
    const payee: Record<string, string> = { phone: req.phone, name: req.name };
    if (req.walletOperator) payee.walletOperator = req.walletOperator;
    return { ...base, direction: 'CREDIT', payer: { name: MERCHANT_NAME }, payee };
  }

  async submit(req: ProviderPaymentRequest): Promise<ProviderResult> {
    try {
      const res = await this.http.post('/payments', this.buildBody(req));
      return toResult(res.data);
    } catch (err: any) {
      const code = err?.response?.status as number | undefined;
      const msg = err?.response?.data?.message ?? err?.message ?? 'Payment provider error';
      // 400/401/403/409/422 are definitive refusals — nothing was charged or sent.
      // (409 = same key, different intent: our keys are per-Payment, so this is a bug, not a retry case.)
      if (code && code >= 400 && code < 500 && code !== 408 && code !== 429) {
        throw new ProviderRejected(Array.isArray(msg) ? msg.join('; ') : String(msg), code);
      }
      throw err; // timeout / 5xx / network → outcome unknown; caller keeps the Payment open
    }
  }

  async status(providerRef: string): Promise<ProviderResult> {
    const res = await this.http.get(`/payments/${encodeURIComponent(providerRef)}`);
    return toResult(res.data);
  }
}
