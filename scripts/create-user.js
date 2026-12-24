// Creates an account. The password comes from USER_PASSWORD so it is never in the code.
// Run with: npm run db:create-user -- <name>
import { createUser } from '../lib/accounts.js';
import { getPool } from '../lib/db.js';

try {
  await createUser(process.argv[2], process.env.USER_PASSWORD);
  console.log(`Created ${process.argv[2]} on branch ${process.env.NEON_BRANCH ?? 'unknown'}.`);
} catch (error) {
  console.error(`Not created: ${error.message}`);
  process.exitCode = 1;
} finally {
  await getPool().end();
}
