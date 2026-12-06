// Moves the demo's still-open Orientation & Tasting / Crew training sessions (not logged, already
// started) ahead by whole weeks, on the database in .env, so they are not all "Log overdue".
// Logged, Did Not Attend and cancelled sessions keep their dates; Wendy Chua stays as the overdue example.
//
//   npm run demo:shift                 dry run: prints what would move, changes nothing
//   npm run demo:shift -- --apply      for real (one transaction)
//
// Reads SUPABASE_DB_URL from .env (server-side only; never commit it).
import fs from 'node:fs';
import postgres from 'postgres';
import { postgresDb } from '../functions/api/lib/db.ts';
import { shiftOpenSessions } from './demo/shiftSessions.ts';

const apply = process.argv.includes('--apply');
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
if (!env.SUPABASE_DB_URL) throw new Error('SUPABASE_DB_URL is missing in .env');
const db = postgresDb(postgres, env.SUPABASE_DB_URL, { max: 1, ssl: 'require' });
const ROLLBACK = Symbol('dry run');
try {
  await db.tx(async (tx) => {
    const r = await shiftOpenSessions(tx);
    console.log(r.weeks ? `Open sessions moved ${r.weeks} week(s) ahead: ${r.activities} bookings, ${r.sessions} sessions.` : 'Nothing to move: no open session has passed.');
    if (!apply) throw ROLLBACK;
  });
  if (apply) console.log('Applied.');
} catch (error) {
  if (error !== ROLLBACK) { console.error(`Stopped: ${error?.message ?? error}. Nothing was changed.`); process.exitCode = 1; }
  else console.log('Dry run only: nothing was changed. Add --apply to run it for real.');
} finally {
  await db.close();
}
