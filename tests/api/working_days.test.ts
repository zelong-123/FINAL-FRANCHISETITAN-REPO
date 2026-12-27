// Working days (Mon–Fri) for supply target dates and the overdue rules. 2026-11-09 is a Monday.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWorkingDays, earliestTargetDate, isHoliday, isWeekend, manilaDate, pastOneWorkingDay } from '../../supabase/functions/api/services/workingDays.ts';
import { overdueReason } from '../../supabase/functions/api/services/supplyWorkflow.ts';

const MON = '2026-11-09';
const FRI = '2026-11-13';
const SAT = '2026-11-14';
const SUN = '2026-11-15';

test('earliest delivery: one working day to prepare, then every day on the road counts', () => {
  assert.equal(earliestTargetDate(MON, 1, 2), '2026-11-12', 'Mon, ready Tue, Thu');
  assert.equal(earliestTargetDate(FRI, 1, 2), '2026-11-18', 'Fri, ready Mon, Wed');
  assert.equal(earliestTargetDate(SAT, 1, 2), '2026-11-19', 'counts from Monday');
  assert.equal(earliestTargetDate(MON, 1, 10), '2026-11-20', 'Mindanao');
  assert.equal(earliestTargetDate(MON, 0, 2, true), '2026-11-11', 'urgent: prepared the same day, the road takes as long');
  assert.equal(earliestTargetDate(SUN, 1, 2, true), '2026-11-18');
});

test('Philippine holidays are not working days', () => {
  assert.equal(addWorkingDays('2026-12-24', 1), '2026-12-28', 'over Christmas');
  assert.equal(addWorkingDays('2026-12-29', 1), '2027-01-04', 'Rizal Day, New Year’s Eve and New Year');
  assert.deepEqual(['2027-03-25', '2027-03-26', '2026-08-31', '2028-04-13', '2028-04-14'].map(isHoliday), [true, true, true, true, true], 'Holy Week and National Heroes Day');
  assert.equal(isHoliday('2027-01-13'), false);
});

test('helpers: weekends, adding working days and the Manila date', () => {
  assert.equal(isWeekend(SAT), true);
  assert.equal(isWeekend(SUN), true);
  assert.equal(isWeekend(FRI), false);
  assert.equal(addWorkingDays(FRI, 1), '2026-11-16');
  assert.equal(addWorkingDays(FRI, 0), FRI);
  assert.equal(manilaDate(new Date('2026-11-09T16:30:00Z')), '2026-11-10', 'past 4 pm UTC is the next day in Manila');
});

test('one working day: Monday work is overdue from Wednesday, Friday work from Tuesday', () => {
  assert.equal(pastOneWorkingDay(MON, '2026-11-10'), false);
  assert.equal(pastOneWorkingDay(MON, '2026-11-11'), true);
  assert.equal(pastOneWorkingDay(FRI, SAT), false);
  assert.equal(pastOneWorkingDay(FRI, '2026-11-16'), false);
  assert.equal(pastOneWorkingDay(FRI, '2026-11-17'), true);
  assert.equal(pastOneWorkingDay(SAT, '2026-11-17'), false, 'a weekend start counts from Monday');
  assert.equal(pastOneWorkingDay(SAT, '2026-11-18'), true);
});

test('overdue rules per status', () => {
  const at = (day: string) => `${day}T02:00:00Z`; // 10 am in Manila
  assert.equal(overdueReason({ status: 'submitted', status_changed_at: at(MON) }, {}, '2026-11-10'), null);
  assert.match(overdueReason({ status: 'under_review', status_changed_at: at(MON) }, {}, '2026-11-11')!, /Admin/);
  assert.match(overdueReason({ status: 'waiting_logistics', status_changed_at: at(FRI) }, {}, '2026-11-17')!, /Logistics/);
  assert.equal(overdueReason({ status: 'waiting_logistics', status_changed_at: at(FRI) }, {}, '2026-11-16'), null);
  assert.match(overdueReason({ status: 'scheduled', status_changed_at: at(MON) }, { pendingDateAt: at(MON) }, '2026-11-11')!, /Admin has not answered/);
  const due = { status: 'scheduled', status_changed_at: at(MON), confirmed_delivery_date: '2026-11-20' };
  assert.equal(overdueReason(due, { travelDays: 3 }, '2026-11-17'), null, 'it can still arrive on its date');
  assert.match(overdueReason(due, { travelDays: 3 }, '2026-11-18')!, /had to leave by Tue, Nov 17/);
  assert.match(overdueReason({ ...due, status: 'preparing' }, { travelDays: 2 }, '2026-11-30')!, /Not dispatched yet/);
  assert.match(overdueReason({ status: 'returned', status_changed_at: at(MON) }, {}, '2026-11-12')!, /branch has not corrected/);
  assert.match(overdueReason({ status: 'discrepancy_review', status_changed_at: at(MON), investigation_asked_at: at(MON) }, {}, '2026-11-11')!, /findings/);
  assert.match(overdueReason({ status: 'on_hold', expected_restock_date: MON }, {}, '2026-11-10')!, /restock/);
  assert.equal(overdueReason({ status: 'on_hold', expected_restock_date: MON }, {}, MON), null);
  assert.match(overdueReason({ status: 'dispatched' }, { etaAt: at(MON), pod: false }, '2026-11-11')!, /POD/);
  assert.equal(overdueReason({ status: 'dispatched' }, { etaAt: at(MON), pod: true }, '2026-11-11'), null);
  assert.equal(overdueReason({ status: 'delivered' }, { pod: true, podAt: at(MON) }, '2026-11-11'), null);
  assert.match(overdueReason({ status: 'delivered' }, { pod: true, podAt: at(MON) }, '2026-11-12')!, /not confirmed the receipt/);
});
