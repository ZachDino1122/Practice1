const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

const scrypt = promisify(crypto.scrypt);

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;
const MAX_BODY_BYTES = 10 * 1024;

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function hashPassword(password, salt = crypto.randomBytes(16)) {
  const key = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return crypto.timingSafeEqual(await scrypt(password, salt, 64), key);
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

async function readJson(req) {
  // Requiring JSON also stops other websites submitting plain forms to this app.
  if (!(req.headers['content-type'] || '').startsWith('application/json')) {
    throw new HttpError(415, 'Expected JSON.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'That is too long.');
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Invalid JSON.');
  return body;
}

function readCredentials(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!name || name.length > 50) throw new HttpError(400, 'Enter a name of up to 50 characters.');
  if (password.length < 8 || password.length > 200) {
    throw new HttpError(400, 'Your password must be 8 to 200 characters.');
  }
  return { name, password };
}

function createServer(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      deadline TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0
    );
  `);

  const attempts = new Map();
  const dummyHash = hashPassword(crypto.randomBytes(16).toString('hex'));

  function countAttempt(key) {
    const now = Date.now();
    for (const [k, entry] of attempts) if (entry.resetAt <= now) attempts.delete(k);
    const entry = attempts.get(key) || { count: 0, resetAt: now + LOGIN_WINDOW_MS };
    entry.count += 1;
    attempts.set(key, entry);
    if (entry.count > MAX_LOGIN_ATTEMPTS) {
      throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
    }
  }

  function getToken(req) {
    const match = /(?:^|;\s*)session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
    return match && match[1];
  }

  function getUser(req) {
    const token = getToken(req);
    const user = token && db.prepare(`
      SELECT users.id, users.name FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE token_hash = ? AND expires_at > ?
    `).get(hashToken(token), Date.now());
    if (!user) throw new HttpError(401, 'Please log in.');
    return user;
  }

  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)')
      .run(hashToken(token), userId, Date.now() + SESSION_MS);
    res.setHeader('Set-Cookie',
      `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
  }

  function send(res, status, data) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(data));
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');
    const route = `${req.method} ${pathname}`;

    if (req.method === 'GET' && Object.hasOwn(STATIC_FILES, pathname)) {
      const [file, type] = STATIC_FILES[pathname];
      const content = await fs.promises.readFile(path.join(__dirname, 'public', file));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(content);
    }

    if (route === 'POST /api/register') {
      const { name, password } = readCredentials(await readJson(req));
      const hash = await hashPassword(password);
      const result = db.prepare(
        'INSERT INTO users (name, password_hash) VALUES (?, ?) ON CONFLICT DO NOTHING'
      ).run(name, hash);
      if (!result.changes) throw new HttpError(409, 'That name is already taken.');
      startSession(res, result.lastInsertRowid);
      return send(res, 201, { name });
    }

    if (route === 'POST /api/login') {
      const { name, password } = readCredentials(await readJson(req));
      const key = `${req.socket.remoteAddress}|${name.toLowerCase()}`;
      countAttempt(key);
      const user = db.prepare('SELECT * FROM users WHERE name = ?').get(name);
      // Always check a hash, so timing does not reveal which names exist.
      const ok = await checkPassword(password, user ? user.password_hash : await dummyHash);
      if (!user || !ok) throw new HttpError(401, 'Wrong name or password.');
      attempts.delete(key);
      startSession(res, user.id);
      return send(res, 200, { name: user.name });
    }

    if (!pathname.startsWith('/api/')) throw new HttpError(404, 'Not found.');

    // Everything below needs a login.
    const user = getUser(req);

    if (route === 'GET /api/me') return send(res, 200, { name: user.name });

    if (route === 'POST /api/logout') {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(getToken(req)));
      res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      return send(res, 200, {});
    }

    if (route === 'GET /api/tasks') {
      return send(res, 200, db.prepare(
        'SELECT id, title, deadline, done FROM tasks WHERE user_id = ? ORDER BY done, deadline, id'
      ).all(user.id));
    }

    if (route === 'POST /api/tasks') {
      const body = await readJson(req);
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title || title.length > 200) {
        throw new HttpError(400, 'Enter a task of up to 200 characters.');
      }
      if (!isRealDate(body.deadline)) throw new HttpError(400, 'Choose a valid deadline.');
      const { lastInsertRowid } = db.prepare(
        'INSERT INTO tasks (user_id, title, deadline) VALUES (?, ?, ?)'
      ).run(user.id, title, body.deadline);
      return send(res, 201, { id: lastInsertRowid, title, deadline: body.deadline, done: 0 });
    }

    const taskMatch = /^\/api\/tasks\/(\d{1,15})$/.exec(pathname);
    if (taskMatch && (req.method === 'DELETE' || req.method === 'PATCH')) {
      const id = Number(taskMatch[1]);
      let result;
      if (req.method === 'DELETE') {
        result = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(id, user.id);
      } else {
        const { done } = await readJson(req);
        if (typeof done !== 'boolean') throw new HttpError(400, 'done must be true or false.');
        result = db.prepare('UPDATE tasks SET done = ? WHERE id = ? AND user_id = ?')
          .run(done ? 1 : 0, id, user.id);
      }
      if (!result.changes) throw new HttpError(404, 'Task not found.');
      return send(res, 200, {});
    }

    throw new HttpError(404, 'Not found.');
  }

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    handle(req, res).catch((error) => {
      if (!(error instanceof HttpError)) console.error(error);
      if (res.headersSent) return res.destroy();
      send(res, error.status || 500, {
        error: error instanceof HttpError ? error.message : 'Something went wrong.',
      });
    });
  });
  server.on('close', () => db.close());
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'tasks.db');
  // 127.0.0.1 means only this computer can open the app.
  createServer(dbPath).listen(port, '127.0.0.1', () => {
    console.log(`Task dashboard running at http://localhost:${port}`);
  });
}

module.exports = { createServer };
