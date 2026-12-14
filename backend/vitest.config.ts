import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    setupFiles: ['test/setup.ts'],
    pool: 'forks', // one process per file → fresh Prisma singleton + private SQLite DB per file
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
