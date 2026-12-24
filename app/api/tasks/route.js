import { changeTasks } from '../../../lib/accounts.js';
import { accountReply, readJson, requireUser, route } from '../../../lib/http.js';
import { addTask } from '../../../lib/tasks.js';

export const POST = route(async (request) => {
  const userId = await requireUser(request);
  const fields = await readJson(request);
  await changeTasks(userId, (tasks) => addTask(tasks, fields));
  return accountReply(userId);
});
