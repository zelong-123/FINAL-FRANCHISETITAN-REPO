// The redefense demo data: papers for the stages already passed, people ready at every stage, a session on every
// working day, and one session of each kind at the exact time. Everything is checked through the same rules the system uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from '../support/harness.ts';
import { addReadyPeople, bookDefenseDays, context, fillPapers, placeAt, READY_PEOPLE, sampleSignature, settlePast, uploadReadyFiles } from '../../supabase/seed/demo/defenseReady.ts';
import { addDays, addWorkingDays, isWorkingDay, manilaDate } from '../../supabase/functions/api/services/workingDays.ts';

const { pg, app, login, files } = await setup() as any;
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const db = { query: q } as any;
await q(`insert into users (role_id, full_name, email, account_status) select id, 'Herald Sales', 'heraldc3.23@gmail.com', 'active' from roles where name = 'sales'`);
const x = await context(db, await uploadReadyFiles(files));
const admin = await login('admin@franchisetitan.local');
const api = async (method: string, path: string, token: string, body?: unknown) => {
  const r = await app.request(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) as any };
};
const older = async (name: string, status: string, passed: string[], extra = '') => {
  const [a] = await q(`insert into applicants (full_name, email, phone, status, milestones, preferred_brand_id, application_date, assigned_sales_user_id, created_at, approved_at)
    values ($1, $2, '09171234567', $3, '{"orientation_attended": true}', (select id from brands order by id limit 1), '2026-09-01', $4, '2026-09-01T02:00:00Z', ${extra || 'null'}) returning id`,
  [name, `${name.toLowerCase().replace(/ /g, '.')}@demo.example.com`, status, x.sales.id]);
  for (const s of passed) await q(`insert into applicant_stage_submissions (applicant_id, stage, state, reviewed_at, older_record) values ($1, $2, 'approved', now(), true) on conflict do nothing`, [a.id, s]);
  return Number(a.id);
};
const ids = {
  gemma: await older('Gemma Velasco', 'for_approval', ['orientation', 'application', 'loi_site', 'payment', 'training'], `'2026-10-20T02:00:00Z'`),
  abigail: await older('Abigail Santos', 'loi_submitted', ['orientation', 'application']),
  owner: await older('Dennis Aquino', 'active_franchisee', ['orientation', 'application', 'loi_site', 'payment', 'training', 'activation'], `'2026-10-20T02:00:00Z'`),
};
const stranger = (await q(`insert into applicants (full_name, email, status, application_date, milestones) values ('Real Person', 'real@gmail.com', 'loi_submitted', current_date, '{"orientation_attended": true}') returning id`))[0].id;

test('every stage already passed has its papers, in the order of the days', async () => {
  assert.equal((await fillPapers(x)).length, 3);
  for (const id of [ids.gemma, ids.owner]) {
    assert.equal((await q(`select count(*)::int as n from applicant_stage_submissions where applicant_id = $1 and (older_record or state <> 'approved')`, [id]))[0].n, 0);
    const papers = await q(`select kind, signed_at from signed_documents where applicant_id = $1 order by signed_at`, [id]);
    assert.deepEqual(papers.map((p) => p.kind), ['application', 'loi', 'agreement']);
    assert.ok(papers.every((p) => new Date(p.signed_at) < new Date('2026-10-20T02:00:00Z')));
    assert.equal((await q(`select state from payment_clearances where applicant_id = $1`, [id]))[0].state, 'confirmed');
    assert.equal(Object.keys((await q(`select site from applicants where id = $1`, [id]))[0].site.photos).length, 4);
  }
  assert.equal((await q(`select count(*)::int as n from signed_documents where applicant_id = $1`, [stranger]))[0].n, 0, 'real people are never filled');
  assert.equal((await fillPapers(x)).length, 0, 'running it again changes nothing');
});

test('Admin opens the files and approves the stage that was left waiting', async () => {
  const record = (await api('GET', `/pipeline/applicants/${ids.abigail}`, admin)).body.data;
  assert.equal(record.submission?.state ?? record.stages?.find((s: any) => s.key === 'loi_site')?.state, 'submitted');
  assert.equal(record.review.files.length, 5);
  for (const f of record.review.files) await app.request(`/api/v1${f.kind === 'signed' ? `/pipeline/applicants/${ids.abigail}/signed/${f.id}` : `/applicants/${ids.abigail}/documents/${f.id}/download`}`, { headers: { authorization: `Bearer ${admin}` } });
  const done = await api('POST', `/pipeline/applicants/${ids.abigail}/review`, admin, { decision: 'approve' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
});

let days: string[] = [];
test('new people at every stage, and a session on every working day for three weeks', async () => {
  assert.equal((await addReadyPeople(x)).length, READY_PEOPLE.length);
  assert.equal((await addReadyPeople(x)).length, 0);
  await bookDefenseDays(x);
  assert.equal((await bookDefenseDays(x)).length, 0, 'nobody is booked twice');
  const live = await q(`select s.*, (select count(*)::int from schedule_session_participants p where p.session_id = s.id) as seats from schedule_sessions s where s.status = 'confirmed' and s.start_at > now() order by s.start_at`);
  days = [...new Set(live.map((s) => manilaDate(new Date(s.start_at))))];
  assert.ok(live.every((s) => s.seats >= 1 && s.seats <= (s.activity_type === 'training' ? 1 : 5)));
  assert.ok(days.every(isWorkingDay));
  assert.equal(live.filter((s) => s.activity_type === 'training').length, 7);
  for (let d = days[0], n = 0; n < 15; n += 1, d = addWorkingDays(d, 1)) {
    // The days whose only people are older demo applicants are not in this small database.
    if (!days.includes(d)) assert.ok([4, 7].includes(n), `no session on ${d}`);
  }
  for (const s of live) for (const o of live) {
    if (s.id === o.id || String(s.handler_id) !== String(o.handler_id)) continue;
    assert.ok(new Date(s.start_at).getTime() >= new Date(o.end_at).getTime() + 3_600_000 || new Date(o.start_at).getTime() >= new Date(s.end_at).getTime() + 3_600_000, 'one hour between two sessions of one Sales user');
  }
});

test('one Orientation and one Training move to the exact time of the redefense', async () => {
  await assert.rejects(placeAt(x, '2027-01-16', '14:00'), /not a working day/);
  const day = days[6];
  const placed = await placeAt(x, day, '14:30');
  assert.equal(placed.length, 2);
  const at = await q(`select activity_type, to_char(start_at at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI') as t from schedule_sessions where status = 'confirmed' and start_at > now()`);
  assert.ok(at.some((s) => s.activity_type === 'orientation' && s.t === `${day} 14:30`), JSON.stringify(placed));
  assert.ok(at.some((s) => s.activity_type === 'training' && s.t === `${day} 14:00`), 'a 3-hour training has to start at 2:00 PM');
  assert.ok((await placeAt(x, day, '14:30')).every((r) => r.note === 'already there'));
  assert.equal((await q(`select count(*)::int as n from activity_schedules a join schedule_session_participants p on p.activity_schedule_id = a.id join schedule_sessions s on s.id = p.session_id where a.starts_at <> s.start_at`))[0].n, 0);
});

test('on the day, Sales completes the session and Admin approves the stage', async () => {
  const sales = await login('sales@franchisetitan.local');
  for (const [name, type, next] of [['Ulysses Padilla', 'orientation', 'application'], ['Franco Delgado', 'training', 'activation']]) {
    const [act] = await q(`select s.id, s.applicant_id, a.preferred_brand_id from activity_schedules s join applicants a on a.id = s.applicant_id where a.full_name = $1 and s.activity_type = $2 and s.status = 'confirmed'`, [name, type]);
    await q(`update activity_schedules set starts_at = now() - interval '30 minutes', ends_at = now() + interval '90 minutes' where id = $1`, [act.id]);
    const logged = await api('POST', `/activities/${act.id}/log`, sales, { attended: 'yes', ...(type === 'orientation' ? { selected_brand_id: act.preferred_brand_id } : {}) });
    assert.equal(logged.status, 200, JSON.stringify(logged.body));
    const approved = await api('POST', `/pipeline/applicants/${act.applicant_id}/review`, admin, { decision: 'approve' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal((await q(`select stage from applicants where id = $1`, [act.applicant_id]))[0].stage, next);
  }
});

test('sessions that are over and never logged: attended, the latest of each kind left for Admin', async () => {
  const later = new Date(`${addDays(days.at(-1)!, 7)}T10:00:00+08:00`);
  const rows = await settlePast(x, later);
  assert.ok(rows.length > 10);
  assert.equal(rows.filter((r) => r.result.includes('waiting')).length, 2);
  assert.equal((await q(`select count(*)::int as n from activity_schedules where status = 'confirmed'`))[0].n, 0);
  assert.equal((await q(`select stage from applicants where full_name = 'Nathan Quizon'`))[0].stage, 'application');
  assert.equal((await q(`select stage from applicants where full_name = 'Alyssa Monteverde'`))[0].stage, 'activation');
});

test('each name has its own signature, always the same', () => {
  assert.equal(sampleSignature('Gemma Velasco'), sampleSignature('Gemma Velasco'));
  assert.notEqual(sampleSignature('Gemma Velasco'), sampleSignature('Abigail Santos'));
  assert.ok(sampleSignature('Gemma Velasco').length > 1500);
});
