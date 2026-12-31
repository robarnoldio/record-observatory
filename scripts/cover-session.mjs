// The files behind a cover session folder: its saved decisions, the collection export, the scans and publishing.
// Used by scripts/cover-ingest.mjs (command line) and scripts/cover-review.mjs (the review page).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';
import { isLp } from '../src/lib/collection.js';
import { COVER_HOST } from '../src/lib/covers.js';
import * as ingest from '../src/lib/coveringest.js';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPORT = /^Robarnold-collection-.*\.csv$/;
const newestExport = from => fs.readdirSync(from).filter(name => EXPORT.test(name)).sort().map(name => path.join(from, name)).at(-1);
const readCsv = file => parse(fs.readFileSync(file, 'utf8'), { columns: true, skip_empty_lines: true });

export function openSession(dir) {
  const work = path.join(dir, 'work');
  fs.mkdirSync(work, { recursive: true });
  const sessionPath = path.join(dir, 'session.json');
  const csv = newestExport(dir) ?? newestExport(path.join(repo, 'data/collection'));
  const releases = [...new Map(readCsv(csv).filter(isLp).map(record => [record.release_id, record])).values()];

  const source = path.join(repo, 'scripts/cover-scan.swift');
  const scanner = path.join(work, 'cover-scan');
  const modified = file => fs.statSync(file).mtimeMs;
  if (!fs.existsSync(scanner) || modified(scanner) < modified(source)) {
    console.log('compiling the scanner...');
    execFileSync('swiftc', ['-O', source, '-o', scanner], { stdio: 'inherit' });
  }

  const load = () => ({ ...ingest.emptySession(), ...(fs.existsSync(sessionPath) ? JSON.parse(fs.readFileSync(sessionPath, 'utf8')) : {}) });
  const save = session => {
    fs.writeFileSync(`${sessionPath}.tmp`, JSON.stringify(session, null, 1));
    fs.renameSync(`${sessionPath}.tmp`, sessionPath);
  };
  const files = () => fs.readdirSync(dir);
  const scanArgs = (file, photo) => [path.join(dir, file), path.join(work, `${file}.jpg`), String(photo.rotate ?? 0), photo.corners?.join(',') ?? 'auto'];

  // The image helper occasionally hangs inside macOS's image libraries, doing nothing, and runs fine the next
  // time. So it gets a time limit and two more goes.
  function runScanner(args) {
    for (let attempt = 1; ; attempt++) {
      try {
        return execFileSync(scanner, args, { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
      } catch (error) {
        if (attempt === 3) throw new Error(`Could not process ${path.basename(args[0])}: ${error.message}`);
        console.log(`retrying ${path.basename(args[0])}`);
      }
    }
  }

  // Scans only the photos that changed, saving as it goes.
  function scan(session) {
    for (const file of session.pairs.flatMap(pair => [pair.front, pair.back]).filter(Boolean)) {
      const photo = session.photos[file] ?? {};
      const stat = fs.statSync(path.join(dir, file));
      const key = [stat.size, stat.mtimeMs, photo.rotate ?? 0, photo.corners?.join(',') ?? 'auto', modified(source)].join(':');
      if (photo.key === key && fs.existsSync(path.join(work, `${file}.jpg`))) continue;
      console.log(`scanning ${file}`);
      const out = runScanner(scanArgs(file, photo));
      session.photos[file] = { ...photo, ...JSON.parse(out), key };
      save(session);
    }
  }

  // The whole upright photo, for picking corners on.
  function preview(session, file) {
    const photo = session.photos[file] ?? {};
    const out = path.join(work, `${file}.whole-${photo.rotate ?? 0}.jpg`);
    if (!fs.existsSync(out)) {
      const [input, , rotate] = scanArgs(file, photo);
      runScanner([input, path.join(work, 'preview-crop.jpg'), rotate, 'auto', '0', out]);
    }
    return out;
  }

  // Puts the confirmed fronts on the covers host, archives their photos there and records them in
  // data/cover-overrides.json. Safe to run again: only what changed is sent. Returns what it did, as lines.
  async function publish(session, memo) {
    const log = [], say = line => { log.push(line); console.log(line); };
    const host = process.env.REFRESH_HOST ?? 'dinkyboi';
    const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', timeout: 120_000 });
    const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const { rows } = ingest.review(session, releases, memo);
    const { ready, held } = ingest.publishable(rows);
    for (const { n, why } of held) say(`not publishing pair ${n}: ${why}`);

    // A release logged since the repo's export needs the newer export first, or the build rejects its override.
    const repoData = path.join(repo, 'data/collection');
    const missing = () => {
      const known = new Set(readCsv(newestExport(repoData)).map(record => record.release_id));
      return ready.filter(row => !known.has(row.release.release_id));
    };
    if (missing().length && path.dirname(csv) === dir) {
      fs.copyFileSync(csv, path.join(repoData, path.basename(csv)));
      execFileSync('npm', ['run', 'refresh'], { cwd: repo, stdio: 'inherit' });
    }
    if (missing().length) throw new Error(`Not in data/collection/: ${missing().map(row => row.release.release_id).join(', ')}. Add a newer export and run npm run refresh.`);

    const overridesPath = path.join(repo, 'data/cover-overrides.json');
    const writeOverride = change => {
      const overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf8'));
      change(overrides);
      fs.writeFileSync(overridesPath, `${JSON.stringify(overrides, null, 1)}\n`);
    };
    session.live ??= {}; // release_id -> what this session put on the site

    // A name changed or withdrawn since it was published takes its cover back.
    const named = new Set(rows.filter(row => row.status === 'confirmed').map(row => row.release.release_id));
    for (const [id, { hash }] of Object.entries(session.live)) {
      if (named.has(id)) continue;
      writeOverride(overrides => { if (overrides[id] === hash) delete overrides[id]; });
      delete session.live[id];
      save(session);
      say(`withdrew the cover for release ${id}`);
    }

    const out = path.join(work, 'publish');
    fs.mkdirSync(out, { recursive: true });
    let sent = 0;
    for (const row of ready) {
      const id = row.release.release_id;
      if (!/^\d+$/.test(id)) throw new Error(`Pair ${row.n}: unexpected release id ${id}`);
      const state = row.photos.map(photo => `${photo.file}|${photo.key}`).join('|');
      if (session.live[id]?.state === state) continue;
      const front = row.photos[0];
      const sized = size => path.join(out, `${id}-${size}.jpg`);
      const [input, , rotate, corners] = scanArgs(front.file, front);
      runScanner([input, path.join(out, 'check.jpg'), rotate, corners, '250', sized(250), '500', sized(500)]);
      const hash = sha256(sized(500)).slice(0, 16);

      for (const size of [250, 500]) {
        run('scp', ['-q', sized(size), `${host}:covers/out/img/${hash}-${size}.jpg`]);
        const served = Buffer.from(await (await fetch(`${COVER_HOST}/img/${hash}-${size}.jpg`, { signal: AbortSignal.timeout(60_000) })).arrayBuffer());
        if (!served.equals(fs.readFileSync(sized(size)))) throw new Error(`Pair ${row.n}: ${COVER_HOST} is not serving the ${size} px image`);
      }

      // The photos, untouched, named by content so nothing archived is ever overwritten.
      const archive = `covers/originals/${id}`;
      run('ssh', [host, `mkdir -p ${archive}`]);
      for (const [i, photo] of row.photos.entries()) {
        const side = i ? 'back' : 'front';
        const local = path.join(dir, photo.file), digest = sha256(local);
        const name = `${side}-${digest.slice(0, 16)}`;
        const remote = `${archive}/${name}${path.extname(photo.file).toLowerCase()}`;
        run('scp', ['-pq', local, `${host}:${remote}`]);
        if (!run('ssh', [host, `sha256sum ${remote}`]).startsWith(digest)) throw new Error(`${photo.file} did not arrive intact`);
        const record = path.join(out, `${name}.json`);
        fs.writeFileSync(record, JSON.stringify({ releaseId: id, side, sha256: digest, original: photo.file, cover: i ? undefined : hash }, null, 1));
        run('scp', ['-q', record, `${host}:${archive}/${name}.json`]);
      }

      writeOverride(overrides => { overrides[id] = hash; });
      session.live[id] = { hash, state };
      save(session);
      sent++;
      say(`published ${row.n}. ${row.release.Artist} :: ${row.release.Title}`);
    }
    say(sent ? `${sent} published. Test, build, commit data/cover-overrides.json and push.` : 'nothing new to publish');
    return log;
  }

  return { dir, work, csv, releases, load, save, files, scan, preview, publish };
}
