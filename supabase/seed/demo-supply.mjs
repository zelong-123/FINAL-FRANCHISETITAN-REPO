// Fresh supply requests with today's dates, one for each step of the workflow, on the database in .env.
// Requests nobody touched for 3 days are closed the normal way (cancelled with a reason, or delivered and
// received); nothing is deleted. Running it again only fills the steps that are missing.
//
//   node supabase/seed/backup-tables.mjs pre-supply     1. backup first
//   npm run demo:supply                                 2. dry run: does everything, prints it, rolls back
//   npm run demo:supply -- --apply                      3. for real (one transaction: all or nothing)
//
// Reads SUPABASE_DB_URL, VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env (never commit them).
import fs from 'node:fs';
import postgres from 'postgres';
import { postgresDb } from '../functions/api/lib/db.ts';
import { supabaseFiles } from '../functions/api/services/supabaseFiles.ts';
import { freshSupply } from './demo/freshSupply.ts';

const apply = process.argv.includes('--apply');
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
for (const key of ['SUPABASE_DB_URL', 'VITE_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) if (!env[key]) throw new Error(`${key} is missing in .env`);
if (apply && !fs.existsSync('backup')) throw new Error('No backup/ folder: run  node supabase/seed/backup-tables.mjs pre-supply  first.');
const realFiles = supabaseFiles(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const files = apply ? realFiles : { ...realFiles, put: async () => {}, remove: async () => {} }; // a dry run uploads nothing
const db = postgresDb(postgres, env.SUPABASE_DB_URL, { max: 1, ssl: 'require' });
const ROLLBACK = Symbol('dry run');
try {
  await db.tx(async (tx) => {
    const r = await freshSupply(tx, files, (line) => console.log(`  ${line}`));
    console.log(`Closed ${r.closed} old request(s); made ${Object.keys(r.made).length} new one(s)${r.kept.length ? `; already fresh: ${r.kept.join(', ')}` : ''}.`);
    for (const s of r.skipped) console.log(`  left as it is: ${s}`);
    if (!apply) throw ROLLBACK;
  });
  if (apply) console.log('Applied.');
} catch (error) {
  if (error !== ROLLBACK) { console.error(`Stopped: ${error?.message ?? error}. Nothing was changed.`); process.exitCode = 1; }
  else console.log('Dry run only: nothing was changed. Add --apply to run it for real.');
} finally {
  await db.close();
}
