// Rules for turning a folder of sleeve photos into named covers (scripts/cover-ingest.mjs): pairing shots,
// guessing which release a pair shows from the text read off it, and applying the user's corrections. Pure: the
// script does the files and the image work.

export const SQUARE_TOLERANCE = 0.04; // the first batch's good crops were within 3%, its two bad ones 7% and 10% off

const PHOTO = /\.(jpe?g|heic|png)$/i;
const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true });

export const emptySession = () => ({ pairs: [], replaced: [], noBack: [], retakes: {}, folder: null, photos: {} });

const shots = pair => [pair.front, pair.back].filter(Boolean); // a pair may have no back
const used = session => new Set([...session.replaced, ...session.pairs.flatMap(shots)]);

// Deleting both shots of a pair drops it (the other numbers stay). One shot alone is an error, not a guess.
export function prune(session, files) {
  session.pairs = session.pairs.filter(pair => {
    const gone = shots(pair).filter(file => !files.includes(file));
    if (gone.length === 1) throw new Error(`${gone[0]} of pair ${pair.n} is missing: put it back, --retake it, or delete its partner too`);
    return !gone.length;
  });
}

// Pairs, once made, do not move (but see repair): only files not yet in one are paired, front then back in
// filename order, except a front known to have no back. Returns a file left without a partner, if any.
export function addPairs(session, files) {
  const taken = used(session), alone = new Set(session.noBack);
  const place = file => session.retakes?.[file] ?? file; // a retake sorts where the shot it replaced did
  const fresh = files.filter(file => PHOTO.test(file) && !taken.has(file)).sort((a, b) => byName(place(a), place(b)));
  let leftover = null;
  const add = (front, back) => session.pairs.push({ n: Math.max(0, ...session.pairs.map(pair => pair.n)) + 1, front, back });
  for (let i = 0; i < fresh.length; i++) {
    const file = fresh[i], next = fresh[i + 1];
    if (alone.has(file)) add(file, null);
    else if (next && !alone.has(next)) { add(file, next); i++; }
    else leftover ??= file;
  }
  return leftover;
}

// Pairs again from pair `n` onward, after `change` says what was wrong there. A name stays with a pair that comes
// out the same, and pair `n` keeps its own if its front does.
function repair(session, files, n, change) {
  const at = session.pairs.indexOf(pairNumbered(session, n));
  const later = session.pairs.splice(at);
  change(later[0]);
  addPairs(session, files);
  for (const pair of session.pairs.slice(at)) {
    const old = later.find((candidate, i) => candidate.front === pair.front && (i === 0 || candidate.back === pair.back));
    if (old) for (const key of ['releaseId', 'skip', 'cropOk']) if (old[key] !== undefined) pair[key] = old[key];
  }
}

// The back of pair n was never shot: its front stands alone and the shots after it move up.
export function noBack(session, files, n) {
  repair(session, files, n, pair => session.noBack.push(pair.front));
}

// One shot of pair n should not be there (a stray or a double): the shots after it move up.
export function removeShot(session, files, n, file) {
  repair(session, files, n, pair => {
    if (!shots(pair).includes(file)) throw new Error(`${file} is not in pair ${n}`);
    session.replaced.push(file);
  });
}

// Undo noBack, when the back turns up.
export function expectBack(session, files, n) {
  repair(session, files, n, pair => { session.noBack = session.noBack.filter(file => file !== pair.front); });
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
  (session.retakes ??= {})[newer] = session.retakes[older] ?? older;
  session.replaced.push(older);
}

export function swap(session, n) {
  const pair = pairNumbered(session, n);
  if (!pair.back) throw new Error(`Pair ${n} has no back to swap with`);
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

// Takes a name or a skip back, so the pair is guessed again.
export function reopen(session, n) {
  Object.assign(pairNumbered(session, n), { skip: false, releaseId: undefined });
}

// Publish this front even though its crop is not square (it is stretched to fit).
export function acceptCrop(session, n) {
  pairNumbered(session, n).cropOk = true;
}

// Four corners picked by hand on the upright photo, as fractions from its top left: TL, TR, BR, BL. null clears.
export function setCorners(session, files, name, corners) {
  if (corners !== null && !(Array.isArray(corners) && corners.length === 8 && corners.every(v => v >= 0 && v <= 1))) {
    throw new Error('Corners are eight fractions between 0 and 1');
  }
  const file = fileNamed(files, name);
  session.photos[file] = { ...session.photos[file], corners: corners ?? undefined };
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
// Words any sleeve's liner notes are full of. A long title made of them would otherwise match every back.
const STOPWORDS = new Set(('a about all an and any anywhere are as at be but by can for from have how if in is it its no not of on once one '
  + 'or so than that the their there this to two was were what when where which who will with you your re').split(' '));
const nameWords = text => [...new Set(words(String(text ?? '').replace(/\(\d+\)/g, ' ')).filter(word => word.length > 1 && !STOPWORDS.has(word)))];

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
function coverage(name, seen, has, weight) {
  const wanted = nameWords(name);
  const total = wanted.reduce((sum, word) => sum + weight(word), 0);
  const hit = wanted.filter(word => has.has(word) || seen.some(other => near(word, other))).reduce((sum, word) => sum + weight(word), 0);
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
  const onFrontSet = new Set(frontWords), allSet = new Set(allWords);
  const frontSeen = [...onFrontSet], allSeen = [...allSet];
  return releases.map(release => {
    let score = 0;
    for (const [name, factor] of [[release.Title, 1], [release.Artist, 0.7]]) {
      const onFront = coverage(name, frontSeen, onFrontSet, weight), anywhere = coverage(name, allSeen, allSet, weight);
      score += factor * (onFront.share * onFront.hit + anywhere.share * anywhere.hit);
    }
    if (hasCatalogNumber(release, lines)) score += 15;
    return { release, score };
  }).filter(match => match.score > 0).sort((a, b) => b.score - a.score);
}

// A guess needs a little more than one word found nowhere else in the collection is worth.
const MINIMUM = 1.1, MARGIN = 1.15;

// Every release that fits at all, best first: those in `preferred` (a crate's folder) when one of them fits
// well enough, else everything.
function matchesFor(releases, preferred, front, back) {
  const weight = weigher(releases), minimum = MINIMUM * Math.log(1 + releases.length);
  let matches = rank(preferred, front, back, weight), outside = false;
  if (preferred !== releases && !(matches[0]?.score >= minimum)) {
    const wider = rank(releases, front, back, weight);
    if (wider[0]?.score >= minimum) [matches, outside] = [wider, true];
  }
  return { matches: matches.slice(0, 40), minimum, outside };
}

// `taken` releases (already confirmed for another pair) are offered last: a crate seldom holds two.
function choose({ matches, minimum, outside }, taken = new Set()) {
  const free = matches.filter(match => !taken.has(match.release.release_id));
  const [best, next] = free;
  const found = Boolean(best) && best.score >= minimum;
  const others = [...free.slice(found ? 1 : 0, found ? 5 : 4), ...matches.filter(match => taken.has(match.release.release_id)).slice(0, 2)];
  return {
    release: found ? best.release : null,
    others: others.map(match => match.release),
    sure: found && (!next || best.score >= next.score * MARGIN),
    outside: found && outside,
  };
}

export function suggest(releases, preferred, front, back, taken) {
  return choose(matchesFor(releases, preferred, front, back), taken);
}

// One row per pair for the review sheet. A name the user set stays; everything else is guessed again each time.
// `memo` (optional, a Map) keeps the ranking of each pair's text between calls: it is the slow part.
export function review(session, releases, memo = new Map()) {
  const preferred = session.folder ? releases.filter(release => release.CollectionFolder === session.folder) : releases;
  if (session.folder && !preferred.length) throw new Error(`No releases in folder "${session.folder}"`);
  const taken = new Set(session.pairs.map(pair => !pair.skip && pair.releaseId).filter(Boolean));
  const rows = session.pairs.map(pair => {
    const photos = shots(pair).map(file => ({ file, ...session.photos[file] }));
    const flags = [];
    for (const [side, photo] of [['front', photos[0]], ['back', photos[1]]]) {
      if (!photo || photo.corners || (side === 'front' && pair.cropOk)) continue;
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
    const front = photos[0].lines ?? [], back = photos[1]?.lines ?? [];
    const key = JSON.stringify([session.folder, front, back]);
    if (!memo.has(key)) memo.set(key, matchesFor(releases, preferred, front, back));
    const guess = choose(memo.get(key), taken);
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
