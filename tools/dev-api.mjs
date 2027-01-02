// Runs the real API on real Postgres (PGlite, in memory) with a stand-in for Supabase Auth, on
// Supabase's local port and URL layout, so the frontend runs unchanged with no project or Docker.
// Data resets on restart. Development only: its tokens are unsigned.
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { randomUUID } from 'node:crypto';
import { createApp } from '../supabase/functions/api/app.ts';
import { createTestPg, pgliteDb } from '../tests/support/testDb.ts';
import { decodeToken, fakeAuth, linkSeedUsers, makeToken } from '../tests/support/fakeAuth.ts';
import { memoryFiles } from '../tests/support/harness.ts';

const PORT = 54321;
const password = process.env.DEV_SEED_PASSWORD || 'Password123!';

const pg = await createTestPg();
const db = pgliteDb(pg);
const auth = fakeAuth(db);
await linkSeedUsers(db, auth, password);
const localFiles = memoryFiles();
const api = createApp({ db, auth, files: localFiles, costingEnabled: false });

// npm run dev:api:demo: the supply workflow demo (local only; it refuses anything but this
// in-memory PGlite database). See supabase/seed/supplyDemo.ts and docs/defense-demo.md.
if (process.argv.includes('--supply-demo')) {
  const { seedSupplyDemo } = await import('../supabase/seed/supplyDemo.ts');
  const made = await seedSupplyDemo(pg, api, { local: true, password });
  console.log('Supply demo ready:', made);
}

// The whole system's sample data (skip with --empty): the Products catalogue, the branches and their
// supply, sales and forecasting history, the older-process applicants (supabase/seed/localFull.ts),
// then the redesigned flow's inquiries and applicants. Takes about two minutes; --quick skips the first part.
if (!process.argv.includes('--empty') && !process.argv.includes('--quick') && !process.argv.includes('--supply-demo')) {
  const { seedLocalFull } = await import('../supabase/seed/localFull.ts');
  console.log('Loading the full sample data (about two minutes)…');
  try { await seedLocalFull(pg, db, localFiles, () => linkSeedUsers(db, auth, password), (s) => console.log(`  ${s}`)); }
  catch (error) { console.error('Full sample data failed:', error.message); }
  // Supply requests with today's dates, one for each step (supabase/seed/demo/freshSupply.ts).
  const { freshSupply } = await import('../supabase/seed/demo/freshSupply.ts');
  try {
    const r = await db.tx((tx) => freshSupply(tx, localFiles));
    console.log(`Fresh supply requests: ${Object.keys(r.made).length} made, ${r.closed} old ones closed.${r.skipped.length ? ` Left: ${r.skipped.join('; ')}` : ''}`);
  } catch (error) { console.error('Fresh supply requests failed:', error.message); }
}
if (!process.argv.includes('--empty')) {
  const { seedRedesignDemo } = await import('../supabase/seed/redesignDemo.ts');
  const token = async (email) => {
    const res = await api.request('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    return (await res.json()).data.token;
  };
  try { console.log('Redesign sample data ready:', await seedRedesignDemo(db, api, { tokenFor: token })); }
  catch (error) { console.error('Redesign sample data failed:', error.message); }
  // Local only: a group session that ended a while ago, to try "Complete session"; and confirmed demo leads
  // except one, to try "Email not confirmed".
  const { confirmDemoEmails } = await import('../supabase/seed/demo/shiftSessions.ts');
  await confirmDemoEmails(db);
  await db.query(`update franchise_inquiries set email_confirmed_at = null where lead_name = 'Lawrence Ong'`);
  const people = [['Maricel Ocampo', '1'], ['Jerome Pascual', '2'], ['Lea Soriano', '3'], ['Noel Fajardo', '4'], ['Grace Tolentino', '5']];
  for (const [name, n] of people) {
    await db.query(`with s as (select id from users where email = 'sales@franchisetitan.local'), a as (
        insert into applicants (full_name, email, phone, status, stage, stage_entered_at, preferred_brand_id, application_date, applicant_code, assigned_sales_user_id)
        select $1, $2, $3, 'scheduled', 'orientation', now() - interval '2 days', (select id from brands order by id limit 1), current_date, $4, s.id from s returning id)
      insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, approval_status, scheduled_by_user_id, assigned_to_user_id, venue)
      select a.id, 'orientation', 'Orientation/Tasting', date_trunc('minute', now()) - interval '150 minutes', date_trunc('minute', now()) - interval '30 minutes', 'confirmed', 'immediate', s.id, s.id, 'Main Office (In-person)' from a, s`,
    [name, `${name.toLowerCase().replace(' ', '.')}@example.com`, `0917600000${n}`, `APL-LOCAL-${n}`]);
  }
  // Local only: an applicant who asked for another schedule, and one whose proof of payment waits for Admin.
  await db.query(`insert into schedule_notices (activity_schedule_id, applicant_id, kind, starts_at, ends_at, link_hash, request_state, requested_start_at, requested_end_at, request_message, requested_at, hold_expires_at)
    select s.id, s.applicant_id, 'scheduled', s.starts_at, s.ends_at, 'local-request', 'requested', s.starts_at + interval '4 hours', s.ends_at + interval '4 hours', 'I have work in the morning.', now(), now() + interval '2 days'
    from activity_schedules s join applicants a on a.id = s.applicant_id where a.full_name = 'Cristina Manalo' and s.status = 'confirmed' and s.starts_at > now() order by s.id desc limit 1`);
  await db.query(`update activity_schedules s set news_kind = 'request', news_at = now() from schedule_notices n where n.activity_schedule_id = s.id and n.link_hash = 'local-request'`);
  const [paid] = await db.query(`insert into applicants (full_name, email, phone, status, stage, stage_entered_at, preferred_brand_id, application_date, applicant_code, assigned_sales_user_id, created_at)
    values ('Danilo Arceo', 'danilo.arceo@example.com', '09176000006', 'scheduled', 'training', now() - interval '1 day', (select id from brands order by id limit 1), current_date - 24, 'APL-LOCAL-6', (select id from users where email = 'sales@franchisetitan.local'), now() - interval '24 days') returning id`);
  await db.query(`update applicants set milestones = coalesce(milestones, '{}'::jsonb) || '{"orientation_attended": true}'::jsonb where id = $1`, [paid.id]);
  await db.query(`insert into activity_schedules (applicant_id, activity_type, title, starts_at, ends_at, status, attended, scheduled_by_user_id, assigned_to_user_id, venue, completed_at, review_status, reviewed_at, reviewed_by_user_id)
    select $1, 'orientation', 'Orientation/Tasting', d.at, d.at + interval '2 hours', 'completed', true, u.id, u.id, 'Main Office (In-person)', d.at + interval '130 minutes', 'approved', d.at + interval '1 day', (select id from users where email = 'admin@franchisetitan.local')
    from users u, (select ((x.d - greatest(extract(isodow from x.d)::int - 5, 0)) + time '09:00') at time zone 'Asia/Manila' as at from (select (now() at time zone 'Asia/Manila')::date - 20 as d) x) d where u.email = 'sales@franchisetitan.local'`, [paid.id]);
  const proof = new FormData();
  proof.set('paid_on', new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)); proof.set('or_number', 'OR-000123');
  proof.set('file', new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')], 'official-receipt.png', { type: 'image/png' }));
  const sentProof = await api.request(`/api/v1/pipeline/applicants/${paid.id}/clearance`, { method: 'POST', headers: { authorization: `Bearer ${await token('sales@franchisetitan.local')}` }, body: proof });
  if (sentProof.status !== 200) console.error('Local payment clearance sample:', await sentProof.text());
  // The redefense data, as on live (npm run demo:ready): papers of the stages passed, people ready at every stage, a session on every working day.
  try {
    const ready = await import('../supabase/seed/demo/defenseReady.ts');
    const x = await ready.context(db, await ready.uploadReadyFiles(localFiles));
    const [filled, added, booked] = [await ready.fillPapers(x), await ready.addReadyPeople(x), await ready.bookDefenseDays(x)];
    await (await import('../supabase/seed/demo/shiftSessions.ts')).setDemoStageDays(db);
    console.log(`Redefense data ready: papers of ${filled.length} applicants, ${added.length} new applicants, ${booked.length} sessions booked.`);
  } catch (error) { console.error('Redefense data failed:', error.message); }
  const { fillResidences } = await import('../supabase/seed/demo/residences.ts');
  console.log(`Current residence filled for ${(await fillResidences(db)).length} sample record(s).`);
}

// The in-memory database never gathers statistics on its own, and the forecast pages took ten times longer without them.
await pg.exec('analyze');

const root = new Hono();
root.use('/auth/*', cors({ origin: '*', allowHeaders: ['authorization', 'content-type', 'apikey', 'x-client-info', 'x-supabase-api-version'] }));

// The few GoTrue endpoints supabase-js calls.
root.get('/auth/v1/user', (c) => {
  const claims = decodeToken((c.req.header('authorization') ?? '').slice(7));
  if (!claims) return c.json({ message: 'invalid token' }, 401);
  return c.json({ id: claims.sub, email: claims.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
});
root.post('/auth/v1/token', async (c) => {
  const body = await c.req.json();
  const sessionId = String(body.refresh_token ?? '').replace(/^refresh-/, '');
  const [session] = await db.query(`select s.user_id, u.email from auth.sessions s join auth.users u on u.id = s.user_id where s.id::text = $1`, [sessionId]);
  if (!session) return c.json({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 400);
  const { token, exp } = makeToken(session.user_id, session.email, sessionId);
  return c.json({
    access_token: token, refresh_token: `refresh-${sessionId}`, token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id: session.user_id, email: session.email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  });
});
root.post('/auth/v1/logout', () => new Response(null, { status: 204 }));

root.all('/functions/v1/api/*', (c) => {
  const url = new URL(c.req.url);
  url.pathname = url.pathname.replace('/functions/v1/api', '/api');
  return api.fetch(new Request(url, c.req.raw));
});

serve({ fetch: root.fetch, hostname: '127.0.0.1', port: PORT }, () => {
  console.log(`Local API on http://127.0.0.1:${PORT} (in-memory Postgres; session ${randomUUID().slice(0, 8)})`);
});
