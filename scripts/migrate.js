// Applies any new files in db/migrations, in order. Run with: npm run db:migrate
import fs from 'node:fs';
import pg from 'pg';
import { connectionString } from '../lib/db.js';

const folder = new URL('../db/migrations/', import.meta.url);
// Migrations need a direct connection, not the pooled one the app uses.
const client = new pg.Client({ connectionString: connectionString('DATABASE_URL_UNPOOLED') });
await client.connect();
try {
  console.log(`Branch: ${process.env.NEON_BRANCH ?? 'unknown'}`);
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(7201)'); // one migration run at a time
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const { rows } = await client.query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((row) => row.name));
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue;
    await client.query(fs.readFileSync(new URL(name, folder), 'utf8'));
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    console.log(`Applied ${name}`);
  }
  await client.query('COMMIT');
  console.log('Database is up to date.');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
