// Stage order since Dec 2026: 3. Application before 4. LOI & Site; the franchise agreement at stage 5
// (Agreement & Payment). The migration moves applicants of the redesigned flow that were at LOI & Site
// back to the Application (keeping what they did); earlier-process applicants stay; an approved stage is
// passed over later; earlier-process applicants at stage 5 count their agreement as an older record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADMIN, SALES, setup } from '../support/harness.ts';
import { nextOpenStage, STAGES } from '../../supabase/functions/api/services/redesign/stages.ts';

const { pg, call, login } = await setup();
const sales = await login(SALES);
await login(ADMIN);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const db = { query: q } as any;
const [salesUser] = await q(`select id from users where email = $1`, [SALES]);
const [brand] = await q(`select id from brands order by id limit 1`);
const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261207000001_application_before_loi.sql', import.meta.url), 'utf8');

async function person(name: string, stage: string, status = 'loi_submitted') {
  const [a] = await q(
    `insert into applicants (full_name, email, status, stage, preferred_brand_id, application_date, assigned_sales_user_id) values ($1, $2, $3, $4, $5, '2026-01-01', $6) returning id`,
    [name, `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, status, stage, brand.id, salesUser.id],
  );
  return Number(a.id);
}
const sub = (id: number, stage: string, state: string, older = false) =>
  q(`insert into applicant_stage_submissions (applicant_id, stage, state, reviewed_at, older_record) values ($1, $2, $3, now(), $4)`, [id, stage, state, older]);
const stageState = async (id: number, key: string) => {
  const r = await call('GET', `/pipeline/applicants/${id}`, { token: sales });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data.stages.find((s: any) => s.key === key);
};

test('order: Application is stage 3, LOI & Site stage 4, Agreement & Payment stage 5', () => {
  assert.deepEqual(STAGES.slice(0, 4), ['orientation', 'application', 'loi_site', 'payment']);
});

test('migration: redesigned-flow applicants at LOI & Site go back to the Application; earlier-process ones stay', async () => {
  const flow = await person('Flow Mover', 'loi_site');
  await sub(flow, 'orientation', 'approved');
  await sub(flow, 'loi_site', 'submitted');
  await q(`insert into applicant_links (applicant_id, stage, link_hash, email, expires_at) values ($1, 'loi_site', 'hash-flow-mover', 'flow.mover@example.com', now() + interval '7 days')`, [flow]);
  const older = await person('Older Stayer', 'loi_site');
  await sub(older, 'orientation', 'approved', true);
  const bare = await person('Bare Older', 'loi_site');
  await pg.exec(MIGRATION);
  const [f] = await q(`select stage from applicants where id = $1`, [flow]);
  assert.equal(f.stage, 'application', 'moved back to stage 3');
  assert.equal((await q(`select state from applicant_stage_submissions where applicant_id = $1 and stage = 'loi_site'`, [flow]))[0].state, 'submitted', 'its LOI & Site submission is kept');
  assert.ok((await q(`select revoked_at from applicant_links where applicant_id = $1`, [flow]))[0].revoked_at, 'its open LOI link is revoked');
  assert.equal((await q(`select count(*)::int as n from applicant_stage_histories where applicant_id = $1 and event = 'stage_entered' and to_stage = 'application'`, [flow]))[0].n, 1);
  for (const id of [older, bare]) {
    assert.equal((await q(`select stage from applicants where id = $1`, [id]))[0].stage, 'loi_site', 'earlier-process applicant stays');
    const [app] = await q(`select state, older_record from applicant_stage_submissions where applicant_id = $1 and stage = 'application'`, [id]);
    assert.deepEqual([app.state, app.older_record], ['approved', true]);
  }
  await pg.exec(MIGRATION);
  assert.equal((await q(`select count(*)::int as n from applicant_stage_histories where applicant_id = $1 and event = 'stage_entered' and to_stage = 'application'`, [flow]))[0].n, 1, 'running it again changes nothing');
});

test('an applicant whose LOI & Site was approved under the earlier order: shown done, and passed over after the Application', async () => {
  const id = await person('Earlier Order', 'application');
  await sub(id, 'orientation', 'approved');
  await sub(id, 'loi_site', 'approved');
  assert.equal((await stageState(id, 'loi_site')).state, 'done');
  assert.equal((await stageState(id, 'application')).state, 'current');
  assert.equal(await nextOpenStage(db, id, 'application'), 'payment');
  const fresh = await person('Fresh Applicant', 'application');
  await sub(fresh, 'orientation', 'approved');
  assert.equal(await nextOpenStage(db, fresh, 'application'), 'loi_site');
  assert.equal((await stageState(fresh, 'loi_site')).state, 'locked');
});

test('stage 5: the agreement is required, except for earlier-process applicants (older record)', async () => {
  const flow = await person('Needs Agreement', 'payment', 'payment_submitted');
  await sub(flow, 'orientation', 'approved'); await sub(flow, 'application', 'approved'); await sub(flow, 'loi_site', 'approved');
  const item = (await stageState(flow, 'payment')).items.find((i: any) => i.key === 'agreement');
  assert.equal(item.done, false);
  const list = await call('GET', '/pipeline/applicants', { token: sales });
  const row = list.json.data.rows.find((r: any) => r.id === flow);
  assert.equal(row.waiting_on, 'Applicant');
  assert.match(row.next_action, /^Franchise agreement/);
  const older = await person('Older Payer', 'payment', 'payment_submitted');
  const olderItem = (await stageState(older, 'payment')).items.find((i: any) => i.key === 'agreement');
  assert.equal(olderItem.done, true);
  assert.match(olderItem.detail, /Older record/);
});
