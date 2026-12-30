// Payment clearance (one record, before the branch account), the franchisor's signature, corrections after
// a return, what is locked during a review, and the schedule emails with "Request another schedule".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStaff } from '../support/accounts.ts';
import { ADMIN, SALES, setup } from '../support/harness.ts';

const { pg, app, call, login } = await setup();
const admin = await login(ADMIN);
const sales = await login(SALES);
const q = async (sql: string, params: any[] = []) => (await pg.query(sql, params)).rows as any[];
const [salesUser] = await q(`select id from users where email = $1`, [SALES]);
const [brand] = await q(`select id from brands where name = 'GoDo'`);
const [city] = await q(`select code, province_code, name from psgc_cities where selectable order by code limit 1`);
await q(`insert into psgc_barangays (code, name, city_code) values ('9990000001', 'Canlalay', $1)`, [city.code]);
const location = (street = 'Ground floor near the main entrance') => ({ province_code: city.province_code, city_code: city.code, barangay_code: '9990000001', street });
const err = (r: any) => JSON.stringify(r.json.errors ?? r.json.message);

const pub = async (method: string, path: string, body?: any, session?: string) => {
  const form = body instanceof FormData;
  const res = await app.request(`/api/v1${path}`, { method, headers: { ...(body && !form ? { 'content-type': 'application/json' } : {}), ...(session ? { 'x-link-session': session } : {}) }, ...(body ? { body: form ? body : JSON.stringify(body) } : {}) });
  return { status: res.status, json: await res.json() as any };
};
const png = (seed = 1, n = 2400) => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); for (let i = 8; i < n; i += 1) b[i] = (i * 31 * seed + seed) % 251; return b; };
const signature = `data:image/png;base64,${Buffer.from(png()).toString('base64')}`;
const file = (seed: number, name = `p${seed}.png`) => new File([png(seed)], name, { type: 'image/png' });
const fd = (o: Record<string, any>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

let n = 0;
const person = async (stage: string, status = 'scheduled', extra = '') => {
  n += 1;
  const [a] = await q(`insert into applicants (full_name, email, phone, applicant_code, status, stage, stage_entered_at, preferred_brand_id, application_date, assigned_sales_user_id)
    values ($1, $2, '09171234567', $3, $4, $5, now(), $6, current_date, $7) returning id`, [`Person No${n}`, `person${n}@mail.example.ph`, `APL-CS-${n}`, status, stage, brand.id, salesUser.id]);
  return { id: Number(a.id), email: `person${n}@mail.example.ph` };
};
const lastMail = async (to: string, kind?: string) => (await q(`select * from outbound_emails where to_email = $1 and ($2::text is null or kind = $2) order by id desc limit 1`, [to, kind ?? null]))[0];
const openLink = async (a: { id: number; email: string }, body: any = {}) => {
  const link = await call('POST', `/pipeline/applicants/${a.id}/links`, { token: sales, body: { origin: 'http://localhost:5173', ...body } });
  assert.equal(link.status, 200, JSON.stringify(link.json));
  const token = String(link.json.data.url).split('/link/')[1];
  await pub('POST', `/public/links/${token}/code`);
  const code = /code is (\d{6})/.exec((await lastMail(a.email, 'applicant_link_code')).body)![1];
  return { token, s: (await pub('POST', `/public/links/${token}/verify`, { code })).json.data.session };
};
const submit = (id: number) => call('POST', `/pipeline/applicants/${id}/submit`, { token: sales });
const review = (id: number, body: any) => call('POST', `/pipeline/applicants/${id}/review`, { token: admin, body });
const rec = async (id: number, token = admin) => (await call('GET', `/pipeline/applicants/${id}`, { token })).json.data;

test('agreement: signed for Franchise Titan before the approval; the payment does not hold the Training', async () => {
  const a = await person('payment', 'payment_submitted');
  await q(`insert into applicant_stage_submissions (applicant_id, stage, state) values ($1, 'application', 'approved')`, [a.id]);
  await q(`insert into application_forms (applicant_id, data, submitted_at) values ($1, '{}', now())`, [a.id]);
  assert.equal((await call('POST', `/pipeline/applicants/${a.id}/countersign`, { token: admin, body: { signature } })).status, 422, 'the applicant signs first');
  const { token, s } = await openLink(a);
  assert.equal((await pub('POST', `/public/links/${token}/document/agreement/sign`, { agree: true, signature }, s)).status, 200);
  assert.equal((await submit(a.id)).status, 200);
  for (const d of (await rec(a.id)).signed) await call('GET', `/pipeline/applicants/${a.id}/signed/${d.id}`, { token: admin });
  assert.match(err(await review(a.id, { decision: 'approve' })), /Sign the franchise agreement for Franchise Titan/);
  assert.equal((await call('POST', `/pipeline/applicants/${a.id}/countersign`, { token: sales, body: { signature } })).status, 403);
  assert.equal((await call('POST', `/pipeline/applicants/${a.id}/countersign`, { token: admin, body: { signature } })).status, 200);
  assert.equal((await review(a.id, { decision: 'approve' })).status, 200);
  assert.equal((await rec(a.id)).stage, 'training', 'no payment needed for the Training');
});

test('payment clearance: applicant sends the proof, Sales submits, Admin opens and confirms once', async () => {
  const a = await person('training');
  await q(`insert into signed_documents (applicant_id, kind, version, body, signer_name, method) values ($1, 'agreement', 1, 'x', 'P', 'esign')`, [a.id]);
  const { token, s } = await openLink(a, { kind: 'clearance' });
  assert.deepEqual((await pub('GET', `/public/links/${token}/tasks`, undefined, s)).json.data.tasks.map((t: any) => [t.key, t.done]), [['clearance', false]]);
  assert.match(err(await pub('POST', `/public/links/${token}/clearance`, fd({ paid_on: '2099-01-01', or_number: 'OR-1', file: file(3) }), s)), /future/);
  assert.match(err(await pub('POST', `/public/links/${token}/clearance`, fd({ paid_on: '2026-01-05', or_number: 'OR-1001' }), s)), /Attach the proof/);
  assert.equal((await pub('POST', `/public/links/${token}/clearance`, fd({ paid_on: '2026-01-05', or_number: 'OR-1001', file: file(3) }), s)).status, 200);
  let c = (await rec(a.id, sales)).clearance;
  assert.deepEqual([c.state, c.done, c.files.length], ['uploaded', false, 1]);
  assert.equal((await call('POST', `/pipeline/applicants/${a.id}/clearance/confirm`, { token: admin, body: {} })).status, 422, 'Sales checks it first');
  const sent = await call('POST', `/pipeline/applicants/${a.id}/clearance`, { token: sales, form: fd({ paid_on: '2026-01-05', or_number: 'OR-1001', keep_ids: String(c.files[0].id) }) });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  assert.match(err(await call('POST', `/pipeline/applicants/${a.id}/clearance/confirm`, { token: admin, body: {} })), /Open the proof/);
  await call('GET', `/applicants/${a.id}/documents/${c.files[0].id}/download`, { token: admin });
  const back = await call('POST', `/pipeline/applicants/${a.id}/clearance/return`, { token: admin, body: { reason: 'The receipt is blurry' } });
  assert.equal(back.json.data.state, 'returned');
  await call('POST', `/pipeline/applicants/${a.id}/clearance`, { token: sales, form: fd({ paid_on: '2026-01-05', or_number: 'OR-1001', keep_ids: String(c.files[0].id) }) });
  assert.equal((await call('POST', `/pipeline/applicants/${a.id}/clearance/confirm`, { token: admin, body: {} })).status, 200);
  c = (await rec(a.id)).clearance;
  assert.deepEqual([c.done, c.label], [true, 'Fully paid']);

  // The same number or file cannot clear somebody else.
  const b = await person('activation', 'approved');
  const send = (o: any) => call('POST', `/pipeline/applicants/${b.id}/clearance`, { token: sales, form: fd({ paid_on: '2026-01-06', ...o }) });
  assert.match(err(await send({ or_number: 'or-1001', file: file(4) })), /already recorded for another applicant/);
  assert.match(err(await send({ or_number: 'OR-1002', file: file(3) })), /already used as the proof/);
  const row = (await call('GET', '/pipeline/applicants', { token: admin })).json.data.rows.find((r: any) => r.id === b.id);
  assert.deepEqual([row.waiting_on, row.next_action], ['Sales', 'Payment clearance: Not yet cleared']);
  assert.match(err(await call('POST', `/pipeline/applicants/${b.id}/activate`, { token: admin, body: {} })), /payment clearance/);
  // Overdue also at stage 7.
  await q(`update applicants set stage_entered_at = now() - interval '9 days' where id = $1`, [b.id]);
  assert.equal((await rec(b.id)).flag, 'Overdue');
});

test('application: 18 or older; locked while Admin reviews; a return opens the signed form again', async () => {
  const a = await person('application', 'loi_submitted');
  const { token, s } = await openLink(a);
  const id = (o: any = {}) => pub('POST', `/public/links/${token}/id`, fd({ id_type: 'Passport', id_number: 'P1234567', last_name: `NO${n}`, first_name: 'PERSON', birthdate: '1990-01-01', file: file(7), ...o }), s);
  assert.match(err(await id({ birthdate: '2012-01-01' })), /at least 18/);
  assert.match(err(await pub('PUT', `/public/links/${token}/application/personal`, { birthdate: '2012-01-01' }, s)), /at least 18/);
  assert.equal((await id()).status, 200);
  const sections: Record<string, any> = {
    personal: { birthdate: '1990-01-01', civil_status: 'Single', nationality: 'Filipino', occupation: 'Owner' }, contact: { mobile: '09171234567', home_address: 'Brgy. Canlalay, Biñan' }, valid_id: {}, site: { confirmed: true },
    experience: {}, funds: { sources: ['Savings'] }, ownership: { type: 'Sole proprietor' }, references: { people: [{ name: 'Ana Cruz', relation: 'Friend', mobile: '09170000001' }, { name: 'Ben Ramos', relation: 'Boss', mobile: '09170000002' }] }, declaration: { agreed: true },
  };
  for (const [k, v] of Object.entries(sections)) assert.equal((await pub('PUT', `/public/links/${token}/application/${k}`, v, s)).status, 200, k);
  assert.equal((await pub('POST', `/public/links/${token}/application/sign`, { signature }, s)).status, 200);
  assert.equal((await submit(a.id)).status, 200);
  assert.equal((await id({ id_number: 'CHANGED99' })).status, 422, 'the ID is locked under review');
  assert.equal((await review(a.id, { decision: 'return', remarks: 'Wrong home address' })).status, 200);
  assert.equal((await submit(a.id)).status, 422, 'not resubmitted unchanged: it must be signed again');
  const again = await openLink(a);
  assert.match((await lastMail(a.email, 'applicant_link')).body, /Please correct this first: Wrong home address/);
  assert.equal((await pub('PUT', `/public/links/${again.token}/application/contact`, { mobile: '09171234567', home_address: 'Corrected address, Biñan' }, again.s)).status, 200);
  assert.equal((await pub('POST', `/public/links/${again.token}/application/sign`, { signature }, again.s)).status, 200);
  const signed = (await rec(a.id)).signed.filter((d: any) => d.kind === 'application');
  assert.deepEqual(signed.map((d: any) => [d.version, d.reference.slice(-3)]), [[2, '-v2'], [1, '-v1']], 'both versions stay on record');
  assert.equal((await submit(a.id)).status, 200);
});

test('LOI & Site: the LOI follows the address; files are locked under review; the same address is flagged', async () => {
  const a = await person('loi_site', 'loi_submitted');
  const put = (id: number, body: any) => call('PUT', `/pipeline/applicants/${id}/site`, { token: sales, body });
  assert.match(err(await call('POST', `/pipeline/applicants/${a.id}/links`, { token: sales, body: {} })), /proposed site first/);
  assert.equal((await put(a.id, { location: location(), site_type: 'Mall kiosk', floor_area_sqm: 9 })).status, 200);
  const photo = (slot: string) => call('POST', `/pipeline/applicants/${a.id}/site/photos/${slot}`, { token: sales, form: fd({ file: file(9) }) });
  for (const slot of ['front', 'traffic', 'inside', 'neighbours']) assert.equal((await photo(slot)).status, 200);
  const { token, s } = await openLink(a);
  const sign = () => pub('POST', `/public/links/${token}/document/loi/sign`, { agree: true, signature }, s);
  assert.equal((await sign()).status, 200);
  assert.equal((await sign()).status, 422, 'signed once');
  await put(a.id, { location: location('Second floor, east wing') });
  assert.equal((await rec(a.id)).loi_outdated, true);
  assert.match(err(await submit(a.id)), /must be signed again/);
  assert.equal((await sign()).status, 200, 'the new address is signed');
  assert.equal((await submit(a.id)).status, 200);
  assert.equal((await photo('front')).status, 422);
  assert.equal((await call('POST', `/pipeline/applicants/${a.id}/loi/paper`, { token: sales, form: fd({ file: file(10) }) })).status, 422);

  const b = await person('loi_site', 'loi_submitted');
  await put(b.id, { location: location('second floor - East Wing') });
  assert.deepEqual((await rec(b.id)).site.same_site.map((x: any) => x.kind), ['applicant']);
});

/** The n-th working day from today: two numbers are never the same date, whatever day the tests run. */
const day = (ahead: number) => { const d = new Date(Date.now() + 8 * 3600_000); for (let n = 0; n < ahead;) { d.setUTCDate(d.getUTCDate() + 1); if (![0, 6].includes(d.getUTCDay())) n += 1; } return d.toISOString().slice(0, 10); };
/** Sales sets the schedule and, unless told otherwise, Admin approves it. */
const book = async (id: number, d: string, hour: string, token = sales, approve = true) => {
  const r = await call('POST', '/activities', { token, body: { applicant_id: id, activity_type: 'orientation', title: 'Orientation/Tasting', starts_at: `${d}T${hour}`, duration_minutes: 120, agreed_via: 'Messenger' } });
  if (approve && r.status === 201) { const ok = await call('POST', `/activities/${r.json.data.id}/approve`, { token: admin }); assert.equal(ok.status, 200, JSON.stringify(ok.json)); }
  return r;
};
// The browser of the staff sends its address (Origin): the email's button uses it.
const page = (mail: any) => /my-schedule\/([A-Za-z0-9_-]+)/.exec(mail.body)![1];

test('schedule email: sent when Admin approves, formal, with a live choice of three; the hold, approve and decline', async () => {
  const a = await person('orientation');
  const booked = await book(a.id, day(20), '10:00', sales, false);
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  assert.equal(booked.json.data.approval_status, 'pending_admin');
  assert.equal(await lastMail(a.email), undefined, 'no email before Admin approves');
  assert.equal((await call('POST', `/activities/${booked.json.data.id}/approve`, { token: admin })).status, 200);
  const mail = await lastMail(a.email);
  assert.equal(mail.kind, 'schedule_scheduled');
  assert.match(mail.subject, /^Your Orientation and Tasting Schedule/);
  assert.match(mail.body, /^Dear Person No\d+,\n\nGood day\./);
  assert.match(mail.body, /Time: 10:00 AM to 12:00 PM|Time: 10:00 to 12:00 PM/);
  assert.match(mail.body, /Venue: Franchise Titan Main Office/);
  const token = page(mail);
  const info = (await pub('GET', `/public/schedule/${token}`)).json.data;
  assert.equal(info.options.length, 3);
  assert.ok(info.options.every((o: any) => new Date(o.start_at).getTime() > Date.now() + 86_400_000));

  // Another booking takes one of the three before the applicant answers: it is refused, the list is fresh.
  const taken = info.options[0];
  const other = await person('orientation');
  const clash = await book(other.id, taken.start_at.slice(0, 10), taken.start_at.slice(11, 16));
  assert.equal(clash.status, 201, JSON.stringify(clash.json));
  await q(`update schedule_sessions set max_capacity = 1 where id = (select session_id from schedule_session_participants where activity_schedule_id = $1)`, [clash.json.data.id]);
  assert.match(err(await pub('POST', `/public/schedule/${token}/request`, { start_at: taken.start_at })), /just taken/);
  const pick = (await pub('GET', `/public/schedule/${token}`)).json.data.options.find((o: any) => o.session_id === null);
  assert.equal((await pub('POST', `/public/schedule/${token}/request`, { start_at: pick.start_at, message: 'I have work that day' })).status, 200);
  assert.match(err(await pub('POST', `/public/schedule/${token}/request`, { start_at: pick.start_at })), /already sent a request/);
  const activityId = booked.json.data.id;
  assert.equal(new Date((await q(`select starts_at from activity_schedules where id = $1`, [activityId]))[0].starts_at).getTime(), new Date(`${day(20)}T10:00:00+08:00`).getTime(), 'the schedule stays official');

  // The chosen time is held.
  const third = await person('orientation');
  assert.match(err(await book(third.id, pick.start_at.slice(0, 10), pick.start_at.slice(11, 16))), /is holding a requested/);
  const row = (await call('GET', '/pipeline/sessions', { token: sales })).json.data.rows.find((r: any) => r.id === activityId);
  assert.equal(row.request.message, 'I have work that day');
  assert.equal((await call('POST', `/activities/${activityId}/schedule-request/approve`, { token: admin })).status, 403, 'Sales decides');
  const ok = await call('POST', `/activities/${activityId}/schedule-request/approve`, { token: sales });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(new Date(ok.json.data.starts_at).getTime(), new Date(`${day(20)}T10:00:00+08:00`).getTime(), 'Sales agreed; Admin still has to approve');
  assert.match(err(await book(third.id, pick.start_at.slice(0, 10), pick.start_at.slice(11, 16))), /is holding a requested/);
  assert.equal((await pub('GET', `/public/schedule/${token}`)).json.data.request.state, 'requested');
  const waits = (await call('GET', '/pipeline/sessions', { token: admin })).json.data.rows.find((r: any) => r.id === activityId);
  assert.deepEqual([waits.change.source, waits.news], ['applicant', 'change']);
  const final = await call('POST', `/activities/${activityId}/approve`, { token: admin });
  assert.equal(new Date(final.json.data.starts_at).getTime(), new Date(pick.start_at).getTime(), JSON.stringify(final.json));
  const moved = await lastMail(a.email);
  assert.equal(moved.kind, 'schedule_moved');
  assert.equal((await pub('GET', `/public/schedule/${token}`)).json.data.current, false, 'the earlier email no longer applies');

  await q(`update schedule_sessions set max_capacity = 10 where max_capacity = 1`);
  // The new schedule allows one request; joining a session with a seat; declined with a reason.
  const mate = await person('orientation');
  assert.equal((await book(mate.id, day(18), '13:00')).status, 201); // inside the 30 days the options look ahead, on any weekday
  const next = page(moved);
  const join = (await pub('GET', `/public/schedule/${next}`)).json.data.options.find((o: any) => o.session_id !== null);
  assert.ok(join, 'a session of the same Sales user with a seat is offered');
  await pub('POST', `/public/schedule/${next}/request`, { start_at: join.start_at });
  assert.equal((await call('POST', `/activities/${activityId}/schedule-request/decline`, { token: sales, body: {} })).status, 422);
  assert.equal((await call('POST', `/activities/${activityId}/schedule-request/decline`, { token: sales, body: { reason: 'That day is for training' } })).status, 200);
  assert.match((await lastMail(a.email)).body, /Reason: That day is for training/);
  assert.equal(new Date((await q(`select starts_at from activity_schedules where id = $1`, [activityId]))[0].starts_at).getTime(), new Date(pick.start_at).getTime());

  // Joining, approved: one seat in the other session, the empty one is closed.
  const c = await person('orientation');
  const cb = await book(c.id, day(26), '14:00');
  const ct = page(await lastMail(c.email));
  const cj = (await pub('GET', `/public/schedule/${ct}`)).json.data.options.find((o: any) => o.session_id !== null);
  await pub('POST', `/public/schedule/${ct}/request`, { start_at: cj.start_at });
  const cok = await call('POST', `/activities/${cb.json.data.id}/schedule-request/approve`, { token: sales });
  assert.equal(cok.status, 200, JSON.stringify(cok.json));
  const cfinal = await call('POST', `/activities/${cb.json.data.id}/approve`, { token: admin });
  assert.equal(cfinal.status, 200, JSON.stringify(cfinal.json));
  assert.equal((await q(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [cb.json.data.id]))[0].session_id, cj.session_id);

  // Cancelled: told once. Nothing is sent twice.
  const before = (await q(`select count(*)::int as n from outbound_emails where to_email = $1`, [c.email]))[0].n;
  await call('DELETE', `/activities/${cb.json.data.id}`, { token: admin });
  assert.equal((await lastMail(c.email)).kind, 'schedule_cancelled');
  await call('POST', '/schedule-sessions/evaluate', { token: admin, body: {} });
  assert.equal((await q(`select count(*)::int as n from outbound_emails where to_email = $1`, [c.email]))[0].n, before + 1);
});

test('Sales sets only the schedule of its own applicants; no request in the last 24 hours; repeated Did Not Attend', async () => {
  const other = await createStaff(call, admin, { full_name: 'Second Sales', email: 'second.sales@example.test', phone: '09179990044', role: 'sales' });
  const a = await person('orientation');
  assert.equal((await book(a.id, day(8), '09:00', other)).status, 403);
  const own = await book(a.id, day(8), '09:00');
  assert.equal(own.status, 201, JSON.stringify(own.json));
  assert.equal((await call('PUT', `/activities/${own.json.data.id}`, { token: other, body: { starts_at: `${day(9)}T09:00`, duration_minutes: 120 } })).status, 403);
  const token = page(await lastMail(a.email));
  await q(`update schedule_notices set starts_at = now() + interval '5 hours' where activity_schedule_id = $1`, [own.json.data.id]);
  assert.match((await pub('GET', `/public/schedule/${token}`)).json.data.blocker, /24 hours/);

  for (let i = 0; i < 2; i += 1) {
    const [s] = await q(`insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id, assigned_to_user_id)
      values ($1, 'training', 'Training', now() - interval '3 hours', now() - interval '1 hour', 'confirmed', $2, $2) returning id`, [a.id, salesUser.id]);
    assert.equal((await call('POST', `/activities/${s.id}/log`, { token: sales, body: { attended: 'no', reason: 'Did not come' } })).status, 200);
  }
  assert.equal((await rec(a.id)).missed_sessions.training, 2);
  assert.ok((await q(`select 1 from system_notifications where type = 'repeated_no_show'`)).length >= 1);
  assert.equal((await call('POST', '/applicants', { token: admin, body: { full_name: 'Shortcut', status: 'active_franchisee' } })).status, 422, 'nobody starts as an active franchisee');
});

test('the browser may send the applicant session header (Applicant link on another address than the API)', async () => {
  const res = await app.request('/api/v1/public/links/x/tasks', { method: 'OPTIONS', headers: { origin: 'https://example.test', 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-link-session' } });
  assert.match(res.headers.get('access-control-allow-headers') ?? '', /x-link-session/);
});

test('blue dot: a schedule set by Sales is new for Admin until opened; a change by Admin is new for Sales', async () => {
  const a = await person('orientation');
  const booked = await book(a.id, day(28), '09:00', sales, false);
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  const id = booked.json.data.id;
  const news = async (token: string) => (await call('GET', '/pipeline/sessions', { token })).json.data.rows.find((r: any) => r.id === id).news;
  const seen = (token: string) => call('POST', '/pipeline/sessions/seen', { token, body: { ids: [id] } });
  assert.deepEqual([await news(admin), await news(sales)], ['new', 'new'], 'also for the one who set it');
  await seen(sales);
  assert.equal(await news(sales), null);
  assert.equal((await seen(admin)).status, 200);
  assert.equal(await news(admin), null, 'opening it is enough');
  assert.equal((await call('PUT', `/activities/${id}`, { token: admin, body: { starts_at: `${day(29)}T13:00`, duration_minutes: 120 } })).status, 200);
  assert.deepEqual([await news(admin), await news(sales)], ['moved', 'moved']);
  await seen(sales);
  assert.equal(await news(sales), null);
});

test('Schedule activity: the Applicant list holds only who can be booked now, the same as the save check', async () => {
  const ready = await person('orientation');
  const older = await person('orientation', 'converted');
  const booked = await person('orientation');
  assert.equal((await book(booked.id, day(30), '09:00')).status, 201);
  const loi = await person('loi_site', 'loi_submitted');
  const trainee = await person('training');
  const list = async (type: string, token = admin) => (await call('GET', `/activities/bookable?activity_type=${type}`, { token })).json.data.map((r: any) => Number(r.id));
  const o = await list('orientation');
  const rows = (await call('GET', '/activities/bookable?activity_type=orientation', { token: admin })).json.data;
  assert.ok(rows.every((r: any) => r.assigned_sales_user_id), 'the form fills the handler from the applicant');
  assert.deepEqual([ready, older, booked, loi, trainee].map((a) => o.includes(a.id)), [true, true, false, false, false]);
  assert.equal((await list('training')).includes(trainee.id), false, 'the Orientation is not done yet');
  await q(`update applicants set milestones = '{"orientation_attended": true}' where id = $1`, [trainee.id]);
  await q(`insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id) values ($1, 'orientation', 'O', now() - interval '9 days', now() - interval '8 days', 'completed', $2)`, [trainee.id, salesUser.id]);
  assert.equal((await list('training')).includes(trainee.id), true);
  // Everybody listed passes the rules of the save.
  for (const type of ['orientation', 'training']) {
    for (const id of await list(type)) {
      const r = await call('POST', '/schedule-sessions/evaluate', { token: admin, body: { activity_type: type, start_at: `${day(45)}T09:00:00+08:00`, end_at: `${day(45)}T11:00:00+08:00`, applicant_ids: [id] } });
      const gate = (r.json.data.reasons ?? []).filter((m: string) => /Only applicants at|already|comes after|completed|current activity/.test(m));
      assert.deepEqual(gate, [], `${type} ${id}`);
    }
  }
  const [other] = await q(`select id from users where email = 'second.sales@example.test'`);
  await q(`update applicants set assigned_sales_user_id = $2 where id = $1`, [older.id, other.id]);
  assert.equal((await list('orientation', sales)).includes(older.id), false, 'Sales sees its own applicants only');

  // The calendar tells who is scheduled on a day.
  const cal = (await call('GET', `/schedule-sessions/availability?applicant_id=${ready.id}&activity_type=orientation&month=${day(30).slice(0, 7)}`, { token: sales })).json.data;
  const people = cal.days.find((d: any) => d.date === day(30)).sessions.flatMap((s: any) => s.people.map((p: any) => [p.name, p.brand]));
  assert.ok(people.some(([n, b]: any) => /^Person No/.test(n) && b === 'GoDo'), JSON.stringify(people));
});

test('approval: a pending booking holds its time; not approved, it returns to Sales with the reason; nobody decided, it closes', async () => {
  const a = await person('orientation');
  const booked = await book(a.id, day(33), '09:00', sales, false);
  const id = booked.json.data.id;
  const row = async (token: string, of = id) => (await call('GET', '/pipeline/sessions', { token })).json.data.rows.find((r: any) => r.id === of);
  assert.deepEqual([(await row(admin)).live_status, (await row(admin)).agreed_via, (await row(admin)).news], ['Awaiting approval', 'Messenger', 'new']);
  const other = await person('orientation');
  assert.match(err(await call('POST', '/activities', { token: sales, body: { applicant_id: other.id, activity_type: 'orientation', title: 'O', starts_at: `${day(33)}T10:00`, duration_minutes: 120, agreed_via: 'Call' } })), /busy|overlap|session|hour/i);
  assert.equal((await call('POST', `/activities/${id}/reject`, { token: admin, body: {} })).status, 422, 'a reason is needed');
  assert.equal((await call('POST', `/activities/${id}/reject`, { token: admin, body: { reason: 'The office is closed that day' } })).status, 200);
  assert.deepEqual([(await row(sales)).live_status, (await row(sales)).reject_reason, (await row(sales)).news], ['Not approved', 'The office is closed that day', 'rejected']);
  assert.equal(await lastMail(a.email), undefined, 'the applicant is not told');
  assert.equal((await q(`select 1 from system_notifications where type = 'schedule_not_approved' and user_id = $1`, [salesUser.id])).length, 1);
  assert.equal((await book(other.id, day(33), '10:00')).status, 201, 'the time is free again');
  const again = await book(a.id, day(34), '09:00', sales, false);
  assert.equal(again.status, 201, JSON.stringify(again.json));
  assert.equal(await row(sales), undefined, 'booked again: the old one leaves the list');

  // Nobody decided before the start.
  await q(`update activity_schedules set starts_at = now() - interval '5 minutes', ends_at = now() + interval '1 hour' where id = $1`, [again.json.data.id]);
  const late = await row(sales, again.json.data.id);
  assert.deepEqual([late.live_status, late.reject_reason], ['Not approved', 'Not approved before the scheduled time.']);
  assert.equal((await call('POST', `/activities/${again.json.data.id}/approve`, { token: admin })).status, 422);
  assert.ok((await call('GET', '/activities/bookable?activity_type=orientation', { token: sales })).json.data.some((r: any) => Number(r.id) === a.id), 'can be booked again');
});

test('approval: Sales moves an approved schedule: the old one is official and the new time is held until Admin decides', async () => {
  const a = await person('orientation');
  const id = (await book(a.id, day(37), '09:00')).json.data.id;
  const start = async () => new Date((await q(`select starts_at from activity_schedules where id = $1`, [id]))[0].starts_at).toISOString();
  const at = (d: number, h: string) => new Date(`${day(d)}T${h}:00+08:00`).toISOString();
  const move = (d: number, h: string) => call('PUT', `/activities/${id}`, { token: sales, body: { starts_at: `${day(d)}T${h}`, duration_minutes: 120, agreed_via: 'SMS' } });
  assert.match(err(await call('PUT', `/activities/${id}`, { token: sales, body: { starts_at: `${day(38)}T09:00`, duration_minutes: 120, agreed_via: 'Pigeon' } })), /listed ways/);
  assert.match((await move(38, '09:00')).json.message, /stays official/);
  assert.equal(await start(), at(37, '09:00'));
  const other = await person('orientation');
  assert.match(err(await book(other.id, day(38), '09:00')), /holding/);
  assert.equal((await lastMail(a.email)).kind, 'schedule_scheduled', 'no email about a time that is not approved');
  assert.equal((await call('POST', `/activities/${id}/reject`, { token: admin, body: { reason: 'Too far from the first date' } })).status, 200);
  assert.equal(await start(), at(37, '09:00'));
  const kept = (await call('GET', '/pipeline/sessions', { token: sales })).json.data.rows.find((r: any) => r.id === id);
  assert.deepEqual([kept.live_status, kept.news, kept.kept_reason, kept.change], ['Scheduled', 'kept', 'Too far from the first date', null]);
  await move(38, '13:00');
  const seat = (await q(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [id]))[0].session_id;
  const drag = await call('POST', `/schedule-sessions/${seat}/move`, { token: sales, body: { start_at: `${day(39)}T09:00`, agreed_via: 'Call' } });
  assert.match(drag.json.message, /stays official/, JSON.stringify(drag.json));
  assert.equal((await q(`select count(*)::int as n from schedule_changes where activity_schedule_id = $1 and state = 'waiting'`, [id]))[0].n, 1, 'only the last new time waits');
  assert.equal((await call('POST', `/activities/${id}/approve`, { token: admin })).status, 200);
  assert.equal(await start(), at(39, '09:00'));
  assert.equal((await lastMail(a.email)).kind, 'schedule_moved');
  assert.equal((await call('POST', `/activities/${id}/approve`, { token: admin })).status, 422, 'nothing waits any more');
});

test('approval: joining an approved session waits only for the one who joins', async () => {
  const a = await person('orientation');
  const b = await person('orientation');
  const first = (await book(a.id, day(42), '09:00')).json.data.id;
  const [{ session_id }] = await q(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [first]);
  const join = await call('POST', `/schedule-sessions/${session_id}/participants`, { token: sales, body: { applicant_id: b.id, agreed_via: 'In person' } });
  assert.equal(join.status, 200, JSON.stringify(join.json));
  assert.deepEqual((await q(`select approval_status from activity_schedules where applicant_id = any($1::bigint[]) order by applicant_id`, [`{${a.id},${b.id}}`])).map((r) => r.approval_status), ['immediate', 'pending_admin']);
  assert.match(err(await call('POST', `/schedule-sessions/${session_id}/move`, { token: sales, body: { start_at: `${day(43)}T09:00`, agreed_via: 'Call' } })), /one applicant at a time/);
  assert.equal((await call('POST', `/schedule-sessions/${session_id}/confirm`, { token: admin })).json.data.status, 'confirmed');
  assert.equal((await lastMail(b.email)).kind, 'schedule_scheduled');
});

test('formal documents: new templates without the sample line; signed copies carry both signatures', async () => {
  const active = await q(`select kind, version, body, is_sample from document_templates where kind in ('loi', 'agreement') and is_active order by kind`);
  assert.deepEqual(active.map((t) => [t.kind, t.version, t.is_sample]), [['agreement', 2, true], ['loi', 2, false]]);
  assert.ok(active.every((t) => !/sample/i.test(t.body)), 'the note about the sample is for Admin only');
  const a = await person('payment', 'payment_submitted');
  await q(`insert into application_forms (applicant_id, data, submitted_at) values ($1, '{}', now())`, [a.id]);
  const { token, s } = await openLink(a);
  const before = (await pub('GET', `/public/links/${token}/document/agreement`, undefined, s)).json.data;
  assert.deepEqual([/\{|undefined|sample/i.test(before.body), /ALPHA GROUP OF CONCEPTS INC\./.test(before.body), 'is_sample' in before], [false, true, false]);
  await pub('POST', `/public/links/${token}/document/agreement/sign`, { agree: true, signature }, s);
  await submit(a.id);
  await call('POST', `/pipeline/applicants/${a.id}/countersign`, { token: admin, body: { signature } });
  const after = (await pub('GET', `/public/links/${token}/document/agreement`, undefined, s)).json.data;
  assert.deepEqual([after.signed, Boolean(after.countersign?.signature_png), after.body_sha256.length], [true, true, 64]);
});

test('schedule news: joining, merging and moving name the applicant to Admin, Sales and the one who did it', async () => {
  const [one, two] = [await person('orientation'), await person('orientation')];
  const ids = [];
  for (const [a, d] of [[one, 40], [two, 41]] as const) {
    const r = await book(a.id, day(d), '09:00', admin, false);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    ids.push(Number(r.json.data.id));
  }
  const bell = async (type: string, applicant: number) => q(`select n.id, n.message, n.read_at, n.data, r.name as role from system_notifications n join users u on u.id = n.user_id join roles r on r.id = u.role_id where n.type = $1 and (n.data->>'applicant_id')::bigint = $2 order by r.name, n.id`, [type, applicant]);
  const row = async (token: string, id: number) => (await call('GET', '/pipeline/sessions', { token })).json.data.rows.find((r: any) => r.id === id);
  const count = async (token: string) => (await call('GET', `/schedule-sessions/summary?from=${day(1)}&to=${day(2)}`, { token })).json.data.new_count;
  const set = await bell('schedule_new', two.id);
  assert.deepEqual([...new Set(set.map((x) => x.role))], ['admin', 'sales'], 'the Admin who set it too');
  assert.match(set[0].message, /^Person No\d+ \(APL-CS-\d+\) is scheduled for /);

  const seat = async (id: number) => Number((await q(`select session_id from schedule_session_participants where activity_schedule_id = $1`, [id]))[0].session_id);
  const merged = await call('POST', `/schedule-sessions/${await seat(ids[1])}/merge`, { token: admin, body: { target_session_id: await seat(ids[0]) } });
  assert.equal(merged.status, 200, JSON.stringify(merged.json));
  assert.deepEqual([...new Set((await bell('schedule_merged', two.id)).map((x) => x.role))], ['admin', 'sales']);
  assert.equal((await bell('schedule_merged', one.id)).length, 0, 'only the one who moved');
  assert.equal((await bell('schedule_moved', two.id)).length, 0, 'one notification for one change');
  for (const token of [admin, sales]) {
    const r = await row(token, ids[1]);
    assert.deepEqual([r.news, r.recent, r.placed], ['merged', 'merged', 'merged']);
    assert.ok(Date.now() - new Date(r.placed_at).getTime() < 60_000);
  }

  await call('POST', '/pipeline/sessions/seen', { token: admin, body: { ids: [ids[1]] } });
  assert.deepEqual([(await row(admin, ids[1])).news, (await row(admin, ids[1])).recent], [null, 'merged'], 'opened, and still new for two days');
  const after = await bell('schedule_merged', two.id);
  assert.ok(after.some((x) => x.role === 'admin' && x.read_at) && after.every((x) => x.role === 'admin' || !x.read_at), 'read for the one who opened it only');

  const before = await count(admin);
  assert.ok(before >= 2);
  await q(`update activity_schedules set news_at = now() - interval '49 hours' where id = $1`, [ids[1]]);
  assert.equal(await count(admin), before - 1, 'two days later it is no longer new');
  assert.equal((await row(admin, ids[1])).recent, null);

  const three = await person('orientation');
  const joined = await call('POST', `/schedule-sessions/${await seat(ids[0])}/participants`, { token: sales, body: { applicant_id: three.id } });
  assert.ok([200, 201].includes(joined.status), JSON.stringify(joined.json));
  assert.deepEqual((await bell('schedule_joined', three.id)).map((x) => x.role), ['sales'], 'Admin gets "Schedule to approve"');
  assert.ok((await bell('schedule_pending_approval', three.id)).length >= 1);
  await q(`update applicants set assigned_sales_user_id = null where id = $1`, [three.id]);
  assert.equal(await count(sales), (await count(admin)) - 1 - (await q(`select count(*)::int as n from activity_schedules s join applicants a on a.id = s.applicant_id where a.id <> $1 and a.assigned_sales_user_id is distinct from $2 and s.news_kind in ('new','joined','moved','merged','approved','change') and s.news_at > now() - interval '2 days' and s.starts_at > now() and s.status in ('pending','confirmed') and s.approval_status <> 'rejected' and s.activity_type in ('orientation','training') and a.archived_at is null`, [three.id, salesUser.id]))[0].n, 'Sales counts their own applicants only');
});
