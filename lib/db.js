import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';

// Neon's address says sslmode=require. Asking for verify-full by name keeps the full
// certificate check, which pg plans to stop doing for "require".
export function connectionString(variable) {
  const value = process.env[variable];
  if (!value) throw new Error(`${variable} is not set.`);
  return value.replace('sslmode=require', 'sslmode=verify-full');
}

// Kept on globalThis so that reloading code in development does not open more pools.
export function getPool() {
  if (!globalThis.taskPool) {
    const pool = new pg.Pool({ connectionString: connectionString('DATABASE_URL'), max: 5 });
    // Neon closes idle connections when it scales to zero; without this the app would crash.
    pool.on('error', (error) => console.error('Idle database connection closed:', error.message));
    attachDatabasePool(pool);
    globalThis.taskPool = pool;
  }
  return globalThis.taskPool;
}

export const query = (text, values) => getPool().query(text, values);

export async function transaction(action) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    client.release();
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
      client.release();
    } catch (rollbackError) {
      client.release(rollbackError); // the connection is broken, so discard it
    }
    throw error;
  }
}
