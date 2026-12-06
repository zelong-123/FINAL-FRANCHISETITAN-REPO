// The redesign sample data (local dev and the live demo) walks every applicant through the API in the
// current stage order: Orientation → Application → LOI & Site → Agreement & Payment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from '../support/harness.ts';
import { seedRedesignDemo } from '../../supabase/seed/redesignDemo.ts';

const { pg, app, login } = await setup();
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];

test('sample applicants land at the right stages', async () => {
  const result = await seedRedesignDemo({ query: q } as any, app as any, { tokenFor: (email: string) => login(email) });
  assert.equal(result.applicants, 10);
  const at = async (name: string) => (await q(`select stage from applicants where full_name = $1`, [name]))[0]?.stage;
  for (const [name, stage] of [['Carlo Mendoza', 'orientation'], ['Pamela Cruz', 'orientation'], ['Wendy Chua', 'orientation'],
    ['Nina Valdez', 'application'], ['Irene Bernardo', 'application'], ['Xavier Jimenez', 'application'],
    ['Ramon Aquino', 'loi_site'], ['Zaldy Ferrer', 'loi_site'], ['Liza Ramos', 'payment']]) {
    assert.equal(await at(name), stage, name);
  }
  const sub = async (name: string, stage: string) => (await q(`select s.state from applicant_stage_submissions s join applicants a on a.id = s.applicant_id where a.full_name = $1 and s.stage = $2`, [name, stage]))[0]?.state;
  assert.equal(await sub('Xavier Jimenez', 'application'), 'submitted', 'waiting for Admin');
  assert.equal(await sub('Zaldy Ferrer', 'loi_site'), 'submitted', 'waiting for Admin');
  assert.equal(await sub('Liza Ramos', 'loi_site'), 'approved');
  assert.equal((await q(`select count(*)::int as n from applicant_links l join applicants a on a.id = l.applicant_id where a.full_name = 'Liza Ramos' and l.stage = 'payment'`))[0].n, 1, 'agreement link sent');
});
