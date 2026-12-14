import Database from 'better-sqlite3';
import { readFileSync } from 'fs';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { TEST_DIR, SCHEMA_SQL } from './paths';

// Runs in each test-file process BEFORE the test imports anything, so the Prisma singleton
// binds to this file's private database. Never touches dev.db.
const file = join(TEST_DIR, `t-${randomUUID()}.db`);
const db = new Database(file);
db.exec(readFileSync(SCHEMA_SQL, 'utf8'));
db.close();

process.env.DATABASE_URL = `file:${file}`;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-'.padEnd(48, 'x');
process.env.PAYMENTS_MOCK = 'true';
process.env.ECOCASH_MOCK = 'true';
delete process.env.WITHDRAWALS_MOCK;
process.env.API_FOOTBALL_BASE_URL = 'http://127.0.0.1:9'; // unroutable: any real API call fails fast
