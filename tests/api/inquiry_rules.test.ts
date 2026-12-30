// Inquiries rules (Dec 2026): three statuses (New, Endorsed, Applicant), contacts are Reached or Not
// interested, Marketing endorses to Admin only, a lead is archived with a reason and restored by Admin,
// and the lead somebody just worked on comes first. Plus the migration of the earlier data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADMIN, MARKETING, SALES, setup } from '../support/harness.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);
const marketing = await login(MARKETING);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const userId = async (email: string) => Number((await q(`select id from users where email = $1`, [email]))[0].id);
const [adminId, marketingId, salesId] = [await userId(ADMIN), await userId(MARKETING), await userId(SALES)];
const [brand] = await q(`select id from brands order by id limit 1`);

let seq = 0;
async function lead(name: string) {
  seq += 1;
  const [first, last] = name.split(' ');
  const r = await call('POST', '/inquiries', { token: marketing, body: { lead_name: name, first_name: first, last_name: last, phone: `0917${String(3000000 + seq)}`, source: 'facebook', preferred_brand_id: brand.id } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return Number(r.json.data.id);
}
const log = (id: number, outcome: string) => call('POST', `/inquiries/${id}/follow-ups`, { token: marketing, body: { channel: 'viber', outcome, notes: '', contact_log: true } });
const endorse = (id: number, body: any = {}) => call('POST', `/inquiries/${id}/endorse`, { token: marketing, body: { flow: 'redesign', ...body } });
const list = async (token: string, query = '') => (await call('GET', `/inquiries?per_page=100&sort=recent${query}`, { token })).json.data as any[];

test('a contact keeps the lead New; Reached can be endorsed, to Admin only', async () => {
  const id = await lead('Rina Reached');
  assert.equal((await list(marketing)).find((r) => r.id === id).contact_state, 'none');
  assert.equal((await endorse(id)).status, 422, 'at least one contact first');
  assert.equal((await log(id, 'no_answer')).status, 422);
  assert.equal((await log(id, 'reached')).status, 201);
  const row = (await list(marketing)).find((r) => r.id === id);
  assert.deepEqual([row.status, row.contact_state], ['new', 'reached']);
  const toSales = await endorse(id, { endorsed_to_user_id: salesId });
  assert.match(toSales.json.errors.endorsed_to_user_id[0], /Admin assigns the Sales user/);
  const done = await endorse(id);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.deepEqual([done.json.data.status, Number(done.json.data.endorsed_to_user_id)], ['endorsed', adminId]);
});

test('Not interested: no endorsing, archived with a reason; Admin sees the reason and restores it', async () => {
  const id = await lead('Nilo Nope');
  await log(id, 'reached');
  await log(id, 'not_interested');
  assert.equal((await list(marketing)).find((r) => r.id === id).contact_state, 'not_interested');
  assert.match((await endorse(id)).json.errors.inquiry[0], /archive this lead/);
  assert.equal((await call('POST', `/inquiries/${id}/archive`, { token: marketing, body: { reason: 'no' } })).status, 422, 'a reason of at least 5 characters');
  assert.equal((await call('POST', `/inquiries/${id}/archive`, { token: marketing, body: { reason: 'Chose another franchise' } })).status, 200);
  assert.equal((await list(marketing)).some((r) => r.id === id), false, 'it leaves the table');
  const item = (await call('GET', '/archive', { token: admin })).json.data.inquiries.items.find((i: any) => Number(i.id) === id);
  assert.equal(item.reason, 'Chose another franchise', 'a lead Marketing archived shows in Admin Settings');
  assert.equal((await call('POST', `/archive/inquiries/${id}/restore`, { token: admin })).status, 200);
  const back = (await list(marketing)).find((r) => r.id === id);
  assert.deepEqual([back.status, back.contact_state], ['new', 'none'], 'restored: New, and Marketing logs a new contact');
  await log(id, 'reached');
  assert.equal((await endorse(id)).status, 200);
});

test('a public-form lead can be archived by Marketing; an endorsed one cannot', async () => {
  const id = await lead('Fina Form');
  await q(`update franchise_inquiries set submitted_via = 'form', encoded_by_user_id = null where id = $1`, [id]);
  assert.equal((await call('POST', `/inquiries/${id}/archive`, { token: marketing, body: { reason: 'Wrong number given' } })).status, 200);
  const other = await lead('Enzo Endorsed');
  await log(other, 'reached'); await endorse(other);
  assert.equal((await call('POST', `/inquiries/${other}/archive`, { token: marketing, body: { reason: 'Changed my mind' } })).status, 403);
});

test('sort=recent: the lead just worked on comes first', async () => {
  const older = await lead('Olga Older');
  await lead('Nena Newer');
  assert.notEqual((await list(marketing))[0].id, older);
  await log(older, 'reached');
  const top = (await list(marketing))[0];
  assert.equal(top.id, older);
  assert.ok(Date.now() - new Date(top.last_activity_at).getTime() < 60_000);
});

test('migration: Contacted becomes New, old outcomes go to the archive with a reason, Sales-held endorsements go to Admin; twice is the same', async () => {
  const contact = (id: number, outcome: string, hoursAgo: number) => q(`insert into follow_ups (followable_type, followable_id, user_id, actor_role, contacted_at, channel, outcome, notes) values ('inquiry', $1, $2, 'marketing', now() - ($3 || ' hours')::interval, 'call', $4, 'Earlier contact')`, [id, marketingId, String(hoursAgo), outcome]);
  const contacted = await lead('Cora Contacted');
  await contact(contacted, 'no_answer', 5); await contact(contacted, 'reached', 1);
  const unanswered = await lead('Uno Unanswered');
  await contact(unanswered, 'no_answer', 1);
  const later = await lead('Lito Later');
  await contact(later, 'rescheduled', 1);
  const endorsed = await lead('Sela Salesheld');
  await q(`update franchise_inquiries set status = 'contacted' where id = any($1::bigint[])`, [`{${[contacted, unanswered, later].join(',')}}`]);
  await q(`update franchise_inquiries set status = 'endorsed', endorsed_to_user_id = $2 where id = $1`, [endorsed, salesId]);
  const sql = readFileSync(new URL('../../supabase/migrations/20261223000001_inquiry_three_statuses.sql', import.meta.url), 'utf8');
  await pg.exec(sql);
  const row = async (id: number) => (await q(`select status, archived_at, endorsed_to_user_id from franchise_inquiries where id = $1`, [id]))[0];
  assert.deepEqual([(await row(contacted)).status, (await row(contacted)).archived_at], ['new', null], 'its last contact was Reached: it stays, as New');
  for (const [id, text] of [[unanswered, /No answer/], [later, /Call back later/]] as [number, RegExp][]) {
    assert.ok((await row(id)).archived_at, 'archived, not deleted');
    const [entry] = await q(`select reason, archive_id, archived_by_user_id from inquiry_archive_logs where franchise_inquiry_id = $1`, [id]);
    assert.match(entry.reason, text);
    assert.ok(entry.archive_id > 10000);
  }
  assert.equal(Number((await row(endorsed)).endorsed_to_user_id), adminId);
  assert.equal((await call('POST', `/archive/inquiries/${unanswered}/restore`, { token: admin })).status, 200);
  await pg.exec(sql);
  assert.equal((await row(unanswered)).archived_at, null, 'a restored lead is not archived again');
  assert.equal((await q(`select count(*)::int as n from inquiry_archive_logs where franchise_inquiry_id = $1`, [later]))[0].n, 1);
});

test('Lead History: newest first, found by source or concept, and the endorsements follow the concept filter', async () => {
  const older = await lead('Hana Historyone');
  await q(`update franchise_inquiries set source = 'walk_in', created_at = now() + interval '1 minute' where id = $1`, [older]);
  const newer = await lead('Hugo Historytwo');
  await q(`update franchise_inquiries set created_at = now() + interval '2 minutes' where id = $1`, [newer]);
  const history = async (query: string) => (await call('GET', `/inquiries?encoded_by_me=1&per_page=100${query}`, { token: marketing })).json.data.map((r: any) => Number(r.id));
  assert.deepEqual((await history('')).slice(0, 2), [newer, older]);
  const walkIn = await history('&search=walk%20in');
  assert.equal(walkIn.includes(older) && !walkIn.includes(newer), true);
  const [{ name }] = await q(`select name from brands where id = $1`, [brand.id]);
  assert.equal((await history(`&search=${encodeURIComponent(name)}`)).includes(newer), true);
  await log(newer, 'reached');
  assert.equal((await endorse(newer)).status, 200);
  const endorsed = async (brandId: number) => (await call('GET', `/inquiries/endorsement-history?brand_id=${brandId}`, { token: marketing })).json.data as any[];
  assert.deepEqual((await endorsed(brand.id)).filter((r) => r.lead_name === 'Hugo Historytwo').map((r) => r.source), ['facebook']);
  assert.equal((await endorsed(999999)).length, 0);
});

test('Admin does not see a lead, or hear about it, until Marketing endorses it', async () => {
  const id = await lead('Hana Hidden');
  const told = async () => (await q(`select n.type from system_notifications n where n.user_id = $1 and (n.data ->> 'inquiry_id')::bigint = $2`, [adminId, id])).map((n) => n.type);
  await log(id, 'reached');
  assert.equal((await list(admin)).some((r) => r.id === id), false);
  assert.equal((await list(admin, '&search=Hana')).length, 0, 'not by a search either');
  assert.equal((await call('GET', `/inquiries/${id}`, { token: admin })).status, 404);
  assert.deepEqual(await told(), []);
  assert.equal((await endorse(id)).status, 200);
  assert.equal((await list(admin)).find((r) => r.id === id).status, 'endorsed');
  assert.deepEqual(await told(), ['inquiry_endorsed']);
  assert.equal((await list(admin)).some((r) => r.status === 'new'), false);
});
