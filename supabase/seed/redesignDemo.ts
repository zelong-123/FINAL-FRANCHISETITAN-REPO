// Sample data for the redesigned flow: form inquiries, and applicants waiting at each stage, each
// walked through the real API so every screen has something to show. Used by npm run dev:api (local)
// and by npm run demo:seed (live, inside its one transaction, after the defense demo data).
// No email leaves: the scripts run without a mail provider, so every message stays in outbound_emails.
import type { Db } from '../functions/api/lib/db.ts';

type Api = { request: (url: string, init?: RequestInit) => Response | Promise<Response> };
const SIGNATURE = 'data:image/png;base64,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';
const PHOTO = Uint8Array.from(atob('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'), (ch) => ch.charCodeAt(0));

export async function seedRedesignDemo(db: Db, api: Api, { tokenFor, origin = 'http://localhost:5173' }: { tokenFor: (email: string) => Promise<string>; origin?: string }) {
  const q = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)) as any[];
  const call = async (method: string, path: string, token?: string, body?: unknown, extra: Record<string, string> = {}) => {
    const isForm = body instanceof FormData;
    const res = await api.request(`/api/v1${path}`, {
      method, headers: { ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), 'x-forwarded-for': `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, ...extra },
      ...(body ? { body: isForm ? body : JSON.stringify(body) } : {}),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json).slice(0, 300)}`);
    return json;
  };
  const login = tokenFor;
  const admin = await login('admin@franchisetitan.local');
  const sales = await login('sales@franchisetitan.local');
  const marketing = await login('marketing@franchisetitan.local');
  const [salesUser] = await q(`select id from users where email = 'sales@franchisetitan.local'`);
  // Sample minimum floor areas, only where Admin has not set one (Settings > Franchising documents).
  await q(`update brands set min_floor_area_sqm = case name when 'GoDo' then 4 when 'Kkopi' then 5 when 'Daily Dash' then 3 when 'La Pasta' then 8 end where min_floor_area_sqm is null`);
  const brand = async (name: string) => (await q(`select id from brands where name = $1`, [name]))[0].id;
  const place = async (city: string, barangay: string, street: string) => {
    const [c] = await q(`select c.code, c.province_code from psgc_cities c where c.name = $1 and c.selectable limit 1`, [city]);
    const [b] = await q(`select code from psgc_barangays where city_code = $1 and name ilike $2 limit 1`, [c.code, barangay]);
    return { province_code: c.province_code, city_code: c.code, barangay_code: b?.code ?? (await q(`select code from psgc_barangays where city_code = $1 order by name limit 1`, [c.code]))[0].code, street };
  };
  const lastCode = async (to: string, kind: string) => {
    const [m] = await q(`select body from outbound_emails where to_email = $1 and kind = $2 order by id desc limit 1`, [to, kind]);
    return m?.body as string;
  };

  // Where they live now: another city for each person, all over the country.
  const homes = await q(`select code, province_code from psgc_cities where selectable and name in ('Lipa City', 'Baguio City', 'Cebu City', 'Bacoor City', 'Davao City', 'Iloilo City', 'Dagupan City', 'Antipolo City', 'Marikina City', 'Legazpi City') order by name`);
  let person = 0;
  const home = () => { const c = homes[person % homes.length]; person += 1; return { province_code: c.province_code, city_code: c.code }; };
  // Form inquiries (Marketing's queue).
  const form = async (first: string, last: string, brandName: string | null, city: string | null, barangay: string, tag: string, mobile: string) => {
    const email = `${first}.${last}@example.com`.toLowerCase();
    await call('POST', '/public/inquiries', undefined, {
      first_name: first, last_name: last, email, mobile, viber: true, brand_id: brandName ? await brand(brandName) : null, residence: home(),
      no_location: !city, location: city ? await place(city, barangay, 'Near the public market') : null, budget_range: '₱500k – ₱1M',
      orientation_preference: 'office', message: 'Interested in a franchise near my home.', consent: true, source_tag: tag, origin,
    });
    return (await q(`select id from franchise_inquiries where email = $1`, [email]))[0].id as number;
  };
  await form('Ramon', 'Dizon', null, 'Calamba City', 'Real', 'Email', '09171230001');
  await form('Mika', 'Santos', 'Kkopi', null, '', 'Facebook', '09171230002');
  const joy = await form('Joy', 'Navarro', 'La Pasta', 'Santa Rosa City', 'Balibago', 'Viber', '09171230003');
  await call('POST', `/inquiries/${joy}/follow-ups`, marketing, { channel: 'viber', outcome: 'reached', notes: 'Interested; asked about the orientation schedule.', contacted_at: new Date(Date.now() - 86_400_000).toISOString() });
  const paolo = await form('Paolo', 'Reyes', 'Daily Dash', 'Imus City', 'Anabu', 'Facebook', '09171230004');
  await call('POST', `/inquiries/${paolo}/follow-ups`, marketing, { channel: 'call', outcome: 'not_interested', notes: 'Chose another franchise for now.', contacted_at: new Date(Date.now() - 3 * 3600_000).toISOString() });
  const ana = await form('Ana', 'Lim', 'Kkopi', 'Dasmariñas City', 'Salitran', 'Referral', '09171230005');
  await call('POST', `/inquiries/${ana}/follow-ups`, marketing, { channel: 'viber', outcome: 'reached', notes: 'Ready to attend the orientation; endorsing to Admin.', contacted_at: new Date(Date.now() - 2 * 86_400_000).toISOString() });
  await call('POST', `/inquiries/${ana}/endorse`, marketing, { flow: 'redesign' });

  await q(`update franchise_inquiries set email_confirmed_at = created_at where id = $1`, [ana]);

  // Applicants (names not used in demo/people.ts, so nobody appears twice), each walked to its stage through the API.
  const channels = ['Facebook', 'Viber', 'Referral', 'Walk-in', 'Email'];
  let next = 0;
  const applicant = async (first: string, last: string, brandName: string, city: string, barangay: string, mobile: string) => {
    const id = await form(first, last, brandName, city, barangay, channels[next++ % channels.length], mobile);
    await call('POST', `/inquiries/${id}/follow-ups`, marketing, { channel: 'call', outcome: 'reached', notes: 'Talked about the franchise packages.', contacted_at: new Date(Date.now() - 10 * 86_400_000).toISOString() });
    await call('POST', `/inquiries/${id}/endorse`, marketing, { flow: 'redesign' });
    await q(`update franchise_inquiries set email_confirmed_at = created_at where id = $1`, [id]);
    const made = await call('POST', `/inquiries/${id}/convert`, admin, { flow: 'redesign', assigned_sales_user_id: salesUser.id });
    return { id: Number(made.data.id), email: `${first}.${last}@example.com`.toLowerCase(), brandId: await brand(brandName), loc: await place(city, barangay, 'Ground floor near the main entrance') };
  };
  const session = async (a: { id: number }, type: string, hoursAgo: number) => (await q(
    `insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id, assigned_to_user_id, venue)
     values ($1, $2, $3, now() - ($4 || ' hours')::interval, now() - ($4 || ' hours')::interval + interval '2 hours', 'confirmed', $5, $5, 'Main Office (In-person)') returning id`,
    [a.id, type, type === 'orientation' ? 'Orientation/Tasting' : 'Crew training', String(hoursAgo), salesUser.id]))[0].id;
  const orientationDone = async (a: { id: number; brandId: number }) => {
    // Logged while it was fresh (Attended closes at the end of the next working day), then dated 3 days back.
    const act = await session(a, 'orientation', 1.5);
    await call('POST', `/activities/${act}/log`, sales, { attended: 'yes', selected_brand_id: a.brandId });
    await q(`update activity_schedules set starts_at = now() - interval '72 hours', ends_at = now() - interval '70 hours' where id = $1`, [act]);
    await call('POST', `/pipeline/applicants/${a.id}/submit`, sales);
    await call('POST', `/pipeline/applicants/${a.id}/review`, admin, { decision: 'approve' });
  };
  const site = async (a: { id: number; loc: any }, photos = 4) => {
    await call('PUT', `/pipeline/applicants/${a.id}/site`, sales, { location: a.loc, site_type: 'Mall kiosk', floor_area_sqm: 9 });
    for (const slot of ['front', 'traffic', 'inside', 'neighbours'].slice(0, photos)) {
      const f = new FormData(); f.set('file', new File([PHOTO], `${slot}.png`, { type: 'image/png' }));
      await call('POST', `/pipeline/applicants/${a.id}/site/photos/${slot}`, sales, f);
    }
  };
  const openLink = async (a: { id: number; email: string }) => {
    const link = await call('POST', `/pipeline/applicants/${a.id}/links`, sales, { origin });
    const token = String(link.data.url).split('/link/')[1];
    await call('POST', `/public/links/${token}/code`);
    const code = /code is (\d{6})/.exec(await lastCode(a.email, 'applicant_link_code'))![1];
    const s = (await call('POST', `/public/links/${token}/verify`, undefined, { code })).data.session;
    return { token, s };
  };
  const signLoi = async (a: { id: number; email: string }) => {
    const { token, s } = await openLink(a);
    await call('POST', `/public/links/${token}/document/loi/sign`, undefined, { agree: true, signature: SIGNATURE }, { 'x-link-session': s });
  };

  // Orientation: booked for tomorrow; another logged and waiting for Admin.
  const marco = await applicant('Marco', 'Medina', 'Daily Dash', 'Biñan City', 'Canlalay', '09171230011');
  await q(`insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, scheduled_by_user_id, assigned_to_user_id, venue)
    values ($1, 'orientation', 'Orientation/Tasting', date_trunc('day', now() + interval '1 day') + interval '2 hours', date_trunc('day', now() + interval '1 day') + interval '4 hours', 'confirmed', $2, $2, 'Main Office (In-person)')`, [marco.id, salesUser.id]);
  const paula = await applicant('Paula', 'Cortez', 'Daily Dash', 'Cabuyao City', 'Pulo', '09171230012');
  const pAct = await session(paula, 'orientation', 2.5);
  await call('POST', `/activities/${pAct}/log`, sales, { attended: 'yes', selected_brand_id: paula.brandId });
  await call('POST', `/pipeline/applicants/${paula.id}/submit`, sales);
  const wilma = await applicant('Wilma', 'Chan', 'GoDo', 'Calamba City', 'Real', '09171230013');
  await session(wilma, 'orientation', 200); // past the next working day: the Log overdue example

  // Admin opens every file of the stage under review (ID photo, site photos, paper LOI, signed documents).
  const openAll = async (a: { id: number }) => {
    const [row] = await q(`select site from applicants where id = $1`, [a.id]);
    const docs = [
      ...Object.values(row?.site?.photos ?? {}),
      ...(await q(`select document_id from applicant_ids where applicant_id = $1 and document_id is not null`, [a.id])).map((r: any) => r.document_id),
    ];
    for (const d of docs) await call('GET', `/applicants/${a.id}/documents/${d}/download`, admin).catch(() => null);
    for (const d of await q(`select id from signed_documents where applicant_id = $1`, [a.id])) await call('GET', `/pipeline/applicants/${a.id}/signed/${d.id}`, admin);
  };
  const SECTIONS = (a: { mobile: string; home: string }) => ({
    personal: { birthdate: '1990-06-02', civil_status: 'Married', nationality: 'Filipino', occupation: 'Store owner' },
    contact: { mobile: a.mobile, viber: true, home_address: a.home }, valid_id: {}, site: { confirmed: true },
    experience: { has_business: true, business: 'Sari-sari store', years: 6, franchised_before: false }, funds: { sources: ['Savings', 'Business income'] },
    ownership: { type: 'Sole proprietor' },
    references: { people: [{ name: 'Maria Santos', relation: 'Former employer', mobile: '09171112222' }, { name: 'Jose Reyes', relation: 'Business partner', mobile: '09173334444' }] },
    declaration: { agreed: true },
  });
  // Stage 3 on the Applicant link: the valid ID (typed passport, or the PhilSys QR) and the form sections.
  const fillApplication = async (a: { id: number; email: string }, mobile: string, home: string, { qr = null as any, keys = null as string[] | null, sign = true } = {}) => {
    const { token, s } = await openLink(a);
    const idForm = new FormData();
    if (qr) idForm.set('qr_text', JSON.stringify(qr));
    else {
      const [p] = await q(`select full_name from applicants where id = $1`, [a.id]);
      const [first, ...rest] = String(p.full_name).split(' ');
      idForm.set('id_type', 'Passport'); idForm.set('id_number', `P${String(a.id).padStart(7, '0')}A`);
      idForm.set('first_name', first); idForm.set('last_name', rest.join(' ')); idForm.set('birthdate', '1990-06-02');
    }
    idForm.set('file', new File([PHOTO], 'valid-id.png', { type: 'image/png' }));
    await call('POST', `/public/links/${token}/id`, undefined, idForm, { 'x-link-session': s });
    for (const [k, v] of Object.entries(SECTIONS({ mobile, home }))) {
      if (keys && !keys.includes(k)) continue;
      await call('PUT', `/public/links/${token}/application/${k}`, undefined, v, { 'x-link-session': s });
    }
    if (sign && !keys) await call('POST', `/public/links/${token}/application/sign`, undefined, { signature: SIGNATURE }, { 'x-link-session': s });
  };
  const applicationDone = async (a: { id: number; email: string }, mobile: string, home: string) => {
    await fillApplication(a, mobile, home);
    await call('POST', `/pipeline/applicants/${a.id}/submit`, sales);
    await openAll(a);
    await call('POST', `/pipeline/applicants/${a.id}/review`, admin, { decision: 'approve' });
  };

  // 3. Application: one with the link just sent; one half done (ID read from the PhilSys QR);
  //    one complete and waiting for Admin.
  const nina = await applicant('Nina', 'Valdez', 'La Pasta', 'Santa Rosa City', 'Balibago', '09171230023');
  await orientationDone(nina);
  await call('POST', `/pipeline/applicants/${nina.id}/links`, sales, { origin });
  const iris = await applicant('Iris', 'Bernabe', 'La Pasta', 'Santa Rosa City', 'Tagapo', '09171230031');
  await orientationDone(iris);
  await fillApplication(iris, '09171230031', 'Brgy. Tagapo, Santa Rosa City, Laguna', {
    qr: { bd: '1990-06-02', iss: 'national-id.gov.ph', n_f: 'IRIS', n_l: 'BERNABE', n_m: 'CRUZ', pcn: '4567890123456789', s: 'Female' },
    keys: ['personal', 'contact', 'valid_id', 'site', 'experience', 'funds'],
  });
  const xander = await applicant('Xander', 'Javier', 'Kkopi', 'Cabuyao City', 'Pulo', '09171230021');
  await orientationDone(xander);
  await fillApplication(xander, '09171230021', 'Brgy. Pulo, Cabuyao City, Laguna');
  await call('POST', `/pipeline/applicants/${xander.id}/submit`, sales);

  // 4. LOI & Site: one with the LOI link sent and 2 of 4 photos; one complete and waiting for Admin.
  const ramon = await applicant('Ramon', 'Aquino', 'Kkopi', 'Cabuyao City', 'Pulo', '09171230024');
  await orientationDone(ramon);
  await applicationDone(ramon, '09171230024', 'Brgy. Pulo, Cabuyao City, Laguna');
  await site(ramon, 2);
  await call('POST', `/pipeline/applicants/${ramon.id}/links`, sales, { origin });
  const zandro = await applicant('Zandro', 'Fermin', 'GoDo', 'Biñan City', 'Canlalay', '09171230022');
  await orientationDone(zandro);
  await applicationDone(zandro, '09171230022', 'Brgy. Canlalay, Biñan City, Laguna');
  await site(zandro);
  await signLoi(zandro);
  await call('POST', `/pipeline/applicants/${zandro.id}/submit`, sales);

  // 5. Agreement & Payment: the site approved, the agreement link sent (not signed yet).
  const liza = await applicant('Liza', 'Ramos', 'Daily Dash', 'Santa Rosa City', 'Tagapo', '09171230032');
  await orientationDone(liza);
  await applicationDone(liza, '09171230032', 'Brgy. Tagapo, Santa Rosa City, Laguna');
  await site(liza);
  await signLoi(liza);
  await call('POST', `/pipeline/applicants/${liza.id}/submit`, sales);
  await openAll(liza);
  await call('POST', `/pipeline/applicants/${liza.id}/review`, admin, { decision: 'approve', site_visited: 'yes', site_visited_on: new Date().toISOString().slice(0, 10) });
  await call('POST', `/pipeline/applicants/${liza.id}/links`, sales, { origin });

  return { inquiries: 5, applicants: 10 };
}
