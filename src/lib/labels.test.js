import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLabelPages, labelCounts, labelsOf } from './labels.js';

const album = (title, year, ...labels) => ({
  title, year, copies: labels.map(Label => ({ Label })),
});
const cti = { slug: 'cti', name: 'CTI', match: '^cti records$' };
const impulse = { slug: 'impulse', name: 'Impulse!', match: 'impulse' };
const verve = { slug: 'verve', name: 'Verve', match: '^verve records$' };

test('labelsOf drops repeated labels and keeps first-seen order', () => {
  assert.deepEqual(labelsOf({ Label: 'UMe, Blue Note, UMe, Blue Note, Blue Note' }), ['UMe', 'Blue Note']);
  assert.deepEqual(labelsOf({ Label: 'Impulse!, Impulse!' }), ['Impulse!']);
  assert.deepEqual(labelsOf({ Label: '' }), []);
  assert.deepEqual(labelsOf({}), []);
});

test('an album matches when the label is anywhere in the list, not only first', () => {
  const [page] = buildLabelPages([album('Wave', 1967, 'A&M Records, CTI Records'), album('Other', 1970, 'Columbia')], [cti]);
  assert.deepEqual(page.entries.map(entry => entry.album.title), ['Wave']);
});

test('a match on any owned copy counts, and copies are totalled', () => {
  const [page] = buildLabelPages([album('Two', 1971, 'Columbia', 'CTI Records'), album('One', 1972, 'CTI Records')], [cti]);
  assert.deepEqual(page.entries.map(entry => entry.album.title), ['Two', 'One']);
  assert.equal(page.copyCount, 3);
});

test('spelling variants of one label merge into one page', () => {
  const albums = [album('A', 1961, 'Impulse!, Impulse!'), album('B', 1975, 'ABC Impulse!'), album('C', 1980, 'MCA Impulse!')];
  const [page] = buildLabelPages(albums, [impulse]);
  assert.equal(page.entries.length, 3);
});

test('an album on two configured labels shows on both and names the other', () => {
  const albums = [album('Crescent', 2022, 'Impulse!, Verve Records, UMe')];
  const [i, v] = buildLabelPages(albums, [impulse, verve]);
  assert.deepEqual(i.entries[0].also, ['Verve']);
  assert.deepEqual(v.entries[0].also, ['Impulse!']);
});

test('albums sort by year, keep the incoming order within a year, and undated go last', () => {
  const albums = [album('b-1975', 1975, 'CTI Records'), album('none', null, 'CTI Records'), album('a-1975', 1975, 'CTI Records'), album('old', 1967, 'CTI Records')];
  const [page] = buildLabelPages(albums, [cti]);
  assert.deepEqual(page.entries.map(entry => entry.album.title), ['old', 'b-1975', 'a-1975', 'none']);
  assert.deepEqual(albums.map(a => a.title), ['b-1975', 'none', 'a-1975', 'old'], 'input is not reordered');
});

test('short defaults to the name and must be a non-empty string when given', () => {
  const albums = [album('Wave', 1967, 'CTI Records')];
  assert.equal(buildLabelPages(albums, [cti])[0].short, 'CTI');
  assert.equal(buildLabelPages(albums, [{ ...cti, name: 'CTI Records', short: 'CTI' }])[0].short, 'CTI');
  assert.throws(() => buildLabelPages(albums, [{ ...cti, short: ' ' }]), /Invalid short name/);
});

test('a bad label config fails loudly', () => {
  const albums = [album('Wave', 1967, 'CTI Records')];
  assert.throws(() => buildLabelPages(albums, []), /non-empty/);
  assert.throws(() => buildLabelPages(albums, [{ slug: 'Bad Slug', name: 'X', match: 'x' }]), /Invalid label slug/);
  assert.throws(() => buildLabelPages(albums, [{ slug: 'x', name: ' ', match: 'x' }]), /Missing name/);
  assert.throws(() => buildLabelPages(albums, [cti, cti]), /Duplicate label slug/);
  assert.throws(() => buildLabelPages(albums, [{ slug: 'x', name: 'X', match: '(' }]), /Invalid match pattern/);
  assert.throws(() => buildLabelPages(albums, [{ slug: 'x', name: 'X', match: 'nothing' }]), /matches no albums/);
});

test('labelCounts splits and dedupes labels so a record counts once per label', () => {
  const records = [{ Label: 'Columbia, Columbia' }, { Label: 'Columbia' }, { Label: 'A&M Records, CTI Records' }, { Label: '' }];
  assert.deepEqual(labelCounts(records, [cti]), [['Columbia', 2, null], ['A&M Records', 1, null], ['CTI Records', 1, 'cti']]);
});

test('labelCounts folds spelling variants of a configured label into the most common one', () => {
  const records = [{ Label: 'Impulse!' }, { Label: 'Impulse!, Impulse!' }, { Label: 'ABC Impulse!' }, { Label: 'MCA Records, MCA Impulse!, Impulse!' }];
  assert.deepEqual(labelCounts(records, [impulse]), [['Impulse!', 4, 'impulse'], ['MCA Records', 1, null]]);
});

test('labelCounts leaves a configured label with one spelling as written, and breaks ties by name', () => {
  const records = [{ Label: 'Verve Records' }, { Label: 'Atlantic' }, { Label: 'Capitol Records' }];
  assert.deepEqual(labelCounts(records, [verve]), [['Atlantic', 1, null], ['Capitol Records', 1, null], ['Verve Records', 1, 'verve']]);
});
