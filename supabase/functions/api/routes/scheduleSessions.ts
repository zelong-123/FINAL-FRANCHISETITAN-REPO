// ScheduleSessionController + the session API resources.
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../lib/env.ts';
import type { Db, Row } from '../lib/db.ts';
import { abort, boolParam, fail, ok, routeId } from '../lib/http.ts';
import { readInput, validate } from '../lib/validate.ts';
import { requireFound, role, roleName } from '../lib/middleware.ts';
import { PERMISSIONS } from '../config/roles.ts';
import { activityLabel } from '../services/pipeline.ts';
import { evaluate, evaluateDrag, isAdmin, loadSession, SESSION_RELATIONS } from '../services/schedule/conflict.ts';
import { capacityOf, iso8601, occupancyLabel, parseLocal, resolveWindow, scheduleWindow, TRACKED_TYPES, VENUE_OPTIONS } from '../services/schedule/rules.ts';
import * as service from '../services/schedule/sessions.ts';
import { availability, joinableSessions } from '../services/schedule/availability.ts';
import { LIMIT_BOUNDS, LIMIT_KEYS, loadScheduleLimits, SCHEDULE_LIMIT_DEFAULTS } from '../services/schedule/settings.ts';
import { audit } from '../services/users.ts';
import { recentCount } from '../services/schedule/news.ts';
import { agreedVia, dropChange, needsApprovalAgain, proposeChange, tellAdmin, tellSales } from '../services/schedule/approval.ts';

export const sessionRoutes = new Hono<AppEnv>();
const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled', 'rescheduled', 'merged'];
const VENUES = `in:${VENUE_OPTIONS.join(',')}`;
const can = (c: Context<AppEnv>, permission: string) => {
  if (!(PERMISSIONS[permission] ?? []).includes(roleName(c))) abort(403, 'Your role is not allowed to perform this action.');
};
const gate = role('admin', 'sales');

function participantJson(p: Row): Row {
  const a = p.applicant;
  return {
    id: p.id, session_id: p.session_id, applicant_id: p.applicant_id,
    ...(a !== undefined ? { applicant: a ? { id: a.id, applicant_code: a.applicant_code, full_name: a.full_name, status: a.status, preferred_brand_id: a.preferred_brand_id, preferred_brand: a.preferred_brand ?? null } : null } : {}),
    attendance_status: p.attendance_status, activity_done: p.attendance_status === 'attended', sales_completed_by: p.sales_completed_by,
    ...('sales_completed_by_name' in p ? { sales_completed_by_name: p.sales_completed_by_name } : {}),
    sales_completed_at: iso8601(p.sales_completed_at), admin_attended_by: p.admin_attended_by, admin_attended_by_name: p.admin_attended_by_name,
    admin_attended_at: iso8601(p.admin_attended_at), activity_schedule_id: p.activity_schedule_id,
  };
}

function present(s: Row, extra: Row = {}): Row {
  const active = s.active_participants ?? [];
  return {
    id: s.id, activity_type: s.activity_type, activity_label: activityLabel(s.activity_type), brand_id: s.brand_id, brand: s.brand ?? null,
    start_at: iso8601(s.start_at), end_at: iso8601(s.end_at), handler_id: s.handler_id, handler: s.handler ?? null, venue: s.venue, meeting_link: s.meeting_link, status: s.status,
    merged_into_session_id: s.merged_into_session_id, merge_suggested: Boolean(s.merge_suggested), max_capacity: capacityOf(s), remarks: s.remarks,
    participant_count: active.length, occupancy: occupancyLabel(active.length, capacityOf(s)), is_full: active.length >= capacityOf(s), active_participants: active.map(participantJson),
    cancelled_names: s.cancelled_names ?? [], // who was in a cancelled session
    created_by: s.created_by, created_at: iso8601(s.created_at), updated_at: iso8601(s.updated_at), ...extra,
  };
}

const sessionRules = () => ({
  activity_type: ['required', `in:${TRACKED_TYPES.join(',')}`],
  brand_id: ['nullable', 'integer', 'exists:brands,id'],
  start_at: ['required', 'date'],
  end_at: ['nullable', 'date', 'after:start_at'],
  handler_id: ['nullable', 'integer', 'exists:users,id'],
  venue: ['nullable', VENUES],
  max_capacity: ['nullable', 'integer', 'min:1', 'max:500'],
});
const decisionRules = () => ({
  create_separate: ['nullable', 'boolean'],
  override_remarks: ['nullable', 'string', 'max:2000'],
  from_suggestion: ['nullable', 'boolean'],
  declined_merge_session_ids: ['nullable', 'array'],
});
async function assertApplicantsExist(db: Db, ids: unknown[]) {
  const unique = [...new Set(ids.map(Number))];
  if (!unique.every(Number.isSafeInteger)) abort(422, 'The selected applicant is invalid.');
  const found = unique.length ? await db.query(`select id from applicants where id = any($1::bigint[])`, [`{${unique.join(',')}}`]) : [];
  if (found.length !== unique.length) abort(422, 'The selected applicant is invalid.');
}

/** Sales sets the schedule of their own applicants only; it is official without an approval. */
async function assertOwnApplicants(c: Context<AppEnv>, ids: unknown[]) {
  if (roleName(c) !== 'sales' || !ids.length) return;
  const [{ n }] = await c.get('deps').db.query(`select count(*)::int as n from applicants where id = any($1::bigint[]) and assigned_sales_user_id is distinct from $2`, [`{${ids.map(Number).join(',')}}`, c.get('user').id]);
  if (n) abort(403, 'Only the assigned Sales user and Admin can set the schedule of this applicant.');
}
const seatedIds = (s: Row) => (s.active_participants ?? []).map((p: Row) => p.applicant_id);

/** What Sales set waits for Admin: one bell per applicant. Returns whether anything waits. */
async function tellAdminOf(c: Context<AppEnv>, session: Row, applicantIds: unknown[]): Promise<boolean> {
  const { db } = c.get('deps');
  if (isAdmin(c.get('user'))) return false;
  const rows = await db.query(
    `select s.* from activity_schedules s join schedule_session_participants p on p.activity_schedule_id = s.id where p.session_id = $1 and s.applicant_id = any($2::bigint[]) and s.approval_status = 'pending_admin'`,
    [session.id, `{${applicantIds.map(Number).join(',')}}`]);
  for (const row of rows) await tellAdmin(db, row, c.get('user'));
  return rows.length > 0;
}

/** Another time set by Sales. An approved booking stays official: the new time goes to Admin. A pending one,
 * or one whose time has passed, moves now and waits for Admin. Returns null when this is not such a move. */
async function moveBySales(c: Context<AppEnv>, session: Row, v: Row, move: () => Promise<Row>, applicantId: number | null = null) {
  const { db } = c.get('deps');
  const user = c.get('user');
  if (isAdmin(user) || (!v.start_at && !v.end_at)) return null;
  const from = [new Date(session.start_at).getTime(), new Date(session.end_at).getTime()];
  const start = v.start_at ? parseLocal(v.start_at) : new Date(session.start_at);
  const end = v.end_at ? parseLocal(v.end_at) : v.start_at ? new Date(start.getTime() + from[1] - from[0]) : new Date(session.end_at);
  if (start.getTime() === from[0] && end.getTime() === from[1]) return null;
  const agreed = agreedVia(v.agreed_via);
  const seats = (session.active_participants ?? []).filter((p: Row) => applicantId === null || Number(p.applicant_id) === applicantId);
  const rows = await db.query(`select * from activity_schedules where id = any($1::bigint[]) and status in ('pending', 'confirmed') order by id`, [`{${seats.map((p: Row) => p.activity_schedule_id).filter(Boolean).join(',')}}`]);
  const official = rows.filter((r) => r.approval_status === 'immediate');
  if (official.length && from[0] > Date.now()) {
    if (rows.length > 1) fail('start_at', 'Applicants in this session already have an approved schedule. Move one applicant at a time, or ask Admin to move the whole session.');
    await db.tx((tx) => proposeChange(tx, official[0], resolveWindow(start, null, end, session.activity_type), user, agreed));
    await tellAdmin(db, official[0], user, start);
    return ok(c, applicantId === null ? present(session) : { session: present(session), previous_session: present(session), empty_session: false }, 'New time sent to Admin. The approved schedule stays official until Admin approves it.');
  }
  const moved = await move();
  await db.tx(async (tx) => { for (const r of rows) await dropChange(tx, r.id); await needsApprovalAgain(tx, rows.map((r) => Number(r.id)), user, agreed); });
  const fresh = (await loadSession(db, moved.id))!;
  await tellAdminOf(c, fresh, rows.map((r) => r.applicant_id));
  return ok(c, applicantId === null ? present(fresh) : { session: present(fresh), previous_session: present((await loadSession(db, session.id))!), empty_session: false }, 'Schedule sent to Admin for approval.');
}

/** Only Admin sees every session. Sales sees the ones with their own applicants (an empty or cancelled one: the
 * ones they handle). `?` is the Sales user's id. */
const MINE = (() => {
  const seat = `select 1 from schedule_session_participants p join applicants a on a.id = p.applicant_id where p.session_id = s.id and p.attendance_status not in ('cancelled', 'removed')`;
  return `(exists (${seat} and a.assigned_sales_user_id = ?) or (s.handler_id = ? and not exists (${seat})))`;
})();
const salesId = (c: Context<AppEnv>): number | null => (isAdmin(c.get('user')) ? null : Number(c.get('user').id));
/** An applicant reassigned to another Sales user can still sit in a shared session: that name stays private. */
const onlyMine = (s: Row, id: number | null): Row => (id === null ? s : { ...s, active_participants: (s.active_participants ?? []).filter((p: Row) => Number(p.applicant?.assigned_sales_user_id) === id) });
const load = async (c: Context<AppEnv>, name = 'session'): Promise<Row> => {
  const { db } = c.get('deps');
  const id = routeId(c, name);
  const own = salesId(c);
  if (own !== null) requireFound((await db.query(`select s.id from schedule_sessions s where s.id = $1 and ${MINE.replaceAll('?', '$2::bigint')}`, [id, own]))[0] ?? null);
  return requireFound(await loadSession(db, id));
};

sessionRoutes.get('/schedule-sessions', gate, async (c) => {
  can(c, 'schedule_sessions.view');
  const { db } = c.get('deps');
  const url = new URL(c.req.url);
  const input = { ...c.req.query(), status: url.searchParams.getAll('status[]').length ? url.searchParams.getAll('status[]') : url.searchParams.getAll('status').length ? url.searchParams.getAll('status') : undefined };
  const v = await validate(db, input, {
    from: ['required', 'date'], to: ['required', 'date', 'after:from'], activity_type: ['nullable', `in:${TRACKED_TYPES.join(',')}`],
    brand_id: ['nullable', 'integer'], handler_id: ['nullable', 'integer'], status: ['nullable', 'array'], merge_suggested: ['nullable', 'boolean'],
  });
  const params: unknown[] = [parseLocal(v.to), parseLocal(v.from)];
  const where = ['s.start_at < $1', 's.end_at > $2'];
  const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replaceAll('?', `$${params.length}`)); };
  if (v.activity_type) add('s.activity_type = ?', v.activity_type);
  if (v.brand_id) add('s.brand_id = ?', v.brand_id);
  if (v.handler_id) add('s.handler_id = ?', v.handler_id);
  if (v.status?.length) add('s.status = any(?::text[])', `{${v.status.filter((x: string) => STATUSES.includes(x)).join(',')}}`);
  if ('merge_suggested' in c.req.query()) add('s.merge_suggested = ?', boolParam(c.req.query('merge_suggested')));
  const own = salesId(c);
  if (own !== null) add(MINE, own);
  const rows = await db.query(`select s.*, ${SESSION_RELATIONS('s')} from schedule_sessions s where ${where.join(' and ')} order by s.start_at limit 1000`, params);
  return ok(c, rows.map((s) => present(onlyMine(s, own))));
});

// Counts for the Master Schedule status and activity panels. Same range and brand/handler filters as the list.
// Sales: their own sessions only, the same as the list.
sessionRoutes.get('/schedule-sessions/summary', gate, async (c) => {
  can(c, 'schedule_sessions.view');
  const { db } = c.get('deps');
  const user = c.get('user');
  const v = await validate(db, c.req.query(), {
    from: ['required', 'date'], to: ['required', 'date', 'after:from'], activity_type: ['nullable', `in:${TRACKED_TYPES.join(',')}`],
    brand_id: ['nullable', 'integer'], handler_id: ['nullable', 'integer'],
  });
  const params: unknown[] = [parseLocal(v.to), parseLocal(v.from)];
  const where = ['s.start_at < $1', 's.end_at > $2'];
  const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replaceAll('?', `$${params.length}`)); };
  // The same filters as the calendar feed, so the panels count exactly what the chart can show.
  const statuses = ([] as unknown[]).concat(c.req.queries('status[]') ?? c.req.queries('status') ?? []).map(String).filter((s) => STATUSES.includes(s));
  if (statuses.length) add('s.status = any(?::text[])', `{${statuses.join(',')}}`);
  if (boolParam(c.req.query('merge_suggested'))) where.push('s.merge_suggested');
  if (v.activity_type) add('s.activity_type = ?', v.activity_type);
  if (v.brand_id) add('s.brand_id = ?', v.brand_id);
  if (v.handler_id) add('s.handler_id = ?', v.handler_id);
  if (salesId(c) !== null) add(MINE, user.id);
  const rows = await db.query(
    `select s.status, s.activity_type, count(*)::int as sessions from schedule_sessions s where ${where.join(' and ')} group by s.status, s.activity_type`,
    params,
  );
  const status_counts: Record<string, number> = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const activity_counts: Record<string, number> = Object.fromEntries(TRACKED_TYPES.map((t) => [t, 0]));
  for (const r of rows) {
    status_counts[r.status] = (status_counts[r.status] ?? 0) + Number(r.sessions);
    // A merged session lives on in the one it joined: counted once.
    if (r.status !== 'merged') activity_counts[r.activity_type] = (activity_counts[r.activity_type] ?? 0) + Number(r.sessions);
  }
  // "New" is not about the days shown: every applicant set, moved or merged within two days.
  return ok(c, { status_counts, activity_counts, new_count: await recentCount(db, roleName(c) === 'sales' ? Number(user.id) : null) });
});

/** The window plus the Admin limits (capacity per session and sessions at the same time). */
const configJson = async (c: Context<AppEnv>) => {
  const limits = await loadScheduleLimits(c.get('deps').db);
  return {
    ...scheduleWindow.toArray(),
    limits, limit_defaults: SCHEDULE_LIMIT_DEFAULTS, limit_bounds: LIMIT_BOUNDS,
    capacity: { orientation: limits.orientation_capacity, training: limits.training_capacity },
    facility_limit: { orientation: limits.orientation_facility_limit, training: limits.training_facility_limit },
    editable: roleName(c) === 'admin',
  };
};

sessionRoutes.get('/schedule-sessions/config', gate, async (c) => {
  can(c, 'activities.schedule');
  return ok(c, await configJson(c));
});

sessionRoutes.put('/schedule-sessions/config', role('admin'), async (c) => {
  const { db } = c.get('deps');
  const bounds = ['required', 'integer', `min:${LIMIT_BOUNDS.min}`, `max:${LIMIT_BOUNDS.max}`];
  const v = await validate(db, await readInput(c), Object.fromEntries(LIMIT_KEYS.map((k) => [k, bounds])));
  const before = await loadScheduleLimits(db);
  const values = LIMIT_KEYS.map((k) => Number(v[k]));
  const [existing] = await db.query(`select id from schedule_settings order by id desc limit 1`);
  if (existing) {
    await db.query(`update schedule_settings set ${LIMIT_KEYS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by_user_id = $${LIMIT_KEYS.length + 2}, updated_at = now() where id = $1`,
      [existing.id, ...values, c.get('user').id]);
  } else {
    await db.query(`insert into schedule_settings (${LIMIT_KEYS.join(', ')}, updated_by_user_id) values (${LIMIT_KEYS.map((_k, i) => `$${i + 1}`).join(', ')}, $${LIMIT_KEYS.length + 1})`,
      [...values, c.get('user').id]);
  }
  const after = await loadScheduleLimits(db);
  await audit(c, db, 'settings.schedule_updated', null, { ...before }, { ...after });
  return ok(c, await configJson(c), 'Scheduling limits saved. They apply to new and edited schedules.');
});

const pickerRules = { applicant_id: ['required', 'integer', 'exists:applicants,id'], activity_type: ['required', `in:${TRACKED_TYPES.join(',')}`] };

/**
 * Calendar picker. Applicant-based (Schedule activity): the applicant's Sales user only.
 * Handler-based (Master Schedule's "Schedule a session"): pass `handler_id` instead of
 * `applicant_id` — both are optional so older callers keep working unchanged.
 */
sessionRoutes.get('/schedule-sessions/availability', gate, async (c) => {
  can(c, 'activities.schedule');
  const { db } = c.get('deps');
  const v = await validate(db, c.req.query(), {
    ...pickerRules, applicant_id: ['nullable', 'integer', 'exists:applicants,id'],
    handler_id: ['nullable', 'integer', 'exists:users,id'],
    month: ['required', /^\d{4}-(0[1-9]|1[0-2])$/], duration_minutes: ['nullable', 'integer', 'min:60', 'max:600'],
    ignore_session_id: ['nullable', 'integer'],
    // Adjust (Edit) ignores the session the activity already sits in, so its own day/hour is not shown as busy.
    ignore_activity_id: ['nullable', 'integer', 'min:1'],
  });
  const [applicant] = v.applicant_id ? await db.query(`select * from applicants where id = $1`, [v.applicant_id]) : [null];
  const handlerId = v.handler_id ? Number(v.handler_id) : null;
  let ignoreSessionId = v.ignore_session_id ? Number(v.ignore_session_id) : null;
  if (!ignoreSessionId && v.ignore_activity_id) {
    const [seat] = await db.query(`select session_id from schedule_session_participants where activity_schedule_id = $1 limit 1`, [Number(v.ignore_activity_id)]);
    ignoreSessionId = seat?.session_id ? Number(seat.session_id) : null;
  }
  const data = await availability(db, applicant ?? null, v.activity_type, v.month, v.duration_minutes ? Number(v.duration_minutes) : null, ignoreSessionId, handlerId);
  // The names in a day are for Admin and for the Sales user who runs those sessions.
  const user = c.get('user');
  if (!isAdmin(user) && data.handler?.id !== Number(user.id)) for (const day of data.days) for (const s of day.sessions) s.people = [];
  return ok(c, data);
});

/** Sessions panel: upcoming sessions of the activity by the applicant's Sales user, each joinable or with its reason. */
sessionRoutes.get('/schedule-sessions/joinable', gate, async (c) => {
  can(c, 'activities.schedule');
  const { db } = c.get('deps');
  const v = await validate(db, c.req.query(), pickerRules);
  const [applicant] = await db.query(`select * from applicants where id = $1`, [v.applicant_id]);
  return ok(c, await joinableSessions(db, applicant, v.activity_type, c.get('user')));
});

sessionRoutes.get('/schedule-sessions/handlers', gate, async (c) => {
  can(c, 'schedule_sessions.view');
  return ok(c, await c.get('deps').db.query(
    `select u.id, u.full_name, r.name as role from users u join roles r on r.id = u.role_id where u.account_status = 'active' and r.name in ('admin', 'sales') order by u.full_name`,
  ));
});

sessionRoutes.post('/schedule-sessions/evaluate', gate, async (c) => {
  can(c, 'schedule_sessions.schedule');
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), {
    ...sessionRules(), applicant_ids: ['nullable', 'array'], session_id: ['nullable', 'integer', 'exists:schedule_sessions,id'], set_again_session_id: ['nullable', 'integer', 'exists:schedule_sessions,id'],
  });
  await assertApplicantsExist(db, v.applicant_ids ?? []);
  if (v.set_again_session_id) {
    const applicantId = Number((v.applicant_ids ?? [])[0] ?? 0);
    return ok(c, await evaluate(db, { ...v, applicant_ids: [applicantId], detach: { session_id: v.set_again_session_id, applicant_id: applicantId } }, c.get('user')));
  }
  const existing = v.session_id ? await loadSession(db, v.session_id) : null;
  const ids = existing ? [...new Set([...existing.active_participants.map((p: Row) => p.applicant_id), ...(v.applicant_ids ?? [])])] : (v.applicant_ids ?? []);
  return ok(c, await evaluate(db, { ...v, applicant_ids: ids, ignore_session_ids: existing ? [existing.id] : [], check_applicant_gates: existing === null }, c.get('user')));
});

sessionRoutes.post('/schedule-sessions', gate, async (c) => {
  can(c, 'schedule_sessions.schedule');
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), {
    ...sessionRules(), applicant_ids: ['required', 'array', 'min:1'], remarks: ['nullable', 'string', 'max:2000'], meeting_link: ['nullable', 'string', 'max:500'],
    join_session_id: ['nullable', 'integer', 'exists:schedule_sessions,id'], agreed_via: ['nullable', 'string', 'max:40'], ...decisionRules(),
  });
  await assertApplicantsExist(db, v.applicant_ids);
  v.applicant_ids = v.applicant_ids.map(Number);
  await assertOwnApplicants(c, v.applicant_ids);
  v.agreed_via = agreedVia(v.agreed_via);
  const result = await service.createSession(db, v, c.get('user'));
  const waits = await tellAdminOf(c, result.session, v.applicant_ids);
  return ok(c, { session: present(result.session), joined_existing: result.joined }, waits ? 'Schedule sent to Admin for approval.' : result.joined ? 'Added to the existing session.' : 'Session scheduled.', 201);
});

sessionRoutes.get('/schedule-sessions/:session', gate, async (c) => {
  can(c, 'schedule_sessions.view');
  const { db } = c.get('deps');
  const session = await load(c);
  const participants = await db.query(
    `select p.*, (select jsonb_build_object('id', a.id, 'applicant_code', a.applicant_code, 'full_name', a.full_name, 'status', a.status, 'preferred_brand_id', a.preferred_brand_id) from applicants a where a.id = p.applicant_id) as applicant,
       (select u.full_name from users u where u.id = p.sales_completed_by) as sales_completed_by_name
     from schedule_session_participants p where p.session_id = $1 order by p.id`, [session.id],
  );
  const history = await db.query(`select h.*, (select u.full_name from users u where u.id = h.performed_by) as performed_by_name from schedule_session_history h where h.session_id = $1 order by h.id`, [session.id]);
  const own = salesId(c);
  const hidden = own === null ? new Set() : new Set((session.active_participants ?? []).filter((p: Row) => Number(p.applicant?.assigned_sales_user_id) !== own).map((p: Row) => Number(p.applicant_id)));
  return ok(c, present(onlyMine(session, own), {
    participants: participants.filter((p) => !hidden.has(Number(p.applicant_id))).map(participantJson),
    history: history.map((h) => ({ id: h.id, action: h.action, from_value: h.from_value, to_value: h.to_value, performed_by: h.performed_by, performed_by_name: h.performed_by_name, performed_by_role: h.performed_by_role, remarks: h.remarks, created_at: iso8601(h.created_at) })),
  }));
});

sessionRoutes.put('/schedule-sessions/:session', gate, async (c) => {
  can(c, 'schedule_sessions.schedule');
  const { db } = c.get('deps');
  const session = await load(c);
  await assertOwnApplicants(c, seatedIds(session));
  const v = await validate(db, await readInput(c), {
    brand_id: ['sometimes', 'nullable', 'integer', 'exists:brands,id'], start_at: ['sometimes', 'date'], end_at: ['sometimes', 'nullable', 'date'],
    handler_id: ['sometimes', 'nullable', 'integer', 'exists:users,id'], venue: ['sometimes', 'nullable', VENUES], meeting_link: ['sometimes', 'nullable', 'string', 'max:500'],
    max_capacity: ['sometimes', 'integer', 'min:1', 'max:500'], remarks: ['sometimes', 'nullable', 'string', 'max:2000'], agreed_via: ['nullable', 'string', 'max:40'], ...decisionRules(),
  });
  const sent = await moveBySales(c, session, v, () => service.updateSession(db, session, v, c.get('user')));
  if (sent) return sent;
  return ok(c, present(await service.updateSession(db, session, v, c.get('user'))), 'Session updated.');
});

sessionRoutes.post('/schedule-sessions/:session/evaluate-drag', gate, async (c) => {
  can(c, 'schedule_sessions.schedule');
  const { db } = c.get('deps');
  const session = await load(c);
  const v = await validate(db, await readInput(c), { from: ['required', 'date'], to: ['required', 'date', 'after:from'] });
  return ok(c, { source_session_id: session.id, can_merge: isAdmin(c.get('user')), targets: await evaluateDrag(db, session, parseLocal(v.from), parseLocal(v.to), c.get('user')) });
});

sessionRoutes.post('/schedule-sessions/:session/move', gate, async (c) => {
  can(c, 'schedule_sessions.schedule');
  const { db } = c.get('deps');
  const session = await load(c);
  await assertOwnApplicants(c, seatedIds(session));
  const v = await validate(db, await readInput(c), { start_at: ['required', 'date'], end_at: ['nullable', 'date', 'after:start_at'], agreed_via: ['nullable', 'string', 'max:40'], ...decisionRules() });
  const sent = await moveBySales(c, session, v, () => service.moveSession(db, session, v, c.get('user')));
  if (sent) return sent;
  return ok(c, present(await service.moveSession(db, session, v, c.get('user'))), 'Session rescheduled.');
});

sessionRoutes.post('/schedule-sessions/:session/confirm', gate, async (c) => {
  can(c, 'schedule_sessions.confirm');
  const { db } = c.get('deps');
  const before = await load(c);
  const waiting = await db.query(`select s.* from activity_schedules s join schedule_session_participants p on p.activity_schedule_id = s.id where p.session_id = $1 and s.approval_status = 'pending_admin'`, [before.id]);
  const session = await service.confirmSession(db, before, c.get('user'));
  for (const row of waiting) await tellSales(db, row, true, 'the schedule is official. The applicant is told by email.', c.get('user'));
  return ok(c, present(session), 'Session approved.');
});

sessionRoutes.post('/schedule-sessions/:session/cancel', gate, async (c) => {
  can(c, 'schedule_sessions.cancel');
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), { remarks: ['nullable', 'string', 'max:2000'] });
  const session = await load(c);
  await assertOwnApplicants(c, seatedIds(session));
  return ok(c, present(await service.cancelSession(db, session, c.get('user'), v.remarks ?? null)), 'Session cancelled.');
});

sessionRoutes.post('/schedule-sessions/:session/merge', gate, async (c) => {
  can(c, 'schedule_sessions.merge');
  const { db } = c.get('deps');
  const source = await load(c);
  const v = await validate(db, await readInput(c), { target_session_id: ['required', 'integer', 'exists:schedule_sessions,id'], applicant_ids: ['nullable', 'array'] });
  const applicantIds = Array.isArray(v.applicant_ids) ? v.applicant_ids.map(Number).filter(Number.isInteger) : null;
  return ok(c, present(await service.mergeSessions(db, source.id, v.target_session_id, c.get('user'), applicantIds)), 'Sessions merged.');
});

sessionRoutes.post('/schedule-sessions/:session/participants', gate, async (c) => {
  can(c, 'schedule_sessions.schedule');
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), { applicant_id: ['required', 'integer', 'exists:applicants,id'], agreed_via: ['nullable', 'string', 'max:40'] });
  const before = await load(c);
  await assertOwnApplicants(c, [v.applicant_id]);
  const session = await service.addParticipant(db, before, v.applicant_id, c.get('user'), agreedVia(v.agreed_via));
  const [applicant] = await db.query(`select id, applicant_code, full_name from applicants where id = $1`, [v.applicant_id]);
  await audit(c, db, 'schedule_session.participant_added', { type: 'App\\Models\\ScheduleSession', id: session.id }, { status: before.status }, { status: session.status, applicant_id: Number(v.applicant_id) });
  const waits = await tellAdminOf(c, session, [v.applicant_id]);
  return ok(c, present(session), waits ? `${applicant.full_name} was added and waits for Admin approval.` : 'Participant added.');
});

sessionRoutes.delete('/schedule-sessions/:session/participants/:applicant', gate, async (c) => {
  can(c, 'schedule_sessions.remove_participant');
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), { remarks: ['nullable', 'string', 'max:2000'] });
  await assertOwnApplicants(c, [routeId(c, 'applicant')]);
  const result = await service.removeParticipant(db, await load(c), routeId(c, 'applicant'), c.get('user'), v.remarks ?? null);
  return ok(c, { session: present(result.session), empty_session: result.empty_session }, 'Participant removed.');
});

sessionRoutes.post('/schedule-sessions/:session/participants/:applicant/set-again', gate, async (c) => {
  can(c, 'schedule_sessions.schedule');
  const { db } = c.get('deps');
  const v = await validate(db, await readInput(c), {
    start_at: ['required', 'date'], end_at: ['nullable', 'date', 'after:start_at'], handler_id: ['sometimes', 'nullable', 'integer', 'exists:users,id'], venue: ['sometimes', 'nullable', VENUES],
    remarks: ['nullable', 'string', 'max:2000'], agreed_via: ['nullable', 'string', 'max:40'], ...decisionRules(),
  });
  await assertOwnApplicants(c, [routeId(c, 'applicant')]);
  const seated = await load(c);
  const sent = await moveBySales(c, seated, v, () => service.setAgain(db, seated, routeId(c, 'applicant'), v, c.get('user')).then((r) => r.session), routeId(c, 'applicant'));
  if (sent) return sent;
  const result = await service.setAgain(db, seated, routeId(c, 'applicant'), v, c.get('user'));
  return ok(c, { session: present(result.session), previous_session: present(result.previous_session), empty_session: result.empty_session }, 'Applicant rescheduled.');
});
