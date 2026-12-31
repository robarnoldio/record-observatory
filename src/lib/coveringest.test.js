import assert from 'node:assert/strict';
import test from 'node:test';
import { addPairs, confirm, emptySession, noBack, removeShot, prune, publishable, retake, review, setRelease, skip, suggest, swap } from './coveringest.js';

const release = (release_id, Artist, Title, catalog, CollectionFolder = 'A') =>
  ({ release_id, Artist, Title, 'Catalog#': catalog, CollectionFolder });
const releases = [
  release('1', 'Hubert Laws', 'Crying Song', 'CTI 6000'),
  release('2', 'Hubert Laws', 'Afro-Classic', 'CTI 6006'),
  release('3', 'Walter Wanderley', 'Rain Forest', 'V6-8658', 'B'),
];
const files = ['IMG_10.jpeg', 'IMG_9.jpeg', 'IMG_11.jpeg', 'notes.csv', 'IMG_12.jpeg'];

test('shots pair front then back in numeric filename order, and pairs never move', () => {
  const session = emptySession();
  assert.equal(addPairs(session, files), null);
  assert.deepEqual(session.pairs.map(p => [p.front, p.back]), [['IMG_9.jpeg', 'IMG_10.jpeg'], ['IMG_11.jpeg', 'IMG_12.jpeg']]);
  assert.equal(addPairs(session, [...files, 'IMG_1.jpeg']), 'IMG_1.jpeg');
  assert.equal(session.pairs.length, 2);
});

test('a retake replaces one shot and the old one is not paired again; swap turns a pair round', () => {
  const session = emptySession();
  addPairs(session, files);
  const more = [...files, 'IMG_13.jpeg'];
  retake(session, more, 'IMG_10', 'IMG_13');
  assert.equal(addPairs(session, more), null);
  assert.equal(session.pairs[0].back, 'IMG_13.jpeg');
  swap(session, 1);
  assert.equal(session.pairs[0].front, 'IMG_13.jpeg');
});

test('deleting both shots drops a pair without renumbering; deleting one is an error', () => {
  const session = emptySession();
  addPairs(session, files);
  assert.throws(() => prune(session, ['IMG_9.jpeg', 'IMG_11.jpeg', 'IMG_12.jpeg']), /IMG_10.jpeg of pair 1 is missing/);
  const left = ['IMG_11.jpeg', 'IMG_12.jpeg'];
  prune(session, left);
  addPairs(session, [...left, 'IMG_13.jpeg', 'IMG_14.jpeg']);
  assert.deepEqual(session.pairs.map(p => p.n), [2, 3]);
});

test('text read off a sleeve finds the release, forgiving a misread letter', () => {
  assert.equal(suggest(releases, releases, ['CRYING SONC', 'HUBERT LAWS'], []).release.release_id, '1');
  assert.equal(suggest(releases, releases, ['HUBERT LAWS'], ['CTI-6006']).release.release_id, '2');
  assert.equal(suggest(releases, releases, [], []).release, null);
});

test('the folder is preferred, and a sleeve from outside it is flagged', () => {
  const session = { ...emptySession(), folder: 'A' };
  addPairs(session, ['a.jpg', 'b.jpg']);
  session.photos['a.jpg'] = { found: true, ratio: 1, lines: ['Rain Forest', 'Walter Wanderley'] };
  const { rows, unshot } = review(session, releases);
  assert.equal(rows[0].release.release_id, '3');
  assert.deepEqual(rows[0].flags, ['not in the folder']);
  assert.equal(unshot.length, 2);
});

test('set and skip stick; confirm all leaves flagged pairs alone', () => {
  const session = emptySession();
  addPairs(session, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
  session.photos['a.jpg'] = { found: true, ratio: 1, lines: ['Crying Song', 'Hubert Laws'] };
  session.photos['c.jpg'] = { found: true, ratio: 1.1, lines: ['Rain Forest', 'Walter Wanderley'] };
  confirm(session, 'all', review(session, releases).rows);
  assert.equal(session.pairs[0].releaseId, '1');
  assert.equal(session.pairs[1].releaseId, undefined);
  setRelease(session, 1, '2', releases);
  skip(session, 2);
  assert.deepEqual(review(session, releases).rows.map(r => r.status), ['confirmed', 'skipped']);
  assert.throws(() => setRelease(session, 1, '99', releases), /not in the export/);
});

test('only confirmed pairs with a good front are published; a bad back does not hold one up', () => {
  const row = (n, status, ...flags) => ({ n, status, flags });
  const { ready, held } = publishable([
    row(1, 'confirmed', 'back: crop is not square (1.10)'), row(2, 'suggested'),
    row(3, 'confirmed', 'front: no sleeve found'), row(4, 'confirmed', 'same release as pair 5'),
  ]);
  assert.deepEqual(ready.map(r => r.n), [1]);
  assert.deepEqual(held.map(r => r.n), [3, 4]);
});

test('a missing back is declared, later shots move up, and names stay with pairs that come out right', () => {
  const session = emptySession();
  const shots = ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6.jpg', '7.jpg'];
  addPairs(session, shots); // 3.jpg had no back: 3|4, 5|6, 7 left over
  session.pairs[0].releaseId = '1';
  session.pairs[1].releaseId = '2';
  noBack(session, shots, 2);
  assert.deepEqual(session.pairs.map(p => [p.front, p.back, p.releaseId]),
    [['1.jpg', '2.jpg', '1'], ['3.jpg', null, '2'], ['4.jpg', '5.jpg', undefined], ['6.jpg', '7.jpg', undefined]]);
  removeShot(session, shots, 3, '5.jpg');
  assert.deepEqual(session.pairs.map(p => [p.front, p.back]), [['1.jpg', '2.jpg'], ['3.jpg', null], ['4.jpg', '6.jpg']]);
});

test('a confirmed release is not guessed again, and hand-picked or accepted crops are not flagged', () => {
  const session = emptySession();
  addPairs(session, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
  for (const file of ['a.jpg', 'c.jpg']) session.photos[file] = { found: true, ratio: 1.2, lines: ['Hubert Laws', 'Crying Song'] };
  setRelease(session, 1, '1', releases);
  session.pairs[1].cropOk = true;
  const rows = review(session, releases).rows;
  assert.notEqual(rows[1].release?.release_id, '1');
  assert.deepEqual(rows[1].flags.filter(flag => flag.startsWith('front')), []);
});
