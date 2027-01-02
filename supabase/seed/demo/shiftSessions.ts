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
import { ACTIVE, demoEmail, LEADS, PIPELINE } from './people.ts';
import type { Db, Row } from '../../functions/api/lib/db.ts';

const DAY_MS = 24 * 3600_000;
const manilaDay = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(ms));
const onBreak = (ms: number) => { const d = manilaDay(ms).slice(5); return d >= '12-24' || d <= '01-01'; };

export async function shiftOpenSessions(db: Db, keep: string[] = ['Wendy Chua', 'Wilma Chan']) {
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
  // Two weeks can land on the same day after the Christmas break: same handler, same time = one session.
  const [{ n: merged }] = await db.query(`select public.merge_twin_sessions() as n`);
  return { weeks, activities: acts.length, sessions: sessions.length, merged: Number(merged) };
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

/** The demo's own examples of a late follow-up, with their days in stage: Overdue is 7 to 13, Stalled is 14 or more. */
export const LATE_EXAMPLES: Record<string, number> = { 'Ramon Del Rosario': 9, 'Cristina Manalo': 11, 'Wendy Chua': 16 };

/** Demo data: Overdue and Stalled count the days in the current stage, and the older demo entered its
 * stages in October and November, so nearly every applicant was late. Each open applicant gets a
 * believable number of days in its stage (1 to 5, so nobody turns late on the day after), and the examples above get theirs, so the list shows
 * a few late ones among many on time. Only `stage_entered_at` changes, never earlier than the day the
 * applicant was created; an applicant already within its range is left alone, so running it twice
 * changes nothing. Real people keep their real days. Where two people share an example's name, the older record is the example. */
export async function setDemoStageDays(db: Db): Promise<Row[]> {
  const names = Object.keys(LATE_EXAMPLES);
  const rows: Row[] = await db.query(
    `select a.id, a.full_name, a.stage, a.created_at, coalesce(a.stage_entered_at, a.created_at) as entered, floor(extract(epoch from (now() - coalesce(a.stage_entered_at, a.created_at))) / 86400)::int as days,
       (a.full_name = any($1::text[]) and a.id = (select min(x.id) from applicants x where x.full_name = a.full_name and x.archived_at is null)) as example
     from applicants a
     where a.archived_at is null and coalesce(a.status, '') <> 'rejected' and a.stage is not null and a.stage <> 'active'
       and (a.email is null or a.email ilike '%example.com') order by a.id`,
    [`{${names.map((n) => `"${n}"`).join(',')}}`],
  );
  const changed: Row[] = [];
  for (const a of rows) {
    const target = a.example ? LATE_EXAMPLES[a.full_name] : 1 + (Number(a.id) % 5);
    const fine = a.example ? (target >= 14 ? a.days >= 14 && a.days <= 20 : a.days >= 7 && a.days <= 13) : a.days <= 5;
    if (fine) continue;
    const at = new Date(Math.max(Date.now() - target * DAY_MS - 3 * 3600_000, new Date(a.created_at).getTime()));
    if (Math.abs(at.getTime() - new Date(a.entered).getTime()) < 3600_000) continue; // created too recently for more
    await db.query(`update applicants set stage_entered_at = $2 where id = $1`, [a.id, at]);
    changed.push({ id: a.id, name: a.full_name, stage: a.stage, from: a.days, to: Math.floor((Date.now() - at.getTime()) / DAY_MS) });
  }
  return changed;
}

/** The first demo data gave its invented people @gmail.com addresses, which could belong to real strangers,
 * and the system now emails leads and applicants. They move to @demo.example.com (nothing is ever delivered
 * there). Only an exact name + email match moves; accounts that sign in keep their email. */
export async function moveDemoEmails(db: Db): Promise<number> {
  let moved = 0;
  for (const p of [...ACTIVE, ...PIPELINE, ...LEADS]) {
    const name = `${p.first} ${p.last}`;
    const from = demoEmail(p, 'gmail.com');
    moved += (await db.query(`update franchise_inquiries set email = $1 where lead_name = $2 and lower(email) = $3 returning id`, [demoEmail(p), name, from])).length;
    moved += (await db.query(`update applicants set email = $1 where full_name = $2 and lower(email) = $3 and user_id is null returning id`, [demoEmail(p), name, from])).length;
  }
  return moved;
}

/** Demo leads cannot open an email: the endorsed ones count as confirmed, so Admin can show Create applicant. */
export async function confirmDemoEmails(db: Db): Promise<string[]> {
  const rows = await db.query(
    `update franchise_inquiries set email_confirmed_at = now() where status = 'endorsed' and archived_at is null and email_confirmed_at is null and email ilike '%example.com' returning lead_name`,
  );
  return rows.map((r) => String(r.lead_name));
}
