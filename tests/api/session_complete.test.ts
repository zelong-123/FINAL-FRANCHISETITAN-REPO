// Complete session: Sales logs the attendance and that alone sends the applicant to Admin; Admin
// verifies, or returns the log to Sales. Also the confirmed-email gate of Create applicant and the
// Main Office as the only venue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ADMIN, MARKETING, SALES, setup } from '../support/harness.ts';

const { pg, app, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const marketing = await login(MARKETING);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [salesUser] = await q(`select id from users where email = $1`, [SALES]);
const brands = await q(`select id, name from brands order by id limit 2`);
let n = 0;
const lead = async (over: any = {}) => {
  n += 1;
  const r = await call('POST', '/inquiries', { token: marketing, body: { lead_name: `Lead No${n}`, first_name: 'Lead', last_name: `No${n}`, phone: `0917555${String(1000 + n)}`, email: `lead${n}@example.test`, source: 'walk_in', preferred_brand_id: brands[0].id, origin: 'http://localhost:5173', ...over } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const id = Number(r.json.data.id);
  await call('POST', `/inquiries/${id}/follow-ups`, { token: marketing, body: { channel: 'call', outcome: 'reached', notes: 'Interested in a branch.' } });
  const e = await call('POST', `/inquiries/${id}/endorse`, { token: marketing, body: { flow: 'redesign' } });
  assert.equal(e.status, 200, JSON.stringify(e.json));
  return id;
};
const create = (id: number) => call('POST', `/inquiries/${id}/convert`, { token: admin, body: { flow: 'redesign', assigned_sales_user_id: salesUser.id } });
const confirm = async (email: string) => {
  const [mail] = await q(`select body from outbound_emails where to_email = $1 and kind = 'inquiry_confirmation' order by id desc limit 1`, [email]);
  const token = /inquire\/confirm\/([A-Za-z0-9_-]+)/.exec(mail.body)![1];
  return (await app.request('/api/v1/public/inquiries/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })).status;
};

test('Create applicant needs a confirmed email; a changed email must be confirmed again', async () => {
  const none = await lead({ email: null });
  assert.match(JSON.stringify((await create(none)).json.errors), /Add the email/);
  const added = await call('PUT', `/inquiries/${none}/email`, { token: marketing, body: { email: 'later@example.test', origin: 'http://x' } });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  assert.match(JSON.stringify((await create(none)).json.errors), /not confirmed yet/);
  assert.equal((await call('POST', `/inquiries/${none}/resend-confirmation`, { token: admin, body: {} })).status, 422, 'not twice within a minute');
  await q(`update outbound_emails set created_at = now() - interval '5 minutes'`);
  assert.equal((await call('POST', `/inquiries/${none}/resend-confirmation`, { token: admin, body: {} })).status, 200);
  assert.equal(await confirm('later@example.test'), 200);
  const changed = await call('PUT', `/inquiries/${none}/email`, { token: admin, body: { email: 'changed@example.test' } });
  assert.equal(changed.json.data.email_confirmed_at, null, 'the new address is not confirmed');
  assert.equal((await create(none)).status, 422);
  assert.equal(await confirm('changed@example.test'), 200);
  assert.equal((await create(none)).status, 201);
});

test('one email, one applicant; an email with a system account is refused', async () => {
  const twin = await lead({ email: 'changed@example.test', duplicate_reason: 'Same family email' });
  await confirm('changed@example.test');
  assert.match(JSON.stringify((await create(twin)).json.errors), /already uses this email/);
  const staff = await lead({ email: SALES });
  await confirm(SALES);
  assert.match(JSON.stringify((await create(staff)).json.errors), /already has a system account/);
});

const applicant = async () => { const id = await lead(); await confirm(`lead${n}@example.test`); const r = await create(id); assert.equal(r.status, 201, JSON.stringify(r.json)); return Number(r.json.data.id); };
const session = async (id: number, hoursAgo: number) => Number((await q(
  `insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, approval_status, scheduled_by_user_id, assigned_to_user_id)
   values ($1, 'orientation', 'Orientation/Tasting', now() - ($2 || ' hours')::interval, now() - ($2 || ' hours')::interval + interval '2 hours', 'confirmed', 'immediate', $3, $3) returning id`, [id, String(hoursAgo), salesUser.id]))[0].id);
const live = async (act: number, token = admin) => (await call('GET', '/pipeline/sessions', { token })).json.data.rows.find((r: any) => r.id === act);
const review = (id: number, body: any) => call('POST', `/pipeline/applicants/${id}/review`, { token: admin, body });

test('one save: Attended goes straight to Admin; Return opens the log again; Verify moves the applicant', async () => {
  const id = await applicant();
  const act = await session(id, 4); // ended 2 hours ago
  assert.equal((await live(act, sales)).live_status, 'Needs log');
  const logged = await call('POST', `/activities/${act}/log`, { token: sales, body: { attended: 'yes', selected_brand_id: brands[0].id } });
  assert.equal(logged.status, 200, JSON.stringify(logged.json));
  assert.equal((await q(`select state from applicant_stage_submissions where applicant_id = $1 and stage = 'orientation'`, [id]))[0].state, 'submitted');
  let row = await live(act);
  assert.deepEqual([row.live_status, row.late_log], ['Waiting for Admin', true]);
  assert.equal((await q(`select stage from applicants where id = $1`, [id]))[0].stage, 'orientation', 'only Admin moves the applicant');

  assert.equal((await review(id, { decision: 'return', remarks: 'Wrong brand was chosen' })).status, 200);
  row = await live(act, sales);
  assert.deepEqual([row.live_status, row.return_reason], ['Needs log', 'Wrong brand was chosen']);
  const again = await call('POST', `/activities/${act}/log`, { token: sales, body: { attended: 'yes', selected_brand_id: brands[1].id } });
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.equal((await review(id, { decision: 'approve' })).status, 200);
  const [a] = await q(`select stage, preferred_brand_id, brand_locked_at from applicants where id = $1`, [id]);
  assert.deepEqual([a.stage, Number(a.preferred_brand_id), Boolean(a.brand_locked_at)], ['application', Number(brands[1].id), true]);
});

test('after the next working day only Did Not Attend; an older log without a submission can still be verified', async () => {
  const id = await applicant();
  const act = await session(id, 200);
  assert.equal((await call('POST', `/activities/${act}/log`, { token: sales, body: { attended: 'yes', selected_brand_id: brands[0].id } })).status, 422);
  assert.equal((await call('POST', `/activities/${act}/log`, { token: sales, body: { attended: 'no', reason: 'Did not come' } })).status, 200);
  assert.equal((await q(`select count(*)::int as n from applicant_stage_submissions where applicant_id = $1`, [id]))[0].n, 0, 'Did Not Attend submits nothing');

  const old = await applicant();
  await call('POST', `/activities/${await session(old, 3)}/log`, { token: sales, body: { attended: 'yes', selected_brand_id: brands[0].id } });
  await q(`delete from applicant_stage_submissions where applicant_id = $1`, [old]);
  const ok = await review(old, { decision: 'approve' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
});

test('venue: Virtual is refused; the migration moves old records to the Main Office', async () => {
  const id = await applicant();
  const d = new Date(Date.now() + 14 * 86_400_000); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  const body = { applicant_id: id, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: `${d.toISOString().slice(0, 10)}T10:00`, duration_minutes: 120 };
  assert.equal((await call('POST', '/activities', { token: admin, body: { ...body, venue: 'Virtual' } })).status, 422);
  const booked = await call('POST', '/activities', { token: admin, body });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  assert.equal(booked.json.data.venue, 'Main Office (In-person)', 'the default');
  await q(`update activity_schedules set venue = 'Virtual', meeting_link = 'https://x' where id = $1`, [booked.json.data.id]);
  await q(`update franchise_inquiries set orientation_preference = 'online'`);
  await pg.exec(fs.readFileSync('supabase/migrations/20261226000001_main_office_only.sql', 'utf8'));
  assert.deepEqual((await q(`select venue, meeting_link from activity_schedules where id = $1`, [booked.json.data.id]))[0], { venue: 'Main Office (In-person)', meeting_link: null });
  assert.equal((await q(`select count(*)::int as n from franchise_inquiries where orientation_preference = 'online'`))[0].n, 0);
});

test('demo:shift: demo emails leave @gmail.com, only on an exact name and email match; nothing is sent to test domains', async () => {
  const { confirmDemoEmails, moveDemoEmails } = await import('../../supabase/seed/demo/shiftSessions.ts');
  const mk = (name: string, email: string) => q(`insert into franchise_inquiries (lead_name, email, phone, source, status, inquiry_date, preferred_brand_id) values ($1, $2, '09170009999', 'call', 'endorsed', current_date, $3) returning id`, [name, email, brands[0].id]);
  const [demo] = await mk('Marites Galang', 'marites.galang@gmail.com');
  const [real] = await mk('Marites Galang-Cruz', 'marites.galang@gmail.com');
  assert.equal(await moveDemoEmails({ query: q } as any), 1);
  assert.deepEqual(await confirmDemoEmails({ query: q } as any), ['Marites Galang']);
  const rows = await q(`select email, email_confirmed_at from franchise_inquiries where id = any($1::bigint[]) order by id`, [`{${demo.id},${real.id}}`]);
  assert.deepEqual(rows.map((r) => [r.email, Boolean(r.email_confirmed_at)]), [['marites.galang@demo.example.com', true], ['marites.galang@gmail.com', false]]);
});

test('an attended orientation of an applicant already past that stage is Verified: nothing is left for Admin', async () => {
  const [a] = await q(`insert into applicants (full_name, email, status, stage, stage_entered_at, application_date, applicant_code) values ('Past Stage', 'past@example.com', 'scheduled', 'training', now(), current_date, 'APL-PAST-1') returning id`);
  const [s] = await q(`insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, attended, scheduled_by_user_id) values ($1, 'orientation', 'Orientation/Tasting', now() - interval '3 days', now() - interval '70 hours', 'completed', true, $2) returning id`, [a.id, salesUser.id]);
  assert.equal(await live(Number(s.id)), undefined, 'not in the open list');
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(Date.now() - 3 * 86_400_000)).slice(0, 7);
  const done = (await call('GET', `/pipeline/sessions?completed=1&month=${month}`, { token: admin })).json.data.rows.find((r: any) => Number(r.id) === Number(s.id));
  assert.equal(done?.live_status, 'Verified', 'shown under Show completed');
  await q(`update applicants set stage = 'orientation' where id = $1`, [a.id]);
  assert.equal((await live(Number(s.id))).live_status, 'Waiting for Admin', 'still at Orientation: Admin verifies it');
});

test('Edit: until Admin verifies it, Sales corrects the brand, or changes Attended to Did Not Attend', async () => {
  const id = await applicant();
  const act = await session(id, 4);
  const log = (body: any) => call('POST', `/activities/${act}/log`, { token: sales, body });
  const state = async () => (await q(`select state from applicant_stage_submissions where applicant_id = $1 and stage = 'orientation'`, [id]))[0].state;
  assert.equal((await log({ attended: 'yes', selected_brand_id: brands[0].id })).status, 200);
  assert.equal((await log({ attended: 'yes', selected_brand_id: brands[1].id })).status, 200);
  assert.deepEqual([(await live(act)).live_status, Number((await live(act)).preferred_brand_id), await state()], ['Waiting for Admin', Number(brands[1].id), 'submitted']);

  const no = await log({ attended: 'no', reason: 'Marked by mistake' });
  assert.equal(no.status, 200, JSON.stringify(no.json));
  assert.deepEqual([(await live(act)).live_status, await state()], ['Did Not Attend', 'draft']);
  assert.equal((await review(id, { decision: 'approve' })).status, 422, 'nothing is left to verify');

  assert.equal((await log({ attended: 'yes', selected_brand_id: brands[1].id })).status, 200);
  assert.equal((await review(id, { decision: 'approve' })).status, 200);
  assert.equal((await log({ attended: 'no', reason: 'Too late to change' })).status, 422, 'verified: closed');
});
