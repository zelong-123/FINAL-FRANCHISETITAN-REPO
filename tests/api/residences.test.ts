// Current residence: saved by the walk-in form, corrected on the lead (its applicant follows), and the
// sample places for records without one: never over an existing place, one place for a lead and its applicant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARKETING, SALES, setup } from '../support/harness.ts';
import { fillResidences, PLACES } from '../../supabase/seed/demo/residences.ts';

const { pg, db, call, login } = await setup() as any;
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const marketing = await login(MARKETING);
const [brand] = await q(`select id from brands order by id limit 1`);
const cityOf = async (name: string) => (await q(`select code, province_code from psgc_cities where name = $1 and selectable limit 1`, [name]))[0];

test('every sample place is in the PSGC list', async () => {
  const known = new Set((await q(`select c.name || '|' || p.name as k from psgc_cities c join psgc_provinces p on p.code = c.province_code where c.selectable`)).map((r) => r.k));
  assert.deepEqual(PLACES.filter((k) => !known.has(k)), []);
});

test('walk-in: the residence is saved; Marketing corrects it and the linked applicant follows', async () => {
  const lipa = await cityOf('Lipa City'); const baguio = await cityOf('Baguio City');
  const made = await call('POST', '/inquiries', { token: marketing, body: { lead_name: 'Resi Dente', first_name: 'Resi', last_name: 'Dente', phone: '09178880001', source: 'walk_in', preferred_brand_id: brand.id, residence_location: { province_code: lipa.province_code, city_code: lipa.code } } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(made.json.data.residence_location.city, 'Lipa City');
  const id = made.json.data.id;
  const [a] = await q(`insert into applicants (inquiry_id, full_name, status, application_date) values ($1, 'Resi Dente', 'scheduled', '2026-12-01') returning id`, [id]);
  const put = (body: any, token = marketing) => call('PUT', `/inquiries/${id}/residence`, { token, body });
  assert.equal((await put({ residence: null })).status, 422);
  assert.equal((await put({ residence: { province_code: baguio.province_code, city_code: baguio.code } }, await login(SALES))).status, 403);
  assert.equal((await put({ residence: { province_code: baguio.province_code, city_code: baguio.code } })).status, 200);
  assert.equal((await q(`select residence_location from applicants where id = $1`, [a.id]))[0].residence_location.city, 'Baguio City');
});

test('sample places fill only what is missing, the same for a lead and its applicant', async () => {
  const [lead] = await q(`insert into franchise_inquiries (lead_name, first_name, last_name, phone, source, status, inquiry_date) values ('No Home', 'No', 'Home', '09178880002', 'call', 'converted', '2026-12-01') returning id`);
  const [linked] = await q(`insert into applicants (inquiry_id, full_name, status, application_date) values ($1, 'No Home', 'scheduled', '2026-12-01') returning id`, [lead.id]);
  const before = await q(`select id, residence_location from franchise_inquiries where residence_location is not null order by id`);
  const filled = await fillResidences(db);
  assert.ok(filled.length >= 2);
  const [l] = await q(`select residence_location from franchise_inquiries where id = $1`, [lead.id]);
  const [a] = await q(`select residence_location from applicants where id = $1`, [linked.id]);
  assert.ok(l.residence_location.city_code);
  assert.deepEqual(a.residence_location, l.residence_location);
  assert.deepEqual(await q(`select id, residence_location from franchise_inquiries where id = any($1::bigint[]) order by id`, [`{${before.map((r) => r.id).join(',')}}`]), before);
  assert.equal(Number((await q(`select count(*) as n from applicants where residence_location is null`))[0].n), 0);
  assert.equal((await fillResidences(db)).length, 0, 'a second run changes nothing');
});
