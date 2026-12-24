// Accounts, logins and tasks in the database. Server only.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { query, transaction } from './db.js';
import { FONTS, TEXT_SIZES } from './display.js';
import { UserError } from './errors.js';

export const SESSION_SECONDS = 7 * 24 * 60 * 60;
const MAX_ATTEMPTS = 10;
const MAX_TASKS = 1000;

const scrypt = promisify(crypto.scrypt);
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}

async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return crypto.timingSafeEqual(await scrypt(password, salt, 64), key);
}

// Checked when there is no such account, so timing does not reveal which names exist.
const dummyHash = hashPassword(crypto.randomUUID());

function readCredentials(rawName, password) {
  const name = typeof rawName === 'string' ? rawName.replaceAll('\0', '').trim() : '';
  if (!name || name.length > 50) throw new UserError('Enter a name of up to 50 characters.');
  if (typeof password !== 'string' || !password || password.length > 200) {
    throw new UserError('Enter a password of up to 200 characters.');
  }
  return name;
}

// Allows 10 attempts per key every 15 minutes, shared by all copies of the server.
async function countAttempt(key) {
  await query('DELETE FROM attempts WHERE reset_at <= now()');
  const { rows } = await query(`
    INSERT INTO attempts (key, count, reset_at) VALUES ($1, 1, now() + interval '15 minutes')
    ON CONFLICT (key) DO UPDATE SET count = attempts.count + 1
    RETURNING count
  `, [key]);
  if (rows[0].count > MAX_ATTEMPTS) {
    throw new UserError('Too many attempts. Try again in 15 minutes.', 429);
  }
}

export async function createUser(rawName, password) {
  const name = readCredentials(rawName, password);
  if (password.length < 8) throw new UserError('Your password must be at least 8 characters.');
  const { rows } = await query(`
    INSERT INTO users (name, password_hash) VALUES ($1, $2)
    ON CONFLICT (lower(name)) DO NOTHING RETURNING id
  `, [name, await hashPassword(password)]);
  if (!rows.length) throw new UserError('That name is already taken.', 409);
  return rows[0].id;
}

export async function register(name, password, ip) {
  await countAttempt(`register|${ip}`);
  return createUser(name, password);
}

export async function login(rawName, password, ip) {
  const name = readCredentials(rawName, password);
  const key = `login|${ip}|${name.toLowerCase()}`;
  await countAttempt(key);
  const { rows: [user] } = await query(
    'SELECT id, password_hash FROM users WHERE lower(name) = lower($1)', [name]
  );
  const correct = await checkPassword(password, user ? user.password_hash : await dummyHash);
  if (!user || !correct) throw new UserError('Wrong name or password.', 401);
  await query('DELETE FROM attempts WHERE key = $1', [key]);
  return user.id;
}

export async function startSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await query('DELETE FROM sessions WHERE expires_at <= now()');
  await query(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval \'1 second\')',
    [hashToken(token), userId, SESSION_SECONDS]
  );
  return token;
}

export async function endSession(token) {
  await query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

export async function sessionUser(token) {
  const { rows } = await query(
    'SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hashToken(token)]
  );
  return rows[0]?.user_id ?? null;
}

async function loadTasks(db, userId) {
  const { rows } = await db.query(`
    SELECT id, title, notes, deadline::text, priority, repeat, repeat_from::text AS "repeatFrom",
      done, next_id AS "nextId"
    FROM tasks WHERE user_id = $1 ORDER BY position
  `, [userId]);
  return rows;
}

export async function getAccount(userId) {
  const { rows: [user] } = await query(
    'SELECT name, font, text_size AS "textSize" FROM users WHERE id = $1', [userId]
  );
  return { ...user, tasks: await loadTasks({ query }, userId) };
}

export async function saveSettings(userId, { font, textSize }) {
  if (!Object.hasOwn(FONTS, font) || !Object.hasOwn(TEXT_SIZES, textSize)) {
    throw new UserError('Choose a font and size from the list.');
  }
  await query('UPDATE users SET font = $2, text_size = $3 WHERE id = $1', [userId, font, textSize]);
}

// Applies one of the functions in tasks.js to someone's tasks and saves what changed.
// Locking the account makes changes from several tabs or devices happen one at a time.
export function changeTasks(userId, change) {
  return transaction(async (db) => {
    await db.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const before = await loadTasks(db, userId);
    const after = change(before);
    if (after.length > Math.max(MAX_TASKS, before.length)) {
      throw new UserError('You have reached 1,000 tasks. Delete some old ones first.');
    }

    const kept = new Set(after.map((task) => task.id));
    const removed = before.filter((task) => !kept.has(task.id)).map((task) => task.id);
    if (removed.length) {
      await db.query('DELETE FROM tasks WHERE user_id = $1 AND id = ANY($2::uuid[])', [userId, removed]);
    }
    for (const task of after.filter((item) => !before.includes(item))) {
      await db.query(`
        INSERT INTO tasks (id, user_id, title, notes, deadline, priority, repeat, repeat_from, done, next_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (id) DO UPDATE SET title = excluded.title, notes = excluded.notes,
          deadline = excluded.deadline, priority = excluded.priority, repeat = excluded.repeat,
          repeat_from = excluded.repeat_from, done = excluded.done, next_id = excluded.next_id
        WHERE tasks.user_id = excluded.user_id
      `, [task.id, userId, task.title, task.notes, task.deadline, task.priority, task.repeat,
        task.repeatFrom, task.done, task.nextId]);
    }
  });
}
