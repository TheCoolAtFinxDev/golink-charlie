import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import path from 'path';

// Resolve the SQLite file path from the DATABASE_URL env var (e.g. "file:./dev.db")
const dbUrl = process.env.DATABASE_URL ?? 'file:./dev.db';
const dbPath = dbUrl.replace(/^file:/, '');
const resolvedPath = path.resolve(process.cwd(), dbPath);

const adapter = new PrismaBetterSqlite3({ url: resolvedPath });
const prisma = new PrismaClient({ adapter });

export default prisma;
