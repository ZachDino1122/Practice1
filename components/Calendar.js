'use client';

import { useState } from 'react';
import { REPEAT_LABELS, formatDate, longDate, plural, taskState } from '../lib/display.js';
import { addDays, addMonths, daysInMonth, today, weekday } from '../lib/repeat.js';
import { entriesBetween } from '../lib/tasks.js';

const MAX_TITLES = 3;

export default function Calendar({ tasks, renderTask, onAdd }) {
  const [selected, setSelected] = useState(today);
  const month = selected.slice(0, 7);

  // Whole weeks, Monday first, that cover the month.
  const offset = (weekday(`${month}-01`) + 6) % 7;
  const start = addDays(`${month}-01`, -offset);
  const count = Math.ceil((offset + daysInMonth(month)) / 7) * 7;
  const dates = Array.from({ length: count }, (_, index) => addDays(start, index));
  const entries = entriesBetween(tasks, start, dates.at(-1));
  const selectedEntries = entries.get(selected) ?? [];

  function moveMonth(step) {
    const target = addMonths(month, step);
    if (target < '2000-01' || target > '2999-12') return;
    setSelected(today().startsWith(target) ? today() : `${target}-01`);
  }

  return (
    <section id="calendar-view" aria-label="Calendar">
      <div className="month-bar">
        <h2 aria-live="polite">{formatDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
        <button id="previous-month" type="button" onClick={() => moveMonth(-1)}>Previous</button>
        <button id="this-month" type="button" onClick={() => setSelected(today())}>Today</button>
        <button id="next-month" type="button" onClick={() => moveMonth(1)}>Next</button>
      </div>

      <div className="week-days" aria-hidden="true">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name) => <span key={name}>{name}</span>)}
      </div>
      <div className="days">
        {dates.map((date) => {
          const due = entries.get(date) ?? [];
          const isToday = date === today();
          return (
            <button key={date} type="button" onClick={() => setSelected(date)}
              className={`day${date.startsWith(month) ? '' : ' outside'}${isToday ? ' today' : ''}`}
              aria-pressed={date === selected}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${longDate(date)}, ${plural(due.length, 'task')}`}>
              <span className="number">{Number(date.slice(8))}</span>
              {due.slice(0, MAX_TITLES).map(({ task, upcoming }) => (
                <span key={task.id} className={`chip ${upcoming ? 'upcoming' : taskState(task)}`}>
                  {task.title}
                </span>
              ))}
              {due.length > MAX_TITLES && <span className="more">+{due.length - MAX_TITLES} more</span>}
              {due.length > 0 && <span className="count">{due.length}</span>}
            </button>
          );
        })}
      </div>

      <div className="day-bar">
        <h2>{longDate(selected)}</h2>
        <button id="add-on-day" type="button" onClick={() => onAdd(selected)}>Add task on this day</button>
      </div>
      <ul id="day-tasks" className="tasks">
        {selectedEntries.map(({ task, upcoming }) => (upcoming ? (
          <li key={task.id}>
            <div className="details">
              <p className="title">{task.title}</p>
              <p className="facts">Upcoming. Repeats {REPEAT_LABELS[task.repeat]}</p>
            </div>
          </li>
        ) : renderTask(task)))}
      </ul>
      {selectedEntries.length === 0 && <p className="empty">Nothing due on this day.</p>}
    </section>
  );
}
