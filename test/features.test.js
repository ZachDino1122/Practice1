const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createServer } = require('../server.js');
const Repeat = require('../public/repeat.js');

let server;
let base;

before(async () => {
  server = createServer(':memory:');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

// Creates an account and returns a function that makes requests as that person.
async function signUp(name) {
  let cookie = '';
  const call = async (method, url, body) => {
    const headers = { Cookie: cookie };
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body && JSON.stringify(body) });
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: res.status, data: await res.json() };
  };
  assert.equal((await call('POST', '/api/register', { name, password: 'password-123' })).status, 201);
  return call;
}

test('repeat dates', () => {
  const next = Repeat.onOrAfter;
  assert.equal(next('2027-01-01', 'daily', '2027-01-02'), '2027-01-02');
  assert.equal(next('2027-01-01', 'weekdays', '2027-01-02'), '2027-01-04'); // Friday to Monday
  assert.equal(next('2027-01-01', 'weekly', '2027-01-02'), '2027-01-08');
  assert.equal(next('2027-01-01', 'fortnightly', '2027-01-02'), '2027-01-15');
  assert.equal(next('2027-01-31', 'monthly', '2027-02-01'), '2027-02-28');
  assert.equal(next('2027-01-31', 'monthly', '2027-03-01'), '2027-03-31');
  assert.equal(next('2028-02-29', 'yearly', '2028-03-01'), '2029-02-28');
  assert.equal(next('2028-02-29', 'yearly', '2032-01-01'), '2032-02-29');
  assert.deepEqual(Repeat.between('2027-01-01', 'weekly', '2027-01-05', '2027-01-22'),
    ['2027-01-08', '2027-01-15', '2027-01-22']);
});

test('details can be saved and edited, but only by their owner', async () => {
  const call = await signUp('Grace');
  const other = await signUp('Heidi');
  const read = async () => (await call('GET', '/api/tasks')).data[0];
  const task = { title: 'Report', notes: 'Line 1\nLine 2', deadline: '2027-01-01', priority: 2, repeat: 'none' };
  const { data: { id } } = await call('POST', '/api/tasks', task);
  assert.partialDeepStrictEqual(await read(), task);
  const edited = { title: 'Report v2', notes: '', deadline: '2027-02-01', priority: 0, repeat: 'weekly' };
  assert.equal((await other('PUT', `/api/tasks/${id}`, edited)).status, 404);
  assert.equal((await call('PUT', `/api/tasks/${id}`, edited)).status, 200);
  assert.partialDeepStrictEqual(await read(), { ...edited, repeatFrom: '2027-02-01' });
});

test('completing a repeating task adds the next one, and un-ticking undoes it', async () => {
  const call = await signUp('Ivan');
  const list = async () => (await call('GET', '/api/tasks')).data;
  const tick = (id, done) => call('PATCH', `/api/tasks/${id}`, { done });
  const { data: { id } } = await call('POST', '/api/tasks',
    { title: 'Rent', notes: 'Pay', deadline: '2030-01-31', priority: 2, repeat: 'monthly' });

  await tick(id, true);
  await tick(id, true); // ticking twice must not add two
  let all = await list();
  assert.equal(all.length, 2);
  assert.partialDeepStrictEqual(all[0],
    { title: 'Rent', notes: 'Pay', deadline: '2030-02-28', priority: 2, repeat: 'monthly', done: 0 });

  await tick(id, false);
  all = await list();
  assert.equal(all.length, 1);
  assert.partialDeepStrictEqual(all[0], { id, deadline: '2030-01-31', repeat: 'monthly', done: 0 });

  // Once the next one is completed too, un-ticking the first leaves the series alone.
  await tick(id, true);
  await tick((await list())[0].id, true);
  await tick(id, false);
  assert.deepEqual((await list()).map((t) => [t.deadline, t.repeat, t.done]), [
    ['2030-01-31', 'none', 0], ['2030-03-31', 'monthly', 0], ['2030-02-28', 'monthly', 1],
  ]);
});

test('an overdue repeating task skips the dates already missed', async () => {
  const call = await signUp('Judy');
  const { data: { id } } = await call('POST', '/api/tasks',
    { title: 'Daily', deadline: Repeat.addDays(Repeat.today(), -10), repeat: 'daily' });
  await call('PATCH', `/api/tasks/${id}`, { done: true });
  assert.equal((await call('GET', '/api/tasks')).data[0].deadline, Repeat.today());
});

test('font and text size are saved to the account', async () => {
  const call = await signUp('Kim');
  assert.deepEqual((await call('GET', '/api/me')).data, { name: 'Kim', font: 'segoe', textSize: 16 });
  assert.equal((await call('PUT', '/api/settings', { font: 'georgia', textSize: 20 })).status, 200);
  assert.equal((await call('PUT', '/api/settings', { font: 'other', textSize: 20 })).status, 400);
  assert.equal((await call('PUT', '/api/settings', { font: 'arial', textSize: 999 })).status, 400);
  assert.deepEqual((await call('GET', '/api/me')).data, { name: 'Kim', font: 'georgia', textSize: 20 });
});

test('databases from the first version keep their tasks', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-test-'));
  const file = path.join(folder, 'tasks.db');
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL);
    CREATE TABLE tasks (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL,
      deadline TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users VALUES (1, 'Old', 'x:y');
    INSERT INTO tasks VALUES (1, 1, 'Keep me', '2027-01-01', 0);
  `);
  old.close();
  for (let run = 0; run < 2; run++) { // starting a second time must work too
    const upgraded = createServer(file);
    await new Promise((resolve) => upgraded.listen(0, '127.0.0.1', resolve));
    await new Promise((resolve) => upgraded.close(resolve));
  }
  const db = new DatabaseSync(file);
  assert.partialDeepStrictEqual({ ...db.prepare('SELECT * FROM tasks').get() },
    { title: 'Keep me', deadline: '2027-01-01', notes: '', priority: 1, repeat: 'none' });
  db.close();
  fs.rmSync(folder, { recursive: true });
});
