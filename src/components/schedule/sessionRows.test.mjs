import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearDay, timeRange } from './sessionRows.js';

test('the time range says AM or PM once when both share it', () => {
  assert.equal(timeRange('2026-12-30T07:45:00+08:00', '2026-12-30T09:45:00+08:00').replace(/\s/g, ' ').toUpperCase(), '7:45 – 9:45 AM');
  assert.equal(timeRange('2026-12-31T10:00:00+08:00', '2026-12-31T12:00:00+08:00').replace(/\s/g, ' ').toUpperCase(), '10:00 AM – 12:00 PM');
});

test('near days have a name, in Manila time', () => {
  const now = Date.parse('2026-12-30T23:30:00+08:00');
  assert.equal(nearDay('2026-12-30T01:00:00+08:00', now), 'Today');
  assert.equal(nearDay('2026-12-31T10:00:00+08:00', now), 'Tomorrow');
  assert.equal(nearDay('2026-12-29T10:00:00+08:00', now), 'Yesterday');
  assert.match(nearDay('2027-01-05T13:00:00+08:00', now), /Jan 5, 2027$/);
});
