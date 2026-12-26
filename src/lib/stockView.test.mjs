// Run with: node --test src/lib/stockView.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastCountClass, lastCountLabel, sortAttention, sortWorstFirst, stockStatusOf, toMilli, varianceText } from './stockView.js';

test('status rule matches the API: out, critical, low, ok (at the level counts as that level)', () => {
  assert.equal(stockStatusOf(0, 5, 2), 'out');
  assert.equal(stockStatusOf(2, 5, 2), 'critical');
  assert.equal(stockStatusOf(5, 5, 2), 'low');
  assert.equal(stockStatusOf(5.01, 5, 2), 'ok');
});

test('worst status first, then name', () => {
  const rows = [{ name: 'B', status: 'ok' }, { name: 'A', status: 'low' }, { name: 'C', status: 'out' }, { name: 'A2', status: 'critical' }, { name: 'A', status: 'ok' }];
  assert.deepEqual(sortWorstFirst(rows).map((r) => `${r.status}:${r.name}`), ['out:C', 'critical:A2', 'low:A', 'ok:A', 'ok:B']);
});

test('last count label in Manila days', () => {
  const now = new Date('2026-11-15T13:10:00Z'); // 9:10 PM in Manila
  assert.equal(lastCountLabel(null, now), 'Never');
  assert.match(lastCountLabel('2026-11-15T13:10:00Z', now), /^Today, 9:10\sPM$/);
  assert.equal(lastCountLabel('2026-11-14T02:00:00Z', now), 'Yesterday');
  assert.equal(lastCountLabel('2026-11-12T02:00:00Z', now), '3 days ago');
});

test('variance text and milli conversion', () => {
  assert.deepEqual(varianceText('', 1, 'L'), { text: '—', tone: 'none' });
  assert.deepEqual(varianceText('9.5', 11.08, 'L'), { text: '-1.58 L', tone: 'down' });
  assert.deepEqual(varianceText('83', 83, 'pcs'), { text: 'No change', tone: 'zero' });
  assert.deepEqual(varianceText('12', 10, 'kg'), { text: '+2 kg', tone: 'up' });
  assert.equal(toMilli('1.234'), 1234);
  assert.equal(toMilli('0.1'), 100);
});

test('last count: 7 days ago or more is red (or never), more recent is white', () => {
  const now = new Date('2026-12-23T02:00:00Z');
  for (const [at, red] of [['2026-12-23T01:00:00Z', false], ['2026-12-17T12:30:00Z', false], ['2026-12-16T12:30:00Z', true], ['2026-11-24T12:30:00Z', true], [null, true]]) assert.equal(/critical/.test(lastCountClass(at, now)), red, String(at));
});

test('needs attention: the worst group first, then the lowest against its critical level', () => {
  const rows = [{ n: 'low', status: 'low', on_hand: 3, critical_level: 2 }, { n: 'near', status: 'critical', on_hand: 900, critical_level: 1000 }, { n: 'far', status: 'critical', on_hand: 1, critical_level: 10 }, { n: 'none', status: 'out', on_hand: 0, critical_level: 10 }];
  assert.deepEqual(sortAttention(rows).map((r) => r.n), ['none', 'far', 'near', 'low']);
});
