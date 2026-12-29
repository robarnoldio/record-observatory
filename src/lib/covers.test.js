import test from 'node:test';
import assert from 'node:assert/strict';
import { albumCover, checkOverrides, coverCredits, coverFor, coverUrl } from './covers.js';
import { loadLpCollection } from './collection.js';
import synced_data from '../../data/covers.json' with { type: 'json' };

const synced = { 11: { hash: '00d660a20a8ff5e3', source: 'group-link', kind: 'release-group', mbid: 'abc' }, 12: { hash: '1111111111111111', source: 'release-link', kind: 'release', mbid: 'def' } };

test('a synced release gets 250 and 500 pixel urls and a MusicBrainz credit link', () => {
  const cover = coverFor('11', synced, {});
  assert.equal(cover.src, coverUrl('00d660a20a8ff5e3', 250));
  assert.match(cover.src2x, /-500\.jpg$/);
  assert.equal(cover.kind, 'release-group');
  assert.equal(cover.credit, 'https://musicbrainz.org/release-group/abc');
  assert.equal(coverFor('99', synced, {}), null);
});

test('an override beats the sync and has no credit link', () => {
  const cover = coverFor('11', synced, { 11: 'ffffffffffffffff' });
  assert.equal(cover.hash, 'ffffffffffffffff');
  assert.equal(cover.kind, 'manual');
  assert.equal(cover.credit, null);
});

test('a null override hides a wrong automatic cover', () => {
  assert.equal(coverFor('11', synced, { 11: null }), null);
  assert.doesNotThrow(() => checkOverrides(['11'], { 11: null }));
});

test('an album takes the cover of its first copy that has one', () => {
  const album = { copies: [{ release_id: '99' }, { release_id: '12' }, { release_id: '11' }] };
  assert.equal(albumCover(album, synced, {}).hash, '1111111111111111');
  assert.equal(albumCover({ copies: [{ release_id: '99' }] }, synced, {}), null);
});

test('overrides must name a collection release and a 16-character hex hash', () => {
  assert.doesNotThrow(() => checkOverrides(['11'], { 11: 'ffffffffffffffff' }));
  assert.throws(() => checkOverrides(['11'], { 12: 'ffffffffffffffff' }), /not in the collection/);
  assert.throws(() => checkOverrides(['11'], { 11: 'nothex' }), /16-character/);
});

test('every release id in the data files is in the collection', () => {
  // Guards a stale data/covers.json: the sync is keyed by release id, which the CSV decides.
  const ids = new Set(loadLpCollection().lpCollection.map(record => record.release_id));
  const stale = Object.keys(synced_data).filter(id => !ids.has(id));
  assert.deepEqual(stale, []);
  assert.doesNotThrow(() => checkOverrides([...ids]));
});

test('the footer credits each distinct MusicBrainz page once and notes release-group art', () => {
  const a = coverFor('11', synced, {}), b = coverFor('12', synced, {});
  assert.deepEqual(coverCredits([a, a, b, null]), { credits: [a.credit, b.credit], groupArt: true });
  assert.deepEqual(coverCredits([b, null]), { credits: [b.credit], groupArt: false });
  assert.deepEqual(coverCredits([null]), { credits: [], groupArt: false });
});
