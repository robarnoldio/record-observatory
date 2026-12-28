import test from 'node:test';
import assert from 'node:assert/strict';
import { buildManifest, SCHEMA_VERSION } from './manifest.js';
import { loadAlbumPages } from './albums.js';
import { headingLine } from './text.js';

const album = (artistKey, title, year, copies = 1) => ({
  artistKey, artist: artistKey, title, year, href: `/albums/${artistKey}/${title}/`,
  copies: Array.from({ length: copies }, () => ({})),
});

test('manifest carries the schema version, export date and one entry per album in order', () => {
  const manifest = buildManifest([album('Art Pepper', 'Meets the Rhythm Section', 1957, 2), album('Bill Evans', 'Waltz', null)], '2026-12-15');
  assert.equal(manifest.schemaVersion, SCHEMA_VERSION);
  assert.equal(manifest.collectionExport, '2026-12-15');
  assert.deepEqual(manifest.albums.map(entry => entry.title), ['Meets the Rhythm Section', 'Waltz']);
  assert.deepEqual(manifest.albums[0], {
    href: '/albums/Art Pepper/Meets the Rhythm Section/', artist: 'Art Pepper', title: 'Meets the Rhythm Section',
    shortArtist: 'Art Pepper', shortTitle: 'Meets the Rhythm Section', year: 1957, copies: 2,
  });
  assert.equal(manifest.albums[1].year, null);
});

test('long titles are shortened as on the album page, and short ones are left alone', () => {
  const long = 'A Very Long Album Title, Subtitle That Goes On and On and On and On and On and On and On';
  const [entry] = buildManifest([album('Somebody', long, 1970)], 'x').albums;
  assert.equal(entry.title, long);
  assert.equal(entry.shortTitle, 'A Very Long Album Title…');
});

test('the manifest matches the heading every real album page shows, and hrefs are unique', () => {
  const { albums, exportDateString } = loadAlbumPages();
  const manifest = buildManifest(albums, exportDateString);
  assert.equal(manifest.albums.length, albums.length);
  assert.equal(new Set(manifest.albums.map(entry => entry.href)).size, albums.length);
  albums.forEach((page, index) => {
    const siblings = albums.filter(other => other.artistKey === page.artistKey && other !== page).map(other => other.title);
    const heading = headingLine(page.artist, page.title, siblings);
    const entry = manifest.albums[index];
    assert.equal(entry.href, page.href);
    assert.equal(entry.shortArtist, heading.artistText);
    assert.equal(entry.shortTitle, heading.titleText);
    assert.equal(entry.copies, page.copies.length);
  });
});
