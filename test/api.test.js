// Runs the real API routes against the Neon branch in .env.local. Never against production.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as accountRoute from '../app/api/account/route.js';
import * as loginRoute from '../app/api/login/route.js';
import * as logoutRoute from '../app/api/logout/route.js';
import * as registerRoute from '../app/api/register/route.js';
import * as taskRoute from '../app/api/tasks/[id]/route.js';
import * as tasksRoute from '../app/api/tasks/route.js';
import { getPool, query } from '../lib/db.js';
import { addDays, today } from '../lib/repeat.js';

const { DATABASE_URL, NEON_BRANCH } = process.env;
const skip = !DATABASE_URL || !NEON_BRANCH || NEON_BRANCH === 'production'
  ? 'needs a Neon branch other than production' : false;

const run = `test-${crypto.randomUUID().slice(0, 8)}`;
const routes = {
  '/api/account': accountRoute, '/api/login': loginRoute, '/api/logout': logoutRoute,
  '/api/register': registerRoute, '/api/tasks': tasksRoute,
};

after(async () => {
  if (skip) return;
  await query('DELETE FROM users WHERE name LIKE $1', [`${run}-%`]);
  await query('DELETE FROM attempts WHERE key LIKE $1', [`%${run}%`]);
  await getPool().end();
});

// Makes requests like a browser would, remembering the login cookie.
function browser() {
  let cookie = '';
  const call = async (method, path, body) => {
    const id = /^\/api\/tasks\/(.+)$/.exec(path)?.[1];
    const headers = { cookie, 'x-real-ip': run };
    if (body) headers['content-type'] = 'application/json';
    const request = new Request(`http://localhost${path}`, { method, headers, body: body && JSON.stringify(body) });
    const response = await (id ? taskRoute : routes[path])[method](request, { params: Promise.resolve({ id }) });
    call.setCookie = response.headers.get('set-cookie');
    if (call.setCookie) cookie = call.setCookie.split(';')[0];
    return { status: response.status, data: await response.json() };
  };
  return call;
}

async function signUp(name) {
  const call = browser();
  const { status } = await call('POST', '/api/register', { name: `${run}-${name}`, password: 'password-123' });
  assert.equal(status, 200);
  return call;
}

test('nothing can be seen or changed without logging in', { skip }, async () => {
  const call = browser();
  for (const [method, path, body] of [
    ['GET', '/api/account'], ['PATCH', '/api/account', { font: 'arial', textSize: 16 }],
    ['POST', '/api/tasks', { title: 'x', deadline: '2027-01-01' }],
    ['PUT', '/api/tasks/x', {}], ['PATCH', '/api/tasks/x', {}], ['DELETE', '/api/tasks/x'],
  ]) assert.equal((await call(method, path, body)).status, 401, `${method} ${path}`);
});

test('register, log out, then log in with the right password only', { skip }, async () => {
  const name = `${run}-Alice`;
  const call = await signUp('Alice');
  assert.match(call.setCookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await browser()('POST', '/api/register', { name: name.toUpperCase(), password: 'password-123' })).status, 409);
  assert.equal((await browser()('POST', '/api/register', { name: `${run}-Short`, password: 'abc' })).status, 400);
  await call('POST', '/api/logout');
  assert.equal((await call('GET', '/api/account')).status, 401);
  assert.equal((await call('POST', '/api/login', { name, password: 'wrong-password' })).status, 401);
  assert.equal((await call('POST', '/api/login', { name: `${run}-Nobody`, password: 'password-123' })).status, 401);
  const { status, data } = await call('POST', '/api/login', { name, password: 'password-123' });
  assert.equal(status, 200);
  assert.deepEqual(data, { name, font: 'segoe', textSize: 16, tasks: [] });
  const { rows } = await query('SELECT password_hash FROM users WHERE name = $1', [name]);
  assert.ok(!rows[0].password_hash.includes('password-123'));
});

test('tasks and settings are saved, and stay private to their owner', { skip }, async () => {
  const bob = await signUp('Bob');
  const eve = await signUp('Eve');
  const fields = { title: 'Report', notes: 'a\nb', deadline: '2027-01-31', priority: 2, repeat: 'monthly' };
  const { id } = (await bob('POST', '/api/tasks', fields)).data.tasks[0];
  assert.equal((await bob('PATCH', '/api/account', { font: 'georgia', textSize: 20 })).status, 200);
  assert.equal((await bob('PATCH', '/api/account', { font: 'other', textSize: 20 })).status, 400);

  assert.deepEqual((await eve('GET', '/api/account')).data.tasks, []);
  assert.equal((await eve('PUT', `/api/tasks/${id}`, fields)).status, 404);
  assert.equal((await eve('PATCH', `/api/tasks/${id}`, { done: true, today: today() })).status, 404);
  await eve('DELETE', `/api/tasks/${id}`);

  const { data } = await bob('GET', '/api/account');
  assert.partialDeepStrictEqual(data, { font: 'georgia', textSize: 20 });
  assert.deepEqual(data.tasks, [{ id, ...fields, repeatFrom: '2027-01-31', done: false, nextId: null }]);
});

test('edit, complete, undo and delete a repeating task', { skip }, async () => {
  const call = await signUp('Carol');
  const fields = { title: 'Rent', deadline: '2030-01-31', repeat: 'monthly' };
  const { id } = (await call('POST', '/api/tasks', fields)).data.tasks[0];
  const tick = async (done) => (await call('PATCH', `/api/tasks/${id}`, { done, today: today() })).data.tasks;

  assert.equal((await call('PUT', `/api/tasks/${id}`, { ...fields, title: 'Rent 2' })).data.tasks[0].title, 'Rent 2');
  // Two ticks at the same moment must still add only one follow-up.
  await Promise.all([tick(true), tick(true)]);
  const { tasks } = (await call('GET', '/api/account')).data;
  assert.deepEqual(tasks.map((t) => [t.deadline, t.done]), [['2030-01-31', true], ['2030-02-28', false]]);
  assert.deepEqual((await tick(false)).map((t) => [t.deadline, t.done]), [['2030-01-31', false]]);
  assert.deepEqual((await call('DELETE', `/api/tasks/${id}`)).data.tasks, []);
});

test('bad input is rejected', { skip }, async () => {
  const call = await signUp('Dave');
  assert.equal((await call('POST', '/api/tasks', { title: 'x', deadline: '2027-02-30' })).status, 400);
  const { id } = (await call('POST', '/api/tasks', { title: 'x', deadline: '2027-01-01' })).data.tasks[0];
  assert.equal((await call('PATCH', `/api/tasks/${id}`, { done: true, today: addDays(today(), 9) })).status, 400);
  const form = new Request('http://localhost/api/login', { method: 'POST', body: 'name=x' });
  assert.equal((await loginRoute.POST(form)).status, 415);
});

test('repeated wrong passwords are blocked', { skip }, async () => {
  const guess = () => browser()('POST', '/api/login', { name: `${run}-Frank`, password: 'wrong-password' });
  const results = await Promise.all(Array.from({ length: 11 }, guess));
  assert.equal(results.filter((r) => r.status === 401).length, 10);
  assert.equal(results.filter((r) => r.status === 429).length, 1);
});
