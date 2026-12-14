import { randomUUID } from 'crypto';
import { PaymentProvider, ProviderPaymentRequest, ProviderResult } from './provider';

/** UAT-only provider (PAYMENTS_MOCK=true): every payment succeeds immediately. Never use in production. */
export class MockProvider implements PaymentProvider {
  readonly name = 'MOCK' as const;
  private refs = new Map<string, string>(); // idempotencyKey → ref, so resubmits are idempotent

  async submit(req: ProviderPaymentRequest): Promise<ProviderResult> {
    let ref = this.refs.get(req.idempotencyKey);
    if (!ref) {
      ref = `mock_${randomUUID()}`;
      this.refs.set(req.idempotencyKey, ref);
    }
    return { providerRef: ref, status: 'SUCCEEDED' };
  }

  async status(providerRef: string): Promise<ProviderResult> {
    return { providerRef, status: 'SUCCEEDED' };
  }
}
