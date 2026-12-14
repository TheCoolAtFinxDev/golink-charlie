import { Request, Response, NextFunction } from 'express';

/**
 * Money is stored and computed as INTEGER CENTS (lisente) everywhere in the backend.
 * Columns are named `…Cents`. The HTTP API stays in Maloti: requests send decimals
 * (parsed with parseMoney) and responses are converted by `moneyResponses`, which turns
 * every `xCents: 1234` into `x: 12.34`. Never do arithmetic on Maloti floats.
 */

/** Business-rule failure with an HTTP status. Thrown inside $transaction to force a rollback. */
export class DomainError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const toCents = (maloti: number) => Math.round(maloti * 100);
export const fromCents = (cents: number) => cents / 100;
export const fmt = (cents: number) => `M ${(cents / 100).toFixed(2)}`;

/**
 * Parse a Maloti amount from a request body into cents.
 * Accepts finite numbers with at most 2 decimal places. Returns null when invalid.
 */
export function parseMoney(v: unknown, opts: { allowZero?: boolean } = {}): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const cents = Math.round(v * 100);
  if (Math.abs(v * 100 - cents) > 1e-6) return null; // more than 2 decimals
  if (cents < 0 || (cents === 0 && !opts.allowZero)) return null;
  if (cents > 100_000_000_00) return null; // M 100m sanity cap
  return cents;
}

/** True for a finite, strictly positive amount with at most 2 decimals. */
export function isPositiveAmount(v: unknown): v is number {
  return parseMoney(v) !== null;
}

/**
 * Atomically debit a user's balance (in cents) inside a transaction.
 * The balance check and the decrement are a single conditional UPDATE, so two concurrent
 * requests can never both pass the check and drive the balance negative.
 */
export async function debit(tx: any, userId: string, cents: number, message = 'Insufficient balance'): Promise<void> {
  if (!Number.isInteger(cents) || cents <= 0) throw new DomainError(400, 'Invalid amount');
  const r = await tx.user.updateMany({
    where: { id: userId, winningsBalanceCents: { gte: cents } },
    data: { winningsBalanceCents: { decrement: cents } },
  });
  if (r.count === 0) throw new DomainError(400, message);
}

/** Prisma unique-constraint violation (e.g. joining the same pool twice concurrently). */
export function isUniqueViolation(err: any): boolean {
  return err?.code === 'P2002';
}

export function sendError(res: Response, err: unknown): void {
  if (err instanceof DomainError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}

// ─── API boundary ─────────────────────────────────────────────────────────────

/** Deep-convert `fooCents: n` → `foo: n / 100` for API responses. Dates and other values pass through. */
export function toApi(value: any): any {
  if (Array.isArray(value)) return value.map(toApi);
  if (value === null || typeof value !== 'object' || value instanceof Date || Buffer.isBuffer(value)) return value;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k.endsWith('Cents') && k.length > 5 && (typeof v === 'number' || v === null)) {
      out[k.slice(0, -5)] = v === null ? null : v / 100;
    } else {
      out[k] = toApi(v);
    }
  }
  return out;
}

/** Express middleware: every res.json body goes through toApi. */
export function moneyResponses(_req: Request, res: Response, next: NextFunction): void {
  const json = res.json.bind(res);
  res.json = ((body: any) => json(toApi(body))) as Response['json'];
  next();
}
