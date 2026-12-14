import { Router, Response } from 'express';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve, sep } from 'path';
import prisma from '../lib/prisma';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { computeVerificationScore, isEligibleForVerification, VERIFICATION_THRESHOLD } from '../lib/verificationScore';
import { isAdult } from '../lib/age';

const router = Router();
const UPLOADS_DIR = join(process.cwd(), 'uploads', 'ids');

function ensureUploadsDir() {
  if (!existsSync(UPLOADS_DIR)) mkdirSync(UPLOADS_DIR, { recursive: true });
}

function saveBase64Image(base64: string, filename: string): string {
  ensureUploadsDir();
  const data = base64.replace(/^data:image\/\w+;base64,/, '');
  const path = join(UPLOADS_DIR, filename);
  writeFileSync(path, Buffer.from(data, 'base64'));
  return `uploads/ids/${filename}`;
}

// GET /api/verification/score — current user's score + eligibility
router.get('/score', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const score = await computeVerificationScore(req.userId as string);
    const eligible = isEligibleForVerification(score);
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { isVerified: true },
    });
    const request = await prisma.verificationRequest.findUnique({
      where: { userId: req.userId as string },
      select: { status: true, reviewNotes: true },
    });
    res.json({
      score,
      threshold: VERIFICATION_THRESHOLD,
      eligible,
      isVerified: user?.isVerified ?? false,
      request: request ?? null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/verification/apply — submit verification request
router.post('/apply', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { fullName, dateOfBirth, nationalIdNumber, idFrontBase64, idBackBase64 } =
      req.body as {
        fullName: string;
        dateOfBirth: string;
        nationalIdNumber: string;
        idFrontBase64?: string;
        idBackBase64?: string;
      };

    if (!fullName || !dateOfBirth || !nationalIdNumber) {
      res.status(400).json({ error: 'fullName, dateOfBirth and nationalIdNumber are required' });
      return;
    }

    // KYC is open to every user: an approved ID is required to withdraw.
    // (The engagement score now only gates making challenges public — see publicChallenges.ts.)
    const age = isAdult(dateOfBirth);
    if (!age.ok) {
      res.status(400).json({ error: age.error });
      return;
    }
    const me = await prisma.user.findUnique({ where: { id: req.userId }, select: { dateOfBirth: true } });
    if (me?.dateOfBirth && me.dateOfBirth !== dateOfBirth) {
      res.status(400).json({ error: 'Date of birth does not match your account' });
      return;
    }

    const existing = await prisma.verificationRequest.findUnique({ where: { userId: req.userId as string } });
    if (existing?.status === 'PENDING') {
      res.status(409).json({ error: 'You already have a pending verification request' });
      return;
    }
    if (existing?.status === 'APPROVED') {
      res.status(409).json({ error: 'You are already verified' });
      return;
    }

    let idFrontPath: string | undefined;
    let idBackPath: string | undefined;
    const ts = Date.now();
    if (idFrontBase64) idFrontPath = saveBase64Image(idFrontBase64, `${req.userId}_front_${ts}.jpg`);
    if (idBackBase64)  idBackPath  = saveBase64Image(idBackBase64,  `${req.userId}_back_${ts}.jpg`);

    const request = existing
      ? await prisma.verificationRequest.update({
          where: { userId: req.userId as string },
          data: { fullName, dateOfBirth, nationalIdNumber, idFrontPath, idBackPath, status: 'PENDING', reviewNotes: null, reviewedAt: null },
        })
      : await prisma.verificationRequest.create({
          data: { userId: req.userId as string, fullName, dateOfBirth, nationalIdNumber, idFrontPath, idBackPath },
        });

    res.status(201).json(request);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── Admin routes ─────────────────────────────────────────────────────────────

// GET /api/verification/admin/queue — pending requests
router.get('/admin/queue', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const requests = await prisma.verificationRequest.findMany({
      where: { status: 'PENDING' },
      include: { user: { select: { id: true, username: true, email: true, createdAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json(requests);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/verification/admin/:id — approve or reject
router.patch('/admin/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { action, reviewNotes } = req.body as { action: 'APPROVED' | 'REJECTED'; reviewNotes?: string };
    if (!['APPROVED', 'REJECTED'].includes(action)) {
      res.status(400).json({ error: 'action must be APPROVED or REJECTED' });
      return;
    }

    const request = await prisma.$transaction(async (tx) => {
      const r = await tx.verificationRequest.update({
        where: { id: req.params.id as string },
        data: { status: action, reviewNotes, reviewedAt: new Date() },
      });
      if (action === 'APPROVED') {
        const u = await tx.user.findUnique({ where: { id: r.userId }, select: { dateOfBirth: true } });
        await tx.user.update({
          where: { id: r.userId },
          // An approved ID also records the date of birth for legacy accounts that never gave one.
          data: { isVerified: true, ...(u?.dateOfBirth ? {} : { dateOfBirth: r.dateOfBirth }) },
        });
      }
      return r;
    });

    res.json(request);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/verification/admin/:id/image/:side — stream an ID image to an admin only.
// Replaces the former public /uploads static mount, which exposed ID documents to anyone.
router.get('/admin/:id/image/:side', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const side = req.params.side;
    if (side !== 'front' && side !== 'back') { res.status(400).json({ error: 'side must be front or back' }); return; }

    const vr = await prisma.verificationRequest.findUnique({ where: { id: req.params.id as string } });
    const relPath = side === 'front' ? vr?.idFrontPath : vr?.idBackPath;
    if (!relPath) { res.status(404).json({ error: 'Image not found' }); return; }

    const root = resolve(process.cwd(), 'uploads');
    const abs = resolve(process.cwd(), relPath);
    if (!abs.startsWith(root + sep) || !existsSync(abs)) { res.status(404).json({ error: 'Image not found' }); return; }

    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(abs);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
