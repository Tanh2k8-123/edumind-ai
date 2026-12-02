import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type EduMindDb = NodePgDatabase<typeof schema>;

export function needsPgSsl(connectionString: string): boolean {
  return /sslmode=require|neon\.tech|supabase\.co|render\.com/i.test(connectionString);
}

export function createDbClient(connectionString: string): { db: EduMindDb; pool: Pool } {
  const pool = new Pool({
    connectionString,
    ssl: needsPgSsl(connectionString) ? { rejectUnauthorized: false } : undefined,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  const db = drizzle(pool, { schema });
  return { db, pool };
}
