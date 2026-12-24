import { REPEAT_LABELS, describeDeadline, taskState } from '../lib/display.js';

export default function TaskItem({ task, onDone, onEdit, onDelete }) {
  const id = `task-${task.id}`;
  return (
    <li className={taskState(task)}>
      <input id={id} type="checkbox" checked={task.done}
        onChange={(event) => onDone(event.target.checked)} />
      <div className="details">
        <label className="title" htmlFor={id}>{task.title}</label>
        <p className="facts">
          <span className="due">{describeDeadline(task)}</span>
          {task.priority === 2 && <span className="high">High priority</span>}
          {task.priority === 0 && <span>Low priority</span>}
          {task.repeat !== 'none' && <span>Repeats {REPEAT_LABELS[task.repeat]}</span>}
        </p>
        {task.notes && <p className="notes">{task.notes}</p>}
      </div>
      <div className="buttons">
        {!task.done && (
          <button type="button" aria-label={`Edit ${task.title}`} onClick={onEdit}>Edit</button>
        )}
        <button type="button" aria-label={`Delete ${task.title}`} onClick={onDelete}>Delete</button>
      </div>
    </li>
  );
}
