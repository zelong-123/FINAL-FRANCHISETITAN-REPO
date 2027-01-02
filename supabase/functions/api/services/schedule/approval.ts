// The approval of schedules. The assigned Sales user sets a schedule: it is Pending, its time is held, and
// the applicant is not emailed yet. Admin approves it: it is official and the email goes out. Admin does not
// approve it, or nobody decides before it starts: it goes back to Sales with the reason, its time is free.
// Moving an approved schedule works the same way: the approved one stays official until Admin approves.
import type { Db, Row } from '../../lib/db.ts';
import { fail } from '../../lib/http.ts';
import { logEvent } from '../applicantStage.ts';
import { assertActivityAllowed, saveActivity, twinSession } from './activities.ts';
import { isAdmin } from './conflict.ts';
import { acquireDayLocks, iso8601, longDateTime, MINUTE } from './rules.ts';
import { moveSeat } from './sessions.ts';
import { recomputeStatus, syncActivity, updateActivity } from './sync.ts';
import { notifyRoles } from '../notifications.ts';
import { noteCancelled, tellChange } from './news.ts';
import { notifyAssignedSales } from '../accountability.ts';
import { activityLabel } from '../pipeline.ts';

export const AGREED_VIA = ['Messenger', 'Viber', 'Call', 'SMS', 'In person'];
export const NOT_IN_TIME = 'Not approved before the scheduled time.';
export const CANCEL_NOT_IN_TIME = 'Admin did not decide before the session ended.';

/** How the schedule was agreed with the applicant: optional, one of the list when given. */
export function agreedVia(value: unknown): string | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (!AGREED_VIA.includes(text)) fail('agreed_via', 'Choose one of the listed ways, or leave it blank.');
  return text;
}
export const approvalOf = (actor: Row) => (isAdmin(actor) ? 'immediate' : 'pending_admin');

const waitingChange = async (db: Db, activityId: number): Promise<Row | null> => (await db.query(`select * from schedule_changes where activity_schedule_id = $1 and state = 'waiting' for update`, [activityId]))[0] ?? null;
/** The booking itself was set anew or closed: a new time that still waited no longer applies. */
export async function dropChange(db: Db, activityId: number): Promise<void> {
  await db.query(`update schedule_changes set state = 'superseded', decided_at = now() where activity_schedule_id = $1 and state = 'waiting'`, [activityId]);
}

/** A new time for an approved booking, waiting for Admin. The approved time stays; the new one is held. */
export async function askChange(tx: Db, activity: Row, next: { start: Date; end: Date; session_id?: number | null }, by: { source: 'sales' | 'applicant'; actor: Row; agreed_via?: string | null; message?: string | null; notice_id?: number | null }): Promise<Row> {
  const [row] = await tx.query(
    `insert into schedule_changes (activity_schedule_id, notice_id, source, start_at, end_at, session_id, agreed_via, message, hold_expires_at, requested_by_user_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
    [activity.id, by.notice_id ?? null, by.source, next.start, next.end, next.session_id ?? null, by.agreed_via ?? null, by.message ?? null, next.start, by.actor.id],
  );
  await tx.query(`update activity_schedules set news_kind = 'change', news_at = now(), news_by_user_id = $2, cancel_requested_at = null where id = $1`, [activity.id, by.actor.id]);
  if (by.source === 'sales') await tellChange(tx, null, activity, 'change', Number(by.actor.id), next.start);
  return row;
}

/** Sales moves an approved booking: checked like any schedule now, and again when Admin approves. */
export async function proposeChange(tx: Db, activity: Row, window: Row, actor: Row, agreed: string | null): Promise<Row> {
  const [open] = await tx.query(`select 1 from schedule_notices where activity_schedule_id = $1 and request_state = 'requested'`, [activity.id]);
  if (open) fail('starts_at', 'The applicant asked for another schedule. Approve or decline that request first.');
  await dropChange(tx, activity.id);
  await acquireDayLocks(tx, [window.starts_at, activity.starts_at]);
  if (new Date(window.starts_at).getTime() === new Date(activity.starts_at).getTime() && new Date(window.ends_at).getTime() === new Date(activity.ends_at).getTime()) fail('starts_at', 'Choose another date or time: this is the current schedule.');
  const twin = await twinSession(tx, { ...activity, ...window }, Number(activity.id));
  await assertActivityAllowed(tx, { ...activity, ...window, ...(twin ? { session_key: `session-${twin.id}` } : {}) }, actor);
  return askChange(tx, activity, { start: window.starts_at, end: window.ends_at, session_id: twin?.id ?? null }, { source: 'sales', actor, agreed_via: agreed });
}

const officialRow = async (tx: Db, id: number) => (await tx.query(`select * from activity_schedules where id = $1 for update`, [id]))[0];

/** Sales wants an approved schedule cancelled: it stays official, with its seat, until Admin decides. */
export async function askCancel(tx: Db, activityId: number, actor: Row, reason: string): Promise<Row> {
  const activity = await officialRow(tx, activityId);
  if (activity.cancel_requested_at) fail('status', 'This cancellation already waits for Admin.');
  await dropChange(tx, activity.id);
  const [row] = await tx.query(
    `update activity_schedules set cancel_requested_at = now(), cancel_requested_by_user_id = $2, cancel_request_reason = $3, cancel_declined_reason = null,
       news_kind = 'cancel_ask', news_at = now(), news_by_user_id = $2 where id = $1 returning *`, [activity.id, actor.id, reason]);
  const [a] = await tx.query(`select * from applicants where id = $1`, [activity.applicant_id]);
  await logEvent(tx, a, 'schedule_cancel_requested', actor.id, { activity_id: activity.id, starts_at: iso8601(activity.starts_at) }, reason);
  await notifyRoles(tx, ['admin'], 'schedule_pending_approval', 'Cancellation to approve',
    `${activityLabel(activity.activity_type)} for ${a.full_name} (${a.applicant_code}), ${longDateTime(new Date(activity.starts_at))}. Reason: ${reason}`, { activity_id: activity.id, applicant_id: a.id }, actor);
  return row;
}

/** Admin's answer. Yes: cancelled now, in the name and with the reason of the one who asked. No: nothing changes. */
export async function decideCancel(tx: Db, activityId: number, actor: Row, approve: boolean, reason: string | null): Promise<Row> {
  const activity = await officialRow(tx, activityId);
  if (!activity?.cancel_requested_at) fail('approval_status', 'This cancellation no longer waits for you.');
  const [a] = await tx.query(`select * from applicants where id = $1`, [activity.applicant_id]);
  if (!approve) {
    const [row] = await tx.query(
      `update activity_schedules set cancel_requested_at = null, cancel_declined_reason = $3, news_kind = 'cancel_kept', news_at = now(), news_by_user_id = $2 where id = $1 returning *`, [activity.id, actor.id, reason]);
    await logEvent(tx, a, 'schedule_cancel_declined', actor.id, { activity_id: activity.id }, reason);
    await tellNotCancelled(tx, activity, `${reason} The schedule stays official.`, actor);
    return row;
  }
  await saveActivity(tx, activity, { status: 'cancelled', cancelled_at: new Date(), proposed_changes: null }, actor);
  await noteCancelled(tx, activity, Number(actor.id), activity.cancel_request_reason);
  const [row] = await tx.query(`update activity_schedules set cancelled_by_user_id = $2 where id = $1 returning *`, [activity.id, activity.cancel_requested_by_user_id ?? actor.id]);
  await logEvent(tx, a, 'schedule_cancelled', actor.id, { activity_id: activity.id, activity_type: activity.activity_type, starts_at: iso8601(activity.starts_at), requested_by: activity.cancel_requested_by_user_id }, activity.cancel_request_reason);
  return row;
}

/** Admin decides on a new time. Returns the change; the caller tells the people concerned. */
export async function decideChange(tx: Db, activity: Row, actor: Row, approve: boolean, reason: string | null): Promise<Row> {
  const change = await waitingChange(tx, activity.id);
  if (!change) fail('approval_status', 'Nothing is waiting for your approval in this schedule.');
  await acquireDayLocks(tx, [activity.starts_at, change!.start_at]);
  // First: its own hold must not block the move.
  await tx.query(`update schedule_changes set state = $2, decided_by_user_id = $3, decided_at = now(), decline_reason = $4 where id = $1`, [change!.id, approve ? 'approved' : 'declined', actor.id, approve ? null : reason]);
  if (change!.notice_id) await tx.query(`update schedule_notices set request_state = $2, decided_by_user_id = $3, decided_at = now(), decline_reason = $4 where id = $1`, [change!.notice_id, approve ? 'approved' : 'declined', actor.id, approve ? null : reason]);
  if (approve) {
    if (new Date(change!.start_at).getTime() <= Date.now()) fail('approval_status', 'The new time has already passed. Do not approve it; Sales can set another one.');
    if (change!.session_id) await moveSeat(tx, Number(activity.id), Number(change!.session_id), actor);
    else {
      await saveActivity(tx, activity, {
        starts_at: new Date(change!.start_at), ends_at: new Date(change!.end_at), duration_minutes: Math.round((new Date(change!.end_at).getTime() - new Date(change!.start_at).getTime()) / MINUTE),
        proposed_changes: null, approval_status: 'immediate', approved_by_user_id: actor.id, approved_at: new Date(), ...(change!.agreed_via ? { agreed_via: change!.agreed_via } : {}),
      }, actor, { quiet: true });
    }
    await tx.query(`update activity_schedules set approved_by_user_id = $2, approved_at = now(), news_kind = 'approved', news_at = now(), news_by_user_id = $2 where id = $1`, [activity.id, actor.id]);
  } else await tx.query(`update activity_schedules set news_kind = 'kept', news_at = now(), news_by_user_id = $2 where id = $1`, [activity.id, actor.id]);
  const [a] = await tx.query(`select * from applicants where id = $1`, [activity.applicant_id]);
  await logEvent(tx, a, approve ? 'schedule_change_approved' : 'schedule_change_declined', actor.id, { activity_id: activity.id, from: iso8601(activity.starts_at), to: iso8601(change!.start_at) }, approve ? null : reason);
  return change!;
}

/** Not approved: the booking leaves the calendar, the applicant can be booked again. */
export async function closeUnapproved(tx: Db, activity: Row, reason: string, actorId: number | null): Promise<Row> {
  const saved = await updateActivity(tx, activity, { approval_status: 'rejected', reject_reason: reason, proposed_changes: null, approved_by_user_id: actorId, approved_at: new Date() });
  await syncActivity(tx, saved, actorId);
  await tx.query(`update activity_schedules set news_kind = 'rejected', news_at = now(), news_by_user_id = $2 where id = $1`, [activity.id, actorId]);
  const [a] = await tx.query(`select * from applicants where id = $1`, [activity.applicant_id]);
  if (a) await logEvent(tx, a, 'schedule_not_approved', actorId, { activity_id: activity.id, starts_at: iso8601(activity.starts_at) }, reason);
  return saved;
}

/** Bookings whose time came without a decision go back to Sales. There is no scheduler: the API runs this
 * before it reads or writes schedules. Returns them, so the caller can tell their Sales user. */
export async function expireUnapproved(db: Db): Promise<Row[]> {
  const due = await db.query(
    `select id from activity_schedules where approval_status = 'pending_admin' and status in ('pending', 'confirmed') and starts_at <= now() and activity_type in ('orientation', 'training') limit 50`);
  const closed: Row[] = [];
  for (const { id } of due) {
    const done = await db.tx(async (tx) => {
      const [row] = await tx.query(`select * from activity_schedules where id = $1 for update`, [id]);
      if (row?.approval_status !== 'pending_admin' || !['pending', 'confirmed'].includes(row.status)) return null;
      // An older adjustment that waited for Admin: the schedule approved before stays.
      if (row.proposed_changes?._previous_approval_status === 'immediate') { await syncActivity(tx, await updateActivity(tx, row, { approval_status: 'immediate', proposed_changes: null }), null); return null; }
      return closeUnapproved(tx, row, NOT_IN_TIME, null);
    });
    if (done) closed.push(done);
  }
  await db.query(
    `update schedule_changes c set state = 'superseded', decided_at = now() from activity_schedules s
     where s.id = c.activity_schedule_id and c.state = 'waiting' and (s.status not in ('pending', 'confirmed') or s.approval_status = 'rejected' or s.starts_at <= now() or c.start_at <= now())`);
  await db.query(
    `update schedule_notices n set request_state = 'superseded' where n.request_state = 'endorsed' and not exists (select 1 from schedule_changes c where c.notice_id = n.id and c.state = 'waiting')`);
  return closed;
}

const personOf = async (db: Db, applicantId: number): Promise<Row> => (await db.query(`select id, full_name, applicant_code, assigned_sales_user_id from applicants where id = $1`, [applicantId]))[0];

/** Admin's bell: something Sales set or moved waits for approval. */
export async function tellAdmin(db: Db, activity: Row, actor: Row, movesTo: unknown = null): Promise<void> {
  const a = await personOf(db, activity.applicant_id);
  await notifyRoles(db, ['admin'], 'schedule_pending_approval', movesTo ? 'New time to approve' : 'Schedule to approve',
    `${activityLabel(activity.activity_type)} for ${a.full_name} (${a.applicant_code}): ${longDateTime(new Date(activity.starts_at))}${movesTo ? ` to ${longDateTime(new Date(movesTo as string))}` : ''}.`,
    { activity_id: activity.id, applicant_id: a.id }, actor);
}
/** The bell of the assigned Sales user: Admin's answer. */
export async function tellSales(db: Db, activity: Row, approved: boolean, text: string, actor: Row | null = null): Promise<void> {
  const a = await personOf(db, activity.applicant_id);
  await notifyAssignedSales(db, a, approved ? 'schedule_approved' : 'schedule_not_approved', approved ? 'Schedule approved' : 'Schedule not approved',
    `${activityLabel(activity.activity_type)} for ${a.full_name} (${a.applicant_code}): ${text}`, { activity_id: activity.id }, actor);
}
async function tellNotCancelled(db: Db, activity: Row, text: string, actor: Row | null = null): Promise<void> {
  const a = await personOf(db, activity.applicant_id);
  await notifyAssignedSales(db, a, 'schedule_not_approved', 'Cancellation not approved', `${activityLabel(activity.activity_type)} for ${a.full_name} (${a.applicant_code}): ${text}`, { activity_id: activity.id }, actor);
}
/** Runs before schedules are read or written. */
export async function closeOverdueApprovals(db: Db): Promise<void> {
  for (const row of await expireUnapproved(db)) await tellSales(db, row, false, `${NOT_IN_TIME} Set another schedule.`);
  // The session ended and Admin had not decided on its cancellation: what is left is its attendance.
  const late = await db.query(
    `update activity_schedules set cancel_requested_at = null, cancel_declined_reason = $1 where cancel_requested_at is not null and (status not in ('pending', 'confirmed') or coalesce(ends_at, starts_at) <= now()) returning *`, [CANCEL_NOT_IN_TIME]);
  for (const row of late) if (['pending', 'confirmed'].includes(row.status)) await tellNotCancelled(db, row, `${CANCEL_NOT_IN_TIME} Log the attendance.`);
}

/** Moves by Sales after the approved time has passed (nobody came, not logged yet): approved again by Admin. */
export async function needsApprovalAgain(tx: Db, activityIds: number[], actor: Row, agreed: string | null): Promise<void> {
  for (const id of activityIds) {
    await tx.query(`update activity_schedules set approval_status = 'pending_admin', agreed_via = $2, news_kind = 'new', news_at = now(), news_by_user_id = $3, updated_at = now() where id = $1`, [id, agreed, actor.id]);
    const [seat] = await tx.query(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [id]);
    if (seat) await recomputeStatus(tx, seat.session_id, actor.id);
  }
}
