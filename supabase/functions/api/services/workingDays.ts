// Working days for the supply workflow: Monday to Friday, in Manila time, without the Philippine holidays
// that fall on the same rule every year. Holidays proclaimed each year (Eid, Chinese New Year) are not known here.
// (The activity scheduler has its own rules; this helper is for supply dates, deadlines and attendance logs.)

/** 'YYYY-MM-DD' for an instant, in Manila. */
export function manilaDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(at);
}

const parse = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export const weekday = (day: string) => parse(day).getUTCDay();
export const isWeekend = (day: string) => [0, 6].includes(weekday(day));

/** Regular holidays and the special non-working days set by law. */
const FIXED_HOLIDAYS = ['01-01', '04-09', '05-01', '06-12', '08-21', '11-01', '11-30', '12-08', '12-25', '12-30', '12-31'];
const holidayCache = new Map<string, Set<string>>();
function holidaysOf(year: string): Set<string> {
  const known = holidayCache.get(year);
  if (known) return known;
  const y = Number(year);
  // Easter Sunday (Gregorian): Maundy Thursday and Good Friday come before it.
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  const easter = `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
  // National Heroes Day: the last Monday of August.
  let heroes = `${year}-08-31`;
  while (weekday(heroes) !== 1) heroes = addDays(heroes, -1);
  const all = new Set([...FIXED_HOLIDAYS.map((d) => `${year}-${d}`), addDays(easter, -3), addDays(easter, -2), heroes]);
  holidayCache.set(year, all);
  return all;
}
export const isHoliday = (day: string) => holidaysOf(day.slice(0, 4)).has(day.slice(0, 10));
export const isWorkingDay = (day: string) => !isWeekend(day) && !isHoliday(day);

export function addDays(day: string, n: number): string {
  const d = parse(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

/** The date `n` working days after `day` (n = 0 returns `day`). */
export function addWorkingDays(day: string, n: number): string {
  let current = day.slice(0, 10);
  let left = n;
  while (left > 0) {
    current = addDays(current, 1);
    if (isWorkingDay(current)) left -= 1;
  }
  return current;
}

/** A request made on a weekend or holiday counts as received on the next working day. */
export function nextWorkingDayOrSame(day: string): string {
  let current = day.slice(0, 10);
  while (!isWorkingDay(current)) current = addDays(current, 1);
  return current;
}

/**
 * Earliest delivery date for a request made on `requestDay`: `prepDays` working days in the warehouse, then
 * `travelDays` on the road (every day counts: branches receive on weekends). Urgent and critical requests are
 * prepared on the same working day; the road takes as long.
 */
export function earliestTargetDate(requestDay: string, prepDays: number, travelDays: number, urgent = false): string {
  const start = nextWorkingDayOrSame(requestDay);
  return addDays(urgent ? start : addWorkingDays(start, prepDays), travelDays);
}

/** True when `today` is later than one working day after `startDay` (e.g. Mon start → overdue from Wed). */
export function pastOneWorkingDay(startDay: string, today: string): boolean {
  return today > addWorkingDays(nextWorkingDayOrSame(startDay), 1);
}
