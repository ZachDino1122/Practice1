import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, between, onOrAfter, today } from '../lib/repeat.js';
import { addTask, editTask, entriesBetween, removeTask, setDone, sortTasks } from '../lib/tasks.js';

const summary = (tasks) => sortTasks(tasks).map((t) => [t.title, t.deadline, t.repeat, t.done]);

test('repeat dates', () => {
  assert.equal(onOrAfter('2027-01-01', 'daily', '2027-01-02'), '2027-01-02');
  assert.equal(onOrAfter('2027-01-01', 'weekdays', '2027-01-02'), '2027-01-04'); // Friday to Monday
  assert.equal(onOrAfter('2027-01-01', 'weekly', '2027-01-02'), '2027-01-08');
  assert.equal(onOrAfter('2027-01-01', 'fortnightly', '2027-01-02'), '2027-01-15');
  assert.equal(onOrAfter('2027-01-31', 'monthly', '2027-02-01'), '2027-02-28');
  assert.equal(onOrAfter('2027-01-31', 'monthly', '2027-03-01'), '2027-03-31');
  assert.equal(onOrAfter('2028-02-29', 'yearly', '2028-03-01'), '2029-02-28');
  assert.equal(onOrAfter('2028-02-29', 'yearly', '2032-01-01'), '2032-02-29');
  assert.deepEqual(between('2027-01-01', 'weekly', '2027-01-05', '2027-01-22'),
    ['2027-01-08', '2027-01-15', '2027-01-22']);
});

test('add, sort, edit, complete and delete', () => {
  let tasks = addTask([], { title: ' Later ', deadline: '2027-05-01' });
  tasks = addTask(tasks, { title: 'Sooner', deadline: '2027-01-01', notes: 'a\nb', priority: 2 });
  assert.deepEqual(sortTasks(tasks).map((t) => t.title), ['Sooner', 'Later']);
  const [sooner, later] = sortTasks(tasks);
  tasks = editTask(tasks, later.id, { title: 'First', deadline: '2026-01-01', repeat: 'weekly' });
  assert.partialDeepStrictEqual(sortTasks(tasks)[0],
    { id: later.id, title: 'First', repeat: 'weekly', repeatFrom: '2026-01-01' });
  tasks = setDone(tasks, sooner.id, true);
  assert.equal(sortTasks(tasks).at(-1).title, 'Sooner');
  assert.throws(() => editTask(tasks, sooner.id, { title: 'x', deadline: '2027-01-01' }));
  assert.deepEqual(removeTask(tasks, sooner.id).map((t) => t.title), ['First']);
});

test('bad input is rejected', () => {
  for (const input of [
    { title: ' ', deadline: '2027-01-01' },
    { title: 'No deadline' },
    { title: 'Impossible date', deadline: '2027-02-30' },
    { title: 'Bad repeat', deadline: '2027-01-01', repeat: 'hourly' },
    { title: 'Bad priority', deadline: '2027-01-01', priority: 9 },
    { title: 'Long notes', deadline: '2027-01-01', notes: 'x'.repeat(2001) },
  ]) assert.throws(() => addTask([], input), input.title);
});

test('completing a repeating task adds the next one, and un-ticking undoes it', () => {
  const start = addTask([], { title: 'Rent', deadline: '2030-01-31', repeat: 'monthly' });
  const { id } = start[0];
  const ticked = setDone(start, id, true);
  assert.deepEqual(summary(ticked), [
    ['Rent', '2030-02-28', 'monthly', false], ['Rent', '2030-01-31', 'monthly', true],
  ]);
  assert.equal(setDone(ticked, id, true), ticked); // ticking twice must not add two
  assert.deepEqual(setDone(ticked, id, false), start);

  // Once the next one is completed too, un-ticking the first leaves the series alone.
  const both = setDone(ticked, sortTasks(ticked)[0].id, true);
  assert.deepEqual(summary(setDone(both, id, false)), [
    ['Rent', '2030-01-31', 'none', false], ['Rent', '2030-03-31', 'monthly', false],
    ['Rent', '2030-02-28', 'monthly', true],
  ]);
});

test('an overdue repeating task skips the dates already missed', () => {
  const tasks = addTask([], { title: 'Daily', deadline: addDays(today(), -10), repeat: 'daily' });
  assert.equal(sortTasks(setDone(tasks, tasks[0].id, true))[0].deadline, today());
});

test('the calendar shows tasks and their upcoming repeats', () => {
  const tasks = addTask([], { title: 'Weekly', deadline: '2030-01-01', repeat: 'weekly' });
  const entries = entriesBetween(tasks, '2030-01-01', '2030-01-15');
  assert.deepEqual([...entries].map(([date, [entry]]) => [date, entry.upcoming]),
    [['2030-01-01', false], ['2030-01-08', true], ['2030-01-15', true]]);
});
