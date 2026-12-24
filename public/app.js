const $ = (id) => document.getElementById(id);
let registering = false;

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

function showLogin() {
  $('dashboard-view').hidden = true;
  $('tasks').replaceChildren();
  $('login-view').hidden = false;
  $('name').focus();
}

async function showDashboard(name) {
  $('login-view').hidden = true;
  $('login-form').reset();
  $('user-name').textContent = name;
  $('dashboard-view').hidden = false;
  await loadTasks();
}

function setRegistering(value) {
  registering = value;
  $('login-title').textContent = value ? 'Create an account' : 'Log in';
  $('login-submit').textContent = value ? 'Create account' : 'Log in';
  $('login-switch').textContent = value
    ? 'Already have an account? Log in' : 'New here? Create an account';
  $('password').autocomplete = value ? 'new-password' : 'current-password';
  $('login-error').textContent = '';
}

// Whole days from today until the deadline; negative means overdue.
function daysUntil(deadline) {
  const [year, month, day] = deadline.split('-').map(Number);
  const now = new Date();
  return Math.round(
    (Date.UTC(year, month - 1, day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000
  );
}

function describeDeadline(task) {
  const date = new Date(`${task.deadline}T00:00:00`).toLocaleDateString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
  const days = daysUntil(task.deadline);
  if (task.done) return `Done, was due ${date}`;
  if (days < 0) return `Overdue by ${-days} day${days === -1 ? '' : 's'}, was due ${date}`;
  if (days === 0) return `Due today, ${date}`;
  if (days === 1) return `Due tomorrow, ${date}`;
  return `Due ${date}, in ${days} days`;
}

// Runs a task change, then reloads the list. Expired logins go back to the login page.
async function change(action) {
  $('task-error').textContent = '';
  try {
    await action();
    await refresh();
  } catch (error) {
    if (error.status === 401) return showLogin();
    $('task-error').textContent = error.message;
  }
}

function renderTask(task) {
  const item = document.createElement('li');
  const days = daysUntil(task.deadline);
  item.className = task.done ? 'done' : days < 0 ? 'overdue' : days <= 1 ? 'soon' : '';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = `task-${task.id}`;
  checkbox.checked = Boolean(task.done);
  checkbox.addEventListener('change', async () => {
    const done = checkbox.checked;
    await change(() => api('PATCH', `/api/tasks/${task.id}`, { done }));
    if (checkbox.isConnected) checkbox.checked = !done; // the change failed
  });

  const details = document.createElement('div');
  details.className = 'details';
  const title = document.createElement('label');
  title.className = 'title';
  title.htmlFor = checkbox.id;
  title.textContent = task.title;
  const due = document.createElement('span');
  due.className = 'due';
  due.textContent = describeDeadline(task);
  details.append(title, due);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Delete';
  remove.setAttribute('aria-label', `Delete ${task.title}`);
  remove.addEventListener('click', () => {
    if (confirm(`Delete "${task.title}"?`)) {
      change(() => api('DELETE', `/api/tasks/${task.id}`));
    }
  });

  item.append(checkbox, details, remove);
  return item;
}

async function refresh() {
  const tasks = await api('GET', '/api/tasks');
  const open = tasks.filter((task) => !task.done);
  const overdue = open.filter((task) => daysUntil(task.deadline) < 0).length;
  $('tasks').replaceChildren(...tasks.map(renderTask));
  $('empty').hidden = tasks.length > 0;
  $('summary').textContent = `${open.length} to do${overdue ? `, ${overdue} overdue` : ''}`;
}

const loadTasks = () => change(async () => {});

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
    await showDashboard(user.name);
  } catch (error) {
    $('login-error').textContent = error.message;
  } finally {
    $('login-submit').disabled = false;
  }
});

$('task-form').addEventListener('submit', (event) => {
  event.preventDefault();
  change(async () => {
    await api('POST', '/api/tasks', { title: $('title').value, deadline: $('deadline').value });
    $('task-form').reset();
    $('title').focus();
  });
});

$('logout').addEventListener('click', async () => {
  try {
    await api('POST', '/api/logout');
  } catch (error) {
    if (error.status !== 401) {
      $('task-error').textContent = error.message;
      return;
    }
  }
  showLogin();
});

api('GET', '/api/me').then((user) => showDashboard(user.name), (error) => {
  showLogin();
  if (error.status !== 401) $('login-error').textContent = error.message;
});
