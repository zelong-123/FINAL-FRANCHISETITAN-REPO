// Requirements per stage: the assigned Sales user submits each item (data + files), Admin
// Accepts it or Returns it with a reason. Only Admin and the assigned Sales user see the files.
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../lib/env.ts';
import type { Db, Row } from '../lib/db.ts';
import { abort, fail, insertRow, ok, routeId, updateRow } from '../lib/http.ts';
import { readInput, validate } from '../lib/validate.ts';
import { downloadDocument, MAX_UPLOAD_KB, sniffFileType, storeDocument } from '../lib/files.ts';
import { assertFilesOpened, recordAdminView, viewedIds } from '../services/documentViews.ts';
import { requireFound, role, roleName } from '../lib/middleware.ts';
import { audit } from '../services/users.ts';
import { notifyRoles } from '../services/notifications.ts';
import { APPLICANT_MODEL } from '../services/applicantModel.ts';
import { fileRef, logEvent } from '../services/applicantStage.ts';
import { assertAssignedSales, notifyAssignedSales, requireReason } from '../services/accountability.ts';
import { formatLocation, sameCity } from '../services/psgc.ts';
import {
  legacyStage, readLocationFields, loadRequirementRows, loiRequirement, readFields, REQUIREMENT_MODEL, REQUIREMENT_STAGES, requirementDef, requirementsConfig, REQUIREMENTS,
} from '../services/requirements.ts';

export const requirementRoutes = new Hono<AppEnv>();
const staff = role('admin', 'sales');
const admin = role('admin');

const NAME = (expr: string) => `(select jsonb_build_object('id', u.id, 'full_name', u.full_name) from users u where u.id = ${expr})`;

const loadApplicant = async (c: Context<AppEnv>): Promise<Row> => {
  const [a] = await c.get('deps').db.query(`select * from applicants where id = $1`, [routeId(c, 'applicant')]);
  requireFound(a);
  if (roleName(c) === 'sales' && a.archived_at) abort(404, 'Record not found.');
  return a;
};
const loadDef = (c: Context<AppEnv>) => {
  const def = requirementDef(c.req.param('key') ?? '');
  if (!def) abort(404, 'Unknown requirement.');
  return def!;
};

/** Files are visible to Admin and the assigned Sales user only. */
export const canSeeRequirementFiles = (user: Row, a: Row) => user.role?.name === 'admin'
  || (user.role?.name === 'sales' && Number(a.assigned_sales_user_id) === Number(user.id));

/**
 * Proposed site: the formatted location, the prefill (the applicant's preferred franchise location,
 * none when there is no preferred location yet) and the non-blocking "different from preferred" note.
 */
function siteLocation(a: Row, row: Row | undefined): Row {
  const preferred = !a.no_preferred_location && a.preferred_location?.city_code ? a.preferred_location : null;
  const site = row?.data?.location ?? null;
  const different = Boolean(site?.city_code && preferred && !sameCity(site, preferred));
  return {
    location_text: formatLocation(site) ?? (row?.data?.address ? String(row.data.address) : null),
    location_prefill: preferred ? { province_code: preferred.province_code, province: preferred.province, city_code: preferred.city_code, city: preferred.city } : null,
    preferred_location_text: preferred ? formatLocation({ city: preferred.city, province: preferred.province }) : null,
    location_note: different ? `Different from preferred location (${formatLocation({ city: preferred.city, province: preferred.province })})` : null,
  };
}

/** The requirements block of the applicant payload: config, every item, legacy flags, LOI. */
export async function requirementsPayload(db: Db, a: Row, user: Row): Promise<Row> {
  const rows = await db.query(
    `select r.*, ${NAME('r.submitted_by_user_id')} as submitted_by, ${NAME('r.reviewed_by_user_id')} as reviewed_by
     from applicant_requirements r where r.applicant_id = $1 order by r.id`, [a.id],
  );
  const showFiles = canSeeRequirementFiles(user, a);
  const files = showFiles && rows.length ? await db.query(
    `select id, documentable_id, type, original_name, mime_type, size_bytes, created_at, replaced_at, ${NAME('uploaded_by_user_id')} as uploaded_by
     from documents where documentable_type = $1 and documentable_id = any($2::bigint[]) and removed_at is null order by id`,
    [REQUIREMENT_MODEL, `{${rows.map((r) => r.id).join(',')}}`],
  ) : [];
  // Admin must open every current file before Accept: each file says whether this Admin opened it.
  if (user.role?.name === 'admin') {
    const opened = await viewedIds(db, files.map((d) => Number(d.id)), Number(user.id));
    for (const d of files) d.viewed_by_me = opened.has(Number(d.id));
  }
  const items = REQUIREMENTS.map((def) => {
    const row = rows.find((r) => r.requirement_key === def.key);
    return {
      key: def.key, stage: def.stage, label: def.label, status: row?.status ?? 'pending', data: row?.data ?? {},
      submitted_by: row?.submitted_by ?? null, submitted_at: row?.submitted_at ?? null,
      reviewed_by: row?.reviewed_by ?? null, reviewed_at: row?.reviewed_at ?? null, return_reason: row?.return_reason ?? null,
      // Admin sees only the current files; Sales keeps the replaced ones as history, marked Replaced.
      files: showFiles ? files.filter((d) => row && Number(d.documentable_id) === Number(row.id) && (user.role?.name === 'sales' || !d.replaced_at)) : null,
      ...(def.fields.some((f) => f.type === 'location') ? siteLocation(a, row) : {}),
    };
  });
  const summary: Row = {};
  for (const stage of Object.keys(REQUIREMENT_STAGES)) {
    const own = items.filter((i) => i.stage === stage);
    summary[stage] = {
      complete: own.every((i) => i.status === 'accepted'),
      missing: own.filter((i) => i.status !== 'accepted').map((i) => i.label),
      legacy: legacyStage(a, stage, rows),
      open: a.status === REQUIREMENT_STAGES[stage].applicant_status && !a.archived_at,
    };
  }
  return { config: { stages: REQUIREMENT_STAGES, requirements: await requirementsConfig(db) }, items, summary, loi: await loiRequirement(db, a, user.role?.name === 'admin' ? Number(user.id) : null), files_visible: showFiles };
}

/** Uploaded files for one file slot: one or several (`key` or `key[]`), type and size checked. */
async function filesFor(input: Row, slot: { key: string; label: string; accept: string; multiple?: boolean }): Promise<File[]> {
  const raw = input[slot.key] ?? input[`${slot.key}[]`];
  const list = (Array.isArray(raw) ? raw : raw === undefined || raw === null || raw === '' ? [] : [raw]).filter((f) => f instanceof File) as File[];
  if (!slot.multiple && list.length > 1) fail(slot.key, `Attach only one file for ${slot.label}.`);
  const allowed = slot.accept.split(',');
  for (const file of list) {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    if (!allowed.includes(ext)) fail(slot.key, `${slot.label} must be a ${allowed.join(', ').toUpperCase()} file.`);
    if (file.size / 1024 > MAX_UPLOAD_KB) fail(slot.key, `${slot.label} may not be larger than ${MAX_UPLOAD_KB / 1024} MB.`);
    // The contents must really be what the name says: a renamed file is refused.
    const real = await sniffFileType(file);
    const expected = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg';
    if (real !== expected) fail(slot.key, `${slot.label} "${file.name}" is not a real ${ext.toUpperCase()} file (its contents do not match its type).`);
  }
  return list;
}

/** Sales submits (or corrects and resubmits) one requirement. */
requirementRoutes.post('/applicants/:applicant/requirements/:key', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  const def = loadDef(c);
  const user = c.get('user');
  if (roleName(c) !== 'sales') abort(403, 'Only the assigned Sales user submits requirements. Admin reviews them.');
  await assertAssignedSales(c, a);
  const stage = REQUIREMENT_STAGES[def.stage];
  if (a.archived_at || a.status !== stage.applicant_status) fail('requirement', `${def.label} is submitted at the ${stage.label} stage.`);
  const [current] = await db.query(`select * from applicant_requirements where applicant_id = $1 and requirement_key = $2`, [a.id, def.key]);
  if (current?.status === 'accepted') fail('requirement', `${def.label} is already Accepted.`);
  if (current?.status === 'submitted') fail('requirement', `${def.label} is waiting for Admin review.`);

  const input = await readInput(c);
  // The interviewer is always the signed-in Sales user (panel note): nobody records an interview in
  // another person's name. If someone else interviewed, they log it from their own account.
  if (def.key === 'initial_interview') input.interviewer = String(user.full_name ?? '');
  const choices = def.key === 'initial_interview' ? { interviewer: [{ value: String(user.full_name ?? ''), label: String(user.full_name ?? '') }] } : {};
  const data = { ...readFields(def, input, choices), ...(await readLocationFields(db, def, input)) };
  const uploads: Record<string, File[]> = {};
  for (const slot of def.files) uploads[slot.key] = await filesFor(input, slot);
  const existing = current ? await db.query(
    `select id, type, original_name from documents where documentable_type = $1 and documentable_id = $2 and replaced_at is null and removed_at is null`, [REQUIREMENT_MODEL, current.id],
  ) : [];
  // A resubmission after a Return starts clean: the files Admin returned are not kept, so required files must be attached again.
  const kept = current?.status === 'returned' ? [] : existing;
  for (const slot of def.files) {
    if (slot.required && !uploads[slot.key].length && !kept.some((d) => d.type === slot.key)) fail(slot.key, `Attach the ${slot.label.toLowerCase()}.`);
  }

  const { row, stored } = await db.tx(async (tx) => {
    const now = new Date();
    const saved = current
      ? (await updateRow(tx, 'applicant_requirements', current.id, { status: 'submitted', data, submitted_by_user_id: user.id, submitted_at: now, reviewed_by_user_id: null, reviewed_at: null, return_reason: null }))!
      : await insertRow(tx, 'applicant_requirements', { applicant_id: a.id, requirement_key: def.key, stage: def.stage, status: 'submitted', data, submitted_by_user_id: user.id, submitted_at: now });
    const added: Row[] = [];
    const swapped: Row[] = [];
    if (current?.status === 'returned' && existing.length) {
      await tx.query(`update documents set replaced_at = now() where id = any($1::bigint[])`, [`{${existing.map((d) => d.id).join(',')}}`]);
      swapped.push(...existing);
    }
    for (const slot of def.files) {
      const files = uploads[slot.key];
      if (!files.length) continue;
      const old = current?.status === 'returned' ? [] : existing.filter((d) => d.type === slot.key);
      for (const file of files) added.push(await storeDocument(c, tx, file, `applicants/${a.id}/requirements/${def.key}`, { type: REQUIREMENT_MODEL, id: saved.id }, slot.key));
      if (old.length) {
        await tx.query(`update documents set replaced_at = now(), replaced_by_document_id = $1 where id = any($2::bigint[])`, [added[added.length - 1].id, `{${old.map((d) => d.id).join(',')}}`]);
        swapped.push(...old);
      }
    }
    await logEvent(tx, a, current ? 'requirement_resubmitted' : 'requirement_submitted', user.id, { requirement_key: def.key, requirement_id: saved.id }, null, {
      step: def.key,
      old_values: current ? { status: current.status, data: current.data } : { status: 'pending' },
      new_values: { status: 'submitted', data },
      attachments: [...added.map(fileRef), ...swapped.map((d) => ({ ...fileRef(d), state: 'replaced' }))] as Row[],
    });
    await audit(c, tx, 'applicant.requirement_submitted', { type: APPLICANT_MODEL, id: a.id }, current ?? null, { requirement_key: def.key, data, document_ids: added.map((d) => d.id) });
    return { row: saved, stored: added };
  });
  await notifyRoles(db, ['admin'], 'requirement_submitted', 'Requirement submitted',
    `${user.full_name} submitted "${def.label}" for ${a.full_name}. Review it: Accept or Return.`, { applicant_id: a.id, requirement_key: def.key }, user);
  return ok(c, { ...row, files: stored }, `${def.label} sent to Admin for review.`, 201);
});

/** Admin accepts a submitted requirement. */
requirementRoutes.post('/applicants/:applicant/requirements/:key/accept', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  const def = loadDef(c);
  if (roleName(c) !== 'admin') abort(403, 'Only Admin can accept a requirement. Sales cannot verify its own submission.');
  const user = c.get('user');
  const v = await validate(db, await readInput(c), { note: ['nullable', 'string', 'max:2000'] });
  const note = v.note ? String(v.note).trim() || null : null;
  const [current] = await db.query(`select * from applicant_requirements where applicant_id = $1 and requirement_key = $2`, [a.id, def.key]);
  if (!current || current.status !== 'submitted') fail('requirement', `${def.label} has no submission waiting for review.`);
  await assertFilesOpened(db, { model: REQUIREMENT_MODEL, ownerId: Number(current.id) }, Number(user.id), 'requirement', `accept ${def.label}`);
  await db.tx(async (tx) => {
    await updateRow(tx, 'applicant_requirements', current.id, { status: 'accepted', reviewed_by_user_id: user.id, reviewed_at: new Date(), return_reason: null });
    await logEvent(tx, a, 'requirement_accepted', user.id, { requirement_key: def.key, requirement_id: current.id }, note, {
      step: def.key, old_values: { status: 'submitted' }, new_values: { status: 'accepted' },
    });
    await audit(c, tx, 'applicant.requirement_accepted', { type: APPLICANT_MODEL, id: a.id }, { status: 'submitted' }, { requirement_key: def.key, status: 'accepted' });
  });
  await notifyAssignedSales(db, a, 'requirement_accepted', 'Requirement accepted', `Admin accepted "${def.label}" for ${a.full_name}.`, { requirement_key: def.key }, user);
  return ok(c, await requirementsPayload(db, a, user), `${def.label} accepted.`);
});

/** Admin returns a submitted requirement with a reason; Sales corrects and resubmits. */
requirementRoutes.post('/applicants/:applicant/requirements/:key/return', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  const def = loadDef(c);
  if (roleName(c) !== 'admin') abort(403, 'Only Admin can return a requirement.');
  const user = c.get('user');
  const v = await validate(db, await readInput(c), { reason: ['nullable', 'string', 'max:2000'] });
  const [current] = await db.query(`select * from applicant_requirements where applicant_id = $1 and requirement_key = $2`, [a.id, def.key]);
  if (!current || current.status !== 'submitted') fail('requirement', `${def.label} has no submission waiting for review.`);
  const reason = requireReason(v.reason, 'reason', 'a return reason');
  await db.tx(async (tx) => {
    await updateRow(tx, 'applicant_requirements', current.id, { status: 'returned', reviewed_by_user_id: user.id, reviewed_at: new Date(), return_reason: reason });
    await logEvent(tx, a, 'requirement_returned', user.id, { requirement_key: def.key, requirement_id: current.id }, reason, {
      step: def.key, old_values: { status: 'submitted' }, new_values: { status: 'returned' },
    });
    await audit(c, tx, 'applicant.requirement_returned', { type: APPLICANT_MODEL, id: a.id }, { status: 'submitted' }, { requirement_key: def.key, status: 'returned', reason });
  });
  await notifyAssignedSales(db, a, 'requirement_returned', 'Requirement returned', `Admin returned "${def.label}" for ${a.full_name}: ${reason}`, { requirement_key: def.key }, user);
  return ok(c, await requirementsPayload(db, a, user), `${def.label} returned to Sales.`);
});

/** Admin re-opens an Accepted requirement so it can be reviewed again (reason required). */
requirementRoutes.post('/applicants/:applicant/requirements/:key/reopen', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  const def = loadDef(c);
  if (roleName(c) !== 'admin') abort(403, 'Only Admin can re-open a requirement.');
  const user = c.get('user');
  const v = await validate(db, await readInput(c), { reason: ['nullable', 'string', 'max:2000'] });
  const [current] = await db.query(`select * from applicant_requirements where applicant_id = $1 and requirement_key = $2`, [a.id, def.key]);
  if (!current || current.status !== 'accepted') fail('requirement', `${def.label} is not Accepted.`);
  const reason = requireReason(v.reason, 'reason', 'a reason to re-open');
  await db.tx(async (tx) => {
    await updateRow(tx, 'applicant_requirements', current.id, { status: 'submitted', reviewed_by_user_id: null, reviewed_at: null });
    await logEvent(tx, a, 'requirement_reopened', user.id, { requirement_key: def.key, requirement_id: current.id }, reason, {
      step: def.key, old_values: { status: 'accepted' }, new_values: { status: 'submitted' },
    });
    await audit(c, tx, 'applicant.requirement_reopened', { type: APPLICANT_MODEL, id: a.id }, { status: 'accepted' }, { requirement_key: def.key, status: 'submitted', reason });
  });
  return ok(c, await requirementsPayload(db, a, user), `${def.label} re-opened for review.`);
});

/** Admin removes a requirement file. Soft delete (kept as removed) and only while the item is not Accepted. */
requirementRoutes.delete('/applicants/:applicant/requirements/:key/documents/:document', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  const def = loadDef(c);
  const user = c.get('user');
  if (!canSeeRequirementFiles(user, a)) abort(403, 'Only Admin and the assigned Sales user can remove requirement files.');
  if (roleName(c) === 'sales') await assertAssignedSales(c, a);
  const [current] = await db.query(`select * from applicant_requirements where applicant_id = $1 and requirement_key = $2`, [a.id, def.key]);
  if (!current || current.status === 'accepted') fail('requirement', `${def.label} is Accepted. Re-open it before removing a file.`);
  const [d] = await db.query(
    `select d.* from documents d join applicant_requirements r on r.id = d.documentable_id
     where d.id = $1 and d.documentable_type = $2 and r.applicant_id = $3 and r.requirement_key = $4`,
    [routeId(c, 'document'), REQUIREMENT_MODEL, a.id, def.key],
  );
  requireFound(d);
  if (d.removed_at) return ok(c, await requirementsPayload(db, a, user), 'File was already removed.');
  await db.query(`update documents set removed_at = now(), removed_by_user_id = $1 where id = $2`, [user.id, d.id]);
  await audit(c, db, 'applicant.requirement_file_removed', { type: APPLICANT_MODEL, id: a.id }, { document_id: d.id, original_name: d.original_name }, { requirement_key: def.key });
  return ok(c, await requirementsPayload(db, a, user), `${d.original_name} removed.`);
});

/** A requirement file: Admin and the assigned Sales user only (never Marketing or the branch). */
requirementRoutes.get('/applicants/:applicant/requirements/:key/documents/:document/download', staff, async (c) => {
  const { db } = c.get('deps');
  const a = await loadApplicant(c);
  const def = loadDef(c);
  if (!canSeeRequirementFiles(c.get('user'), a)) abort(403, 'Only Admin and the assigned Sales user can open requirement files.');
  const [d] = await db.query(
    `select d.* from documents d join applicant_requirements r on r.id = d.documentable_id
     where d.id = $1 and d.documentable_type = $2 and r.applicant_id = $3 and r.requirement_key = $4`,
    [routeId(c, 'document'), REQUIREMENT_MODEL, a.id, def.key],
  );
  const response = await downloadDocument(c, requireFound(d));
  await recordAdminView(db, c.get('user'), d, response);
  return response;
});
