import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { groupByDay, notificationPage, notificationTarget, notificationTime } from './notificationRoutes.js';

const api = new URL('../../supabase/functions/api/', import.meta.url);
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(new URL(`${f.name}/`, dir)) : f.name.endsWith('.ts') ? [new URL(f.name, dir)] : []));

test('every kind of notification the API sends leads somewhere', () => {
  const found = new Set();
  for (const file of files(api)) {
    const text = readFileSync(file, 'utf8');
    for (const call of text.matchAll(/\bnotify(?:User|Roles|AssignedSales|Sales|Branch)\(([\s\S]{0,260})/g)) {
      for (const [, type] of call[1].matchAll(/'([a-z]+(?:_[a-z]+)+)'/g)) if (!/_(id|key|by|at)$/.test(type)) found.add(type);
    }
  }
  for (const type of ['clearance_submitted', 'stage_submitted', 'production_voided', 'id_name_mismatch', 'follow_up_due']) assert.ok(found.has(type), `${type} was read from the code`);
  const data = { applicant_id: 7 };
  const lost = [...found].filter((type) => !notificationTarget({ type, data })?.path);
  assert.deepEqual(lost, []);
  for (const type of ['clearance_confirm', 'clearance_return', 'stage_approved', 'stage_returned', 'stage_rejected', 'loi_signed', 'agreement_signed']) assert.equal(notificationTarget({ type, data }).path, '/applicants/7');
});

test('the record in the data is opened, on its own page', () => {
  const to = (type, data) => { const t = notificationTarget({ type, data }); return [t.page, t.path, t.state]; };
  assert.deepEqual(to('stage_submitted', { applicant_id: 520, stage: 'loi_site' }), ['/applicants', '/applicants/520', null]);
  assert.deepEqual(to('applicant_activity_completed', { applicant_id: 5, activity_id: 9 }), ['/applicants', '/applicants/5', null]);
  assert.deepEqual(to('inquiry_endorsed', { inquiry_id: 3 }), ['/inquiries', '/inquiries', { focusInquiryId: 3 }]);
  assert.deepEqual(to('follow_up_due', { inquiry_id: 3 }), ['/inquiries', '/inquiries', { focusInquiryId: 3 }]);
  assert.deepEqual(to('schedule_pending_approval', { activity_id: 9, applicant_id: 5 }), ['/activities', '/activities?applicant=5', { focusActivityId: 9, focusApplicantId: 5 }]);
  assert.deepEqual(to('supply_request_overdue', { supply_request_id: 4 }), ['/supply-requests', '/supply-requests', { focusSupplyRequestId: 4 }]);
  assert.deepEqual(to('branch_low_stock', { location_id: 2, branch_sale_id: 8 }), ['/branches', '/branches', { focusBranch: { id: 2, code: null } }]);
  assert.deepEqual(to('production_voided', { branch_code: 'KKP-01' }), ['/branches', '/branches', { focusBranch: { id: null, code: 'KKP-01' } }]);
  assert.deepEqual(to('applicant_unassigned', { applicant_id: 5 }), ['/applicants', '/applicants', null]);
  assert.equal(notificationPage({ type: 'something_else' }), null);
  assert.equal(notificationPage(null), null);
});

test('groups by day and shows the time', () => {
  const now = new Date('2026-12-30T01:00:00Z');
  const at = (id, created_at) => ({ id, created_at });
  const groups = groupByDay([at(1, '2026-12-29T17:00:00Z'), at(2, '2026-12-29T15:22:00Z'), at(3, '2026-12-12T02:00:00Z')], now);
  assert.deepEqual(groups.map((g) => [g.label, g.items.map((i) => i.id)]), [['Today', [1]], ['Yesterday', [2]], ['Earlier', [3]]]);
  assert.equal(notificationTime('2026-12-29T15:22:00Z', now), '11:22 PM');
  assert.equal(notificationTime('2026-12-12T02:00:00Z', now), 'Dec 12');
  assert.equal(notificationTime('2025-12-12T02:00:00Z', now), 'Dec 12, 2025');
});
