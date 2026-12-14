import { tmpdir } from 'os';
import { join } from 'path';

export const TEST_DIR = join(tmpdir(), 'golink-backend-tests');
export const SCHEMA_SQL = join(TEST_DIR, 'schema.sql');
