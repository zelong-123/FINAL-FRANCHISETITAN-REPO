// Pages without a sign-in: the public inquiry form (link or QR) and the Applicant link.
// Everything here is rate-limited, validated on the server and recorded; nothing here can read
// another person's data. The Applicant link opens only with a code emailed to the applicant.
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../lib/env.ts';
import type { Db, Row } from '../lib/db.ts';
import { abort, fail, ok } from '../lib/http.ts';
import { readInput } from '../lib/validate.ts';
import { barangaysOf, locationReference, readLocation, formatLocation } from '../services/psgc.ts';
import { notifyRoles } from '../services/notifications.ts';
import { noteRecord, noteRole } from '../services/recordNews.ts';
import { assignPublicCode } from '../services/users.ts';
import { notifyAssignedSales } from '../services/accountability.ts';
import { logEvent } from '../services/applicantStage.ts';
import { maskEmail, newToken, sendEmail, sha256 } from '../services/redesign/mailer.ts';
import {
  activeTemplate, adultBirthdate, applicationText, checkSignature, cleanSection, FORM_SECTIONS, FUND_SOURCES, ID_TYPES, namesMatch, OWNERSHIP, preview, readPhilsysQr, storeSigned,
} from '../services/redesign/documents.ts';
import { assertNotInReview, latestSigned, loiOutdated, stageOf, STAGE_INFO, submissionOf } from '../services/redesign/stages.ts';
import { noticeByToken, requestBlocker, requestOptions, requestSchedule, sessionTitle } from '../services/schedule/notices.ts';
import { storeUpload } from './redesign.ts';
import { CLEARANCE_STAGES, clearanceOf, saveClearance } from '../services/redesign/clearance.ts';

export const publicRoutes = new Hono<AppEnv>();

export const BUDGETS = ['Below ₱500k', '₱500k – ₱1M', '₱1M – ₱2M', 'Above ₱2M'];
const NAME = /^[A-Za-zÀ-ÿÑñ .'-]{2,60}$/;
const PHONE = /^09\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (v: unknown, max = 255) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const ip = (c: Context<AppEnv>) => clean(c.req.header('x-forwarded-for')?.split(',')[0] ?? c.req.header('cf-connecting-ip') ?? '', 60);

// ---- Public inquiry form ----
publicRoutes.get('/public/form-config', async (c) => {
  const { db } = c.get('deps');
  const brands = await db.query(`select id, name, description from brands where is_active order by name`);
  const privacy = await activeTemplate(db, 'privacy');
  return ok(c, { brands, budgets: BUDGETS, privacy: { body: privacy.body, version: `privacy-v${privacy.version}` } });
});

publicRoutes.get('/public/locations', async (c) => {
  c.header('Cache-Control', 'public, max-age=86400');
  return ok(c, await locationReference(c.get('deps').db));
});

publicRoutes.get('/public/locations/:city/barangays', async (c) => {
  c.header('Cache-Control', 'public, max-age=86400');
  return ok(c, await barangaysOf(c.get('deps').db, c.req.param('city')));
});

publicRoutes.post('/public/inquiries', async (c) => {
  const { db } = c.get('deps');
  const input = await readInput(c);
  // Honeypot: people never see this field; bots fill it. Answer as if it worked.
  if (clean(input.website)) return ok(c, { reference: 'INQ-0000' }, 'Thank you.');
  const first = clean(input.first_name, 60);
  const last = clean(input.last_name, 60);
  if (!NAME.test(first)) fail('first_name', 'Enter your first name (letters only).');
  if (!NAME.test(last)) fail('last_name', 'Enter your last name (letters only).');
  const email = clean(input.email, 255).toLowerCase();
  if (!EMAIL.test(email)) fail('email', 'Enter a valid email address.');
  const mobile = clean(input.mobile, 20).replace(/\D/g, '');
  if (!PHONE.test(mobile)) fail('mobile', 'Enter an 11-digit mobile number that starts with 09.');
  const brandId = input.brand_id ? Number(input.brand_id) : null;
  if (brandId && !(await db.query(`select 1 from brands where id = $1 and is_active`, [brandId])).length) fail('brand_id', 'Choose a brand from the list.');
  const noLocation = ['1', 'true', 'yes'].includes(String(input.no_location));
  const preferred = noLocation ? null : await readLocation(db, input.location, 'location', { full: true });
  const residence = await readLocation(db, input.residence, 'residence', { required: true });
  const budget = clean(input.budget_range, 40);
  if (!BUDGETS.includes(budget)) fail('budget_range', 'Choose your budget range.');
  const orientation = 'office'; // Orientation & Tasting is held at the Main Office only.
  if (!['1', 'true', 'yes'].includes(String(input.consent))) fail('consent', 'Please agree to the Privacy Notice to send your inquiry.');
  const fingerprint = await sha256(`${ip(c)}|${clean(c.req.header('user-agent'), 200)}`);
  const [{ n }] = await db.query(
    `select count(*)::int as n from franchise_inquiries where submitted_via = 'form' and created_at > now() - interval '1 day' and (submitter_fingerprint = $1 or phone = $2)`, [fingerprint, mobile],
  );
  if (n >= 3) abort(429, 'We already received your inquiries today. Our team will contact you soon.');
  const [dup] = await db.query(
    `select id from franchise_inquiries where archived_at is null and (phone = $1 or lower(email) = $2) order by id limit 1`, [mobile, email],
  );
  const [dupApplicant] = dup ? [] : await db.query(`select id from applicants where archived_at is null and (phone = $1 or lower(email) = $2) limit 1`, [mobile, email]);
  const { token, hash } = await newToken();
  const tag = clean(input.source_tag, 60) || null;
  // The form's link carries the channel Marketing shared it on: the inquiry gets that channel as its
  // source, the same key a hand-typed inquiry uses (so Facebook and a Facebook form link count as one).
  const source = sourceFromTag(tag);
  const [privacy] = await db.query(`select version from document_templates where kind = 'privacy' and is_active order by version desc limit 1`);
  const [row] = await db.query(
    `insert into franchise_inquiries (lead_name, first_name, last_name, email, phone, viber_number, source, preferred_brand_id, status, inquiry_date,
       preferred_location, no_preferred_location, preferred_franchise_location, residence_location, current_city, submitted_via, source_tag, budget_range,
       orientation_preference, message, remarks, consent_at, consent_version, email_confirm_hash, duplicate_of_inquiry_id, submitter_fingerprint)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'new', (now() at time zone 'Asia/Manila')::date, $9, $10, $11, $12, $13, 'form', $14, $15, $16, $17, $17, now(), $18, $19, $20, $21)
     returning id, lead_code`,
    [`${first} ${last}`, first, last, email, mobile, ['1', 'true', 'yes'].includes(String(input.viber)) ? mobile : null, source,
      brandId, preferred ? JSON.stringify(preferred) : null, noLocation, formatLocation(preferred), residence ? JSON.stringify(residence) : null, residence?.city ?? null,
      tag, budget, orientation, clean(input.message, 1000) || null, `privacy-v${privacy?.version ?? 1}`, hash, dup?.id ?? null, fingerprint],
  );
  const reference = await assignPublicCode(db, 'franchise_inquiries', 'lead_code', 'LD', row.id);
  const origin = clean(input.origin, 300).replace(/\/+$/, '') || clean(c.req.header('origin'), 300);
  await sendEmail(db, {
    to: email, kind: 'inquiry_confirmation', related_type: 'inquiry', related_id: row.id,
    subject: `Franchise Titan: we received your inquiry (${reference})`,
    body: `Hi ${first},\n\nThank you for your interest in a Franchise Titan franchise. Your reference is ${reference}.\n\nPlease confirm your email by opening this link:\n${origin}/inquire/confirm/${token}\n\nOur team will contact you within 2 working days to invite you to an Orientation & Tasting.\n\nFranchise Titan`,
  });
  await notifyRoles(db, ['marketing', 'admin'], 'inquiry_form', 'New inquiry from the form', `${first} ${last}${tag ? ` · ${tag}` : ''}${dup || dupApplicant ? ' · possible duplicate' : ''}`, { inquiry_id: row.id });
  return ok(c, { reference, email: maskEmail(email) }, 'Inquiry received.', 201);
});

publicRoutes.post('/public/inquiries/confirm', async (c) => {
  const { db } = c.get('deps');
  const token = clean((await readInput(c)).token, 200);
  if (!token) fail('token', 'This confirmation link is incomplete.');
  const [row] = await db.query(
    `update franchise_inquiries i set email_confirmed_at = coalesce(i.email_confirmed_at, now()) from franchise_inquiries old
     where i.email_confirm_hash = $1 and old.id = i.id returning i.id, i.status, i.first_name, i.email, old.email_confirmed_at is null as first_time`, [await sha256(token)],
  );
  if (!row) abort(404, 'This confirmation link is not valid.');
  if (row.first_time && ['new', 'endorsed'].includes(row.status)) await noteRole(db, row.status === 'new' ? 'marketing' : 'admin', 'inquiry', row.id, 'Email confirmed');
  await db.query(`update applicants set updated_at = now() where lower(email) = lower($1)`, [row.email]);
  return ok(c, { first_name: row.first_name }, 'Email confirmed.');
});

// ---- Applicant link ----
async function linkOf(c: Context<AppEnv>): Promise<{ link: Row; applicant: Row }> {
  const { db } = c.get('deps');
  const [link] = await db.query(`select * from applicant_links where link_hash = $1`, [await sha256(c.req.param('token') ?? '')]);
  if (!link || link.revoked_at) abort(404, 'This link is no longer valid. Ask your Sales contact to send a new one.');
  if (new Date(link.expires_at).getTime() < Date.now()) abort(410, 'This link has expired. Ask your Sales contact to resend the link.');
  const [a] = await db.query(`select a.*, (select name from brands b where b.id = a.preferred_brand_id) as brand_name,
    (select full_name from users u where u.id = a.assigned_sales_user_id) as sales_name, (select phone from users u where u.id = a.assigned_sales_user_id) as sales_phone
    from applicants a where a.id = $1`, [link.applicant_id]);
  if (!a || a.archived_at || a.status === 'rejected') abort(410, 'This application is closed.');
  return { link, applicant: a };
}

async function session(c: Context<AppEnv>): Promise<{ link: Row; applicant: Row }> {
  const got = await linkOf(c);
  const s = clean(c.req.header('x-link-session'), 200);
  if (!s || !got.link.session_hash || got.link.session_hash !== await sha256(s) || new Date(got.link.session_expires_at).getTime() < Date.now()) {
    abort(401, 'Enter the code we emailed you first.');
  }
  return got;
}

const isDone = (link: Row, a: Row) => (link.stage === 'clearance' ? !CLEARANCE_STAGES.includes(stageOf(a)) : stageOf(a) !== link.stage);
const stillAtStage = (link: Row, a: Row) => {
  if (isDone(link, a)) abort(410, 'This step is already done. Thank you!');
};

publicRoutes.get('/public/links/:token', async (c) => {
  const { link, applicant: a } = await linkOf(c);
  const clearance = link.stage === 'clearance';
  return ok(c, {
    first_name: String(a.full_name).split(' ')[0], email: maskEmail(link.email), stage: link.stage, stage_label: clearance ? 'Payment clearance' : STAGE_INFO[stageOf(a)].label,
    stage_number: clearance ? null : STAGE_INFO[stageOf(a)].number, expires_at: link.expires_at, done: isDone(link, a), brand: a.brand_name,
    sales: { name: a.sales_name, phone: a.sales_phone },
  });
});

publicRoutes.post('/public/links/:token/code', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await linkOf(c);
  if (link.otp_sent_at && Date.now() - new Date(link.otp_sent_at).getTime() < 45_000) abort(429, 'Wait a few seconds before asking for a new code.');
  const [settings] = await db.query(`select otp_minutes from pipeline_settings where id = 1`);
  const minutes = Number(settings?.otp_minutes ?? 10);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
  await db.query(`update applicant_links set otp_hash = $2, otp_expires_at = now() + ($3 || ' minutes')::interval, otp_tries = 0, otp_sent_at = now() where id = $1`,
    [link.id, await sha256(`${link.id}:${code}`), String(minutes)]);
  await sendEmail(db, {
    to: link.email, kind: 'applicant_link_code', related_type: 'applicant', related_id: a.id,
    subject: `Your Franchise Titan code: ${code}`, body: `Your code is ${code}. It is valid for ${minutes} minutes.\nIf you did not ask for it, ignore this email.`,
  });
  return ok(c, { email: maskEmail(link.email), minutes }, 'Code sent.');
});

publicRoutes.post('/public/links/:token/verify', async (c) => {
  const { db } = c.get('deps');
  const { link } = await linkOf(c);
  const code = clean((await readInput(c)).code, 10).replace(/\D/g, '');
  const [settings] = await db.query(`select otp_max_tries from pipeline_settings where id = 1`);
  if (!link.otp_hash || new Date(link.otp_expires_at).getTime() < Date.now()) fail('code', 'The code has expired. Ask for a new one.');
  if (link.otp_tries >= Number(settings?.otp_max_tries ?? 5)) fail('code', 'Too many wrong tries. Ask for a new code.');
  if (link.otp_hash !== await sha256(`${link.id}:${code}`)) {
    await db.query(`update applicant_links set otp_tries = otp_tries + 1 where id = $1`, [link.id]);
    fail('code', 'That code is not right. Check the email and try again.');
  }
  const { token, hash } = await newToken();
  await db.query(`update applicant_links set session_hash = $2, session_expires_at = now() + interval '12 hours', otp_hash = null, opened_at = coalesce(opened_at, now()) where id = $1`, [link.id, hash]);
  return ok(c, { session: token }, 'Code accepted.');
});

publicRoutes.get('/public/links/:token/tasks', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  const tasks: Row[] = [];
  if (link.stage === 'loi_site') {
    const loi = await latestSigned(db, a.id, 'loi');
    tasks.push({ key: 'loi', label: 'Sign the Letter of Intent', done: Boolean(loi) && !loiOutdated(a), detail: loi && loiOutdated(a) ? 'The site address changed: please sign the updated letter' : undefined });
    tasks.push({ key: 'site', label: 'Proposed site', done: Boolean(a.site?.location?.city_code), detail: formatLocation(a.site?.location) ?? 'Your Sales contact fills this in', by: 'sales' });
  } else if (link.stage === 'clearance') {
    const pay = await clearanceOf(db, a.id);
    tasks.push({ key: 'clearance', label: 'Send your proof of payment', done: pay.done || ['uploaded', 'submitted'].includes(pay.state), detail: pay.state === 'returned' ? pay.row?.return_reason : 'The receipt of your final payment' });
  } else if (link.stage === 'payment') {
    // Stage 5: the franchise agreement, signed before the payments.
    const agreement = await latestSigned(db, a.id, 'agreement');
    tasks.push({ key: 'agreement', label: 'Sign the franchise agreement', done: Boolean(agreement) });
  } else {
    const [form] = await db.query(`select data, submitted_at from application_forms where applicant_id = $1`, [a.id]);
    const [id] = await db.query(`select id_type from applicant_ids where applicant_id = $1`, [a.id]);
    tasks.push({ key: 'id', label: 'Add your valid ID', done: Boolean(id) });
    tasks.push({ key: 'form', label: 'Fill in and sign the application form', done: Boolean(form?.submitted_at), detail: `${Object.keys(form?.data?.sections_done ?? {}).length} of 9 sections` });
  }
  const sub = link.stage === 'clearance' ? null : await submissionOf(db, a.id, link.stage);
  return ok(c, { tasks, stage: link.stage, returned: sub?.state === 'returned' ? sub.remarks : null });
});

/** Signed again: the LOI when the site it names changed, or a document of a stage Admin returned after it was signed. */
async function mayResign(db: Db, link: Row, a: Row, kind: string, signed: Row): Promise<boolean> {
  if (kind === 'loi' && loiOutdated(a)) return true;
  const sub = await submissionOf(db, a.id, link.stage);
  return sub?.state === 'returned' && new Date(signed.signed_at) < new Date(sub.reviewed_at);
}

publicRoutes.get('/public/links/:token/document/:kind', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  const kind = c.req.param('kind');
  if (!((kind === 'loi' && link.stage === 'loi_site') || (kind === 'agreement' && link.stage === 'payment'))) abort(404, 'Not available on this link.');
  const signed = await latestSigned(db, a.id, kind);
  if (signed && !(await mayResign(db, link, a, kind, signed))) {
    const [d] = await db.query(`select body, body_sha256, signature_png, signed_at, reference, signer_name, otp_contact,
        (select jsonb_build_object('signer_name', k.signer_name, 'signature_png', k.signature_png, 'signed_at', k.signed_at) from agreement_countersigns k where k.signed_document_id = d.id) as countersign
      from signed_documents d where d.id = $1`, [signed.id]);
    return ok(c, { kind, signed: true, ...d });
  }
  return ok(c, { ...(await preview(db, a, kind as 'loi' | 'agreement')), signed: false });
});

publicRoutes.post('/public/links/:token/document/:kind/sign', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  stillAtStage(link, a);
  const kind = c.req.param('kind');
  if (!((kind === 'loi' && link.stage === 'loi_site') || (kind === 'agreement' && link.stage === 'payment'))) abort(404, 'Not available on this link.');
  await assertNotInReview(db, a, link.stage);
  const before = await latestSigned(db, a.id, kind);
  if (before && !(await mayResign(db, link, a, kind, before))) fail('signature', 'This document is already signed.');
  const address = formatLocation(a.site?.location);
  if (kind === 'loi' && !address) fail('signature', 'Your Sales contact fills in the proposed site first. Please open this link again later.');
  if (kind === 'agreement') {
    const [form] = await db.query(`select submitted_at from application_forms where applicant_id = $1`, [a.id]);
    if (!form?.submitted_at) fail('agreement', 'Sign the application form first.');
  }
  const input = await readInput(c);
  if (!['1', 'true', 'yes'].includes(String(input.agree))) fail('agree', 'Tick "I have read and agree" first.');
  const png = checkSignature(input.signature);
  const doc = await preview(db, a, kind as 'loi' | 'agreement');
  const row = await storeSigned(db, a, kind, doc.body, {
    template_id: doc.template_id, signature_png: png, signer_name: a.full_name, signer_ip: ip(c), signer_device: c.req.header('user-agent'), otp_contact: link.email, reference: doc.reference,
  });
  if (kind === 'loi') await db.query(`update applicants set site = coalesce(site, '{}'::jsonb) || $2::jsonb where id = $1`, [a.id, JSON.stringify({ loi_address: address })]);
  await logEvent(db, a, `${kind}_signed`, null, { signed_document_id: row.id }, `${doc.title} e-signed by the applicant.`);
  await notifyAssignedSales(db, a, `${kind}_signed`, `${doc.title} signed`, `${a.full_name} e-signed the ${doc.title}.`, { signed_document_id: row.id });
  return ok(c, row, 'Signed. Thank you!');
});

publicRoutes.post('/public/links/:token/question', async (c) => {
  const { db } = c.get('deps');
  const { applicant: a } = await session(c);
  const message = clean((await readInput(c)).message, 1000);
  if (message.length < 5) fail('message', 'Write your question or what is wrong.');
  await notifyAssignedSales(db, a, 'applicant_question', 'Question from the applicant', `${a.full_name}: ${message}`, {});
  await logEvent(db, a, 'applicant_question', null, {}, message);
  return ok(c, null, 'Sent to your Sales contact.');
});

// ---- Application form, valid ID ----
publicRoutes.get('/public/links/:token/application', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  if (link.stage !== 'application') abort(404, 'Not available on this link.');
  const [form] = await db.query(`select data, submitted_at from application_forms where applicant_id = $1`, [a.id]);
  const [id] = await db.query(`select id_type, id_number, last_name, first_name, middle_name, suffix, birthdate, sex, source, name_matches from applicant_ids where applicant_id = $1`, [a.id]);
  const declaration = await activeTemplate(db, 'declaration');
  return ok(c, {
    sections: FORM_SECTIONS, data: form?.data ?? {}, submitted_at: form?.submitted_at ?? null, valid_id: id ?? null,
    // "site" keeps its key for forms already filled in; it is now the preferred location (the proposed site comes later, at LOI & Site).
    prefill: { full_name: a.full_name, email: a.email, mobile: a.phone, site: formatLocation(a.preferred_location) ?? formatLocation(a.site?.location), brand: a.brand_name },
    options: { funds: FUND_SOURCES, ownership: OWNERSHIP, id_types: ID_TYPES }, declaration: declaration.body,
  });
});

publicRoutes.put('/public/links/:token/application/:section', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  stillAtStage(link, a);
  const key = c.req.param('section');
  if (!FORM_SECTIONS.some((s) => s.key === key)) fail('section', 'Unknown section.');
  const [form] = await db.query(`select data, submitted_at from application_forms where applicant_id = $1`, [a.id]);
  if (form?.submitted_at) fail('section', 'The form is already signed.');
  if (key === 'valid_id' && !(await db.query(`select 1 from applicant_ids where applicant_id = $1`, [a.id])).length) fail('valid_id', 'Add your valid ID first.');
  const value = cleanSection(key, await readInput(c));
  const data = form?.data ?? {};
  const next = { ...data, sections: { ...(data.sections ?? {}), [key]: value }, sections_done: { ...(data.sections_done ?? {}), [key]: true } };
  await db.query(`insert into application_forms (applicant_id, data) values ($1, $2) on conflict (applicant_id) do update set data = excluded.data`, [a.id, JSON.stringify(next)]);
  return ok(c, { sections_done: Object.keys(next.sections_done).length }, 'Saved.');
});

publicRoutes.post('/public/links/:token/id', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  stillAtStage(link, a);
  if (link.stage !== 'application') abort(404, 'Not available on this link.');
  await assertNotInReview(db, a, 'application');
  if ((await db.query(`select 1 from application_forms where applicant_id = $1 and submitted_at is not null`, [a.id])).length) fail('id_type', 'The application form, which names this ID, is already signed.');
  const input = await readInput(c);
  let fields: Row;
  if (clean(input.qr_text, 5)) fields = readPhilsysQr(input.qr_text);
  else {
    const type = clean(input.id_type, 40);
    if (!ID_TYPES.includes(type)) fail('id_type', 'Choose the type of ID.');
    const number = clean(input.id_number, 40);
    if (number.length < 5) fail('id_number', 'Enter the ID number as printed.');
    fields = {
      id_type: type, id_number: number, last_name: clean(input.last_name, 80).toUpperCase(), first_name: clean(input.first_name, 80).toUpperCase(),
      middle_name: clean(input.middle_name, 80).toUpperCase() || null, suffix: null,
      birthdate: adultBirthdate(input.birthdate, 'birthdate'), sex: null, source: 'typed',
    };
    if (!fields.last_name || !fields.first_name) fail('last_name', 'Enter the name exactly as printed on the ID.');
  }
  const doc = input.file instanceof File ? await storeUpload(c, db, a, input.file, 'valid_id', true, a.assigned_sales_user_id) : null;
  if (!doc && !(await db.query(`select document_id from applicant_ids where applicant_id = $1 and document_id is not null`, [a.id])).length) fail('file', 'Add a photo of the ID.');
  const matches = namesMatch(a, fields.last_name, fields.first_name);
  await db.query(
    `insert into applicant_ids (applicant_id, id_type, id_number, last_name, first_name, middle_name, suffix, birthdate, sex, source, name_matches, document_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (applicant_id) do update set id_type = excluded.id_type, id_number = excluded.id_number, last_name = excluded.last_name, first_name = excluded.first_name,
       middle_name = excluded.middle_name, suffix = excluded.suffix, birthdate = excluded.birthdate, sex = excluded.sex, source = excluded.source,
       name_matches = excluded.name_matches, document_id = coalesce(excluded.document_id, applicant_ids.document_id)`,
    [a.id, fields.id_type, fields.id_number, fields.last_name, fields.first_name, fields.middle_name, fields.suffix, fields.birthdate, fields.sex, fields.source, matches, doc?.id ?? null],
  );
  if (matches) await noteRecord(db, [a.assigned_sales_user_id], 'applicant', a.id, 'Valid ID added');
  if (!matches) await notifyAssignedSales(db, a, 'id_name_mismatch', 'ID name does not match', `${a.full_name}: the ID says ${fields.first_name} ${fields.last_name}.`, {});
  return ok(c, { ...fields, name_matches: matches }, matches ? 'ID saved.' : 'ID saved. The name does not match your application; your Sales contact will check it.');
});

publicRoutes.post('/public/links/:token/application/sign', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  stillAtStage(link, a);
  const [form] = await db.query(`select data, submitted_at from application_forms where applicant_id = $1`, [a.id]);
  if (form?.submitted_at) fail('signature', 'The form is already signed.');
  const done = Object.keys(form?.data?.sections_done ?? {});
  const missing = FORM_SECTIONS.filter((s) => !done.includes(s.key)).map((s) => s.label);
  if (missing.length) fail('form', `Finish these sections first: ${missing.join(', ')}.`);
  const input = await readInput(c);
  const png = checkSignature(input.signature);
  const [id] = await db.query(`select * from applicant_ids where applicant_id = $1`, [a.id]);
  const declaration = await activeTemplate(db, 'declaration');
  const body = applicationText(a, form.data, id ?? null, declaration.body);
  const row = await storeSigned(db, a, 'application', body, {
    template_id: declaration.id, signature_png: png, signer_name: a.full_name, signer_ip: ip(c), signer_device: c.req.header('user-agent'), otp_contact: link.email,
    reference: `APP-${String(a.applicant_code ?? a.id).replace(/^APL-/, '')}-v${Number((await latestSigned(db, a.id, 'application'))?.version ?? 0) + 1}`,
  });
  await db.query(`update application_forms set submitted_at = now() where applicant_id = $1`, [a.id]);
  await logEvent(db, a, 'application_signed', null, { signed_document_id: row.id }, 'Application form e-signed by the applicant.');
  await notifyAssignedSales(db, a, 'application_signed', 'Application form signed', `${a.full_name} signed the application form.`, {});
  return ok(c, row, 'Application form signed.');
});

// ---- Payment clearance: the applicant sends the proof; Sales checks and submits it ----
publicRoutes.post('/public/links/:token/clearance', async (c) => {
  const { db } = c.get('deps');
  const { link, applicant: a } = await session(c);
  if (link.stage !== 'clearance') abort(404, 'Not available on this link.');
  stillAtStage(link, a);
  await saveClearance(db, a, stageOf(a), await readInput(c), (file) => storeUpload(c, db, a, file, 'payment_clearance', true, a.assigned_sales_user_id), null);
  await notifyAssignedSales(db, a, 'clearance_uploaded', 'Proof of payment received', `${a.full_name} sent the proof of payment. Check it, then submit it to Admin.`, {});
  return ok(c, null, 'Received. Your Sales contact checks it. Thank you!');
});

// ---- "Request another schedule": the page behind the button of the schedule email ----
publicRoutes.get('/public/schedule/:token', async (c) => {
  const { db } = c.get('deps');
  const n = await noticeByToken(db, c.req.param('token'));
  if (!n) abort(404, 'This link is not valid.');
  const blocker = requestBlocker(n!);
  return ok(c, {
    name: n!.full_name, activity: sessionTitle(n!.activity_type), starts_at: n!.starts_at, ends_at: n!.ends_at, venue: n!.venue, current: n!.current, cancelled: n!.kind === 'cancelled',
    sales: { name: n!.sales_name, phone: n!.sales_phone }, blocker, options: blocker ? [] : await requestOptions(db, n!),
    request: n!.request_state ? { state: n!.request_state === 'endorsed' ? 'requested' : n!.request_state, start_at: n!.requested_start_at, end_at: n!.requested_end_at, reason: n!.decline_reason } : null,
  });
});

publicRoutes.post('/public/schedule/:token/request', async (c) => {
  const { db } = c.get('deps');
  const n = await requestSchedule(db, c.req.param('token'), await readInput(c));
  await notifyAssignedSales(db, { id: n.applicant_id, assigned_sales_user_id: n.assigned_sales_user_id }, 'schedule_change_requested', 'Another schedule requested', `${n.full_name} (${n.applicant_code}) asks to move the ${sessionTitle(n.activity_type)}. Approve or decline it in Activities.`, { activity_id: n.activity_schedule_id });
  return ok(c, null, 'Your request was sent. Your current schedule remains official until your Sales contact approves it.');
});

export const publicPaths = ['/public/*'];
export type { Db };

const TAG_SOURCES: Record<string, string> = {
  facebook: 'facebook', fb: 'facebook', viber: 'viber', email: 'gmail', gmail: 'gmail', 'e mail': 'gmail', referral: 'referral',
  'walk in': 'walk_in', walkin: 'walk_in', call: 'call', sms: 'call', 'sms call': 'call', 'contact sms': 'call', instagram: 'instagram', ig: 'instagram', telegram: 'telegram',
};
/** The source key for a form link's tag; a link shared without a channel counts as Other. */
export function sourceFromTag(tag: string | null): string {
  const key = String(tag ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!key) return 'other';
  return TAG_SOURCES[key] ?? key.slice(0, 40);
}
