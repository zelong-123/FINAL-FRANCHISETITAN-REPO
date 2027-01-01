// The redesigned applicant flow: 7 stages, one checklist and one review per stage.
// Stage 1 (Inquiry) lives on franchise_inquiries; an applicant starts at Orientation & Tasting.
// Each stage: Sales fills it in (or the applicant, through the Applicant link), Sales submits it
// once, Admin approves (next stage opens), returns it to Sales with remarks, or rejects it.
import type { Db, Row } from '../../lib/db.ts';
import { abort, fail } from '../../lib/http.ts';
import { REASON_MIN } from '../accountability.ts';
import { type Clearance, clearanceOf, clearancesOf } from './clearance.ts';
import { logEvent } from '../applicantStage.ts';
import { formatLocation } from '../psgc.ts';
import { syncActivity, updateActivity } from '../schedule/sync.ts';
import { addWorkingDays, manilaDate } from '../workingDays.ts';

// Order (Dec 2026): the application requirements come before the LOI and the site; the franchise
// agreement is signed after the site is approved, at the start of stage 5 (Franchise Agreement). The payment clearance (clearance.ts) is checked before the branch account.
export const STAGES = ['orientation', 'application', 'loi_site', 'payment', 'training', 'activation', 'active'] as const;
export type Stage = typeof STAGES[number];
export const REVIEWED_STAGES: Stage[] = ['orientation', 'application', 'loi_site', 'payment', 'training'];

export const STAGE_INFO: Record<Stage, { number: number | null; label: string; short: string }> = {
  orientation: { number: 2, label: 'Orientation & Tasting', short: 'Orientation' },
  application: { number: 3, label: 'Application', short: 'Application' },
  loi_site: { number: 4, label: 'LOI & Site Assessment', short: 'LOI & Site' },
  payment: { number: 5, label: 'Franchise Agreement', short: 'Agreement' },
  training: { number: 6, label: 'Setup & Training', short: 'Training' },
  activation: { number: 7, label: 'Branch Account & Activation', short: 'Activation' },
  active: { number: null, label: 'Active franchisee', short: 'Active' },
};

/** The old `status` other modules still read (scheduling, Payment Record, branch invite). */
export const LEGACY_STATUS: Record<Stage, string> = {
  orientation: 'scheduled', loi_site: 'loi_submitted', application: 'loi_submitted', payment: 'payment_submitted',
  training: 'scheduled', activation: 'approved', active: 'active_franchisee',
};

export const SITE_PHOTOS = [
  { key: 'front', label: 'Front view', tip: 'Whole space, from the walkway' },
  { key: 'traffic', label: 'Foot traffic', tip: 'People passing, busy hour' },
  { key: 'inside', label: 'Inside the space', tip: 'Floor, walls, outlets' },
  { key: 'neighbours', label: 'Nearby stores', tip: 'Left and right neighbours' },
];
export const SITE_TYPES = ['Mall kiosk', 'Market stall', 'Inline store', 'Food cart', 'Other'];

export const nextStage = (s: Stage): Stage | null => STAGES[STAGES.indexOf(s) + 1] ?? null;

/** The stage after `s` that still needs work: a stage already approved is passed over (an applicant
 * whose LOI & Site was approved under the earlier order goes from Application straight to stage 5). */
export async function nextOpenStage(db: Db, applicantId: number, s: Stage): Promise<Stage | null> {
  let next = nextStage(s);
  while (next && REVIEWED_STAGES.includes(next) && (await submissionOf(db, applicantId, next))?.state === 'approved') next = nextStage(next);
  return next;
}
export const stageOf = (a: Row): Stage => (STAGES as readonly string[]).includes(a.stage) ? a.stage : 'orientation';

/** `title` + `brief`: the short form (lists and side panels); `label` + `detail`: the full one (the record). */
export type Item = { key: string; label: string; done: boolean; detail: string; by: 'sales' | 'applicant' | 'admin' | 'system'; files?: Row[]; title?: string; brief?: string };

const fmt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const when = (d: unknown) => (d ? fmt.format(new Date(d as string)) : '');
const shortFmt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const whenShort = (d: unknown) => (d ? shortFmt.format(new Date(d as string)) : '');

/** What the list needs about many applicants at once: a few queries for everybody instead of several
 * per applicant. The helpers below read from it when it is given, and ask the database when it is not
 * (one applicant's record), so both follow the same rules. */
export type Preload = {
  activity: Map<string, Row>; signed: Map<string, Row>; submission: Map<string, Row>; link: Map<string, Row>;
  form: Map<number, Row>; validId: Map<number, Row>; franchisee: Map<number, Row>; contact: Map<number, unknown>;
  document: Map<number, Row>; brand: Map<number, Row>; clearance: Map<number, Clearance>;
};
export async function preload(db: Db, applicants: Row[]): Promise<Preload> {
  const ids = `{${applicants.map((a) => Number(a.id)).join(',')}}`;
  const photoIds = `{${applicants.filter((a) => stageOf(a) === 'loi_site').flatMap((a) => Object.values(a.site?.photos ?? {}).map(Number).filter(Boolean)).join(',')}}`;
  const by = (rows: Row[], key: (r: Row) => string) => new Map(rows.map((r) => [key(r), r] as [string, Row]));
  const one = (rows: Row[]) => new Map(rows.map((r) => [Number(r.applicant_id), r] as [number, Row]));
  const [activity, signed, submission, link, form, validId, franchisee, contact, document, brand, clearance] = await Promise.all([
    db.query(`select distinct on (s.applicant_id, s.activity_type) s.*, (select name from brands b where b.id = s.selected_brand_id) as selected_brand_name
      from activity_schedules s where s.applicant_id = any($1::bigint[]) and s.activity_type in ('orientation', 'training') and s.approval_status <> 'rejected' and s.status <> 'cancelled'
      order by s.applicant_id, s.activity_type, s.starts_at desc, s.id desc`, [ids]),
    db.query(`select distinct on (applicant_id, kind) applicant_id, ${SIGNED_COLUMNS} from signed_documents where applicant_id = any($1::bigint[]) and kind in ('loi', 'agreement') order by applicant_id, kind, version desc`, [ids]),
    db.query(`${SUBMISSION_SQL} where s.applicant_id = any($1::bigint[])`, [ids]),
    db.query(`select distinct on (applicant_id, stage) applicant_id, stage, opened_at, expires_at, revoked_at from applicant_links
      where applicant_id = any($1::bigint[]) and (stage = 'loi_site' or (stage = 'payment' and revoked_at is null)) order by applicant_id, stage, id desc`, [ids]),
    db.query(`select applicant_id, submitted_at, data -> 'sections_done' as sections_done from application_forms where applicant_id = any($1::bigint[])`, [ids]),
    db.query(`select applicant_id, id_type, source, name_matches from applicant_ids where applicant_id = any($1::bigint[])`, [ids]),
    db.query(`select distinct on (applicant_id) applicant_id, invite_sent_at, invite_accepted_at from franchisees where applicant_id = any($1::bigint[]) order by applicant_id, id`, [ids]),
    db.query(`select followable_id as applicant_id, max(contacted_at) as at from follow_ups where followable_type = 'applicant' and followable_id = any($1::bigint[]) group by followable_id`, [ids]),
    db.query(`select id, original_name, mime_type, size_bytes, created_at, metadata from documents where id = any($1::bigint[]) and removed_at is null`, [photoIds]),
    db.query(`select id, name, min_floor_area_sqm from brands`),
    clearancesOf(db, applicants.filter((a) => stageOf(a) === 'activation').map((a) => Number(a.id))),
  ]);
  return {
    activity: by(activity, (r) => `${r.applicant_id}:${r.activity_type}`), signed: by(signed, (r) => `${r.applicant_id}:${r.kind}`),
    submission: by(submission, (r) => `${r.applicant_id}:${r.stage}`), link: by(link, (r) => `${r.applicant_id}:${r.stage}`),
    form: new Map(form.map((r) => [Number(r.applicant_id), { submitted_at: r.submitted_at, data: { sections_done: r.sections_done } }] as [number, Row])), validId: one(validId), franchisee: one(franchisee),
    contact: new Map(contact.map((r) => [Number(r.applicant_id), r.at] as [number, unknown])),
    document: new Map(document.map((r) => [Number(r.id), r] as [number, Row])), brand: new Map(brand.map((r) => [Number(r.id), r] as [number, Row])), clearance,
  };
}

/** The applicant's latest Orientation or Crew training booking (rejected and cancelled ones left out). */
export async function latestActivity(db: Db, applicantId: number, type: string, pre?: Preload): Promise<Row | null> {
  if (pre) return pre.activity.get(`${applicantId}:${type}`) ?? null;
  const [row] = await db.query(
    `select s.*, (select name from brands b where b.id = s.selected_brand_id) as selected_brand_name from activity_schedules s
     where s.applicant_id = $1 and s.activity_type = $2 and s.approval_status <> 'rejected' and s.status <> 'cancelled' order by s.starts_at desc, s.id desc limit 1`,
    [applicantId, type],
  );
  return row ?? null;
}

/** Attended can be logged until the end of the next working day (Friday's session: until Monday night).
 * After that only Did Not Attend. More than 1 hour after the end, the log is marked "Late log" for Admin. */
export const attendedUntil = (endsAt: Date | string) => new Date(`${addWorkingDays(manilaDate(new Date(endsAt)), 1)}T23:59:59+08:00`);
export const LATE_LOG_MS = 60 * 60_000;
export const isLateLog = (r: Row) => Boolean(r.status === 'completed' && r.completed_at && r.ends_at
  && new Date(r.completed_at).getTime() - new Date(r.ends_at).getTime() > LATE_LOG_MS);

/** The applicant is already at a later stage than the one this session belongs to. */
const pastSession = (r: Row) => Boolean(r.stage) && ['orientation', 'training'].includes(r.activity_type)
  && STAGES.indexOf(r.stage) > STAGES.indexOf(r.activity_type);

/** The one live status of a booking, used by both the Applicant record checklist and Activities & Schedule,
 * so the two always say the same thing. */
export function sessionStatus(r: Row, now = Date.now()): string {
  const start = new Date(r.starts_at).getTime();
  const end = new Date(r.ends_at ?? r.starts_at).getTime();
  if (r.approval_status === 'rejected') return 'Not approved';
  if (r.status === 'no_show') return 'Did Not Attend';
  if (r.approval_status === 'pending_admin' && ['pending', 'confirmed'].includes(r.status) && now < start) return 'Awaiting approval';
  // Admin approved the stage of this session already (the applicant is past it): nothing is left to verify.
  if (r.status === 'completed') return r.review_status === 'approved' || pastSession(r) ? 'Verified' : 'Waiting for Admin';
  if (now < start) return 'Scheduled';
  if (now < end) return 'In session';
  if (r.review_status === 'returned') return 'Needs log'; // Admin returned it: Sales corrects the log
  return now > attendedUntil(new Date(end)).getTime() ? 'Log overdue' : 'Needs log';
}

/** What the Applicant record's Session card may offer: a new booking only when there is none yet or the
 * last one was logged Did Not Attend; logging only once the session has started. */
export function sessionActions(row: Row | null) {
  if (!row) return { id: null, status: 'Not booked', starts_at: null, can_book: true, can_log: false };
  const status = sessionStatus(row);
  return { id: Number(row.id), status, starts_at: row.starts_at, can_book: status === 'Did Not Attend', can_log: ['In session', 'Needs log', 'Log overdue'].includes(status) };
}

function sessionItem(row: Row | null, what: string): Item {
  const base = { key: 'session', by: 'sales' as const, title: what };
  if (!row) return { ...base, label: `${what} booked`, done: false, detail: 'Not booked yet: book it in the Master schedule', brief: 'Not booked' };
  const status = sessionStatus(row);
  const at = when(row.starts_at);
  const day = whenShort(row.starts_at);
  switch (status) {
    case 'Verified': return { ...base, label: `${what} attended`, done: true, detail: `Attended · ${at} · verified by Admin`, brief: 'Attended · verified' };
    case 'Waiting for Admin': return { ...base, label: `${what} attended`, done: true, detail: `Attended · ${at} · waiting for Admin to verify`, brief: 'Attended · to verify' };
    case 'Did Not Attend': return { ...base, label: `${what}: Did Not Attend`, done: false, detail: `${at}${row.no_show_reason ? ` · ${row.no_show_reason}` : ''}. Book a new date.`, brief: 'Did Not Attend · book again' };
    case 'Awaiting approval': return { ...base, by: 'admin', label: `${what} booked`, done: false, detail: `Awaiting Admin approval · ${at}`, brief: `Awaiting approval · ${day}` };
    case 'Scheduled': return { ...base, label: `${what} booked`, done: false, detail: `Scheduled · ${at}`, brief: `Scheduled · ${day}` };
    case 'In session': return { ...base, label: `${what} attendance`, done: false, detail: `In session · ${at}`, brief: 'In session' };
    case 'Needs log': return { ...base, label: `${what} attendance`, done: false, detail: `Needs log · ${at}`, brief: `Needs log · ${day}` };
    default: return { ...base, label: `${what} attendance`, done: false, detail: `Log overdue · ${at} · log Did Not Attend, then book a new date`, brief: `Log overdue · ${day}` };
  }
}

const SIGNED_COLUMNS = 'id, kind, version, signer_name, signed_at, method, document_id, reference, otp_contact, signer_device';
export async function latestSigned(db: Db, applicantId: number, kind: string, pre?: Preload): Promise<Row | null> {
  if (pre) return pre.signed.get(`${applicantId}:${kind}`) ?? null;
  const [row] = await db.query(
    `select ${SIGNED_COLUMNS} from signed_documents
     where applicant_id = $1 and kind = $2 order by version desc limit 1`, [applicantId, kind],
  );
  return row ?? null;
}

export async function siteState(db: Db, a: Row, pre?: Preload): Promise<{ complete: boolean; missing: string[]; photos: Row[]; text: string | null; min: number | null }> {
  const site = a.site ?? {};
  const loc = site.location ?? null;
  const missing: string[] = [];
  if (!loc?.city_code || !loc?.barangay || !loc?.street) missing.push('the full address');
  if (!site.site_type) missing.push('the site type');
  const [brand] = !a.preferred_brand_id ? [] : pre ? [pre.brand.get(Number(a.preferred_brand_id))] : await db.query(`select min_floor_area_sqm from brands where id = $1`, [a.preferred_brand_id]);
  const min = brand?.min_floor_area_sqm != null ? Number(brand.min_floor_area_sqm) : null;
  const area = Number(site.floor_area_sqm);
  if (!(area > 0)) missing.push('the floor area');
  else if (min !== null && area < min) missing.push(`a floor area of at least ${min} sqm`);
  const photoIds = SITE_PHOTOS.map((p) => Number(site.photos?.[p.key] ?? 0)).filter(Boolean);
  const photos = pre ? photoIds.map((id) => pre.document.get(id)).filter(Boolean) as Row[] : photoIds.length ? await db.query(
    `select id, original_name, mime_type, size_bytes, created_at, metadata from documents where id = any($1::bigint[]) and removed_at is null`, [`{${photoIds.join(',')}}`],
  ) : [];
  const missingPhotos = SITE_PHOTOS.filter((p) => !photos.some((d) => Number(d.id) === Number(site.photos?.[p.key])));
  if (missingPhotos.length) missing.push(`${missingPhotos.length} site photo${missingPhotos.length > 1 ? 's' : ''}`);
  return { complete: missing.length === 0, missing, photos, text: formatLocation(loc), min };
}

/** The franchise agreement (stage 5). Applicants from the earlier process, who reached this stage
 * without the redesigned Application review, count as "Older record". */
export async function agreementState(db: Db, a: Row, pre?: Preload): Promise<{ done: boolean; detail: string; brief: string; signed: Row | null }> {
  const signed = await latestSigned(db, a.id, 'agreement', pre);
  if (signed) return { done: true, detail: `Signed ${when(signed.signed_at)}`, brief: 'Signed', signed };
  const app = await submissionOf(db, a.id, 'application', pre);
  if (!app || app.older_record) return { done: true, detail: 'Older record: signed under the previous process', brief: 'Older record', signed: null };
  const [link] = pre ? [pre.link.get(`${a.id}:payment`)] : await db.query(`select opened_at from applicant_links where applicant_id = $1 and stage = 'payment' and revoked_at is null order by id desc limit 1`, [a.id]);
  const detail = link ? (link.opened_at ? 'Link opened · not signed yet' : 'Link sent · not opened yet') : 'Not sent yet: send the Applicant link';
  return { done: false, detail, brief: link ? 'Not signed yet' : 'Not sent yet', signed: null };
}

/** The LOI names the site: once the address changes, the signed copy no longer describes it. */
export const loiOutdated = (a: Row): boolean => Boolean(a.site?.loi_address) && a.site.loi_address !== formatLocation(a.site?.location);

/** What the current stage needs, each item with who supplies it. */
export async function checklist(db: Db, a: Row, stage: Stage = stageOf(a), pre?: Preload): Promise<Item[]> {
  switch (stage) {
    case 'orientation': {
      const session = await latestActivity(db, a.id, 'orientation', pre);
      const [brand] = !a.preferred_brand_id ? [] : pre ? [pre.brand.get(Number(a.preferred_brand_id))] : await db.query(`select name from brands where id = $1`, [a.preferred_brand_id]);
      return [
        sessionItem(session, 'Orientation & Tasting'),
        { key: 'brand', label: 'Chosen brand', title: 'Chosen brand', brief: !brand ? 'Not chosen yet' : session?.status === 'completed' ? brand.name : `${brand.name} (Pending)`, done: Boolean(brand && session?.status === 'completed'), detail: !brand ? 'Recorded when attendance is logged' : session?.status === 'completed' ? brand.name : `${brand.name} (interest at inquiry) · confirmed when Attended is logged`, by: 'sales' },
      ];
    }
    case 'loi_site': {
      const loi = await latestSigned(db, a.id, 'loi', pre);
      const outdated = Boolean(loi) && loiOutdated(a);
      const [link] = pre ? [pre.link.get(`${a.id}:loi_site`)] : await db.query(`select opened_at, expires_at, revoked_at from applicant_links where applicant_id = $1 and stage = 'loi_site' order by id desc limit 1`, [a.id]);
      const site = await siteState(db, a, pre);
      return [
        {
          key: 'loi', label: 'Signed Letter of Intent', done: Boolean(loi) && !outdated, by: 'applicant',
          detail: outdated ? 'The site address changed after the LOI was signed: it must be signed again' : loi ? `${loi.method === 'esign' ? 'E-signed' : 'Paper copy uploaded'} · ${when(loi.signed_at)}` : link ? (link.opened_at ? 'Link opened · not signed yet' : 'Link sent · not opened yet') : 'Not sent yet',
        },
        { key: 'site', label: 'Proposed site', done: site.complete, detail: site.complete ? `${site.text} · 4 photos` : `Missing ${site.missing.join(', ')}`, by: 'sales' },
      ];
    }
    case 'application': {
      const [form] = pre ? [pre.form.get(Number(a.id))] : await db.query(`select submitted_at, data from application_forms where applicant_id = $1`, [a.id]);
      const [id] = pre ? [pre.validId.get(Number(a.id))] : await db.query(`select id_type, source, name_matches from applicant_ids where applicant_id = $1`, [a.id]);
      const sections = Object.keys(form?.data?.sections_done ?? {}).length;
      return [
        { key: 'form', label: 'Application form, e-signed', title: 'Application form', brief: form?.submitted_at ? 'Signed' : `${sections} of 9 sections`, done: Boolean(form?.submitted_at), detail: form?.submitted_at ? `Signed ${when(form.submitted_at)}` : `${sections} of 9 sections`, by: 'applicant' },
        { key: 'id', label: 'One valid ID', title: 'Valid ID', brief: id ? id.id_type : 'Not added yet', done: Boolean(id), detail: id ? `${id.id_type} · ${id.source === 'qr' ? 'read from the QR' : 'typed'}${id.name_matches === false ? ' · name does not match' : ''}` : 'Not uploaded yet', by: 'applicant' },
      ];
    }
    case 'payment': {
      const agreement = await agreementState(db, a, pre);
      return [
        { key: 'agreement', label: 'Franchise agreement, e-signed', title: 'Franchise agreement', brief: agreement.brief, done: agreement.done, detail: agreement.detail, by: 'applicant' },
      ];
    }
    case 'training': {
      return [sessionItem(await latestActivity(db, a.id, 'training', pre), 'Crew training')];
    }
    case 'activation': {
      const [f] = pre ? [pre.franchisee.get(Number(a.id))] : await db.query(`select invite_sent_at, invite_accepted_at from franchisees where applicant_id = $1 limit 1`, [a.id]);
      const pay = pre?.clearance.get(Number(a.id)) ?? await clearanceOf(db, a.id);
      return [
        { key: 'clearance', label: 'Payment clearance', title: 'Payment clearance', brief: pay.label, done: pay.done, detail: pay.label, by: pay.state === 'submitted' ? 'admin' : 'sales' },
        { key: 'branch', label: 'Branch created and invite sent', done: Boolean(f?.invite_sent_at || a.user_id), detail: f?.invite_sent_at ? `Sent ${when(f.invite_sent_at)}` : a.user_id ? 'Older record' : 'Admin creates the branch', by: 'admin' },
        { key: 'accepted', label: 'Invite accepted', done: Boolean(f?.invite_accepted_at), detail: f?.invite_accepted_at ? `Accepted ${when(f.invite_accepted_at)}` : 'The franchisee sets a password', by: 'applicant' },
      ];
    }
    default: return [];
  }
}

const SUBMISSION_SQL = `select s.*, (select full_name from users u where u.id = s.submitted_by_user_id) as submitted_by, (select full_name from users u where u.id = s.reviewed_by_user_id) as reviewed_by
     from applicant_stage_submissions s`;
export async function submissionOf(db: Db, applicantId: number, stage: Stage, pre?: Preload): Promise<Row | null> {
  if (pre) return pre.submission.get(`${applicantId}:${stage}`) ?? null;
  const [row] = await db.query(`${SUBMISSION_SQL} where s.applicant_id = $1 and s.stage = $2`, [applicantId, stage]);
  return row ?? null;
}

/** Who acts next on this applicant: the chip shown on every row. */
export async function waitingOn(db: Db, a: Row, items?: Item[], pre?: Preload): Promise<{ who: 'Admin' | 'Sales' | 'Applicant' | null; next: string }> {
  const stage = stageOf(a);
  if (stage === 'active' || a.archived_at || a.status === 'rejected') return { who: null, next: stage === 'active' ? 'Active franchisee' : 'Closed' };
  const list = items ?? await checklist(db, a, stage, pre);
  if (stage === 'activation') {
    const pay = list.find((i) => i.key === 'clearance');
    if (pay && !pay.done) return pay.by === 'admin' ? { who: 'Admin', next: 'Confirm the payment clearance' } : { who: 'Sales', next: `Payment clearance: ${pay.brief}` };
    if (!list.find((i) => i.key === 'branch')?.done) return { who: 'Admin', next: 'Create the branch and send the invite' };
    return { who: 'Applicant', next: 'Waiting for the franchisee to accept the invite' };
  }
  const sub = await submissionOf(db, a.id, stage, pre);
  if (sub?.state === 'submitted') return { who: 'Admin', next: `Review ${STAGE_INFO[stage].short}` };
  const open = list.find((i) => !i.done);
  if (!open) return { who: 'Sales', next: sub?.state === 'returned' ? 'Fix what Admin returned and resubmit' : 'Submit the stage for review' };
  if (stage === 'payment' && open.key === 'agreement') return { who: 'Applicant', next: `Franchise agreement: ${open.brief}` };
  return { who: open.by === 'applicant' ? 'Applicant' : open.by === 'admin' ? 'Admin' : 'Sales', next: open.brief ? `${open.title ?? open.label}: ${open.brief}` : `${open.label}: ${open.detail}` };
}

/** Moves the applicant into a stage, keeping the old status in step for the modules that read it. */
export async function enterStage(db: Db, a: Row, stage: Stage, userId: number | null, remarks: string | null) {
  const from = stageOf(a);
  await db.query(
    `update applicants set stage = $1, stage_entered_at = now(), status = $2,
       activated_at = case when $1 = 'active' then now() else activated_at end,
       approved_at = case when $1 = 'activation' then coalesce(approved_at, now()) else approved_at end
     where id = $3`,
    [stage, LEGACY_STATUS[stage], a.id],
  );
  await db.query(
    `insert into applicant_stage_histories (applicant_id, from_stage, to_stage, remarks, changed_by_user_id, changed_at, event, context)
     values ($1, $2, $3, $4, $5, now(), 'stage_entered', $6)`,
    [a.id, from, stage, remarks, userId, JSON.stringify({ from_label: STAGE_INFO[from].label, to_label: STAGE_INFO[stage].label })],
  );
}

export async function assertComplete(db: Db, a: Row, stage: Stage) {
  const items = await checklist(db, a, stage);
  const missing = items.filter((i) => !i.done);
  if (missing.length) fail('stage', `This stage is not complete yet: ${missing.map((i) => `${i.label} (${i.detail})`).join('; ')}.`);
  return items;
}

/** What Admin is reviewing cannot be changed under the review. */
export async function assertNotInReview(db: Db, a: Row, stage: Stage) {
  if ((await submissionOf(db, a.id, stage))?.state === 'submitted') fail('stage', 'This stage is waiting for Admin review; it cannot be changed now.');
}
/** The files Admin must open before approving a stage: uploads and signed documents. */
export async function reviewFiles(db: Db, a: Row, stage: Stage): Promise<{ documents: number[]; signed: number[] }> {
  if (stage === 'loi_site') {
    const loi = await latestSigned(db, a.id, 'loi');
    const photos = SITE_PHOTOS.map((p) => Number(a.site?.photos?.[p.key] ?? 0)).filter(Boolean);
    return { documents: [...photos, ...(loi?.document_id ? [Number(loi.document_id)] : [])], signed: loi && loi.method === 'esign' ? [Number(loi.id)] : [] };
  }
  if (stage === 'application') {
    const [id] = await db.query(`select document_id from applicant_ids where applicant_id = $1`, [a.id]);
    const form = await latestSigned(db, a.id, 'application');
    return { documents: id?.document_id ? [Number(id.document_id)] : [], signed: form ? [Number(form.id)] : [] };
  }
  if (stage === 'payment') {
    const agreement = await latestSigned(db, a.id, 'agreement');
    return { documents: [], signed: agreement && agreement.method === 'esign' ? [Number(agreement.id)] : [] };
  }
  return { documents: [], signed: [] };
}

type ReviewFile = { kind: 'document' | 'signed'; id: number; label: string; opened: boolean };
/** The files of the stage under review, named as the page names them, and whether this user opened each. */
export async function reviewList(db: Db, a: Row, stage: Stage, userId: number): Promise<ReviewFile[]> {
  const files = await reviewFiles(db, a, stage);
  const list: ReviewFile[] = [];
  const photo = (id: number) => SITE_PHOTOS.find((p) => Number(a.site?.photos?.[p.key] ?? 0) === id)?.label;
  if (files.documents.length) {
    const seen = await db.query(`select document_id from activity_document_views where user_id = $1 and document_id = any($2::bigint[])`, [userId, `{${files.documents.join(',')}}`]);
    const opened = new Set(seen.map((s) => Number(s.document_id)));
    for (const id of files.documents) list.push({ kind: 'document', id, opened: opened.has(id), label: photo(id) ?? (stage === 'application' ? 'ID photo' : 'Letter of Intent') });
  }
  if (files.signed.length) {
    const seen = await db.query(`select signed_document_id from signed_document_views where user_id = $1 and signed_document_id = any($2::bigint[])`, [userId, `{${files.signed.join(',')}}`]);
    const opened = new Set(seen.map((s) => Number(s.signed_document_id)));
    const label = { loi_site: 'Letter of Intent', application: 'Application form', payment: 'Franchise agreement' } as Record<string, string>;
    for (const id of files.signed) list.push({ kind: 'signed', id, opened: opened.has(id), label: label[stage] ?? 'Signed document' });
  }
  // Documents first (the letter, the form), then the photos.
  return list.sort((x, y) => Number(x.kind === 'document') - Number(y.kind === 'document'));
}

async function upsertSubmission(db: Db, applicantId: number, stage: Stage, fields: Row) {
  const cols = Object.keys(fields);
  await db.query(
    `insert into applicant_stage_submissions (applicant_id, stage, ${cols.join(', ')}) values ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(', ')})
     on conflict (applicant_id, stage) do update set ${cols.map((k) => `${k} = excluded.${k}`).join(', ')}`,
    [applicantId, stage, ...cols.map((k) => fields[k])],
  );
}

export async function submitStage(db: Db, a: Row, user: Row) {
  const stage = stageOf(a);
  if (!REVIEWED_STAGES.includes(stage)) fail('stage', `${STAGE_INFO[stage].label} has no review to submit.`);
  const sub = await submissionOf(db, a.id, stage);
  if (sub?.state === 'submitted') fail('stage', 'This stage is already waiting for Admin review.');
  await assertComplete(db, a, stage);
  await upsertSubmission(db, a.id, stage, { state: 'submitted', submitted_by_user_id: user.id, submitted_at: new Date(), reviewed_by_user_id: null, reviewed_at: null, remarks: null });
  await logEvent(db, a, 'stage_submitted', user.id, { stage }, `${STAGE_INFO[stage].label} submitted for review.`);
}

export async function reviewStage(db: Db, a: Row, user: Row, decision: 'approve' | 'return' | 'reject', remarks: string | null, extra: Row = {}) {
  const stage = stageOf(a);
  if (!REVIEWED_STAGES.includes(stage)) fail('stage', `${STAGE_INFO[stage].label} has no stage review.`);
  const isSession = stage === 'orientation' || stage === 'training';
  let sub = await submissionOf(db, a.id, stage);
  // A session logged before logging submitted the stage by itself: the log counts as the submission.
  if (isSession && !sub) {
    const act = await latestActivity(db, a.id, stage);
    if (act?.status === 'completed' && act.completion_submitted_by_user_id) {
      await upsertSubmission(db, a.id, stage, { state: 'submitted', submitted_by_user_id: act.completion_submitted_by_user_id, submitted_at: act.completion_submitted_at ?? act.completed_at });
      sub = await submissionOf(db, a.id, stage);
    }
  }
  if (sub?.state !== 'submitted') fail('stage', 'Sales has not submitted this stage yet.');
  if (Number(sub!.submitted_by_user_id) === Number(user.id)) abort(403, 'The person who submitted a stage cannot review it.');
  const text = String(remarks ?? '').trim();
  if (decision !== 'approve' && text.length < REASON_MIN) fail('remarks', `Write the remarks (at least ${REASON_MIN} characters): Sales sees them.`);
  if (decision === 'approve') {
    await assertComplete(db, a, stage);
    const left = (await reviewList(db, a, stage, Number(user.id))).filter((f) => !f.opened);
    if (left.length) fail('files', `Open every file before approving. Not opened yet: ${left.map((f) => f.label).join(', ')}.`);
    if (stage === 'payment') {
      const agreement = await latestSigned(db, a.id, 'agreement');
      if (agreement?.method === 'esign' && !(await db.query(`select 1 from agreement_countersigns where signed_document_id = $1`, [agreement.id])).length) fail('countersign', 'Sign the franchise agreement for Franchise Titan before approving.');
    }
  }
  const state = decision === 'approve' ? 'approved' : decision === 'return' ? 'returned' : 'rejected';
  await upsertSubmission(db, a.id, stage, { state, reviewed_by_user_id: user.id, reviewed_at: new Date(), remarks: text || null });
  if (decision === 'approve') {
    if (stage === 'orientation') {
      await db.query(`update applicants set brand_locked_at = now(), milestones = coalesce(milestones, '{}'::jsonb) || '{"orientation_attended": true}'::jsonb where id = $1`, [a.id]);
      await db.query(`update activity_schedules set review_status = 'approved', reviewed_by_user_id = $2, reviewed_at = now() where applicant_id = $1 and activity_type = 'orientation' and status = 'completed'`, [a.id, user.id]);
    }
    if (stage === 'training') {
      await db.query(`update applicants set milestones = coalesce(milestones, '{}'::jsonb) || '{"training_completed": true}'::jsonb where id = $1`, [a.id]);
      await db.query(`update activity_schedules set review_status = 'approved', reviewed_by_user_id = $2, reviewed_at = now() where applicant_id = $1 and activity_type = 'training' and status = 'completed'`, [a.id, user.id]);
    }
    if (stage === 'loi_site' && (extra.site_visited !== undefined || extra.site_visited_on)) {
      await db.query(`update applicants set site_visited = $2, site_visited_on = $3 where id = $1`, [a.id, extra.site_visited ?? null, extra.site_visited_on ?? null]);
    }
    const next = await nextOpenStage(db, a.id, stage);
    const passed = STAGES.slice(STAGES.indexOf(stage) + 1, STAGES.indexOf(next!)).map((s) => STAGE_INFO[s].label);
    await enterStage(db, a, next!, user.id, `${text || `${STAGE_INFO[stage].label} approved.`}${passed.length ? ` ${passed.join(', ')} already approved.` : ''}`);
  } else if (decision === 'return' && isSession) {
    // The session opens again for Sales, who corrects the log; saving it submits the stage again.
    const act = await latestActivity(db, a.id, stage);
    if (act?.status === 'completed') {
      const row = await updateActivity(db, act, { status: 'confirmed', completed_at: null, review_status: 'returned', reviewed_by_user_id: user.id, reviewed_at: new Date(), return_reason: text });
      await syncActivity(db, row, Number(user.id));
    }
  } else if (decision === 'return' && stage === 'application') {
    // The signed form opens again: the applicant corrects it and signs a new version (the earlier one stays on record).
    await db.query(`update application_forms set submitted_at = null where applicant_id = $1`, [a.id]);
  } else if (decision === 'reject') {
    await db.query(`update applicants set status = 'rejected', rejected_at = now() where id = $1`, [a.id]);
  }
  await logEvent(db, a, `stage_${state}`, user.id, { stage }, text || `${STAGE_INFO[stage].label} ${state}.`);
  return state;
}
