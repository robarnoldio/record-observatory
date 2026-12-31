// Rules for turning a folder of sleeve photos into named covers (scripts/cover-ingest.mjs): pairing shots,
// guessing which release a pair shows from the text read off it, and applying the user's corrections. Pure: the
// script does the files and the image work.

export const SQUARE_TOLERANCE = 0.04; // the first batch's good crops were within 3%, its two bad ones 7% and 10% off

const PHOTO = /\.(jpe?g|heic|png)$/i;
const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true });

export const emptySession = () => ({ pairs: [], replaced: [], folder: null, photos: {} });

const used = session => new Set([...session.replaced, ...session.pairs.flatMap(pair => [pair.front, pair.back])]);

// Deleting both shots of a pair drops it (the other numbers stay). One shot alone is an error, not a guess.
export function prune(session, files) {
  session.pairs = session.pairs.filter(pair => {
    const gone = [pair.front, pair.back].filter(file => !files.includes(file));
    if (gone.length === 1) throw new Error(`${gone[0]} of pair ${pair.n} is missing: put it back, --retake it, or delete its partner too`);
    return !gone.length;
  });
}

// Pairs, once made, never move: only files not yet in one are paired, front then back in filename order.
// Returns the file left over when there is an odd number of new ones.
export function addPairs(session, files) {
  const taken = used(session);
  const fresh = files.filter(file => PHOTO.test(file) && !taken.has(file)).sort(byName);
  while (fresh.length >= 2) {
    const [front, back] = fresh.splice(0, 2);
    session.pairs.push({ n: Math.max(0, ...session.pairs.map(pair => pair.n)) + 1, front, back });
  }
  return fresh[0] ?? null;
}

function pairNumbered(session, n) {
  const pair = session.pairs.find(candidate => candidate.n === Number(n));
  if (!pair) throw new Error(`There is no pair ${n}`);
  return pair;
}

// A file by its name, with or without the extension.
function fileNamed(files, name) {
  const found = files.filter(file => file === name || file.replace(PHOTO, '') === name);
  if (found.length !== 1) throw new Error(`No single photo called ${name}`);
  return found[0];
}

// Replace a shot with a new one. Run before addPairs, so the new file is not paired on its own.
export function retake(session, files, oldName, newName) {
  // The shot being replaced may already have been deleted.
  const older = fileNamed([...new Set([...files, ...used(session)])], oldName), newer = fileNamed(files, newName);
  const pair = session.pairs.find(candidate => candidate.front === older || candidate.back === older);
  if (!pair) throw new Error(`${older} is not in a pair`);
  if (used(session).has(newer)) throw new Error(`${newer} is already used`);
  pair[pair.front === older ? 'front' : 'back'] = newer;
  session.replaced.push(older);
}

export function swap(session, n) {
  const pair = pairNumbered(session, n);
  [pair.front, pair.back] = [pair.back, pair.front];
}

export function rotate(session, files, name, degrees) {
  const turn = Number(degrees);
  if (![0, 90, 180, 270].includes(turn)) throw new Error(`Rotation must be 0, 90, 180 or 270, not ${degrees}`);
  const file = fileNamed(files, name);
  session.photos[file] = { ...session.photos[file], rotate: turn };
}

export function setRelease(session, n, releaseId, releases) {
  if (!releases.some(release => release.release_id === releaseId)) throw new Error(`Release ${releaseId} is not in the export`);
  Object.assign(pairNumbered(session, n), { releaseId, skip: false });
}

export function skip(session, n) {
  Object.assign(pairNumbered(session, n), { skip: true, releaseId: undefined });
}

// `which` is pair numbers, or 'all' for every pair that has a suggestion and nothing flagged against it.
export function confirm(session, which, reviewed) {
  const rows = which === 'all'
    ? reviewed.filter(row => row.status === 'suggested' && !row.flags.length)
    : which.map(n => {
      const row = reviewed.find(candidate => candidate.n === Number(n));
      if (!row) throw new Error(`There is no pair ${n}`);
      if (!row.release) throw new Error(`Pair ${n} has no suggestion; use --set ${n}=<release_id>`);
      return row;
    });
  for (const row of rows) setRelease(session, row.n, row.release.release_id, [row.release]);
}

// --- Publishing -------------------------------------------------------------------------------------------

// Confirmed pairs whose front crop can go on the site, and those that cannot, with why. Only the front is
// shown, so a bad back crop does not hold a pair up (its photo is archived untouched).
export function publishable(rows) {
  const ready = [], held = [];
  for (const row of rows.filter(candidate => candidate.status === 'confirmed')) {
    const why = row.flags.find(flag => flag.startsWith('front:') || flag.startsWith('same release'));
    (why ? held : ready).push(why ? { n: row.n, why } : row);
  }
  return { ready, held };
}

// --- Matching ---------------------------------------------------------------------------------------------

const fold = text => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ');
const words = text => fold(text).match(/[a-z0-9]+/g) ?? [];
const nameWords = text => [...new Set(words(String(text ?? '').replace(/\(\d+\)/g, ' ')).filter(word => word.length > 1))];

// Equal, or one letter wrong, missing or extra in a word long enough that this is still telling.
function near(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const tail = (s, skip) => s.slice(i + skip);
  return tail(a, 1) === tail(b, 1) || tail(a, 1) === tail(b, 0) || tail(a, 0) === tail(b, 1);
}

// Rare words say more than common ones ("Sidewinder" against "the").
function weigher(releases) {
  const count = new Map();
  for (const release of releases) {
    for (const word of new Set([...nameWords(release.Artist), ...nameWords(release.Title)])) count.set(word, (count.get(word) ?? 0) + 1);
  }
  return word => Math.log(1 + releases.length / (count.get(word) ?? 1));
}

// The share of a name's weight found in the text, and how much weight that was.
function coverage(name, seen, weight) {
  const wanted = nameWords(name);
  const total = wanted.reduce((sum, word) => sum + weight(word), 0);
  const hit = wanted.filter(word => seen.some(other => near(word, other))).reduce((sum, word) => sum + weight(word), 0);
  return total ? { share: hit / total, hit } : { share: 0, hit: 0 };
}

const squash = text => fold(text).replace(/[^a-z0-9]/g, '');

function hasCatalogNumber(release, squashedLines) {
  return String(release['Catalog#'] ?? '').split(',').map(squash)
    .filter(number => number.length >= 4 && /\d/.test(number))
    .some(number => squashedLines.some(line => line.includes(number)));
}

// Releases ranked by how well the text off the front and back fits. The front counts for more: liner notes
// name other records.
export function rank(releases, front, back, weight = weigher(releases)) {
  const frontWords = words(front.join(' ')), allWords = [...frontWords, ...words(back.join(' '))];
  const lines = [...front, ...back].map(squash);
  return releases.map(release => {
    let score = 0;
    for (const [name, factor] of [[release.Title, 1], [release.Artist, 0.7]]) {
      const onFront = coverage(name, frontWords, weight), anywhere = coverage(name, allWords, weight);
      score += factor * (onFront.share * onFront.hit + anywhere.share * anywhere.hit);
    }
    if (hasCatalogNumber(release, lines)) score += 15;
    return { release, score };
  }).filter(match => match.score > 0).sort((a, b) => b.score - a.score);
}

// A guess needs a little more than one word found nowhere else in the collection is worth.
const MINIMUM = 1.1, MARGIN = 1.15;

// The best guess among `preferred` (a crate's folder), falling back to everything when nothing there fits.
export function suggest(releases, preferred, front, back) {
  const weight = weigher(releases), minimum = MINIMUM * Math.log(1 + releases.length);
  let matches = rank(preferred, front, back, weight), outside = false;
  if (preferred !== releases && !(matches[0]?.score >= minimum)) {
    const wider = rank(releases, front, back, weight);
    if (wider[0]?.score >= minimum) [matches, outside] = [wider, true];
  }
  const [best, next] = matches;
  if (!best || best.score < minimum) return { release: null, others: matches.slice(0, 3).map(m => m.release), sure: false, outside: false };
  return {
    release: best.release,
    others: matches.slice(1, 4).filter(match => match.score * 1.5 >= best.score).map(match => match.release),
    sure: !next || best.score >= next.score * MARGIN,
    outside,
  };
}

// One row per pair for the review sheet. A name the user set stays; everything else is guessed again each time.
export function review(session, releases) {
  const preferred = session.folder ? releases.filter(release => release.CollectionFolder === session.folder) : releases;
  if (session.folder && !preferred.length) throw new Error(`No releases in folder "${session.folder}"`);
  const rows = session.pairs.map(pair => {
    const photos = [pair.front, pair.back].map(file => ({ file, ...session.photos[file] }));
    const flags = [];
    for (const [side, photo] of [['front', photos[0]], ['back', photos[1]]]) {
      if (photo.found === false) flags.push(`${side}: no sleeve found`);
      else if (Math.abs(photo.ratio - 1) > SQUARE_TOLERANCE) flags.push(`${side}: crop is not square (${photo.ratio.toFixed(2)})`);
    }
    const row = { n: pair.n, photos, flags, release: null, others: [] };
    if (pair.skip) return { ...row, flags: [], status: 'skipped' };
    if (pair.releaseId) {
      const release = releases.find(candidate => candidate.release_id === pair.releaseId);
      if (!release) flags.push(`release ${pair.releaseId} is no longer in the export`);
      return { ...row, release: release ?? null, status: release ? 'confirmed' : 'unknown' };
    }
    const guess = suggest(releases, preferred, photos[0].lines ?? [], photos[1].lines ?? []);
    if (guess.release && !guess.sure) flags.push('name is a close call');
    if (guess.outside) flags.push('not in the folder');
    return { ...row, release: guess.release, others: guess.others, status: guess.release ? 'suggested' : 'unknown' };
  });
  for (const row of rows) {
    const same = rows.filter(other => other !== row && row.release && other.release?.release_id === row.release.release_id);
    if (same.length) row.flags.push(`same release as pair ${same.map(other => other.n).join(', ')}`);
  }
  const named = new Set(rows.map(row => row.release?.release_id).filter(Boolean));
  const unshot = session.folder ? preferred.filter(release => !named.has(release.release_id)) : [];
  return { rows, unshot };
}
