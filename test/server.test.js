const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server.js');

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

async function call(method, url, body, cookie) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + url, { method, headers, body: body && JSON.stringify(body) });
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, data: await res.json(), setCookie, cookie: setCookie?.split(';')[0] };
}

const register = (name) => call('POST', '/api/register', { name, password: 'password-123' });

test('tasks cannot be seen or changed without logging in', async () => {
  assert.equal((await call('GET', '/api/tasks')).status, 401);
  assert.equal((await call('POST', '/api/tasks', { title: 'x', deadline: '2027-01-01' })).status, 401);
  assert.equal((await call('DELETE', '/api/tasks/1')).status, 401);
  assert.equal((await call('GET', '/api/tasks', null, `session=${'a'.repeat(64)}`)).status, 401);
});

test('register, log out, then log in with the right password only', async () => {
  const { status, cookie, setCookie } = await register('Alice');
  assert.equal(status, 201);
  assert.match(setCookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await register('alice')).status, 409);
  assert.equal((await call('POST', '/api/logout', null, cookie)).status, 200);
  assert.equal((await call('GET', '/api/tasks', null, cookie)).status, 401);
  assert.equal((await call('POST', '/api/login', { name: 'Alice', password: 'wrong-password' })).status, 401);
  assert.equal((await call('POST', '/api/login', { name: 'Nobody', password: 'password-123' })).status, 401);
  const login = await call('POST', '/api/login', { name: 'Alice', password: 'password-123' });
  assert.equal(login.status, 200);
  assert.equal((await call('GET', '/api/me', null, login.cookie)).data.name, 'Alice');
});

test('add, sort, complete and delete tasks', async () => {
  const { cookie } = await register('Bob');
  const later = await call('POST', '/api/tasks', { title: 'Later', deadline: '2027-05-01' }, cookie);
  await call('POST', '/api/tasks', { title: 'Sooner', deadline: '2027-01-01' }, cookie);
  const titles = async () => (await call('GET', '/api/tasks', null, cookie)).data.map((t) => t.title);
  assert.deepEqual(await titles(), ['Sooner', 'Later']);
  assert.equal((await call('PATCH', `/api/tasks/${later.data.id}`, { done: true }, cookie)).status, 200);
  assert.equal((await call('GET', '/api/tasks', null, cookie)).data[1].done, 1);
  assert.equal((await call('DELETE', `/api/tasks/${later.data.id}`, null, cookie)).status, 200);
  assert.deepEqual(await titles(), ['Sooner']);
});

test('people cannot see, complete or delete each other\'s tasks', async () => {
  const carol = (await register('Carol')).cookie;
  const dave = (await register('Dave')).cookie;
  const { data } = await call('POST', '/api/tasks', { title: 'Private', deadline: '2027-01-01' }, carol);
  assert.deepEqual((await call('GET', '/api/tasks', null, dave)).data, []);
  assert.equal((await call('DELETE', `/api/tasks/${data.id}`, null, dave)).status, 404);
  assert.equal((await call('PATCH', `/api/tasks/${data.id}`, { done: true }, dave)).status, 404);
  assert.equal((await call('GET', '/api/tasks', null, carol)).data.length, 1);
});

test('bad input is rejected', async () => {
  const { cookie } = await register('Erin');
  assert.equal((await call('POST', '/api/register', { name: 'Short', password: 'abc' })).status, 400);
  // The length rule is for new accounts; logging in just checks the password.
  assert.equal((await call('POST', '/api/login', { name: 'Erin', password: 'abc' })).status, 401);
  for (const body of [
    { title: ' ', deadline: '2027-01-01' },
    { title: 'No deadline' },
    { title: 'Impossible date', deadline: '2027-02-30' },
    { title: 'Bad repeat', deadline: '2027-01-01', repeat: 'hourly' },
    { title: 'Bad priority', deadline: '2027-01-01', priority: 9 },
    { title: 'Long notes', deadline: '2027-01-01', notes: 'x'.repeat(2001) },
  ]) {
    assert.equal((await call('POST', '/api/tasks', body, cookie)).status, 400);
  }
});

test('repeated wrong passwords are blocked', async () => {
  await register('Frank');
  const guess = () => call('POST', '/api/login', { name: 'Frank', password: 'wrong-password' });
  const results = await Promise.all(Array.from({ length: 11 }, guess));
  assert.equal(results.filter((r) => r.status === 401).length, 10);
  assert.equal(results.filter((r) => r.status === 429).length, 1);
});
