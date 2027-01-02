// Records the days the branches have no production for, up to yesterday, on the database in .env:
// production, stock received and physical counts for every branch with recipes, each with its own pattern.
// Then the completed supply request of each delivery, in the branch, the request records and the warehouse.
// It only adds. Days that already have production stay as they are, and nothing is changed or deleted.
// Run it again any day: it adds only the days still missing. Today is left for the real records.
//
//   node supabase/seed/backup-tables.mjs pre-fill      1. backup first
//   npm run demo:fill                                  2. dry run: does everything, prints it, rolls back
//   npm run demo:fill -- --apply                       3. for real (one transaction: all or nothing)
//
// Reads SUPABASE_DB_URL from .env (server-side only; never commit it).
import fs from 'node:fs';
import postgres from 'postgres';
import { postgresDb } from '../functions/api/lib/db.ts';
import { fillMissingDays } from './demo/fillDays.ts';
import { connectDeliveries } from './demo/fillRequests.ts';

const apply = process.argv.includes('--apply');
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
if (!env.SUPABASE_DB_URL) throw new Error('SUPABASE_DB_URL is missing in .env');
if (apply && !(fs.existsSync('backup') && fs.readdirSync('backup').some((d) => d.startsWith('pre-fill')))) throw new Error('No backup yet: run  node supabase/seed/backup-tables.mjs pre-fill  first.');
const db = postgresDb(postgres, env.SUPABASE_DB_URL, { max: 1, ssl: 'require' });
const ROLLBACK = Symbol('dry run');
try {
  await db.tx(async (tx) => {
    console.table(await fillMissingDays(tx));
    const requests = await connectDeliveries(tx);
    console.log(requests.length ? '\nSupply requests added for the stock those days received:' : '\nEvery delivery already has its supply request.');
    if (requests.length) console.table(requests);
    if (!apply) throw ROLLBACK;
  });
  if (apply) console.log('Applied.');
} catch (error) {
  if (error !== ROLLBACK) { console.error(`Stopped: ${error?.message ?? error}. Nothing was changed.`); process.exitCode = 1; }
  else console.log('Dry run only: nothing was changed. Add --apply to run it for real.');
} finally {
  await db.close();
}
