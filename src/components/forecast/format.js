// Amounts and dates shared by the forecasting screens.
import { formatNumber } from '../../lib/format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const precisionOf = (item) => Math.max(0, Math.min(3, Number(item?.unit_precision ?? 2)));

export const plainNumber = (value, item) => (value === null || value === undefined ? '—' : formatNumber(value, precisionOf(item)));
export const quantity = (value, item) => (value === null || value === undefined ? '—' : `${plainNumber(value, item)} ${item?.unit || ''}`.trim());
export const shortDate = (iso) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}` : '—');
const dayOf = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayName = (iso) => FULL_DAYS[dayOf(iso)];
export const longDay = (iso) => `${WEEKDAYS[dayOf(iso)]}, ${shortDate(iso)}`;
export function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export const mondayOf = (iso) => addDays(iso, -((dayOf(iso) + 6) % 7));
export const dateRange = (from, to) => (from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`);
export const stillMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
