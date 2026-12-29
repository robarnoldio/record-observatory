import test from 'node:test';
import assert from 'node:assert/strict';
import { navRules, stairPrefixes } from './frame.js';

test('three tabs draw the same art the navigation always had', () => {
  const { top, bottom, indent } = navRules(['OBSERVATORY', 'ARTISTS', 'LP ALBUMS']);
  assert.equal(top, '       ╔═════════════╗         ╔═══════════╗');
  assert.equal(bottom, '                     ╚═════════╝');
  assert.equal(indent, '       ');
});

test('a fourth tab is lowered, like the second, with its corners over the bars', () => {
  const { top, bottom } = navRules(['OBSERVATORY', 'ARTISTS', 'LP ALBUMS', 'PEOPLE']);
  assert.equal(top, '       ╔═════════════╗         ╔═══════════╗');
  assert.equal(bottom, '                     ╚═════════╝           ╚════════╝');
  // the row of tabs: ║ OBSERVATORY ║ ARTISTS ║ LP ALBUMS ║ PEOPLE ║ puts a bar under each corner
  const row = '       ║ OBSERVATORY ║ ARTISTS ║ LP ALBUMS ║ PEOPLE ║';
  for (const rule of [top, bottom]) {
    [...rule].forEach((char, i) => { if ('╔╗╚╝'.includes(char)) assert.equal(row[i], '║'); });
  }
});

test('a stepped footer lengthens each rule by three and closes the last line', () => {
  assert.deepEqual(stairPrefixes(3), ['         ╔═ ', '         ╠════ ', '         ╚═══════ ']);
  assert.deepEqual(stairPrefixes(2), ['         ╔═ ', '         ╚════ ']);
  assert.deepEqual(stairPrefixes(1), ['         ╚═ ']);
});

const row = (rules, length) => `${rules.bottom}${rules.trail.lead}${'x'.repeat(length)}${rules.trail.tailLead}${rules.trail.note}${rules.trail.tailEnd}`;

test('after a raised last tab the trail starts with a corner under its bar and ends at column 78', () => {
  const rules = navRules(['OBSERVATORY', 'ARTISTS', 'LP ALBUMS'], 7, { length: 15 });
  assert.equal(rules.top, '       ╔═════════════╗         ╔═══════════╗');
  // nothing under the tab itself: the rule starts at its right bar, where the next tab's rule would
  assert.equal(rules.bottom, '                     ╚═════════╝           ╚');
  assert.equal(rules.trail.openRight, false);
  assert.equal(row(rules, 15), '                     ╚═════════╝           ╚═══xxxxxxxxxxxxxxx═══════════════╗');
  assert.equal(row(rules, 15).length, 78);
});

test('a note is set into the rule between fill and a short closing rule, and the row stays 78 wide', () => {
  const rules = navRules(['OBSERVATORY', 'ARTISTS', 'LP ALBUMS'], 7, { length: 15, note: 'discogs' });
  assert.equal(row(rules, 15), '                     ╚═════════╝           ╚═══xxxxxxxxxxxxxxx════ discogs ══╗');
  assert.equal(row(rules, 15).length, 78);
});

test('after a lowered last tab the tab has no right bar and its rule just keeps going', () => {
  const rules = navRules(['OBSERVATORY', 'ARTISTS'], 7, { length: 12, note: 'as of 12/15/2026' });
  assert.equal(rules.bottom, '                     ╚══════════');
  assert.equal(rules.trail.openRight, true);
  assert.equal(row(rules, 12), '                     ╚═════════════xxxxxxxxxxxx══════════ as of 12/15/2026 ══╗');
  assert.equal(row(rules, 12).length, 78);
});

test('a lone raised tab starts its rule under its bar, and a label too long for the frame still closes it', () => {
  assert.equal(navRules(['OBSERVATORY'], 7, { length: 10 }).bottom, '                     ╚');
  const rules = navRules(['OBSERVATORY', 'ARTISTS'], 7, { length: 70 });
  assert.match(`${rules.bottom}${rules.trail.lead}${rules.trail.tailLead}`, /═╗$/);
});
