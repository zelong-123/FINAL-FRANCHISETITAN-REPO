// Applicants › Franchisees: each filter keeps the right rows, by the same values the list shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from '../support/harness.ts';

const { pg, app, login } = await setup() as any;
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const admin = await login('admin@franchisetitan.local');
const list = async (query = '') => {
  const r = await app.request(`/api/v1/applicants/active-franchisees?per_page=50${query}`, { headers: { authorization: `Bearer ${admin}` } });
  const body = await r.json() as any;
  return { status: r.status, body, names: (body.data ?? []).map((f: any) => f.business_name) };
};
const brands = await q('select id from brands order by id limit 2');
const [sales] = await q(`select id, full_name from users where role_id = (select id from roles where name = 'sales') order by id limit 1`);
const add = async (name: string, phone: string, brand: number, salesId: number | null, approved: string | null, cities: string[], status = 'active_franchisee') => {
  const [a] = await q(`insert into applicants (full_name, email, phone, status, preferred_brand_id, application_date, assigned_sales_user_id, approved_at)
    values ($1, $2, $3, $4, $5, '2026-02-01', $6, '2026-06-30T17:30:00Z') returning id`, [`${name} Owner`, `${name.toLowerCase()}@demo.example.com`, phone, status, brand, salesId]);
  if (!approved) return; // no franchisee record yet: listed by the owner's name and the applicant's own approval
  const [f] = await q(`insert into franchisees (applicant_id, business_name, franchise_status, approval_date) values ($1, $2, 'active', $3) returning id`, [a.id, name, approved]);
  for (const city of cities) await q(`insert into franchise_locations (franchisee_id, name, city, address) values ($1, $2, $3, 'Test address')`, [f.id, `${name} ${city}`, city]);
};
await q(`update applicants set archived_at = now() where status = 'active_franchisee'`);
await add('Alpha', '09170000001', brands[0].id, sales.id, '2026-09-10', ['Testville']);
await add('Bravo', '09170000002', brands[1].id, null, '2026-10-20', ['Testville', 'Otherton']);
await add('Charlie', '09170000003', brands[0].id, null, null, []);
await add('Delta', '09170000004', brands[0].id, null, '2026-11-01', ['Nowhere'], 'approved');

test('newest approval first, with the assigned Sales and every place', async () => {
  const { body, names } = await list();
  assert.deepEqual(names, ['Bravo', 'Alpha', 'Charlie Owner']);
  assert.equal(body.data[1].assigned_sales.full_name, sales.full_name);
  assert.equal(body.data[0].assigned_sales, null);
  assert.deepEqual(body.data.map((f: any) => String(f.approval_date).slice(0, 10)), ['2026-10-20', '2026-09-10', '2026-07-01']);
  assert.deepEqual(body.meta.places, ['Otherton', 'Testville'], 'a place without an active franchisee is not offered');
  assert.equal(body.meta.total, 3);
});

test('each filter, alone and together', async () => {
  assert.deepEqual((await list('&city=Testville')).names, ['Bravo', 'Alpha']);
  assert.deepEqual((await list(`&brand_id=${brands[0].id}`)).names, ['Alpha', 'Charlie Owner']);
  assert.deepEqual((await list(`&assigned_sales_user_id=${sales.id}`)).names, ['Alpha']);
  assert.deepEqual((await list('&assigned_sales_user_id=unassigned')).names, ['Bravo', 'Charlie Owner']);
  assert.deepEqual((await list('&from=2026-09-10&to=2026-10-20')).names, ['Bravo', 'Alpha'], 'both end days count');
  assert.deepEqual((await list('&to=2026-07-01')).names, ['Charlie Owner'], 'without its own date: the approval, in Manila time');
  assert.deepEqual((await list('&search=09170000003')).names, ['Charlie Owner']);
  const both = await list(`&city=Otherton&brand_id=${brands[1].id}`);
  assert.deepEqual(both.names, ['Bravo']);
  assert.deepEqual(both.body.meta.places, ['Otherton', 'Testville'], 'the choices stay while filtering');
  assert.equal((await list('&from=2026-10-01&to=2026-09-01')).status, 422);
});
