// Shared by the Activities table and its details panel.
const manila = (opts) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...opts });
export const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d));
export const dayLabel = (d) => manila({ weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(d));
export const fullDate = (d) => manila({ month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(d));
/** "Dec 28", with the year when it is another one. */
export const shortDay = (d, now = Date.now()) => manila({ month: 'short', day: 'numeric', ...(dayKey(d).slice(0, 4) === dayKey(now).slice(0, 4) ? {} : { year: 'numeric' }) }).format(new Date(d));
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

const long = (ms) => {
  const min = Math.max(1, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  const [n, word] = min < 1440 ? [Math.floor(min / 60), 'hr'] : [Math.floor(min / 1440), 'day'];
  return `${n} ${word}${n === 1 ? '' : 's'}`;
};
/** The note beside the date: "Ended 1 hr ago", "Ends in 40 min", "Starts in 2 hrs"; tomorrow says its date. */
export function timeNote(from, to, now = Date.now()) {
  const [start, end] = [new Date(from).getTime(), new Date(to).getTime()];
  if (now >= end) return `Ended ${long(now - end)} ago`;
  if (now >= start) return `Ends in ${long(end - now)}`;
  if (dayKey(from) === dayKey(now)) return `Starts in ${long(start - now)}`;
  if (dayKey(from) === dayKey(now + 86_400_000)) return dayLabel(from);
  return `In ${Math.round((Date.parse(dayKey(from)) - Date.parse(dayKey(now))) / 86_400_000)} days`;
}

/** An applicant in it asked for another schedule, and Sales has not answered yet. */
export const asksToMove = (p) => Boolean(p.request) && p.live_status === 'Scheduled';
/** What Admin has to approve: a schedule set by Sales, or a new time for an approved one. */
export const toApprove = (p) => p.live_status === 'Awaiting approval' || Boolean(p.change);
/** Started, and the attendance is not logged yet. */
export const TO_LOG = ['In session', 'Needs log', 'Log overdue'];
