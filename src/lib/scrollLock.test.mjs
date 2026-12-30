import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { lockScroll } from './scrollLock.js';

test('two windows that close outer first leave the page scrollable', () => {
  const page = { style: { overflow: '' } };
  const outer = lockScroll(page);
  const inner = lockScroll(page);
  outer();
  assert.equal(page.style.overflow, 'hidden', 'one window is still open');
  inner();
  assert.equal(page.style.overflow, '');
  inner();
  const again = lockScroll(page);
  assert.equal(page.style.overflow, 'hidden');
  again();
  assert.equal(page.style.overflow, '');
});

test('the overflow the page had before comes back', () => {
  const page = { style: { overflow: 'auto' } };
  lockScroll(page)();
  assert.equal(page.style.overflow, 'auto');
});

test('no window sets the overflow of the page by itself', () => {
  const src = new URL('../', import.meta.url);
  const files = readdirSync(src, { recursive: true }).map(String).filter((name) => name.endsWith('.jsx'));
  assert.ok(files.length > 50);
  assert.deepEqual(files.filter((name) => /(body|documentElement)\.style\.overflow/.test(readFileSync(new URL(name.replaceAll('\\', '/'), src), 'utf8'))), []);
});
