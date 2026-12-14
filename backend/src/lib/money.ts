import { Response } from 'express';

/** Business-rule failure with an HTTP status. Thrown inside $transaction to force a rollback. */
export class DomainError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** True for a finite, strictly positive number. Rejects strings, NaN, Infinity. */
export function isPositiveAmount(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/**
 * Atomically debit a user's balance inside a transaction.
 * The balance check and the decrement are a single conditional UPDATE, so two concurrent
 * requests can never both pass the check and drive the balance negative.
 */
export async function debit(tx: any, userId: string, amount: number, message = 'Insufficient balance'): Promise<void> {
  const r = await tx.user.updateMany({
    where: { id: userId, winningsBalance: { gte: amount } },
    data: { winningsBalance: { decrement: amount } },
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
