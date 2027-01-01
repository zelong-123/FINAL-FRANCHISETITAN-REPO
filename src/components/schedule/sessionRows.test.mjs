import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearDay, timeNote, timeRange } from './sessionRows.js';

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

test('the note beside the date: past, now and upcoming', () => {
  const note = (from, to, now) => timeNote(`${from}:00+08:00`, `${to}:00+08:00`, Date.parse(`${now}:00+08:00`));
  const [from, to] = ['2026-12-30T07:45', '2026-12-30T09:45'];
  assert.equal(note(from, to, '2026-12-30T10:50'), 'Ended 1 hr ago');
  assert.equal(note(from, to, '2026-12-30T12:45'), 'Ended 3 hrs ago');
  assert.equal(note(from, to, '2027-01-02T10:00'), 'Ended 3 days ago');
  assert.equal(note(from, to, '2026-12-30T09:05'), 'Ends in 40 min');
  assert.equal(note(from, to, '2026-12-30T05:45'), 'Starts in 2 hrs');
  assert.match(note('2026-12-31T10:00', '2026-12-31T12:00', '2026-12-30T23:30'), /Thu, Dec 31/);
  assert.equal(note('2027-01-05T13:00', '2027-01-05T15:00', '2026-12-30T23:30'), 'In 6 days');
});
