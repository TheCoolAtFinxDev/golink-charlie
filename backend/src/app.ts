import express from 'express';
import cors from 'cors';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import swaggerUi from 'swagger-ui-express';
import swaggerJsdoc from 'swagger-jsdoc';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { moneyResponses } from './lib/money';

import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import matchRoutes from './routes/matches';
import challengeRoutes from './routes/challenges';
import groupChallengeRoutes from './routes/groupChallenges';
import verificationRoutes from './routes/verification';
import publicChallengeRoutes from './routes/publicChallenges';
import paymentRoutes from './routes/payments';

/**
 * Express app without side effects (no listen, no poller), so tests can import it directly.
 * The server entry point is src/index.ts.
 */
const app = express();
const PORT = process.env.PORT || 8819;

const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'GoLink Challenge API',
      version: '1.0.0',
      description: 'API documentation for the GoLink World Cup Challenge backend suite',
    },
    servers: [{ url: `http://localhost:${PORT}` }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
    },
  },
  apis: ['./src/routes/*.ts', './dist/routes/*.js'],
});
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.set('trust proxy', 1); // behind one reverse proxy / tunnel — rate limits key on the real client IP
app.use(helmet({ contentSecurityPolicy: false })); // CSP off: Swagger UI serves inline assets

// CORS: CORS_ORIGINS="https://a.example,https://b.example" restricts browser origins.
// Unset → allow all in development, deny cross-origin browsers in production.
// (Native mobile apps send no Origin header and are unaffected.)
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    const allowed = (process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
    if (allowed.length) return cb(null, allowed.includes(origin));
    return cb(null, process.env.NODE_ENV !== 'production');
  },
}));

// Keep the raw body so payment webhooks can verify their HMAC signature.
app.use(express.json({
  limit: '10mb', // allow base64 ID images
  verify: (req, _res, buf) => { (req as any).rawBody = buf; },
}));

// Money is stored in integer cents; responses are converted back to Maloti (xCents → x).
app.use(moneyResponses);

// Brute-force protection on credential endpoints. Disabled under test.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.AUTH_RATE_LIMIT ?? 20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test' && process.env.AUTH_RATE_LIMIT === undefined,
  message: { error: 'Too many attempts — try again in a few minutes' },
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// ID images are NOT served statically. Admins fetch them via
// GET /api/verification/admin/:id/image/:side (authenticated + admin-only).
const uploadsDir = join(process.cwd(), 'uploads');
if (!existsSync(uploadsDir)) mkdirSync(uploadsDir, { recursive: true });

app.get('/health', (_req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/challenges', challengeRoutes);
app.use('/api/group-challenges', groupChallengeRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/public-challenges', publicChallengeRoutes);
app.use('/api/payments', paymentRoutes);

export default app;
