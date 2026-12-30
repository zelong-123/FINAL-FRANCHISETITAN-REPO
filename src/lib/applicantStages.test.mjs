import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUp, linePath } from '../components/applicants/stages.js';

test('the line ends at the number on the card and never goes down', () => {
  const line = buildUp([0, 3, 3, 20], 5);
  assert.deepEqual(line, [1, 3, 3, 3, 4]);
});
test('nobody counted: a flat line', () => assert.deepEqual(buildUp([], 3), [0, 0, 0]));
test('a path for the values, none without values', () => {
  assert.equal(linePath([]), null);
  assert.equal(linePath(undefined), null);
  const p = linePath([0, 2], 100, 40, 4);
  assert.ok(p.line.startsWith('M0 36C') && p.line.endsWith(' 100 4'), 'starts at the first value, ends at the last');
  assert.ok(p.area.endsWith('V40H0Z'));
});
