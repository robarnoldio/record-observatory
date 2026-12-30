// One command to bring the site's data up to date after a new Discogs collection export:
//
//   npm run refresh                 # everything below
//   npm run refresh -- --dry-run    # report what would change; write nothing
//   npm run refresh -- --wait 600   # wait up to 10 minutes for the cover sync (default 180; 0 = don't wait)
//   npm run refresh -- --no-covers  # enrichment only
//
// Steps (the data host is dinkyboi, over ssh; see README, "Refreshing the data"):
//   1. take the newest CSV in data/collection/
//   2. enrichment: flag the collection's releases in the Discogs database, export, copy
//      data/discogs-enrichment.json back
//   3. covers: write the worklist, make sure the cover sync is running on the host (it never runs twice),
//      wait for it a while, then copy back whatever data/covers.json it has so far
//   4. build and test
//   5. report what changed
// It is safe to run again: a long cover sync keeps going between runs and each run picks up its progress.
// It commits and pushes nothing.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HOST = process.env.REFRESH_HOST ?? 'dinkyboi';
const OBS = 'observatory', COVERS = 'covers'; // directories under the host's home
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const withCovers = !args.includes('--no-covers');
const waitSeconds = args.includes('--wait') ? Number(args[args.indexOf('--wait') + 1]) : 180;

const say = text => console.log(text);
const step = text => console.log(`\n== ${text}`);
const fail = text => { console.error(`\nrefresh stopped: ${text}\nNothing was committed. data/ may be partly updated; \`git status\` shows what.`); process.exit(1); };
const ssh = command => execFileSync('ssh', [HOST, command], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const scpTo = (local, remote) => execFileSync('scp', ['-q', local, `${HOST}:${remote}`]);
const scpFrom = (remote, local) => execFileSync('scp', ['-q', `${HOST}:${remote}`, local]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'refresh-'));
const readCsv = file => parse(fs.readFileSync(file, 'utf8'), { columns: true, bom: true, skip_empty_lines: true });
const isLp = row => /\bLP\b/.test(row.Format ?? '');

try {
  // 1. the CSV
  step('Collection export');
  const csvDir = path.join(ROOT, 'data/collection');
  const csvs = fs.readdirSync(csvDir).filter(name => /^Robarnold-collection-.*\.csv$/.test(name)).sort();
  if (!csvs.length) fail('no export CSV in data/collection/');
  const newest = csvs.at(-1), previous = csvs.at(-2);
  const rows = readCsv(path.join(csvDir, newest));
  say(`${newest}: ${rows.length} rows${previous ? ` (previous: ${previous})` : ''}`);
  if (previous) {
    const before = new Set(readCsv(path.join(csvDir, previous)).map(row => row.release_id));
    const now = new Set(rows.map(row => row.release_id));
    const added = rows.filter(row => !before.has(row.release_id));
    const removed = readCsv(path.join(csvDir, previous)).filter(row => !now.has(row.release_id));
    say(`added ${added.length}, removed ${removed.length}`);
    for (const row of added) say(`  + ${row.release_id}  ${row.Artist} — ${row.Title} [${row.Format}]${isLp(row) ? '' : '  (not an LP: not shown on the site)'}`);
    for (const row of removed) say(`  - ${row.release_id}  ${row.Artist} — ${row.Title} [${row.Format}]`);
  }

  // 2. enrichment
  step(`Enrichment (${HOST}:~/${OBS})`);
  scpTo(path.join(csvDir, newest), `${OBS}/`);
  scpTo(path.join(ROOT, 'scripts/discogs-flag.py'), `${OBS}/`);
  scpTo(path.join(ROOT, 'scripts/discogs-export.py'), `${OBS}/`);
  const flag = ssh(`cd ~/${OBS} && python3 discogs-flag.py observatory.db ${newest}${dryRun ? '' : ' --apply'}`);
  say(flag.trim());
  if (dryRun) { say('\nDry run: stopped before writing anything.'); process.exit(0); }
  ssh(`cd ~/${OBS} && python3 discogs-export.py observatory.db enrichment.json`);
  const enrichment = path.join(tmp, 'enrichment.json');
  scpFrom(`${OBS}/enrichment.json`, enrichment);
  const parsed = JSON.parse(fs.readFileSync(enrichment, 'utf8'));
  fs.copyFileSync(enrichment, path.join(ROOT, 'data/discogs-enrichment.json'));
  say(`data/discogs-enrichment.json updated (${Object.keys(parsed.releases ?? parsed).length} entries)`);

  // 3. covers
  let syncNote = 'covers skipped (--no-covers)';
  if (withCovers) {
    step(`Covers (${HOST}:~/${COVERS})`);
    const worklist = path.join(tmp, 'worklist.json');
    const made = spawnSync('node', ['scripts/cover-worklist.mjs'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (made.status !== 0) fail(`the worklist failed:\n${made.stderr}`);
    fs.writeFileSync(worklist, made.stdout);
    say(made.stderr.trim());
    const total = JSON.parse(made.stdout).length;
    scpTo(worklist, `${COVERS}/worklist.json`);
    scpTo(path.join(ROOT, 'scripts/cover-sync.py'), `${COVERS}/`);
    const running = () => ssh("pgrep -f '[c]over-sync.py' || true").trim() !== '';
    const looked = () => Number(ssh(`python3 -c "import json,os;print(len(json.load(open(os.path.expanduser('~/${COVERS}/out/state.json')))))"`).trim());
    if (running()) say('The cover sync is already running; leaving it alone.');
    else {
      const agent = ssh(`cat ~/${COVERS}/user-agent.txt 2>/dev/null || true`).trim();
      if (!agent) fail(`~/${COVERS}/user-agent.txt on ${HOST} is missing: put MusicBrainz's "App/version ( contact )" string in it (README, "Refreshing the data").`);
      ssh(`cd ~/${COVERS} && setsid nohup python3 cover-sync.py worklist.json out --db ~/${OBS}/observatory.db --user-agent "$(cat user-agent.txt)" </dev/null >> sync.log 2>&1 &`);
      say('Started the cover sync.');
    }
    const deadline = Date.now() + waitSeconds * 1000;
    while (running() && Date.now() < deadline) {
      process.stdout.write(`\r  waiting for the cover sync: ${looked()} of ${total} albums looked up   `);
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
    process.stdout.write('\r' + ' '.repeat(70) + '\r');
    const stillRunning = running();
    syncNote = stillRunning
      ? `the cover sync is still running (${looked()} of ${total} albums looked up); run \`npm run refresh\` again later to pick up more covers`
      : `the cover sync is finished (${looked()} of ${total} albums looked up)`;
    scpFrom(`${COVERS}/out/covers.json`, path.join(tmp, 'covers.json'));
    JSON.parse(fs.readFileSync(path.join(tmp, 'covers.json'), 'utf8'));
    fs.copyFileSync(path.join(tmp, 'covers.json'), path.join(ROOT, 'data/covers.json'));
    say(`data/covers.json updated; ${syncNote}`);
  }

  // 4. build and test
  step('Build and tests');
  for (const [label, command] of [['build', ['run', 'build']], ['tests', ['test']]]) {
    const result = spawnSync('npm', command, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const tail = (result.stdout + result.stderr).trim().split('\n').slice(-6).join('\n');
    if (result.status !== 0) fail(`${label} failed:\n${tail}`);
    say(`${label}: ok  (${tail.split('\n').filter(line => /page\(s\) built|^ℹ (pass|fail)/.test(line)).join('; ')})`);
  }

  // 5. report
  step('Report');
  say(execFileSync('git', ['status', '--short'], { cwd: ROOT, encoding: 'utf8' }).trim() || '(no changes)');
  say(`\n${syncNote}`);
  say('Review the changes, then commit (the CSV, data/discogs-enrichment.json and data/covers.json) and push.');
} catch (error) {
  fail(error.stderr?.toString() || error.message);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
