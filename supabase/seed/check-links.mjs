// Does every record agree with the next one? Inquiry → applicant → franchisee → branch → branch inventory →
// supply requests → forecast, for real and demo records alike (the checks: supabase/seed/linkCheck.ts).
// It only reads, inside a read-only transaction: nothing can be changed.
//
//   npm run check:links                        the database in .env
//   npm run check:links -- --backup <folder>   a folder made by backup-tables.mjs, loaded in memory (no internet)
//   npm run check:links -- --backup <folder> --repaired   the same copy after the repairs of this version
//   npm run check:links -- --local             the local sample data
//
// The full list is also written to backup/link-check.txt (git-ignored: it has names).
import fs from 'node:fs';
import path from 'node:path';
import { checkLinks, report } from './linkCheck.ts';

const args = process.argv.slice(2);
const backup = args.includes('--backup') ? args[args.indexOf('--backup') + 1] : null;

async function inMemory() {
  const { createTestPg, pgliteDb } = await import('../../tests/support/testDb.ts');
  const pg = await createTestPg({ seed: !backup });
  const db = pgliteDb(pg);
  if (!backup) {
    const { linkSeedUsers, fakeAuth } = await import('../../tests/support/fakeAuth.ts');
    const { memoryFiles } = await import('../../tests/support/harness.ts');
    const { seedLocalFull } = await import('./localFull.ts');
    const auth = fakeAuth(db);
    await linkSeedUsers(db, auth, 'Password123!');
    await seedLocalFull(pg, db, memoryFiles(), () => linkSeedUsers(db, auth, 'Password123!'), () => {});
    return { db, close: () => pg.close() };
  }
  await pg.exec(`set session_replication_role = replica`); // the rows are loaded as they are, in any order
  const known = new Set((await pg.query(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows.map((r) => r.table_name));
  for (const file of fs.readdirSync(backup).filter((f) => f.endsWith('.json') && f !== '_manifest.json')) {
    const table = file.slice(0, -5);
    if (!known.has(table)) { console.log(`Skipped ${table}: not in this version.`); continue; }
    const rows = JSON.parse(fs.readFileSync(path.join(backup, file), 'utf8'));
    await pg.exec(`delete from public."${table}"`);
    for (let i = 0; i < rows.length; i += 4000) {
      await pg.query(`insert into public."${table}" overriding system value select * from jsonb_populate_recordset(null::public."${table}", $1::jsonb)`, [JSON.stringify(rows.slice(i, i + 4000))]);
    }
  }
  await pg.exec(`set session_replication_role = default; analyze`);
  if (args.includes('--repaired')) {
    await pg.exec(`do $$ declare r record; begin for r in select table_name t, pg_get_serial_sequence('public.' || quote_ident(table_name), 'id') s from information_schema.columns where table_schema = 'public' and column_name = 'id' loop
      if r.s is not null then execute format('select setval(%L, coalesce((select max(id) from public.%I), 0) + 1, false)', r.s, r.t); end if; end loop; end $$`);
    await pg.exec(fs.readFileSync('supabase/migrations/20270102000002_branch_records_connected.sql', 'utf8'));
    const { connectDeliveries } = await import('./demo/fillRequests.ts');
    console.table(await db.tx((tx) => connectDeliveries(tx)));
  }
  return { db, close: () => pg.close() };
}

async function live() {
  const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
  if (!env.SUPABASE_DB_URL) throw new Error('SUPABASE_DB_URL is missing in .env');
  const { default: postgres } = await import('postgres');
  const { postgresDb } = await import('../functions/api/lib/db.ts');
  return postgresDb(postgres, env.SUPABASE_DB_URL, { max: 1, ssl: 'require' });
}

let found;
if (backup || args.includes('--local')) {
  const { db, close } = await inMemory();
  found = await checkLinks(db);
  await close();
} else {
  const db = await live();
  try { await db.tx(async (tx) => { await tx.query('set transaction read only'); found = await checkLinks(tx); }); } finally { await db.close(); }
}
console.log(report(found));
if (fs.existsSync('backup')) {
  fs.writeFileSync('backup/link-check.txt', `${new Date().toISOString()}\n${report(found, Infinity)}\n`);
  console.log('\nFull list: backup/link-check.txt');
}
if (found.some((f) => f.level === 'problem')) process.exitCode = 2;
