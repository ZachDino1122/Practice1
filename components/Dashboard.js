'use client';

import { useState } from 'react';
import { FONTS, TEXT_SIZES } from '../lib/display.js';
import { today } from '../lib/repeat.js';
import { logout, updateAccount } from '../lib/store.js';
import { addTask, editTask, removeTask, setDone, sortTasks } from '../lib/tasks.js';
import Calendar from './Calendar.js';
import TaskDialog from './TaskDialog.js';
import TaskItem from './TaskItem.js';

export default function Dashboard({ account }) {
  const [view, setView] = useState('list');
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // { task } to edit, or { deadline } to add

  const tasks = sortTasks(account.tasks);
  const open = tasks.filter((task) => !task.done);
  const overdue = open.filter((task) => task.deadline < today()).length;

  function run(action) {
    setError('');
    try {
      action();
    } catch (problem) {
      setError(problem.message);
    }
  }

  const updateTasks = (change) =>
    updateAccount(account.id, (saved) => ({ tasks: change(saved.tasks) }));
  const updateSettings = (settings) => run(() => updateAccount(account.id, () => settings));

  // Errors here are shown inside the dialog.
  const saveTask = (fields) => updateTasks((saved) => (dialog.task
    ? editTask(saved, dialog.task.id, fields)
    : addTask(saved, fields)));

  function deleteTask(task) {
    const repeats = !task.done && task.repeat !== 'none';
    if (window.confirm(`Delete "${task.title}"?${repeats ? ' It will stop repeating.' : ''}`)) {
      run(() => updateTasks((saved) => removeTask(saved, task.id)));
    }
  }

  const renderTask = (task) => (
    <TaskItem key={task.id} task={task}
      onDone={(done) => run(() => updateTasks((saved) => setDone(saved, task.id, done)))}
      onEdit={() => setDialog({ task })}
      onDelete={() => deleteTask(task)} />
  );

  return (
    <div className="dashboard">
      <header>
        <div>
          <h1>My tasks</h1>
          <p id="summary" className="hint" aria-live="polite">
            {open.length} to do{overdue > 0 && `, ${overdue} overdue`}
          </p>
        </div>
        <div className="account">
          <span>{account.name}</span>
          <button id="logout" type="button" onClick={() => run(logout)}>Log out</button>
        </div>
      </header>

      <main>
        <div className="toolbar">
          <div className="views" role="group" aria-label="View">
            <button id="show-list" type="button" aria-pressed={view === 'list'}
              onClick={() => setView('list')}>List</button>
            <button id="show-calendar" type="button" aria-pressed={view === 'calendar'}
              onClick={() => setView('calendar')}>Calendar</button>
          </div>
          <button id="add-task" type="button" className="primary" onClick={() => setDialog({})}>
            Add task
          </button>
          <div className="settings">
            <div>
              <label htmlFor="font">Font</label>
              <select id="font" value={account.font}
                onChange={(event) => updateSettings({ font: event.target.value })}>
                {Object.entries(FONTS).map(([value, [label]]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="text-size">Text size</label>
              <select id="text-size" value={account.textSize}
                onChange={(event) => updateSettings({ textSize: Number(event.target.value) })}>
                {Object.entries(TEXT_SIZES).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <p id="page-error" className="error" role="alert">{error}</p>

        {view === 'list' ? (
          <section aria-label="Task list">
            <ul id="tasks" className="tasks">{tasks.map(renderTask)}</ul>
            {tasks.length === 0 && (
              <p id="empty" className="empty">No tasks yet. Choose Add task to create your first one.</p>
            )}
          </section>
        ) : (
          <Calendar tasks={tasks} renderTask={renderTask} onAdd={(deadline) => setDialog({ deadline })} />
        )}
      </main>

      {dialog && (
        <TaskDialog task={dialog.task} deadline={dialog.deadline}
          onSave={saveTask} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
