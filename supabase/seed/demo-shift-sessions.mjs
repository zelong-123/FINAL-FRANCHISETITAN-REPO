// Moves the demo's still-open Orientation & Tasting / Crew training sessions (not logged, already
// started) ahead by whole weeks, on the database in .env, so they are not all "Log overdue".
// Logged, Did Not Attend and cancelled sessions keep their dates; Wendy Chua stays as the overdue example.
// Also: older-demo applicants count their days in stage from their last change, not from the seeding day,
// then most get 1 to 5 days in their stage, so only the Overdue/Stalled examples are late.
// Branches get one recent physical count equal to their stock, so they are not all "29 days ago".
// Run it again the day before the redefense: the days keep counting, and 7 days turns Overdue.
//
//   npm run demo:shift                 dry run: prints what would move, changes nothing
//   npm run demo:shift -- --apply      for real (one transaction)
//
// Reads SUPABASE_DB_URL from .env (server-side only; never commit it).
import fs from 'node:fs';
import postgres from 'postgres';
import { postgresDb } from '../functions/api/lib/db.ts';
import { confirmDemoEmails, fixStageDates, LATE_EXAMPLES, moveDemoEmails, setDemoStageDays, shiftOpenSessions } from './demo/shiftSessions.ts';
import { addRecentCounts } from './demo/recentCounts.ts';

const apply = process.argv.includes('--apply');
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
if (!env.SUPABASE_DB_URL) throw new Error('SUPABASE_DB_URL is missing in .env');
const db = postgresDb(postgres, env.SUPABASE_DB_URL, { max: 1, ssl: 'require' });
const ROLLBACK = Symbol('dry run');
try {
  await db.tx(async (tx) => {
    const r = await shiftOpenSessions(tx);
    const dated = await fixStageDates(tx);
    console.log(`Days in stage fixed for ${dated} older-demo applicant(s).`);
    const staged = await setDemoStageDays(tx);
    for (const x of staged) console.log(`  ${x.name} (${x.stage}): ${x.from} -> ${x.to} days in stage`);
    console.log(`Days in stage set for ${staged.length} applicant(s); late examples: ${Object.entries(LATE_EXAMPLES).map(([n, d]) => `${n} ${d} d`).join(', ')}.`);
    console.log(`Demo emails moved from @gmail.com to @demo.example.com: ${await moveDemoEmails(tx)} record(s).`);
    const confirmed = await confirmDemoEmails(tx);
    console.log(`Email confirmed for ${confirmed.length} endorsed demo lead(s)${confirmed.length ? `: ${confirmed.join(', ')}` : ''}.`);
    const counted = await addRecentCounts(tx);
    for (const x of counted) console.log(`  ${x.name}: last count ${x.from ?? 'never'} -> ${x.to} day(s) ago (${x.materials} materials, no change in stock)`);
    console.log(`Recent physical count added for ${counted.length} branch(es).`);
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
