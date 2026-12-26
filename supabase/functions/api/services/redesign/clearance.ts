// Payment clearance: the one record that an applicant's payment, made outside the system, is complete:
// date, OR/AR number and proof. No amounts, no list of payments. Sales submits it (the applicant may send
// the proof on the Applicant link first), Admin opens the proof and confirms it once. It can be recorded
// from the signed agreement on; Training does not wait for it, the branch account does.
import type { Db, Row } from '../../lib/db.ts';
import { abort, fail, manilaToday } from '../../lib/http.ts';
import { APPLICANT_MODEL } from '../applicantModel.ts';
import { logEvent } from '../applicantStage.ts';
import { REASON_MIN } from '../accountability.ts';

export const CLEARANCE_DOC = 'payment_clearance';
export const CLEARANCE_STAGES = ['payment', 'training', 'activation'];
export const MAX_PROOFS = 3;
export type Clearance = { state: string; done: boolean; older: boolean; label: string; row: Row | null };

/** Applicants whose payments were all verified under the earlier process are clear already. */
const OLDER_SQL = `(a.payment_confirmed_at is not null or coalesce(a.payment_stage_state, '') = 'confirmed'
  or exists (select 1 from applicant_stage_submissions s where s.applicant_id = a.id and s.stage = 'payment' and s.older_record)
  or (exists (select 1 from applicant_required_payments r where r.applicant_id = a.id and r.removed_at is null)
    and not exists (select 1 from applicant_required_payments r where r.applicant_id = a.id and r.removed_at is null
      and coalesce((select p.status from payments p where p.required_payment_id = r.id order by p.id desc limit 1), '') <> 'verified')))`;
const LABEL: Record<string, string> = {
  none: 'Not yet cleared', uploaded: 'Proof received, waiting for Sales', submitted: 'Waiting for Admin to confirm', returned: 'Returned to Sales', confirmed: 'Fully paid',
};

export async function clearancesOf(db: Db, ids: number[]): Promise<Map<number, Clearance>> {
  const out = new Map<number, Clearance>();
  if (!ids.length) return out;
  const rows = await db.query(
    `select a.id as aid, ${OLDER_SQL} as older, c.*, (select full_name from users u where u.id = c.submitted_by_user_id) as submitted_by, (select full_name from users u where u.id = c.reviewed_by_user_id) as reviewed_by
     from applicants a left join payment_clearances c on c.applicant_id = a.id where a.id = any($1::bigint[])`, [`{${ids.map(Number).join(',')}}`],
  );
  for (const { aid, older, ...c } of rows) {
    const state = c.state ?? 'none';
    const old = state !== 'confirmed' && Boolean(older);
    out.set(Number(aid), { state, older: old, done: state === 'confirmed' || old, label: old ? 'Older record: payments verified' : LABEL[state], row: c.state ? c : null });
  }
  return out;
}
export const clearanceOf = async (db: Db, id: number): Promise<Clearance> => (await clearancesOf(db, [id])).get(Number(id))!;

export const clearanceProofs = (db: Db, applicantId: number): Promise<Row[]> => db.query(
  `select id, original_name, mime_type, size_bytes, created_at from documents where documentable_type = $1 and documentable_id = $2 and type = $3 and removed_at is null order by id`,
  [APPLICANT_MODEL, applicantId, CLEARANCE_DOC],
);
export const unopenedProofs = async (db: Db, applicantId: number, userId: number): Promise<number> => {
  const files = await clearanceProofs(db, applicantId);
  if (!files.length) return 0;
  const seen = await db.query(`select document_id from activity_document_views where user_id = $1 and document_id = any($2::bigint[])`, [userId, `{${files.map((f) => f.id).join(',')}}`]);
  return files.length - seen.length;
};

const hashOf = async (file: File) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Checks the details and the files, then saves the record. `store` keeps one file and returns its row. */
export async function saveClearance(db: Db, a: Row, stage: string, input: Row, store: (file: File) => Promise<Row>, by: Row | null): Promise<void> {
  if (!CLEARANCE_STAGES.includes(stage)) fail('stage', 'The payment clearance is recorded after the franchise agreement is signed.');
  const current = await clearanceOf(db, a.id);
  if (current.done) fail('clearance', 'The payment of this applicant is already cleared.');
  if (current.state === 'submitted') fail('clearance', 'The clearance is waiting for Admin; it cannot be changed now.');
  const paidOn = String(input.paid_on ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || Number.isNaN(Date.parse(paidOn))) fail('paid_on', 'Enter the date the payment was completed.');
  if (paidOn > manilaToday()) fail('paid_on', 'The date cannot be in the future.');
  const orNumber = String(input.or_number ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (orNumber.length < 2) fail('or_number', 'Enter the OR or AR number of the final payment.');
  const [used] = await db.query(
    `select 1 from payment_clearances where lower(btrim(or_number)) = lower($1) and applicant_id <> $2 and state <> 'returned'
     union all select 1 from payments where lower(btrim(or_number)) = lower($1) and applicant_id <> $2 and status not in ('returned', 'rejected') limit 1`, [orNumber, a.id],
  );
  if (used) fail('or_number', 'This OR/AR number is already recorded for another applicant.');

  const raw = input.file ?? input['file[]'];
  const files = (Array.isArray(raw) ? raw : [raw]).filter((f) => f instanceof File && f.size > 0) as File[];
  const before = await clearanceProofs(db, a.id);
  const keep = String(input.keep_ids ?? '').split(',').map(Number).filter(Boolean);
  const kept = before.filter((d) => keep.includes(Number(d.id)));
  if (!files.length && !kept.length) fail('file', 'Attach the proof of payment (photo or PDF).');
  if (files.length + kept.length > MAX_PROOFS) fail('file', `Attach at most ${MAX_PROOFS} files.`);
  const hashes = await Promise.all(files.map(hashOf));
  if (hashes.length && (await db.query(
    `select 1 from documents where type = $1 and documentable_type = $2 and documentable_id <> $3 and removed_at is null and metadata ->> 'sha256' = any($4::text[]) limit 1`,
    [CLEARANCE_DOC, APPLICANT_MODEL, a.id, `{${hashes.join(',')}}`],
  )).length) fail('file', 'This file was already used as the proof of another applicant.');
  for (const [i, file] of files.entries()) {
    const doc = await store(file);
    await db.query(`update documents set metadata = coalesce(metadata, '{}'::jsonb) || $2::jsonb where id = $1`, [doc.id, JSON.stringify({ sha256: hashes[i] })]);
  }
  const dropped = before.filter((d) => !kept.includes(d)).map((d) => d.id);
  if (dropped.length) await db.query(`update documents set removed_at = now() where id = any($1::bigint[])`, [`{${dropped.join(',')}}`]);
  const state = by ? 'submitted' : 'uploaded';
  await db.query(
    `insert into payment_clearances (applicant_id, paid_on, or_number, remarks, state, submitted_by_user_id, submitted_at) values ($1, $2, $3, $4, $5, $6, now())
     on conflict (applicant_id) do update set paid_on = excluded.paid_on, or_number = excluded.or_number, remarks = excluded.remarks, state = excluded.state,
       submitted_by_user_id = excluded.submitted_by_user_id, submitted_at = excluded.submitted_at, reviewed_by_user_id = null, reviewed_at = null, return_reason = null`,
    [a.id, paidOn, orNumber, String(input.remarks ?? '').trim().slice(0, 1000) || null, state, by?.id ?? null],
  );
  await logEvent(db, a, `clearance_${state}`, by?.id ?? null, { or_number: orNumber, paid_on: paidOn }, by ? 'Payment clearance submitted.' : 'Proof of payment sent by the applicant.');
}

export async function decideClearance(db: Db, a: Row, user: Row, decision: 'confirm' | 'return', reason: string): Promise<void> {
  const [row] = await db.query(`select * from payment_clearances where applicant_id = $1 for update`, [a.id]);
  if (row?.state !== 'submitted') fail('clearance', 'Sales has not submitted the payment clearance yet.');
  if (Number(row.submitted_by_user_id) === Number(user.id)) abort(403, 'The person who submitted the clearance cannot confirm it.');
  if (decision === 'confirm' && await unopenedProofs(db, a.id, Number(user.id))) fail('file', 'Open the proof of payment before confirming.');
  if (decision === 'return' && reason.length < REASON_MIN) fail('reason', `Write the reason (at least ${REASON_MIN} characters): Sales sees it.`);
  const state = decision === 'confirm' ? 'confirmed' : 'returned';
  await db.query(`update payment_clearances set state = $2, reviewed_by_user_id = $3, reviewed_at = now(), return_reason = $4 where applicant_id = $1`, [a.id, state, user.id, decision === 'return' ? reason : null]);
  await logEvent(db, a, `clearance_${state}`, user.id, {}, decision === 'confirm' ? 'Payment clearance confirmed: fully paid.' : reason);
}
