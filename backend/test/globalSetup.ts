import { mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync, existsSync } from 'fs';
import { join } from 'path';
import { TEST_DIR, SCHEMA_SQL } from './paths';

/**
 * Build the test schema by replaying prisma/migrations in order — the same SQL production runs.
 * A broken or missing migration therefore fails the whole suite (the Prisma client is generated
 * from schema.prisma, so any drift between the two shows up as query errors).
 */
export default function setup() {
  mkdirSync(TEST_DIR, { recursive: true });
  for (const f of readdirSync(TEST_DIR)) if (f.endsWith('.db')) rmSync(join(TEST_DIR, f), { force: true });

  const dir = join(process.cwd(), 'prisma', 'migrations');
  const migrations = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'migration.sql')))
    .map((d) => d.name)
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const sql = migrations.map((m) => `-- ${m}\n${readFileSync(join(dir, m, 'migration.sql'), 'utf8')}`).join('\n');
  writeFileSync(SCHEMA_SQL, sql);
}
