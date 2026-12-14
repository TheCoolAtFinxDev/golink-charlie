import express from 'express';
import cors from 'cors';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import swaggerUi from 'swagger-ui-express';
import swaggerJsdoc from 'swagger-jsdoc';

import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import matchRoutes from './routes/matches';
import challengeRoutes from './routes/challenges';
import groupChallengeRoutes from './routes/groupChallenges';
import verificationRoutes from './routes/verification';
import publicChallengeRoutes from './routes/publicChallenges';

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

app.use(cors());
app.use(express.json({ limit: '10mb' })); // allow base64 ID images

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

export default app;
