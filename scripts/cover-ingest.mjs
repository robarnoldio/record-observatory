// Turns a session folder of sleeve photos into named covers. It never changes a photo, commits or pushes.
//
//   npm run covers -- <folder> --review            scan, then open the review page (do everything there)
//   npm run covers -- <folder>                     scan and list the pairs
//   npm run covers -- <folder> --folder "Crate 07"
//   npm run covers -- <folder> --confirm all | --confirm 1,2
//   npm run covers -- <folder> --set 3=<release_id>   --skip 4   --swap 5
//   npm run covers -- <folder> --rotate IMG_0001=180   --retake IMG_0001=IMG_0031
//   npm run covers -- <folder> --publish
//
// The session folder holds the photos (front then back, in filename order) and, optionally, a full Discogs
// collection export (otherwise the newest in data/collection/ is read). The script adds session.json (its
// decisions) and work/ (crops). macOS only; needs the Xcode command line tools.
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as ingest from '../src/lib/coveringest.js';
import { serve } from './cover-review.mjs';
import { openSession } from './cover-session.mjs';

const repeated = { type: 'string', multiple: true, default: [] };
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    folder: { type: 'string' }, confirm: repeated, set: repeated, skip: repeated, swap: repeated, rotate: repeated, retake: repeated,
    publish: { type: 'boolean' }, review: { type: 'boolean' },
  },
});
if (positionals.length !== 1) {
  console.error('usage: npm run covers -- <session folder> [--review]  (see scripts/cover-ingest.mjs)');
  process.exit(1);
}
const store = openSession(path.resolve(positionals[0]));
const session = store.load();
if (values.folder !== undefined) session.folder = values.folder || null;

const files = store.files();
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
for (const text of values.set) ingest.setRelease(session, ...assignment('set', text), store.releases);
store.scan(session);

const memo = new Map();
let report = ingest.review(session, store.releases, memo);
for (const which of values.confirm) {
  ingest.confirm(session, which === 'all' ? 'all' : which.split(','), report.rows);
  report = ingest.review(session, store.releases, memo);
}
store.save(session);

console.log(`\nexport: ${path.basename(store.csv)}${session.folder ? `, folder "${session.folder}"` : ''}`);
for (const row of report.rows) {
  const name = row.release ? `${row.release.Artist} :: ${row.release.Title}` : '-';
  if (!values.review) console.log(`${String(row.n).padStart(3)} ${row.status.padEnd(9)} ${name}${row.flags.length ? `  ! ${row.flags.join('; ')}` : ''}`);
}
if (leftover) console.log(`\n${leftover} has no partner and was left out`);

if (values.publish) await store.publish(session, memo);
if (values.review) serve(store, memo);
