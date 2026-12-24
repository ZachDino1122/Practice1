import { login } from '../../../lib/accounts.js';
import { clientIp, loggedInReply, readJson, route } from '../../../lib/http.js';

export const POST = route(async (request) => {
  const { name, password } = await readJson(request);
  return loggedInReply(await login(name, password, clientIp(request)));
});
