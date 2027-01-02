// LOCAL-ONLY: the whole system's sample data for `npm run dev:api` (the in-memory PGlite API).
// It rebuilds, on the local database, what the live demo has, then runs the live demo seed on it:
//   1. the Products catalogue from supabase/seed/products.csv (replaceProducts.ts);
//   2. the accounts the live demo expects: Herald Sales, the four demo branch owners, Ceejay and
//      John Rey (active franchisees with a branch each, as on live);
//   3. branch materials and recipes from the catalogue (seedBranchActivity, through the API);
//   4. the defense demo (supabase/seed/demo): branches, supply requests, warehouse, sales,
//      forecasting, and the inquiries and applicants of the older process.
// The redesign sample (redesignDemo.ts) runs after this, in tools/dev-api.mjs.
// It refuses any database that is not this process's in-memory PGlite.
import { readFileSync } from 'node:fs';
import type { Db, Row } from '../functions/api/lib/db.ts';
import type { FileStore } from '../functions/api/lib/env.ts';
import { replaceProducts } from './replaceProducts.ts';
import { seedBranchActivity } from './branchActivity.ts';
import { seedDefenseDemo } from './demo/index.ts';
import { assignPublicCode } from '../functions/api/services/users.ts';

type PG = { dataDir?: string };

const ROLE_IDS = { sales: 2, franchisee: 5 } as const;
/** email, name, phone, role, and for franchisees: brand, branch name, city, province, opened. */
const ACCOUNTS: [string, string, string, 'sales' | 'franchisee', string?, string?, string?, string?][] = [
  ['heraldc3.23@gmail.com', 'Herald Sales', '09184560323', 'sales'],
  ['kkopi@demo.herald.local', 'Angela Reyes', '09184560001', 'franchisee', 'Kkopi', 'Kkopi Makati', 'Makati', 'NCR'],
  ['godo@demo.herald.local', 'Christine Bautista', '09184560002', 'franchisee', 'GoDo', 'GoDo San Pedro', 'San Pedro', 'Laguna'],
  ['lapasta@demo.herald.local', 'Katrina Flores', '09184560003', 'franchisee', 'La Pasta', 'La Pasta Antipolo', 'Antipolo', 'Rizal'],
  ['dailydash@demo.herald.local', 'Jasmine Villanueva', '09184560004', 'franchisee', 'Daily Dash', 'Daily Dash Taguig', 'Taguig', 'NCR'],
  ['cj@gmail.com', 'Ceejay Francisco', '09184560005', 'franchisee', 'Daily Dash', 'Daily Dash Las Piñas', 'Las Piñas', 'NCR'],
  ['johnreycarillo@gmail.com', 'John Rey Carillo', '09184560006', 'franchisee', 'Daily Dash', 'Daily Dash Muntinlupa', 'Muntinlupa', 'NCR'],
];

export async function addAccounts(db: Db, log: (s: string) => void) {
  const brands = await db.query(`select id, name from brands`);
  const brandId = (name: string) => Number(brands.find((b: Row) => b.name.toLowerCase() === name.toLowerCase())?.id);
  for (const [email, name, phone, role, brand, branch, city, province] of ACCOUNTS) {
    const [exists] = await db.query(`select id from users where lower(email) = $1`, [email]);
    if (exists) continue;
    const [user] = await db.query(
      `insert into users (role_id, full_name, email, phone, account_status, email_verified_at) values ($1, $2, $3, $4, 'active', now()) returning id`,
      [ROLE_IDS[role], name, email, phone],
    );
    await assignPublicCode(db, 'users', 'user_code', 'USR', Number(user.id));
    if (role !== 'franchisee') { log(`account ${email}`); continue; }
    const [a] = await db.query(
      `insert into applicants (user_id, preferred_brand_id, full_name, email, phone, address, status, application_date, approved_at)
       values ($1, $2, $3, $4, $5, $6, 'active_franchisee', now() - interval '60 days', now() - interval '30 days') returning id`,
      [user.id, brandId(brand!), name, email, phone, `${city}, ${province}`],
    );
    await assignPublicCode(db, 'applicants', 'applicant_code', 'APL', Number(a.id));
    const [f] = await db.query(
      `insert into franchisees (applicant_id, user_id, business_name, franchise_status, approval_date) values ($1, $2, $3, 'active', current_date - 30) returning id`,
      [a.id, user.id, branch],
    );
    await db.query(
      `insert into franchise_locations (franchisee_id, brand_id, name, type, address, city, province, region, contact_number, is_active, is_demo)
       values ($1, $2, $3, 'franchise', $4, $5, $6, 'NCR', $7, true, false)`,
      [f.id, brandId(brand!), branch, `${city}, ${province}`, city, province, phone],
    );
    log(`franchisee ${email} · ${branch}`);
  }
}

/** Ceejay and John Rey keep their accounts as they are; like on the live site, each one started as an inquiry. */
async function addMissingInquiries(db: Db) {
  // On the live site both are handled by Sales User.
  await db.query(`update applicants set assigned_sales_user_id = u.id, assigned_sales_at = applicants.application_date from users u
    where lower(u.email) = 'sales@franchisetitan.local' and applicants.assigned_sales_user_id is null and applicants.status = 'active_franchisee' and applicants.archived_at is null`);
  for (const a of await db.query(`select * from applicants where status = 'active_franchisee' and inquiry_id is null and archived_at is null order by id`)) {
    const [first, ...rest] = String(a.full_name).split(' ');
    const [i] = await db.query(
      `insert into franchise_inquiries (lead_name, first_name, last_name, email, phone, source, preferred_brand_id, status, converted_from_status, residence_location, inquiry_date, encoded_by_user_id, created_at, updated_at, status_changed_at)
       select $1, $2, $3, $4, $5, 'facebook', $6, 'converted', 'endorsed', $7, ($8::timestamptz - interval '3 days')::date, u.id, $8::timestamptz - interval '3 days', $8, $8
       from users u join roles r on r.id = u.role_id where r.name = 'marketing' order by u.id limit 1 returning id`,
      [a.full_name, first, rest.join(' '), a.email, a.phone, a.preferred_brand_id, a.residence_location ? JSON.stringify(a.residence_location) : null, a.application_date ?? a.created_at],
    );
    await assignPublicCode(db, 'franchise_inquiries', 'lead_code', 'LD', Number(i.id));
    await db.query(`update applicants set inquiry_id = $2 where id = $1`, [a.id, i.id]);
  }
}

export async function seedLocalFull(pg: PG, db: Db, files: FileStore, link: () => Promise<void>, log: (s: string) => void = () => {}) {
  if (!pg || pg.dataDir) throw new Error('seedLocalFull runs only on the in-memory PGlite database of npm run dev:api.');
  const t = Date.now();
  const csv = readFileSync(new URL('./products.csv', import.meta.url), 'utf8');
  await db.tx((tx) => replaceProducts(tx, csv));
  log('Products catalogue loaded');
  await db.tx((tx) => addAccounts(tx, log));
  await link();
  await seedBranchActivity(db, { log: () => {} });
  log('Branch materials and recipes ready');
  await db.tx((tx) => seedDefenseDemo(tx, files, () => {}));
  await db.tx(addMissingInquiries);
  log(`Defense demo data ready (${Math.round((Date.now() - t) / 1000)} s)`);
}
