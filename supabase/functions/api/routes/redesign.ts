// Staff side of the redesigned flow (Inquiry -> Active Franchisee): the applicant list with queues,
// the full record, the stage pages (site, paper LOI, Applicant link), one submit and one review per
// stage, branch account & activation, and the Admin settings for documents and rules.
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../lib/env.ts';
import type { Db, Row } from '../lib/db.ts';
import { abort, fail, ok, routeId } from '../lib/http.ts';
import { readInput } from '../lib/validate.ts';
import { requireFound, role, roleName } from '../lib/middleware.ts';
import { sniffFileType } from '../lib/files.ts';
import { audit } from '../services/users.ts';
import { notifyAssignedSales } from '../services/accountability.ts';
import { assertAssignedSales } from '../services/accountability.ts';
import { notifyRoles } from '../services/notifications.ts';
import { OWN_NEWS, RECENT } from '../services/schedule/news.ts';
import { newsOf as recordNewsOf, noteRecord } from '../services/recordNews.ts';
import { APPLICANT_MODEL } from '../services/applicantModel.ts';
import { followUpSettings } from '../services/followUp.ts';
import { readLocation, formatLocation, branchNameFromSite } from '../services/psgc.ts';
import { inviteAccount, inviteDelivery } from '../services/accounts.ts';
import {
  checklist, enterStage, assertNotInReview, isLateLog, latestActivity, latestSigned, loiOutdated, preload, REVIEWED_STAGES, sessionActions, sessionStatus, reviewStage, SITE_PHOTOS, SITE_TYPES, siteState, STAGE_INFO, STAGES,
  stageOf, submissionOf, submitStage, reviewList, waitingOn, type Preload, type Stage,
} from '../services/redesign/stages.ts';
import { logEvent } from '../services/applicantStage.ts';
import { CLEARANCE_STAGES, clearanceOf, clearanceProofs, decideClearance, saveClearance } from '../services/redesign/clearance.ts';
import { checkSignature, KIND_LABEL, preview, storeSigned } from '../services/redesign/documents.ts';
import { maskEmail, newToken, sendEmail } from '../services/redesign/mailer.ts';
import { supplyNeedsAction } from './supply.ts';

export const redesignRoutes = new Hono<AppEnv>();
const staff = role('admin', 'sales');
const admin = role('admin');
const PHOTO_MAX = 5 * 1024 * 1024;

const loadApplicant = async (c: Context<AppEnv>): Promise<Row> => {
  const a = requireFound((await c.get('deps').db.query(`select * from applicants where id = $1`, [routeId(c, 'applicant')]))[0], 'Applicant not found.');
  if (roleName(c) === 'sales' && Number(a.assigned_sales_user_id) !== Number(c.get('user').id)) abort(403, 'Only the assigned Sales user and Admin can open this applicant.');
  return a;
};
const editable = (a: Row) => {
  if (a.archived_at || a.status === 'rejected') fail('applicant', 'This applicant is closed.');
};
const daysSince = (d: unknown) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d as string).getTime()) / 86_400_000)) : 0);

/** Many applicants at once: everything their rows need is loaded first in a handful of queries. */
export async function summaries(db: Db, rows: Row[], thresholds: Row): Promise<Row[]> {
  if (!rows.length) return [];
  const pre = await preload(db, rows);
  return Promise.all(rows.map((a) => summary(db, a, thresholds, pre)));
}

/** The row shown in the list and the side panel. Overdue and Stalled count the days in the current
 * stage; a contact logged in that stage starts the count again (services/followUp.ts, same clock). */
async function summary(db: Db, a: Row, thresholds: Row, pre?: Preload): Promise<Row> {
  const stage = stageOf(a);
  const items = await checklist(db, a, stage, pre);
  const wait = await waitingOn(db, a, items, pre);
  const contact = pre ? pre.contact.get(Number(a.id)) : (await db.query(`select max(contacted_at) as at from follow_ups where followable_type = 'applicant' and followable_id = $1`, [a.id]))[0]?.at;
  const entered = a.stage_entered_at ?? a.created_at;
  const idle = Math.min(daysSince(entered), contact ? daysSince(contact) : Infinity);
  const flag = stage === 'active' || a.archived_at ? null
    : idle >= thresholds.stalled_days ? 'Stalled' : idle >= thresholds.overdue_days ? 'Overdue' : null;
  const sub = REVIEWED_STAGES.includes(stage) ? await submissionOf(db, a.id, stage, pre) : null;
  return {
    id: a.id, code: a.applicant_code, name: a.full_name, email: a.email, phone: a.phone, brand: a.brand_name ?? null, brand_id: a.preferred_brand_id,
    sales: a.sales_name ?? null, sales_id: a.assigned_sales_user_id, stage, stage_label: STAGE_INFO[stage].label, stage_short: STAGE_INFO[stage].short,
    stage_number: STAGE_INFO[stage].number, stage_index: STAGES.indexOf(stage), days_in_stage: daysSince(entered), days_as_applicant: daysSince(a.created_at),
    waiting_on: wait.who, next_action: wait.next, flag, idle_days: idle, submission: sub ? { state: sub.state, remarks: sub.remarks } : null,
    checklist: items, closed: Boolean(a.archived_at) || a.status === 'rejected',
  };
}

export const LIST_SQL = `select a.*, (select name from brands b where b.id = a.preferred_brand_id) as brand_name,
  (select full_name from users u where u.id = a.assigned_sales_user_id) as sales_name from applicants a`;

redesignRoutes.get('/pipeline/applicants', staff, async (c) => {
  const { db } = c.get('deps');
  const q = c.req.query();
  const where: string[] = ['a.archived_at is null', `a.status <> 'rejected'`];
  const params: unknown[] = [];
  if (roleName(c) === 'sales') { params.push(c.get('user').id); where.push(`a.assigned_sales_user_id = $${params.length}`); }
  if (q.brand) { params.push(Number(q.brand)); where.push(`a.preferred_brand_id = $${params.length}`); }
  if (q.sales) { params.push(Number(q.sales)); where.push(`a.assigned_sales_user_id = $${params.length}`); }
  if (q.q) { params.push(`%${String(q.q).trim()}%`); where.push(`(a.full_name ilike $${params.length} or a.applicant_code ilike $${params.length} or a.email ilike $${params.length} or a.phone ilike $${params.length})`); }
  const rows = await db.query(`${LIST_SQL} where ${where.join(' and ')} order by a.stage_entered_at asc nulls last, a.id`, params);
  const thresholds = await followUpSettings(db);
  const news = await recordNewsOf(db, c.get('user').id, 'applicant');
  const all = (await summaries(db, rows, thresholds)).map((r) => ({ ...r, news: news.get(Number(r.id)) ?? null }) as Row);
  // Active franchisees live in the Franchisees view; "All" is everyone still in the pipeline.
  const counts: Row = { all: all.filter((r) => r.stage !== 'active').length };
  for (const s of STAGES) counts[s] = all.filter((r) => r.stage === s).length;
  const me = roleName(c) === 'admin' ? 'Admin' : 'Sales';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const [sessions] = await db.query(
    `select count(*)::int as n, string_agg(distinct case when activity_type = 'orientation' then 'Orientation' else 'Training' end || ' ' || to_char(starts_at at time zone 'Asia/Manila', 'HH12:MI AM'), ' · ') as list
     from activity_schedules where (starts_at at time zone 'Asia/Manila')::date = $1::date and status in ('pending', 'confirmed') ${roleName(c) === 'sales' ? 'and assigned_to_user_id = $2' : ''}`,
    roleName(c) === 'sales' ? [today, c.get('user').id] : [today],
  );
  // The line on the "Sessions today" card: how many sessions each of the last 14 days had, today last.
  const sessionDays = await db.query(
    `select d::date::text as day, count(s.id)::int as n from generate_series($1::date - 13, $1::date, interval '1 day') d
     left join activity_schedules s on (s.starts_at at time zone 'Asia/Manila')::date = d::date and s.status <> 'cancelled' ${roleName(c) === 'sales' ? 'and s.assigned_to_user_id = $2' : ''}
     group by d order by d`,
    roleName(c) === 'sales' ? [today, c.get('user').id] : [today],
  );
  // `everything=1` (Applicant monitoring): every row, so the page switches its stage tabs by itself.
  let list = all;
  if (!q.everything) list = q.stage && q.stage !== 'all' ? list.filter((r) => r.stage === q.stage) : list.filter((r) => r.stage !== 'active');
  if (q.waiting) list = list.filter((r) => (r.waiting_on ?? '').toLowerCase() === String(q.waiting).toLowerCase());
  if (q.flag) list = list.filter((r) => (r.flag ?? '').toLowerCase() === String(q.flag).toLowerCase());
  if (q.queue === 'me') list = list.filter((r) => r.waiting_on === me);
  return ok(c, {
    rows: list, counts,
    queues: {
      waiting_on_me: all.filter((r) => r.waiting_on === me).length, me,
      overdue: all.filter((r) => r.flag === 'Overdue').length, stalled: all.filter((r) => r.flag === 'Stalled').length,
      sessions_today: sessions?.n ?? 0, sessions_list: sessions?.list ?? '', sessions_days: sessionDays.map((d) => Number(d.n)),
    },
    thresholds, stages: STAGES.map((s) => ({ key: s, ...STAGE_INFO[s] })),
  });
});

const describeLocked: Record<string, string[]> = {
  orientation: ['Orientation & Tasting booked in Scheduling', 'Attendance and chosen brand logged by Sales'],
  application: ['Application form filled in and e-signed by the applicant', 'One valid ID (PhilSys QR read automatically)'],
  loi_site: ['Signed Letter of Intent (e-sign link or paper copy)', 'Proposed site: PSGC address, type, floor area, 4 photos'],
  payment: ['Franchise agreement e-signed by the applicant, then signed for Franchise Titan'],
  training: ['Crew training booked, attended and logged'],
  activation: ['Payment clearance confirmed by Admin', 'Branch created from the approved site', 'Franchisee invite accepted'],
};

redesignRoutes.get('/pipeline/applicants/:applicant', staff, async (c) => {
  const { db } = c.get('deps');
  const base = await loadApplicant(c);
  const [a] = await db.query(`${LIST_SQL} where a.id = $1`, [base.id]);
  const thresholds = await followUpSettings(db);
  const sum = await summary(db, a, thresholds);
  const current = stageOf(a);
  const stages = [];
  for (const s of STAGES.filter((x) => x !== 'active')) {
    const idx = STAGES.indexOf(s);
    const sub = await submissionOf(db, a.id, s);
    // Done: passed (an earlier stage) or approved: a later stage approved under the earlier order
    // (LOI & Site before Application) also shows as done.
    const state = s === current ? 'current' : idx < STAGES.indexOf(current) || sub?.state === 'approved' ? 'done' : 'locked';
    stages.push({
      key: s, ...STAGE_INFO[s], state, submission: sub,
      items: state === 'locked' ? describeLocked[s].map((label) => ({ label, done: false, detail: '' })) : await checklist(db, a, s),
      ...((s === 'orientation' || s === 'training') && state === 'current' ? { session: sessionActions(await latestActivity(db, a.id, s)) } : {}),
    });
  }
  const signed = await db.query(
    `select id, kind, version, signer_name, signed_at, method, reference, otp_contact, signer_device, document_id, (select k.signed_at from agreement_countersigns k where k.signed_document_id = d.id) as countersigned_at,
       (exists (select 1 from signed_document_views v where v.signed_document_id = d.id and v.user_id = $2)
         or exists (select 1 from activity_document_views w where w.document_id = d.document_id and w.user_id = $2)) as opened_by_me -- a paper copy is opened as a file
     from signed_documents d where applicant_id = $1 order by kind, version desc`, [a.id, c.get('user').id],
  );
  const site = await siteState(db, a);
  const photoIds = site.photos.map((p) => Number(p.id));
  const seen = photoIds.length ? await db.query(`select document_id from activity_document_views where user_id = $1 and document_id = any($2::bigint[])`, [c.get('user').id, `{${photoIds.join(',')}}`]) : [];
  const links = await db.query(`select id, stage, email, expires_at, opened_at, revoked_at, created_at, otp_sent_at from applicant_links where applicant_id = $1 order by id desc limit 6`, [a.id]);
  const [form] = await db.query(`select data, submitted_at, updated_at from application_forms where applicant_id = $1`, [a.id]);
  const [validId] = await db.query(`select id_type, id_number, last_name, first_name, middle_name, birthdate, sex, source, name_matches, document_id from applicant_ids where applicant_id = $1`, [a.id]);
  const followUps = await db.query(
    `select f.id, f.contacted_at, f.channel, f.outcome, f.notes, (select full_name from users u where u.id = f.user_id) as by
     from follow_ups f where followable_type = 'applicant' and followable_id = $1 order by contacted_at desc limit 20`, [a.id],
  );
  const history = await db.query(
    `select h.id, h.event, h.from_stage, h.to_stage, h.remarks, coalesce(h.changed_at, h.created_at) as at, (select full_name from users u where u.id = h.changed_by_user_id) as by
     from applicant_stage_histories h where applicant_id = $1 order by coalesce(h.changed_at, h.created_at) desc, h.id desc limit 60`, [a.id],
  );
  const [inquiry] = a.inquiry_id ? await db.query(
    `select i.id, i.lead_code, i.source, i.source_tag, i.submitted_via, i.budget_range, i.inquiry_date, i.created_at, i.status, i.preferred_location, i.no_preferred_location,
       i.orientation_preference, i.message, i.email_confirmed_at, i.consent_at, (select name from brands b where b.id = i.preferred_brand_id) as brand,
       (select full_name from users u where u.id = i.encoded_by_user_id) as encoded_by, (select full_name from users u where u.id = i.endorsed_to_user_id) as endorsed_to
     from franchise_inquiries i where i.id = $1`, [a.inquiry_id]) : [];
  const inquiryContacts = inquiry ? await db.query(
    `select f.id, f.contacted_at, f.channel, f.outcome, f.notes, (select full_name from users u where u.id = f.user_id) as by
     from follow_ups f where followable_type = 'inquiry' and followable_id = $1 order by contacted_at`, [inquiry.id]) : [];
  const [franchisee] = await db.query(`select id, invite_sent_at, invite_accepted_at from franchisees where applicant_id = $1 limit 1`, [a.id]);
  const [branch] = await db.query(`select id, name, address, branch_code from franchise_locations where applicant_id = $1 order by id limit 1`, [a.id]);
  const files = REVIEWED_STAGES.includes(current) ? await reviewList(db, a, current, Number(c.get('user').id)) : [];
  return ok(c, {
    ...sum,
    applicant: {
      id: a.id, code: a.applicant_code, full_name: a.full_name, email: a.email, phone: a.phone, residence: formatLocation(a.residence_location),
      preferred: formatLocation(a.preferred_location), brand: a.brand_name, brand_locked: Boolean(a.brand_locked_at), created_at: a.created_at,
      site_visited: a.site_visited, site_visited_on: a.site_visited_on,
    },
    inquiry: inquiry ? { ...inquiry, preferred_text: inquiry.no_preferred_location ? 'No location yet' : formatLocation(inquiry.preferred_location), contacts: inquiryContacts } : null, stages, signed,
    site: { ...(a.site ?? {}), photo_ids: a.site?.photos ?? {}, text: site.text, complete: site.complete, missing: site.missing, min_area: site.min, slots: SITE_PHOTOS, types: SITE_TYPES,
      photos: site.photos.map((p) => ({ ...p, opened_by_me: seen.some((s) => Number(s.document_id) === Number(p.id)) })),
      nearby: await nearbyBranches(db, a), same_site: await sameSite(db, a) },
    clearance: CLEARANCE_STAGES.includes(current) || current === 'active' ? await clearanceView(c, a) : null, loi_outdated: loiOutdated(a), missed_sessions: await missedSessions(db, a.id),
    links, application: form ? { data: form.data, submitted_at: form.submitted_at, updated_at: form.updated_at } : null, valid_id: validId ?? null,
    follow_ups: followUps, history, franchisee: franchisee ?? null, branch: branch ?? null,
    branch_preview: { name: branchNameFromSite(a.brand_name, a.site?.location), address: site.text },
    review: { files, unopened: roleName(c) === 'admin' ? files.filter((f) => !f.opened).length : null },
  });
});

/** Sessions logged Did Not Attend, per activity: two or more is a pattern worth a talk. */
const missedSessions = async (db: Db, applicantId: number): Promise<Row> => Object.fromEntries((await db.query(
  `select activity_type, count(*)::int as n from activity_schedules where applicant_id = $1 and status = 'no_show' group by activity_type`, [applicantId])).map((r) => [r.activity_type, r.n]));

async function clearanceView(c: Context<AppEnv>, a: Row): Promise<Row> {
  const { db } = c.get('deps');
  const state = await clearanceOf(db, a.id);
  const proofs = await clearanceProofs(db, a.id);
  const seen = proofs.length ? await db.query(`select document_id from activity_document_views where user_id = $1 and document_id = any($2::bigint[])`, [c.get('user').id, `{${proofs.map((p) => p.id).join(',')}}`]) : [];
  return { ...state, files: proofs.map((p) => ({ ...p, opened_by_me: seen.some((s) => Number(s.document_id) === Number(p.id)) })) };
}

const plainText = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();
/** Other open applicants (any brand) and branches at the same address: same barangay, same street text. */
async function sameSite(db: Db, a: Row): Promise<Row[]> {
  const loc = a.site?.location;
  const street = plainText(loc?.street);
  if (!loc?.city_code || !loc?.barangay || !street) return [];
  const here = (l: Row | null) => plainText(l?.barangay) === plainText(loc.barangay) && plainText(l?.street) === street;
  const others = await db.query(
    `select a.applicant_code as code, a.site -> 'location' as location, (select name from brands b where b.id = a.preferred_brand_id) as brand from applicants a
     where a.id <> $1 and a.archived_at is null and a.status <> 'rejected' and coalesce(a.stage, '') <> 'active' and a.site -> 'location' ->> 'city_code' = $2`, [a.id, loc.city_code]);
  const branches = await db.query(
    `select l.name, l.location, (select name from brands b where b.id = l.brand_id) as brand from franchise_locations l
     where l.archived_at is null and l.is_active and coalesce(l.applicant_id, 0) <> $1 and l.location ->> 'city_code' = $2`, [a.id, loc.city_code]);
  return [...others.filter((r) => here(r.location)).map((r) => ({ kind: 'applicant', name: r.code, brand: r.brand })), ...branches.filter((r) => here(r.location)).map((r) => ({ kind: 'branch', name: r.name, brand: r.brand }))];
}

/** Same-brand branches in the site's barangay and city (from the PSGC codes, not by distance). */
async function nearbyBranches(db: Db, a: Row): Promise<Row | null> {
  const loc = a.site?.location;
  if (!loc?.city_code || !a.preferred_brand_id) return null;
  const rows = await db.query(
    `select l.name, l.location from franchise_locations l where l.brand_id = $1 and l.archived_at is null and l.is_active and coalesce(l.applicant_id, 0) <> $2
       and (l.location ->> 'city_code' = $3 or l.city = $4)`,
    [a.preferred_brand_id, a.id, loc.city_code, loc.city],
  );
  const inBarangay = rows.filter((r) => loc.barangay && r.location?.barangay && String(r.location.barangay).toLowerCase() === String(loc.barangay).toLowerCase());
  return { city: rows.length, barangay: inBarangay.length, names: rows.map((r) => r.name).slice(0, 5), city_name: loc.city, barangay_name: loc.barangay };
}

// ---- Stage 3: the site and the paper LOI ----
redesignRoutes.put('/pipeline/applicants/:applicant/site', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  await assertAssignedSales(c, a);
  if (stageOf(a) !== 'loi_site') fail('stage', 'The site is filled in at the LOI & Site stage.');
  const sub = await submissionOf(db, a.id, 'loi_site');
  if (sub?.state === 'submitted') fail('stage', 'This stage is waiting for Admin review; it cannot be changed now.');
  const input = await readInput(c);
  const site: Row = { ...(a.site ?? {}) };
  if (input.location !== undefined) site.location = await readLocation(db, input.location, 'location', { full: true });
  if (input.site_type !== undefined) {
    if (!SITE_TYPES.includes(String(input.site_type))) fail('site_type', 'Choose the site type.');
    site.site_type = String(input.site_type);
  }
  if (input.floor_area_sqm !== undefined) {
    const area = Number(input.floor_area_sqm);
    if (!(area > 0 && area < 10000)) fail('floor_area_sqm', 'Enter the floor area in square meters.');
    site.floor_area_sqm = Math.round(area * 100) / 100;
  }
  if (input.notes !== undefined) site.notes = String(input.notes ?? '').slice(0, 1000);
  await db.query(`update applicants set site = $2 where id = $1`, [a.id, JSON.stringify(site)]);
  return ok(c, site, 'Saved.');
});

async function storeUpload(c: Context<AppEnv>, db: Db, a: Row, file: unknown, type: string, allowPdf: boolean, ownerUserId?: number | null): Promise<Row> {
  if (!(file instanceof File)) fail('file', 'Choose a file.');
  const f = file as File;
  if (f.size > PHOTO_MAX) fail('file', 'The file is larger than 5 MB.');
  const kind = await sniffFileType(f);
  if (!kind || (!allowPdf && kind === 'application/pdf')) fail('file', allowPdf ? 'Only PDF, JPG or PNG files are accepted.' : 'Only JPG or PNG photos are accepted.');
  const extension = kind === 'application/pdf' ? 'pdf' : kind === 'image/png' ? 'png' : 'jpg';
  const stored = `${crypto.randomUUID()}.${extension}`;
  const path = `applicants/${a.id}/${type}/${stored}`;
  await c.get('deps').files.put('private', path, new Uint8Array(await f.arrayBuffer()), kind);
  const [row] = await db.query(
    `insert into documents (documentable_type, documentable_id, type, original_name, stored_name, disk, path, mime_type, size_bytes, uploaded_by_user_id)
     values ($1, $2, $3, $4, $5, 'private', $6, $7, $8, $9) returning *`,
    [APPLICANT_MODEL, a.id, type, f.name.slice(0, 200) || stored, stored, path, kind, f.size, ownerUserId ?? c.get('user')?.id ?? a.assigned_sales_user_id],
  );
  return row;
}
export { storeUpload };

redesignRoutes.post('/pipeline/applicants/:applicant/site/photos/:slot', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  await assertAssignedSales(c, a);
  if (stageOf(a) !== 'loi_site') fail('stage', 'Site photos are added at the LOI & Site stage.');
  const slot = c.req.param('slot');
  if (!SITE_PHOTOS.some((p) => p.key === slot)) fail('slot', 'Unknown photo slot.');
  await assertNotInReview(db, a, 'loi_site');
  const input = await readInput(c);
  const doc = await storeUpload(c, db, a, input.file, 'site_photo', false);
  const site: Row = { ...(a.site ?? {}), photos: { ...(a.site?.photos ?? {}), [slot]: doc.id } };
  await db.query(`update applicants set site = $2 where id = $1`, [a.id, JSON.stringify(site)]);
  return ok(c, { slot, document: { id: doc.id, original_name: doc.original_name, size_bytes: doc.size_bytes } }, 'Photo added.');
});

redesignRoutes.post('/pipeline/applicants/:applicant/loi/paper', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  await assertAssignedSales(c, a);
  if (stageOf(a) !== 'loi_site') fail('stage', 'The LOI is added at the LOI & Site stage.');
  await assertNotInReview(db, a, 'loi_site');
  const address = formatLocation(a.site?.location);
  if (!address) fail('location', 'Fill in the proposed site first: the LOI names it.');
  const input = await readInput(c);
  const doc = await storeUpload(c, db, a, input.file, 'loi_paper', true);
  const signed = await storeSigned(db, a, 'loi', '', { method: 'paper', document_id: doc.id, signer_name: a.full_name, reference: `LOI-${a.applicant_code ?? a.id}-paper` });
  await db.query(`update applicants set site = coalesce(site, '{}'::jsonb) || $2::jsonb where id = $1`, [a.id, JSON.stringify({ loi_address: address })]);
  await audit(c, db, 'applicant.loi_paper_uploaded', { type: APPLICANT_MODEL, id: a.id }, null, { signed_document_id: signed.id, document_id: doc.id });
  return ok(c, signed, 'Signed LOI uploaded.');
});

// ---- Applicant link (no account; opened with an emailed code) ----
redesignRoutes.post('/pipeline/applicants/:applicant/links', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  await assertAssignedSales(c, a);
  const body = await readInput(c);
  const current = stageOf(a);
  // `kind: clearance`: the applicant sends the proof of payment; possible from the signed agreement until the branch account.
  const stage = (body.kind === 'clearance' ? 'clearance' : current) as 'application' | 'loi_site' | 'payment' | 'clearance';
  let returned: string | null = null;
  if (stage === 'clearance') {
    if (!CLEARANCE_STAGES.includes(current) || (current === 'payment' && !(await latestSigned(db, a.id, 'agreement')))) fail('stage', 'The proof of payment is asked for after the franchise agreement is signed.');
    const pay = await clearanceOf(db, a.id);
    if (pay.done || pay.state === 'submitted') fail('stage', 'The payment clearance is already submitted.');
  } else {
    if (!['application', 'loi_site', 'payment'].includes(stage)) fail('stage', 'Applicant links are for the Application, LOI & Site, and Franchise Agreement stages.');
    await assertNotInReview(db, a, stage);
    const sub = await submissionOf(db, a.id, stage);
    returned = sub?.state === 'returned' ? sub.remarks : null;
    if (stage === 'payment' && !returned && (await latestSigned(db, a.id, 'agreement'))) fail('stage', 'The franchise agreement is already signed.');
    if (stage === 'loi_site' && !formatLocation(a.site?.location)) fail('location', 'Fill in the proposed site first: the LOI names it.');
  }
  if (!a.email) fail('email', 'The applicant has no email. Add it to the applicant first.');
  const [settings] = await db.query(`select link_expiry_days from pipeline_settings where id = 1`);
  const days = Number(settings?.link_expiry_days ?? 7);
  await db.query(`update applicant_links set revoked_at = now() where applicant_id = $1 and stage = $2 and revoked_at is null`, [a.id, stage]);
  const { token, hash } = await newToken();
  const expires = new Date(Date.now() + days * 86_400_000);
  await db.query(`insert into applicant_links (applicant_id, stage, link_hash, email, expires_at, created_by_user_id) values ($1, $2, $3, $4, $5, $6)`,
    [a.id, stage, hash, a.email, expires, c.get('user').id]);
  const origin = String(body.origin ?? c.req.header('origin') ?? '').replace(/\/+$/, '');
  const url = `${origin}/link/${token}`;
  const what = { loi_site: 'sign your Letter of Intent', application: 'fill in your application form and add your valid ID', payment: 'sign your franchise agreement', clearance: 'send your proof of payment' }[stage];
  await sendEmail(db, {
    to: a.email, kind: 'applicant_link', related_type: 'applicant', related_id: a.id,
    subject: `Franchise Titan: ${{ loi_site: 'sign your Letter of Intent', application: 'your application form', payment: 'sign your franchise agreement', clearance: 'send your proof of payment' }[stage]}`,
    body: `Hi ${a.full_name},\n\nPlease open this private link to ${what}:\n${url}\n${returned ? `\nPlease correct this first: ${returned}\n` : ''}\nWhen you open it we email you a 6-digit code. The link expires on ${expires.toDateString()}.\nNo account or password is needed.\n\nFranchise Titan`,
  });
  await audit(c, db, 'applicant.link_sent', { type: APPLICANT_MODEL, id: a.id }, null, { stage, email: a.email, expires_at: expires.toISOString() });
  return ok(c, { url, expires_at: expires, email: maskEmail(a.email) }, `Link emailed to ${a.email}. You can also send it by Viber.`);
});

// ---- Signed documents: whole document + signature record; opening it counts for the review ----
redesignRoutes.get('/pipeline/applicants/:applicant/signed/:signed', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  const [d] = await db.query(`select * from signed_documents where id = $1 and applicant_id = $2`, [routeId(c, 'signed'), a.id]);
  if (!d) abort(404, 'Signed document not found.');
  if (roleName(c) === 'admin') {
    await db.query(`insert into signed_document_views (signed_document_id, user_id) values ($1, $2) on conflict do nothing`, [d.id, c.get('user').id]);
  }
  const [countersign] = await db.query(`select signer_name, signature_png, signed_at from agreement_countersigns where signed_document_id = $1`, [d.id]);
  return ok(c, { ...d, countersign: countersign ?? null, title: KIND_LABEL[d.kind], applicant_name: a.full_name, applicant_code: a.applicant_code });
});

/** Admin signs the applicant's signed agreement for Franchise Titan; needed before stage 5 is approved. */
redesignRoutes.post('/pipeline/applicants/:applicant/countersign', admin, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  if (stageOf(a) !== 'payment') fail('stage', 'The agreement is signed at the Franchise Agreement stage.');
  const agreement = await latestSigned(db, a.id, 'agreement');
  if (!agreement || agreement.method !== 'esign') fail('stage', 'The applicant has not signed the agreement yet.');
  const png = checkSignature((await readInput(c)).signature);
  const user = c.get('user');
  const [row] = await db.query(`insert into agreement_countersigns (signed_document_id, user_id, signer_name, signature_png) values ($1, $2, $3, $4) on conflict do nothing returning signed_at`, [agreement!.id, user.id, user.full_name, png]);
  if (!row) fail('countersign', 'This agreement is already signed for Franchise Titan.');
  await db.query(`insert into signed_document_views (signed_document_id, user_id) values ($1, $2) on conflict do nothing`, [agreement!.id, user.id]);
  await logEvent(db, a, 'agreement_countersigned', user.id, {}, null);
  if (Number(a.assigned_sales_user_id) !== Number(user.id)) await noteRecord(db, [a.assigned_sales_user_id], 'applicant', a.id, 'Agreement signed for Franchise Titan');
  await audit(c, db, 'applicant.agreement_countersigned', { type: APPLICANT_MODEL, id: a.id }, null, { signed_document_id: agreement!.id });
  return ok(c, row, 'Signed for Franchise Titan.');
});

// ---- Payment clearance: one record, Sales submits, Admin confirms ----
redesignRoutes.post('/pipeline/applicants/:applicant/clearance', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  await assertAssignedSales(c, a);
  const stage = stageOf(a);
  if (stage === 'payment' && !(await latestSigned(db, a.id, 'agreement'))) fail('stage', 'The payment clearance is recorded after the franchise agreement is signed.');
  await saveClearance(db, a, stage, await readInput(c), (file) => storeUpload(c, db, a, file, 'payment_clearance', true), c.get('user'));
  await notifyRoles(db, ['admin'], 'clearance_submitted', 'Payment clearance to confirm', `${a.full_name} (${a.applicant_code}) is reported as fully paid. Open the proof and confirm it.`, { applicant_id: a.id }, c.get('user'));
  return ok(c, await clearanceView(c, a), 'Submitted. Admin confirms it once.');
});
for (const decision of ['confirm', 'return'] as const) {
  redesignRoutes.post(`/pipeline/applicants/:applicant/clearance/${decision}`, admin, async (c) => {
    const { db } = c.get('deps');
    const a = await loadApplicant(c);
    editable(a);
    const reason = String((await readInput(c)).reason ?? '').trim();
    await db.tx((tx) => decideClearance(tx, a, c.get('user'), decision, reason));
    await notifyAssignedSales(db, a, `clearance_${decision}`, decision === 'confirm' ? 'Payment clearance confirmed' : 'Payment clearance returned', `${a.full_name}: ${decision === 'confirm' ? 'fully paid.' : reason}`, {}, c.get('user'));
    await audit(c, db, `applicant.clearance_${decision}`, { type: APPLICANT_MODEL, id: a.id }, null, { reason: reason || null });
    return ok(c, await clearanceView(c, a), decision === 'confirm' ? 'Confirmed: fully paid.' : 'Returned to Sales.');
  });
}

// ---- One submit and one review per stage ----
redesignRoutes.post('/pipeline/applicants/:applicant/submit', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  await assertAssignedSales(c, a);
  // Logging the attendance already submitted these two stages.
  if (['orientation', 'training'].includes(stageOf(a)) && (await submissionOf(db, a.id, stageOf(a)))?.state === 'submitted') return ok(c, null, 'Already submitted. Admin verifies it.');
  await submitStage(db, a, c.get('user'));
  const stage = stageOf(a);
  await notifyRoles(db, ['admin'], 'stage_submitted', `${STAGE_INFO[stage].label} submitted`, `${a.full_name} (${a.applicant_code}) is ready for review.`, { applicant_id: a.id, stage }, c.get('user'));
  await audit(c, db, 'applicant.stage_submitted', { type: APPLICANT_MODEL, id: a.id }, null, { stage });
  return ok(c, null, `${STAGE_INFO[stage].label} submitted. Admin reviews it once.`);
});

redesignRoutes.post('/pipeline/applicants/:applicant/review', admin, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  const input = await readInput(c);
  const decision = String(input.decision);
  if (!['approve', 'return', 'reject'].includes(decision)) fail('decision', 'Choose Approve, Return or Reject.');
  const stage = stageOf(a);
  const visited = input.site_visited === undefined || input.site_visited === null || input.site_visited === '' ? undefined : ['1', 'true', 'yes'].includes(String(input.site_visited));
  const visitedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.site_visited_on ?? '')) ? String(input.site_visited_on) : null;
  const state = await db.tx((tx) => reviewStage(tx, a, c.get('user'), decision as 'approve' | 'return' | 'reject', input.remarks ?? null, { site_visited: visited, site_visited_on: visitedOn }));
  const title = state === 'approved' ? `${STAGE_INFO[stage].label} approved` : state === 'returned' ? `${STAGE_INFO[stage].label} returned` : 'Applicant rejected';
  await notifyAssignedSales(db, a, `stage_${state}`, title, state === 'approved' ? `${a.full_name} moved on.` : `${a.full_name}: ${input.remarks}`, { stage }, c.get('user'));
  await audit(c, db, `applicant.stage_${state}`, { type: APPLICANT_MODEL, id: a.id }, null, { stage, remarks: input.remarks ?? null });
  return ok(c, { state }, state === 'approved' ? `${STAGE_INFO[stage].label} approved.` : state === 'returned' ? 'Returned to Sales with your remarks.' : 'Applicant rejected.');
});

// ---- Stage 7: branch account & activation ----
redesignRoutes.post('/pipeline/applicants/:applicant/activate', admin, async (c) => {
  const { db, auth } = c.get('deps');
  const a = await loadApplicant(c);
  editable(a);
  if (stageOf(a) !== 'activation') fail('stage', 'Create the branch only after stages 2 to 6 are approved.');
  if (a.user_id) fail('applicant', 'The franchisee invite was already sent. Use Resend invite.');
  if (!(await clearanceOf(db, a.id)).done) fail('clearance', 'The payment clearance must be confirmed before the branch account is created.');
  if (!a.email) fail('email', 'The applicant has no confirmed email for the invite.');
  const [taken] = await db.query(`select 1 from users where lower(email) = lower($1)`, [a.email]);
  if (taken) fail('email', `${a.email} already has an account. Contact the system administrator.`);
  const [roleRow] = await db.query(`select id from roles where name = 'franchisee'`);
  const input = await readInput(c);
  const user = await inviteAccount(c, { role_id: roleRow.id, full_name: a.full_name, email: String(a.email).toLowerCase(), phone: a.phone ?? null }, 'franchisee', input.redirect_to);
  try {
    await db.tx(async (tx) => {
      await tx.query(`update applicants set user_id = $2 where id = $1`, [a.id, user.id]);
      const [existing] = await tx.query(`select id from franchisees where applicant_id = $1 limit 1`, [a.id]);
      if (existing) await tx.query(`update franchisees set user_id = $2, invite_sent_at = now() where id = $1`, [existing.id, user.id]);
      else await tx.query(`insert into franchisees (applicant_id, user_id, business_name, franchise_status, approval_date, invite_sent_at) values ($1, $2, $3, 'active', current_date, now())`, [a.id, user.id, a.full_name]);
    });
  } catch (error) {
    await db.query(`delete from users where id = $1`, [user.id]).catch(() => {});
    await auth.deleteUser(user.auth_user_id).catch(() => {});
    throw error;
  }
  await audit(c, db, 'applicant.branch_invite_sent', { type: APPLICANT_MODEL, id: a.id }, null, { user_id: user.id, email: a.email });
  return ok(c, { credentials: inviteDelivery(String(a.email)) }, `Invite sent to ${a.email}. The branch opens when the franchisee accepts it.`);
});

// ---- Activities & Schedule · Pipeline: sessions with live statuses (no automatic Did Not Attend) ----
const SESSION_STATUS = (r: Row) => (r.status === 'cancelled' ? 'Cancelled' : sessionStatus(r)); // one rule for the record checklist and the Pipeline list

/** The Pipeline list: everything still open (Verified sessions are left out). With `completed`, only the
 * verified sessions whose day falls in [from, to] (Manila dates), for "Show completed". */
async function sessionRows(c: Context<AppEnv>, completed: { from: string; to: string } | null = null): Promise<Row[]> {
  const { db } = c.get('deps');
  const params: unknown[] = [];
  params.push(c.get('user').id);
  let mine = '';
  if (roleName(c) === 'sales') { params.push(c.get('user').id); mine = `and a.assigned_sales_user_id = $${params.length}`; }
  let when = `and (s.starts_at > now() - interval '21 days' or (s.status in ('pending', 'confirmed') and s.starts_at < now()))`;
  if (completed) {
    params.push(completed.from, completed.to);
    when = `and s.status = 'completed' and (s.review_status = 'approved'
        or (s.activity_type = 'orientation' and a.stage in ('application', 'loi_site', 'payment', 'training', 'activation', 'active'))
        or (s.activity_type = 'training' and a.stage in ('activation', 'active')))
      and (s.starts_at at time zone 'Asia/Manila')::date between $${params.length - 1}::date and $${params.length}::date`;
  }
  const rows = await db.query(
    `select s.id, s.applicant_id, s.activity_type, s.starts_at, s.ends_at, s.status, s.review_status, s.approval_status, s.venue, s.no_show_reason, s.return_reason, s.session_key,
       (select sp.session_id from schedule_session_participants sp where sp.activity_schedule_id = s.id order by sp.id desc limit 1) as session_id,
       (select jsonb_build_object('start_at', n.requested_start_at, 'end_at', n.requested_end_at, 'message', n.request_message, 'hold_until', n.hold_expires_at, 'joins', n.requested_session_id is not null)
          from schedule_notices n where n.activity_schedule_id = s.id and n.request_state = 'requested' order by n.id desc limit 1) as request,
       (select count(*)::int from activity_schedules x where x.applicant_id = s.applicant_id and x.activity_type = s.activity_type and x.status = 'no_show') as missed,
       (select jsonb_build_object('start_at', k.start_at, 'end_at', k.end_at, 'source', k.source, 'agreed_via', k.agreed_via, 'message', k.message)
          from schedule_changes k where k.activity_schedule_id = s.id and k.state = 'waiting' limit 1) as change,
       case when s.cancel_requested_at is not null and s.status in ('pending', 'confirmed') then jsonb_build_object('reason', s.cancel_request_reason, 'at', s.cancel_requested_at, 'by', (select full_name from users u where u.id = s.cancel_requested_by_user_id)) end as cancel_request,
       case when s.cancel_requested_at is null and s.status in ('pending', 'confirmed') then s.cancel_declined_reason end as cancel_declined_reason,
       s.agreed_via, s.reject_reason, s.cancel_reason, (select full_name from users u where u.id = s.cancelled_by_user_id) as cancelled_by, (select full_name from users u where u.id = s.scheduled_by_user_id) as set_by,
       (select k.decline_reason from schedule_changes k where k.activity_schedule_id = s.id and k.state = 'declined' and k.decided_at = s.news_at limit 1) as kept_reason,
       case when s.news_at is not null and (s.news_by_user_id is distinct from $1::bigint or (s.news_kind in ${OWN_NEWS} and s.news_at > now() - interval '2 days'))
         and not exists (select 1 from activity_schedule_views v where v.activity_schedule_id = s.id and v.user_id = $1::bigint and v.seen_at >= s.news_at) then s.news_kind end as news,
       case when ${RECENT} then s.news_kind end as recent, s.news_at as recent_at,
       coalesce(s.placed_kind, 'new') as placed, coalesce(s.placed_at, s.created_at) as placed_at,
       s.completed_at, a.full_name, a.applicant_code, a.stage, a.preferred_brand_id,
       exists (select 1 from activity_schedules x where x.applicant_id = s.applicant_id and x.activity_type = s.activity_type and x.id > s.id and x.status <> 'cancelled' and x.approval_status <> 'rejected') as rebooked,
       (select name from brands b where b.id = coalesce(s.selected_brand_id, a.preferred_brand_id)) as brand,
       (select full_name from users u where u.id = coalesce(s.assigned_to_user_id, a.assigned_sales_user_id)) as handler
     from activity_schedules s join applicants a on a.id = s.applicant_id
     where s.activity_type in ('orientation', 'training') and s.list_removed_at is null
       -- Missed or cancelled, and booked again since: only the new booking is listed.
       and not (s.status in ('no_show', 'cancelled') and exists (select 1 from activity_schedules x where x.applicant_id = s.applicant_id and x.activity_type = s.activity_type and x.id > s.id))
       and (s.approval_status <> 'rejected' or (s.reject_reason is not null and s.approved_at > now() - interval '14 days'
         and not exists (select 1 from activity_schedules x where x.applicant_id = s.applicant_id and x.activity_type = s.activity_type and x.id > s.id)))
       and a.archived_at is null and coalesce(a.status, '') <> 'rejected' ${mine}
       ${when}
     order by s.starts_at ${completed ? 'desc' : ''}, s.id`, params,
  );
  // News matters while the session is still ahead; the request of an applicant is for its Sales user.
  // A logged attendance is news for Admin, who verifies it.
  const newsOf = (r: Row, status: string) => (r.news === 'logged' ? (status === 'Waiting for Admin' && roleName(c) === 'admin' ? r.news : null) : ['Scheduled', 'Awaiting approval', 'Not approved', 'Cancelled', ...(r.cancel_request ? ['In session', 'Needs log'] : [])].includes(status) && (r.news !== 'request' || roleName(c) === 'sales') ? r.news : null);
  const out = rows.map((r) => ({ ...r, news: newsOf(r, SESSION_STATUS(r)), live_status: SESSION_STATUS(r), late_log: isLateLog(r), type_label: r.activity_type === 'orientation' ? 'Orientation & Tasting' : 'Crew training' }));
  return completed ? out : out.filter((r) => r.live_status !== 'Verified');
}

redesignRoutes.get('/pipeline/sessions', staff, async (c) => {
  const q = c.req.query();
  if (q.completed) {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const month = /^\d{4}-\d{2}$/;
    let from = String(q.from ?? ''); let to = String(q.to ?? '');
    if (month.test(String(q.month ?? ''))) {
      const [y, m] = String(q.month).split('-').map(Number);
      from = `${q.month}-01`; to = `${q.month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    }
    if (!day.test(from)) fail('from', 'Choose a month or a date.');
    if (!day.test(to)) to = from;
    return ok(c, { rows: await sessionRows(c, { from, to }), counts: null, range: { from, to } });
  }
  const rows = await sessionRows(c);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const dayOf = (d: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d));
  const counts = {
    needs_log: rows.filter((r) => r.live_status === 'Needs log').length,
    overdue: rows.filter((r) => r.live_status === 'Log overdue').length,
    today: rows.filter((r) => r.live_status !== 'Cancelled' && dayOf(r.starts_at) === today).length,
    waiting_admin: rows.filter((r) => r.live_status === 'Waiting for Admin').length,
    requests: rows.filter((r) => r.request && r.live_status === 'Scheduled').length,
    awaiting_approval: rows.filter((r) => r.live_status === 'Awaiting approval' || r.change || r.cancel_request).length,
    not_approved: rows.filter((r) => r.live_status === 'Not approved').length,
    did_not_attend: rows.filter((r) => r.live_status === 'Did Not Attend' && Date.now() - new Date(r.starts_at).getTime() < 7 * 86_400_000).length,
  };
  return ok(c, { rows, counts, server_time: new Date().toISOString() });
});

/** Opening a session in Activities: its blue dot goes away for this user, whatever they do next. */
redesignRoutes.post('/pipeline/sessions/seen', staff, async (c) => {
  const { db } = c.get('deps');
  const ids = ((await readInput(c)).ids ?? []) as unknown[];
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 50);
  await db.query(
    `insert into activity_schedule_views (activity_schedule_id, user_id)
     select s.id, $1 from activity_schedules s join applicants a on a.id = s.applicant_id
     where s.id = any($2::bigint[]) and ($3::boolean or a.assigned_sales_user_id = $1)
     on conflict (activity_schedule_id, user_id) do update set seen_at = now()`, [c.get('user').id, `{${list.join(',')}}`, roleName(c) === 'admin']);
  // The bell's notifications about the same schedule are read too.
  await db.query(`update system_notifications set read_at = now() where user_id = $1 and read_at is null and type like 'schedule\\_%' and data ->> 'activity_id' = any($2::text[])`, [c.get('user').id, `{${list.join(',')}}`]);
  return ok(c, null);
});

redesignRoutes.get('/pipeline/sessions/summary', staff, async (c) => {
  const rows = await sessionRows(c);
  return ok(c, { needs_log: rows.filter((r) => ['Needs log', 'Log overdue'].includes(r.live_status)).length });
});

/** The blue numbers on the Inquiries, Applicants, Activities and Supply requests nav items: work waiting on this user.
 * Polled every 30 s by every open tab, so one answer is reused for a few seconds per user. */
const NAV_TTL_MS = 15_000;
const navCache = new Map<string, { at: number; data: Row }>();
redesignRoutes.get('/pipeline/nav-counts', role('admin', 'sales', 'marketing', 'logistics'), async (c) => {
  const { db } = c.get('deps');
  const who = roleName(c);
  const me = c.get('user').id;
  const cacheKey = `${who}:${me}`;
  const hit = navCache.get(cacheKey);
  if (hit && Date.now() - hit.at < NAV_TTL_MS && !c.req.query('fresh')) return ok(c, hit.data);
  const counts: Row = { inquiries: 0, applicants: 0, activities: 0 };
  if (who === 'admin') {
    counts.inquiries = (await db.query(`select count(*)::int as n from franchise_inquiries where archived_at is null and status = 'endorsed'
      and not exists (select 1 from applicants a where a.inquiry_id = franchise_inquiries.id)`))[0].n;
  } else if (who === 'marketing') {
    counts.inquiries = (await db.query(`select count(*)::int as n from franchise_inquiries i where i.archived_at is null and i.status = 'new'
      and (i.submitted_via = 'form' or i.encoded_by_user_id = $1)`, [me]))[0].n;
  }
  if (who === 'admin' || who === 'logistics') counts.supply = await supplyNeedsAction(c);
  if (who === 'admin' || who === 'sales') {
    const params: unknown[] = [];
    let mine = '';
    if (who === 'sales') { params.push(me); mine = `and a.assigned_sales_user_id = $1`; }
    const rows = await db.query(`${LIST_SQL} where a.archived_at is null and a.status <> 'rejected' and coalesce(a.stage, '') <> 'active' ${mine}`, params);
    const thresholds = await followUpSettings(db);
    const mine2 = who === 'admin' ? 'Admin' : 'Sales';
    counts.applicants = (await summaries(db, rows, thresholds)).filter((r) => r.waiting_on === mine2).length;
    counts.activities = (await sessionRows(c)).filter((r) => ['Needs log', 'Log overdue'].includes(r.live_status) || (who === 'sales' && ((r.request && r.live_status === 'Scheduled') || r.live_status === 'Not approved'))
      || (who === 'admin' && (['Waiting for Admin', 'Awaiting approval'].includes(r.live_status) || r.change || r.cancel_request))).length;
  }
  navCache.set(cacheKey, { at: Date.now(), data: counts });
  if (navCache.size > 500) navCache.delete(navCache.keys().next().value!);
  return ok(c, counts);
});

/** Active Sales users, for Marketing's Endorse picker and Admin's Create applicant. */
redesignRoutes.get('/pipeline/sales-users', role('admin', 'marketing'), async (c) => ok(c, await c.get('deps').db.query(
  `select u.id, u.full_name, (select count(*)::int from applicants a where a.assigned_sales_user_id = u.id and a.archived_at is null and coalesce(a.stage, '') <> 'active') as open_applicants
   from users u join roles r on r.id = u.role_id where r.name = 'sales' and u.account_status = 'active' order by u.full_name`,
)));

// ---- Admin Settings: document templates and rules ----
redesignRoutes.get('/pipeline/settings', staff, async (c) => {
  const { db } = c.get('deps');
  const templates = await db.query(
    `select t.id, t.kind, t.version, t.body, t.is_sample, t.is_active, t.created_at, (select full_name from users u where u.id = t.created_by_user_id) as created_by,
       (select count(*)::int from signed_documents s where s.template_id = t.id) as used
     from document_templates t order by kind, version desc`);
  const brands = await db.query(`select id, name, min_floor_area_sqm from brands where is_active order by name`);
  const [rules] = await db.query(`select link_expiry_days, otp_minutes, otp_max_tries, updated_at from pipeline_settings where id = 1`);
  return ok(c, { templates, brands, rules, placeholders: ['applicant_name', 'applicant_city', 'brand', 'site_address', 'signed_date', 'signature', 'reference', 'required_payments'] });
});

redesignRoutes.post('/pipeline/settings/templates/:kind', admin, async (c) => {
  const { db } = c.get('deps');
  const kind = c.req.param('kind');
  if (!['loi', 'agreement', 'declaration', 'privacy'].includes(kind)) fail('kind', 'Unknown template.');
  const body = String((await readInput(c)).body ?? '').trim();
  if (body.length < 40) fail('body', 'The template is too short.');
  const row = await db.tx(async (tx) => {
    const [{ v }] = await tx.query(`select coalesce(max(version), 0) + 1 as v from document_templates where kind = $1`, [kind]);
    await tx.query(`update document_templates set is_active = false where kind = $1`, [kind]);
    const [r] = await tx.query(`insert into document_templates (kind, version, body, is_sample, created_by_user_id) values ($1, $2, $3, $4, $5) returning *`,
      [kind, Number(v), body, kind === 'agreement' && /sample/i.test(body), c.get('user').id]);
    return r;
  });
  await audit(c, db, 'settings.template_published', { type: 'DocumentTemplate', id: row.id }, null, { kind, version: row.version });
  return ok(c, row, `Published as version ${row.version}. Documents already sent keep their version.`);
});

redesignRoutes.put('/pipeline/settings/rules', admin, async (c) => {
  const { db } = c.get('deps');
  const input = await readInput(c);
  const int = (v: unknown, lo: number, hi: number, field: string) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) fail(field, `Enter a whole number from ${lo} to ${hi}.`); return n; };
  await db.query(`update pipeline_settings set link_expiry_days = $1, otp_minutes = $2, otp_max_tries = $3, updated_by_user_id = $4, updated_at = now() where id = 1`,
    [int(input.link_expiry_days, 1, 30, 'link_expiry_days'), int(input.otp_minutes, 5, 30, 'otp_minutes'), int(input.otp_max_tries, 3, 10, 'otp_max_tries'), c.get('user').id]);
  for (const b of Array.isArray(input.brands) ? input.brands : []) {
    const area = b.min_floor_area_sqm === '' || b.min_floor_area_sqm == null ? null : Number(b.min_floor_area_sqm);
    if (area !== null && !(area > 0 && area < 1000)) fail('brands', 'Enter the minimum floor area in square meters.');
    await db.query(`update brands set min_floor_area_sqm = $2 where id = $1`, [Number(b.id), area]);
  }
  await audit(c, db, 'settings.pipeline_rules_saved', { type: 'PipelineSettings', id: 1 }, null, input);
  return ok(c, null, 'Rules saved.');
});

/** Called when a franchisee accepts the invite (see activateAcceptedFranchisee). */
export async function activateFromInvite(db: Db, applicantId: number, userId: number | null) {
  const [a] = await db.query(`select * from applicants where id = $1`, [applicantId]);
  if (!a || stageOf(a) !== 'activation') return false;
  await db.query(`update franchisees set invite_accepted_at = now() where applicant_id = $1`, [a.id]);
  await enterStage(db, a, 'active' as Stage, userId, 'Franchisee accepted the invite.');
  return true;
}
