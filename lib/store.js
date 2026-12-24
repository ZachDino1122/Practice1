// Accounts and tasks, saved in this browser's local storage.
//
// This login keeps accounts apart on a shared browser. It is not strong security:
// anyone who can use this browser's developer tools can read what is saved here.
export const STORAGE_KEY = 'task-dashboard';
export const MIN_PASSWORD_LENGTH = 5;
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const HASH_ITERATIONS = 600000;

const listeners = new Set();

export function subscribe(listener) {
  listeners.add(listener);
  window.addEventListener('storage', listener); // changes made in other tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function getSnapshot() {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return ''; // storage is blocked; saving will show an error
  }
}

export const parse = (saved) => (saved ? JSON.parse(saved) : { accounts: [], session: null });

export function currentAccount({ accounts, session }) {
  if (!session || session.expiresAt <= Date.now()) return null;
  return accounts.find((account) => account.id === session.accountId) ?? null;
}

function save(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    throw new Error('Your browser could not save this. Its storage may be full or blocked.');
  }
  for (const listener of listeners) listener();
}

const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: HASH_ITERATIONS }, key, 256
  );
  return toHex(new Uint8Array(bits));
}

const newSession = (accountId) => ({ accountId, expiresAt: Date.now() + SESSION_MS });
const findByName = (accounts, name) =>
  accounts.find((account) => account.name.toLowerCase() === name.trim().toLowerCase());

export async function register(rawName, password) {
  const name = rawName.trim();
  if (!name || name.length > 50) throw new Error('Enter a name of up to 50 characters.');
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    throw new Error(`Your password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await hashPassword(password, salt);
  const state = parse(getSnapshot());
  if (findByName(state.accounts, name)) throw new Error('That name is already taken.');
  const account = { id: crypto.randomUUID(), name, salt, hash, font: 'segoe', textSize: 16, tasks: [] };
  save({ accounts: [...state.accounts, account], session: newSession(account.id) });
}

export async function login(name, password) {
  const account = findByName(parse(getSnapshot()).accounts, name);
  if (!account || await hashPassword(password, account.salt) !== account.hash) {
    throw new Error('Wrong name or password.');
  }
  save({ ...parse(getSnapshot()), session: newSession(account.id) });
}

export function logout() {
  save({ ...parse(getSnapshot()), session: null });
}

// Applies a change to the logged-in account, always starting from what is saved now
// so that two open tabs do not overwrite each other.
export function updateAccount(id, change) {
  const state = parse(getSnapshot());
  if (currentAccount(state)?.id !== id) {
    for (const listener of listeners) listener();
    throw new Error('Please log in again.');
  }
  save({
    ...state,
    accounts: state.accounts.map((account) =>
      (account.id === id ? { ...account, ...change(account) } : account)),
  });
}
