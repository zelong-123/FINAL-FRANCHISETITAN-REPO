// supabase/seed/demo/fillDays.ts: the missing days are recorded up to yesterday, only added, and every
// stock figure still agrees: the balance, the counts already recorded, and never below zero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, PASSWORD, setup } from '../support/harness.ts';
import { fillMissingDays } from '../../supabase/seed/demo/fillDays.ts';
import { addDays } from '../../supabase/functions/api/services/forecast.ts';
import { manilaToday } from '../../supabase/functions/api/lib/http.ts';

const { pg, call, login, auth, deps } = await setup();
const { db } = deps as any;
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const today = manilaToday();
const ago = (n: number) => addDays(today, -n);
const [brand] = await q(`select id from brands order by id limit 1`);
await q(`update franchise_locations set is_active = false where type = 'franchise'`);
const [role] = await q(`select id from roles where name = 'franchisee'`);

async function branch(n: number) {
  const uid = await auth.addUser(`fill${n}@test.local`, PASSWORD);
  const [user] = await q(`insert into users (role_id, full_name, email, account_status, auth_user_id) values ($1, 'Fill Owner', $2, 'active', $3::uuid) returning id`, [role.id, `fill${n}@test.local`, uid]);
  const [a] = await q(`insert into applicants (full_name, status, user_id, preferred_brand_id, application_date) values ('Fill Owner', 'active_franchisee', $1, $2, '2026-01-01') returning id`, [user.id, brand.id]);
  const [f] = await q(`insert into franchisees (applicant_id, user_id, business_name, franchise_status, approval_date) values ($1, $2, 'Fill Co', 'active', '2026-01-01') returning id`, [a.id, user.id]);
  const [l] = await q(`insert into franchise_locations (franchisee_id, brand_id, name, branch_code, type, address, is_active, opening_date) values ($1, $2, $3, $4, 'franchise', 'Addr', true, $5) returning id`, [f.id, brand.id, `Fill ${n}`, `FL-${n}`, ago(40)]);
  const materials: number[] = [];
  for (const [name, unit, stock] of [['Ice', 'kg', 40_000], ['Cup', 'pcs', 30_000]] as const) {
    const [m] = await q(`insert into profittrack_materials (location_id, name, variant, unit, is_active) values ($1, $2, '', $3, true) returning id`, [l.id, name, unit]);
    await q(`insert into profittrack_material_balances (location_id, material_id, quantity_milli) values ($1, $2, $3)`, [l.id, m.id, stock]);
    await q(`insert into profittrack_material_movements (location_id, material_id, type, quantity_delta_milli, recorded_by_user_id, occurred_at) values ($1, $2, 'receipt', $3, $4, ($5::date + time '08:00') at time zone 'Asia/Manila')`, [l.id, m.id, stock, user.id, ago(40)]);
    materials.push(Number(m.id));
  }
  for (const [i, name] of ['Latte', 'Mocha', 'Tea'].entries()) {
    const [r] = await q(`insert into profittrack_recipes (location_id, name, sku, standard_price_cents, is_active, current_version, created_by_user_id, updated_by_user_id) values ($1, $2, $4, 0, true, 1, $3, $3) returning id`, [l.id, name, user.id, `FL-${n}-${i}`]);
    const [v] = await q(`insert into profittrack_recipe_versions (location_id, recipe_id, version, yield_pieces, created_by_user_id) values ($1, $2, 1, 1, $3) returning id`, [l.id, r.id, user.id]);
    for (const [k, m] of materials.entries()) await q(`insert into profittrack_recipe_ingredients (location_id, recipe_version_id, material_id, quantity_milli_per_piece, unit) values ($1, $2, $3, $4, 'kg')`, [l.id, v.id, m, k ? 1000 : 150 + 50 * i]);
  }
  return { id: Number(l.id), user: Number(user.id), materials };
}
const one = await branch(1);
const two = await branch(2);
const at = (daysAgo: number, time: string) => `(date '${ago(daysAgo)}' + time '${time}') at time zone 'Asia/Manila'`;
/** A production record of the branch itself, 9 days ago, and a count 5 days ago that states the stock. */
await q(`insert into profittrack_operations (location_id, type, idempotency_key, request_fingerprint, recorded_by_user_id, occurred_at) values ($1, 'production', 'real', 'x', $2, ${at(9, '10:00')})`, [one.id, one.user]);
await q(`insert into profittrack_operations (location_id, type, idempotency_key, request_fingerprint, recorded_by_user_id, occurred_at) values ($1, 'production', 'first', 'x', $2, ${at(40, '10:00')})`, [one.id, one.user]);
const [op] = await q(`insert into profittrack_operations (location_id, type, idempotency_key, request_fingerprint, recorded_by_user_id, occurred_at) values ($1, 'count_batch', 'real-count', 'x', $2, ${at(5, '20:30')}) returning id`, [one.id, one.user]);
await q(`insert into profittrack_counts (location_id, operation_id, material_id, recorded_quantity_milli, counted_quantity_milli, quantity_delta_milli) values ($1, $2, $3, 40000, 40000, 0)`, [one.id, op.id, one.materials[0]]);
await q(`insert into profittrack_material_movements (location_id, material_id, type, quantity_delta_milli, operation_id, recorded_by_user_id, occurred_at) values ($1, $2, 'physical_count', 0, $3, $4, ${at(5, '20:30')})`, [one.id, one.materials[0], op.id, one.user]);

const agrees = async () => {
  const off = await q(`select b.material_id from profittrack_material_balances b left join profittrack_material_movements m on m.material_id = b.material_id where b.location_id = any($1::bigint[])
    group by b.material_id, b.quantity_milli having b.quantity_milli <> coalesce(sum(m.quantity_delta_milli), 0)`, [`{${one.id},${two.id}}`]);
  assert.deepEqual(off, [], 'the balance is the sum of the movements');
  const running = `select m.operation_id, m.material_id, sum(quantity_delta_milli) over (partition by material_id order by occurred_at, id) as r from profittrack_material_movements m where location_id = any($1::bigint[])`;
  assert.deepEqual(await q(`select * from (${running}) x where r < 0`, [`{${one.id},${two.id}}`]), [], 'never below zero');
  assert.deepEqual(await q(`select c.id from (${running}) x join profittrack_counts c on c.operation_id = x.operation_id and c.material_id = x.material_id where x.r <> c.counted_quantity_milli`, [`{${one.id},${two.id}}`]), [], 'every count states the stock of that moment');
};
const produced = async (loc: number) => (await q(`select distinct ((occurred_at at time zone 'Asia/Manila')::date)::text as d from profittrack_operations where location_id = $1 and type = 'production' order by 1`, [loc])).map((r) => r.d);

test('missing days are filled up to yesterday; what is there stays; a second run adds nothing', async () => {
  const before = await q(`select id, updated_at from profittrack_operations order by id`);
  const report = await db.tx((tx: any) => fillMissingDays(tx));
  assert.equal(report.length, 2);
  await agrees();

  const closed = (await q(`select location_id, starts_on::text as d from forecast_closure_periods where location_id = any($1::bigint[])`, [`{${one.id},${two.id}}`])).filter((c) => Number(c.location_id) === one.id).map((c) => c.d);
  const expected = Array.from({ length: 40 }, (_, i) => ago(40 - i)).filter((d) => !closed.includes(d));
  assert.deepEqual(await produced(one.id), expected, 'every day from the first record to yesterday, closed days aside');
  assert.ok(!(await produced(two.id)).includes(today), 'today is left for the real records');
  assert.equal((await q(`select count(*)::int as n from profittrack_operations where location_id = $1 and type = 'production' and (occurred_at at time zone 'Asia/Manila')::date = $2::date`, [one.id, ago(9)]))[0].n, 1, 'a day with production is not touched');
  const after = new Map((await q(`select id, updated_at from profittrack_operations`)).map((r) => [String(r.id), String(r.updated_at)]));
  for (const r of before) assert.equal(after.get(String(r.id)), String(r.updated_at));

  const again = await db.tx((tx: any) => fillMissingDays(tx));
  assert.equal(again.reduce((n: number, r: any) => n + r.days_added, 0), 0);
});

test('later days: one run at a time keeps the stock in order, and the two branches differ', async () => {
  for (const n of [1, 2, 3, 7]) {
    await db.tx((tx: any) => fillMissingDays(tx, { now: new Date(Date.now() + n * 86_400_000) }));
    await agrees();
  }
  const pieces = async (loc: number) => (await q(`select quantity_pieces from profittrack_production_batches where location_id = $1 order by created_at, id limit 30`, [loc])).map((r) => r.quantity_pieces);
  assert.notDeepEqual(await pieces(one.id), await pieces(two.id));
});

test('the forecast reads the filled days', async () => {
  const admin = await login(ADMIN);
  const { json } = await call('GET', `/estimated-requirement/detail?location_id=${one.id}&material_id=${one.materials[0]}&horizon=7`, { token: admin });
  assert.equal(json.data.item.ready, true, JSON.stringify(json));
  assert.equal(json.data.item.days_left_out.no_records, 0);
  assert.ok(json.data.item.daily_rate > 0);
});
