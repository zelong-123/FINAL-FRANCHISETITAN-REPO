import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchHealth, branchStatus, countTone, getBranchDisplay, sortNeedsAttention } from '../components/branches/branchDisplay.js';

const b = (name, city, label, brand) => getBranchDisplay({ name, city, location_label: label, brand: { name: brand } }, brand);

test('the title says the brand and the city once', () => {
  assert.deepEqual(b('Kkopi Makati City – Poblacion', 'Makati City', 'Makati City, Metro Manila (NCR)', 'Kkopi'), { title: 'Makati City – Poblacion', subtitle: 'Metro Manila (NCR)', fullName: 'Kkopi Makati City – Poblacion' });
  assert.equal(b('Kkopi Bacoor – Molino III', 'Bacoor City', 'Bacoor City, Cavite', 'Kkopi').title, 'Bacoor City – Molino III');
  assert.equal(b('[DEMO] Kkopi · Makati', 'Makati', 'Makati, Metro Manila', 'Kkopi').title, 'Makati');
  assert.equal(b('La Pasta Marikina City – Concepcion Uno', null, 'Marikina City, Metro Manila (NCR)', 'La Pasta').title, 'Marikina City – Concepcion Uno');
  assert.equal(b('Kkopi Imus City – Alapan I-A', 'Imus City', 'Imus City, Cavite', 'Kkopi').title, 'Imus City – Alapan I-A');
  assert.equal(b('Makati City Poblacion', 'Makati City', 'Makati City, Metro Manila', 'Kkopi').title, 'Makati City – Poblacion');
});
test('odd names never come out empty', () => {
  assert.deepEqual(b('Kkopi', null, null, 'Kkopi'), { title: 'Kkopi', subtitle: 'Location not set', fullName: 'Kkopi' });
  assert.equal(b('Kkopitan Corner', null, null, 'Kkopi').title, 'Kkopitan Corner', 'a name that only starts like the brand is kept');
  assert.equal(getBranchDisplay(null).title, 'Branch');
});
test('needs attention first, oldest count first in each group', () => {
  const day = (n) => new Date(Date.now() - n * 86400e3).toISOString();
  const list = [{ id: 1, stock_status: 'ok', last_count_at: day(1) }, { id: 2, stock_status: 'critical', last_count_at: day(1) }, { id: 3, stock_status: 'critical', last_count_at: day(9) }, { id: 4, stock_status: 'low', archived_at: day(1) }, { id: 5, stock_status: 'low', last_count_at: null }];
  assert.deepEqual(sortNeedsAttention(list).map((x) => x.id), [3, 2, 5, 1, 4]);
  assert.equal(branchStatus({ stock_status: 'out' }).label, 'Critical');
  assert.deepEqual(branchHealth({ materials_count: 15, low_stock_count: 1, critical_stock_count: 4, out_of_stock_count: 1 }), { total: 15, low: 1, critical: 5, ok: 9 });
  assert.match(countTone(day(1)), /text-text/); assert.match(countTone(day(3)), /amber/); assert.match(countTone(day(15)), /red/); assert.match(countTone(null), /red/);
});
