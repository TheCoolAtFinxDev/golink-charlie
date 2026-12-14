import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';
import { parseMoney, sendError } from '../lib/money';
import { startDeposit, startWithdrawal, refreshPayment, normalizePhone } from '../lib/payments/service';
import { isAdult } from '../lib/age';
import { PLATFORM_USER_ID } from '../lib/settlement';

const router = Router();

/**
 * @openapi
 * /api/users/search:
 *   get:
 *     summary: Search users by username
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: username
 *         required: true
 *         schema:
 *           type: string
 *         description: Username substring to search for
 *     responses:
 *       200:
 *         description: List of matching users
 *       400:
 *         description: Missing query parameter
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
router.get('/search', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { username } = req.query;

    if (!username || typeof username !== 'string') {
      res.status(400).json({ error: 'Username query param is required' });
      return;
    }

    const users = await prisma.user.findMany({
      where: {
        username: { contains: username },
        NOT: [{ id: req.userId }, { id: PLATFORM_USER_ID }],
      },
      select: { id: true, username: true },
      take: 10,
    });

    res.json(users);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @openapi
 * /api/users/me:
 *   get:
 *     summary: Get current user profile
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile information
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: User not found
 *       500:
 *         description: Internal server error
 */
router.get('/me', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, email: true, username: true, winningsBalanceCents: true, isVerified: true, dateOfBirth: true, createdAt: true },
    });

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    res.json(user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users/friends - List accepted friends
router.get('/friends', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const friendships = await prisma.friendship.findMany({
      where: {
        OR: [
          { requesterId: req.userId, status: 'ACCEPTED' },
          { addresseeId: req.userId, status: 'ACCEPTED' },
        ],
      },
      include: {
        requester: { select: { id: true, username: true } },
        addressee: { select: { id: true, username: true } },
      },
    });

    const friends = friendships.map((f) =>
      f.requesterId === req.userId ? f.addressee : f.requester
    );

    res.json(friends);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/users/friends/request - Send a friend request
router.post('/friends/request', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { addresseeId } = req.body;

    if (!addresseeId) {
      res.status(400).json({ error: 'addresseeId is required' });
      return;
    }

    if (addresseeId === req.userId) {
      res.status(400).json({ error: 'You cannot friend yourself' });
      return;
    }

    const existing = await prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: req.userId, addresseeId },
          { requesterId: addresseeId, addresseeId: req.userId },
        ],
      },
    });

    if (existing) {
      res.status(409).json({ error: 'Friend request already exists', status: existing.status });
      return;
    }

    const friendship = await prisma.friendship.create({
      data: { requesterId: req.userId as string, addresseeId },
    });

    res.status(201).json(friendship);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/users/friends/:id/respond - Accept or reject a friend request
router.patch('/friends/:id/respond', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { action } = req.body; // 'ACCEPTED' | 'REJECTED'

    if (!['ACCEPTED', 'REJECTED'].includes(action)) {
      res.status(400).json({ error: 'action must be ACCEPTED or REJECTED' });
      return;
    }

      const friendship = await prisma.friendship.findUnique({ where: { id: id as string } });

    if (!friendship || friendship.addresseeId !== req.userId) {
      res.status(404).json({ error: 'Friend request not found' });
      return;
    }

    const updated = await prisma.friendship.update({
      where: { id: id as string },
      data: { status: action },
    });

    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users/friends/requests - List incoming pending requests
router.get('/friends/requests', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const requests = await prisma.friendship.findMany({
      where: { addresseeId: req.userId, status: 'PENDING' },
      include: { requester: { select: { id: true, username: true } } },
    });

    res.json(requests);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Wallet: deposits & withdrawals via the payment provider (Golink Transact) ─────────
// Body (Maloti): { amount, phone, rail, requestId? }
//   rail     deposit: MPESA | ECOCASH | CPAY      withdrawal: MPESA | CPAY | ECOCASH (via C-Pay)
//   phone    Lesotho mobile number (8 digits or 266XXXXXXXX)
//   requestId optional client key — retrying with the same one returns the same payment
// Response: the Payment ({ id, status: PENDING|PROCESSING|SUCCEEDED|FAILED, amount, … }) plus winningsBalance.
// Mobile money is asynchronous: poll GET /api/payments/:id until status is final.

function paymentView(p: any, balanceCents?: number) {
  const { idempotencyKey, ...rest } = p;
  return { ...rest, requestId: p.id, ...(balanceCents !== undefined ? { winningsBalanceCents: balanceCents } : {}) };
}

async function balanceOf(userId: string) {
  return (await prisma.user.findUnique({ where: { id: userId }, select: { winningsBalanceCents: true } }))?.winningsBalanceCents ?? 0;
}

router.post('/deposit', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { amount, phone, msisdn, rail, provider, requestId } = req.body ?? {};
    const cents = parseMoney(amount);
    if (cents === null) { res.status(400).json({ error: 'amount must be positive with at most 2 decimals' }); return; }
    const normalized = normalizePhone(phone ?? msisdn);
    if (!normalized) { res.status(400).json({ error: 'A valid Lesotho phone number is required' }); return; }

    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { dateOfBirth: true } });
    if (!user?.dateOfBirth) {
      res.status(403).json({ error: 'Add your date of birth before depositing', code: 'DOB_REQUIRED' }); return;
    }

    const payment = await startDeposit(req.userId as string, cents, String(rail ?? provider ?? 'MPESA').toUpperCase(), normalized, requestId);
    res.status(payment.status === 'FAILED' ? 402 : 200).json({
      ...paymentView(payment, await balanceOf(req.userId as string)),
      message: payment.status === 'SUCCEEDED' ? 'Deposit received' : payment.status === 'FAILED' ? (payment.failureReason ?? 'Payment failed') : 'Approve the payment prompt on your phone',
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/users/deposit/confirm/:requestId — legacy polling endpoint (Flutter); prefer GET /api/payments/:id
router.get('/deposit/confirm/:requestId', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const p = await prisma.payment.findFirst({ where: { id: req.params.requestId as string, userId: req.userId as string } });
    if (!p) { res.status(404).json({ error: 'Deposit not found' }); return; }
    const fresh = await refreshPayment(p.id);
    const legacy = fresh.status === 'SUCCEEDED' ? 'COMPLETED' : fresh.status === 'FAILED' || fresh.status === 'CANCELLED' ? 'FAILED' : 'PENDING';
    res.status(legacy === 'FAILED' ? 402 : 200).json({
      ...paymentView(fresh, await balanceOf(req.userId as string)),
      status: legacy,
      ...(legacy === 'FAILED' ? { error: fresh.failureReason ?? 'Payment failed' } : {}),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/users/withdraw — requires approved KYC. Funds are held immediately and refunded if the payout fails.
router.post('/withdraw', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { amount, phone, msisdn, rail, requestId } = req.body ?? {};
    const cents = parseMoney(amount);
    if (cents === null) { res.status(400).json({ error: 'amount must be positive with at most 2 decimals' }); return; }
    const normalized = normalizePhone(phone ?? msisdn);
    if (!normalized) { res.status(400).json({ error: 'A valid Lesotho phone number is required' }); return; }

    const payment = await startWithdrawal(req.userId as string, cents, String(rail ?? 'MPESA').toUpperCase(), normalized, requestId);
    res.status(payment.status === 'FAILED' ? 402 : 200).json({
      ...paymentView(payment, await balanceOf(req.userId as string)),
      message: payment.status === 'SUCCEEDED' ? 'Withdrawal sent' : payment.status === 'FAILED' ? `Withdrawal failed and was refunded: ${payment.failureReason ?? ''}` : 'Withdrawal is being processed',
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/users/transactions - Get transaction ledger history
router.get('/transactions', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const transactions = await prisma.transaction.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
    });
    res.json(transactions);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/users/profile — update bio and favoriteTeams
router.patch('/profile', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { bio, favoriteTeams, dateOfBirth } = req.body as { bio?: string; favoriteTeams?: string; dateOfBirth?: string };
    let dob: string | undefined;
    if (dateOfBirth !== undefined) {
      const me = await prisma.user.findUnique({ where: { id: req.userId as string }, select: { dateOfBirth: true } });
      if (me?.dateOfBirth) { res.status(400).json({ error: 'Date of birth is already set' }); return; }
      const check = isAdult(dateOfBirth);
      if (!check.ok) { res.status(400).json({ error: check.error }); return; }
      dob = check.dob;
    }
    const updated = await prisma.user.update({
      where: { id: req.userId as string },
      data: { bio: bio ?? undefined, favoriteTeams: favoriteTeams ?? undefined, dateOfBirth: dob },
      select: { id: true, username: true, email: true, bio: true, favoriteTeams: true, dateOfBirth: true, winningsBalanceCents: true },
    });
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users/:id/profile — public profile + shared challenges
router.get('/:id/profile', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const targetId = req.params.id as string;
    const user = await prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, username: true, bio: true, favoriteTeams: true, createdAt: true },
    });
    if (!user) { res.status(404).json({ error: 'User not found' }); return; }

    // Challenges shared between the current user and this user
    const sharedChallenges = await prisma.challenge.findMany({
      where: {
        OR: [
          { senderId: req.userId as string, receiverId: targetId },
          { senderId: targetId, receiverId: req.userId as string },
        ],
      },
      include: {
        match: true,
        sender: { select: { id: true, username: true } },
        receiver: { select: { id: true, username: true } },
        likes: { select: { userId: true, user: { select: { username: true } } } },
        comments: {
          include: { user: { select: { id: true, username: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ user, sharedChallenges });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users/transactions/:id — single transaction with challenge details
router.get('/transactions/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const tx = await prisma.transaction.findUnique({
      where: { id: req.params.id as string },
      include: {
        challenge: {
          include: {
            match: true,
            sender: { select: { id: true, username: true } },
            receiver: { select: { id: true, username: true } },
          },
        },
      },
    });
    if (!tx || tx.userId !== req.userId) { res.status(404).json({ error: 'Transaction not found' }); return; }
    res.json(tx);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
