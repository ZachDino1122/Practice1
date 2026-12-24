// Changes to a list of tasks. Every function returns a new list.
import { UserError } from './errors.js';
import { REPEATS, addDays, between, isValidDate, onOrAfter, today } from './repeat.js';

function clean(input) {
  const title = String(input.title ?? '').replaceAll('\0', '').trim();
  const notes = String(input.notes ?? '').replaceAll('\0', '').trim();
  const { deadline, priority = 1, repeat = 'none' } = input;
  if (!title || title.length > 200) throw new UserError('Enter a task of up to 200 characters.');
  if (notes.length > 2000) throw new UserError('Notes can be up to 2,000 characters.');
  if (!isValidDate(deadline)) throw new UserError('Choose a valid deadline.');
  if (![0, 1, 2].includes(priority)) throw new UserError('Choose a valid priority.');
  if (repeat !== 'none' && !REPEATS.includes(repeat)) throw new UserError('Choose a valid repeat option.');
  return { title, notes, deadline, priority, repeat };
}

function find(tasks, id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) throw new UserError('That task no longer exists.', 404);
  return task;
}

const replace = (tasks, id, changes) =>
  tasks.map((task) => (task.id === id ? { ...task, ...changes } : task));

// A completed repeating task remembers the task that followed it (nextId), so un-ticking
// can undo it. Once the follow-up is edited, completed or deleted that must stop, so the
// earlier task becomes a one-off.
const unlinkFollowUp = (tasks, id) =>
  tasks.map((task) => (task.nextId === id ? { ...task, nextId: null, repeat: 'none' } : task));

const create = (fields, repeatFrom) =>
  ({ id: crypto.randomUUID(), ...fields, repeatFrom, done: false, nextId: null });

export function addTask(tasks, input) {
  const fields = clean(input);
  return [...tasks, create(fields, fields.deadline)];
}

export function editTask(tasks, id, input) {
  const task = find(tasks, id);
  const fields = clean(input);
  if (task.done) throw new UserError('Un-tick this task before editing it.');
  const sameSeries = fields.deadline === task.deadline && fields.repeat === task.repeat;
  return replace(unlinkFollowUp(tasks, id), id, {
    ...fields,
    repeatFrom: sameSeries ? task.repeatFrom : fields.deadline,
  });
}

export function removeTask(tasks, id) {
  return unlinkFollowUp(tasks, id).filter((task) => task.id !== id);
}

export function setDone(tasks, id, done, now = today()) {
  const task = find(tasks, id);
  if (task.done === done) return tasks;
  if (!done) {
    return replace(tasks.filter((item) => item.id !== task.nextId), id, { done: false, nextId: null });
  }

  const others = unlinkFollowUp(tasks, id);
  if (task.repeat === 'none') return replace(others, id, { done: true });
  // Skip dates already missed, so an old daily task does not come back overdue.
  const start = [addDays(task.deadline, 1), now].sort().at(-1);
  const deadline = onOrAfter(task.repeatFrom, task.repeat, start);
  if (!isValidDate(deadline)) return replace(others, id, { done: true });
  const { title, notes, priority, repeat } = task;
  const next = create({ title, notes, deadline, priority, repeat }, task.repeatFrom);
  return [...replace(others, id, { done: true, nextId: next.id }), next];
}

export function sortTasks(tasks) {
  return [...tasks].sort((a, b) =>
    a.done - b.done || a.deadline.localeCompare(b.deadline) || b.priority - a.priority);
}

// Everything due from one date to another, as a map of date to entries.
// Future dates of repeating tasks are marked upcoming: they are not real tasks yet.
export function entriesBetween(tasks, from, to) {
  const entries = new Map();
  const add = (date, task, upcoming) => {
    if (!entries.has(date)) entries.set(date, []);
    entries.get(date).push({ task, upcoming });
  };
  for (const task of tasks) {
    if (task.deadline >= from && task.deadline <= to) add(task.deadline, task, false);
    if (!task.done && task.repeat !== 'none') {
      const start = [from, addDays(task.deadline, 1), today()].sort().at(-1);
      for (const date of between(task.repeatFrom, task.repeat, start, to)) add(date, task, true);
    }
  }
  return entries;
}
