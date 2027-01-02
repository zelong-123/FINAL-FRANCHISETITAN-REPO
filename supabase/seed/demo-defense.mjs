// Demo data for the redefense, on the database in .env (see supabase/seed/demo/defenseReady.ts):
// the papers of the stages the demo applicants already passed, new demo applicants ready at every stage,
// and a session on every working day of January 11 to 29, 2027. It only adds; booked sessions keep their dates.
// The days in the current stage are made fresh too (1 to 5), so only the late examples are late.
//
//   node supabase/seed/backup-tables.mjs pre-ready           1. backup first
//   npm run demo:ready                                       2. dry run: does everything, prints it, rolls back
//   npm run demo:ready -- --apply                            3. for real (one transaction: all or nothing)
//
// The day before the redefense, with its day and time. The demo sessions that are over and were never logged are
// logged as attended, and one Orientation and one Training move to that exact time:
//   npm run demo:ready -- --at "2027-01-19 14:00"            dry run
//   npm run demo:ready -- --at "2027-01-19 14:00" --apply    for real
//
// Reads SUPABASE_DB_URL, VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env (server-side only; never commit them).
import fs from 'node:fs';
import postgres from 'postgres';
import { postgresDb } from '../functions/api/lib/db.ts';
import { supabaseFiles } from '../functions/api/services/supabaseFiles.ts';
import { addReadyPeople, bookDefenseDays, context, fillPapers, placeAt, settlePast, uploadReadyFiles } from './demo/defenseReady.ts';
import { setDemoStageDays } from './demo/shiftSessions.ts';

const apply = process.argv.includes('--apply');
const i = process.argv.indexOf('--at');
const when = i > 0 ? /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/.exec([process.argv[i + 1], process.argv[i + 2]].join(' ').replace(/ ?--apply| ?undefined/g, '').trim()) : null;
if (i > 0 && !when) throw new Error('Write it as  --at "2027-01-19 14:00"');
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
for (const key of ['SUPABASE_DB_URL', 'VITE_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) if (!env[key]) throw new Error(`${key} is missing in .env`);
if (apply && !(fs.existsSync('backup') && fs.readdirSync('backup').some((d) => d.startsWith('pre-ready')))) throw new Error('No backup yet: run  node supabase/seed/backup-tables.mjs pre-ready  first.');

const realFiles = supabaseFiles(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const files = apply ? realFiles : { ...realFiles, put: async () => {} }; // a dry run uploads nothing
const db = postgresDb(postgres, env.SUPABASE_DB_URL, { max: 1, ssl: 'require' });
const ROLLBACK = Symbol('dry run');
const show = (title, rows, none) => { console.log(`\n${rows.length ? title : none}`); if (rows.length) console.table(rows); };
try {
  const images = await uploadReadyFiles(files);
  await db.tx(async (tx) => {
    const x = await context(tx, images);
    show('Papers filled for the stages already passed:', await fillPapers(x), 'Every demo applicant already has the papers of the stages passed.');
    show('New demo applicants:', await addReadyPeople(x), 'The new demo applicants are already there.');
    show('Sessions booked:', await bookDefenseDays(x), 'Every session is already booked.');
    if (when) {
      show('Sessions that were over and not logged:', await settlePast(x), 'No demo session is waiting to be logged.');
      show('For the redefense:', await placeAt(x, when[1], when[2]), '');
    }
    show('Days in stage made fresh (only the late examples stay late):', await setDemoStageDays(tx), 'Days in stage are fine.');
    if (!apply) throw ROLLBACK;
  });
  if (apply) console.log('\nApplied.');
} catch (error) {
  if (error !== ROLLBACK) { console.error(`\nStopped: ${error?.message ?? error}. Nothing was changed.`); process.exitCode = 1; }
  else console.log('\nDry run only: nothing was changed. Add --apply to run it for real.');
} finally {
  await db.close();
}
