// The Applicant record and Activities & Schedule say the same thing about a session: one live status
// (sessionStatus) for both, the record's Session card offers a new booking only when nothing is open,
// and the demo's past open sessions move ahead by whole weeks (shiftOpenSessions).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, SALES, setup } from '../support/harness.ts';
import { sessionActions, sessionStatus } from '../../supabase/functions/api/services/redesign/stages.ts';
import { fixStageDates, setDemoStageDays, shiftOpenSessions } from '../../supabase/seed/demo/shiftSessions.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const db = { query: q } as any;
const [salesUser] = await q(`select id from users where email = $1`, [SALES]);
const [brand] = await q(`select id from brands order by id limit 1`);
const H = 3600_000;

async function person(name: string) {
  const [a] = await q(
    `insert into applicants (full_name, status, stage, preferred_brand_id, application_date, assigned_sales_user_id) values ($1, 'scheduled', 'orientation', $2, '2026-01-01', $3) returning id`,
    [name, brand.id, salesUser.id],
  );
  return Number(a.id);
}
const book = async (id: number, startMs: number, status = 'confirmed') => Number((await q(
  `insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id, assigned_to_user_id, venue)
   values ($1, 'orientation', 'Orientation/Tasting', $2, $3, $4, $5, $5, 'Head office') returning id`,
  [id, new Date(startMs).toISOString(), new Date(startMs + 2 * H).toISOString(), status, salesUser.id]))[0].id);
const record = async (id: number) => {
  const r = await call('GET', `/pipeline/applicants/${id}`, { token: sales });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data.stages.find((s: any) => s.key === 'orientation');
};

test('live status: the same rule everywhere (not logged by the end of the next working day → Log overdue)', () => {
  const now = Date.now();
  const row = (startMs: number, extra = {}) => ({ starts_at: new Date(startMs).toISOString(), ends_at: new Date(startMs + 2 * H).toISOString(), status: 'confirmed', approval_status: 'immediate', ...extra });
  assert.equal(sessionStatus(row(now + H)), 'Scheduled');
  assert.equal(sessionStatus(row(now - H)), 'In session');
  assert.equal(sessionStatus(row(now - 2.5 * H)), 'Needs log');
  assert.equal(sessionStatus(row(now - 4 * H)), 'Needs log', 'later the same day it can still be logged as Attended');
  assert.equal(sessionStatus(row(now - 200 * H)), 'Log overdue');
  assert.equal(sessionStatus(row(now - 200 * H, { review_status: 'returned' })), 'Needs log', 'returned by Admin: open again for Sales');
  // Friday 9-11 AM, Manila: Attended until Monday night, not on Tuesday.
  const friday = { starts_at: '2027-01-08T01:00:00Z', ends_at: '2027-01-08T03:00:00Z', status: 'confirmed', approval_status: 'immediate' };
  assert.equal(sessionStatus(friday, Date.parse('2027-01-11T15:30:00Z')), 'Needs log');
  assert.equal(sessionStatus(friday, Date.parse('2027-01-11T16:30:00Z')), 'Log overdue');
  assert.equal(sessionStatus(row(now - 4 * H, { status: 'no_show' })), 'Did Not Attend');
  assert.equal(sessionStatus(row(now - 4 * H, { status: 'completed' })), 'Waiting for Admin');
  assert.equal(sessionStatus(row(now + H, { approval_status: 'pending_admin' })), 'Awaiting approval');
  assert.deepEqual(sessionActions(null), { id: null, status: 'Not booked', starts_at: null, can_book: true, can_log: false });
});

test('record: no new booking while one is open; checklist and Pipeline agree', async () => {
  const id = await person('Faith Record');
  let st = await record(id);
  assert.equal(st.session.can_book, true, 'nothing booked: Book shows');

  const act = await book(id, Date.now() - 200 * H); // a past booking nobody logged
  st = await record(id);
  assert.equal(st.session.status, 'Log overdue');
  assert.equal(st.session.can_book, false, 'an open booking hides Book in the Master schedule');
  assert.equal(st.session.can_log, true);
  assert.equal(st.items[0].done, false, 'not ticked while unlogged');
  assert.match(st.items[0].detail, /^Log overdue/);
  assert.equal(st.items[1].done, false, 'the brand is not ticked before Attended is logged');
  const list = await call('GET', '/pipeline/sessions', { token: sales });
  assert.equal(list.json.data.rows.find((r: any) => r.id === act).live_status, 'Log overdue', 'the Pipeline list says the same');

  const dup = await call('POST', '/activities', { token: admin, body: { applicant_id: id, activity_type: 'orientation', title: 'x', starts_at: new Date(Date.now() + 200 * H).toISOString(), duration_minutes: 120 } });
  assert.equal(dup.status, 422, 'the API refuses a second open booking too');

  const late = await call('POST', `/activities/${act}/log`, { token: sales, body: { attended: 'no', reason: 'Called twice, no answer' } });
  assert.equal(late.status, 200, JSON.stringify(late.json));
  st = await record(id);
  assert.equal(st.session.status, 'Did Not Attend');
  assert.equal(st.session.can_book, true, 'after Did Not Attend a new date can be booked');
  const row = (await call('GET', '/pipeline/sessions', { token: sales })).json.data.rows.find((r: any) => r.id === act);
  assert.equal(row.rebooked, false);
  await book(id, Date.now() + 100 * H);
  st = await record(id);
  assert.equal(st.session.status, 'Scheduled');
  assert.equal(st.session.can_book, false);
  assert.equal((await call('GET', '/pipeline/sessions', { token: sales })).json.data.rows.find((r: any) => r.id === act).rebooked, true, 'the Did Not Attend row knows a new date is booked');
});

test('demo: past open sessions move ahead by whole weeks; logged ones and the kept example stay', async () => {
  const a = await person('Shift One');
  const b = await person('Shift Two');
  const w = await person('Wendy Chua');
  const old = Date.now() - 20 * 24 * H;
  const open = await book(a, old);
  const logged = await book(b, old, 'completed');
  const kept = await book(w, Date.now() - 30 * H);
  const [before] = await q(`select starts_at from activity_schedules where id = $1`, [open]);
  const r = await shiftOpenSessions(db);
  assert.ok(r.weeks >= 3 && r.activities >= 1);
  const [after] = await q(`select starts_at, ends_at from activity_schedules where id = $1`, [open]);
  assert.ok(new Date(after.starts_at).getTime() > Date.now(), 'now in the future');
  const moved = (new Date(after.starts_at).getTime() - new Date(before.starts_at).getTime()) / (24 * H);
  assert.equal(moved % 7, 0, 'by whole weeks: same weekday and time');
  assert.equal(new Date(after.ends_at).getTime() - new Date(after.starts_at).getTime(), 2 * H);
  assert.equal(new Date((await q(`select starts_at from activity_schedules where id = $1`, [logged]))[0].starts_at).getTime(), old, 'logged: unchanged');
  assert.ok(new Date((await q(`select starts_at from activity_schedules where id = $1`, [kept]))[0].starts_at).getTime() < Date.now(), 'kept example: unchanged');
});

test('demo: days in stage of older-way rows count from their creation, not from the seeding moment', async () => {
  const [a] = await q(`insert into applicants (full_name, status, preferred_brand_id, application_date, assigned_sales_user_id, created_at) values ('Old Way', 'scheduled', $1, '2026-01-01', $2, now() - interval '20 days') returning id, stage, stage_entered_at`, [brand.id, salesUser.id]);
  assert.equal(a.stage, 'orientation');
  assert.ok(Date.now() - new Date(a.stage_entered_at).getTime() < 60_000, 'the trigger stamps the insert time');
  const id = await person('Moved Properly');
  await q(`insert into applicant_stage_histories (applicant_id, from_stage, to_stage, changed_at, event) values ($1, 'orientation', 'orientation', now(), 'stage_entered')`, [id]);
  const [before] = await q(`select stage_entered_at from applicants where id = $1`, [id]);
  assert.ok(await fixStageDates(db) >= 1);
  const [after] = await q(`select stage_entered_at from applicants where id = $1`, [a.id]);
  assert.ok(Date.now() - new Date(after.stage_entered_at).getTime() > 19 * 24 * H, 'now counted from creation');
  assert.equal(new Date((await q(`select stage_entered_at from applicants where id = $1`, [id]))[0].stage_entered_at).getTime(), new Date(before.stage_entered_at).getTime(), 'moved by the flow: unchanged');
});

test('Overdue and Stalled count the days in the current stage; a logged contact clears them; days as applicant count from creation', async () => {
  const id = await person('Clock Person');
  const row = async () => (await call('GET', '/pipeline/applicants?stage=all&everything=1', { token: admin })).json.data.rows.find((r: any) => r.id === id);
  await q(`update applicants set created_at = now() - interval '60 days', stage_entered_at = now() - interval '3 days' where id = $1`, [id]);
  let r = await row();
  assert.deepEqual([r.days_in_stage, r.days_as_applicant, r.flag], [3, 60, null], 'old applicant, new stage: not late');
  await q(`insert into follow_ups (followable_type, followable_id, user_id, actor_role, contacted_at, channel, outcome, notes) values ('applicant', $1, $2, 'sales', now() - interval '30 days', 'call', 'reached', 'Earlier stage')`, [id, salesUser.id]);
  assert.equal((await row()).flag, null, 'a contact from an earlier stage does not make it late');
  await q(`update applicants set stage_entered_at = now() - interval '9 days' where id = $1`, [id]);
  assert.equal((await row()).flag, 'Overdue');
  await q(`update applicants set stage_entered_at = now() - interval '15 days' where id = $1`, [id]);
  assert.equal((await row()).flag, 'Stalled');
  const one = (await call('GET', `/pipeline/applicants/${id}`, { token: admin })).json.data;
  r = await row();
  for (const k of ['flag', 'days_in_stage', 'days_as_applicant', 'waiting_on', 'next_action', 'checklist']) assert.deepEqual(r[k], one[k], `the list and the record agree on ${k}`);
  assert.equal((await call('POST', `/applicants/${id}/follow-ups`, { token: sales, body: { channel: 'viber', outcome: 'reached', notes: '', contacted_at: new Date().toISOString(), contact_log: true } })).status, 201);
  r = await row();
  assert.deepEqual([r.flag, r.days_in_stage], [null, 15], 'the contact clears the flag; the days in stage stay');
});

test('demo: open applicants get 1 to 5 days in their stage, the examples stay Overdue and Stalled; running it again changes nothing', async () => {
  const late = await person('Late Demo');
  await q(`update applicants set created_at = now() - interval '60 days', stage_entered_at = now() - interval '30 days' where id = $1`, [late]);
  const ramon = await person('Ramon Del Rosario');
  await q(`update applicants set created_at = now() - interval '60 days', stage_entered_at = now() - interval '40 days' where id = $1`, [ramon]);
  const recent = await person('Recent Demo');
  await q(`update applicants set created_at = now() - interval '2 days', stage_entered_at = now() - interval '2 days' where id = $1`, [recent]);
  const changed = await setDemoStageDays(db);
  const days = async (id: number) => (await q(`select floor(extract(epoch from (now() - stage_entered_at)) / 86400)::int as d from applicants where id = $1`, [id]))[0].d;
  assert.ok((await days(late)) >= 1 && (await days(late)) <= 5);
  assert.equal(await days(ramon), 9);
  assert.equal(await days(recent), 2, 'already in range: unchanged');
  assert.ok(!changed.some((x: any) => Number(x.id) === Number(recent)));
  assert.equal((await setDemoStageDays(db)).length, 0);
});
