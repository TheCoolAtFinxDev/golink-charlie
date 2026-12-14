import { execSync } from 'child_process';
import { mkdirSync, writeFileSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { TEST_DIR, SCHEMA_SQL } from './paths';

/** Render the Prisma schema to SQL once; each test file applies it to its own fresh DB. */
export default function setup() {
  mkdirSync(TEST_DIR, { recursive: true });
  for (const f of readdirSync(TEST_DIR)) if (f.endsWith('.db')) rmSync(join(TEST_DIR, f), { force: true });
  const sql = execSync('npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  writeFileSync(SCHEMA_SQL, sql);
}
