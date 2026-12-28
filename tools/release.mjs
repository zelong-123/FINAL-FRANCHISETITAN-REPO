// The whole deploy after a pull request is merged, in one command:
//
//   npm run release
//
// It stops at the first problem, and nothing after that point is done. In order:
//   1. the branch you are on must already be merged; it switches to main and pulls;
//   2. library and API tests;
//   3. backup of every table (backup/, on this computer only);
//   4. the new migrations: listed first, then applied;
//   5. the API (tools/deploy-api.mjs, which also verifies the live code);
//   6. a DRY RUN of demo:shift and demo:supply: they change nothing. To apply one: npm run demo:supply -- --apply
// Everything shown is also saved in release.log (not committed).
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const LOG = 'release.log';
const win = process.platform === 'win32';
const say = (text) => { console.log(text); appendFileSync(LOG, `${text}\n`); };
class Stop extends Error {}
const stop = (message) => { throw new Stop(message); };
const quiet = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', shell: win && cmd !== 'git', maxBuffer: 64 << 20 });
const git = (...args) => {
  const r = quiet('git', args);
  if (r.status !== 0) stop(`git ${args.join(' ')}: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
};
/** Runs a step: its output shows here and goes to the log. */
const run = (cmd, args, env = {}) => new Promise((resolve, reject) => {
  const child = spawn(cmd, args, { stdio: ['inherit', 'pipe', 'pipe'], shell: win, env: { ...process.env, ...env } });
  child.stdout.on('data', (d) => { process.stdout.write(d); appendFileSync(LOG, d); });
  child.stderr.on('data', (d) => { process.stderr.write(d); appendFileSync(LOG, d); });
  child.on('error', reject);
  child.on('close', resolve);
});
const must = async (what, cmd, args, env) => { if (await run(cmd, args, env) !== 0) stop(`${what} failed.`); };

/** Migrations in the repository that the database does not have yet. */
function pendingMigrations() {
  const r = quiet('npx', ['supabase', 'migration', 'list', '--linked']);
  if (r.status !== 0) stop(`could not list the migrations: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`);
  const json = /\{[\s\S]*"migrations"[\s\S]*\}/.exec(r.stdout);
  const rows = json
    ? JSON.parse(json[0]).migrations.map((m) => ({ local: m.local || '', remote: m.remote || '' }))
    : r.stdout.split('\n').map((l) => l.split('|').map((c) => c.replace(/[`\s]/g, ''))).filter((c) => c.length >= 2 && /^\d{14}$/.test(c[0] || c[1])).map((c) => ({ local: c[0], remote: c[1] }));
  if (!rows.length) stop('could not read the migration list.');
  const unknown = rows.filter((m) => m.remote && !m.local).map((m) => m.remote);
  if (unknown.length) stop(`the database has migrations that are not in main: ${unknown.join(', ')}. Tell Claude first.`);
  return rows.filter((m) => m.local && !m.remote).map((m) => m.local);
}

writeFileSync(LOG, `Release started ${new Date().toISOString()}\n`);
let at = 'start';
const step = (text) => { at = text; say(`\n=== ${text} ===`); };
try {
  step('1/6 Is it merged?');
  if (!existsSync('.env') || !/^SUPABASE_DB_URL=./m.test(readFileSync('.env', 'utf8'))) stop('SUPABASE_DB_URL is missing in .env.');
  const dirty = git('status', '--porcelain', '--untracked-files=all');
  if (dirty) stop(`there are files that are not committed:\n${dirty}`);
  git('fetch', 'origin', 'main', '--quiet');
  const branch = git('branch', '--show-current');
  if (branch !== 'main') {
    const merged = quiet('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main']).status === 0 || quiet('git', ['diff', '--quiet', 'HEAD', 'origin/main']).status === 0;
    if (!merged) stop(`"${branch}" is not in main yet. Merge its pull request on GitHub, then run this again.`);
    const lock = quiet('git', ['rev-parse', 'HEAD:package-lock.json']).stdout.trim();
    git('checkout', 'main');
    git('merge', '--ff-only', 'origin/main');
    if (git('rev-parse', 'HEAD:package-lock.json') !== lock) await must('npm install', 'npm', ['ci']);
  } else git('merge', '--ff-only', 'origin/main');
  const head = git('rev-parse', 'HEAD');
  if (head !== git('rev-parse', 'origin/main')) stop('main on this computer has commits that are not on GitHub.');
  say(`main is ${head.slice(0, 7)}`);

  step('2/6 Tests (about 5 minutes)');
  await must('The library tests', 'npm', ['run', 'test:lib']);
  await must('The API tests', 'npm', ['run', 'test:api']);

  step('3/6 Backup');
  await must('The backup', 'node', ['supabase/seed/backup-tables.mjs', `before-${head.slice(0, 7)}`]);

  step('4/6 Migrations');
  const pending = pendingMigrations();
  if (!pending.length) say('Nothing new for the database.');
  else {
    say(`New: ${pending.join(', ')}`);
    await must('The migration check', 'npx', ['supabase', 'db', 'push', '--linked', '--dry-run']);
    await must('The migration', 'npx', ['supabase', 'db', 'push', '--linked', '--yes']);
    const left = pendingMigrations();
    if (left.length) stop(`still not applied: ${left.join(', ')}`);
  }

  step('5/6 API');
  await must('The API deploy', 'node', ['--no-warnings', 'tools/deploy-api.mjs'], { RELEASE_TESTED: head });

  step('6/6 Demo data, dry run only');
  await must('The demo:shift dry run', 'npm', ['run', 'demo:shift']);
  try { await must('The demo:supply dry run', 'npm', ['run', 'demo:supply']); } catch (error) { say(`Not a problem for the release: ${error?.message ?? error}`); }

  say(`\nDONE. Live is ${head.slice(0, 7)}. Tell Claude: "tapos na ang release".`);
} catch (error) {
  say(`\nSTOPPED at "${at}": ${error?.message ?? error}\nThe steps after this one were not done. Tell Claude: "huminto ang release".`);
  process.exitCode = 1;
}
