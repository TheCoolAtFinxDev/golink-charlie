require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3');
const path = require('path');

const dbUrl = process.env.DATABASE_URL ?? 'file:./dev.db';
const dbPath = dbUrl.replace(/^file:/, '');
const resolvedPath = path.resolve(process.cwd(), dbPath);

const adapter = new PrismaBetterSqlite3({ url: resolvedPath });
const prisma = new PrismaClient({ adapter });

async function clean() {
  const c = await prisma.challenge.deleteMany({});
  const m = await prisma.match.deleteMany({});
  console.log(`Deleted ${c.count} challenges, ${m.count} matches`);
  await prisma.$disconnect();
}

clean().catch(e => { console.error(e.message); process.exit(1); });
