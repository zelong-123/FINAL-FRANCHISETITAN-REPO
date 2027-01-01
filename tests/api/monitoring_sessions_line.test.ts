// The line on the "Sessions today" card of Applicant monitoring: sessions of each of the last 14 days, own ones only for Sales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, SALES, setup } from '../support/harness.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const queues = async (token: string) => (await call('GET', '/pipeline/applicants?everything=1', { token })).json.data.queues;

test('sessions_days: 14 numbers, today last; cancelled sessions and (for Sales) those of others are left out', async () => {
  const [me] = await q(`select id, role_id from users where email = $1`, [SALES]);
  const [other] = await q(`insert into users (full_name, email, role_id, account_status) values ('Line Sales', 'line.sales@test.example.ph', $1, 'active') returning id`, [me.role_id]);
  const [a] = await q(`insert into applicants (full_name, email, phone, applicant_code, status, stage, stage_entered_at, application_date, assigned_sales_user_id)
    values ('Line One', 'line1@mail.example.ph', '09171234567', 'APL-LN-1', 'scheduled', 'orientation', now(), current_date, $1) returning id`, [me.id]);
  const before = { admin: (await queues(admin)).sessions_days, sales: (await queues(sales)).sessions_days };
  assert.equal(before.admin.length, 14); assert.equal(before.sales.length, 14);
  const add = (ago: number, status: string, owner: number) => q(`insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, assigned_to_user_id, scheduled_by_user_id)
    select $1, 'orientation', 'Orientation/Tasting', t, t + interval '1 hour', $3, $4, $4
    from (select (((now() at time zone 'Asia/Manila')::date - $2::int) + time '10:00') at time zone 'Asia/Manila' as t) x`, [a.id, ago, status, owner]);
  await add(0, 'confirmed', me.id); await add(3, 'completed', me.id); await add(3, 'cancelled', me.id); await add(3, 'completed', other.id); await add(20, 'completed', me.id);
  const grew = async (token: string, was: number[]) => (await queues(token)).sessions_days.map((n: number, i: number) => n - was[i]);
  const at = (today: number, three: number) => Array.from({ length: 14 }, (_, i) => (i === 13 ? today : i === 10 ? three : 0));
  assert.deepEqual(await grew(admin, before.admin), at(1, 2));
  assert.deepEqual(await grew(sales, before.sales), at(1, 1));
});
