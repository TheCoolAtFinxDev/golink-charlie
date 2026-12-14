/**
 * Payment provider abstraction. Charlie talks to exactly one provider at a time:
 *   - GolinkTransactProvider — Golink Transact payment orchestration API (sandbox/production)
 *   - MockProvider           — UAT only (PAYMENTS_MOCK=true): every payment succeeds instantly
 * Later: a GSMA Mobile Money adapter for Golink Wallet can implement the same interface.
 */

export type ProviderStatus = 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export const FINAL_STATUSES: ProviderStatus[] = ['SUCCEEDED', 'FAILED', 'CANCELLED'];

export interface ProviderPaymentRequest {
  paymentId: string;          // our Payment.id — sent as sourceReference
  idempotencyKey: string;     // stable per Payment; resubmitting with it never double-charges
  direction: 'DEPOSIT' | 'WITHDRAWAL';
  rail: string;               // MPESA | ECOCASH | CPAY
  walletOperator?: string | null;
  amountCents: number;
  currency: string;
  phone: string;              // 266XXXXXXXX
  name: string;
  description: string;
  userId: string;
}

export interface ProviderResult {
  providerRef?: string;
  status: ProviderStatus;
  reason?: string;
}

/** Provider definitively refused the request (4xx): safe to treat as FAILED and refund. */
export class ProviderRejected extends Error {
  constructor(message: string, public httpStatus?: number) {
    super(message);
  }
}

export interface PaymentProvider {
  readonly name: 'GOLINK_TRANSACT' | 'MOCK';
  /** Submit (or idempotently resubmit) a payment. Throws ProviderRejected on a definitive 4xx; other errors mean "unknown outcome". */
  submit(req: ProviderPaymentRequest): Promise<ProviderResult>;
  /** Authoritative status for a provider reference. */
  status(providerRef: string): Promise<ProviderResult>;
}
