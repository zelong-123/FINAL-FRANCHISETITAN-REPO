import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presetRange, rangeLabel, rangeProblem } from './dateRanges.js';

test('presets, problems and labels of a date range', () => {
  const today = new Date(2026, 11, 31);
  assert.deepEqual(presetRange('12m', today), { from: '2026-01-01', to: '2026-12-31', preset: '12m' });
  assert.equal(presetRange('90d', today).from, '2026-10-03');
  assert.equal(rangeProblem('2026-02-01', '2026-01-01'), 'The start must be before the end.');
  assert.equal(rangeProblem('', '2026-01-01'), 'Choose both dates.');
  assert.equal(rangeProblem('2024-01-01', '2026-12-30'), '');
  assert.equal(rangeProblem('2024-01-01', '2026-12-31'), 'Choose 36 months or less.');
  assert.equal(rangeLabel({ from: '2026-10-01', to: '2026-12-29', preset: 'custom' }), 'Oct 1 – Dec 29, 2026');
  assert.equal(rangeLabel({ from: '2025-12-01', to: '2026-01-05', preset: 'custom' }), 'Dec 1, 2025 – Jan 5, 2026');
  assert.equal(rangeLabel(presetRange('30d', today)), '30 days');
});
