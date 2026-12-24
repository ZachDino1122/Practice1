'use client';

import { useEffect, useRef, useState } from 'react';
import { REPEAT_LABELS } from '../lib/display.js';

export default function TaskDialog({ task, deadline = '', onSave, onClose }) {
  const dialog = useRef(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try {
      await onSave({ ...fields, priority: Number(fields.priority) });
      dialog.current?.close();
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  return (
    <dialog id="task-dialog" ref={dialog} aria-labelledby="dialog-title" onClose={onClose}>
      <form id="task-form" onSubmit={submit}>
        <h2 id="dialog-title">{task ? 'Edit task' : 'Add task'}</h2>
        <div className="wide">
          <label htmlFor="title">Task</label>
          <input id="title" name="title" defaultValue={task?.title} maxLength={200}
            autoComplete="off" required />
        </div>
        <div className="wide">
          <label htmlFor="notes">Notes (optional)</label>
          <textarea id="notes" name="notes" defaultValue={task?.notes} rows={4} maxLength={2000} />
        </div>
        <div>
          <label htmlFor="deadline">Deadline</label>
          <input id="deadline" name="deadline" type="date" defaultValue={task?.deadline ?? deadline}
            min="2000-01-01" max="2999-12-31" required />
        </div>
        <div>
          <label htmlFor="priority">Priority</label>
          <select id="priority" name="priority" defaultValue={task?.priority ?? 1}>
            <option value="0">Low</option>
            <option value="1">Normal</option>
            <option value="2">High</option>
          </select>
        </div>
        <div className="wide">
          <label htmlFor="repeat">Repeat</label>
          <select id="repeat" name="repeat" defaultValue={task?.repeat ?? 'none'}>
            <option value="none">Does not repeat</option>
            {Object.entries(REPEAT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>Repeats {label}</option>
            ))}
          </select>
          <p className="hint">When you tick off a repeating task, the next one is added for you.</p>
        </div>
        <p id="task-error" className="error wide" role="alert">{error}</p>
        <div className="actions wide">
          <button id="cancel-task" type="button" onClick={() => dialog.current.close()}>Cancel</button>
          <button id="save-task" className="primary" disabled={busy}>Save task</button>
        </div>
      </form>
    </dialog>
  );
}
