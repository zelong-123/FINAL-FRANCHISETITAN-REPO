// Demo data for the redefense (January 2027). Five parts, each safe to run again (it adds only what is missing):
//   fillPapers()       the application form, valid ID, LOI, site, franchise agreement and payment clearance of the
//                      demo applicants who passed those stages under the earlier process, dated inside their own history;
//   addReadyPeople()   new demo applicants at Application and Training, some waiting for Sales and some for Admin;
//   bookDefenseDays()  one or two sessions on every working day of three weeks, mostly in the afternoon;
//   settlePast()       the demo sessions that are over and were never logged: attended, and most of them approved;
//   placeAt()          one Orientation/Tasting and one Training at the exact time of the redefense.
// Real people are never touched: only the names below and applicants with a demo email. Booked sessions keep their dates
// (placeAt moves only sessions booked here). Files are the sample images, all marked as samples.
import { deflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import type { Db, Row } from '../../functions/api/lib/db.ts';
import type { FileStore } from '../../functions/api/lib/env.ts';
import { APPLICANT_MODEL } from '../../functions/api/services/applicantModel.ts';
import { formatLocation, readLocation } from '../../functions/api/services/psgc.ts';
import { activeTemplate, applicationText, fieldsFor, fill } from '../../functions/api/services/redesign/documents.ts';
import { attendedUntil, nextOpenStage, type Stage, STAGE_INFO, STAGES, LEGACY_STATUS } from '../../functions/api/services/redesign/stages.ts';
import { sha256 } from '../../functions/api/services/redesign/mailer.ts';
import { syncActivity } from '../../functions/api/services/schedule/sync.ts';
import { assignPublicCode } from '../../functions/api/services/users.ts';
import { addDays as plusDays, isWorkingDay } from '../../functions/api/services/workingDays.ts';
import { at, manilaDay, plusMinutes, rng } from './common.ts';
import { ACTIVE, demoEmail, PIPELINE } from './people.ts';

// ---------------------------------------------------------------- shared
const FILES = {
  id: 'valid-id.png', receipt: 'receipt.png', front: 'site-photo-front.jpg', traffic: 'site-photo-street.jpg', inside: 'site-photo-inside.jpg', neighbours: 'site-photo-neighbours.jpg',
} as const;
type Files = Record<keyof typeof FILES, { path: string; name: string; mime: string; size: number }>;

export async function uploadReadyFiles(files: FileStore): Promise<Files> {
  const out: Row = {};
  for (const [key, name] of Object.entries(FILES)) {
    const bytes = new Uint8Array(readFileSync(new URL(`./files/${name}`, import.meta.url)));
    const mime = name.endsWith('.png') ? 'image/png' : 'image/jpeg';
    await files.put('private', `demo/defense-ready/${name}`, bytes, mime);
    out[key] = { path: `demo/defense-ready/${name}`, name, mime, size: bytes.length };
  }
  return out as Files;
}

const workday = (day: string, n: number): string => { let d = day; let left = n; while (left > 0) { d = plusDays(d, 1); if (isWorkingDay(d)) left -= 1; } while (!isWorkingDay(d)) d = plusDays(d, 1); return d; };
const workdayBefore = (day: string, n: number): string => { let d = day; let left = n; while (left > 0) { d = plusDays(d, -1); if (isWorkingDay(d)) left -= 1; } return d; };

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let c = 0xffffffff; for (const b of body) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length); const tail = Buffer.alloc(4); tail.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, body, tail]);
}
/** A drawn sample signature, different for every name (the same every time for one name). */
export function sampleSignature(name: string): string {
  const [w, h] = [420, 140];
  const px = Buffer.alloc(w * h, 255);
  const r = rng(`signature ${name}`);
  const dot = (x: number, y: number) => { for (let i = -2; i <= 2; i += 1) for (let j = -2; j <= 2; j += 1) { const [a, b] = [Math.round(x) + i, Math.round(y) + j]; if (a < 0 || b < 0 || a >= w || b >= h) continue; const v = Math.min(255, Math.max(25, 25 + (Math.hypot(a - x, b - y) - 1) * 170)); px[b * w + a] = Math.min(px[b * w + a], v); } };
  const loops = 5 + Math.min(6, Math.floor(name.length / 3));
  const step = (w - 110) / loops;
  let [x, y] = [34, 92];
  for (let n = 0; n < loops; n += 1) {
    const tall = n === 0 || r.chance(0.28) ? 44 + r.int(0, 22) : 12 + r.int(0, 16);
    const wide = step * (0.55 + r.next() * 0.5); const lean = 6 + r.int(0, 10); const base = 84 + r.int(-5, 8);
    const [sx, sy] = [x, y];
    for (let t = 0; t <= 1; t += 0.004) { const k = t * Math.PI * 2; dot(sx + step * t + Math.sin(k) * wide * 0.45 + lean * Math.sin(k / 2), sy + (base - sy) * t - (1 - Math.cos(k)) * 0.5 * tall); }
    [x, y] = [x + step, base];
  }
  for (let t = 0; t <= 1; t += 0.003) dot(x - t * (w - 130) * 0.8, 112 + Math.sin(t * 5) * 5 - t * 8);
  const raw = Buffer.concat(Array.from({ length: h }, (_, row) => Buffer.concat([Buffer.from([0]), px.subarray(row * w, (row + 1) * w)])));
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 0, 0, 0, 0], 8);
  return `data:image/png;base64,${Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64')}`;
}

interface Ctx { db: Db; files: Files; admin: Row; sales: Row; herald: Row; marketing: Row }
export async function context(db: Db, files: Files): Promise<Ctx> {
  const user = async (email: string) => {
    const [u] = await db.query(`select id, full_name, email from users where lower(email) = $1`, [email]);
    if (!u) throw new Error(`The account ${email} is missing.`);
    return u;
  };
  const sales = await user('sales@franchisetitan.local');
  return { db, files, admin: await user('admin@franchisetitan.local'), sales, herald: await user('heraldc3.23@gmail.com').catch(() => sales), marketing: await user('marketing@franchisetitan.local') };
}
const fresh = async (db: Db, id: number): Promise<Row> => (await db.query(`select * from applicants where id = $1`, [id]))[0];
const note = (db: Db, a: Row, event: string, when: Date, userId: number | null, remarks: string | null, more: Row = {}, from: string | null = a.status, to: string = a.status) => db.query(
  `insert into applicant_stage_histories (applicant_id, from_stage, to_stage, remarks, changed_by_user_id, changed_at, created_at, event, context, actor_role)
   values ($1, $2, $3, $4, $5, $6, $6, $7, $8, (select r.name from users u join roles r on r.id = u.role_id where u.id = $5))`,
  [a.id, from, to, remarks, userId, when, event, JSON.stringify(more)]);

async function document(x: Ctx, a: Row, type: string, file: keyof typeof FILES, when: Date, seen: Date | null): Promise<number> {
  const f = x.files[file];
  const [d] = await x.db.query(
    `insert into documents (documentable_type, documentable_id, type, original_name, stored_name, disk, path, mime_type, size_bytes, uploaded_by_user_id, metadata, created_at, updated_at)
     values ($1, $2, $3, $4, $4, 'private', $5, $6, $7, $8, '{"sample_demo_data": true}', $9, $9) returning id`,
    [APPLICANT_MODEL, a.id, type, f.name, f.path, f.mime, f.size, a.assigned_sales_user_id ?? x.sales.id, when]);
  if (seen) await x.db.query(`insert into activity_document_views (document_id, user_id, first_viewed_at, last_viewed_at) values ($1, $2, $3, $3) on conflict do nothing`, [d.id, x.admin.id, seen]);
  return Number(d.id);
}

/** A signed paper: the same text, hash and signature the Applicant link would have stored, on the given day. */
async function sign(x: Ctx, a: Row, kind: 'application' | 'loi' | 'agreement', body: string, templateId: number, reference: string, when: Date, seen: Date | null): Promise<number> {
  const [d] = await x.db.query(
    `insert into signed_documents (applicant_id, kind, version, template_id, body, body_sha256, signature_png, signer_name, signed_at, created_at, otp_contact, method, reference)
     values ($1, $2, 1, $3, $4, $5, $6, $7, $8, $8, $9, 'esign', $10) returning id`,
    [a.id, kind, templateId, body, await sha256(body), sampleSignature(a.full_name), a.full_name, when, a.email, reference]);
  if (seen) await x.db.query(`insert into signed_document_views (signed_document_id, user_id, viewed_at) values ($1, $2, $3) on conflict do nothing`, [d.id, x.admin.id, seen]);
  return Number(d.id);
}

const JOBS = ['Store owner', 'Accountant', 'Nurse', 'Sales manager', 'Civil engineer', 'Teacher', 'OFW (returned)', 'Online seller'];
const SHOPS: [string, number][] = [['Sari-sari store', 6], ['Water refilling station', 4], ['Online clothing shop', 3], ['Printing shop', 8], ['Carinderia', 5]];
const STREETS = ['Unit 4, ground floor, Rizal Avenue', 'Stall 12, public market annex', 'G/F corner Mabini Street', 'Unit 2, Bonifacio Street', 'Ground floor near the main entrance', 'Space B, town plaza arcade', 'Unit 7, J.P. Laurel Street'];
const REFS = ['Maria Santos', 'Jose Reyes', 'Carmela Dizon', 'Roberto Lim', 'Teresita Cruz', 'Manuel Garcia', 'Luzviminda Ramos', 'Ernesto Flores'];

/** Stage 3: the valid ID and the 9 sections, signed (or the first `only` sections, not signed yet). */
async function application(x: Ctx, a: Row, when: Date, seen: Date | null, only: number | null = null): Promise<void> {
  const { db } = x;
  const [has] = await db.query(`select submitted_at from application_forms where applicant_id = $1`, [a.id]);
  if (has?.submitted_at) return;
  const r = rng(`application ${a.full_name}`);
  const birth = `${1972 + r.int(0, 25)}-${String(r.int(1, 12)).padStart(2, '0')}-${String(r.int(1, 28)).padStart(2, '0')}`;
  const names = String(a.full_name).split(' ');
  const last = /^(Del|Dela|De)$/.test(names.at(-2) ?? '') ? names.slice(-2).join(' ') : names.at(-1)!;
  const idRow = { id_type: r.pick(['PhilSys National ID', "Driver's license", 'Passport', 'UMID']), id_number: `${r.int(1000, 9999)}-${r.int(1000, 9999)}-${r.int(1000, 9999)}`, source: 'typed' };
  if (!(await db.query(`select 1 from applicant_ids where applicant_id = $1`, [a.id])).length) {
    const doc = await document(x, a, 'valid_id', 'id', plusMinutes(when, -25), seen);
    await db.query(
      `insert into applicant_ids (applicant_id, id_type, id_number, last_name, first_name, birthdate, source, name_matches, document_id, created_at) values ($1, $2, $3, $4, $5, $6, 'typed', true, $7, $8)`,
      [a.id, idRow.id_type, idRow.id_number, last.toUpperCase(), String(a.full_name).slice(0, -last.length).trim().toUpperCase(), birth, doc, plusMinutes(when, -25)]);
  }
  const [id] = await db.query(`select * from applicant_ids where applicant_id = $1`, [a.id]);
  const shop = r.chance(0.7) ? r.pick(SHOPS) : null;
  const refs = [REFS[a.id % REFS.length], REFS[(Number(a.id) + 3) % REFS.length]];
  const mobile = /^09\d{9}$/.test(a.phone ?? '') ? a.phone : `0917${String(5_200_000 + Number(a.id)).slice(-7)}`;
  const sections: Row = {
    personal: { birthdate: birth, civil_status: r.pick(['Single', 'Married', 'Married']), nationality: 'Filipino', occupation: r.pick(JOBS) },
    contact: { mobile, viber: true, home_address: formatLocation(a.residence_location) ?? formatLocation(a.preferred_location) ?? 'Metro Manila' },
    valid_id: { done: true }, site: { confirmed: true },
    experience: { has_business: Boolean(shop), business: shop?.[0] ?? '', years: shop?.[1] ?? 0, franchised_before: r.chance(0.2) },
    funds: { sources: r.pick([['Savings'], ['Savings', 'Business income'], ['Savings', 'Loan'], ['Business income', 'Family support']]), note: '' },
    ownership: { type: 'Sole proprietor', partners: [] },
    references: { people: [{ name: refs[0], relation: 'Former employer', mobile: `0918${r.int(1_000_000, 9_999_999)}` }, { name: refs[1], relation: 'Family friend', mobile: `0927${r.int(1_000_000, 9_999_999)}` }] },
    declaration: { agreed: true },
  };
  const keys = Object.keys(sections).slice(0, only ?? 9);
  const data = { sections: Object.fromEntries(keys.map((k) => [k, sections[k]])), sections_done: Object.fromEntries(keys.map((k) => [k, true])) };
  await db.query(`insert into application_forms (applicant_id, data, submitted_at, created_at) values ($1, $2, $3, $4) on conflict (applicant_id) do update set data = excluded.data, submitted_at = excluded.submitted_at`,
    [a.id, JSON.stringify(data), only ? null : when, plusMinutes(when, -40)]);
  if (only) return;
  const declaration = await activeTemplate(db, 'declaration');
  const signed = await sign(x, a, 'application', applicationText(a, data, id, declaration.body), declaration.id, `APP-${String(a.applicant_code ?? a.id).replace(/^APL-/, '')}-v1`, when, seen);
  await note(db, a, 'application_signed', when, null, 'Application form e-signed by the applicant.', { signed_document_id: signed });
}

/** The proposed site: address, type, floor area and the photos. */
async function siteOf(x: Ctx, a: Row, when: Date, seen: Date | null, photos = 4): Promise<Row> {
  if (a.site?.location && Object.keys(a.site.photos ?? {}).length >= photos) return a;
  const wanted = a.preferred_location?.city_code ? a.preferred_location : a.residence_location;
  const { db } = x;
  const city = wanted?.city_code ?? (await db.query(`select code from psgc_cities where name = 'Parañaque City' limit 1`))[0].code;
  const [b] = await db.query(`select code from psgc_barangays where city_code = $1 order by (name = $2) desc, name limit 1`, [city, String(wanted?.barangay ?? '')]);
  const location = a.site?.location ?? await readLocation(db, { city_code: city, barangay_code: b?.code, barangay: wanted?.barangay ?? 'Poblacion', street: STREETS[Number(a.id) % STREETS.length] }, 'location', { full: true });
  const ids: Row = { ...(a.site?.photos ?? {}) };
  for (const [i, key] of (['front', 'traffic', 'inside', 'neighbours'] as const).slice(0, photos).entries()) ids[key] ??= await document(x, a, 'site_photo', key, plusMinutes(when, i * 2), seen);
  const site = { ...(a.site ?? {}), location, site_type: a.site?.site_type ?? ['Inline store', 'Mall kiosk', 'Inline store', 'Market stall'][Number(a.id) % 4], floor_area_sqm: a.site?.floor_area_sqm ?? 12 + (Number(a.id) % 5) * 3, photos: ids };
  await db.query(`update applicants set site = $2 where id = $1`, [a.id, JSON.stringify(site)]);
  return fresh(db, a.id);
}

const dateText = (d: Date) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }).format(d);
/** The LOI or the franchise agreement, from Admin's template. */
async function letter(x: Ctx, a: Row, kind: 'loi' | 'agreement', when: Date, seen: Date | null, countersigned: Date | null = null): Promise<void> {
  const { db } = x;
  if ((await db.query(`select 1 from signed_documents where applicant_id = $1 and kind = $2`, [a.id, kind])).length) return;
  const template = await activeTemplate(db, kind);
  const values = { ...await fieldsFor(db, a, kind, 1), signed_date: dateText(when) };
  const id = await sign(x, a, kind, fill(template.body, values), template.id, values.reference, when, seen);
  await note(db, a, `${kind}_signed`, when, null, kind === 'loi' ? 'Letter of Intent e-signed by the applicant.' : 'Franchise agreement e-signed by the applicant.', { signed_document_id: id });
  if (kind === 'loi') await db.query(`update applicants set site = coalesce(site, '{}'::jsonb) || $2::jsonb where id = $1`, [a.id, JSON.stringify({ loi_address: formatLocation(a.site?.location) })]);
  if (countersigned) {
    await db.query(`insert into agreement_countersigns (signed_document_id, user_id, signer_name, signature_png, signed_at) values ($1, $2, $3, $4, $5) on conflict do nothing`, [id, x.admin.id, x.admin.full_name, sampleSignature(x.admin.full_name), countersigned]);
    await note(db, a, 'agreement_countersigned', countersigned, x.admin.id, null);
  }
}

async function clearance(x: Ctx, a: Row, state: 'confirmed' | 'submitted' | 'uploaded', paid: Date, orNumber?: string): Promise<void> {
  const { db } = x;
  if ((await db.query(`select 1 from payment_clearances where applicant_id = $1`, [a.id])).length) return;
  const [pay] = await db.query(`select or_number, payment_date::text as day from payments where applicant_id = $1 and status = 'verified' order by payment_date desc, id desc limit 1`, [a.id]);
  const day = pay?.day?.slice(0, 10) ?? manilaDay(paid);
  const number = orNumber ?? pay?.or_number ?? `OR-${String(20_000 + Number(a.id)).slice(-6)}`;
  const taken = (await db.query(`select 1 from payment_clearances where lower(btrim(or_number)) = lower(btrim($1))`, [number])).length;
  const sent = at(workday(day, 1), '10:20');
  const reviewed = plusMinutes(sent, 95);
  await document(x, a, 'payment_clearance', 'receipt', sent, state === 'confirmed' ? reviewed : null);
  await db.query(
    `insert into payment_clearances (applicant_id, paid_on, or_number, remarks, state, submitted_by_user_id, submitted_at, reviewed_by_user_id, reviewed_at, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $7)`,
    [a.id, day, taken ? `${number}-${a.id}` : number, 'Full payment received.', state, state === 'uploaded' ? null : a.assigned_sales_user_id ?? x.sales.id, sent, state === 'confirmed' ? x.admin.id : null, state === 'confirmed' ? reviewed : null]);
  await note(db, a, state === 'uploaded' ? 'clearance_uploaded' : 'clearance_submitted', sent, state === 'uploaded' ? null : a.assigned_sales_user_id ?? x.sales.id, state === 'uploaded' ? 'Proof of payment sent by the applicant.' : 'Payment clearance submitted.');
  if (state === 'confirmed') await note(db, a, 'clearance_confirmed', reviewed, x.admin.id, 'Payment clearance confirmed: fully paid.');
}

const submission = (x: Ctx, a: Row, stage: string, submitted: Date, approved: Date | null) => x.db.query(
  `insert into applicant_stage_submissions (applicant_id, stage, state, submitted_by_user_id, submitted_at, reviewed_by_user_id, reviewed_at, remarks, older_record) values ($1, $2, $3, $4, $5, $6, $7, null, false)
   on conflict (applicant_id, stage) do update set state = excluded.state, submitted_by_user_id = excluded.submitted_by_user_id, submitted_at = excluded.submitted_at,
     reviewed_by_user_id = excluded.reviewed_by_user_id, reviewed_at = excluded.reviewed_at, remarks = null, older_record = false`,
  [a.id, stage, approved ? 'approved' : 'submitted', a.assigned_sales_user_id ?? x.sales.id, submitted, approved ? x.admin.id : null, approved]);

// ---------------------------------------------------------------- 1. papers of the stages already passed
/** What is left to do in the stage they are in, so every button has somebody to try it on:
 *  admin = submitted, waiting for Admin; sales = complete, Sales submits it; link = sent, not signed yet; the rest stays open. */
const NOW_AT: Record<string, 'admin' | 'sales' | 'link' | 'photos'> = {
  'Xavier Jimenez': 'admin', 'Yvonne Panganiban': 'admin', 'Abigail Santos': 'admin', 'Tristan Lim': 'sales', 'Ursula Diaz': 'sales', 'Sheila Uy': 'link', 'Liza Marquez': 'photos',
  'Benedict Rosales': 'admin', 'Camille Ilagan': 'admin', 'Francis Leonardo': 'sales', 'Darwin Mallari': 'sales', 'Erika Gutierrez': 'link',
};
const OWN_ACCOUNTS = ['Ceejay Francisco', 'John Rey Carillo'];

export async function fillPapers(x: Ctx, now = new Date()): Promise<Row[]> {
  const { db } = x;
  const names = [...[...ACTIVE, ...PIPELINE].map((p) => `${p.first} ${p.last}`), ...OWN_ACCOUNTS];
  const people = await db.query(
    `select a.* from applicants a where a.full_name = any($1::text[]) and a.archived_at is null and coalesce(a.status, '') <> 'rejected' and a.stage <> 'orientation'
       and (a.stage = 'active' or a.email ilike '%@demo.example.com' or a.email ilike '%@gmail.com') order by a.id`, [`{${names.map((n) => `"${n}"`).join(',')}}`]);
  const done: Row[] = [];
  for (let a of people) {
    const stage = a.stage as Stage;
    const passed = STAGES.slice(0, STAGES.indexOf(stage)).filter((s) => s !== 'active');
    const subs = new Map((await db.query(`select * from applicant_stage_submissions where applicant_id = $1`, [a.id])).map((s) => [s.stage, s]));
    const filled = passed.every((s) => subs.get(s)?.state === 'approved' && !subs.get(s)!.older_record);
    if (filled) continue;
    const act = async (type: string) => (await db.query(`select * from activity_schedules where applicant_id = $1 and activity_type = $2 and status = 'completed' order by starts_at desc limit 1`, [a.id, type]))[0] ?? null;
    const [orientation, training] = [await act('orientation'), await act('training')];
    const until = new Date(a.approved_at ?? a.stage_entered_at ?? now);
    const started = new Date(a.created_at);
    const base = orientation ? manilaDay(new Date(orientation.starts_at)) : manilaDay(started);
    // Papers follow the real order of the days: after the orientation, before the approval. An account approved
    // within a few days of its first record (the two accounts of the team) gets them spread inside those days.
    const quick = stage === 'active' && until.getTime() - at(base, '09:00').getTime() < 12 * 86_400_000;
    const inside = (share: number) => new Date(started.getTime() + share * (until.getTime() - started.getTime()));
    const appDay = workday(base, 2);
    const given = a.loi_submission_date ? String(new Date(a.loi_submission_date).toISOString()).slice(0, 10) : null;
    const loiDay = given && given > appDay ? given : workday(base, 8);
    const agreeDay = workday(loiDay, 2);
    const t = quick
      ? { oriented: inside(0.1), app: inside(0.25), appOk: inside(0.35), loi: inside(0.5), loiOk: inside(0.58), agree: inside(0.68), agreeOk: inside(0.75), trained: inside(0.8), active: until }
      : {
        oriented: new Date(orientation?.reviewed_at ?? at(workday(base, 1), '10:00')), app: at(appDay, '10:40'), appOk: at(workday(appDay, 1), '14:10'), loi: at(loiDay, '11:15'), loiOk: at(workday(loiDay, 1), '15:30'),
        agree: at(agreeDay, '10:05'), agreeOk: at(workday(agreeDay, 1), '13:45'), trained: new Date(training?.reviewed_at ?? plusMinutes(new Date(training?.ends_at ?? until), 90)), active: until,
      };
    const soon = (d: Date, minutes: number) => plusMinutes(d, quick ? 1 : minutes);
    if (passed.includes('orientation')) await submission(x, a, 'orientation', new Date(orientation?.completion_submitted_at ?? plusMinutes(t.oriented, -30)), t.oriented);
    if (passed.includes('application')) { await application(x, a, t.app, t.appOk); await submission(x, a, 'application', soon(t.app, 75), t.appOk); }
    a = await fresh(db, a.id);
    if (passed.includes('loi_site')) {
      a = await siteOf(x, a, soon(t.loi, -60), t.loiOk);
      await letter(x, a, 'loi', t.loi, t.loiOk);
      await db.query(`update applicants set site_visited = true, site_visited_on = $2 where id = $1 and site_visited is null`, [a.id, manilaDay(t.loiOk)]);
      await submission(x, a, 'loi_site', soon(t.loi, 50), t.loiOk);
    }
    if (passed.includes('payment')) { await letter(x, a, 'agreement', t.agree, t.agreeOk, t.agreeOk); await submission(x, a, 'payment', soon(t.agree, 40), t.agreeOk); await clearance(x, a, 'confirmed', t.agreeOk); }
    if (passed.includes('training') || subs.get('training')?.older_record) await submission(x, a, 'training', new Date(training?.completion_submitted_at ?? plusMinutes(t.trained, -60)), t.trained);
    if (passed.includes('activation')) await submission(x, a, 'activation', soon(t.active, -60), t.active);

    // The stage they are in now.
    const left = NOW_AT[a.full_name];
    const today = at(workdayBefore(manilaDay(now), 2), '10:30');
    a = await fresh(db, a.id);
    const link = (s: string, opened: Date | null) => db.query(
      `insert into applicant_links (applicant_id, stage, link_hash, email, expires_at, opened_at, created_by_user_id, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [a.id, s, `demo-ready-${a.id}-${s}`, a.email, plusMinutes(now, 21 * 1440), opened, a.assigned_sales_user_id ?? x.sales.id, today]);
    if (left) await db.query(`update applicants set stage_entered_at = least(stage_entered_at, $2) where id = $1`, [a.id, plusMinutes(today, -45)]);
    if (stage === 'loi_site' && left) {
      a = await siteOf(x, a, today, null, left === 'photos' ? 2 : 4);
      if (left === 'link') await link('loi_site', plusMinutes(today, 190));
      if (left === 'admin' || left === 'sales') await letter(x, a, 'loi', plusMinutes(today, 60), null);
    }
    if (stage === 'payment' && left) { if (left === 'link') await link('payment', null); else await letter(x, a, 'agreement', plusMinutes(today, 60), null); }
    if (left === 'admin' && ['loi_site', 'payment'].includes(stage)) { await submission(x, a, stage, plusMinutes(today, 240), null); await note(db, a, 'stage_submitted', plusMinutes(today, 240), a.assigned_sales_user_id, `${STAGE_INFO[stage].label} submitted for review.`, { stage }); }
    done.push({ name: a.full_name, stage: STAGE_INFO[stage].short, passed: passed.length, now: !left ? (stage === 'active' ? '-' : 'open') : left === 'admin' ? 'waiting for Admin' : left === 'sales' ? 'Sales submits' : left === 'link' ? 'waiting for the applicant' : 'site not complete' });
  }
  return done;
}

// ---------------------------------------------------------------- 2. new demo applicants
type New = { name: string; brand: string; sales: 'S' | 'H'; city: string; source: string; inquiry: string; at: 'orientation' | 'application' | 'training'; left?: 'half' | 'sales' | 'admin' | 'attended'; pay?: 'confirmed' | 'submitted' | 'uploaded' };
export const READY_PEOPLE: New[] = [
  { name: 'Alyssa Monteverde', brand: 'Kkopi', sales: 'S', city: 'Parañaque City', source: 'facebook', inquiry: '2026-10-26', at: 'training', pay: 'confirmed' },
  { name: 'Bryan Salcedo', brand: 'GoDo', sales: 'H', city: 'Quezon City', source: 'referral', inquiry: '2026-10-27', at: 'training', pay: 'submitted' },
  { name: 'Celine Abrenica', brand: 'Daily Dash', sales: 'H', city: 'Imus City', source: 'viber', inquiry: '2026-10-28', at: 'training', pay: 'uploaded' },
  { name: 'Dante Peralta', brand: 'La Pasta', sales: 'S', city: 'Antipolo City', source: 'walk_in', inquiry: '2026-10-29', at: 'training' },
  { name: 'Eliza Macaraeg', brand: 'Kkopi', sales: 'H', city: 'Taguig City', source: 'gmail', inquiry: '2026-10-30', at: 'training', pay: 'confirmed' },
  { name: 'Franco Delgado', brand: 'GoDo', sales: 'S', city: 'Biñan City', source: 'facebook', inquiry: '2026-11-03', at: 'training' },
  { name: 'Giselle Soliman', brand: 'Daily Dash', sales: 'H', city: 'Marikina City', source: 'facebook', inquiry: '2026-11-04', at: 'training' },
  { name: 'Harvey Evangelista', brand: 'La Pasta', sales: 'S', city: 'Pasig City', source: 'referral', inquiry: '2026-10-22', at: 'training', left: 'attended', pay: 'submitted' },
  { name: 'Ingrid Tuazon', brand: 'Kkopi', sales: 'H', city: 'Bacoor City', source: 'viber', inquiry: '2026-10-23', at: 'training', left: 'attended', pay: 'confirmed' },
  { name: 'Jonas Belmonte', brand: 'GoDo', sales: 'S', city: 'Las Piñas City', source: 'facebook', inquiry: '2026-11-24', at: 'application', left: 'half' },
  { name: 'Krista Alonzo', brand: 'Daily Dash', sales: 'H', city: 'Mandaluyong City', source: 'walk_in', inquiry: '2026-11-25', at: 'application', left: 'sales' },
  { name: 'Lorenzo Buenaventura', brand: 'Kkopi', sales: 'S', city: 'Muntinlupa City', source: 'gmail', inquiry: '2026-11-26', at: 'application', left: 'admin' },
  { name: 'Mariel Custodio', brand: 'La Pasta', sales: 'H', city: 'Santa Rosa City', source: 'referral', inquiry: '2026-11-27', at: 'application', left: 'admin' },
  { name: 'Nathan Quizon', brand: 'Kkopi', sales: 'S', city: 'Calamba City', source: 'facebook', inquiry: '2026-12-10', at: 'orientation' },
  { name: 'Nadine Sarmiento', brand: 'Daily Dash', sales: 'S', city: 'Dasmariñas City', source: 'viber', inquiry: '2026-12-11', at: 'orientation' },
  { name: 'Patrick Galvez', brand: 'GoDo', sales: 'H', city: 'Caloocan City', source: 'walk_in', inquiry: '2026-12-14', at: 'orientation' },
  { name: 'Queenie Lazaro', brand: 'La Pasta', sales: 'H', city: 'Makati City', source: 'facebook', inquiry: '2026-12-15', at: 'orientation' },
  { name: 'Rodel Marasigan', brand: 'Kkopi', sales: 'H', city: 'Lipa City', source: 'referral', inquiry: '2026-12-16', at: 'orientation' },
  { name: 'Stella Bondoc', brand: 'Daily Dash', sales: 'S', city: 'Valenzuela City', source: 'gmail', inquiry: '2026-12-17', at: 'orientation' },
  { name: 'Timothy Uson', brand: 'GoDo', sales: 'H', city: 'Manila', source: 'facebook', inquiry: '2026-12-18', at: 'orientation' },
  { name: 'Ulysses Padilla', brand: 'La Pasta', sales: 'S', city: 'General Trias City', source: 'viber', inquiry: '2026-12-21', at: 'orientation' },
  { name: 'Vanessa Roque', brand: 'Kkopi', sales: 'H', city: 'San Pedro City', source: 'facebook', inquiry: '2026-12-22', at: 'orientation' },
];

const TITLES: Record<string, string> = { orientation: 'Orientation/Tasting', training: 'Crew training' };
async function book(x: Ctx, a: Row, type: 'orientation' | 'training', day: string, from: string, booked: Date): Promise<Row> {
  const handler = Number(a.assigned_sales_user_id);
  const start = at(day, from);
  const minutes = type === 'orientation' ? 120 : 180;
  const [row] = await x.db.query(
    `insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, duration_minutes, status, approval_status, scheduled_by_user_id, assigned_to_user_id, venue, participants, agreed_via, live_key, created_at)
     values ($1, $2, $3, $4, $5, $6, 'confirmed', 'immediate', $7, $7, 'Main Office (In-person)', $8, 'call', $9, $10) returning *`,
    [a.id, type, `${TITLES[type]} — ${a.full_name} (${day})`, start, plusMinutes(start, minutes), minutes, handler, JSON.stringify([a.full_name]), `${a.id}:${type}`, booked]);
  await syncActivity(x.db, row, handler);
  await note(x.db, a, 'schedule_created', booked, handler, `${TITLES[type]} scheduled for ${day} ${from}.`, { activity_id: row.id });
  return (await x.db.query(`select * from activity_schedules where id = $1`, [row.id]))[0];
}

/** Sales logged the session as attended; `approved`: Admin approved the stage then (null: still waiting for Admin). */
async function attend(x: Ctx, a: Row, act: Row, approved: Date | null): Promise<void> {
  const { db } = x;
  const type = act.activity_type as 'orientation' | 'training';
  const logged = plusMinutes(new Date(act.ends_at), 20);
  const [name] = await db.query(`select full_name from users where id = $1`, [act.assigned_to_user_id ?? x.sales.id]);
  const by = Number(act.assigned_to_user_id ?? x.sales.id);
  if (approved) {
    const key = type === 'orientation' ? 'orientation_attended' : 'training_completed';
    await db.query(`update applicants set milestones = coalesce(milestones, '{}'::jsonb) || $2::jsonb, milestone_details = coalesce(milestone_details, '{}'::jsonb) || $3::jsonb, brand_locked_at = case when $4 then coalesce(brand_locked_at, $5) else brand_locked_at end where id = $1`,
      [a.id, JSON.stringify({ [key]: true }), JSON.stringify({ [key]: { on: new Date(approved.getTime() + 8 * 3_600_000).toISOString().slice(0, 16), by: x.admin.full_name, by_user_id: Number(x.admin.id) } }), type === 'orientation', approved]);
  }
  const [row] = await db.query(
    `update activity_schedules set status = 'completed', attended = true, actual_started_at = starts_at, handler_name = $2, completed_at = $3, completion_submitted_at = $3, completion_submitted_by_user_id = $4,
       result_notes = $5, selected_brand_id = $6, review_status = $7, reviewed_by_user_id = $8, reviewed_at = $9 where id = $1 returning *`,
    [act.id, name?.full_name ?? null, logged, by, type === 'orientation' ? 'Attended the full session and tasted the menu.' : 'Completed the crew training: recipes, equipment, hygiene and daily inventory recording.',
      type === 'orientation' ? a.preferred_brand_id : null, approved ? 'approved' : 'submitted', approved ? x.admin.id : null, approved]);
  await syncActivity(db, row, by);
  await db.query(`update schedule_session_participants set logged_at = $2, logged_by_user_id = $3 where activity_schedule_id = $1`, [act.id, logged, by]);
  await note(db, a, 'activity_completed', logged, by, `${TITLES[type]} marked Attended.`, { activity_id: act.id, activity_type: type });
  if (a.stage === type) await submission(x, a, type, logged, approved);
}

/** Admin approved a stage on that day: the next one opens, with the history the system writes. */
async function advance(x: Ctx, a: Row, stage: Stage, when: Date): Promise<Row> {
  const next = (await nextOpenStage(x.db, a.id, stage))!;
  await note(x.db, a, 'stage_approved', when, x.admin.id, `${STAGE_INFO[stage].label} approved.`, { stage });
  await note(x.db, a, 'stage_entered', plusMinutes(when, 1), x.admin.id, `${STAGE_INFO[stage].label} approved.`, { from_label: STAGE_INFO[stage].label, to_label: STAGE_INFO[next].label }, stage, next);
  await x.db.query(`update applicants set stage = $2, status = $3, stage_entered_at = $4, approved_at = case when $2 = 'activation' then coalesce(approved_at, $4) else approved_at end where id = $1`, [a.id, next, LEGACY_STATUS[next], when]);
  return fresh(x.db, a.id);
}

export async function addReadyPeople(x: Ctx, now = new Date()): Promise<Row[]> {
  const { db } = x;
  const made: Row[] = [];
  const today = manilaDay(now);
  for (const [i, p] of READY_PEOPLE.entries()) {
    if ((await db.query(`select 1 from applicants where full_name = $1`, [p.name])).length) continue;
    const handler = p.sales === 'H' ? x.herald : x.sales;
    const [first, ...rest] = p.name.split(' ');
    const email = demoEmail({ first, last: rest.join(' ') });
    const phone = `0917${String(6_310_000 + i * 7_919).padStart(7, '0')}`;
    const [brand] = await db.query(`select id from brands where name = $1`, [p.brand]);
    const [city] = await db.query(`select code from psgc_cities where name in ($1, 'City of ' || $1) or name ilike $1 || '%' order by (name = $1) desc, length(name) limit 1`, [p.city]);
    if (!city) throw new Error(`City not found: ${p.city}`);
    const [b] = await db.query(`select code from psgc_barangays where city_code = $1 order by name offset (select count(*) / 3 from psgc_barangays where city_code = $1) limit 1`, [city.code]);
    const place = (await readLocation(db, { city_code: city.code, barangay_code: b?.code, barangay: 'Poblacion' }, 'location', {}))!;
    const asked = at(p.inquiry, '10:15'); const converted = at(workday(p.inquiry, 2), '10:30');
    const [inquiry] = await db.query(
      `insert into franchise_inquiries (lead_name, first_name, last_name, email, phone, viber_number, source, preferred_brand_id, status, converted_from_status, remarks, encoded_by_user_id, endorsed_to_user_id, endorsed_by_user_id,
         inquiry_date, created_at, status_changed_at, residence_location, preferred_location, current_city, preferred_franchise_location, no_preferred_location, email_confirmed_at)
       values ($1, $2, $3, $4, $5, $5, $6, $7, 'converted', 'endorsed', $8, $9, $10, $9, $11, $12, $13, $14, $14, $15, $16, false, $12) returning id`,
      [p.name, first, rest.join(' '), email, phone, p.source, brand.id, `Interested in a ${p.brand} franchise in ${place.city}.`, x.marketing.id, x.admin.id, p.inquiry, asked, converted, JSON.stringify(place), place.city, `${place.city}, ${place.province}`]);
    const leadCode = await assignPublicCode(db, 'franchise_inquiries', 'lead_code', 'LD', Number(inquiry.id));
    const [row] = await db.query(
      `insert into applicants (inquiry_id, preferred_brand_id, inquiry_brand_id, full_name, email, phone, status, stage, stage_entered_at, application_date, notes, created_at, assigned_sales_user_id, assigned_sales_at, assigned_sales_by_user_id, residence_location, preferred_location, no_preferred_location)
       values ($1, $2, $2, $3, $4, $5, 'scheduled', 'orientation', $6, $7, $8, $6, $9, $6, $10, $11, $11, false) returning id`,
      [inquiry.id, brand.id, p.name, email, phone, converted, manilaDay(converted), `Interested in a ${p.brand} franchise.`, handler.id, x.admin.id, JSON.stringify(place)]);
    await assignPublicCode(db, 'applicants', 'applicant_code', 'APL', Number(row.id));
    let a = await fresh(db, row.id);
    await note(db, a, 'converted', converted, x.admin.id, 'Created from inquiry.', { inquiry_id: inquiry.id, lead_code: leadCode }, null, a.status);
    await note(db, a, 'sales_assigned', plusMinutes(converted, 1), x.admin.id, `Assigned to ${handler.full_name}.`);
    const call = (when: Date, notes: string) => db.query(`insert into follow_ups (followable_type, followable_id, user_id, actor_role, contacted_at, channel, outcome, notes, created_at) values ('applicant', $1, $2, 'sales', $3, $4, 'reached', $5, $3)`, [a.id, handler.id, when, i % 2 ? 'call' : 'viber', notes]);
    await call(plusMinutes(converted, 200), 'Explained the franchise process and the next steps.');
    made.push({ name: p.name, stage: STAGE_INFO[p.at].short, now: p.at === 'orientation' ? 'to schedule' : p.left === 'admin' || p.left === 'attended' ? 'waiting for Admin' : p.left === 'sales' ? 'Sales submits' : p.left === 'half' ? 'form half filled' : 'to schedule' });
    if (p.at === 'orientation') continue;

    // Orientation & Tasting attended, then the stages up to the one they are in.
    const oDay = workday(manilaDay(converted), 4 + (i % 3));
    const oAct = await book(x, a, 'orientation', oDay, '09:00', plusMinutes(converted, 240));
    const oOk = at(workday(oDay, 1), '10:10');
    await attend(x, a, oAct, oOk);
    a = await advance(x, a, 'orientation', oOk);
    const appDay = p.at === 'application' ? workdayBefore(today, 2) : workday(oDay, 4);
    const appOk = at(workday(appDay, 1), '14:20');
    await application(x, a, at(appDay, '10:50'), p.at === 'training' ? appOk : null, p.left === 'half' ? 5 : null);
    if (p.at === 'application') {
      if (p.left === 'admin') { await submission(x, a, 'application', at(appDay, '15:05'), null); await note(db, a, 'stage_submitted', at(appDay, '15:05'), handler.id, 'Application submitted for review.', { stage: 'application' }); }
      await db.query(`update applicants set stage_entered_at = greatest(stage_entered_at, $2) where id = $1`, [a.id, at(appDay, '09:10')]);
      await call(at(appDay, '09:30'), 'Reminded about the application form and the valid ID.');
      continue;
    }
    await submission(x, a, 'application', at(appDay, '15:05'), appOk);
    a = await advance(x, a, 'application', appOk);
    const loiDay = workday(appDay, 5); const loiOk = at(workday(loiDay, 1), '15:10');
    a = await siteOf(x, a, at(loiDay, '09:40'), loiOk);
    await letter(x, a, 'loi', at(loiDay, '11:20'), loiOk);
    await db.query(`update applicants set site_visited = true, site_visited_on = $2 where id = $1`, [a.id, loiDay]);
    await submission(x, a, 'loi_site', at(loiDay, '14:30'), loiOk);
    a = await advance(x, a, 'loi_site', loiOk);
    const signDay = workday(loiDay, 4); const signOk = at(workday(signDay, 1), '11:40');
    await letter(x, a, 'agreement', at(signDay, '10:25'), signOk, signOk);
    await submission(x, a, 'payment', at(signDay, '13:30'), signOk);
    a = await advance(x, a, 'payment', signOk);
    if (p.pay) await clearance(x, a, p.pay, at(workday(signDay, 3), '10:00'), `OR-${30_110 + i * 37}`);
    if (p.left === 'attended') {
      const day = workdayBefore(today, 2 + (i % 2));
      await attend(x, a, await book(x, a, 'training', day, '14:00', at(workdayBefore(day, 5), '11:00')), null);
    }
    const fresher = at(workdayBefore(today, 3), '11:40');
    await db.query(`update applicants set stage_entered_at = greatest(stage_entered_at, $2) where id = $1`, [a.id, fresher]);
    await call(plusMinutes(fresher, 150), 'Confirmed the training schedule and what to bring.');
  }
  return made;
}

// ---------------------------------------------------------------- 3. a session on every working day
type Slot = [day: number, type: 'orientation' | 'training', from: string, names: string[]];
/** Working day 0 is Monday, January 11, 2027. Everybody in one session has the same Sales user, as the scheduler requires. */
const CALENDAR: Slot[] = [
  [0, 'orientation', '13:00', ['Joshua Ramos', 'Nathan Quizon', 'Nadine Sarmiento']],
  [1, 'training', '14:00', ['Bryan Salcedo']],
  [2, 'orientation', '13:00', ['Patricia Gonzales', 'Patrick Galvez']],
  [3, 'training', '14:00', ['Alyssa Monteverde']],
  [4, 'orientation', '14:00', ['Ronald Soriano']], [4, 'training', '13:00', ['Celine Abrenica']],
  [5, 'orientation', '13:00', ['Gerald Pascual', 'Queenie Lazaro']],
  [6, 'training', '14:00', ['Dante Peralta']],
  [7, 'orientation', '10:00', ['Lorna Castillo']], [7, 'training', '14:00', ['Eliza Macaraeg']],
  [8, 'orientation', '14:00', ['Rodel Marasigan']],
  [9, 'training', '14:00', ['Franco Delgado']],
  [10, 'orientation', '13:00', ['Vince Ortega', 'Stella Bondoc']],
  [11, 'training', '14:00', ['Giselle Soliman']],
  [12, 'orientation', '13:00', ['Timothy Uson']],
  [13, 'orientation', '14:00', ['Ulysses Padilla']],
  [14, 'orientation', '13:00', ['Vanessa Roque']],
];
const BOOKED = CALENDAR.flatMap((s) => s[3]);
export const FIRST_DAY = '2027-01-11';

export async function bookDefenseDays(x: Ctx, now = new Date(), first = FIRST_DAY): Promise<Row[]> {
  const { db } = x;
  const today = manilaDay(now);
  let day = first > today ? first : workday(today, 1);
  while (!isWorkingDay(day)) day = plusDays(day, 1);
  const out: Row[] = [];
  for (const [n, type, from, names] of CALENDAR) {
    const on = n ? workday(day, n) : day;
    const people: string[] = [];
    for (const name of names) {
      const [a] = await db.query(
        `select a.* from applicants a where a.full_name = $1 and a.stage = $2 and a.archived_at is null and coalesce(a.status, '') <> 'rejected'
           and not exists (select 1 from activity_schedules s where s.applicant_id = a.id and s.activity_type = $2 and s.status not in ('cancelled', 'no_show') and s.approval_status <> 'rejected') order by a.id limit 1`, [name, type]);
      if (!a) continue;
      const minutes = type === 'orientation' ? 120 : 180;
      // Another session of that Sales user is in the way: another time of the same day.
      let time: string | null = null;
      for (const t of [from, '13:00', '14:00', '10:00', '09:00', ...(type === 'orientation' ? ['15:00'] : [])]) if (!(await clash(db, Number(a.assigned_sales_user_id), type, at(on, t), minutes, []))) { time = t; break; }
      if (!time) { out.push({ day: on, time: from, session: TITLES[type], people: `${name}: not booked, the Sales user is busy the whole day` }); continue; }
      await book(x, a, type, on, time, plusMinutes(now, -30));
      if (time !== from) { out.push({ day: on, time, session: TITLES[type], people: name }); continue; }
      people.push(name);
    }
    if (people.length) out.push({ day: on, time: from, session: TITLES[type], people: people.join(', ') });
  }
  return out;
}

/** The Sales user is already in another session then, or within an hour of it. A session of the same kind at the same time is joined. */
async function clash(db: Db, handler: number, type: string, start: Date, minutes: number, mine: number[]): Promise<string | null> {
  const [row] = await db.query(
    `select s.activity_type, s.start_at from schedule_sessions s where s.handler_id = $1 and s.status in ('pending', 'confirmed') and not (s.id = any($5::bigint[])) and not (s.activity_type = $2 and s.start_at = $3)
       and s.start_at < $4::timestamptz + interval '1 hour' and s.end_at > $3::timestamptz - interval '1 hour' limit 1`, [handler, type, start, plusMinutes(start, minutes), `{${mine.join(',')}}`]);
  return row ? `the Sales user has ${TITLES[row.activity_type] ?? row.activity_type} at ${new Date(row.start_at).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })}` : null;
}

// ---------------------------------------------------------------- 4. sessions that are over
/** Demo sessions never logged whose day for logging has passed ("Log overdue"): attended. Admin approved all but the
 *  latest Orientation and the latest Training, which stay as the "waiting for Admin" examples. */
export async function settlePast(x: Ctx, now = new Date(), keep = ['Wendy Chua', 'Wilma Chan']): Promise<Row[]> {
  const { db } = x;
  const open = (await db.query(
    `select s.*, a.full_name from activity_schedules s join applicants a on a.id = s.applicant_id where s.status in ('pending', 'confirmed') and s.approval_status <> 'rejected' and s.activity_type in ('orientation', 'training')
       and s.ends_at < $1 and a.email ilike '%example.com' and a.archived_at is null and not (a.full_name = any($2::text[])) order by s.starts_at desc, s.id desc`, [now, `{${keep.map((n) => `"${n}"`).join(',')}}`]))
    .filter((s) => attendedUntil(s.ends_at) < now);
  const out: Row[] = [];
  const waiting = new Set<string>();
  for (const act of open) {
    const a = await fresh(db, act.applicant_id);
    const hold = a.stage === act.activity_type && !waiting.has(act.activity_type);
    if (hold) waiting.add(act.activity_type);
    const ok = hold ? null : at(workday(manilaDay(new Date(act.starts_at)), 1), '10:10');
    await attend(x, a, act, ok);
    if (ok && a.stage === act.activity_type) await advance(x, await fresh(db, a.id), a.stage as Stage, ok);
    out.push({ name: act.full_name, session: TITLES[act.activity_type], day: manilaDay(new Date(act.starts_at)), result: hold ? 'attended, waiting for Admin' : 'attended, approved' });
  }
  return out.reverse();
}

// ---------------------------------------------------------------- 5. the exact time of the redefense
/** Puts one Orientation/Tasting (everybody in it) and one Training booked above at that day and time, so both can be completed in
 *  front of the panel. A time too late for a whole session starts it earlier the same afternoon: it is under way by then. */
export async function placeAt(x: Ctx, day: string, time: string): Promise<Row[]> {
  const { db } = x;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('Write the schedule as "2027-01-19 14:00".');
  if (!isWorkingDay(day)) throw new Error(`${day} is not a working day (Monday to Friday, no holidays).`);
  if (time < '09:00' || time > '17:00') throw new Error('The office is open from 09:00 to 17:00.');
  const out: Row[] = [];
  for (const type of ['orientation', 'training'] as const) {
    const minutes = type === 'orientation' ? 120 : 180;
    const latest = type === 'orientation' ? '15:00' : '14:00';
    const from = time > latest ? latest : time;
    const start = at(day, from);
    const sessions = await db.query(
      `select s.id, s.handler_id, s.start_at, array_agg(p.activity_schedule_id) as acts, string_agg(a.full_name, ', ' order by a.id) as people, bool_and(a.full_name = any($2::text[])) as ours
       from schedule_sessions s join schedule_session_participants p on p.session_id = s.id and p.attendance_status not in ('cancelled', 'removed') join applicants a on a.id = p.applicant_id
       where s.activity_type = $1 and s.status in ('pending', 'confirmed') and s.end_at > now() group by s.id order by abs(extract(epoch from s.start_at - $3::timestamptz)), s.id`, [type, `{${BOOKED.map((n) => `"${n}"`).join(',')}}`, start]);
    const there = sessions.find((s) => new Date(s.start_at).getTime() === start.getTime());
    if (there) { out.push({ session: TITLES[type], when: `${day} ${from}`, people: there.people, note: 'already there' }); continue; }
    let placed = false;
    for (const s of sessions.filter((v) => v.ours)) {
      const handler = s.handler_id === null ? 0 : Number(s.handler_id);
      if (await clash(db, handler, type, start, minutes, [Number(s.id)])) continue;
      await db.query(`update schedule_sessions set start_at = $2, end_at = $3, updated_at = now() where id = $1`, [s.id, start, plusMinutes(start, minutes)]);
      await db.query(`update activity_schedules s set starts_at = $2, ends_at = $3, duration_minutes = $4, title = $5 || ' — ' || a.full_name || ' (' || $6 || ')' from schedule_session_participants p, applicants a where p.activity_schedule_id = s.id and p.session_id = $1 and a.id = s.applicant_id and s.status in ('pending', 'confirmed')`,
        [s.id, start, plusMinutes(start, minutes), minutes, TITLES[type], day]);
      out.push({ session: TITLES[type], when: `${day} ${from}`, people: s.people, note: `moved from ${new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(s.start_at))}` });
      placed = true;
      break;
    }
    if (!placed) out.push({ session: TITLES[type], when: `${day} ${from}`, people: '-', note: 'no session could be moved there' });
  }
  return out;
}
