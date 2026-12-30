// ActivitySchedule::save and ScheduleConflictService::assertActivityAllowed: the ONE rule gate for
// every write of a live schedule row, taken under the same day lock as the Master Schedule.
import type { Db, Row } from '../../lib/db.ts';
import { ValidationError } from '../../lib/http.ts';
import { defaultHandlerId, evaluate, heldSeats } from './conflict.ts';
import { acquireDayLocks, sessionCapacity, TRACKED_TYPES } from './rules.ts';
import { activeCountExcept, insertActivity, noteNews, type News, resolveActivity, syncActivity, updateActivity } from './sync.ts';

const WATCHED = ['starts_at', 'ends_at', 'duration_minutes', 'assigned_to_user_id', 'venue', 'activity_type', 'session_key', 'status', 'approval_status', 'applicant_id'];
const same = (a: unknown, b: unknown) => (a instanceof Date || b instanceof Date || (typeof a === 'string' && typeof b === 'string' && /^\d{4}-/.test(a))
  ? new Date(a as string).getTime() === new Date(b as string).getTime()
  : String(a ?? '') === String(b ?? ''));

function needsRuleCheck(current: Row | null, next: Row): boolean {
  if (!TRACKED_TYPES.includes(next.activity_type) || next.approval_status === 'rejected' || !['pending', 'confirmed'].includes(next.status)) return false;
  return !current || WATCHED.some((k) => !same(current[k], next[k]));
}

export async function assertActivityAllowed(db: Db, activity: Row, actor: Row | null) {
  const resolved = await resolveActivity(db, activity);
  if (!resolved) return;
  const { applicant, fields, participant, previous, target } = resolved;
  const alone = previous !== null && (await activeCountExcept(db, previous.id, participant?.id)) === 0;
  let reasons: string[] = [];
  if (target && ['pending', 'confirmed'].includes(target.status) && target.id !== previous?.id) {
    const seated = await db.query(`select applicant_id from schedule_session_participants where session_id = $1 and attendance_status not in ('cancelled', 'removed')`, [target.id]);
    if (seated.some((r) => r.applicant_id === applicant.id)) reasons.push(`${applicant.full_name} is already in this session.`);
    const evaluation = await evaluate(db, {
      activity_type: target.activity_type, brand_id: target.brand_id, start_at: target.start_at, end_at: target.end_at, handler_id: target.handler_id, venue: target.venue,
      applicant_ids: [applicant.id], existing_count: seated.length + await heldSeats(db, target.id), max_capacity: target.max_capacity,
      ignore_session_ids: [target.id, ...(alone ? [previous!.id] : [])],
      detach: previous && !alone ? { session_id: previous.id, applicant_id: applicant.id } : null, check_window: false,
      // Joining an existing session: it already holds its facility.
      check_facility: false,
    }, actor, false);
    reasons.push(...evaluation.reasons);
  } else if (target && target.id === previous?.id && !alone) {
    return; // A group member whose slot did not change: nothing new to check.
  } else {
    const evaluation = await evaluate(db, {
      ...fields, applicant_ids: [applicant.id], max_capacity: previous?.max_capacity ?? sessionCapacity(fields.activity_type),
      ignore_session_ids: previous && alone ? [previous.id] : [],
      detach: previous && !alone ? { session_id: previous.id, applicant_id: applicant.id } : null, check_window: false,
    }, actor, false);
    reasons = [...evaluation.reasons];
    for (const warning of evaluation.warnings) reasons.push(`${warning} Open the Master schedule to save it with Admin override remarks, or pick another time or handler.`);
  }
  if (reasons.length) throw new ValidationError({ starts_at: [...new Set(reasons)] });
}

/** The session a booking belongs in: the same Sales user already runs this activity at exactly this time and has
 * a seat. One handler, one date and time, one session: the applicant joins it instead of being refused. */
export async function twinSession(db: Db, next: Row, currentId: number | null = null): Promise<Row | null> {
  if (next.activity_type !== 'orientation' || !next.assigned_to_user_id || !next.starts_at || !next.ends_at || String(next.session_key ?? '').startsWith('separate-')) return null;
  const [seat] = currentId ? await db.query(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [currentId]) : [];
  const [twin] = await db.query(
    `select s.* from schedule_sessions s where s.activity_type = $1 and s.handler_id = $2 and s.start_at = $3 and s.end_at = $4 and s.status in ('pending', 'confirmed') and s.id is distinct from $5::bigint
       and exists (select 1 from schedule_session_participants p where p.session_id = s.id and p.attendance_status not in ('cancelled', 'removed'))
       and not exists (select 1 from schedule_session_participants p where p.session_id = s.id and p.applicant_id = $6) order by s.id limit 1`,
    [next.activity_type, next.assigned_to_user_id, next.starts_at, next.ends_at, seat?.session_id ?? null, next.applicant_id]);
  return twin ?? null; // full, or the wrong Sales user: the guard below says so
}

/** Writes one row: guard, then the write, then the copy into its session. Needs a transaction. */
export async function saveActivity(tx: Db, current: Row | null, changes: Row, actor: Row, news: News = {}): Promise<Row> {
  const next: Row = { status: 'pending', approval_status: 'immediate', session_key: '', ...(current ?? {}), ...changes };
  // A live activity always has a handler: the applicant's assigned Sales user unless one is given.
  if (!next.assigned_to_user_id && TRACKED_TYPES.includes(next.activity_type) && ['pending', 'confirmed'].includes(next.status) && next.applicant_id) {
    const handler = await defaultHandlerId(tx, next.activity_type, [Number(next.applicant_id)]);
    if (handler) { changes = { ...changes, assigned_to_user_id: handler }; next.assigned_to_user_id = handler; }
  }
  if (needsRuleCheck(current, next)) {
    await acquireDayLocks(tx, [next.starts_at, current?.starts_at]);
    const twin = await twinSession(tx, next, current ? Number(current.id) : null);
    if (twin) {
      changes = { ...changes, session_key: `session-${twin.id}` };
      next.session_key = changes.session_key;
      if (!current) news = { kind: 'joined', ...news };
    }
    await assertActivityAllowed(tx, next, actor);
  }
  const saved = current ? await updateActivity(tx, current, changes) : await insertActivity(tx, changes);
  await syncActivity(tx, saved, actor.id);
  await noteNews(tx, current, saved, Number(actor.id), news);
  return saved;
}
