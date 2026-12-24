'use client';

import { useState } from 'react';
import { FONTS, TEXT_SIZES } from '../lib/display.js';
import { today } from '../lib/repeat.js';
import { api } from '../lib/api.js';
import { sortTasks } from '../lib/tasks.js';
import Calendar from './Calendar.js';
import TaskDialog from './TaskDialog.js';
import TaskItem from './TaskItem.js';

export default function Dashboard({ account, onChange }) {
  const [view, setView] = useState('list');
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // { task } to edit, or { deadline } to add

  const tasks = sortTasks(account.tasks);
  const open = tasks.filter((task) => !task.done);
  const overdue = open.filter((task) => task.deadline < today()).length;

  // Sends a change and shows the result. An expired login goes back to the login page.
  async function send(method, url, body) {
    try {
      onChange(await api(method, url, body));
    } catch (problem) {
      if (problem.status === 401) onChange(null);
      throw problem;
    }
  }

  // The same, with any error shown at the top of the page.
  async function run(method, url, body) {
    setError('');
    try {
      await send(method, url, body);
      return true;
    } catch (problem) {
      setError(problem.message);
      return false;
    }
  }

  // Shown straight away, then put back if saving fails.
  async function updateSettings(changes) {
    const { font, textSize } = account;
    const settings = { font, textSize, ...changes };
    onChange((current) => current && { ...current, ...settings });
    if (!await run('PATCH', '/api/account', settings)) {
      onChange((current) => current && { ...current, font, textSize });
    }
  }

  async function logOut() {
    setError('');
    try {
      await api('POST', '/api/logout');
      onChange(null);
    } catch (problem) {
      setError(problem.message);
    }
  }

  // Errors here are shown inside the dialog.
  const saveTask = (fields) => (dialog.task
    ? send('PUT', `/api/tasks/${dialog.task.id}`, fields)
    : send('POST', '/api/tasks', fields));

  function deleteTask(task) {
    const repeats = !task.done && task.repeat !== 'none';
    if (window.confirm(`Delete "${task.title}"?${repeats ? ' It will stop repeating.' : ''}`)) {
      run('DELETE', `/api/tasks/${task.id}`);
    }
  }

  const renderTask = (task) => (
    <TaskItem key={task.id} task={task}
      onDone={(done) => run('PATCH', `/api/tasks/${task.id}`, { done, today: today() })}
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
          <button id="logout" type="button" onClick={logOut}>Log out</button>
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
