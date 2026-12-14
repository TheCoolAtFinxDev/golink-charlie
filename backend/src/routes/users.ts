import { Router, Response } from 'express';
import { randomUUID } from 'crypto';
import prisma from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';
import { payMerchant, checkTransaction } from '../services/ecocash';
import { debit, isPositiveAmount, sendError } from '../lib/money';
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
      select: { id: true, email: true, username: true, winningsBalance: true, createdAt: true },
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

/**
 * @openapi
 * /api/users/deposit:
 *   post:
 *     summary: Make a mock deposit to increase winnings balance
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - amount
 *             properties:
 *               amount:
 *                 type: number
 *                 minimum: 0.01
 *     responses:
 *       200:
 *         description: Updated balance
 *       400:
 *         description: Invalid amount
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
// POST /api/users/deposit
// Mock mode (ECOCASH_MOCK=true): credits balance immediately — no USSD prompt.
// Live mode: initiates EcoCash pay-merchant; client polls /deposit/confirm/:requestId.
router.post('/deposit', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { amount, msisdn, provider = 'ECOCASH' } = req.body as { amount: number; msisdn?: string; provider?: string };
    if (!isPositiveAmount(amount)) {
      res.status(400).json({ error: 'Valid amount is required' });
      return;
    }

    const validProviders = ['ECOCASH', 'MPESA', 'CPAY', 'MYWALLET'];
    if (!validProviders.includes(provider)) {
      res.status(400).json({ error: `provider must be one of: ${validProviders.join(', ')}` });
      return;
    }

    // Mock crediting is OFF unless explicitly enabled per environment. Previously any
    // non-EcoCash provider credited the balance for free in every environment.
    //   ECOCASH_MOCK=true  → EcoCash deposits credit immediately (UAT)
    //   PAYMENTS_MOCK=true → M-Pesa / CPay / MyWallet deposits credit immediately (UAT)
    const isMock = provider === 'ECOCASH'
      ? process.env.ECOCASH_MOCK === 'true'
      : process.env.PAYMENTS_MOCK === 'true';
    if (!isMock && provider !== 'ECOCASH') {
      res.status(501).json({ error: `${provider} deposits are not yet available` });
      return;
    }
    if (isMock) {
      const updatedUser = await prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: req.userId },
          data: { winningsBalance: { increment: amount } },
          select: { id: true, winningsBalance: true },
        });
        await tx.transaction.create({
          data: { userId: req.userId as string, type: 'DEPOSIT', amount, status: 'COMPLETED', description: `${provider} deposit` },
        });
        return u;
      });
      res.json({ status: 'COMPLETED', winningsBalance: updatedUser.winningsBalance });
      return;
    }

    // Live EcoCash flow
    if (!msisdn || typeof msisdn !== 'string') {
      res.status(400).json({ error: 'Phone number (msisdn) is required for EcoCash' });
      return;
    }

    const requestId = randomUUID();
    await prisma.transaction.create({
      data: {
        userId: req.userId as string,
        type: 'DEPOSIT',
        amount,
        status: 'PENDING',
        description: `ecocash:${requestId}`,
      },
    });
    await payMerchant(msisdn, amount, requestId);
    res.json({ requestId, message: 'USSD payment prompt sent — approve on your phone' });
  } catch (err: any) {
    console.error(err);
    const msg = err?.response?.data?.message ?? err?.message ?? 'Failed to initiate payment';
    res.status(502).json({ error: msg });
  }
});

// GET /api/users/deposit/confirm/:requestId — polls EcoCash status and credits balance on success
router.get('/deposit/confirm/:requestId', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { requestId } = req.params;

    const tx = await prisma.transaction.findFirst({
      where: {
        userId: req.userId,
        description: `ecocash:${requestId}`,
        status: 'PENDING',
      },
    });

    if (!tx) {
      res.status(404).json({ error: 'Pending deposit not found' });
      return;
    }

    const ecoStatus = await checkTransaction(requestId as string);
    const code = ecoStatus?.transaction?.code ?? ecoStatus?.code;

    if (code === '200' || code === 200) {
      // Payment confirmed — credit balance and mark transaction complete
      await prisma.$transaction(async (db) => {
        // Claim PENDING → COMPLETED first; concurrent polls of the same requestId credit once.
        const claimed = await db.transaction.updateMany({
          where: { id: tx.id, status: 'PENDING' },
          data: { status: 'COMPLETED' },
        });
        if (claimed.count !== 1) return;
        await db.user.update({
          where: { id: req.userId },
          data: { winningsBalance: { increment: tx.amount } },
        });
      });

      const user = await prisma.user.findUnique({
        where: { id: req.userId },
        select: { winningsBalance: true },
      });
      res.json({ status: 'COMPLETED', winningsBalance: user?.winningsBalance });
      return;
    }

    // Still pending or failed
    const failed = code && code !== '100' && code !== 100;
    if (failed) {
      await prisma.transaction.updateMany({ where: { id: tx.id, status: 'PENDING' }, data: { status: 'FAILED' } });
      res.status(402).json({ status: 'FAILED', error: ecoStatus?.message ?? 'Payment failed' });
      return;
    }

    res.json({ status: 'PENDING' });
  } catch (err: any) {
    console.error(err);
    const msg = err?.response?.data?.message ?? err?.message ?? 'Failed to check payment status';
    res.status(502).json({ error: msg });
  }
});

/**
 * @openapi
 * /api/users/withdraw:
 *   post:
 *     summary: Make a mock withdrawal from winnings balance
 *     tags: [Wallet]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - amount
 *             properties:
 *               amount:
 *                 type: number
 *                 minimum: 0.01
 *     responses:
 *       200:
 *         description: Updated balance
 *       400:
 *         description: Invalid amount or insufficient balance
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
router.post('/withdraw', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { amount } = req.body;
    if (!isPositiveAmount(amount)) {
      res.status(400).json({ error: 'Valid amount is required' });
      return;
    }

    // No payout rail is wired yet (step 3 item 6). Simulated withdrawals take real money out of
    // the balance and pay nothing, so they are off unless explicitly enabled for UAT.
    if (process.env.WITHDRAWALS_MOCK !== 'true') {
      res.status(501).json({ error: 'Withdrawals are not yet available' });
      return;
    }
    const updatedUser = await prisma.$transaction(async (tx) => {
      await debit(tx, req.userId as string, amount);
      const u = await tx.user.findUnique({
        where: { id: req.userId },
        select: { id: true, winningsBalance: true },
      });
      await tx.transaction.create({
        data: { userId: req.userId as string, type: 'WITHDRAWAL', amount: -amount, description: 'Withdrawal to bank' },
      });
      return u;
    });

    res.json(updatedUser);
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
    const { bio, favoriteTeams } = req.body as { bio?: string; favoriteTeams?: string };
    const updated = await prisma.user.update({
      where: { id: req.userId as string },
      data: { bio: bio ?? undefined, favoriteTeams: favoriteTeams ?? undefined },
      select: { id: true, username: true, email: true, bio: true, favoriteTeams: true, winningsBalance: true },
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
