// Activities and the Master Schedule, including both directions of the sync.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, SALES, setup } from '../support/harness.ts';
import { createStaff } from '../support/accounts.ts';
import { orientationForm, viewAll } from '../support/orientation.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [brandA, brandB] = await q(`select id from brands order by id limit 2`);
const [adminUser] = await q(`select id from users where email = $1`, [ADMIN]);
const [salesUser] = await q(`select id from users where email = $1`, [SALES]);

/** A weekday at the given Manila time, safely in the future. */
function slot(days: number, hour: string): string {
  // The N-th weekday from today, so two different offsets never land on the same day
  // (adding days and then skipping a weekend could map +11 and +12 to the same Monday).
  const d = new Date();
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) left -= 1;
  }
  return `${d.toISOString().slice(0, 10)}T${hour}:00+08:00`;
}
const DAY1 = (h: string) => slot(10, h);

let counter = 0;
async function schedulable(brandId = brandA.id) {
  counter += 1;
  // Assigned to the seeded Sales user: only the assigned Sales user may complete activities.
  const [a] = await q(
    `insert into applicants (full_name, status, preferred_brand_id, application_date, assigned_sales_user_id) values ($1, 'scheduled', $2, '2026-01-01', $3) returning id`,
    [`Person ${counter}`, brandId, salesUser.id],
  );
  return a.id as number;
}
/** An Orientation/Tasting Complete form: attended, actual time one hour ago, notes, the files and the brand. */
const completion = (overrides: Record<string, string> = {}) => orientationForm({ brandId: brandA.id, overrides });
const session = (applicantIds: number[], start: string, extra: any = {}) => ({
  activity_type: 'orientation', start_at: start, end_at: start.replace(/T(\d{2})/, (_m, h) => `T${String(Number(h) + 1).padStart(2, '0')}`), applicant_ids: applicantIds, ...extra,
});

test('config and handlers', async () => {
  const config = await call('GET', '/schedule-sessions/config', { token: admin });
  assert.equal(config.json.data.opens_at, '09:00');
  assert.equal(config.json.data.days_label, 'Monday to Friday');
  assert.equal((await call('GET', '/schedule-sessions/handlers', { token: sales })).json.data.length >= 2, true);
  assert.equal((await call('GET', '/schedule-sessions/handlers', { token: await login('logistics@franchisetitan.local') })).status, 403);
});

test('window rules: grid, working hours, weekends and the past', async () => {
  const id = await schedulable();
  const blocked = async (start: string, end: string) => (await call('POST', '/schedule-sessions/evaluate', { token: admin, body: { activity_type: 'orientation', start_at: start, end_at: end, applicant_ids: [id] } })).json.data;
  assert.match((await blocked(DAY1('09:15'), DAY1('10:15'))).reasons.join(), /on the hour or on the half hour/);
  assert.match((await blocked(DAY1('17:30'), DAY1('18:30'))).reasons.join(), /No whole-hour duration/);
  assert.match((await blocked(DAY1('07:00'), DAY1('08:00'))).reasons.join(), /must start between/);
  assert.match((await blocked('2020-01-06T09:00:00+08:00', '2020-01-06T10:00:00+08:00')).reasons.join(), /in the past/);
  assert.match((await blocked(DAY1('09:00'), DAY1('10:30'))).reasons.join(), /whole number of hours/);
  assert.equal((await blocked(DAY1('09:00'), DAY1('10:00'))).status, 'ok');
});

test('Admin session is confirmed, mirrored to activity_schedules and logged', async () => {
  const id = await schedulable();
  const created = await call('POST', '/schedule-sessions', { token: admin, body: session([id], slot(11, '09:00'), { handler_id: salesUser.id }) });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const s = created.json.data.session;
  assert.equal(s.status, 'confirmed');
  assert.equal(s.occupancy, '1/5');
  assert.match(s.start_at, /\+08:00$/);
  const [mirror] = await q(`select * from activity_schedules where applicant_id = $1`, [id]);
  assert.equal(mirror.session_key, `session-${s.id}`);
  assert.equal(mirror.live_key, `${id}:orientation`);
  const detail = await call('GET', `/schedule-sessions/${s.id}`, { token: admin });
  assert.equal(detail.json.data.history[0].action, 'created');
  assert.equal(detail.json.data.history[0].performed_by_name, 'System Administrator');
  assert.equal((await q(`select count(*)::int c from applicant_stage_histories where applicant_id = $1 and event = 'scheduled'`, [id]))[0].c, 1);
  const listed = await call('GET', `/schedule-sessions?from=${encodeURIComponent(slot(11, '00:00'))}&to=${encodeURIComponent(slot(12, '00:00'))}`, { token: admin });
  assert.ok(listed.json.data.some((x: any) => x.id === s.id));
  const shown = await call('GET', `/applicants/${id}`, { token: admin });
  assert.equal(shown.json.data.schedule_sessions[0].id, s.id);
  assert.equal(shown.json.data.activity_state.orientation.state, 'scheduled');
});

test('H1 applicant twice and H2 the same Sales user needs a 1-hour gap, with suggested times', async () => {
  const a = await schedulable();
  const b = await schedulable();
  const start = slot(12, '10:00');
  await call('POST', '/schedule-sessions', { token: admin, body: session([a], start, { handler_id: salesUser.id, venue: 'Main Office (In-person)' }) });
  const same = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session([b], start, { handler_id: salesUser.id }) });
  assert.equal(same.json.data.status, 'blocked', 'the same Sales user never has two overlapping sessions');
  assert.match(same.json.data.reasons.join(), /already has Orientation\/Tasting 10:00–11:00 AM on [A-Z][a-z]{2} \d{1,2}\. Next free start: 12:00 PM \(1-hour gap\)\./);
  assert.equal(same.json.data.merge_targets.length, 1, 'the overlapping session is offered to join instead');
  assert.equal(same.json.data.separate_allowed, false, 'the same Sales user cannot run a separate session at the same time');
  assert.equal(same.json.data.suggested_times.length, 3);

  const refused = await call('POST', '/schedule-sessions', { token: admin, body: session([b], start, { handler_id: salesUser.id, create_separate: true }) });
  assert.equal(refused.status, 422);
  assert.ok(refused.json.evaluation, 'the refusal carries the evaluation');
  assert.match(JSON.stringify(refused.json.errors), /Next free start: 12:00 PM/);

  // Right after the session (gap 0 min): a hard block that names the next free start, even for Admin.
  const near = session([b], slot(12, '11:00'), { handler_id: salesUser.id });
  const nearEval = (await call('POST', '/schedule-sessions/evaluate', { token: admin, body: near })).json.data;
  assert.equal(nearEval.status, 'blocked');
  assert.match(nearEval.reasons.join(), /Next free start: 12:00 PM \(1-hour gap\)/);
  assert.equal((await call('POST', '/schedule-sessions', { token: admin, body: { ...near, override_remarks: 'Handler agreed' } })).status, 422, 'the buffer cannot be overridden');
  // One hour after the end is allowed.
  const later = await call('POST', '/schedule-sessions', { token: admin, body: session([b], slot(12, '12:00'), { handler_id: salesUser.id }) });
  assert.equal(later.status, 201, JSON.stringify(later.json));
});

test('H7 the handler is the assigned Sales user; different Sales users may overlap for Orientation/Tasting only', async () => {
  const other = await createStaff(call, admin, { full_name: 'Schedule Sales Two', email: 'schedule.sales2@example.test', phone: '09179990017', role: 'sales' });
  const [otherUser] = await q(`select id from users where email = 'schedule.sales2@example.test'`);
  const mine = await schedulable();
  const theirs = await schedulable();
  await q(`update applicants set assigned_sales_user_id = $1 where id = $2`, [otherUser.id, theirs]);
  const start = slot(17, '10:00');

  const mixed = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session([mine, theirs], start, { handler_id: salesUser.id }) });
  assert.match(mixed.json.data.reasons.join(), /assigned to another Sales user.*reassign the applicant first/);
  const unassigned = await schedulable();
  await q(`update applicants set assigned_sales_user_id = null where id = $1`, [unassigned]);
  assert.match((await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session([unassigned], start, { handler_id: salesUser.id }) })).json.data.reasons.join(), /no assigned Sales user/);

  const first = await call('POST', '/schedule-sessions', { token: admin, body: session([mine], start, { handler_id: salesUser.id }) });
  assert.equal(first.status, 201, JSON.stringify(first.json));
  const parallel = await call('POST', '/schedule-sessions', { token: other, body: { agreed_via: 'Call', ...session([theirs], start, { handler_id: otherUser.id }) } });
  assert.equal(parallel.status, 201, `another Sales user may run Orientation/Tasting at the same time: ${JSON.stringify(parallel.json)}`);
  const cross = await call('POST', `/schedule-sessions/${parallel.json.data.session.id}/merge`, { token: admin, body: { target_session_id: first.json.data.session.id } });
  assert.equal(cross.status, 422);
  assert.match(JSON.stringify(cross.json), /Different Sales users/);

  // Activities API: the handler defaults to the assigned Sales user; another handler is refused.
  const viaActivity = await schedulable();
  const wrongHandler = await call('POST', '/activities', { token: admin, body: { applicant_id: viaActivity, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: slot(18, '09:00'), duration_minutes: 60, venue: 'Main Office (In-person)', assigned_to_user_id: otherUser.id } });
  assert.equal(wrongHandler.status, 422);
  assert.match(JSON.stringify(wrongHandler.json), /assigned to another Sales user/);
  const defaulted = await call('POST', '/activities', { token: admin, body: { applicant_id: viaActivity, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: slot(18, '09:00'), duration_minutes: 60, venue: 'Main Office (In-person)' } });
  assert.equal(defaulted.status, 201, JSON.stringify(defaulted.json));
  assert.equal(Number(defaulted.json.data.assigned_to_user_id), salesUser.id);
});

test('H6 brand match and H5 capacity (Orientation/Tasting 5)', async () => {
  const a = await schedulable(brandA.id);
  const start = slot(13, '09:00');
  const wrong = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session([a], start, { activity_type: 'training', brand_id: brandB.id, handler_id: salesUser.id }) });
  assert.match(wrong.json.data.reasons.join(), /This Training session is for [^;]+; the applicant selected [^.]+\./);
  const none = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session([a], start, { activity_type: 'training', handler_id: salesUser.id }) });
  assert.match(none.json.data.reasons.join(), /Brand is required/);
  const cap = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session([a, await schedulable()], start, { max_capacity: 1, handler_id: salesUser.id }) });
  assert.match(cap.json.data.reasons.join(), /Orientation\/Tasting takes 1 applicant per session \(2 selected\)/);
  const six = [a];
  for (let i = 0; i < 5; i += 1) six.push(await schedulable());
  const tooMany = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session(six, start, { max_capacity: 30, handler_id: salesUser.id }) });
  assert.match(tooMany.json.data.reasons.join(), /Orientation\/Tasting takes 5 applicants per session \(6 selected\)/, 'a larger requested capacity is capped at 5');
  const five = await call('POST', '/schedule-sessions', { token: admin, body: session(six.slice(0, 5), start, { handler_id: salesUser.id }) });
  assert.equal(five.status, 201, JSON.stringify(five.json));
  assert.equal(five.json.data.session.occupancy, '5/5 · Full');
  assert.equal(five.json.data.session.is_full, true);
  const sixth = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: session([six[5]], start, { handler_id: salesUser.id }) });
  assert.notEqual(sixth.json.data.status, 'mergeable', 'a full session takes no one');
});

test('Sales sessions wait for Admin; merge, confirm, cancel and Set Again', async () => {
  const a = await schedulable();
  const b = await schedulable();
  const start = slot(14, '09:00');
  const first = (await call('POST', '/schedule-sessions', { token: admin, body: session([a], start, { handler_id: salesUser.id, venue: 'Main Office (In-person)' }) })).json.data.session;
  const pending = await call('POST', '/schedule-sessions', { token: sales, body: { agreed_via: 'Messenger', ...session([b], slot(14, '11:00'), { handler_id: salesUser.id, venue: 'Main Office (In-person)' }) } });
  assert.equal(pending.status, 201, JSON.stringify(pending.json));
  const second = pending.json.data.session;
  assert.equal(second.status, 'pending', 'Admin approves what Sales sets');
  assert.equal((await q(`select approval_status from activity_schedules where applicant_id = $1`, [b]))[0].approval_status, 'pending_admin');

  assert.equal((await call('POST', `/schedule-sessions/${second.id}/merge`, { token: sales, body: { target_session_id: first.id } })).status, 403);
  const drag = await call('POST', `/schedule-sessions/${second.id}/evaluate-drag`, { token: admin, body: { from: slot(14, '00:00'), to: slot(14, '23:00') } });
  assert.equal(drag.json.data.targets.find((t: any) => t.session_id === first.id).status, 'mergeable');
  const merged = await call('POST', `/schedule-sessions/${second.id}/merge`, { token: admin, body: { target_session_id: first.id } });
  assert.equal(merged.status, 200, JSON.stringify(merged.json));
  assert.equal(merged.json.data.active_participants.length, 2);
  assert.equal((await q(`select status from schedule_sessions where id = $1`, [second.id]))[0].status, 'merged');
  const [moved] = await q(`select session_key, approval_status from activity_schedules where applicant_id = $1`, [b]);
  assert.equal(moved.session_key, `session-${first.id}`, 'the mirror follows the seat');
  assert.equal(moved.approval_status, 'pending_admin', 'a merge is not an approval');
  assert.equal((await call('POST', `/schedule-sessions/${first.id}/confirm`, { token: sales })).status, 403);
  assert.equal((await call('POST', `/schedule-sessions/${first.id}/confirm`, { token: admin })).json.data.status, 'confirmed');
  assert.equal((await q(`select approval_status from activity_schedules where applicant_id = $1`, [b]))[0].approval_status, 'immediate');

  // Set Again moves only this applicant, the rest of the group is untouched.
  const again = await call('POST', `/schedule-sessions/${first.id}/participants/${b}/set-again`, { token: admin, body: { start_at: slot(14, '14:00'), end_at: slot(14, '15:00') } });
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.equal(again.json.data.previous_session.active_participants.length, 1);
  assert.equal(again.json.data.session.active_participants[0].applicant_id, b);

  // Removing the last person asks about the session, it never cancels on its own.
  const removed = await call('DELETE', `/schedule-sessions/${first.id}/participants/${a}`, { token: admin, body: {} });
  assert.equal(removed.json.data.empty_session, true);
  assert.equal(removed.json.data.session.status, 'confirmed');
  assert.equal((await q(`select status from activity_schedules where applicant_id = $1`, [a]))[0].status, 'cancelled');

  const moving = await call('POST', `/schedule-sessions/${again.json.data.session.id}/move`, { token: admin, body: { start_at: slot(14, '15:00') } });
  assert.equal(moving.status, 200, JSON.stringify(moving.json));
  const [stage] = await q(`select status from applicants where id = $1`, [b]);
  assert.equal(stage.status, 'scheduled', 'a move never changes the stage');
  const cancelled = await call('POST', `/schedule-sessions/${again.json.data.session.id}/cancel`, { token: admin, body: {} });
  assert.equal(cancelled.json.data.status, 'cancelled');
  assert.equal((await q(`select live_key from activity_schedules where applicant_id = $1`, [b]))[0].live_key, null, 'a cancelled row gives up its slot');
});

test('Activities API: a Sales booking waits for Admin, the Complete and Attended halves, and order', async () => {
  const id = await schedulable();
  const body = (hour: string, days = 15) => ({ applicant_id: id, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: slot(days, hour), duration_minutes: 60, venue: 'Main Office (In-person)' });
  assert.match((await call('POST', '/activities', { token: sales, body: { ...body('09:00'), agreed_via: 'Pigeon' } })).json.errors.agreed_via[0], /listed ways/);
  const created = await call('POST', '/activities', { token: sales, body: body('09:00') }); // how it was agreed is optional
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const activity = created.json.data;
  assert.equal(activity.approval_status, 'pending_admin');
  assert.equal(activity.applicant.id, id);
  assert.equal((await q(`select count(*)::int c from schedule_session_participants where activity_schedule_id = $1`, [activity.id]))[0].c, 1, 'an activity write becomes a session seat');

  const second = await call('POST', '/activities', { token: sales, body: { ...body('13:00'), title: 'Again', agreed_via: 'Viber' } });
  assert.match(second.json.errors.activity_type[0], /already has a confirmed record/);
  const skip = await call('POST', '/activities', { token: admin, body: { ...body('13:00'), activity_type: 'training', title: 'Training' } });
  assert.match(skip.json.errors.activity_type[0], /comes after Orientation\/Tasting/);

  assert.equal((await call('POST', `/activities/${activity.id}/approve`, { token: sales })).status, 403);

  // Not approved yet: Sales moves its own booking, which still waits. Then Admin approves it.
  const adjust = await call('PUT', `/activities/${activity.id}`, { token: sales, body: { starts_at: slot(15, '11:00'), duration_minutes: 60, agreed_via: 'Viber' } });
  assert.equal(adjust.status, 200, JSON.stringify(adjust.json));
  assert.equal(adjust.json.data.approval_status, 'pending_admin');
  assert.equal((await call('POST', `/activities/${activity.id}/approve`, { token: admin })).json.data.approval_status, 'immediate');
  assert.equal(new Date(adjust.json.data.starts_at).getTime(), new Date(slot(15, '11:00')).getTime());

  // An unassigned applicant blocks every Sales action until Admin assigns a Sales user.
  await q(`update applicants set assigned_sales_user_id = null where id = $1`, [id]);
  const unassigned = await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: completion() });
  assert.equal(unassigned.status, 403);
  assert.equal(unassigned.json.message, 'Admin must assign a Sales user first.');
  await q(`update applicants set assigned_sales_user_id = $1 where id = $2`, [salesUser.id, id]);

  // Complete is refused before the exact start time — confirm_early no longer exists.
  const early = await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: completion() });
  assert.equal(early.status, 422);
  assert.match(early.json.errors.complete[0], /^Available on [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} (AM|PM)\.$/);
  const forced = completion();
  forced.set('confirm_early', 'true');
  assert.match((await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: forced })).json.errors.complete[0], /^Available on/, 'the old early path is gone');

  // The scheduled start passes (simulated by moving the row into the past).
  await q(`update activity_schedules set starts_at = now() - interval '90 minutes', ends_at = now() - interval '30 minutes' where id = $1`, [activity.id]);
  const form = (o: any = {}) => orientationForm({ brandId: brandA.id, ...o });
  assert.ok((await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: form({ attendance: 0 }) })).json.errors.attendance, 'attendance proof required');
  assert.ok((await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: form({ brandDocs: 0 }) })).json.errors.brand_document, 'brand document required');
  assert.ok((await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: form({ brandId: null }) })).json.errors.selected_brand_id, 'selected brand required');

  assert.ok((await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: completion({ result_notes: 'short' }) })).json.errors.result_notes, 'notes of 10+ characters');
  assert.ok((await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: completion({ actual_started_at: new Date(Date.now() - 5 * 3600_000).toISOString() }) })).json.errors.actual_started_at, 'not before the scheduled start');
  assert.ok((await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: completion({ actual_started_at: new Date(Date.now() + 3600_000).toISOString() }) })).json.errors.actual_started_at, 'not in the future');
  const done = await call('POST', `/activities/${activity.id}/complete`, { token: sales, form: completion() });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.data.status, 'completed');
  assert.equal(done.json.data.review_status, 'submitted');
  assert.equal(done.json.data.proof_documents.length, 2);
  assert.equal((await q(`select attendance_status from schedule_session_participants where activity_schedule_id = $1`, [activity.id]))[0].attendance_status, 'completed');
  assert.equal((await call('GET', '/applicants', { token: admin })).json.data.find((a: any) => a.id === id).has_activity_update, true, 'blue dot for Admin');

  assert.match((await call('PATCH', `/applicants/${id}/milestones`, { token: admin, body: { milestones: { orientation_attended: true } } })).json.errors.milestones[0], /verified from its review card/);
  await viewAll(call, admin, activity.id, done.json.data.proof_documents);
  assert.equal((await call('POST', `/activities/${activity.id}/attended`, { token: admin })).status, 200);
  assert.equal((await call('GET', `/applicants/${id}`, { token: admin })).json.data.activity_state.orientation.done, true);
  assert.equal((await q(`select attendance_status from schedule_session_participants where activity_schedule_id = $1`, [activity.id]))[0].attendance_status, 'attended', 'Attended reaches the Master Schedule');

  // Now Set Again targets the next step, never the same one.
  const next = await call('POST', `/applicants/${id}/activities/set-again`, { token: admin, body: { starts_at: slot(16, '09:00'), duration_minutes: 60 } });
  assert.equal(next.status, 201, JSON.stringify(next.json));
  assert.equal(next.json.data.activity_type, 'training');
  const groupedDone = await call('DELETE', `/activities/${next.json.data.id}`, { token: admin });
  assert.equal(groupedDone.status, 200);
  assert.equal((await q(`select status from activity_schedules where id = $1`, [next.json.data.id]))[0].status, 'cancelled');
  const preview = await call('GET', `/activities/session-preview?activity_type=orientation&starts_at=${encodeURIComponent(slot(15, '09:00'))}`, { token: admin });
  assert.equal(preview.json.data.capacity, 5);
});

test('summary: counts by status and activity for a range; Sales sees only its own sessions', async () => {
  const other = await createStaff(call, admin, { full_name: 'Summary Sales Two', email: 'summary.sales2@example.test', phone: '09179990018', role: 'sales' });
  const [otherUser] = await q(`select id from users where email = 'summary.sales2@example.test'`);
  const mine = await schedulable();
  const theirs = await schedulable();
  await q(`update applicants set assigned_sales_user_id = $1 where id = $2`, [otherUser.id, theirs]);
  const start = slot(21, '13:00');
  const own = await call('POST', '/schedule-sessions', { token: admin, body: session([mine], start, { handler_id: salesUser.id }) });
  assert.equal(own.status, 201, JSON.stringify(own.json));
  const foreign = await call('POST', '/schedule-sessions', { token: other, body: { agreed_via: 'Call', ...session([theirs], start, { handler_id: otherUser.id }) } });
  assert.equal(foreign.status, 201, JSON.stringify(foreign.json));

  const day = start.slice(0, 10);
  const range = `from=${day}T00:00:00%2B08:00&to=${day}T23:59:00%2B08:00`;
  const all = await call('GET', `/schedule-sessions/summary?${range}`, { token: admin });
  assert.equal(all.status, 200, JSON.stringify(all.json));
  assert.ok(all.json.data.status_counts.confirmed >= 1, 'Admin session is confirmed');
  assert.ok(all.json.data.status_counts.pending >= 1, 'the session of the other Sales user waits for Admin');
  assert.equal(all.json.data.activity_counts.orientation >= 2, true);
  assert.equal(all.json.data.status_counts.rescheduled !== undefined && all.json.data.status_counts.merged !== undefined, true, 'every stored status is listed, even at zero');

  const mineOnly = await call('GET', `/schedule-sessions/summary?${range}`, { token: sales });
  assert.equal(mineOnly.status, 200, JSON.stringify(mineOnly.json));
  const total = (counts: Record<string, number>) => Object.values(counts).reduce((n, x) => n + x, 0);
  assert.equal(total(mineOnly.json.data.status_counts) < total(all.json.data.status_counts), true, 'Sales does not count the other Sales user');
  const brandFilter = await call('GET', `/schedule-sessions/summary?${range}&activity_type=training`, { token: admin });
  assert.equal(brandFilter.json.data.activity_counts.orientation, 0, 'activity filter applies');
  assert.equal((await call('GET', `/schedule-sessions/summary?from=${day}T00:00:00%2B08:00`, { token: admin })).status, 422, 'the range needs both ends');
});

test('a group too big for the open seats may move in part: only the chosen applicants have to fit', async () => {
  const people = []; for (let i = 0; i < 7; i += 1) people.push(await schedulable());
  const make = async (ids: any[], day: number) => (await call('POST', '/schedule-sessions', { token: admin, body: session(ids, slot(day, '09:00'), { handler_id: salesUser.id, venue: 'Main Office (In-person)' }) })).json.data.session;
  const source = await make(people.slice(0, 4), 19);
  const target = await make(people.slice(4), 20); // 3 of 5 seats taken
  const drag = await call('POST', `/schedule-sessions/${source.id}/evaluate-drag`, { token: admin, body: { from: slot(20, '00:00'), to: slot(20, '23:00') } });
  const row = drag.json.data.targets.find((t: any) => t.session_id === target.id);
  assert.equal(row.status, 'blocked', 'the whole group does not fit (the calendar drag stays refused)');
  assert.equal(row.partial.seats, 2);
  assert.equal(row.partial.applicant_ids.length, 4);
  const merge = (ids: any[]) => call('POST', `/schedule-sessions/${source.id}/merge`, { token: admin, body: { target_session_id: target.id, applicant_ids: ids } });
  assert.equal((await merge(people.slice(0, 3))).status, 422, 'three do not fit');
  const done = await merge(people.slice(0, 2));
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.data.active_participants.length, 5);
  const left = await call('GET', `/schedule-sessions/${source.id}`, { token: admin });
  assert.equal(left.json.data.active_participants.length, 2, 'the others stay');
  assert.equal(left.json.data.status, 'confirmed');
});
