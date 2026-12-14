import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';
import { sendError } from '../lib/money';
import { refreshPayment, verifyWebhookSignature, handleWebhook } from '../lib/payments/service';

const router = Router();

function view(p: any) {
  const { idempotencyKey, ...rest } = p;
  return rest;
}

// GET /api/payments — my deposits and withdrawals, newest first
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const payments = await prisma.payment.findMany({
      where: { userId: req.userId as string },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(payments.map(view));
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/payments/:id — one payment, refreshed from the provider if still open.
// Clients poll this after a deposit/withdrawal until status is SUCCEEDED / FAILED / CANCELLED.
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const p = await prisma.payment.findFirst({ where: { id: req.params.id as string, userId: req.userId as string } });
    if (!p) { res.status(404).json({ error: 'Payment not found' }); return; }
    const fresh = await refreshPayment(p.id);
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { winningsBalanceCents: true } });
    res.json({ ...view(fresh), winningsBalanceCents: user?.winningsBalanceCents ?? 0 });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/payments/webhooks/golink-transact — Golink Transact event delivery (no user auth).
// Authenticated by X-Golink-Signature (HMAC-SHA256 of the raw body with GOLINK_TRANSACT_WEBHOOK_SECRET).
// The body only identifies the payment; its status is re-read from the Transact API.
router.post('/webhooks/golink-transact', async (req: Request, res: Response): Promise<void> => {
  const secret = process.env.GOLINK_TRANSACT_WEBHOOK_SECRET ?? '';
  if (!verifyWebhookSignature((req as any).rawBody, req.headers['x-golink-signature'], secret)) {
    res.status(401).json({ error: 'Invalid signature' });
    return;
  }
  try {
    const r = await handleWebhook(req.body);
    res.json({ received: true, matched: r.matched });
  } catch (err) {
    // Non-2xx makes Transact retry (1m → 5m → 30m → 2h → 8h); the reconciler is the backstop.
    console.error('[payments] webhook handling failed:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

export default router;
