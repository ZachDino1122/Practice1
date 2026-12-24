import { saveSettings } from '../../../lib/accounts.js';
import { accountReply, readJson, requireUser, route } from '../../../lib/http.js';

export const GET = route(async (request) => accountReply(await requireUser(request)));

export const PATCH = route(async (request) => {
  const userId = await requireUser(request);
  await saveSettings(userId, await readJson(request));
  return accountReply(userId);
});
