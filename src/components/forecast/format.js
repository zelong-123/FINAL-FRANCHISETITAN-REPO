// Amounts and dates shared by the forecasting screens.
import { formatNumber } from '../../lib/format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const precisionOf = (item) => Math.max(0, Math.min(3, Number(item?.unit_precision ?? 2)));

export const plainNumber = (value, item) => (value === null || value === undefined ? '—' : formatNumber(value, precisionOf(item)));
export const quantity = (value, item) => (value === null || value === undefined ? '—' : `${plainNumber(value, item)} ${item?.unit || ''}`.trim());
/** The same amount for reading at a glance: two decimals are enough from 1 up. `beside`: the amount it stands next to, for the same decimals. */
export const briefNumber = (value, item, beside = value) => (value === null || value === undefined ? '—' : formatNumber(value, Math.min(precisionOf(item), Math.abs(beside) >= 1 ? 2 : 3)));
export const brief = (value, item) => (value === null || value === undefined ? '—' : `${briefNumber(value, item)} ${item?.unit || ''}`.trim());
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

/** The days of the horizon, today first, from the line chosen on the chart. */
/** What those days add up to. Whole weeks are the item's own need, without the rounding of each day. */
export const summaryTotal = (days, item) => (days.length % 7 === 0 && days.length > 0 ? days.length * Number(item.daily_rate) : days.reduce((sum, d) => sum + d.need, 0));
export function summaryDays(detail, byDay) {
  const item = detail.item;
  const past = new Map((item.days || []).map((d) => [d.date, d]));
  let stock = Number(item.on_hand ?? 0);
  return (detail.forecast || []).slice(0, detail.horizon_days).map((point) => {
    const date = addDays(detail.today, point.offset);
    let before = addDays(date, -7);
    while (before >= detail.today) before = addDays(before, -7);
    const need = byDay ? point.day_need : point.rate;
    stock -= need;
    return { date, need, stock, before, last: past.get(before) ?? null };
  });
}
