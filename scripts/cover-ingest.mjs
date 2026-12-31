// Turns a session folder of sleeve photos into a review sheet and, with --publish, puts the confirmed fronts on
// the covers host, archives their photos there and adds them to data/cover-overrides.json. It never changes a
// photo, commits or pushes.
//
//   npm run covers -- <folder> [--folder "Crate 07"]
//   npm run covers -- <folder> --confirm all | --confirm 1,2
//   npm run covers -- <folder> --set 3=<release_id>   --skip 4   --swap 5
//   npm run covers -- <folder> --publish
//   npm run covers -- <folder> --rotate IMG_0001=180   --retake IMG_0001=IMG_0031
//
// The session folder holds the photos (front then back, in filename order) and, optionally, a full Discogs
// collection export (otherwise the newest in data/collection/ is read). The script adds session.json (its
// decisions) and work/ (crops and review.html). macOS only; needs the Xcode command line tools.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'csv-parse/sync';
import { isLp } from '../src/lib/collection.js';
import { COVER_HOST } from '../src/lib/covers.js';
import * as ingest from '../src/lib/coveringest.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repeated = { type: 'string', multiple: true, default: [] };
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { folder: { type: 'string' }, confirm: repeated, set: repeated, skip: repeated, swap: repeated, rotate: repeated, retake: repeated, publish: { type: 'boolean' } },
});
if (positionals.length !== 1) {
  console.error('usage: npm run covers -- <session folder> [options]  (see scripts/cover-ingest.mjs)');
  process.exit(1);
}
const dir = path.resolve(positionals[0]);
const work = path.join(dir, 'work');
fs.mkdirSync(work, { recursive: true });

const sessionPath = path.join(dir, 'session.json');
const session = fs.existsSync(sessionPath) ? JSON.parse(fs.readFileSync(sessionPath, 'utf8')) : ingest.emptySession();
if (values.folder !== undefined) session.folder = values.folder || null;

const EXPORT = /^Robarnold-collection-.*\.csv$/;
const newestExport = from => fs.readdirSync(from).filter(name => EXPORT.test(name)).sort().map(name => path.join(from, name)).at(-1);
const csv = newestExport(dir) ?? newestExport(path.join(repo, 'data/collection'));
const releases = [...new Map(parse(fs.readFileSync(csv, 'utf8'), { columns: true, skip_empty_lines: true })
  .filter(isLp).map(record => [record.release_id, record])).values()];

const files = fs.readdirSync(dir);
const assignment = (flag, text) => {
  const parts = text.split('=');
  if (parts.length !== 2) throw new Error(`--${flag} takes a=b, not ${text}`);
  return parts;
};
for (const text of values.retake) ingest.retake(session, files, ...assignment('retake', text));
ingest.prune(session, files);
const leftover = ingest.addPairs(session, files);
for (const n of values.swap) ingest.swap(session, n);
for (const text of values.rotate) ingest.rotate(session, files, ...assignment('rotate', text));
for (const n of values.skip) ingest.skip(session, n);
for (const text of values.set) ingest.setRelease(session, ...assignment('set', text), releases);

const save = () => {
  fs.writeFileSync(`${sessionPath}.tmp`, JSON.stringify(session, null, 1));
  fs.renameSync(`${sessionPath}.tmp`, sessionPath);
};

// Compile the helper when its source is newer, then scan only the photos that changed.
const source = path.join(repo, 'scripts/cover-scan.swift');
const scanner = path.join(work, 'cover-scan');
const modified = file => fs.statSync(file).mtimeMs;
if (!fs.existsSync(scanner) || modified(scanner) < modified(source)) {
  console.log('compiling the scanner...');
  execFileSync('swiftc', ['-O', source, '-o', scanner], { stdio: 'inherit' });
}
for (const file of session.pairs.flatMap(pair => [pair.front, pair.back])) {
  const photo = session.photos[file] ?? {};
  const stat = fs.statSync(path.join(dir, file));
  const key = `${stat.size}:${stat.mtimeMs}:${photo.rotate ?? 0}:${modified(source)}`;
  if (photo.key === key && fs.existsSync(path.join(work, `${file}.jpg`))) continue;
  console.log(`scanning ${file}`);
  const out = execFileSync(scanner, [path.join(dir, file), path.join(work, `${file}.jpg`), String(photo.rotate ?? 0)], { encoding: 'utf8' });
  session.photos[file] = { ...photo, ...JSON.parse(out), key };
  save();
}

let report = ingest.review(session, releases);
if (values.confirm.length) {
  const which = values.confirm.join(',');
  ingest.confirm(session, which === 'all' ? 'all' : which.split(','), report.rows);
  report = ingest.review(session, releases);
}
save();

// --- The review sheet -------------------------------------------------------------------------------------

const escape = text => String(text ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const describe = release => `${release.Artist} :: ${release.Title} :: ${release['Catalog#']} :: ${release.CollectionFolder} :: ${release.release_id}`;
const card = row => `<section class="${row.status}${row.flags.length ? ' flagged' : ''}">
<h2>${row.n}. ${escape(row.status)}</h2>
<div>${row.photos.map(photo => `<figure><img src="${escape(encodeURIComponent(`${photo.file}.jpg`))}" alt=""><figcaption>${escape(photo.file)}</figcaption></figure>`).join('')}</div>
<p>${row.release ? escape(describe(row.release)) : 'no name'}</p>
${row.flags.map(flag => `<p class="flag">! ${escape(flag)}</p>`).join('')}
${row.status !== 'confirmed' && row.others.length ? `<p class="other">or: ${row.others.map(other => escape(describe(other))).join('<br>or: ')}</p>` : ''}
</section>`;
const sheet = path.join(work, 'review.html');
fs.writeFileSync(sheet, `<!doctype html><meta charset="utf-8"><title>Cover review</title>
<style>body{font:13px monospace;display:flex;flex-wrap:wrap;gap:12px;margin:12px}section{width:520px;border:2px solid #999;padding:8px}
.confirmed{border-color:#2a2}.flagged{border-color:#c00}.skipped{opacity:.4}div{display:flex;gap:8px}figure{margin:0;width:256px}
img{width:256px;height:256px;object-fit:contain;background:#f0f}.flag{color:#c00}.other{color:#666}</style>
${report.rows.map(card).join('\n')}
${report.unshot.length ? `<section><h2>In the folder, not shot (${report.unshot.length})</h2>${report.unshot.map(release => `<p>${escape(describe(release))}</p>`).join('')}</section>` : ''}
`);

console.log(`\nexport: ${path.basename(csv)}${session.folder ? `, folder "${session.folder}"` : ''}`);
for (const row of report.rows) {
  const name = row.release ? `${row.release.Artist} :: ${row.release.Title}` : '-';
  console.log(`${String(row.n).padStart(3)} ${row.status.padEnd(9)} ${name}${row.flags.length ? `  ! ${row.flags.join('; ')}` : ''}`);
}
if (leftover) console.log(`\n${leftover} has no partner and was left out`);
console.log(`\nreview: ${pathToFileURL(sheet).href}`);

// --- Publishing -------------------------------------------------------------------------------------------

if (values.publish) {
  const host = process.env.REFRESH_HOST ?? 'dinkyboi';
  const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' });
  const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const { ready, held } = ingest.publishable(report.rows);
  for (const { n, why } of held) console.log(`not publishing pair ${n}: ${why}`);
  if (!ready.length) {
    console.log('nothing to publish: confirm some pairs first');
    process.exit(0);
  }

  // A release logged since the repo's export needs the newer export first, or the build rejects its override.
  const known = () => new Set(parse(fs.readFileSync(newestExport(path.join(repo, 'data/collection')), 'utf8'), { columns: true, skip_empty_lines: true }).map(r => r.release_id));
  const missing = () => ready.filter(row => !known().has(row.release.release_id));
  if (missing().length && path.dirname(csv) === dir) {
    fs.copyFileSync(csv, path.join(repo, 'data/collection', path.basename(csv)));
    execFileSync('npm', ['run', 'refresh'], { cwd: repo, stdio: 'inherit' });
  }
  if (missing().length) throw new Error(`Not in data/collection/: ${missing().map(row => row.release.release_id).join(', ')}. Add a newer export and run npm run refresh.`);

  const overridesPath = path.join(repo, 'data/cover-overrides.json');
  const overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf8'));
  const out = path.join(work, 'publish');
  fs.mkdirSync(out, { recursive: true });
  for (const row of ready) {
    const id = row.release.release_id;
    if (!/^\d+$/.test(id)) throw new Error(`Pair ${row.n}: unexpected release id ${id}`);
    const front = row.photos[0];
    const sized = size => path.join(out, `${row.n}-${size}.jpg`);
    run(scanner, [path.join(dir, front.file), path.join(out, `${row.n}-check.jpg`), String(front.rotate ?? 0), '250', sized(250), '500', sized(500)]);
    const hash = sha256(sized(500)).slice(0, 16);

    for (const size of [250, 500]) {
      run('scp', ['-q', sized(size), `${host}:covers/out/img/${hash}-${size}.jpg`]);
      const served = Buffer.from(await (await fetch(`${COVER_HOST}/img/${hash}-${size}.jpg`)).arrayBuffer());
      if (!served.equals(fs.readFileSync(sized(size)))) throw new Error(`Pair ${row.n}: ${COVER_HOST} is not serving the ${size} px image`);
    }

    // Both photos, untouched, named by content so nothing archived is ever overwritten.
    const archive = `covers/originals/${id}`;
    run('ssh', [host, `mkdir -p ${archive}`]);
    for (const [side, photo] of [['front', row.photos[0]], ['back', row.photos[1]]]) {
      const local = path.join(dir, photo.file), digest = sha256(local);
      const name = `${side}-${digest.slice(0, 16)}`;
      const remote = `${archive}/${name}${path.extname(photo.file).toLowerCase()}`;
      run('scp', ['-pq', local, `${host}:${remote}`]);
      if (!run('ssh', [host, `sha256sum ${remote}`]).startsWith(digest)) throw new Error(`${photo.file} did not arrive intact`);
      const record = path.join(out, `${name}.json`);
      fs.writeFileSync(record, JSON.stringify({ releaseId: id, side, sha256: digest, original: photo.file, cover: side === 'front' ? hash : undefined }, null, 1));
      run('scp', ['-q', record, `${host}:${archive}/${name}.json`]);
    }

    overrides[id] = hash;
    fs.writeFileSync(overridesPath, `${JSON.stringify(overrides, null, 1)}\n`);
    session.pairs.find(pair => pair.n === row.n).published = hash;
    save();
    console.log(`published ${String(row.n).padStart(3)} ${row.release.Artist} :: ${row.release.Title} (${hash})`);
  }
  console.log('\nnext: npm test, npm run build, then commit data/cover-overrides.json and push');
}
