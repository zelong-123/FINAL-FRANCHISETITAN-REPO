import { localDateInputValue } from './format.js';

export const RANGE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'this_month', label: 'This month' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: '12m', label: '12 months' },
];

export function presetRange(key, today = new Date()) {
  const to = new Date(today);
  const from = new Date(today);
  if (key === 'today') {
    // from and to are both today.
  } else if (key === 'this_month') from.setDate(1);
  else if (key === '7d') from.setDate(from.getDate() - 6);
  else if (key === '30d') from.setDate(from.getDate() - 29);
  else if (key === '90d') from.setDate(from.getDate() - 89);
  else if (key === 'custom') return null;
  else from.setMonth(from.getMonth() - 11, 1); // 12 whole months, this one included
  return { from: localDateInputValue(from), to: localDateInputValue(to), preset: key };
}

/** What is wrong with a custom range, or ''. The API takes up to 36 months. */
export function rangeProblem(from, to) {
  if (!from || !to) return 'Choose both dates.';
  if (from > to) return 'The start must be before the end.';
  const [y, m, d] = from.split('-').map(Number);
  return new Date(y + 3, m - 1, d - 1) <= new Date(`${to}T00:00`) ? 'Choose 36 months or less.' : '';
}

const part = (value, options) => new Date(`${value}T00:00`).toLocaleDateString('en-US', options);
const DAY = { month: 'short', day: 'numeric' };
const FULL = { ...DAY, year: 'numeric' };

/** "12 months" for a preset; "Oct 1 – Dec 29, 2026" for chosen dates. */
export function rangeLabel(range) {
  const preset = RANGE_PRESETS.find((item) => item.key === range.preset);
  if (preset) return preset.label;
  if (range.from === range.to) return part(range.to, FULL);
  return `${part(range.from, range.from.slice(0, 4) === range.to.slice(0, 4) ? DAY : FULL)} – ${part(range.to, FULL)}`;
}

/** The exact dates, for a tooltip. */
export const rangeDates = (range) => `${part(range.from, FULL)} to ${part(range.to, FULL)}`;
