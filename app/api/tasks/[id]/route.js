import { changeTasks } from '../../../../lib/accounts.js';
import { UserError } from '../../../../lib/errors.js';
import { accountReply, readJson, requireUser, route } from '../../../../lib/http.js';
import { daysBetween, isValidDate, today } from '../../../../lib/repeat.js';
import { editTask, removeTask, setDone } from '../../../../lib/tasks.js';

export const PUT = route(async (request, { params }) => {
  const userId = await requireUser(request);
  const { id } = await params;
  const fields = await readJson(request);
  await changeTasks(userId, (tasks) => editTask(tasks, id, fields));
  return accountReply(userId);
});

export const PATCH = route(async (request, { params }) => {
  const userId = await requireUser(request);
  const { id } = await params;
  const { done, today: date } = await readJson(request);
  if (typeof done !== 'boolean') throw new UserError('done must be true or false.');
  // The browser says what day it is, because the server may be in another time zone.
  if (!isValidDate(date) || Math.abs(daysBetween(today(), date)) > 1) {
    throw new UserError('Check the date on this device.');
  }
  await changeTasks(userId, (tasks) => setDone(tasks, id, done, date));
  return accountReply(userId);
});

export const DELETE = route(async (request, { params }) => {
  const userId = await requireUser(request);
  const { id } = await params;
  await changeTasks(userId, (tasks) => removeTask(tasks, id));
  return accountReply(userId);
});
