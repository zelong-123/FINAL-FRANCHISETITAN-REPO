// What changed in a schedule: the bell of everyone concerned, the one who did it included, and the
// "New" status of the Master schedule (changed within the last two days).
import type { Db, Row } from '../../lib/db.ts';
import { notifyUser } from '../notifications.ts';
import { activityLabel } from '../pipeline.ts';
import { longDateTime } from './rules.ts';

/** Kinds of news that make an applicant "new" in a schedule. */
const CHANGES = `('new', 'joined', 'moved', 'merged', 'approved', 'change')`;
/** The ones the user who made the change also sees as a blue dot. */
export const OWN_NEWS = `('new', 'joined', 'moved', 'merged', 'change')`;

/** A booking still ahead that was set, moved or merged within two days (`s` = activity_schedules). */
export const RECENT = `(s.news_kind in ${CHANGES} and s.news_at > now() - interval '2 days' and s.starts_at > now() and s.status in ('pending', 'confirmed') and s.approval_status <> 'rejected')`;

/** How many applicants are new in a schedule: all of them for Admin, their own for a Sales user. */
export async function recentCount(db: Db, salesId: number | null): Promise<number> {
  const [row] = await db.query(
    `select count(*)::int as n from activity_schedules s join applicants a on a.id = s.applicant_id
     where s.activity_type in ('orientation', 'training') and ${RECENT} and a.archived_at is null and coalesce(a.status, '') <> 'rejected'
       and ($1::bigint is null or a.assigned_sales_user_id = $1::bigint)`, [salesId]);
  return row.n;
}

const TITLE: Record<string, string> = {
  new: 'New schedule', joined: 'Added to a session', moved: 'Schedule moved', merged: 'Merged into a session', change: 'New time sent to Admin', cancelled: 'Schedule cancelled',
};

/** Names the applicant and the session. Admin hears of what Sales sets through "Schedule to approve", so
 * only a change by Admin goes to the other Admin users here. */
export async function tellChange(db: Db, before: Row | null, after: Row, kind: string, actorId: number, movesTo: unknown = null): Promise<void> {
  if (!TITLE[kind]) return;
  const [a] = await db.query(`select id, full_name, applicant_code, assigned_sales_user_id from applicants where id = $1`, [after.applicant_id]);
  if (!a) return;
  const [actor] = await db.query(`select u.id, r.name as role_name from users u join roles r on r.id = u.role_id where u.id = $1`, [actorId]);
  const admins = actor?.role_name === 'admin' || kind === 'cancelled' ? await db.query(`select u.id from users u join roles r on r.id = u.role_id where r.name = 'admin' and u.account_status = 'active'`) : [];
  const who = `${a.full_name} (${a.applicant_code})`;
  const what = activityLabel(after.activity_type);
  const when = (v: unknown) => longDateTime(new Date(v as string));
  const message = {
    new: `${who} is scheduled for ${what} on ${when(after.starts_at)}.`,
    joined: `${who} joined the ${what} session of ${when(after.starts_at)}.`,
    moved: `${who}: ${what} moved${before ? ` from ${when(before.starts_at)}` : ''} to ${when(after.starts_at)}.`,
    merged: `${who} was merged into the ${what} session of ${when(after.starts_at)}.`,
    cancelled: `${who}: ${what} on ${when(after.starts_at)} was cancelled.${after.cancel_reason ? ` Reason: ${after.cancel_reason}` : ''}`,
    change: `${who}: ${what} from ${when(after.starts_at)} to ${when(movesTo ?? after.starts_at)}.`,
  }[kind] + (kind !== 'cancelled' && (after.approval_status === 'pending_admin' || kind === 'change') ? ' Waiting for Admin to approve.' : '');
  const people = new Set([actorId, a.assigned_sales_user_id, ...admins.map((u) => u.id)].filter(Boolean).map(Number));
  for (const id of people) {
    await notifyUser(db, id, `schedule_${kind}`, TITLE[kind], message, { activity_id: after.id, applicant_id: a.id }, id === Number(actorId) ? null : actor);
  }
}

/** A booking was cancelled: who, why, and the bell of everyone concerned. */
export async function noteCancelled(db: Db, activity: Row, actorId: number, reason: string | null): Promise<void> {
  const [row] = await db.query(
    `update activity_schedules set cancel_reason = $2, cancelled_by_user_id = $3, news_kind = 'cancelled', news_at = now(), news_by_user_id = $3 where id = $1 returning *`, [activity.id, reason, actorId]);
  await tellChange(db, null, row, 'cancelled', actorId);
}
