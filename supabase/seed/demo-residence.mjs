// Gives every lead and applicant without a current residence a random city and province, on the database in .env.
// Records that already have one are never changed. See supabase/seed/demo/residences.ts.
//
//   npm run demo:residence                 dry run: prints what would be filled, changes nothing
//   npm run demo:residence -- --apply      for real: a backup first, then one transaction
//
// Reads SUPABASE_DB_URL from .env (server-side only; never commit it).
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { postgresDb } from '../functions/api/lib/db.ts';
import { fillResidences } from './demo/residences.ts';

const apply = process.argv.includes('--apply');
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
if (!env.SUPABASE_DB_URL) throw new Error('SUPABASE_DB_URL is missing in .env');
const db = postgresDb(postgres, env.SUPABASE_DB_URL, { max: 1, ssl: 'require' });
const ROLLBACK = Symbol('dry run');
try {
  if (apply) {
    // backup/ is git-ignored: it holds personal data, never commit it.
    const dir = path.join('backup', `before-residence-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'franchise_inquiries.json'), JSON.stringify(await db.query('select id, lead_name, residence_location from franchise_inquiries order by id'), null, 1));
    fs.writeFileSync(path.join(dir, 'applicants.json'), JSON.stringify(await db.query('select id, full_name, residence_location from applicants order by id'), null, 1));
    console.log(`Backup written to ${dir}`);
  }
  await db.tx(async (tx) => {
    const filled = await fillResidences(tx);
    for (const x of filled) console.log(`  ${x.kind} #${x.id} ${x.name}: ${x.place}${x.how === 'sample' ? '' : ` (same as the ${x.how})`}`);
    console.log(`Current residence filled for ${filled.filter((x) => x.kind === 'lead').length} lead(s) and ${filled.filter((x) => x.kind === 'applicant').length} applicant(s).`);
    if (!apply) throw ROLLBACK;
  });
  console.log('Applied.');
} catch (error) {
  if (error !== ROLLBACK) { console.error(`Stopped: ${error?.message ?? error}. Nothing was changed.`); process.exitCode = 1; }
  else console.log('Dry run only: nothing was changed. The places are picked again at random on --apply.');
} finally {
  await db.close();
}
