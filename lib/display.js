// Labels and text used on screen.
import { daysBetween, today } from './repeat.js';

export const FONTS = {
  segoe: ['Segoe UI', '"Segoe UI", system-ui, sans-serif'],
  arial: ['Arial', 'Arial, Helvetica, sans-serif'],
  verdana: ['Verdana', 'Verdana, Geneva, sans-serif'],
  trebuchet: ['Trebuchet', '"Trebuchet MS", sans-serif'],
  georgia: ['Georgia', 'Georgia, serif'],
  times: ['Times New Roman', '"Times New Roman", Times, serif'],
  comic: ['Comic Sans', '"Comic Sans MS", cursive'],
  consolas: ['Consolas', 'Consolas, monospace'],
};

export const TEXT_SIZES = { 14: 'Small', 16: 'Normal', 18: 'Large', 20: 'Extra large', 24: 'Huge' };

export const REPEAT_LABELS = {
  daily: 'every day',
  weekdays: 'every weekday',
  weekly: 'every week',
  fortnightly: 'every 2 weeks',
  monthly: 'every month',
  yearly: 'every year',
};

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const formatDate = (date, options) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, options);

export const longDate = (date) =>
  formatDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export function describeDeadline(task) {
  const date = formatDate(task.deadline, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
  const days = daysBetween(today(), task.deadline);
  if (task.done) return `Done, was due ${date}`;
  if (days < 0) return `Overdue by ${plural(-days, 'day')}, was due ${date}`;
  if (days === 0) return `Due today, ${date}`;
  if (days === 1) return `Due tomorrow, ${date}`;
  return `Due ${date}, in ${days} days`;
}

export function taskState(task) {
  if (task.done) return 'done';
  const days = daysBetween(today(), task.deadline);
  return days < 0 ? 'overdue' : days <= 1 ? 'soon' : '';
}
