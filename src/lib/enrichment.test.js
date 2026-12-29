import test from 'node:test';
import assert from 'node:assert/strict';
import { borderText, enrichmentFor, formatDuration, originalYear, parseDuration, rowText, tracklistBoxes, tracklistSides } from './enrichment.js';
import { loadAlbumPages } from './albums.js';

test('durations parse as m:ss or h:mm:ss and anything else is null', () => {
  assert.equal(parseDuration('6:02'), 362);
  assert.equal(parseDuration('1:02:03'), 3723);
  for (const bad of ['', undefined, '12', '3\'12', 'side-long', '1:2:3:4']) assert.equal(parseDuration(bad), null);
  assert.equal(formatDuration(362), '6:02');
  assert.equal(formatDuration(3723), '1:02:03');
});

test('original year only shows when the master is older than this pressing', () => {
  assert.equal(originalYear({ masterYear: 1959 }, { Released: '2019' }), 1959);
  assert.equal(originalYear({ masterYear: 1959 }, { Released: '1959' }), null);
  assert.equal(originalYear({ masterYear: 1970 }, { Released: '1959' }), null);
  assert.equal(originalYear({ masterYear: 1959 }, { Released: '' }), null);
  assert.equal(originalYear({}, { Released: '2019' }), null);
  assert.equal(originalYear(undefined, { Released: '2019' }), null);
});

test('tracks group by side; a side total needs every duration', () => {
  const sides = tracklistSides([['A1', 'One', '3:00'], ['A2', 'Two', '2:30'], ['B1', 'Three', '4:00'], ['B2', 'Four', '']]);
  assert.deepEqual(sides.map(side => [side.side, side.tracks.length, side.total]), [['A', 2, 330], ['B', 2, null]]);
});

test('a bare side letter is a side too, as on a set that numbers only some sides', () => {
  const sides = tracklistSides([['A', 'One', ''], ['B', 'Two', ''], ['C1', 'Three', ''], ['C2', 'Four', ''], ['D', 'Five', '']]);
  assert.deepEqual(sides.map(side => [side.side, side.tracks.length]), [['A', 1], ['B', 1], ['C', 2], ['D', 1]]);
});

test('heading entries (no position, no duration) are dropped when other tracks have positions', () => {
  const sides = tracklistSides([['', 'Side 1 (20:34)', ''], ['A1', 'One', ''], ['', 'Side 2 (22:00)', ''], ['B1', 'Two', ''], ['', 'Bonus', '1:00']]);
  assert.deepEqual(sides.map(side => side.tracks.map(track => track.title)), [['One'], ['Two', 'Bonus']]);
  // with no positions anywhere, every entry is a track
  assert.deepEqual(tracklistSides([['', 'Concerto', ''], ['', 'Suite', '']])[0].tracks.length, 2);
});

test('CD-style or missing positions stay in one unnamed group, or with the side before', () => {
  assert.deepEqual(tracklistSides([['1', 'One', ''], ['2', 'Two', '']]).map(side => [side.side, side.tracks.length]), [[null, 2]]);
  assert.deepEqual(tracklistSides([['A1', 'One', ''], ['', 'Unnumbered', '1:00']]).map(side => [side.side, side.tracks.length]), [['A', 2]]);
  assert.deepEqual(tracklistSides(undefined), []);
});

test('a two-sided record is one box: side A on top with its total, side B mirrored on the bottom', () => {
  const [box] = tracklistBoxes(tracklistSides([['A1', 'One', '3:00'], ['A2', 'Two', '2:30'], ['B1', 'Three', '4:00']]));
  assert.match(borderText(box.top), /^╔══ side A ═+ 5:30 ═{7}╗$/);
  assert.match(borderText(box.bottom), /^╚══ 4:00 ═+ side B ═{5}╝$/);
  assert.equal(borderText(box.top).length, 78);
  assert.equal(borderText(box.bottom).length, 78);
  assert.deepEqual(box.rows.map(rowText).map(text => text.slice(0, 6)), ['  A1  ', '  A2  ', ' ', '  B1  ']);
});

test('rows are indented, right-justified to one width, and shorten long titles', () => {
  const [box] = tracklistBoxes(tracklistSides([['A1', 'So What', '9:22'], ['A2', 'Untimed', ''], ['A3', 'x'.repeat(200), '1:00']]));
  assert.equal(rowText(box.rows[0]).length, 76); // two columns of margin on each side of 74
  assert.match(rowText(box.rows[0]), /^  A1  So What .*9:22$/);
  assert.deepEqual(box.rows[1], { left: '  A2  Untimed', dots: '', right: '' });
  assert.ok(rowText(box.rows[2]).length <= 76 && box.rows[2].left.includes('…'));
});

test('an incomplete side shows no total, and a lone side or CD-style list gets a plain bottom', () => {
  const [box] = tracklistBoxes(tracklistSides([['A1', 'One', '3:00'], ['A2', 'Two', '']]));
  assert.equal(borderText(box.top), '╔══ side A ' + '═'.repeat(66) + '╗');
  assert.equal(borderText(box.bottom), '╚' + '═'.repeat(76) + '╝');
  const [cd] = tracklistBoxes(tracklistSides([['1', 'One', '3:00']]));
  assert.match(borderText(cd.top), /^╔══ tracks 3?/);
  assert.match(borderText(cd.top), / 3:00 ═+╗$/);
});

test('sides pair up per record: A/B, then C/D', () => {
  const boxes = tracklistBoxes(tracklistSides(['A', 'B', 'C', 'D', 'E'].map(side => [`${side}1`, side, '1:00'])));
  assert.equal(boxes.length, 3);
  assert.match(borderText(boxes[1].top), /side C/);
  assert.match(borderText(boxes[1].bottom), /side D/);
  assert.match(borderText(boxes[2].top), /side E/);
});

test('nearly every real LP copy has a dump entry, and the lookup is by release_id', () => {
  const { albums } = loadAlbumPages();
  const copies = albums.flatMap(album => album.copies);
  const found = copies.filter(copy => enrichmentFor(copy));
  assert.ok(found.length / copies.length > 0.95, `only ${found.length} of ${copies.length} copies have an entry`);
  assert.equal(enrichmentFor({ release_id: 'nope' }), undefined);
});
