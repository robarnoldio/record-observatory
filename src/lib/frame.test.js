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
