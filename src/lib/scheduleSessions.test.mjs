// Run with: node --test src/lib/scheduleSessions.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMinutes, brandCheck, isBeforeScheduledDay, manilaIso, minutesBetween, participantDidNotAttend, sessionDidNotAttend, sessionPhase, sessionPayload, splitManila } from './scheduleSessions.js';

test('Manila time round trip', () => {
  assert.equal(manilaIso('2026-11-16', '13:00'), '2026-11-16T13:00:00+08:00');
  assert.deepEqual(splitManila('2026-11-16T05:00:00Z'), { date: '2026-11-16', time: '13:00' });
  assert.equal(manilaIso('', '13:00'), '');
});

test('did not attend: No Show seats, and live sessions not logged within 1 hour after the end', () => {
  const start = '2026-11-24T09:00:00+08:00';
  const end = '2026-11-24T11:00:00+08:00';
  const late = new Date('2026-11-24T12:01:00+08:00').getTime();
  const inTime = new Date('2026-11-24T11:59:00+08:00').getTime();
  const seat = (status) => ({ attendance_status: status });
  const session = (status, participants) => ({ status, start_at: start, end_at: end, active_participants: participants });

  assert.equal(participantDidNotAttend(session('confirmed', []), seat('no_show'), late), true);
  assert.equal(participantDidNotAttend(session('confirmed', []), seat('scheduled'), late), true);
  assert.equal(participantDidNotAttend(session('confirmed', []), seat('scheduled'), inTime), false);
  assert.equal(participantDidNotAttend(session('confirmed', []), seat('attended'), late), false);
  assert.equal(participantDidNotAttend(session('confirmed', []), seat('completed'), late), false);
  assert.equal(participantDidNotAttend(session('completed', []), seat('scheduled'), late), false);
  assert.equal(sessionDidNotAttend(session('confirmed', [seat('attended'), seat('scheduled')]), late), true);
  assert.equal(sessionDidNotAttend(session('confirmed', [seat('attended'), seat('completed')]), late), false);
  assert.equal(sessionDidNotAttend({ status: 'confirmed', start_at: start }, late), false);
});

test('end time follows the default duration', () => {
  assert.equal(addMinutes('13:00', 120), '15:00');
  assert.equal(addMinutes('09:30', 180), '12:30');
  assert.equal(minutesBetween('10:00', '13:00'), 180);
});

test('brand check names who is missing or different (Training only)', () => {
  const ana = { id: 1, full_name: 'Ana', preferred_brand_id: 1 };
  const ben = { id: 2, full_name: 'Ben', preferred_brand_id: 2 };
  const dee = { id: 3, full_name: 'Dee', preferred_brand_id: null };

  assert.deepEqual(brandCheck('orientation', null, [ana, ben, dee]).missing, []);
  const tasting = brandCheck('training', null, [ana, ben, dee]);
  assert.deepEqual(tasting.missing.map((a) => a.id), [3]);
  assert.deepEqual(tasting.mismatched.map((a) => a.id), [1, 2]);
  assert.equal(brandCheck('training', null, [ana]).commonBrandId, 1);
  assert.deepEqual(brandCheck('training', 1, [ana, ben]).mismatched.map((a) => a.id), [2]);
});

test('payload drops the brand for orientation', () => {
  const form = { activity_type: 'orientation', brand_id: '3', date: '2026-11-16', start: '10:00', end: '12:00', handler_id: '5', venue: '', max_capacity: '' };
  const payload = sessionPayload(form);
  assert.equal(payload.brand_id, null);
  assert.equal(payload.handler_id, 5);
  assert.equal(payload.venue, null);
  assert.equal(sessionPayload({ ...form, activity_type: 'training' }).brand_id, 3);
});

test('early completion is judged by the Manila day, not the hour', () => {
  // Now: Nov 5, 23:30 Manila (15:30Z).
  const now = new Date('2026-11-05T15:30:00Z');
  assert.equal(isBeforeScheduledDay('2026-11-19T11:00:00+08:00', now), true);
  // Nov 6 00:30 Manila is tomorrow in Manila, even though it is still Nov 5 in UTC.
  assert.equal(isBeforeScheduledDay('2026-11-05T16:30:00Z', now), true);
  // Same Manila day (later hour) and past days need no confirmation.
  assert.equal(isBeforeScheduledDay('2026-11-05T23:59:00+08:00', now), false);
  assert.equal(isBeforeScheduledDay('2026-11-01T09:00:00+08:00', now), false);
  assert.equal(isBeforeScheduledDay(null, now), false);
});

test('session phase: ongoing during its time, needs a log for the hour after, then nothing', () => {
  const at = (t) => new Date(`2026-12-28T${t}:00+08:00`).getTime();
  const s = (attendance, status = 'confirmed') => ({ status, start_at: '2026-12-28T09:00:00+08:00', end_at: '2026-12-28T11:00:00+08:00', active_participants: [{ attendance_status: attendance }] });
  assert.equal(sessionPhase(s('scheduled'), at('08:59')), null);
  assert.equal(sessionPhase(s('scheduled'), at('09:00')), 'ongoing');
  assert.equal(sessionPhase(s('scheduled'), at('11:00')), 'needs_log');
  assert.equal(sessionPhase(s('completed'), at('11:30')), null);
  assert.equal(sessionPhase(s('scheduled'), at('12:01')), null);
  assert.equal(sessionPhase(s('scheduled', 'cancelled'), at('10:00')), null);
});
