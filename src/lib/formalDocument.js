// The formal look of the Letter of Intent, the application form and the franchise agreement, on 8.5 × 13 in
// paper (long bond). One layout makes the pages; the screen (FormalDocument.jsx) and the PDF draw the same pages.
import { COMPANY } from './company.js';

export const PAGE = { w: 612, h: 936 }; // points: 8.5 × 13 inches
const LEFT = 72;
const RIGHT = PAGE.w - 72;
const WIDTH = RIGHT - LEFT;
const BOTTOM = PAGE.h - 78; // the last line of text; the footer is below
const INK = '#161a2b';
const SOFT = '#4b5268';
const NAVY = '#010f5c';
const SIZE = 11.5;
const LEAD = 16.4;

export const TITLES = { loi: 'LETTER OF INTENT', agreement: 'FRANCHISE AGREEMENT', application: 'FRANCHISE APPLICATION FORM' };
export const longDate = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(value ?? Date.now()));
const stamp = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

/** The text as paragraphs: { gap } | { runs: [{ text, bold }], align }. The words are never changed. */
export function paragraphsOf(doc) {
  const lines = String(doc.body ?? '').replace(/\r/g, '').split('\n');
  const own = /^FRANCHISE AGREEMENT/.test(lines[0] ?? ''); // older agreements carry their own title
  return {
    title: own ? lines[0] : TITLES[doc.kind] ?? 'DOCUMENT',
    parts: lines.slice(own ? 1 : 0).map((line) => {
      const text = line.trim();
      if (!text) return { gap: true };
      if (/^-\s*and\s*-$/i.test(text)) return { runs: [{ text: '– and –' }], align: 'center' };
      if (/^(KNOW ALL|Subject:)/.test(text)) return { runs: [{ text, bold: true }], align: 'left' };
      const clause = /^(\d+\.\s+[A-Z][^.]{2,60}\.)\s+(.+)$/.exec(text);
      if (clause) return { runs: [{ text: clause[1], bold: true }, { text: clause[2] }], align: 'justify' };
      const party = /^([A-Z][A-Z .,&'-]{8,}),\s+(.+)$/.exec(text);
      if (party) return { runs: [{ text: `${party[1]},`, bold: true }, { text: party[2] }], align: 'justify' };
      return { runs: [{ text }], align: 'justify' };
    }),
  };
}

/**
 * Lays the document out on pages. `measure(text, size, bold)` gives a width in points.
 * Each page is a list of { t: 'text' | 'line' | 'image', … } with the text placed at its baseline.
 */
export function layoutDocument(doc, measure) {
  const pages = [[]];
  let y = 0;
  const page = () => pages[pages.length - 1];
  const text = (s, x, at, { size = SIZE, bold = false, align = 'left', color = INK } = {}) => {
    const w = measure(s, size, bold);
    page().push({ t: 'text', s, x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y: at, size, bold, color });
  };
  const line = (x1, y1, x2, y2, width = 0.8, color = INK) => page().push({ t: 'line', x1, y1, x2, y2, width, color });
  const image = (key, x, at, w, h) => page().push({ t: 'image', key, x, y: at, w, h });
  const next = () => { pages.push([]); y = 72; };
  const room = (height) => { if (y + height > BOTTOM) next(); };
  const c = COMPANY;

  // ---- letterhead ----
  if (doc.kind === 'agreement') {
    image('logo', LEFT, 44, 50, 45);
    text(c.name.toUpperCase(), LEFT + 64, 58, { size: 17, bold: true, color: NAVY });
    text(`Operated by ${c.legalName} · ${c.registration}`, LEFT + 64, 71, { size: 8.6, color: SOFT });
    text(c.address, LEFT + 64, 82, { size: 8.6, color: SOFT });
    text(`${c.mobile} · ${c.landline} · ${c.salesEmail} · ${c.supportEmail}`, LEFT + 64, 93, { size: 8.6, color: SOFT });
    line(LEFT, 103, RIGHT, 103, 1.6, NAVY);
    y = 126;
  } else {
    image('logo', LEFT, 42, 38, 34);
    text(c.name.toUpperCase(), LEFT + 50, 56, { size: 13.5, bold: true, color: NAVY });
    text(c.address, LEFT + 50, 67, { size: 8, color: SOFT });
    text(`${c.mobile} · ${c.salesEmail}`, LEFT + 50, 77, { size: 8, color: SOFT });
    line(LEFT, 87, RIGHT, 87, 1.2, NAVY);
    y = 108;
  }
  const { title, parts } = paragraphsOf(doc);
  const date = longDate(doc.signed_at);
  text(`Reference No.: ${doc.reference ?? '—'}`, LEFT, y, { size: 9.5, color: SOFT });
  text(`Date: ${date}`, RIGHT, y, { size: 9.5, color: SOFT, align: 'right' });
  y += 36;
  text(title, PAGE.w / 2, y, { size: 15, bold: true, align: 'center' });
  y += 28;

  // ---- text ----
  const space = measure(' ', SIZE, false);
  let gap = true; // no empty space right under the title
  for (const part of parts) {
    if (part.gap) { if (!gap) y += 8; gap = true; continue; }
    gap = false;
    const words = part.runs.flatMap((r) => r.text.split(/\s+/).filter(Boolean).map((s) => ({ s, bold: Boolean(r.bold), w: measure(s, SIZE, Boolean(r.bold)) })));
    const rows = [[]];
    let used = 0;
    for (const word of words) {
      const row = rows[rows.length - 1];
      if (row.length && used + space + word.w > WIDTH) { rows.push([word]); used = word.w; } else { used += (row.length ? space : 0) + word.w; row.push(word); }
    }
    rows.forEach((row, i) => {
      room(LEAD);
      const natural = row.reduce((sum, w) => sum + w.w, 0) + space * (row.length - 1);
      const justify = part.align === 'justify' && i < rows.length - 1 && row.length > 1;
      const between = justify ? space + (WIDTH - natural) / (row.length - 1) : space;
      let x = part.align === 'center' ? (PAGE.w - natural) / 2 : LEFT;
      // Words that follow each other with the normal space stay one piece of text.
      if (!justify) {
        let piece = null;
        for (const w of row) {
          if (piece && piece.bold === w.bold) piece.s += ` ${w.s}`;
          else { piece = { t: 'text', s: w.s, x, y, size: SIZE, bold: w.bold, color: INK }; page().push(piece); }
          x += w.w + space;
        }
      } else for (const w of row) { page().push({ t: 'text', s: w.s, x, y, size: SIZE, bold: w.bold, color: INK }); x += w.w + between; }
      y += LEAD;
    });
  }

  // ---- signatures: side by side, never split over two pages ----
  const party = (x, width, { heading, name, role, png, signedAt }) => {
    let at = y;
    if (heading) { text(heading, x, at, { size: 9.5, bold: true, color: SOFT }); at += 6; }
    if (png) image(png, x + 6, at, 130, 50);
    at += 56;
    line(x, at, x + width, at);
    text(String(name ?? '').toUpperCase(), x, at + 14, { size: 10.5, bold: true });
    text(role, x, at + 26, { size: 9.5, color: SOFT });
    text(`Date signed: ${signedAt ? longDate(signedAt) : '____________________'}`, x, at + 38, { size: 9.5, color: SOFT });
    return at + 38;
  };
  y += 20;
  room(116);
  if (doc.kind === 'agreement') {
    const width = 210;
    const a = party(LEFT, width, { heading: 'FOR THE FRANCHISOR', name: doc.countersign?.signer_name ?? 'Authorized representative', role: `${c.legalName}, operator of ${c.name}`, png: doc.countersign ? 'countersign' : null, signedAt: doc.countersign?.signed_at });
    const b = party(RIGHT - width, width, { heading: 'FRANCHISEE', name: doc.signer_name, role: 'Franchisee', png: doc.signature_png ? 'signature' : null, signedAt: doc.signed_at });
    y = Math.max(a, b);
  } else y = party(LEFT, 230, { name: doc.signer_name, role: 'Applicant', png: doc.signature_png ? 'signature' : null, signedAt: doc.signed_at });

  // ---- how it was signed ----
  if (doc.signed_at && doc.body_sha256) {
    y += 26;
    room(48);
    line(LEFT, y - 12, RIGHT, y - 12, 0.4, '#c3c8d8');
    const small = { size: 7.6, color: SOFT };
    text(`Signed electronically by ${doc.signer_name} on ${stamp(doc.signed_at)} (Philippine time)${doc.otp_contact ? `, after a code sent to ${doc.otp_contact}` : ''}.`, LEFT, y, small);
    if (doc.countersign) { y += 11; text(`Signed for ${c.name} by ${doc.countersign.signer_name} on ${stamp(doc.countersign.signed_at)}.`, LEFT, y, small); }
    y += 11;
    text(`SHA-256 of the signed text: ${doc.body_sha256}`, LEFT, y, small);
  }

  pages.forEach((ops, i) => {
    const foot = (s, x, align) => { const w = measure(s, 8.5, false); ops.push({ t: 'text', s, x: align === 'right' ? x - w : x, y: PAGE.h - 40, size: 8.5, bold: false, color: SOFT }); };
    ops.push({ t: 'line', x1: LEFT, y1: PAGE.h - 54, x2: RIGHT, y2: PAGE.h - 54, width: 0.5, color: '#c3c8d8' });
    foot(`${c.name} · ${title.replace(/\s*\(.*\)$/, '').toLowerCase().replace(/(^|\s)(\w)/g, (m) => m.toUpperCase()).replace(' Of ', ' of ').replace(' For ', ' for ')} · ${doc.reference ?? ''}`, LEFT);
    foot(`Page ${i + 1} of ${pages.length}`, RIGHT, 'right');
  });
  return pages;
}

let ruler = null;
/** Text widths from the PDF library, so the pages on screen break exactly like the file. */
export async function pdfMeasure() {
  if (!ruler) {
    const { jsPDF } = await import('jspdf');
    const p = new jsPDF({ unit: 'pt', format: [PAGE.w, PAGE.h] });
    ruler = (s, size, bold) => { p.setFont('times', bold ? 'bold' : 'normal'); return p.getStringUnitWidth(s, { doKerning: false }) * size; };
  }
  return ruler;
}

/** The logo at print size: the source picture is much larger than the paper needs. */
async function smallImage(src, width) {
  const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src; });
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = Math.round((img.naturalHeight / img.naturalWidth) * width);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export async function downloadDocument(doc, logo) {
  const { jsPDF } = await import('jspdf');
  const pages = layoutDocument(doc, await pdfMeasure());
  const images = { logo: await smallImage(logo, 300), signature: doc.signature_png, countersign: doc.countersign?.signature_png };
  const p = new jsPDF({ unit: 'pt', format: [PAGE.w, PAGE.h] });
  p.setProperties({ title: `${TITLES[doc.kind] ?? 'Document'} ${doc.reference ?? ''}`, author: COMPANY.name });
  pages.forEach((ops, i) => {
    if (i) p.addPage([PAGE.w, PAGE.h]);
    for (const o of ops) {
      if (o.t === 'text') { p.setFont('times', o.bold ? 'bold' : 'normal'); p.setFontSize(o.size); p.setTextColor(o.color); p.text(o.s, o.x, o.y); }
      if (o.t === 'line') { p.setLineWidth(o.width); p.setDrawColor(o.color); p.line(o.x1, o.y1, o.x2, o.y2); }
      if (o.t === 'image' && images[o.key]) p.addImage(images[o.key], 'PNG', o.x, o.y, o.w, o.h);
    }
  });
  p.save(`${doc.reference || 'document'}.pdf`);
}
