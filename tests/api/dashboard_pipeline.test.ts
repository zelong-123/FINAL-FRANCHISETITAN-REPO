// The Inquiries and Applicants part of the dashboards: one group of leads, the 7 stages, the same numbers as the Applicants page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, setup } from '../support/harness.ts';
import { buckets } from '../../supabase/functions/api/routes/dashboard.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login('sales@franchisetitan.local');
const marketing = await login('marketing@franchisetitan.local');
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const day = '2025-03-10'; // a day of its own: no other record is dated here
const get = async (token: string, query = `from=${day}&to=${day}`) => (await call('GET', `/analytics/pipeline?${query}`, { token })).json.data;
const [me] = await q(`select id from users where email = 'sales@franchisetitan.local'`);
const [brand] = await q(`select id, name from brands order by id limit 1`);
const lead = async (name: string, status: string, over: Record<string, any> = {}) => (await q(
  `insert into franchise_inquiries (lead_name, email, phone, source, status, inquiry_date, preferred_brand_id, archived_at) values ($1, $2, '09170000000', $3, $4, $5, $6, $7) returning id`,
  [name, `${name}@test.local`, over.source ?? 'facebook', status, day, over.brand === undefined ? brand.id : over.brand, over.archived ?? null]))[0].id;
const applicant = async (name: string, inquiry: number | null, stage: string, status: string, over: Record<string, any> = {}) => q(
  `insert into applicants (full_name, status, stage, stage_entered_at, inquiry_id, application_date, assigned_sales_user_id, preferred_brand_id) values ($1, $2, $3, now() - make_interval(days => $4::int), $5, $6, $7, $8)`,
  [name, status, stage, over.days ?? 0, inquiry, over.applied ?? day, over.sales === undefined ? me.id : over.sales, brand.id]);

await lead('n1', 'new');
await lead('n2', 'new', { brand: null, source: 'FB' });
await lead('e1', 'endorsed', { source: 'walk-in' });
await applicant('o1', await lead('o1', 'converted'), 'orientation', 'scheduled', { days: 9 });
await applicant('t1', await lead('t1', 'converted'), 'training', 'scheduled', { days: 20 });
await applicant('r1', await lead('r1', 'converted'), 'loi_site', 'rejected');
await applicant('a1', await lead('a1', 'converted'), 'active', 'active_franchisee', { sales: null });
await applicant('direct', null, 'payment', 'payment_submitted'); // dated the same day, not from one of these inquiries

test('one group of leads: a later step is never higher, and only real stops count as stopped', async () => {
  const data = await get(admin);
  assert.deepEqual(data.progress.map((s: any) => [s.key, s.reached, s.here, s.stopped]), [
    ['inquiry', 7, 2, 0], ['endorsed', 5, 1, 0], ['orientation', 4, 1, 0], ['application', 3, 0, 0], ['loi_site', 3, 0, 1], ['payment', 2, 0, 0], ['training', 2, 1, 0], ['activation', 1, 0, 0], ['active', 1, 1, 0],
  ]);
  assert.deepEqual([data.kpis.total_inquiries, data.kpis.endorsed_inquiries, data.kpis.converted_inquiries, data.kpis.conversion_rate_percent], [7, 5, 4, 57.14]);
  assert.deepEqual(data.trend, [{ key: day, label: 'Mar 10', inquiries: 7, applicants: 4 }]);
  assert.deepEqual(data.by_source.map((s: any) => [s.name, s.leads, s.applicants]), [['facebook', 6, 4], ['walk in', 1, 0]]);
  assert.deepEqual(data.by_brand.map((s: any) => [s.name, s.leads]), [[brand.name, 6], [null, 1]], 'a lead without a brand is counted too');
});

test('now: the same stage counts and follow-up flags as the Applicants page', async () => {
  for (const token of [admin, sales]) {
    const data = await get(token);
    const page = (await call('GET', '/pipeline/applicants?stage=all&everything=1', { token })).json.data;
    for (const s of data.stages_now) assert.equal(s.count, page.counts[s.key], s.key);
    assert.equal(data.kpis.active_applicants, page.counts.all);
    assert.equal(data.kpis.needs_follow_up, page.queues.overdue + page.queues.stalled);
  }
  const mine = (await get(admin)).follow_up.by_sales.find((r: any) => r.sales_user_id === me.id);
  assert.ok(mine.overdue >= 1 && mine.stalled >= 1);
});

test('a chart about today with its own dates counts only the applicants who applied in them', async () => {
  const data = await get(admin, `from=${day}&to=${day}&now_dates=1`);
  assert.deepEqual(data.stages_now.map((s: any) => s.count), [1, 0, 0, 1, 1, 0, 1], 'o1, direct, t1, a1; not the rejected one');
  assert.deepEqual([data.kpis.active_applicants, data.follow_up.total], [3, 2]);
  assert.deepEqual((await get(sales, `from=${day}&to=${day}&now_dates=1`)).stages_now.map((s: any) => s.count), [1, 0, 0, 1, 1, 0, 0]);
});

test('Sales sees only their own applicants; Marketing never gets the applicant stages', async () => {
  const own = await get(sales);
  assert.equal(own.scope, 'mine');
  assert.deepEqual(own.progress.map((s: any) => s.reached), [4, 3, 3, 2, 1, 0, 0], 'o1, t1, r1 and the direct one; not a1');
  assert.ok(!own.recent.some((r: any) => r.name === 'a1'));
  const lead = await get(marketing);
  assert.equal(lead.kpis.total_inquiries, 7);
  for (const key of ['progress', 'stages_now', 'recent', 'follow_up']) assert.equal(lead[key], undefined, key);
  assert.equal((await call('GET', '/analytics/pipeline', { token: await login('logistics@franchisetitan.local') })).status, 403);
  assert.equal((await call('GET', '/analytics/pipeline?from=2020-01-01&to=2024-01-01', { token: admin })).status, 422);
});

test('the time chart: days, weeks, then months; every day of the range has a place', () => {
  assert.equal(buckets('2026-12-01', '2026-12-31').unit, 'day');
  const weeks = buckets('2026-10-01', '2026-12-29');
  assert.equal(weeks.unit, 'week');
  assert.ok(weeks.list.some((b) => b.key === weeks.keyOf('2026-12-29')) && weeks.keyOf('2026-10-08') === '2026-10-08');
  const months = buckets('2026-01-01', '2026-12-29');
  assert.deepEqual([months.unit, months.list.length, months.list[11].label], ['month', 12, 'Dec 2026']);
});
