import { endSession } from '../../../lib/accounts.js';
import { loggedOutReply, route, sessionToken } from '../../../lib/http.js';

export const POST = route(async (request) => {
  const token = sessionToken(request);
  if (token) await endSession(token);
  return loggedOutReply();
});
