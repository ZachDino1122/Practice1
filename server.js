const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const Repeat = require('./public/repeat.js');

const scrypt = promisify(crypto.scrypt);

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;
const MAX_BODY_BYTES = 20 * 1024;
const FONTS = ['segoe', 'arial', 'verdana', 'trebuchet', 'georgia', 'times', 'comic', 'consolas'];
const TEXT_SIZES = [14, 16, 18, 20, 24];

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/repeat.js': ['repeat.js', 'text/javascript; charset=utf-8'],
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
  if (typeof value !== 'string' || !/^2\d{3}-\d{2}-\d{2}$/.test(value)) return false;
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
  if (!password || password.length > 200) {
    throw new HttpError(400, 'Enter a password of up to 200 characters.');
  }
  return { name, password };
}

function readTask(body) {
  const { deadline, priority = 1, repeat = 'none' } = body;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (!title || title.length > 200) throw new HttpError(400, 'Enter a task of up to 200 characters.');
  if (notes.length > 2000) throw new HttpError(400, 'Notes can be up to 2,000 characters.');
  if (!isRealDate(deadline)) throw new HttpError(400, 'Choose a valid deadline.');
  if (![0, 1, 2].includes(priority)) throw new HttpError(400, 'Choose a valid priority.');
  if (repeat !== 'none' && !Repeat.names.includes(repeat)) {
    throw new HttpError(400, 'Choose a valid repeat option.');
  }
  return { title, notes, deadline, priority, repeat };
}

// Adds columns that databases made by an earlier version do not have yet.
function addMissingColumns(db, table, columns) {
  const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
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

  addMissingColumns(db, 'users', {
    font: "TEXT NOT NULL DEFAULT 'segoe'",
    text_size: 'INTEGER NOT NULL DEFAULT 16',
  });
  addMissingColumns(db, 'tasks', {
    notes: "TEXT NOT NULL DEFAULT ''",
    priority: 'INTEGER NOT NULL DEFAULT 1', // 0 low, 1 normal, 2 high
    repeat: "TEXT NOT NULL DEFAULT 'none'",
    repeat_from: 'TEXT', // the first date of the series
    next_id: 'INTEGER', // on a completed repeating task: the task created to follow it
  });

  const insertTask = db.prepare(`
    INSERT INTO tasks (user_id, title, notes, deadline, priority, repeat, repeat_from)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  function transaction(action) {
    db.exec('BEGIN');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  // Once the follow-up task is edited, completed or deleted, un-ticking the earlier
  // one must no longer remove it, so the earlier one becomes a one-off.
  function unlinkFollowUp(id) {
    db.prepare("UPDATE tasks SET next_id = NULL, repeat = 'none' WHERE next_id = ?").run(id);
  }

  function setDone(task, done) {
    if (Boolean(task.done) === done) return;
    let nextId = null;
    if (done) {
      unlinkFollowUp(task.id);
      if (task.repeat !== 'none') {
        // Skip dates already missed, so an old daily task does not come back overdue.
        const dayAfter = Repeat.addDays(task.deadline, 1);
        const today = Repeat.today();
        const next = Repeat.onOrAfter(
          task.repeat_from, task.repeat, dayAfter > today ? dayAfter : today
        );
        if (isRealDate(next)) {
          nextId = insertTask.run(task.user_id, task.title, task.notes, next,
            task.priority, task.repeat, task.repeat_from).lastInsertRowid;
        }
      }
    } else if (task.next_id) {
      db.prepare('DELETE FROM tasks WHERE id = ?').run(task.next_id);
    }
    db.prepare('UPDATE tasks SET done = ?, next_id = ? WHERE id = ?').run(done ? 1 : 0, nextId, task.id);
  }

  const profile = (user) => ({ name: user.name, font: user.font, textSize: user.text_size });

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
      SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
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
      if (password.length < 8) {
        throw new HttpError(400, 'Your password must be at least 8 characters.');
      }
      const hash = await hashPassword(password);
      const result = db.prepare(
        'INSERT INTO users (name, password_hash) VALUES (?, ?) ON CONFLICT DO NOTHING'
      ).run(name, hash);
      if (!result.changes) throw new HttpError(409, 'That name is already taken.');
      startSession(res, result.lastInsertRowid);
      return send(res, 201, profile(
        db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)
      ));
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
      return send(res, 200, profile(user));
    }

    if (!pathname.startsWith('/api/')) throw new HttpError(404, 'Not found.');

    // Everything below needs a login.
    const user = getUser(req);

    if (route === 'GET /api/me') return send(res, 200, profile(user));

    if (route === 'PUT /api/settings') {
      const { font, textSize } = await readJson(req);
      if (!FONTS.includes(font) || !TEXT_SIZES.includes(textSize)) {
        throw new HttpError(400, 'Choose a font and size from the list.');
      }
      db.prepare('UPDATE users SET font = ?, text_size = ? WHERE id = ?').run(font, textSize, user.id);
      return send(res, 200, {});
    }

    if (route === 'POST /api/logout') {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(getToken(req)));
      res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      return send(res, 200, {});
    }

    if (route === 'GET /api/tasks') {
      return send(res, 200, db.prepare(`
        SELECT id, title, notes, deadline, priority, repeat, repeat_from AS repeatFrom, done
        FROM tasks WHERE user_id = ? ORDER BY done, deadline, priority DESC, id
      `).all(user.id));
    }

    if (route === 'POST /api/tasks') {
      const task = readTask(await readJson(req));
      const { lastInsertRowid } = insertTask.run(user.id, task.title, task.notes, task.deadline,
        task.priority, task.repeat, task.deadline);
      return send(res, 201, { id: lastInsertRowid });
    }

    const taskMatch = /^\/api\/tasks\/(\d{1,15})$/.exec(pathname);
    if (taskMatch && ['DELETE', 'PATCH', 'PUT'].includes(req.method)) {
      const id = Number(taskMatch[1]);
      const body = req.method === 'DELETE' ? null : await readJson(req);
      const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, user.id);
      if (!task) throw new HttpError(404, 'Task not found.');

      if (req.method === 'DELETE') {
        transaction(() => {
          unlinkFollowUp(id);
          db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
        });
      } else if (req.method === 'PATCH') {
        if (typeof body.done !== 'boolean') throw new HttpError(400, 'done must be true or false.');
        transaction(() => setDone(task, body.done));
      } else {
        const edited = readTask(body);
        if (task.done) throw new HttpError(409, 'Un-tick this task before editing it.');
        const sameSeries = edited.deadline === task.deadline && edited.repeat === task.repeat;
        transaction(() => {
          unlinkFollowUp(id);
          db.prepare(`
            UPDATE tasks SET title = ?, notes = ?, deadline = ?, priority = ?, repeat = ?, repeat_from = ?
            WHERE id = ?
          `).run(edited.title, edited.notes, edited.deadline, edited.priority, edited.repeat,
            sameSeries ? task.repeat_from : edited.deadline, id);
        });
      }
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
