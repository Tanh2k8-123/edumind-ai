import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { needsPgSsl } from './client';

async function runMigrations() {
  const databaseUrl =
    process.env.DATABASE_URL ?? 'postgresql://edumind:edumind_dev_pass@localhost:5432/edumind';
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: needsPgSsl(databaseUrl) ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const sqlPath = path.resolve(__dirname, '../drizzle/0000_init.sql');
    const sql = fs.readFileSync(sqlPath, 'utf-8');
    console.log('[db:migrate] Applying 0000_init.sql...');
    await pool.query(sql);
    console.log('[db:migrate] Schema migration completed successfully.');
  } finally {
    await pool.end();
  }
}

runMigrations().catch((err) => {
  console.error('[db:migrate] Migration failed:', err);
  process.exit(1);
});
