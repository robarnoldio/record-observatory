import test from 'node:test';
import assert from 'node:assert/strict';
import { closingRule, fitList, placeLine } from './coverrows.js';

test('a place line that fits is kept whole', () => {
  assert.equal(placeLine({ year: '1972', labels: 'CTI Records', catalog: 'CTI 6020' }), '1972 :: CTI Records :: CTI 6020');
  assert.equal(placeLine({ year: null, labels: 'ECM', catalog: '' }), 'ECM');
});

test('a long place line drops the catalog number, then shortens the label', () => {
  const labels = 'Columbia / Sony Music Entertainment (Japan) Inc. / Some Distributor Limited / Another Company';
  assert.equal(placeLine({ year: '1959', labels, catalog: 'CL 1355' }, 40), '1959 :: Columbia…');
  assert.equal(placeLine({ year: '1959', labels: 'X'.repeat(30), catalog: 'CL 1355' }, 40), `1959 :: ${'X'.repeat(30)}`);
  for (const max of [20, 40, 74]) assert.ok(placeLine({ year: '1959', labels, catalog: 'CL 1355' }, max).length <= max);
});

test('a list drops its last items until it fits', () => {
  assert.equal(fitList(['LP', 'Stereo', 'media VG+', 'sleeve VG'], 20), 'LP · Stereo');
  assert.equal(fitList(['LP', '', null, 'media VG+'], 74), 'LP · media VG+');
  assert.equal(fitList([], 74), '');
});

test('the closing rule is exactly 78 columns in every variant', () => {
  for (const variant of [{}, { credited: true }, { credited: true, groupArt: true }]) {
    const { lead, parts, tail } = closingRule({ date: 'dec 15', ...variant });
    const line = lead + parts.map(part => part.text).join('') + tail;
    assert.equal(line.length, 78, line);
    assert.ok(line.startsWith('╚') && line.endsWith('╝'));
  }
  const line = options => { const { lead, parts, tail } = closingRule({ date: 'dec 15', ...options }); return lead + parts.map(p => p.text).join('') + tail; };
  assert.equal(line({ credited: true, groupArt: true }), '╚═══════ exported dec 15 :: cover art o--> MusicBrainz (*) <--o ═════════════╝');
  // without the asterisk the text is the same and the closing run of ═ is longer
  assert.equal(line({ credited: true }), '╚═══════ exported dec 15 :: cover art o--> MusicBrainz <--o ═════════════════╝');
});
