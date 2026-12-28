import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutDocument, PAGE, paragraphsOf } from './formalDocument.js';

const measure = (s, size) => s.length * size * 0.5;
const base = { kind: 'agreement', reference: 'AGREEMENT-1-v1', signer_name: 'Ana Cruz' };
const words = (pages) => pages.flat().filter((o) => o.t === 'text').map((o) => o.s).join(' ');

test('long bond pages: every word is kept, nothing runs into the footer, pages are numbered', () => {
  const body = Array.from({ length: 60 }, (_, i) => `${i + 1}. Clause number. ${'The franchisee follows the standard of the brand. '.repeat(3)}word${i}`).join('\n\n');
  const pages = layoutDocument({ ...base, body }, measure);
  assert.deepEqual([PAGE.w / 72, PAGE.h / 72], [8.5, 13]);
  assert.ok(pages.length > 2);
  const text = words(pages);
  for (let i = 0; i < 60; i += 1) assert.ok(text.includes(`word${i}`), `word${i}`);
  pages.forEach((ops, i) => {
    assert.ok(text.includes(`Page ${i + 1} of ${pages.length}`));
    for (const o of ops.filter((x) => x.t === 'text' && x.y < PAGE.h - 60)) assert.ok(o.y <= PAGE.h - 70, `${o.s} at ${o.y}`);
    for (const o of ops.filter((x) => x.t === 'text')) assert.ok(o.x >= 71 && o.x + measure(o.s, o.size) <= PAGE.w - 71, `${o.s} fits the margins`);
  });
  const last = pages.at(-1).filter((o) => o.t === 'text').map((o) => o.s);
  assert.ok(last.includes('FOR THE FRANCHISOR') && last.includes('FRANCHISEE'), 'both parties sign on the same page');
});

test('an older agreement keeps its own title and text; the LOI gets the formal title', () => {
  assert.equal(paragraphsOf({ kind: 'agreement', body: 'FRANCHISE AGREEMENT (SAMPLE TEMPLATE)\n\nText' }).title, 'FRANCHISE AGREEMENT (SAMPLE TEMPLATE)');
  const loi = paragraphsOf({ kind: 'loi', body: 'To: Franchise Titan\n\nI, Ana, express my intent.' });
  assert.equal(loi.title, 'LETTER OF INTENT');
  assert.equal(loi.parts[0].runs[0].text, 'To: Franchise Titan');
});
