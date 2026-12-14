import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import matchRoutes from './routes/matches';
import challengeRoutes from './routes/challenges';
import groupChallengeRoutes from './routes/groupChallenges';
import verificationRoutes from './routes/verification';
import publicChallengeRoutes from './routes/publicChallenges';
import { startMatchPoller } from './lib/matchPoller';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import { startUATProxy } from './lib/uatProxy';
import swaggerUi from 'swagger-ui-express';
import swaggerJsdoc from 'swagger-jsdoc';

dotenv.config();

// Fail fast on missing security-critical configuration rather than signing tokens with "undefined".
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be set and at least 32 characters long');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 8819;

const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'GoLink Challenge API',
      version: '1.0.0',
      description: 'API documentation for the GoLink World Cup Challenge backend suite',
    },
    servers: [
      {
        url: `http://localhost:${PORT}`,
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
  },
  apis: ['./src/routes/*.ts', './dist/routes/*.js'],
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' })); // allow base64 ID images

// ID images are NOT served statically. Admins fetch them via
// GET /api/verification/admin/:id/image/:side (authenticated + admin-only).
const uploadsDir = join(process.cwd(), 'uploads');
if (!existsSync(uploadsDir)) mkdirSync(uploadsDir, { recursive: true });

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/challenges', challengeRoutes);
app.use('/api/group-challenges', groupChallengeRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/public-challenges', publicChallengeRoutes);

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  if (process.env.UAT_PROXY === 'true') startUATProxy();
  startMatchPoller();
});

export default app;
