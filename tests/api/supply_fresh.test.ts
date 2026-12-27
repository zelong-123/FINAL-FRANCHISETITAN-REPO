// supabase/seed/demo/freshSupply.ts: one request with today's dates for every step, through the system's own
// routes; what is old is closed, never deleted; a second run adds nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, setup } from '../support/harness.ts';
import { freshSupply, REPLACED, STEPS } from '../../supabase/seed/demo/freshSupply.ts';

const { pg, call, auth, files, deps } = await setup();
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [brand] = await q(`select id from brands order by id limit 1`);
const [warehouse] = await q(`select id from franchise_locations where type = 'warehouse' order by id limit 1`);
await q(`update franchise_locations set is_active = false where type = 'franchise'`);
const [roleRow] = await q(`select id from roles where name = 'franchisee'`);
const locations: number[] = [];
for (const n of [1, 2, 3]) {
  const uid = await auth.addUser(`fresh${n}@test.local`, PASSWORD);
  const [user] = await q(`insert into users (role_id, full_name, email, account_status, auth_user_id) values ($1, 'Fresh Owner', $2, 'active', $3::uuid) returning id`, [roleRow.id, `fresh${n}@test.local`, uid]);
  const [a] = await q(`insert into applicants (full_name, status, user_id, preferred_brand_id, application_date) values ('Fresh Owner', 'active_franchisee', $1, $2, '2026-01-01') returning id`, [user.id, brand.id]);
  const [f] = await q(`insert into franchisees (applicant_id, user_id, business_name, franchise_status, approval_date) values ($1, $2, 'Fresh Co', 'active', '2026-01-01') returning id`, [a.id, user.id]);
  const [l] = await q(`insert into franchise_locations (franchisee_id, brand_id, name, type, address, city, province, contact_number, is_active) values ($1, $2, $3, 'franchise', '12 Main Road, Las Piñas', 'Las Piñas City', 'Metro Manila (NCR)', '09170000000', true) returning id`, [f.id, brand.id, `Fresh Branch ${n}`]);
  locations.push(l.id);
}
for (let i = 0; i < 6; i += 1) {
  const [p] = await q(`insert into products (brand_id, sku, name, unit) values ($1, $2, $3, 'pack') returning id`, [brand.id, `FR-${i}`, `Fresh item ${i}`]);
  await q(`insert into inventories (location_id, product_id, current_stock, reorder_level, critical_level) values ($1, $2, $3, 1, 0)`, [warehouse.id, p.id, i === 0 ? 4 : 900]);
}
const { db } = deps as any;

test('fresh supply requests: every step, with dates of today', async () => {
  // An old request nobody touched.
  const branch = (await call('POST', '/auth/login', { body: { email: 'fresh1@test.local', password: PASSWORD, portal: 'branch' } })).json.data.token;
  const [item] = await q(`select id from products where sku = 'FR-3'`);
  const old = (await call('POST', '/supply-requests', { token: branch, body: { location_id: locations[0], items: [{ product_id: item.id, quantity_requested: 2 }] } })).json.data;
  await q(`update supply_requests set status_changed_at = now() - interval '20 days' where id = $1`, [old.id]);

  const r = await db.tx((tx: any) => freshSupply(tx, files as any));
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(Object.keys(r.made).sort(), Object.keys(STEPS).sort());
  assert.equal(r.closed, 1);
  assert.deepEqual((await q(`select status, cancelled_reason from supply_requests where id = $1`, [old.id]))[0], { status: 'cancelled', cancelled_reason: REPLACED });
  const status = async (step: string) => (await q(`select status from supply_requests where request_number = $1`, [r.made[step]]))[0].status;
  assert.deepEqual([await status('returned'), await status('delivered'), await status('investigation'), await status('restocked'), await status('dispatched_late')], ['returned', 'delivered', 'discrepancy_review', 'on_hold', 'dispatched']);
  const login = (await call('POST', '/auth/login', { body: { email: 'admin@franchisetitan.local', password: PASSWORD } })).json.data.token;
  const rows = (await call('GET', '/supply-requests?per_page=100', { token: login })).json.data;
  const late = rows.filter((x: any) => x.overdue).map((x: any) => x.request_number);
  assert.deepEqual(late, [r.made.late_to_leave], 'only the overdue example is overdue');

  const again = await db.tx((tx: any) => freshSupply(tx, files as any));
  assert.deepEqual([again.closed, Object.keys(again.made), again.skipped], [0, [], []]);
});
