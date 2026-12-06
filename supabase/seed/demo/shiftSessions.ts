// Demo data: the older demo books its Orientation & Tasting / Crew training sessions on fixed dates
// (Nov 13 – Dec 1, 2026). Once those days pass, every unlogged one turns "Log overdue" and only Did
// Not Attend can be logged. This moves every still-open (pending/confirmed, not logged) session that
// has started into the future by whole weeks: the same number of weeks for all (weekday, time and the
// gaps between sessions stay), plus one more week for a date that would fall on the Christmas break
// (Dec 24 – Jan 1). Kept where they are:
//  - logged bookings (completed, Did Not Attend) and cancelled ones;
//  - a session where someone is already logged (moving it would move their attendance too): its
//    open bookings stay as the Needs log / Log overdue examples;
//  - `keep`: applicants whose open session stays put (the redesign's Log overdue example).
import type { Db, Row } from '../../functions/api/lib/db.ts';

const DAY_MS = 24 * 3600_000;
const manilaDay = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(ms));
const onBreak = (ms: number) => { const d = manilaDay(ms).slice(5); return d >= '12-24' || d <= '01-01'; };

export async function shiftOpenSessions(db: Db, keep: string[] = ['Wendy Chua']) {
  const kept = `{${keep.map((n) => `"${n.replace(/"/g, '')}"`).join(',')}}`;
  // Sessions not to move: someone in them is logged, or an applicant to keep is in them.
  const fixed = `select p.session_id from schedule_session_participants p
      left join activity_schedules x on x.id = p.activity_schedule_id join applicants a on a.id = p.applicant_id
    where x.status in ('completed', 'no_show') or a.full_name = any($1::text[])`;
  const sessions: Row[] = await db.query(
    `select id, start_at from schedule_sessions where status in ('pending', 'confirmed') and start_at < now() and id not in (${fixed})`, [kept],
  );
  const acts: Row[] = await db.query(
    `select s.id, s.starts_at from activity_schedules s join applicants a on a.id = s.applicant_id
     where s.status in ('pending', 'confirmed') and s.approval_status <> 'rejected' and s.starts_at < now()
       and not (a.full_name = any($1::text[]))
       and not exists (select 1 from schedule_session_participants p where p.activity_schedule_id = s.id and p.session_id in (${fixed}))`, [kept],
  );
  const starts = [...acts.map((r) => new Date(r.starts_at).getTime()), ...sessions.map((r) => new Date(r.start_at).getTime())];
  if (!starts.length) return { weeks: 0, activities: 0, sessions: 0 };
  const weeks = Math.floor((Date.now() - Math.min(...starts)) / (7 * DAY_MS)) + 1;
  const days = (start: Date) => { let d = weeks * 7; while (onBreak(start.getTime() + d * DAY_MS)) d += 7; return `${d} days`; };
  for (const r of acts) {
    await db.query(`update activity_schedules set starts_at = starts_at + $1::interval, ends_at = ends_at + $1::interval where id = $2`, [days(new Date(r.starts_at)), r.id]);
  }
  for (const r of sessions) {
    await db.query(`update schedule_sessions set start_at = start_at + $1::interval, end_at = end_at + $1::interval where id = $2`, [days(new Date(r.start_at)), r.id]);
  }
  return { weeks, activities: acts.length, sessions: sessions.length };
}

/** Rows inserted the older way get "entered this stage" = the moment of insert (the stage trigger), so a
 * demo applicant converted in November showed "0 d" in its stage while already Overdue. Such rows (no
 * "stage_entered" event: never moved by the redesigned flow) take their last status change instead,
 * or the day the applicant was created. */
export async function fixStageDates(db: Db) {
  const rows = await db.query(
    `update applicants a set stage_entered_at = least(a.stage_entered_at, coalesce(
        (select max(coalesce(h.changed_at, h.created_at)) from applicant_stage_histories h where h.applicant_id = a.id and h.to_stage is distinct from h.from_stage), a.created_at))
     where a.stage_entered_at > a.created_at + interval '1 hour'
       and not exists (select 1 from applicant_stage_histories h where h.applicant_id = a.id and h.event = 'stage_entered')
     returning a.id`,
  );
  return rows.length;
}
