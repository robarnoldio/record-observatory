import test from 'node:test';
import assert from 'node:assert/strict';
import { LEAD_MIN_ALBUMS, MIN_ALBUMS, buildPeoplePages, REFERENCE_SLUGS, creditGroup, peopleStatLines, peopleStats, creditGroups, creditRows, roleColumn, splitRoles, loadPeoplePages } from './people.js';

const data = {
  people: { 1: 'Ron Carter', 2: 'Bill Evans', 3: 'Bill Evans (2)', 4: 'Rudy Van Gelder' },
  releases: {
    a: { credits: [[1, 'Bass'], [2, 'Piano'], [4, 'Engineer']] },
    b: { credits: [[1, 'Bass'], [3, 'Tenor Saxophone'], [4, 'Engineer'], [4, 'Mastered By']] },
    c: { credits: [[1, 'Bass'], [1, 'Producer'], [2, 'Piano']] },
  },
};
const album = (title, year, ...ids) => ({ title, year, copies: ids.map(release_id => ({ release_id })) });
const albums = [album('One', 1965, 'a'), album('Two', undefined, 'b'), album('Three', 1959, 'c', 'a')];

test('a person needs the minimum number of albums, and albums count once however many copies', () => {
  const pages = buildPeoplePages(albums, data, { minAlbums: 2, exclude: {} });
  assert.deepEqual(pages.map(p => [p.name, p.entries.length]), [['Ron Carter', 3], ['Rudy Van Gelder', 3], ['Bill Evans', 2]]);
  assert.deepEqual(buildPeoplePages(albums, data, { minAlbums: 3, exclude: {} }).map(p => p.name), ['Ron Carter', 'Rudy Van Gelder']);
});

test('entries run in year order with undated last, and roles are the distinct roles on that album', () => {
  const [carter, gelder] = buildPeoplePages(albums, data, { minAlbums: 2, exclude: {} }); // Ron Carter, Rudy Van Gelder (both on 3)
  assert.deepEqual(carter.entries.map(e => e.album.title), ['Three', 'One', 'Two']);
  assert.deepEqual(carter.entries[0].roles, ['Bass', 'Producer']);
  assert.deepEqual(gelder.entries.find(e => e.album.title === 'Two').roles, ['Engineer', 'Mastered By']);
  assert.equal(carter.topRole, 'Bass');
});

test('the top role merges variants that differ only in the bracketed detail', () => {
  const variants = { people: { 1: 'Pat Producer' }, releases: { a: { credits: [[1, 'Producer [Produced By]']] }, b: { credits: [[1, 'Producer']] }, c: { credits: [[1, 'Guitar']] } } };
  const [page] = buildPeoplePages([album('A', 1, 'a'), album('B', 2, 'b'), album('C', 3, 'c')], variants, { minAlbums: 1, exclude: {} });
  assert.equal(page.topRole, 'Producer');
});

test('people with the same name stay separate and get the Discogs id on their slugs', () => {
  const pages = buildPeoplePages(albums, data, { minAlbums: 1, exclude: {} });
  assert.deepEqual(pages.filter(p => p.name === 'Bill Evans').map(p => p.slug).sort(), ['bill-evans-2', 'bill-evans-3']);
  assert.equal(pages.find(p => p.name === 'Ron Carter').slug, 'ron-carter');
});

test('credit rows group names by role, sorted by role and then name, and link only people with pages', () => {
  const pages = buildPeoplePages(albums, data, { minAlbums: 2, exclude: {} });
  assert.deepEqual(creditRows({ release_id: 'b' }, pages, data), [
    { role: 'Bass', people: [{ name: 'Ron Carter', slug: 'ron-carter' }] },
    { role: 'Engineer', people: [{ name: 'Rudy Van Gelder', slug: 'rudy-van-gelder' }] },
    { role: 'Mastered By', people: [{ name: 'Rudy Van Gelder', slug: 'rudy-van-gelder' }] },
    { role: 'Tenor Saxophone', people: [{ name: 'Bill Evans', slug: null }] },
  ]);
  const crowd = { people: { 1: 'Zed', 2: 'Abe' }, releases: { x: { credits: [[1, 'Bass'], [2, 'Bass'], [2, 'Arranged By']] } } };
  assert.deepEqual(creditRows({ release_id: 'x' }, [], crowd).map(row => [row.role, row.people.map(p => p.name)]),
    [['Arranged By', ['Abe']], ['Bass', ['Abe', 'Zed']]]);
  assert.deepEqual(creditRows({ release_id: 'nope' }, pages, data), []);
});

test('a leading role (arranger, conductor, producer ...) qualifies at a lower count than a player', () => {
  const lead = { people: { 1: 'Arranger Pat', 2: 'Player Lee' }, releases: Object.fromEntries(['a', 'b', 'c'].map(id => [id, {
    credits: [[1, 'Arranged By, Conductor'], [2, 'Flute']] }])) };
  const three = ['a', 'b', 'c'].map(id => album(id, 1970, id));
  const pages = buildPeoplePages(three, lead, { minAlbums: 8, leadMinAlbums: 3, exclude: {} });
  assert.deepEqual(pages.map(p => p.name), ['Arranger Pat']);
});

test('excluded people get no page (and no link), and a bad exclusion fails the build', () => {
  const options = exclude => ({ minAlbums: 2, exclude });
  assert.deepEqual(buildPeoplePages(albums, data, options({ 4: 'Rudy Van Gelder' })).map(p => p.name), ['Ron Carter', 'Bill Evans']);
  assert.throws(() => buildPeoplePages(albums, data, options({ 99: 'Nobody' })), /Unknown Discogs artist id/);
  assert.throws(() => buildPeoplePages(albums, data, options({ 4: 'Somebody Else' })), /is Rudy Van Gelder/);
  const pages = buildPeoplePages(albums, data, options({ 4: 'Rudy Van Gelder' }));
  assert.equal(creditRows({ release_id: 'a' }, pages, data).find(row => row.role === 'Engineer').people[0].slug, null);
});

test('real collection: slugs are unique and every person clears the minimum', () => {
  const pages = loadPeoplePages();
  assert.ok(pages.length > 100);
  assert.equal(new Set(pages.map(p => p.slug)).size, pages.length);
  assert.ok(pages.every(p => p.slug && (p.entries.length >= MIN_ALBUMS || p.entries.length >= LEAD_MIN_ALBUMS)));
  const names = pages.map(p => p.name);
  assert.ok(names.includes('Claus Ogerman'), 'an arranger on 7 albums gets a page');
  assert.ok(!names.includes('Romeo Penque'), 'the excluded session player does not');
});

test('roles fall into musicians, written and arranged, production and sleeve groups', () => {
  const expected = {
    players: ['Drums', 'Bass', 'Vocals', 'Conductor', 'Orchestra', 'Recorder', 'Electric Guitar', 'Concertmaster', 'Flute, Piccolo Flute', 'Featuring'],
    writing: ['Written-By', 'Composed By', 'Arranged By', 'Arranged By, Conductor', 'Arranged By [Brass And Woodwinds]', 'Orchestrated By', 'Lyrics By', 'Written By', 'Songwriter'],
    production: ['Producer', 'Producer [Produced By]', 'Executive-Producer', 'Engineer', 'Engineer [Recording]', 'Mastered By', 'Lacquer Cut By', 'Mixed By', 'Supervised By', 'Management', 'Co-producer', 'Image Editor', 'Product Manager', 'Coordinator', 'Remastered By, Reissue Producer', 'Crew', 'Legal', 'Promotion [Press Information]'],
    sleeve: ['Photography By [Cover]', 'Liner Notes', 'Sleeve Notes', 'Design [Album]', 'Art Direction', 'Artwork', 'Cover', 'Illustration'],
  };
  for (const [group, roles] of Object.entries(expected)) {
    for (const role of roles) assert.equal(creditGroup(role), group, `${role} should be ${group}`);
  }
});

test('credit groups keep the order musicians, writing, production, sleeve, skip empty ones, and count people once', () => {
  const grouped = { people: { 1: 'A', 2: 'B' }, releases: { r: { credits: [[1, 'Design'], [1, 'Producer'], [2, 'Bass'], [1, 'Bass']] } } };
  const groups = creditGroups({ release_id: 'r' }, [], grouped);
  assert.deepEqual(groups.map(g => [g.label, g.rows.map(r => r.role), g.noun]),
    [['musicians', ['Bass'], '2 people'], ['production', ['Producer'], '1 person'], ['sleeve', ['Design'], '1 person']]);
  assert.deepEqual(creditGroups({ release_id: 'none' }, [], grouped), []);
});

test('each group box has 78-column borders: a top with the label, a bottom with the people count', () => {
  const grouped = { people: { 1: 'A' }, releases: { r: { credits: [[1, 'Bass']] } } };
  const [group] = creditGroups({ release_id: 'r' }, [], grouped);
  const top = group.top.lead + '[+]' + group.top.gap + group.label + group.top.tail;
  assert.equal(top.length, 78);
  assert.match(top, /^╔══ \[\+\] ═ musicians ═+╗$/);
  assert.equal(group.bottom.length, 78);
  assert.match(group.bottom, /^╚═+ 1 person ══╝$/);
});

test('one role column per copy: the longest role in any group, capped', () => {
  const rows = roles => ({ rows: roles.map(role => ({ role })) });
  assert.equal(roleColumn([rows(['Bass', 'Drums']), rows(['Producer', 'Engineer'])]), 8);
  assert.equal(roleColumn([rows(['Bass']), rows(['Photography By [Inner Panels, Center & Right, Reissue]'])]), 34);
  assert.equal(roleColumn([rows(['Photography By [Inner Panels, Center & Right, Reissue]'])], 20), 20);
  assert.equal(roleColumn([]), 0);
});

test('songwriting credits do not earn a page, but a songwriter who also plays does, and the page lists both', () => {
  const songs = { people: { 1: 'Tin Pan Tom', 2: 'Both Bea' }, releases: Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, {
    credits: [[1, 'Written-By'], [2, 'Written-By']] }])) };
  songs.releases.a.credits.push([2, 'Piano']); songs.releases.b.credits.push([2, 'Piano']);
  const four = ['a', 'b', 'c', 'd'].map(id => album(id, 1970, id));
  const pages = buildPeoplePages(four, songs, { minAlbums: 2, leadMinAlbums: 2, exclude: {} });
  assert.deepEqual(pages.map(p => p.name), ['Both Bea']);
  assert.equal(pages[0].entries.length, 4);
  assert.equal(pages[0].topRole, 'Piano');
});

test('combined roles split on commas outside brackets, and a person is listed once under each role', () => {
  assert.deepEqual(splitRoles('Backing Vocals, Arranged By [Vocals], Written-By'), ['Backing Vocals', 'Arranged By [Vocals]', 'Written-By']);
  assert.deepEqual(splitRoles('Photography By [Inner Panels, Center & Right, Reissue]'), ['Photography By [Inner Panels, Center & Right, Reissue]']);
  assert.deepEqual(splitRoles('Art Direction [Reissue], Design [Reissue]'), ['Art Direction [Reissue]', 'Design [Reissue]']);
  const combined = { people: { 1: 'Quincy' }, releases: { r: { credits: [[1, 'Backing Vocals, Written-By'], [1, 'Backing Vocals']] } } };
  const rows = creditRows({ release_id: 'r' }, [], combined);
  assert.deepEqual(rows.map(row => [row.role, row.people.map(p => p.name)]), [['Backing Vocals', ['Quincy']], ['Written-By', ['Quincy']]]);
  const groups = creditGroups({ release_id: 'r' }, [], combined);
  assert.deepEqual(groups.map(g => [g.label, g.rows.map(r => r.role)]), [['musicians', ['Backing Vocals']], ['written and arranged', ['Written-By']]]);
});

test('the main artist is on the album, and an artist with a reference catalog gets a page with their own albums', () => {
  const cat = { people: { 1: 'Tomita', 2: 'Some Player' }, releases: {
    a: { artists: [1], credits: [[1, 'Arranged By'], [2, 'Bass']] },
    b: { artists: [1], credits: [] },
    c: { artists: [1] },
  } };
  const own = ['a', 'b', 'c'].map((id, i) => ({ ...album(id, 1974 + i, id), artist: 'Tomita' }));
  const pages = buildPeoplePages(own, cat, { exclude: {}, referenceSlugs: ['tomita'] });
  assert.deepEqual(pages.map(p => [p.name, p.slug, p.entries.length]), [['Tomita', 'tomita', 3]]);
  assert.deepEqual(pages[0].entries[0].roles, ['Artist', 'Arranged By']);
  assert.deepEqual(pages[0].entries[1].roles, ['Artist']);
  // without the catalog, being the artist on 3 albums is not enough
  assert.deepEqual(buildPeoplePages(own, cat, { exclude: {}, referenceSlugs: [] }), []);
  // a catalog that matches nobody, or a person excluded who has a catalog, fails loudly
  assert.throws(() => buildPeoplePages(own, cat, { exclude: {}, referenceSlugs: ['nobody'] }), /matches no Discogs artist/);
  assert.throws(() => buildPeoplePages(own, cat, { exclude: { 1: 'Tomita' }, referenceSlugs: ['tomita'] }), /has a catalog in reference/);
});

test('real collection: every artist with a reference catalog has a people page', () => {
  const slugs = new Set(loadPeoplePages().map(p => p.slug));
  const missing = REFERENCE_SLUGS.filter(ref => !slugs.has(ref));
  assert.deepEqual(missing, []);
});

test('people stats count people with pages, everyone credited, and albums with credits', () => {
  const stats = { dumpDate: '2026-11', people: { 1: 'A', 2: 'B', 3: 'C' }, releases: { a: { artists: [3], credits: [[1, 'Bass'], [2, 'Drums']] }, b: { credits: [[1, 'Bass']] }, c: {} } };
  const three = ['a', 'b', 'c'].map(id => album(id, 1970, id));
  assert.deepEqual(peopleStats(three, [{}, {}], stats), { pages: 2, credited: 3, albums: 2, dump: 'Nov 2026' });
  assert.equal(peopleStats(three, [], { ...stats, dumpDate: 'soon' }).dump, 'soon');
  assert.deepEqual(peopleStatLines(three, [{}, {}], stats), ['Stats :: 2 people', '3 credited :: on 2 albums', 'Discogs dump, Nov 2026']);
});
