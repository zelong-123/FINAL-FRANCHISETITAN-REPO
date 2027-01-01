// The blinking blue dot beside a name (Inquiries, Applicants, Supply requests, User management): new for a
// user until that user opens the record; an action never marks the Applicants or Supply list of who did it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, LOGISTICS, MARKETING, SALES, setup } from '../support/harness.ts';

const { pg, call, login } = await setup();
const [admin, marketing, sales, logistics] = [await login(ADMIN), await login(MARKETING), await login(SALES), await login(LOGISTICS)];
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [{ id: salesId }] = await q(`select id from users where email = $1`, [SALES]);
const [brand] = await q(`select id from brands order by id limit 1`);
const seen = (token: string, record_type: string, record_id: number) => call('POST', '/notifications/news-seen', { token, body: { record_type, record_id } });
const lead = async (token: string, id: number) => (await call('GET', '/inquiries?per_page=100&sort=recent', { token })).json.data.find((r: any) => r.id === id)?.news;
const person = async (token: string, id: number) => (await call('GET', '/pipeline/applicants?everything=1', { token })).json.data.rows.find((r: any) => r.id === id)?.news;

let applicantId = 0;
test('an inquiry: the new lead and its new log for Marketing, the endorsed lead for Admin', async () => {
  const made = await call('POST', '/inquiries', { token: marketing, body: { lead_name: 'Dot Reyes', first_name: 'Dot', last_name: 'Reyes', phone: '09173334444', email: 'dot@test.local', source: 'walk_in', preferred_brand_id: brand.id } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const id = Number(made.json.data.id);
  assert.equal(await lead(marketing, id), 'New lead');
  assert.equal((await seen(marketing, 'inquiry', id)).status, 200);
  assert.equal(await lead(marketing, id), null, 'opening it is enough');
  assert.equal((await call('POST', `/inquiries/${id}/follow-ups`, { token: marketing, body: { channel: 'viber', outcome: 'reached', notes: '', contact_log: true } })).status, 201);
  assert.equal(await lead(marketing, id), 'New contact logged');
  assert.equal((await call('POST', `/inquiries/${id}/endorse`, { token: marketing, body: { flow: 'redesign' } })).status, 200);
  assert.deepEqual([await lead(marketing, id), await lead(admin, id)], [null, 'New inquiry endorsed']);
  await q(`update franchise_inquiries set email_confirmed_at = now() where id = $1`, [id]);
  const done = await call('POST', `/inquiries/${id}/convert`, { token: admin, body: { assigned_sales_user_id: salesId } });
  assert.equal(done.status, 201, JSON.stringify(done.json));
  applicantId = Number(done.json.data.id);
  assert.deepEqual([await lead(admin, id), await lead(marketing, id)], [null, 'Now an applicant']);
});

test('an applicant: created by Admin, then an attendance logged by Sales and verified by Admin', async () => {
  assert.ok(await person(sales, applicantId), 'new for the assigned Sales user');
  assert.equal(await person(admin, applicantId), null, 'not for who created it');
  await seen(sales, 'applicant', applicantId);
  const [s] = await q(`insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id, assigned_to_user_id)
    values ($1, 'orientation', 'Orientation', now() - interval '3 hours', now() - interval '1 hour', 'confirmed', $2, $2) returning id`, [applicantId, salesId]);
  const logged = await call('POST', `/activities/${s.id}/log`, { token: sales, body: { attended: 'yes', selected_brand_id: brand.id } });
  assert.equal(logged.status, 200, JSON.stringify(logged.json));
  assert.equal(await person(sales, applicantId), null);
  assert.equal(await person(admin, applicantId), 'Attendance logged');
  const session = async (token: string) => (await call('GET', '/pipeline/sessions', { token })).json.data.rows.find((r: any) => r.id === s.id);
  assert.deepEqual([(await session(admin)).news, (await session(sales)).news], ['logged', null], 'Admin verifies it');
  await seen(admin, 'applicant', applicantId);
  const ok = await call('POST', `/pipeline/applicants/${applicantId}/review`, { token: admin, body: { decision: 'approve' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.match(await person(sales, applicantId), /approved$/);
  assert.equal(await person(admin, applicantId), null);
});

test('User management: a new account, its page and its tab', async () => {
  const made = await call('POST', '/users', { token: admin, body: { full_name: 'Zeny Zamora', email: 'zeny@test.local', role: 'sales' } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const list = async (query: string) => (await call('GET', `/users?${query}`, { token: admin })).json;
  const first = await list('role=staff&per_page=2');
  assert.deepEqual([first.meta.news_pages, first.meta.news_tabs], [[first.meta.last_page], ['staff']]);
  const row = (await list('role=staff&per_page=100')).data.find((u: any) => u.id === made.json.data.id);
  assert.equal(row.news, 'New account');
  await seen(admin, 'user', row.id);
  assert.deepEqual((await list('role=staff&per_page=100')).meta.news_pages, []);
});

test('a supply request: from its notifications, only for the role told, never from an alert that repeats', async () => {
  const [l] = await q(`select id from franchise_locations order by id limit 1`);
  const [sr] = await q(`insert into supply_requests (request_number, location_id, requested_by_user_id, status, delivery_address) values ('SR-DOT-1', $1, $2, 'waiting_logistics', 'Test street') returning id`, [l.id, salesId]);
  const { notifyRoles } = await import('../../supabase/functions/api/services/notifications.ts');
  const db: any = { query: async (sql: string, params: any[] = []) => q(sql, params) };
  await notifyRoles(db, ['admin'], 'supply_request_overdue', 'Overdue', 'x', { supply_request_id: sr.id });
  await notifyRoles(db, ['logistics'], 'supply_request_endorsed', 'Supply request endorsed', 'x', { supply_request_id: sr.id });
  const get = async (token: string) => (await call('GET', '/supply-requests?tab=all&per_page=100', { token })).json;
  const [a, b] = [await get(admin), await get(logistics)];
  assert.equal(a.data.find((r: any) => r.id === sr.id).news, null);
  assert.equal(b.data.find((r: any) => r.id === sr.id).news, 'Supply request endorsed');
  assert.deepEqual([b.meta.news_pages, b.meta.news_tabs.sort()], [[1], ['all', 'scheduled_preparing']]);
  assert.equal((await seen(logistics, 'other', sr.id)).status, 422);
});

test('the bell: opening a record reads its notifications; the next page starts after the last one shown', async () => {
  const [user] = (await pg.query(`select u.id from users u where u.email = $1`, [ADMIN])).rows as any[];
  const add = async (n: number) => Number(((await pg.query(
    `insert into system_notifications (user_id, type, title, message, data) values ($1, 'stage_submitted', 'Test', 'x', $2) returning id`, [user.id, JSON.stringify({ applicant_id: n })])).rows[0] as any).id);
  const ids = [await add(990001), await add(990001), await add(990002)];
  const list = async (query: string) => (await call('GET', `/notifications?${query}`, { token: admin })).json;
  const first = await list('per_page=2');
  assert.deepEqual(first.data.map((n: any) => Number(n.id)), [ids[2], ids[1]]);
  await add(990003); // a new one meanwhile does not shift the next page
  const next = await list(`per_page=2&before_id=${ids[1]}`);
  assert.equal(Number(next.data[0].id), ids[0]);
  const unread = (await list('per_page=1&unread_only=1')).meta.total;
  await call('POST', '/notifications/news-seen', { token: admin, body: { record_type: 'applicant', record_id: 990001 } });
  assert.equal((await list('per_page=1&unread_only=1')).meta.total, unread - 2, 'both about that applicant, not the others');
});
