// LOI, application form and franchise agreement: built from Admin's templates and the applicant's
// data, signed on the Applicant link, and stored as a locked snapshot (exact text + SHA-256 + signature).
import type { Db, Row } from '../../lib/db.ts';
import { fail, manilaToday } from '../../lib/http.ts';
import { formatLocation } from '../psgc.ts';
import { sha256 } from './mailer.ts';

export const KIND_LABEL: Record<string, string> = { loi: 'Letter of Intent', application: 'Application form', agreement: 'Franchise agreement' };

export async function activeTemplate(db: Db, kind: string): Promise<Row> {
  const [row] = await db.query(`select * from document_templates where kind = $1 and is_active order by version desc limit 1`, [kind]);
  if (!row) fail('template', `No active ${kind} template. Admin sets it in Admin Settings.`);
  return row;
}

const dateText = (d: Date) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }).format(d);

/** Placeholder values for one applicant. */
export async function fieldsFor(db: Db, a: Row, kind: string, version: number): Promise<Row> {
  const [brand] = a.preferred_brand_id ? await db.query(`select name from brands where id = $1`, [a.preferred_brand_id]) : [];
  const residence = a.residence_location ?? null;
  // The application (stage 3) now comes before the LOI: its home address fills in the city when the record has none.
  const [form] = await db.query(`select data from application_forms where applicant_id = $1`, [a.id]);
  const home = String(form?.data?.sections?.contact?.home_address ?? '').trim();
  return {
    applicant_name: a.full_name,
    applicant_city: [residence?.city, residence?.province].filter(Boolean).join(', ') || home || (kind === 'agreement' ? 'the address on the application form' : 'my city of residence'),
    brand: brand?.name ?? 'the chosen brand',
    site_address: formatLocation(a.site?.location) ?? 'the proposed site to be confirmed',
    signed_date: dateText(new Date()),
    signature: '(signed electronically)',
    reference: `${kind.toUpperCase()}-${String(a.applicant_code ?? a.id).replace(/^APL-/, '')}-v${version}`,
    required_payments: 'the franchise fee and the other payments the Franchisor lists',
  };
}

export const fill = (body: string, values: Row) => body.replace(/\{([a-z_]+)\}/g, (m, key) => (values[key] != null ? String(values[key]) : m));

export async function preview(db: Db, a: Row, kind: 'loi' | 'agreement'): Promise<Row> {
  const template = await activeTemplate(db, kind);
  const [{ v }] = await db.query(`select coalesce(max(version), 0) + 1 as v from signed_documents where applicant_id = $1 and kind = $2`, [a.id, kind]);
  const values = await fieldsFor(db, a, kind, Number(v));
  return { kind, title: KIND_LABEL[kind], body: fill(template.body, values), template_id: template.id, version: Number(v), reference: values.reference, signer_name: a.full_name };
}

/** A drawn signature: a PNG data URL of reasonable size with real strokes. */
export function checkSignature(png: unknown): string {
  const s = String(png ?? '');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s)) fail('signature', 'Draw your signature first.');
  if (s.length < 1500) fail('signature', 'The signature is empty. Draw it again.');
  if (s.length > 400_000) fail('signature', 'The signature image is too large. Clear and draw it again.');
  return s;
}

export async function storeSigned(db: Db, a: Row, kind: string, body: string, fields: Row): Promise<Row> {
  const [{ v }] = await db.query(`select coalesce(max(version), 0) + 1 as v from signed_documents where applicant_id = $1 and kind = $2`, [a.id, kind]);
  const [row] = await db.query(
    `insert into signed_documents (applicant_id, kind, version, template_id, body, body_sha256, signature_png, signer_name, signer_ip, signer_device, otp_contact, method, document_id, reference)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id, kind, version, signed_at, reference, method`,
    [a.id, kind, Number(v), fields.template_id ?? null, body, body ? await sha256(body) : null, fields.signature_png ?? null, fields.signer_name ?? a.full_name,
      fields.signer_ip ?? null, String(fields.signer_device ?? '').slice(0, 300) || null, fields.otp_contact ?? null, fields.method ?? 'esign', fields.document_id ?? null,
      fields.reference ?? `${kind.toUpperCase()}-${a.id}-v${v}`],
  );
  return row;
}

// ---- Application form: 9 sections, filled in by the applicant on the Applicant link ----
export const FORM_SECTIONS = [
  { key: 'personal', label: 'Personal details' },
  { key: 'contact', label: 'Contact' },
  { key: 'valid_id', label: 'Valid ID' },
  { key: 'site', label: 'Preferred location' },
  { key: 'experience', label: 'Business experience' },
  { key: 'funds', label: 'Source of funds' },
  { key: 'ownership', label: 'Ownership type' },
  { key: 'references', label: 'Character references' },
  { key: 'declaration', label: 'Declaration' },
];
export const FUND_SOURCES = ['Savings', 'Business income', 'Loan', 'Family support', 'Other'];
export const OWNERSHIP = ['Sole proprietor', 'Partnership', 'Corporation'];
export const ID_TYPES = ['PhilSys National ID', 'ePhilID', "Driver's license", 'Passport', 'UMID', 'Other government ID'];

const str = (v: unknown, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const PHONE = /^09\d{9}$/;

/** Franchisees sign contracts: 18 or older, counted in Manila. */
export function adultBirthdate(value: unknown, field: string): string {
  const v = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) fail(field, 'Enter the birthdate.');
  const [y, rest] = [Number(manilaToday().slice(0, 4)), manilaToday().slice(4)];
  if (v > `${y - 18}${rest}`) fail(field, 'The applicant must be at least 18 years old.');
  if (v < `${y - 100}${rest}`) fail(field, 'Check the birthdate: the year looks wrong.');
  return v;
}

/** Validates one section the applicant saves; returns the clean value. */
export function cleanSection(key: string, input: Row): Row {
  const need = (field: string, value: string, label: string, min = 2) => { if (value.length < min) fail(`${key}.${field}`, `Enter ${label}.`); return value; };
  switch (key) {
    case 'personal': return {
      birthdate: adultBirthdate(input.birthdate, `${key}.birthdate`),
      civil_status: need('civil_status', str(input.civil_status, 40), 'your civil status'),
      nationality: need('nationality', str(input.nationality, 60) || 'Filipino', 'your nationality'),
      occupation: need('occupation', str(input.occupation, 120), 'your occupation'),
    };
    case 'contact': {
      const phone = str(input.mobile, 20).replace(/\D/g, '');
      if (!PHONE.test(phone)) fail(`${key}.mobile`, 'Enter an 11-digit mobile number that starts with 09.');
      return { mobile: phone, viber: Boolean(input.viber), home_address: need('home_address', str(input.home_address, 255), 'your home address (street, barangay, city)', 8) };
    }
    case 'valid_id': return { done: true };
    case 'site': return { confirmed: Boolean(input.confirmed) || fail(`${key}.confirmed`, 'Confirm your preferred location.') };
    case 'experience': return {
      has_business: Boolean(input.has_business),
      business: str(input.business, 255),
      years: Math.max(0, Math.min(80, Number(input.years) || 0)),
      franchised_before: Boolean(input.franchised_before),
    };
    case 'funds': {
      const picked = (Array.isArray(input.sources) ? input.sources : []).map((s: unknown) => str(s, 40)).filter((s: string) => FUND_SOURCES.includes(s));
      if (!picked.length) fail(`${key}.sources`, 'Pick at least one source of funds.');
      return { sources: picked, note: str(input.note, 255) };
    }
    case 'ownership': {
      const type = str(input.type, 40);
      if (!OWNERSHIP.includes(type)) fail(`${key}.type`, 'Choose the ownership type.');
      const partners = type === 'Sole proprietor' ? [] : (Array.isArray(input.partners) ? input.partners : []).map((p: Row) => ({ name: str(p?.name, 120), share: str(p?.share, 20) })).filter((p: Row) => p.name);
      if (type !== 'Sole proprietor' && !partners.length) fail(`${key}.partners`, 'Add at least one partner or officer.');
      return { type, partners };
    }
    case 'references': {
      const refs = (Array.isArray(input.people) ? input.people : []).slice(0, 2).map((p: Row) => ({ name: str(p?.name, 120), relation: str(p?.relation, 60), mobile: str(p?.mobile, 20).replace(/\D/g, '') }));
      if (refs.length < 2 || refs.some((r: Row) => r.name.length < 2 || !PHONE.test(r.mobile))) fail(`${key}.people`, 'Give 2 references, each with a name and an 11-digit mobile number.');
      return { people: refs };
    }
    case 'declaration': return { agreed: Boolean(input.agreed) || fail(`${key}.agreed`, 'Tick the declaration to continue.') };
    default: return fail('section', 'Unknown section.');
  }
}

/** The text that is signed for the application form: every answer, in order. */
export function applicationText(a: Row, data: Row, id: Row | null, declaration: string): string {
  const s = data.sections ?? {};
  const lines = [
    `APPLICATION FORM — ${a.full_name} (${a.applicant_code ?? a.id})`, '',
    `Personal: birthdate ${s.personal?.birthdate ?? ''}; civil status ${s.personal?.civil_status ?? ''}; nationality ${s.personal?.nationality ?? ''}; occupation ${s.personal?.occupation ?? ''}`,
    `Contact: ${s.contact?.mobile ?? ''}${s.contact?.viber ? ' (Viber)' : ''}; ${a.email ?? ''}; home address ${s.contact?.home_address ?? ''}`,
    `Valid ID: ${id ? `${id.id_type} ${id.id_number} (${id.source === 'qr' ? 'read from the QR' : 'typed'})` : ''}`,
    `Preferred location: ${formatLocation(a.preferred_location) ?? formatLocation(a.site?.location) ?? ''} — confirmed`,
    `Business experience: ${s.experience?.has_business ? `${s.experience.business}, ${s.experience.years} years` : 'none'}; franchised before: ${s.experience?.franchised_before ? 'yes' : 'no'}`,
    `Source of funds: ${(s.funds?.sources ?? []).join(', ')}${s.funds?.note ? ` (${s.funds.note})` : ''}`,
    `Ownership: ${s.ownership?.type ?? ''}${(s.ownership?.partners ?? []).length ? ` — ${(s.ownership.partners as Row[]).map((p) => `${p.name}${p.share ? ` ${p.share}` : ''}`).join(', ')}` : ''}`,
    `References: ${(s.references?.people ?? []).map((p: Row) => `${p.name} (${p.relation}, ${p.mobile})`).join('; ')}`,
    '', `Declaration: ${declaration}`,
  ];
  return lines.join('\n');
}

// ---- Valid ID ----
const NAME_PART = (v: unknown) => str(v, 80).toUpperCase();
export function namesMatch(a: Row, last: string, first: string): boolean {
  const full = String(a.full_name ?? '').toUpperCase().replace(/[^A-ZÑ ]/g, ' ');
  return Boolean(last && first) && full.includes(NAME_PART(last)) && NAME_PART(first).split(' ').some((w) => w.length > 1 && full.includes(w));
}

/** PhilSys QR (card and ePhilID): JSON with n_f, n_m, n_l, n_s, bd, s, pcn, iss (tested Nov 29). */
export function readPhilsysQr(raw: unknown): Row {
  let j: Row;
  try { j = JSON.parse(String(raw ?? '')); } catch { return fail('qr', 'This QR is not a PhilSys ID QR. Upload a photo of the QR side, or type the ID details.'); }
  const pcn = str(j.pcn, 30).replace(/\D/g, '');
  if (!/^\d{12,16}$/.test(pcn) || !String(j.iss ?? '').includes('gov.ph')) fail('qr', 'This QR is not a PhilSys ID QR.');
  return {
    id_type: 'PhilSys National ID', id_number: pcn, last_name: NAME_PART(j.n_l), first_name: NAME_PART(j.n_f), middle_name: NAME_PART(j.n_m) || null,
    suffix: NAME_PART(j.n_s) || null, birthdate: j.bd ? adultBirthdate(j.bd, 'qr') : null, sex: str(j.s, 10) || null, source: 'qr',
  };
}
