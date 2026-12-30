// Shared by the Activities table and its details panel.
const manila = (opts) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...opts });
export const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d));
export const dayLabel = (d) => manila({ weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(d));
export const fullDate = (d) => manila({ month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(d));
export const time = (d) => manila({ hour: 'numeric', minute: '2-digit' }).format(new Date(d));

/** "7:45 – 9:45 AM", or "10:00 AM – 12:00 PM" across noon. */
export function timeRange(from, to) {
  const [a, b] = [time(from), time(to)];
  const half = a.slice(-2);
  return half === b.slice(-2) ? `${a.slice(0, -2).trim()} – ${b}` : `${a} – ${b}`;
}
/** Today, Tomorrow, Yesterday, else "Tue, Jan 5, 2027". */
export function nearDay(d, now = Date.now()) {
  const near = { [dayKey(now)]: 'Today', [dayKey(now + 86_400_000)]: 'Tomorrow', [dayKey(now - 86_400_000)]: 'Yesterday' }[dayKey(d)];
  return near ?? `${dayLabel(d)}, ${dayKey(d).slice(0, 4)}`;
}

/** An applicant in it asked for another schedule, and Sales has not answered yet. */
export const asksToMove = (p) => Boolean(p.request) && p.live_status === 'Scheduled';
/** What Admin has to approve: a schedule set by Sales, or a new time for an approved one. */
export const toApprove = (p) => p.live_status === 'Awaiting approval' || Boolean(p.change);
/** Started, and the attendance is not logged yet. */
export const TO_LOG = ['In session', 'Needs log', 'Log overdue'];
