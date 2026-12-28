// Fills the current residence (Province + City/Municipality) of every lead and applicant that has none,
// each with a place picked at random across the country. Existing residences are never changed.
// An applicant and its inquiry always get the same place.
import type { Db, Row } from '../../functions/api/lib/db.ts';

/** "City|Province", the PSGC names. More of Luzon, where the branches are, and the rest from Visayas and Mindanao. */
export const PLACES = [
  'Quezon City|Metro Manila (NCR)', 'City of Manila|Metro Manila (NCR)', 'Makati City|Metro Manila (NCR)', 'Pasig City|Metro Manila (NCR)', 'Taguig City|Metro Manila (NCR)',
  'Caloocan City|Metro Manila (NCR)', 'Marikina City|Metro Manila (NCR)', 'Parañaque City|Metro Manila (NCR)', 'Las Piñas City|Metro Manila (NCR)', 'Valenzuela City|Metro Manila (NCR)',
  'Bacoor City|Cavite', 'Imus City|Cavite', 'Dasmariñas City|Cavite', 'Biñan City|Laguna', 'Calamba City|Laguna', 'Santa Rosa City|Laguna', 'Antipolo City|Rizal',
  'Lipa City|Batangas', 'Batangas City|Batangas', 'Lucena City|Quezon', 'Malolos City|Bulacan', 'Meycauayan City|Bulacan', 'San Fernando City|Pampanga', 'Angeles City|Pampanga',
  'Cabanatuan City|Nueva Ecija', 'Tarlac City|Tarlac', 'Olongapo City|Zambales', 'Balanga City|Bataan', 'Baguio City|Benguet', 'Dagupan City|Pangasinan', 'Laoag City|Ilocos Norte',
  'Vigan City|Ilocos Sur', 'Tuguegarao City|Cagayan', 'Naga City|Camarines Sur', 'Legazpi City|Albay', 'Puerto Princesa City|Palawan',
  'Cebu City|Cebu', 'Mandaue City|Cebu', 'Iloilo City|Iloilo', 'Bacolod City|Negros Occidental', 'Tacloban City|Leyte', 'Tagbilaran City|Bohol',
  'Davao City|Davao del Sur', 'Cagayan De Oro City|Misamis Oriental', 'General Santos City|South Cotabato', 'Butuan City|Agusan del Norte',
];
const NOTE = 'Sample residence for a record that had none.';
export type Filled = { kind: 'lead' | 'applicant'; id: number; name: string; place: string; how: 'sample' | 'inquiry' | 'applicant' };

export async function fillResidences(db: Db, random: () => number = Math.random): Promise<Filled[]> {
  const cities = await db.query(`select c.code, c.name, p.code as province_code, p.name as province from psgc_cities c join psgc_provinces p on p.code = c.province_code where c.selectable`);
  const byName = new Map(cities.map((c: Row) => [`${c.name}|${c.province}`, c]));
  const places = PLACES.map((key) => byName.get(key)).filter(Boolean) as Row[];
  if (!places.length) throw new Error('The PSGC tables are empty on this database: push the migrations first.');
  // A shuffled deck: every place is used once before any repeats.
  let deck: Row[] = [];
  const draw = () => {
    if (!deck.length) { deck = [...places]; for (let i = deck.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } }
    const c = deck.pop()!;
    return { province_code: c.province_code, province: c.province, city_code: c.code, city: c.name, barangay: null, street: null };
  };
  const has = (loc: Row | null) => Boolean(loc?.city_code);
  const out: Filled[] = [];
  const save = async (table: 'franchise_inquiries' | 'applicants', model: string, row: Row, loc: Row, how: Filled['how']) => {
    await db.query(`update ${table} set residence_location = $2 where id = $1`, [row.id, JSON.stringify(loc)]);
    await db.query(`insert into audit_logs (user_id, action, auditable_type, auditable_id, old_values, new_values, created_at) values (null, 'data.residence_filled', $1, $2, $3, $4, now())`,
      [model, row.id, JSON.stringify({ residence_location: row.residence_location ?? null }), JSON.stringify({ residence_location: loc, note: NOTE })]);
    out.push({ kind: table === 'applicants' ? 'applicant' : 'lead', id: Number(row.id), name: row.name, place: `${loc.city}, ${loc.province}`, how });
  };
  const applicants = await db.query(`select id, full_name as name, inquiry_id, residence_location from applicants order by id`);
  const ofInquiry = new Map(applicants.filter((a: Row) => a.inquiry_id).map((a: Row) => [Number(a.inquiry_id), a]));
  const known = new Map<number, Row>();
  for (const i of await db.query(`select id, lead_name as name, residence_location from franchise_inquiries order by id`)) {
    const linked = ofInquiry.get(Number(i.id));
    if (!has(i.residence_location)) {
      const own = has(linked?.residence_location) ? linked!.residence_location : null;
      const loc = own ?? draw();
      await save('franchise_inquiries', 'App\\Models\\FranchiseInquiry', i, loc, own ? 'applicant' : 'sample');
      known.set(Number(i.id), loc);
    } else known.set(Number(i.id), i.residence_location);
  }
  for (const a of applicants) {
    if (has(a.residence_location)) continue;
    const from = a.inquiry_id ? known.get(Number(a.inquiry_id)) : null;
    await save('applicants', 'App\\Models\\Applicant', a, from ?? draw(), from ? 'inquiry' : 'sample');
  }
  return out;
}
