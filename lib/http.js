// Shared handling for the API routes. Server only.
import { SESSION_SECONDS, getAccount, sessionUser, startSession } from './accounts.js';
import { UserError } from './errors.js';

const MAX_BODY_LENGTH = 20000;

const reply = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

// Turns errors into responses. Unexpected ones are logged, never shown.
export const route = (handler) => async (request, context) => {
  try {
    return await handler(request, context);
  } catch (error) {
    if (error instanceof UserError) return reply({ error: error.message }, error.status);
    console.error(error);
    return reply({ error: 'Something went wrong. Please try again.' }, 500);
  }
};

export async function readJson(request) {
  // Requiring JSON also stops other websites submitting plain forms to this app.
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new UserError('Expected JSON.', 415);
  }
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) throw new UserError('That is too long.', 413);
  let body = null;
  try {
    body = JSON.parse(text);
  } catch { /* reported below */ }
  if (!body || typeof body !== 'object') throw new UserError('Invalid JSON.');
  return body;
}

// Vercel sets x-real-ip itself, so visitors cannot fake it there.
export const clientIp = (request) =>
  request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for') ?? 'local';

export const sessionToken = (request) =>
  /(?:^|;\s*)session=([a-f0-9]{64})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1];

const sessionCookie = (token, seconds) =>
  `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}${process.env.VERCEL ? '; Secure' : ''}`;

export async function requireUser(request) {
  const token = sessionToken(request);
  const userId = token && await sessionUser(token);
  if (!userId) throw new UserError('Please log in.', 401);
  return userId;
}

export const accountReply = async (userId) => reply(await getAccount(userId));

export async function loggedInReply(userId) {
  const token = await startSession(userId);
  return reply(await getAccount(userId), 200, { 'Set-Cookie': sessionCookie(token, SESSION_SECONDS) });
}

export const loggedOutReply = () => reply({}, 200, { 'Set-Cookie': sessionCookie('', 0) });
