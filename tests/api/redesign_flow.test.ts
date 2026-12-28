// Redesigned flow, end to end through the API: public inquiry -> contact log -> endorse -> applicant
// -> Orientation & Tasting log + review -> LOI & Site (site, photos, Applicant link with emailed code,
// e-signed LOI) -> review (files must be opened) -> Franchise Agreement. Order since Dec 2026: Application
// (form, PhilSys QR) before LOI & Site; the agreement is signed at stage 5.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, MARKETING, SALES, setup } from '../support/harness.ts';

const { pg, app, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const marketing = await login(MARKETING);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [salesUser] = await q(`select id from users where email = $1`, [SALES]);
const [brand] = await q(`select id from brands where name = 'GoDo'`);
const [city] = await q(`select code, province_code, name from psgc_cities where selectable order by code limit 1`);
await q(`insert into psgc_barangays (code, name, city_code) values ('9990000001', 'Canlalay', $1), ('9990000002', 'Poblacion', $1)`, [city.code]);
const location = { province_code: city.province_code, city_code: city.code, barangay_code: '9990000001', street: 'Ground floor near the main entrance' };

const pub = async (method: string, path: string, body?: unknown, session?: string) => {
  const res = await app.request(`/api/v1${path}`, {
    method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(session ? { 'x-link-session': session } : {}), 'x-forwarded-for': '10.9.9.9' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, json: await res.json() as any };
};
const png = (n = 2000) => {
  const bytes = new Uint8Array(n);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (let i = 8; i < n; i += 1) bytes[i] = (i * 31) % 251;
  return bytes;
};
const signature = `data:image/png;base64,${Buffer.from(png(2400)).toString('base64')}`;
const lastEmail = async (to: string) => (await q(`select * from outbound_emails where to_email = $1 order by id desc limit 1`, [to]))[0];

let inquiryId = 0;
let applicantId = 0;

test('public form: validated, duplicate-safe, confirmation emailed', async () => {
  const bad = await pub('POST', '/public/inquiries', { first_name: 'Z', last_name: 'Ferrer', email: 'x', mobile: '123' });
  assert.equal(bad.status, 422);
  const body = {
    first_name: 'Zaldy', last_name: 'Ferrer', email: 'zaldy.ferrer@example.com', mobile: '09175550161', viber: true, brand_id: brand.id,
    location, residence: { province_code: city.province_code, city_code: city.code }, budget_range: '₱500k – ₱1M', orientation_preference: 'office', message: 'Is 6 sqm enough?', consent: true, source_tag: 'Facebook', origin: 'http://localhost:5173',
  };
  const noConsent = await pub('POST', '/public/inquiries', { ...body, consent: false });
  assert.equal(noConsent.status, 422);
  const noHome = await pub('POST', '/public/inquiries', { ...body, residence: null });
  assert.equal(noHome.status, 422);
  assert.ok(noHome.json.errors['residence.province_code'], 'where the person lives now is required');
  const made = await pub('POST', '/public/inquiries', body);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const [row] = await q(`select * from franchise_inquiries where email = $1`, [body.email]);
  inquiryId = Number(row.id);
  assert.equal(row.submitted_via, 'form');
  assert.equal(row.source, 'facebook', 'a Facebook form link counts as Facebook');
  assert.equal(row.preferred_location.barangay, 'Canlalay');
  assert.equal(row.residence_location.city_code, city.code);
  assert.equal(row.current_city, row.residence_location.city);
  const mail = await lastEmail(body.email);
  const token = /inquire\/confirm\/([A-Za-z0-9_-]+)/.exec(mail.body)![1];
  const confirmed = await pub('POST', '/public/inquiries/confirm', { token });
  assert.equal(confirmed.status, 200);
  assert.ok((await q(`select email_confirmed_at from franchise_inquiries where id = $1`, [inquiryId]))[0].email_confirmed_at);
});

test('endorse needs a logged contact; Admin creates the applicant at Orientation', async () => {
  const early = await call('POST', `/inquiries/${inquiryId}/endorse`, { token: marketing, body: { flow: 'redesign' } });
  assert.equal(early.status, 422, JSON.stringify(early.json));
  const logged = await call('POST', `/inquiries/${inquiryId}/follow-ups`, { token: marketing, body: { channel: 'viber', outcome: 'reached', notes: 'Invited to the orientation; he is interested.', contacted_at: new Date(Date.now() - 3600_000).toISOString() } });
  assert.ok([200, 201].includes(logged.status), JSON.stringify(logged.json));
  const toSales = await call('POST', `/inquiries/${inquiryId}/endorse`, { token: marketing, body: { flow: 'redesign', endorsed_to_user_id: salesUser.id } });
  assert.equal(toSales.status, 422, 'Marketing cannot assign a Sales user');
  const endorsed = await call('POST', `/inquiries/${inquiryId}/endorse`, { token: marketing, body: { flow: 'redesign' } });
  assert.equal(endorsed.status, 200, JSON.stringify(endorsed.json));
  const made = await call('POST', `/inquiries/${inquiryId}/convert`, { token: admin, body: { flow: 'redesign', assigned_sales_user_id: salesUser.id } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  applicantId = Number(made.json.data.id);
  const [a] = await q(`select stage, status from applicants where id = $1`, [applicantId]);
  assert.deepEqual([a.stage, a.status], ['orientation', 'scheduled']);
});

test('orientation: Sales logs attendance (no photo), submits once, Admin approves', async () => {
  const [act] = await q(
    `insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id, assigned_to_user_id)
     values ($1, 'orientation', 'Orientation/Tasting', now() - interval '2 hours', now() - interval '30 minutes', 'confirmed', $2, $2) returning id`, [applicantId, salesUser.id]);
  const byAdmin = await call('POST', `/activities/${act.id}/log`, { token: admin, body: { attended: 'yes', selected_brand_id: brand.id } });
  assert.equal(byAdmin.status, 403, 'only the assigned Sales user logs attendance');
  const logged = await call('POST', `/activities/${act.id}/log`, { token: sales, body: { attended: 'yes', selected_brand_id: brand.id } });
  assert.equal(logged.status, 200, JSON.stringify(logged.json));
  const submitted = await call('POST', `/pipeline/applicants/${applicantId}/submit`, { token: sales });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
  const noRemarks = await call('POST', `/pipeline/applicants/${applicantId}/review`, { token: admin, body: { decision: 'return' } });
  assert.equal(noRemarks.status, 422);
  const approved = await call('POST', `/pipeline/applicants/${applicantId}/review`, { token: admin, body: { decision: 'approve' } });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const [a] = await q(`select stage, status, brand_locked_at from applicants where id = $1`, [applicantId]);
  assert.equal(a.stage, 'application', 'stage 3 is the Application now');
  assert.ok(a.brand_locked_at);
});

const openLink = async () => {
  const link = await call('POST', `/pipeline/applicants/${applicantId}/links`, { token: sales, body: { origin: 'http://localhost:5173' } });
  assert.equal(link.status, 200, JSON.stringify(link.json));
  const token = String(link.json.data.url).split('/link/')[1];
  await pub('POST', `/public/links/${token}/code`);
  const code = /code is (\d{6})/.exec((await lastEmail('zaldy.ferrer@example.com')).body)![1];
  const session = (await pub('POST', `/public/links/${token}/verify`, { code })).json.data.session;
  return { token, session };
};

test('Application (stage 3): form sections, PhilSys QR, signed form; no agreement on this link', async () => {
  const { token, session } = await openLink();
  const tasks = await pub('GET', `/public/links/${token}/tasks`, undefined, session);
  assert.deepEqual(tasks.json.data.tasks.map((t: any) => t.key), ['id', 'form'], 'the agreement is not part of the Application any more');
  const qr = JSON.stringify({ bd: '1988-03-14', iss: 'national-id.gov.ph', n_f: 'ZALDY', n_l: 'FERRER', n_m: 'SANTOS', pcn: '1234567890123456', s: 'Male' });
  const form = new FormData();
  form.set('qr_text', qr);
  form.set('file', new File([png()], 'id.png', { type: 'image/png' }));
  const idRes = await app.request(`/api/v1/public/links/${token}/id`, { method: 'POST', headers: { 'x-link-session': session }, body: form });
  assert.equal(idRes.status, 200, await idRes.clone().text());
  const appInfo = await pub('GET', `/public/links/${token}/application`, undefined, session);
  assert.match(String(appInfo.json.data.prefill.site), /Canlalay/, 'the preferred location from the inquiry, not a site');
  assert.equal(appInfo.json.data.sections.find((s: any) => s.key === 'site').label, 'Preferred location');
  const sections: Record<string, unknown> = {
    personal: { birthdate: '1988-03-14', civil_status: 'Single', nationality: 'Filipino', occupation: 'Store owner' },
    contact: { mobile: '09175550161', viber: true, home_address: 'Brgy. Canlalay, Biñan City' },
    valid_id: {}, site: { confirmed: true }, experience: { has_business: true, business: 'Sari-sari store', years: 4 },
    funds: { sources: ['Savings'] }, ownership: { type: 'Sole proprietor' },
    references: { people: [{ name: 'Ana Cruz', relation: 'Friend', mobile: '09170000001' }, { name: 'Ben Ramos', relation: 'Former employer', mobile: '09170000002' }] },
  };
  const noAgreement = await pub('POST', `/public/links/${token}/document/agreement/sign`, { agree: true, signature }, session);
  assert.equal(noAgreement.status, 404, 'the agreement is signed at stage 5');
  for (const [key, value] of Object.entries(sections)) {
    const saved = await pub('PUT', `/public/links/${token}/application/${key}`, value, session);
    assert.equal(saved.status, 200, `${key}: ${JSON.stringify(saved.json)}`);
  }
  const unfinished = await pub('POST', `/public/links/${token}/application/sign`, { signature }, session);
  assert.equal(unfinished.status, 422);
  await pub('PUT', `/public/links/${token}/application/declaration`, { agreed: true }, session);
  const signedForm = await pub('POST', `/public/links/${token}/application/sign`, { signature }, session);
  assert.equal(signedForm.status, 200, JSON.stringify(signedForm.json));
  const record = await call('GET', `/pipeline/applicants/${applicantId}`, { token: sales });
  const current = record.json.data.stages.find((s: any) => s.state === 'current');
  assert.equal(current.key, 'application');
  assert.deepEqual(current.items.map((i: any) => i.key), ['form', 'id']);
  assert.ok(current.items.every((i: any) => i.done), JSON.stringify(current.items));
  assert.equal(record.json.data.stages.find((s: any) => s.key === 'loi_site').state, 'locked', 'LOI & Site comes after the Application');
  const [id] = await q(`select source, name_matches, id_number from applicant_ids where applicant_id = $1`, [applicantId]);
  assert.deepEqual([id.source, id.name_matches, id.id_number], ['qr', true, '1234567890123456']);
  const submitted = await call('POST', `/pipeline/applicants/${applicantId}/submit`, { token: sales });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
});

test('Application review: Admin opens the ID and the signed form, then the applicant moves to LOI & Site', async () => {
  const blocked = await call('POST', `/pipeline/applicants/${applicantId}/review`, { token: admin, body: { decision: 'approve' } });
  assert.equal(blocked.status, 422, JSON.stringify(blocked.json));
  const record = await call('GET', `/pipeline/applicants/${applicantId}`, { token: admin });
  await call('GET', `/applicants/${applicantId}/documents/${record.json.data.valid_id.document_id}/download`, { token: admin });
  for (const s of record.json.data.signed) await call('GET', `/pipeline/applicants/${applicantId}/signed/${s.id}`, { token: admin });
  const approved = await call('POST', `/pipeline/applicants/${applicantId}/review`, { token: admin, body: { decision: 'approve' } });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.equal((await q(`select stage from applicants where id = $1`, [applicantId]))[0].stage, 'loi_site');
});

test('LOI & Site (stage 4): full PSGC address, 4 photos, e-signed LOI through the Applicant link', async () => {
  const noBarangay = await call('PUT', `/pipeline/applicants/${applicantId}/site`, { token: sales, body: { location: { ...location, barangay_code: null } } });
  assert.equal(noBarangay.status, 422);
  const site = await call('PUT', `/pipeline/applicants/${applicantId}/site`, { token: sales, body: { location, site_type: 'Mall kiosk', floor_area_sqm: 6 } });
  assert.equal(site.status, 200, JSON.stringify(site.json));
  const early = await call('POST', `/pipeline/applicants/${applicantId}/submit`, { token: sales });
  assert.equal(early.status, 422);
  for (const slot of ['front', 'traffic', 'inside', 'neighbours']) {
    const form = new FormData();
    form.set('file', new File([png()], `${slot}.png`, { type: 'image/png' }));
    const up = await call('POST', `/pipeline/applicants/${applicantId}/site/photos/${slot}`, { token: sales, form });
    assert.equal(up.status, 200, JSON.stringify(up.json));
  }
  const link = await call('POST', `/pipeline/applicants/${applicantId}/links`, { token: sales, body: { origin: 'http://localhost:5173' } });
  assert.equal(link.status, 200, JSON.stringify(link.json));
  const token = String(link.json.data.url).split('/link/')[1];
  const info = await pub('GET', `/public/links/${token}`);
  assert.equal(info.json.data.stage, 'loi_site');
  assert.equal(info.json.data.stage_number, 4);
  const locked = await pub('GET', `/public/links/${token}/tasks`);
  assert.equal(locked.status, 401);
  await pub('POST', `/public/links/${token}/code`);
  const code = /code is (\d{6})/.exec((await lastEmail('zaldy.ferrer@example.com')).body)![1];
  const wrong = await pub('POST', `/public/links/${token}/verify`, { code: code === '000000' ? '111111' : '000000' });
  assert.equal(wrong.status, 422);
  const verified = await pub('POST', `/public/links/${token}/verify`, { code });
  assert.equal(verified.status, 200, JSON.stringify(verified.json));
  const session = verified.json.data.session;
  const doc = await pub('GET', `/public/links/${token}/document/loi`, undefined, session);
  assert.match(doc.json.data.body, /Zaldy Ferrer/);
  assert.match(doc.json.data.body, /Canlalay/);
  const unsigned = await pub('POST', `/public/links/${token}/document/loi/sign`, { agree: true, signature: 'data:image/png;base64,AAAA' }, session);
  assert.equal(unsigned.status, 422);
  const signed = await pub('POST', `/public/links/${token}/document/loi/sign`, { agree: true, signature }, session);
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const submitted = await call('POST', `/pipeline/applicants/${applicantId}/submit`, { token: sales });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
});

test('LOI & Site review: Admin must open every file first', async () => {
  const blocked = await call('POST', `/pipeline/applicants/${applicantId}/review`, { token: admin, body: { decision: 'approve' } });
  assert.equal(blocked.status, 422, JSON.stringify(blocked.json));
  const record = await call('GET', `/pipeline/applicants/${applicantId}`, { token: admin });
  assert.equal(record.status, 200, JSON.stringify(record.json));
  const names = ['Letter of Intent', 'Front view', 'Foot traffic', 'Inside the space', 'Nearby stores'];
  assert.deepEqual(record.json.data.review.files.map((f: any) => [f.label, f.opened]), names.map((n) => [n, false]), 'every file of the stage, for the Open files window');
  assert.match(blocked.json.errors.files[0], /Not opened yet: .*Letter of Intent/);
  for (const p of record.json.data.site.photos) await call('GET', `/applicants/${applicantId}/documents/${p.id}/download`, { token: admin });
  assert.deepEqual((await call('GET', `/pipeline/applicants/${applicantId}`, { token: admin })).json.data.review.files.filter((f: any) => !f.opened).map((f: any) => f.label), ['Letter of Intent']);
  for (const s of record.json.data.signed) await call('GET', `/pipeline/applicants/${applicantId}/signed/${s.id}`, { token: admin });
  const approved = await call('POST', `/pipeline/applicants/${applicantId}/review`, { token: admin, body: { decision: 'approve', site_visited: 'no' } });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.equal((await q(`select stage from applicants where id = $1`, [applicantId]))[0].stage, 'payment');
});

test('Franchise Agreement (stage 5): signed on its own link; the payment is not part of the stage', async () => {
  let record = await call('GET', `/pipeline/applicants/${applicantId}`, { token: sales });
  let current = record.json.data.stages.find((s: any) => s.state === 'current');
  assert.equal(current.key, 'payment');
  assert.equal(current.label, 'Franchise Agreement');
  assert.deepEqual(current.items.map((i: any) => [i.key, i.done]), [['agreement', false]]);
  const { token, session } = await openLink();
  const tasks = await pub('GET', `/public/links/${token}/tasks`, undefined, session);
  assert.deepEqual(tasks.json.data.tasks.map((t: any) => t.key), ['agreement']);
  const noLoi = await pub('GET', `/public/links/${token}/document/loi`, undefined, session);
  assert.equal(noLoi.status, 404);
  const agreement = await pub('POST', `/public/links/${token}/document/agreement/sign`, { agree: true, signature }, session);
  assert.equal(agreement.status, 200, JSON.stringify(agreement.json));
  const again = await call('POST', `/pipeline/applicants/${applicantId}/links`, { token: sales, body: { origin: 'http://localhost:5173' } });
  assert.equal(again.status, 422, 'no new link once the agreement is signed');
  record = await call('GET', `/pipeline/applicants/${applicantId}`, { token: sales });
  current = record.json.data.stages.find((s: any) => s.state === 'current');
  assert.equal(current.items[0].done, true);
  const tamper = await q(`select count(*)::int as n from signed_documents where applicant_id = $1`, [applicantId]);
  assert.equal(tamper[0].n, 3, 'application form, LOI, agreement');
  await assert.rejects(q(`update signed_documents set body = 'changed' where applicant_id = $1`, [applicantId]));
});

test('list: queues, waiting-on and stage counts', async () => {
  const list = await call('GET', '/pipeline/applicants', { token: admin });
  assert.equal(list.status, 200, JSON.stringify(list.json));
  const row = list.json.data.rows.find((r: any) => r.id === applicantId);
  assert.equal(row.stage, 'payment');
  assert.ok(list.json.data.counts.payment >= 1);
  assert.deepEqual(list.json.data.stages.map((s: any) => s.key).slice(0, 4), ['orientation', 'application', 'loi_site', 'payment']);
});

test('sessions: live statuses, no automatic Did Not Attend; Sales logs after the start only', async () => {
  const mk = async (startHours: number, endHours: number) => (await q(
    `insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id, assigned_to_user_id)
     values ($1, 'training', 'Crew training', now() + ($2 || ' hours')::interval, now() + ($3 || ' hours')::interval, 'confirmed', $4, $4) returning id`,
    [applicantId, String(startHours), String(endHours), salesUser.id]))[0].id;
  const future = await mk(24, 27);
  const live = await mk(-1, 2);
  const ended = await mk(-2, -0.5);
  const overdue = await mk(-200, -198);
  const list = await call('GET', '/pipeline/sessions', { token: sales });
  assert.equal(list.status, 200, JSON.stringify(list.json));
  const status = (id: number) => list.json.data.rows.find((r: any) => r.id === id)?.live_status;
  assert.deepEqual([status(future), status(live), status(ended), status(overdue)], ['Scheduled', 'In session', 'Needs log', 'Log overdue']);
  const early = await call('POST', `/activities/${future}/log`, { token: sales, body: { attended: 'yes' } });
  assert.equal(early.status, 422);
  const noReason = await call('POST', `/activities/${ended}/log`, { token: sales, body: { attended: 'no' } });
  assert.equal(noReason.status, 422);
  const late = await call('POST', `/activities/${overdue}/log`, { token: sales, body: { attended: 'yes' } });
  assert.equal(late.status, 422, 'Attended is refused once the session is Log overdue');
  const lateNo = await call('POST', `/activities/${overdue}/log`, { token: sales, body: { attended: 'no', reason: 'Did not come; asked to move the date.' } });
  assert.equal(lateNo.status, 200, JSON.stringify(lateNo.json));
  const dna = await call('POST', `/activities/${ended}/log`, { token: sales, body: { attended: 'no', reason: 'Called twice, no answer.' } });
  assert.equal(dna.status, 200, JSON.stringify(dna.json));
  const summary = await call('GET', '/pipeline/sessions/summary', { token: sales });
  assert.equal(summary.json.data.needs_log, 0, 'the ended and the overdue sessions are both logged now');
  await q(`delete from activity_schedules where id = any($1::bigint[])`, [`{${[future, live, ended, overdue].join(',')}}`]);
});

test('stage 7: Admin creates the branch and sends the invite; accepting makes an Active franchisee with the site as the branch', async () => {
  await q(`update applicants set stage = 'activation', status = 'approved' where id = $1`, [applicantId]);
  const bySales = await call('POST', `/pipeline/applicants/${applicantId}/activate`, { token: sales });
  assert.equal(bySales.status, 403);
  const unpaid = await call('POST', `/pipeline/applicants/${applicantId}/activate`, { token: admin, body: {} });
  assert.match(JSON.stringify(unpaid.json.errors), /payment clearance/);
  await q(`insert into payment_clearances (applicant_id, paid_on, or_number, state) values ($1::bigint, current_date, 'OR-' || $1::bigint, 'confirmed') on conflict do nothing`, [applicantId]);
  const sent = await call('POST', `/pipeline/applicants/${applicantId}/activate`, { token: admin, body: { redirect_to: 'http://localhost:5173/reset-password' } });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  const [f] = await q(`select invite_sent_at, user_id from franchisees where applicant_id = $1`, [applicantId]);
  assert.ok(f.invite_sent_at && f.user_id);
  const { activateFromInvite } = await import('../../supabase/functions/api/routes/redesign.ts');
  const { provisionBranch } = await import('../../supabase/functions/api/services/branchAccess.ts');
  const { pgliteDb } = await import('../support/testDb.ts');
  const db = pgliteDb(pg);
  assert.equal(await activateFromInvite(db, applicantId, null), true);
  const [fr] = await q(`select id from franchisees where applicant_id = $1`, [applicantId]);
  const branch = await provisionBranch(db, fr.id);
  assert.match(branch!.name, /^GoDo – Canlalay, /);
  const [a] = await q(`select stage, status from applicants where id = $1`, [applicantId]);
  assert.deepEqual([a.stage, a.status], ['active', 'active_franchisee']);
});

test('settings: Admin publishes a new LOI version; documents already signed keep theirs', async () => {
  const before = await q(`select template_id from signed_documents where applicant_id = $1 and kind = 'loi'`, [applicantId]);
  const bySales = await call('POST', '/pipeline/settings/templates/loi', { token: sales, body: { body: 'x'.repeat(60) } });
  assert.equal(bySales.status, 403);
  const made = await call('POST', '/pipeline/settings/templates/loi', { token: admin, body: { body: 'To: Franchise Titan\n\nI, {applicant_name}, intend to apply for {brand} at {site_address}. Signed: {signature}' } });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.equal(made.json.data.version, 3);
  const after = await q(`select template_id from signed_documents where applicant_id = $1 and kind = 'loi'`, [applicantId]);
  assert.deepEqual(after, before);
  const rules = await call('PUT', '/pipeline/settings/rules', { token: admin, body: { link_expiry_days: 5, otp_minutes: 10, otp_max_tries: 5, brands: [{ id: brand.id, min_floor_area_sqm: 4 }] } });
  assert.equal(rules.status, 200, JSON.stringify(rules.json));
});

test('nav counts: the blue numbers on Inquiries, Applicants and Activities', async () => {
  for (const token of [admin, marketing]) {
    const res = await call('GET', '/pipeline/nav-counts', { token });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    for (const key of ['inquiries', 'applicants', 'activities']) assert.equal(typeof res.json.data[key], 'number');
  }
});

test('sessions: verified ones leave the list; "Show completed" lists them by date or month', async () => {
  const [row] = await q(`select id, (starts_at at time zone 'Asia/Manila')::date::text as day from activity_schedules
    where applicant_id = $1 and activity_type = 'orientation' and status = 'completed' and review_status = 'approved' order by id desc limit 1`, [applicantId]);
  assert.ok(row, 'the orientation verified earlier in this file');
  const open = await call('GET', '/pipeline/sessions', { token: admin });
  assert.ok(!open.json.data.rows.some((r: any) => r.id === row.id), 'a Verified session is not in the open list');
  const byDay = await call('GET', `/pipeline/sessions?completed=1&from=${row.day}&to=${row.day}`, { token: admin });
  assert.equal(byDay.status, 200, JSON.stringify(byDay.json));
  assert.ok(byDay.json.data.rows.some((r: any) => r.id === row.id && r.live_status === 'Verified'));
  const byMonth = await call('GET', `/pipeline/sessions?completed=1&month=${row.day.slice(0, 7)}`, { token: admin });
  assert.ok(byMonth.json.data.rows.some((r: any) => r.id === row.id));
  const other = await call('GET', '/pipeline/sessions?completed=1&month=2020-01', { token: admin });
  assert.equal(other.json.data.rows.length, 0);
});

test('walk-in: saved, the visit logged as the contact (no notes, no next date), endorsed at once', async () => {
  const made = await call('POST', '/inquiries', { token: marketing, body: { lead_name: 'Rico Walkin', first_name: 'Rico', last_name: 'Walkin', phone: '09175550999', source: 'walk_in', preferred_brand_id: brand.id } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const id = made.json.data.id;
  const bare = await call('POST', `/inquiries/${id}/follow-ups`, { token: marketing, body: { channel: 'in_person', outcome: 'reached', notes: '', contact_log: true, next_follow_up_at: '2099-01-01T09:00:00+08:00' } });
  assert.equal(bare.status, 201, JSON.stringify(bare.json));
  const [fu] = await q(`select notes, next_follow_up_at from follow_ups where followable_type = 'inquiry' and followable_id = $1`, [id]);
  assert.equal(fu.next_follow_up_at, null, 'a contact log never stores a future follow-up');
  const endorsed = await call('POST', `/inquiries/${id}/endorse`, { token: marketing, body: { flow: 'redesign' } });
  assert.equal(endorsed.status, 200, JSON.stringify(endorsed.json));
  assert.equal((await q(`select status from franchise_inquiries where id = $1`, [id]))[0].status, 'endorsed');
});
