// Cancel a schedule (one applicant), and what stays in the Activities list until it is removed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, SALES, setup } from '../support/harness.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [salesUser] = await q(`select id from users where email = $1`, [SALES]);
const [brand] = await q(`select id from brands order by id limit 1`);
const day = (ahead: number) => { const d = new Date(Date.now() + 8 * 3600_000); for (let n = 0; n < ahead;) { d.setUTCDate(d.getUTCDate() + 1); if (![0, 6].includes(d.getUTCDay())) n += 1; } return d.toISOString().slice(0, 10); };
let n = 0;
const person = async () => {
  n += 1;
  const [a] = await q(`insert into applicants (full_name, email, phone, applicant_code, status, stage, stage_entered_at, preferred_brand_id, application_date, assigned_sales_user_id)
    values ($1, $2, '09171234567', $3, 'scheduled', 'orientation', now(), $4, current_date, $5) returning id`, [`Cancel No${n}`, `cancel${n}@mail.example.ph`, `APL-CX-${n}`, brand.id, salesUser.id]);
  return Number(a.id);
};
const book = async (id: number, d: string, token = admin) => {
  const r = await call('POST', '/activities', { token, body: { applicant_id: id, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: `${d}T09:00`, duration_minutes: 120, agreed_via: 'Call' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return Number(r.json.data.id);
};
const row = async (id: number, token = sales) => (await call('GET', '/pipeline/sessions', { token })).json.data.rows.find((r: any) => r.id === id);
const ask = (id: number, reason?: string, token = sales) => call('POST', `/activities/${id}/cancel`, { token, body: { reason } });
/** Cancelled for good: what Sales asks, Admin approves. */
const cancel = async (id: number, reason?: string, token = sales) => {
  const asked = await ask(id, reason, token);
  return asked.status === 200 && token === sales ? call('POST', `/activities/${id}/approve`, { token: admin }) : asked;
};
const remove = (id: number, token = sales) => call('POST', `/activities/${id}/remove`, { token });

test('cancel: needs a reason, frees only that seat, stays listed as Cancelled, emails the applicant and tells Admin', async () => {
  const [a, b] = [await person(), await person()];
  const first = await book(a, day(20));
  const second = await book(b, day(20));
  const [{ session_id: before }] = await q(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [first]);
  assert.equal((await cancel(first)).status, 422);
  assert.equal((await remove(first)).status, 422, 'an ongoing schedule is cancelled first');
  const done = await cancel(first, 'The applicant is out of town');
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const r = await row(first);
  assert.deepEqual([r.live_status, r.cancel_reason, Boolean(r.cancelled_by)], ['Cancelled', 'The applicant is out of town', true]);
  assert.equal((await row(second)).live_status, 'Scheduled', 'the other applicant keeps the schedule');
  assert.equal((await q(`select attendance_status from schedule_session_participants where session_id = $1 and applicant_id = $2`, [before, a]))[0].attendance_status, 'cancelled');
  assert.equal((await q(`select count(*)::int as n from outbound_emails where to_email = 'cancel1@mail.example.ph' and kind = 'schedule_cancelled'`))[0].n, 1);
  const roles = await q(`select distinct r.name from system_notifications x join users u on u.id = x.user_id join roles r on r.id = u.role_id where x.type = 'schedule_cancelled' and (x.data->>'applicant_id')::bigint = $1 order by 1`, [a]);
  assert.deepEqual(roles.map((x) => x.name), ['admin', 'sales']);
  assert.equal((await row(first)).news, 'cancelled', 'news for Sales: Admin answered');
  assert.equal((await cancel(first, 'Once more please')).status, 422);

  assert.equal((await remove(first)).status, 200);
  assert.deepEqual([await row(first), await row(first, admin)], [undefined, undefined]);
  assert.equal((await q(`select status from activity_schedules where id = $1`, [first]))[0].status, 'cancelled', 'the record stays');
  assert.equal(await row(await book(a, day(21))).then((x) => x.live_status), 'Scheduled', 'and the applicant can be booked again');
});

test('a cancelled or missed schedule leaves the list by itself once another one is set', async () => {
  const a = await person();
  const old = await book(a, day(24));
  await cancel(old, 'Office is closed that day');
  assert.equal((await row(old)).live_status, 'Cancelled');
  const next = await book(a, day(25));
  assert.equal(await row(old), undefined);
  await q(`update activity_schedules set status = 'no_show', starts_at = now() - interval '1 day', ends_at = now() - interval '22 hours', no_show_reason = 'No answer' where id = $1`, [next]);
  assert.equal((await row(next)).live_status, 'Did Not Attend');
  assert.equal((await remove(next)).status, 200);
  assert.equal(await row(next), undefined);
  assert.equal((await q(`select status from activity_schedules where id = $1`, [next]))[0].status, 'no_show', 'still counted as missed');
});

test('only Admin and the assigned Sales user; after the start too, until it is Log overdue', async () => {
  const other = await person();
  const theirs = await book(other, day(27));
  await q(`update applicants set assigned_sales_user_id = null where id = $1`, [other]);
  assert.equal((await cancel(theirs, 'Not my applicant')).status, 403);
  assert.equal((await cancel(theirs, 'Asked by phone', admin)).status, 200);
  assert.equal((await remove(theirs)).status, 403);
  const a = await person();
  const act = await book(a, day(28));
  await q(`update activity_schedules set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour' where id = $1`, [act]);
  assert.equal((await cancel(act, 'The office closed early')).status, 200);
  assert.equal((await row(act)).live_status, 'Cancelled');
  const done = await person();
  const ended = await book(done, day(31));
  await q(`update activity_schedules set starts_at = now() - interval '2 hours', ends_at = now() - interval '5 minutes' where id = $1`, [ended]);
  assert.match(JSON.stringify((await cancel(ended, 'Nobody came today')).json), /Log the attendance/);
  assert.equal((await cancel(ended, 'The office closed early', admin)).status, 200, 'Admin still can');
  const b = await person();
  const old = await book(b, day(29));
  await q(`update activity_schedules set starts_at = now() - interval '10 days', ends_at = now() - interval '10 days' + interval '2 hours' where id = $1`, [old]);
  assert.match(JSON.stringify((await cancel(old, 'Too late already')).json), /Log overdue/);
});

test('cancelling the whole session, or taking one out of it, also lists them as Cancelled', async () => {
  const a = await person();
  const act = await book(a, day(30));
  const [{ session_id: id }] = await q(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [act]);
  const r = await call('POST', `/schedule-sessions/${id}/cancel`, { token: admin, body: { remarks: 'Holiday' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([(await row(act)).live_status, (await row(act)).cancel_reason], ['Cancelled', 'Holiday']);
});

test('Sales asks with a reason, Admin decides; until then the schedule is official and the seat is kept', async () => {
  const a = await person();
  const act = await book(a, day(33));
  const email = (await q(`select email from applicants where id = $1`, [a]))[0].email;
  const emails = async () => (await q(`select count(*)::int as n from outbound_emails where to_email = $1 and kind = 'schedule_cancelled'`, [email]))[0].n;
  const bell = async (title: string) => (await q(`select r.name, x.message from system_notifications x join users u on u.id = x.user_id join roles r on r.id = u.role_id where x.title = $1 and x.data->>'activity_id' = $2`, [title, String(act)]));
  assert.match(JSON.stringify((await ask(act, 'no')).json.errors), /reason/);
  const asked = await ask(act, 'The applicant is sick');
  assert.equal(asked.status, 200);
  assert.match(asked.json.message, /Sent to Admin/);
  const waiting = await row(act, admin);
  assert.deepEqual([waiting.live_status, waiting.cancel_request.reason, waiting.news], ['Scheduled', 'The applicant is sick', 'cancel_ask']);
  assert.equal(await emails(), 0, 'the applicant hears nothing yet');
  assert.equal((await q(`select attendance_status from schedule_session_participants where activity_schedule_id = $1`, [act]))[0].attendance_status !== 'cancelled', true);
  assert.deepEqual([...new Set((await bell('Cancellation to approve')).map((x) => x.name))], ['admin']);
  assert.ok((await call('GET', '/pipeline/sessions', { token: admin })).json.data.counts.awaiting_approval >= 1);
  assert.equal((await ask(act, 'The applicant is sick')).status, 422, 'asked once');
  assert.equal((await call('POST', `/activities/${act}/approve`, { token: sales })).status, 403, 'only Admin decides');

  assert.equal((await call('POST', `/activities/${act}/reject`, { token: admin, body: {} })).status, 422, 'keeping it needs a reason too');
  assert.equal((await call('POST', `/activities/${act}/reject`, { token: admin, body: { reason: 'Call the applicant first' } })).status, 200);
  const kept = await row(act);
  assert.deepEqual([kept.live_status, kept.cancel_request, kept.cancel_declined_reason, kept.news], ['Scheduled', null, 'Call the applicant first', 'cancel_kept']);
  assert.match((await bell('Cancellation not approved'))[0].message, /Call the applicant first/);

  await ask(act, 'Still sick, confirmed by phone');
  const gone = await call('POST', `/activities/${act}/approve`, { token: admin });
  assert.equal(gone.status, 200, JSON.stringify(gone.json));
  const after = await row(act);
  const [name] = await q(`select full_name from users where id = $1`, [salesUser.id]);
  assert.deepEqual([after.live_status, after.cancel_reason, after.cancelled_by, after.cancel_request], ['Cancelled', 'Still sick, confirmed by phone', name.full_name, null]);
  assert.equal(await emails(), 1);
});

test('a schedule Admin has not approved yet is withdrawn at once; moving one, or the end of the session, drops the request', async () => {
  const b = await person();
  const pending = await book(b, day(34), sales);
  assert.equal((await row(pending)).live_status, 'Awaiting approval');
  assert.equal((await ask(pending, 'Wrong applicant chosen')).status, 200);
  assert.equal((await row(pending)).live_status, 'Cancelled');

  const c = await person();
  const late = await book(c, day(35));
  await ask(late, 'The applicant is sick');
  await q(`update activity_schedules set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where id = $1`, [late]);
  const over = await row(late);
  assert.deepEqual([over.live_status, over.cancel_request], ['Needs log', null]);
  assert.match((await q(`select message from system_notifications where title = 'Cancellation not approved' and data->>'activity_id' = $1`, [String(late)]))[0].message, /Log the attendance/);
  assert.equal((await call('POST', `/activities/${late}/log`, { token: sales, body: { attended: 'no', reason: 'The applicant is sick' } })).status, 200);

  const d = await person();
  const moved = await book(d, day(36));
  await ask(moved, 'The applicant is sick');
  const r = await call('PUT', `/activities/${moved}`, { token: admin, body: { applicant_id: d, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: `${day(37)}T09:00`, duration_minutes: 120 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await row(moved)).cancel_request, null);
});
