// One Sales user, one activity, one date and time: one session. And only Admin sees every session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, SALES, setup } from '../support/harness.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [me] = await q(`select id, role_id from users where email = $1`, [SALES]);
const [other] = await q(`insert into users (full_name, email, role_id, account_status) values ('Other Sales', 'other.sales@test.example.ph', $1, 'active') returning id`, [me.role_id]);
const [brand] = await q(`select id from brands order by id limit 1`);
const day = (ahead: number) => { const d = new Date(Date.now() + 8 * 3600_000); for (let n = 0; n < ahead;) { d.setUTCDate(d.getUTCDate() + 1); if (![0, 6].includes(d.getUTCDay())) n += 1; } return d.toISOString().slice(0, 10); };
let n = 0;
const person = async (owner = me.id) => {
  n += 1;
  return Number((await q(`insert into applicants (full_name, email, phone, applicant_code, status, stage, stage_entered_at, preferred_brand_id, application_date, assigned_sales_user_id)
    values ($1, $2, '09171234567', $3, 'scheduled', 'orientation', now(), $4, current_date, $5) returning id`, [`Twin No${n}`, `twin${n}@mail.example.ph`, `APL-TW-${n}`, brand.id, owner]))[0].id);
};
const book = (id: number, d: string, token = admin, time = '09:00') => call('POST', '/activities', { token, body: { applicant_id: id, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: `${d}T${time}`, duration_minutes: 120, agreed_via: 'Call' } });
const seat = async (activity: number) => Number((await q(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [activity]))[0].session_id);
const feed = async (token: string, d: string) => (await call('GET', `/schedule-sessions?from=${d}T00:00&to=${d}T23:59`, { token })).json.data;

test('booking or moving an applicant to the exact time of a session of the same Sales user puts them in it', async () => {
  const ids: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const r = await book(await person(), day(40), i % 2 ? sales : admin);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    ids.push(Number(r.json.data.id));
  }
  assert.equal(new Set(await Promise.all(ids.map(seat))).size, 1, 'five applicants, one session');
  const full = await book(await person(), day(40));
  assert.equal(full.status, 422, 'the sixth does not fit');

  const alone = await book(await person(), day(41));
  const from = await seat(alone.json.data.id);
  const group = await book(await person(), day(42));
  const moved = await call('PUT', `/activities/${alone.json.data.id}`, { token: admin, body: { starts_at: `${day(42)}T09:00`, duration_minutes: 120 } });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.equal(await seat(alone.json.data.id), await seat(group.json.data.id));
  assert.equal((await q(`select status from schedule_sessions where id = $1`, [from]))[0].status, 'merged', 'no empty session is left');

  const late = await book(await person(), day(42), admin, '10:00');
  assert.equal(late.status, 422, 'another start at a busy hour is still refused');
});

test('Sales asks to move an approved booking to the time of another session: Admin approves, one session', async () => {
  const target = await book(await person(), day(44));
  const mine = await book(await person(), day(45));
  const ask = await call('PUT', `/activities/${mine.json.data.id}`, { token: sales, body: { starts_at: `${day(44)}T09:00`, duration_minutes: 120, agreed_via: 'Call' } });
  assert.equal(ask.status, 200, JSON.stringify(ask.json));
  assert.notEqual(await seat(mine.json.data.id), await seat(target.json.data.id), 'not before the approval');
  const yes = await call('POST', `/activities/${mine.json.data.id}/approve`, { token: admin });
  assert.equal(yes.status, 200, JSON.stringify(yes.json));
  assert.equal(await seat(mine.json.data.id), await seat(target.json.data.id));
});

test('merge_twin_sessions joins older duplicates, keeps the records, and stops at the capacity', async () => {
  const acts: number[] = [];
  for (let i = 0; i < 3; i += 1) acts.push(Number((await book(await person(), day(50 + i))).json.data.id));
  const training = await q(`select count(*)::int as n from schedule_sessions where status = 'merged'`);
  const at = (await q(`select start_at, end_at from schedule_sessions where id = $1`, [await seat(acts[0])]))[0];
  const sessions = await Promise.all(acts.map(seat));
  for (const [i, a] of acts.entries()) {
    await q(`update schedule_sessions set start_at = $1, end_at = $2, max_capacity = 2 where id = $3`, [at.start_at, at.end_at, sessions[i]]);
    await q(`update activity_schedules set starts_at = $1, ends_at = $2 where id = $3`, [at.start_at, at.end_at, a]);
  }
  assert.equal((await q(`select merge_twin_sessions() as n`))[0].n, 1, 'two seats: the third stays apart');
  assert.deepEqual(await Promise.all(acts.map(seat)), [sessions[0], sessions[0], sessions[2]]);
  const [gone] = await q(`select status, merged_into_session_id from schedule_sessions where id = $1`, [sessions[1]]);
  assert.deepEqual([gone.status, Number(gone.merged_into_session_id)], ['merged', sessions[0]]);
  assert.equal((await q(`select merge_twin_sessions() as n`))[0].n, 0, 'running it again changes nothing');
  assert.equal((await q(`select count(*)::int as n from schedule_sessions where status = 'merged'`))[0].n, training[0].n + 1);
});

test('Sales sees only the sessions of their own applicants; Admin sees all', async () => {
  const [a, b] = [await person(), await person(other.id)];
  const [x, y] = [await book(a, day(60)), await book(b, day(60))];
  assert.deepEqual([x.status, y.status], [201, 201], JSON.stringify([x.json, y.json]));
  const [mine, theirs] = [await seat(x.json.data.id), await seat(y.json.data.id)];
  assert.notEqual(mine, theirs, 'different Sales users: two sessions');
  assert.deepEqual((await feed(sales, day(60))).map((s: any) => s.id), [mine]);
  assert.deepEqual((await feed(admin, day(60))).map((s: any) => s.id).sort(), [mine, theirs].sort());
  const total = async (token: string) => Object.values((await call('GET', `/schedule-sessions/summary?from=${day(60)}T00:00&to=${day(60)}T23:59`, { token })).json.data.status_counts).reduce((s: number, v: any) => s + v, 0);
  assert.deepEqual([await total(sales), await total(admin)], [1, 2]);
  assert.equal((await call('GET', `/schedule-sessions/${theirs}`, { token: sales })).status, 404);
  assert.equal((await call('GET', `/schedule-sessions/${mine}`, { token: sales })).status, 200);
  assert.equal((await call('GET', `/schedule-sessions/${theirs}`, { token: admin })).status, 200);
  const names = (r: any) => r.json.data.map((s: any) => s.applicant?.full_name);
  assert.ok(!names(await call('GET', '/activities?per_page=100', { token: sales })).includes(`Twin No${n}`));
  assert.ok(names(await call('GET', '/activities?per_page=100', { token: admin })).includes(`Twin No${n}`));
  await q(`update applicants set assigned_sales_user_id = $1 where id = $2`, [other.id, a]);
  assert.deepEqual(await feed(sales, day(60)), [], 'reassigned: no longer theirs');
});
