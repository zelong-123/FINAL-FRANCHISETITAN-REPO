// The schedule emails: every booking of an applicant (Orientation & Tasting, Crew training) is told by
// email when it is approved, moved or cancelled. An approved booking is official, read or not.
// The email's button opens a private page where the applicant may ask, once per booking, for another
// schedule. The page shows times that are free at that moment; the chosen one is held until the end of
// the next working day while the assigned Sales user, then Admin, decides.
import type { Db, Row } from '../../lib/db.ts';
import { fail } from '../../lib/http.ts';
import { activityLabel } from '../pipeline.ts';
import { logEvent } from '../applicantStage.ts';
import { newToken, sendEmail, sha256 } from '../redesign/mailer.ts';
import { attendedUntil } from '../redesign/stages.ts';
import { slotReason } from './availability.ts';
import { heldSeats, liveSessions } from './conflict.ts';
import { acquireDayLocks, addMinutes, atLocal, capacityOf, formatRange, iso8601, isoDay, localDay, localMinutes, MAIN_OFFICE, MINUTE, scheduleWindow } from './rules.ts';
import { askChange, dropChange } from './approval.ts';
import { loadScheduleLimits } from './settings.ts';

export const REQUEST_CUTOFF_MS = 24 * 3600_000;
const LOOK_AHEAD_DAYS = 30;
const OPTIONS = 3;
const longDay = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const LABEL: Record<string, string> = { orientation: 'Orientation and Tasting', training: 'Crew Training' };
export const sessionTitle = (type: string) => LABEL[type] ?? activityLabel(type);

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]!));
type Letter = { name: string; intro: string; rows?: [string, string][]; after?: string[]; button?: { label: string; url: string } };
/** One formal letter, as plain text and as HTML (a simple table, which every mail program shows well). */
export function letter({ name, intro, rows = [], after = [], button }: Letter): { body: string; html: string } {
  const close = 'Respectfully,';
  const body = [`Dear ${name},`, '', 'Good day.', '', intro, ...(rows.length ? ['', ...rows.map(([k, v]) => `${k}: ${v}`)] : []),
    ...after.flatMap((p) => ['', p]), ...(button ? ['', `${button.label}: ${button.url}`] : []), '', close, 'Franchise Titan'].join('\n');
  const p = (t: string) => `<p style="margin:0 0 16px">${esc(t)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f3f4f8;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1c2135">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e1e4ee;border-radius:12px">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e1e4ee;font-size:16px;font-weight:bold;letter-spacing:.06em">FRANCHISE TITAN</td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.6">${p(`Dear ${name},`)}${p('Good day.')}${p(intro)}${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#f7f8fc;border-radius:8px">${rows.map(([k, v]) => `<tr><td style="padding:9px 16px;color:#5b6278;width:120px;vertical-align:top">${esc(k)}</td><td style="padding:9px 16px;font-weight:bold">${esc(v)}</td></tr>`).join('')}</table>` : ''}${after.map(p).join('')}${button ? `<p style="margin:8px 0 24px"><a href="${esc(button.url)}" style="display:inline-block;padding:12px 22px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">${esc(button.label)}</a></p>` : ''}<p style="margin:0">${close}<br><b>Franchise Titan</b></p></td></tr>
</table></td></tr></table></body></html>`;
  return { body, html };
}

const DETAILS = `select n.*, s.activity_type, s.venue, s.status as activity_status, a.full_name, a.applicant_code, a.email, a.assigned_sales_user_id, a.archived_at, a.status as applicant_status,
    u.full_name as sales_name, u.phone as sales_phone, u.email as sales_email
  from schedule_notices n join activity_schedules s on s.id = n.activity_schedule_id join applicants a on a.id = n.applicant_id left join users u on u.id = a.assigned_sales_user_id`;
const whenRows = (n: Row, start: unknown = n.starts_at, end: unknown = n.ends_at): [string, string][] => [
  ['Activity', sessionTitle(n.activity_type)], ['Date', longDay.format(new Date(start as string))], ['Time', formatRange(new Date(start as string), new Date(end as string)).replace('–', ' to ')],
  ['Venue', `Franchise Titan ${String(n.venue || MAIN_OFFICE).replace(/\s*\(.*\)$/, '')}`],
];
const contact = (n: Row): [string, string][] => (n.sales_name ? [['Your contact', [`${n.sales_name}, Sales`, n.sales_phone].filter(Boolean).join(', ')]] : []);

/** Tells the applicants about bookings just set, moved or cancelled. Called after every schedule change;
 * the last notice of a booking says what its applicant already knows, so nothing is sent twice. */
export async function syncScheduleNotices(db: Db, origin: string): Promise<number> {
  const due = await db.tx(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtext('schedule_notices'))`);
    const rows = await tx.query(
      `select s.id, s.applicant_id, s.starts_at, coalesce(s.ends_at, s.starts_at) as ends_at, s.status, n.id as last_id, n.kind as last_kind, n.starts_at as told_start, n.ends_at as told_end,
         exists (select 1 from activity_schedules o where o.applicant_id = s.applicant_id and o.activity_type = s.activity_type and o.id <> s.id and o.status in ('pending', 'confirmed') and o.approval_status <> 'rejected') as replaced,
         exists (select 1 from schedule_notices p join activity_schedules o on o.id = p.activity_schedule_id where p.applicant_id = s.applicant_id and o.activity_type = s.activity_type and o.id <> s.id and o.status = 'cancelled' and p.kind <> 'cancelled' and p.starts_at > now()) as replaces
       from activity_schedules s join applicants a on a.id = s.applicant_id
       left join lateral (select * from schedule_notices x where x.activity_schedule_id = s.id order by x.id desc limit 1) n on true
       where s.activity_type in ('orientation', 'training') and s.updated_at > now() - interval '15 minutes' and a.archived_at is null and a.status <> 'rejected'
         and ((s.status in ('pending', 'confirmed') and s.approval_status = 'immediate' and s.starts_at > now()
             and (n.id is null or n.kind = 'cancelled' or n.starts_at <> s.starts_at or n.ends_at <> coalesce(s.ends_at, s.starts_at)))
           or (s.status = 'cancelled' and n.id is not null and n.kind <> 'cancelled' and n.starts_at > now()))
       order by s.id`,
    );
    const out: { id: number; token: string }[] = [];
    for (const r of rows) {
      const cancelled = r.status === 'cancelled';
      const kind = cancelled ? 'cancelled' : (r.last_id && r.last_kind !== 'cancelled') || r.replaces ? 'moved' : 'scheduled';
      const { token, hash } = await newToken();
      await tx.query(`update schedule_notices set request_state = 'superseded' where activity_schedule_id = $1 and request_state in ('requested', 'endorsed')`, [r.id]);
      const [n] = await tx.query(
        `insert into schedule_notices (activity_schedule_id, applicant_id, kind, starts_at, ends_at, link_hash) values ($1, $2, $3, $4, $5, $6) returning id`,
        [r.id, r.applicant_id, kind, cancelled ? r.told_start : r.starts_at, cancelled ? r.told_end : r.ends_at, hash],
      );
      if (!(cancelled && r.replaced)) out.push({ id: Number(n.id), token });
    }
    return out;
  });
  for (const { id, token } of due) {
    const [n] = await db.query(`${DETAILS} where n.id = $1`, [id]);
    if (!n?.email) continue;
    const title = sessionTitle(n.activity_type);
    // The button needs the web address of the system, which the request of the staff's browser carries.
    const canAsk = Boolean(origin) && n.kind !== 'cancelled' && new Date(n.starts_at).getTime() - Date.now() > REQUEST_CUTOFF_MS;
    const mail = n.kind === 'cancelled'
      ? letter({ name: n.full_name, intro: `We would like to inform you that the following ${title} schedule has been cancelled.`, rows: [...whenRows(n), ...contact(n)], after: ['We apologize for the inconvenience. Your Sales contact will inform you of your new schedule.'] })
      : letter({
        name: n.full_name,
        intro: n.kind === 'moved' ? `We would like to inform you that your ${title} has been moved. Your new schedule is as follows:` : `We are pleased to inform you that your ${title} has been scheduled as follows:`,
        rows: [...whenRows(n), ...contact(n)],
        after: ['Please arrive 15 minutes before the scheduled time.', ...(canAsk ? ['If you are unable to attend, you may request another schedule until 24 hours before the session. Your schedule above remains official until your request is approved.'] : ['If you are unable to attend, please call your Sales contact.'])],
        ...(canAsk ? { button: { label: 'Request another schedule', url: `${origin.replace(/\/+$/, '')}/my-schedule/${token}` } } : {}),
      });
    const subject = `${n.kind === 'cancelled' ? 'Cancelled: ' : n.kind === 'moved' ? 'Updated: ' : ''}Your ${title} Schedule – Franchise Titan`;
    await sendEmail(db, { to: n.email, kind: `schedule_${n.kind}`, related_type: 'applicant', related_id: n.applicant_id, subject, ...mail });
  }
  return due.length;
}

// ---- The applicant's page ----
export async function noticeByToken(db: Db, token: string): Promise<Row | null> {
  const [n] = await db.query(`${DETAILS} where n.link_hash = $1`, [await sha256(token)]);
  if (!n) return null;
  const [last] = await db.query(`select id from schedule_notices where activity_schedule_id = $1 order by id desc limit 1`, [n.activity_schedule_id]);
  n.current = Number(last.id) === Number(n.id) && n.kind !== 'cancelled' && ['pending', 'confirmed'].includes(n.activity_status) && !n.archived_at && n.applicant_status !== 'rejected';
  return n;
}
/** Why the applicant cannot ask for another schedule now, or null. */
export function requestBlocker(n: Row): string | null {
  if (!n.current) return 'This schedule has changed. Please see the latest email from us, or call your Sales contact.';
  if (n.request_state) return 'You already sent a request for this schedule.';
  if (new Date(n.starts_at).getTime() - Date.now() <= REQUEST_CUTOFF_MS) return 'Requests close 24 hours before the session. Please call your Sales contact.';
  return null;
}

type Option = { start_at: string; end_at: string; session_id: number | null };
/** Three times that are free now: sessions of the same Sales user with a seat first, then free hours, each on another day. */
export async function requestOptions(db: Db, n: Row): Promise<Option[]> {
  await loadScheduleLimits(db);
  if (!n.assigned_sales_user_id) return [];
  const handler = Number(n.assigned_sales_user_id);
  const duration = Math.round((new Date(n.ends_at).getTime() - new Date(n.starts_at).getTime()) / MINUTE);
  const today = atLocal(localDay(new Date()), 0);
  const earliest = new Date(Math.max(Date.now() + REQUEST_CUTOFF_MS, addMinutes(today, 1440).getTime())); // never today
  const sessions = await liveSessions(db, today, addMinutes(today, (LOOK_AHEAD_DAYS + 1) * 1440));
  const own = sessions.find((s) => (s.active_participants ?? []).some((p: Row) => Number(p.activity_schedule_id) === Number(n.activity_schedule_id)));
  const out: Option[] = [];
  const days = new Set([localDay(new Date(n.starts_at))]);
  const add = (start: Date, end: Date, sessionId: number | null) => { days.add(localDay(start)); out.push({ start_at: iso8601(start)!, end_at: iso8601(end)!, session_id: sessionId }); };
  for (const s of sessions) {
    if (out.length >= OPTIONS - 1) break;
    if (s.held || s.id === own?.id || s.activity_type !== n.activity_type || Number(s.handler_id) !== handler || new Date(s.start_at) < earliest || days.has(localDay(new Date(s.start_at)))) continue;
    if (n.activity_type === 'training' || !s.active_participants.length || s.active_participants.length + await heldSeats(db, s.id) >= capacityOf(s)) continue;
    add(new Date(s.start_at), new Date(s.end_at), Number(s.id));
  }
  // Alone in the current session: it moves away, so it does not block its own handler.
  const ignore = own && own.active_participants.length === 1 ? [own.id] : [];
  const sameHour = Math.floor(localMinutes(new Date(n.starts_at)) / 60) * 60;
  for (let d = 1; d <= LOOK_AHEAD_DAYS && out.length < OPTIONS; d += 1) {
    const day = localDay(addMinutes(today, d * 1440 + 720));
    if (days.has(day) || !scheduleWindow.workingDays.includes(isoDay(atLocal(day, 720)))) continue;
    const hours: number[] = [];
    for (let m = scheduleWindow.opens; m + duration <= scheduleWindow.closes; m += 60) hours.push(m);
    hours.sort((x, y) => Number(y === sameHour) - Number(x === sameHour));
    const free = hours.find((m) => atLocal(day, m) >= earliest && slotReason(n.activity_type, handler, atLocal(day, m), duration, sessions, ignore) === null);
    if (free !== undefined) add(atLocal(day, free), addMinutes(atLocal(day, free), duration), null);
  }
  return out.sort((x, y) => x.start_at.localeCompare(y.start_at));
}

/** Holds the chosen time and tells Sales. Everything is checked again under the day lock. */
export async function requestSchedule(db: Db, token: string, input: Row): Promise<Row> {
  return db.tx(async (tx) => {
    const picked = new Date(String(input.start_at ?? ''));
    if (Number.isNaN(picked.getTime())) fail('option', 'Choose one of the schedules.');
    await acquireDayLocks(tx, [picked]);
    const [locked] = await tx.query(`select id from schedule_notices where link_hash = $1 for update`, [await sha256(token)]);
    const n = locked ? await noticeByToken(tx, token) : null;
    if (!n) fail('option', 'This link is not valid.');
    const blocked = requestBlocker(n!);
    if (blocked) fail('option', blocked);
    const option = (await requestOptions(tx, n!)).find((o) => new Date(o.start_at).getTime() === picked.getTime());
    if (!option) fail('option', 'Sorry, that schedule was just taken. Please choose from the updated list.');
    const until = attendedUntil(new Date());
    await tx.query(
      `update schedule_notices set request_state = 'requested', requested_start_at = $2, requested_end_at = $3, requested_session_id = $4, request_message = $5, requested_at = now(), hold_expires_at = $6 where id = $1`,
      [n!.id, option!.start_at, option!.end_at, option!.session_id, String(input.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 500) || null, until],
    );
    await tx.query(`update activity_schedules set news_kind = 'request', news_at = now(), news_by_user_id = null where id = $1`, [n!.activity_schedule_id]);
    const [a] = await tx.query(`select * from applicants where id = $1`, [n!.applicant_id]);
    await logEvent(tx, a, 'schedule_change_requested', null, { activity_id: n!.activity_schedule_id, from: iso8601(n!.starts_at), to: option!.start_at }, String(input.message ?? '').trim() || null);
    return { ...n!, option, until };
  });
}

/** The applicant asked, and the answer is no: the official schedule stays. */
export async function sendDeclined(db: Db, n: Row, reason: string): Promise<void> {
  if (!n.email) return;
  await sendEmail(db, {
    to: n.email, kind: 'schedule_declined', related_type: 'applicant', related_id: n.applicant_id, subject: `Your ${sessionTitle(n.activity_type)} Schedule Remains the Same – Franchise Titan`,
    ...letter({ name: n.full_name, intro: 'Thank you for your request. We regret that we are unable to move your schedule. Your official schedule remains as follows:', rows: [...whenRows(n), ...contact(n)], after: [`Reason: ${reason}`, 'If you are still unable to attend, please call your Sales contact.'] }),
  });
}
export const noticeById = async (db: Db, id: number): Promise<Row | null> => (await db.query(`${DETAILS} where n.id = $1`, [id]))[0] ?? null;

/** The assigned Sales user agrees (it goes to Admin, who approves the move) or declines (the booking stays). */
export async function decideRequest(db: Db, activityId: number, user: Row, approve: boolean, reason: string): Promise<Row> {
  const n = await db.tx(async (tx) => {
    const [row] = await tx.query(`${DETAILS} where n.activity_schedule_id = $1 and n.request_state = 'requested' order by n.id desc limit 1 for update of n`, [activityId]);
    if (!row) fail('request', 'There is no open request for this schedule.');
    if (!approve && reason.length < 5) fail('reason', 'Write the reason (at least 5 characters): the applicant receives it by email.');
    await acquireDayLocks(tx, [row.starts_at, row.requested_start_at]);
    await tx.query(`update schedule_notices set request_state = $2, decided_by_user_id = $3, decided_at = now(), decline_reason = $4 where id = $1`, [row.id, approve ? 'endorsed' : 'declined', user.id, approve ? null : reason]);
    const [activity] = await tx.query(`select * from activity_schedules where id = $1 for update`, [activityId]);
    if (!['pending', 'confirmed'].includes(activity.status) || activity.approval_status !== 'immediate') fail('request', 'This schedule is no longer open.');
    if (approve) {
      if (new Date(row.requested_start_at).getTime() <= Date.now()) fail('request', 'The requested time has already passed. Decline it, or set another schedule.');
      await dropChange(tx, activityId);
      await askChange(tx, activity, { start: new Date(row.requested_start_at), end: new Date(row.requested_end_at), session_id: row.requested_session_id }, { source: 'applicant', actor: user, message: row.request_message, notice_id: row.id });
    }
    const [a] = await tx.query(`select * from applicants where id = $1`, [row.applicant_id]);
    await logEvent(tx, a, approve ? 'schedule_change_endorsed' : 'schedule_change_declined', user.id, { activity_id: activityId }, approve ? null : reason);
    return row;
  });
  if (!approve) await sendDeclined(db, n, reason);
  return n;
}
