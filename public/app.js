const $ = (id) => document.getElementById(id);

const FONTS = {
  segoe: '"Segoe UI", system-ui, sans-serif',
  arial: 'Arial, Helvetica, sans-serif',
  verdana: 'Verdana, Geneva, sans-serif',
  trebuchet: '"Trebuchet MS", sans-serif',
  georgia: 'Georgia, serif',
  times: '"Times New Roman", Times, serif',
  comic: '"Comic Sans MS", cursive',
  consolas: 'Consolas, monospace',
};
const REPEAT_LABELS = {
  daily: 'Repeats every day',
  weekdays: 'Repeats every weekday',
  weekly: 'Repeats every week',
  fortnightly: 'Repeats every 2 weeks',
  monthly: 'Repeats every month',
  yearly: 'Repeats every year',
};
const MAX_TITLES_PER_DAY = 3;

let registering = false;
let tasks = [];
let settings = { font: 'segoe', textSize: 16 };
let editingId = null;
let view = 'list';
let selectedDay = Repeat.today();
let month = selectedDay.slice(0, 7);

async function api(method, url, body) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Check that it is still running.');
  }
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error);
    error.status = response.status;
    throw error;
  }
  return data;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const formatDate = (date, options) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, options);

const longDate = (date) =>
  formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/* Login */

function applySettings(value) {
  settings = value;
  document.documentElement.style.setProperty('--font', FONTS[value.font]);
  document.documentElement.style.fontSize = `${value.textSize}px`;
  $('font').value = value.font;
  $('text-size').value = value.textSize;
}

function showLogin() {
  if ($('task-dialog').open) $('task-dialog').close();
  $('dashboard-view').hidden = true;
  tasks = [];
  render();
  applySettings({ font: 'segoe', textSize: 16 });
  $('login-view').hidden = false;
  $('name').focus();
}

async function showDashboard(user) {
  $('login-view').hidden = true;
  $('login-form').reset();
  $('user-name').textContent = user.name;
  applySettings({ font: user.font, textSize: user.textSize });
  selectedDay = Repeat.today();
  month = selectedDay.slice(0, 7);
  setView('list');
  $('dashboard-view').hidden = false;
  await change(async () => {});
}

function setRegistering(value) {
  registering = value;
  $('login-title').textContent = value ? 'Create an account' : 'Log in';
  $('login-submit').textContent = value ? 'Create account' : 'Log in';
  $('login-switch').textContent = value
    ? 'Already have an account? Log in' : 'New here? Create an account';
  $('password').autocomplete = value ? 'new-password' : 'current-password';
  $('password-hint').hidden = !value;
  $('login-error').textContent = '';
}

/* Tasks */

// Runs a change, then reloads the tasks. Returns whether it worked.
// Expired logins go back to the login page.
async function change(action, errorId = 'page-error') {
  $(errorId).textContent = '';
  try {
    await action();
    tasks = await api('GET', '/api/tasks');
    render();
    return true;
  } catch (error) {
    if (error.status === 401) showLogin();
    else $(errorId).textContent = error.message;
    return false;
  }
}

function describeDeadline(task) {
  const date = formatDate(task.deadline, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
  const days = Repeat.daysBetween(Repeat.today(), task.deadline);
  if (task.done) return `Done, was due ${date}`;
  if (days < 0) return `Overdue by ${plural(-days, 'day')}, was due ${date}`;
  if (days === 0) return `Due today, ${date}`;
  if (days === 1) return `Due tomorrow, ${date}`;
  return `Due ${date}, in ${days} days`;
}

function taskState(task) {
  if (task.done) return 'done';
  const days = Repeat.daysBetween(Repeat.today(), task.deadline);
  return days < 0 ? 'overdue' : days <= 1 ? 'soon' : '';
}

function renderTask(task) {
  const item = element('li', taskState(task));

  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.id = `task-${task.id}`;
  checkbox.checked = Boolean(task.done);
  checkbox.addEventListener('change', async () => {
    const done = checkbox.checked;
    if (!await change(() => api('PATCH', `/api/tasks/${task.id}`, { done }))) checkbox.checked = !done;
  });

  const details = element('div', 'details');
  const title = element('label', 'title', task.title);
  title.htmlFor = checkbox.id;
  const facts = element('p', 'facts');
  facts.append(element('span', 'due', describeDeadline(task)));
  if (task.priority === 2) facts.append(element('span', 'high', 'High priority'));
  if (task.priority === 0) facts.append(element('span', '', 'Low priority'));
  if (task.repeat !== 'none') facts.append(element('span', '', REPEAT_LABELS[task.repeat]));
  details.append(title, facts);
  if (task.notes) details.append(element('p', 'notes', task.notes));

  const buttons = element('div', 'buttons');
  if (!task.done) {
    const edit = element('button', '', 'Edit');
    edit.type = 'button';
    edit.setAttribute('aria-label', `Edit ${task.title}`);
    edit.addEventListener('click', () => openDialog(task));
    buttons.append(edit);
  }
  const remove = element('button', '', 'Delete');
  remove.type = 'button';
  remove.setAttribute('aria-label', `Delete ${task.title}`);
  remove.addEventListener('click', () => {
    const repeats = !task.done && task.repeat !== 'none';
    if (confirm(`Delete "${task.title}"?${repeats ? ' It will stop repeating.' : ''}`)) {
      change(() => api('DELETE', `/api/tasks/${task.id}`));
    }
  });
  buttons.append(remove);

  item.append(checkbox, details, buttons);
  return item;
}

function openDialog(task, deadline = '') {
  editingId = task ? task.id : null;
  $('task-form').reset();
  $('task-error').textContent = '';
  $('dialog-title').textContent = task ? 'Edit task' : 'Add task';
  $('deadline').value = deadline;
  if (task) {
    for (const field of ['title', 'notes', 'deadline', 'priority', 'repeat']) $(field).value = task[field];
  }
  $('task-dialog').showModal();
  $('title').focus();
}

/* Calendar */

// Everything due from one date to another, as a map of date to entries.
// Future dates of repeating tasks are marked upcoming: they are not real tasks yet.
function entriesBetween(from, to) {
  const entries = new Map();
  const add = (date, task, upcoming) => {
    if (!entries.has(date)) entries.set(date, []);
    entries.get(date).push({ task, upcoming });
  };
  for (const task of tasks) {
    if (task.deadline >= from && task.deadline <= to) add(task.deadline, task, false);
    if (!task.done && task.repeat !== 'none') {
      const dayAfter = Repeat.addDays(task.deadline, 1);
      const today = Repeat.today();
      const start = [from, dayAfter, today].sort().at(-1);
      for (const date of Repeat.between(task.repeatFrom, task.repeat, start, to)) add(date, task, true);
    }
  }
  return entries;
}

function moveMonth(step) {
  const [year, number] = month.split('-').map(Number);
  const target = new Date(Date.UTC(year, number - 1 + step, 1)).toISOString().slice(0, 7);
  if (target < '2000-01' || target > '2999-12') return;
  month = target;
  selectedDay = Repeat.today().startsWith(month) ? Repeat.today() : `${month}-01`;
  render();
}

function selectDay(date) {
  selectedDay = date;
  month = date.slice(0, 7);
  render();
  document.querySelector('.day[aria-pressed="true"]').focus();
}

function renderCalendar() {
  $('month-title').textContent = formatDate(`${month}-01`, { month: 'long', year: 'numeric' });

  const first = `${month}-01`;
  const weekday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday is 0
  const [year, number] = month.split('-').map(Number);
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const start = Repeat.addDays(first, -weekday);
  const count = Math.ceil((weekday + length) / 7) * 7;
  const entries = entriesBetween(start, Repeat.addDays(start, count - 1));

  $('days').replaceChildren(...Array.from({ length: count }, (_, index) => {
    const date = Repeat.addDays(start, index);
    const due = entries.get(date) || [];
    const day = element('button', 'day');
    day.type = 'button';
    day.classList.toggle('outside', !date.startsWith(month));
    if (date === Repeat.today()) {
      day.classList.add('today');
      day.setAttribute('aria-current', 'date');
    }
    day.setAttribute('aria-pressed', date === selectedDay);
    day.setAttribute('aria-label', `${longDate(date)}, ${plural(due.length, 'task')}`);
    day.append(element('span', 'number', Number(date.slice(8))));
    for (const { task, upcoming } of due.slice(0, MAX_TITLES_PER_DAY)) {
      day.append(element('span', `chip ${upcoming ? 'upcoming' : taskState(task)}`, task.title));
    }
    if (due.length > MAX_TITLES_PER_DAY) {
      day.append(element('span', 'more', `+${due.length - MAX_TITLES_PER_DAY} more`));
    }
    if (due.length) day.append(element('span', 'count', due.length));
    day.addEventListener('click', () => selectDay(date));
    return day;
  }));

  const due = entries.get(selectedDay) || [];
  $('day-title').textContent = longDate(selectedDay);
  $('day-empty').hidden = due.length > 0;
  $('day-tasks').replaceChildren(...due.map(({ task, upcoming }) => {
    if (!upcoming) return renderTask(task);
    const item = element('li', 'upcoming');
    const details = element('div', 'details');
    details.append(
      element('p', 'title', task.title),
      element('p', 'facts', `Upcoming. ${REPEAT_LABELS[task.repeat]}`),
    );
    item.append(details);
    return item;
  }));
}

function render() {
  const open = tasks.filter((task) => !task.done);
  const overdue = open.filter((task) => task.deadline < Repeat.today()).length;
  $('summary').textContent = `${open.length} to do${overdue ? `, ${overdue} overdue` : ''}`;
  $('empty').hidden = tasks.length > 0;
  // Only the visible view is filled in, so checkbox ids stay unique.
  $('tasks').replaceChildren(...(view === 'list' ? tasks.map(renderTask) : []));
  if (view === 'calendar') renderCalendar();
  else $('day-tasks').replaceChildren();
}

function setView(value) {
  view = value;
  $('list-view').hidden = value !== 'list';
  $('calendar-view').hidden = value !== 'calendar';
  $('show-list').setAttribute('aria-pressed', value === 'list');
  $('show-calendar').setAttribute('aria-pressed', value === 'calendar');
  render();
}

/* Events */

$('login-switch').addEventListener('click', () => setRegistering(!registering));

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('login-error').textContent = '';
  $('login-submit').disabled = true;
  try {
    const user = await api('POST', registering ? '/api/register' : '/api/login', {
      name: $('name').value,
      password: $('password').value,
    });
    setRegistering(false);
    await showDashboard(user);
  } catch (error) {
    $('login-error').textContent = error.message;
  } finally {
    $('login-submit').disabled = false;
  }
});

$('logout').addEventListener('click', async () => {
  try {
    await api('POST', '/api/logout');
  } catch (error) {
    if (error.status !== 401) {
      $('page-error').textContent = error.message;
      return;
    }
  }
  showLogin();
});

for (const id of ['font', 'text-size']) {
  $(id).addEventListener('change', async () => {
    const previous = settings;
    const chosen = { font: $('font').value, textSize: Number($('text-size').value) };
    applySettings(chosen);
    const saved = await change(() => api('PUT', '/api/settings', chosen));
    if (!saved && !$('dashboard-view').hidden) applySettings(previous);
  });
}

$('show-list').addEventListener('click', () => setView('list'));
$('show-calendar').addEventListener('click', () => setView('calendar'));
$('previous-month').addEventListener('click', () => moveMonth(-1));
$('next-month').addEventListener('click', () => moveMonth(1));
$('this-month').addEventListener('click', () => selectDay(Repeat.today()));
$('add-task').addEventListener('click', () => openDialog(null));
$('add-on-day').addEventListener('click', () => openDialog(null, selectedDay));
$('cancel-task').addEventListener('click', () => $('task-dialog').close());

$('task-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('save-task').disabled = true;
  const task = {
    title: $('title').value,
    notes: $('notes').value,
    deadline: $('deadline').value,
    priority: Number($('priority').value),
    repeat: $('repeat').value,
  };
  const saved = await change(() => (editingId
    ? api('PUT', `/api/tasks/${editingId}`, task)
    : api('POST', '/api/tasks', task)), 'task-error');
  $('save-task').disabled = false;
  if (saved) $('task-dialog').close();
});

api('GET', '/api/me').then(showDashboard, (error) => {
  showLogin();
  if (error.status !== 401) $('login-error').textContent = error.message;
});
