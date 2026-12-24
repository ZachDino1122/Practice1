import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, currentAccount, getSnapshot, login, logout, parse, register, updateAccount,
} from '../lib/store.js';

let saved;
beforeEach(() => {
  saved = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
  });
});

const current = () => currentAccount(parse(getSnapshot()));

test('register, log out, then log in with the right password only', async () => {
  await register(' Zach ', 'secret-1');
  assert.equal(current().name, 'Zach');
  await assert.rejects(register('zach', 'secret-2'), /already taken/);
  logout();
  assert.equal(current(), null);
  await assert.rejects(login('Zach', 'wrong'), /Wrong name or password/);
  await assert.rejects(login('Nobody', 'secret-1'), /Wrong name or password/);
  assert.equal(current(), null);
  await login('ZACH', 'secret-1');
  assert.equal(current().name, 'Zach');
  assert.ok(!saved.get(STORAGE_KEY).includes('secret-1'), 'the password itself is never saved');
});

test('short passwords and empty names are rejected', async () => {
  await assert.rejects(register('Zach', 'abcd'), /at least 5/);
  await assert.rejects(register('  ', 'secret-1'), /Enter a name/);
});

test('each account has its own tasks and settings', async () => {
  await register('Alice', 'secret-1');
  const alice = current().id;
  updateAccount(alice, () => ({ tasks: ['private'], font: 'georgia' }));
  logout();
  await register('Bob', 'secret-2');
  assert.deepEqual([current().tasks, current().font], [[], 'segoe']);
  assert.throws(() => updateAccount(alice, () => ({ tasks: [] })), /log in again/);
  await login('Alice', 'secret-1');
  assert.deepEqual([current().tasks, current().font], [['private'], 'georgia']);
});

test('logins expire', () => {
  const accounts = [{ id: 'a' }];
  assert.ok(currentAccount({ accounts, session: { accountId: 'a', expiresAt: Date.now() + 1000 } }));
  assert.equal(currentAccount({ accounts, session: { accountId: 'a', expiresAt: Date.now() - 1 } }), null);
});

test('a full or blocked storage gives a clear error', async () => {
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  await assert.rejects(register('Zach', 'secret-1'), /could not save/);
});
