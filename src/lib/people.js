import fs from 'node:fs';
import path from 'node:path';
import enrichment from '../../data/discogs-enrichment.json' with { type: 'json' };
import config from '../../data/people.json' with { type: 'json' };
import { displayArtist, loadAlbumPages, slug } from './albums.js';
import { enrichmentFor } from './enrichment.js';
import { FRAME_WIDTH } from './frame.js';

// A person gets a page when they are credited on at least this many albums (any role but songwriting: player,
// producer, engineer, mastering ...). Lower it for a longer index: 5 gives about 530 people, 8 about 220.
export const MIN_ALBUMS = 8;
// ... or on at least this many in a leading role (arranger, orchestrator, conductor, producer, composer),
// which is how an arranger like Claus Ogerman (7 albums) gets a page without every session player doing so.
export const LEAD_MIN_ALBUMS = 5;
// Discogs joins a person's roles into one string ("Backing Vocals, Arranged By [Vocals], Written-By"). Split on the
// commas that are not inside [brackets] ("Photography By [Inner Panels, Center & Right]" is one role).
export const splitRoles = role => role.split(/,\s*(?![^\[\]]*\])/).map(part => part.trim()).filter(Boolean);
const LEADING = /^(Arranged By|Orchestrated By|Conductor|Producer|Composed By)/;
// Song credits ("Written-By", attached to every track) don't count toward a page: they would add a page for every
// Tin Pan Alley songwriter in the collection. A songwriter who also plays or produces still qualifies on that, and
// then the page lists every album, songwriting ones included.
const SONGWRITING = /^Written[- ]By/;
const ARTIST = 'Artist'; // the role of the album's main artist (not a credit; it doesn't count toward a page either)
const counts = role => splitRoles(role).some(part => !SONGWRITING.test(part) && part !== ARTIST);
const isLeading = role => splitRoles(role).some(part => LEADING.test(part));

// `data/people.json` can list people to leave without a page (a session player who is on a lot of records
// and doesn't need a page), by Discogs artist id and name. Like the other data files it fails the build
// instead of quietly doing nothing: an id Discogs doesn't know, or a name that isn't that id's.
function validateExclusions(exclude, data) {
  for (const [id, name] of Object.entries(exclude)) {
    if (!data.people[id]) throw new Error(`Unknown Discogs artist id in people.json: ${id}`);
    if (displayArtist(data.people[id]) !== name) throw new Error(`people.json says ${id} is ${name}, but it is ${displayArtist(data.people[id])}`);
  }
}

// Every artist with a catalog in reference/ (the ARTISTS page) gets a people page, whatever their credit count:
// Tomita, whose six albums are mostly credited to "Tomita" as the artist, or a band like Led Zeppelin, whose
// members Discogs doesn't credit at all. A catalog's file name is the artist's slug (see CLAUDE.md), so the
// artist is the Discogs main artist of those albums whose name has that slug. A catalog that matches no Discogs
// artist fails the build instead of quietly getting no page.
export const REFERENCE_SLUGS = fs.readdirSync(path.resolve('reference'))
  .filter(name => name.endsWith('.json')).map(name => name.replace(/\.json$/, ''));

function referenceArtistIds(albums, data, referenceSlugs) {
  const ids = new Set();
  for (const ref of referenceSlugs) {
    const votes = new Map();
    for (const album of albums.filter(album => slug(album.artist) === ref)) {
      for (const id of new Set(album.copies.flatMap(copy => enrichmentFor(copy, data)?.artists ?? []))) {
        if (data.people[id] && slug(displayArtist(data.people[id])) === ref) votes.set(id, (votes.get(id) ?? 0) + 1);
      }
    }
    const [best] = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    if (!best) throw new Error(`The catalog reference/${ref}.json matches no Discogs artist in the collection`);
    ids.add(best[0]);
  }
  return ids;
}

// The credits come from Discogs (the export keeps only credits that have a Discogs artist id), per
// release; an album's credits are the union over its owned copies. People are told apart by Discogs
// artist id, so two Bill Evanses stay two people.
//
// Returns pages biggest first (ties by name): { id, name, slug, topRole, entries: [{ album, roles }] },
// with entries in year order (undated last) and `roles` the distinct role strings on that album.
export function buildPeoplePages(albums, data = enrichment, {
  minAlbums = MIN_ALBUMS, leadMinAlbums = LEAD_MIN_ALBUMS, exclude = config.exclude ?? {}, referenceSlugs = [],
} = {}) {
  validateExclusions(exclude, data);
  const referenced = referenceArtistIds(albums, data, referenceSlugs);
  for (const id of referenced) if (id in exclude) throw new Error(`people.json excludes ${exclude[id]}, who has a catalog in reference/`);
  const byPerson = new Map();
  for (const album of albums) {
    const roles = new Map();
    for (const copy of album.copies) {
      for (const [id, role] of enrichmentFor(copy, data)?.credits ?? []) {
        roles.set(id, [...new Set([...(roles.get(id) ?? []), role])]);
      }
    }
    // The main artist of the album is on it too, whether or not Discogs also credits them as a player.
    for (const id of new Set(album.copies.flatMap(copy => enrichmentFor(copy, data)?.artists ?? []))) {
      roles.set(id, [ARTIST, ...(roles.get(id) ?? [])]);
    }
    for (const [id, list] of roles) {
      const entries = byPerson.get(id) ?? [];
      entries.push({ album, roles: list });
      byPerson.set(id, entries);
    }
  }

  const people = [...byPerson]
    .filter(([id]) => !(id in exclude))
    .filter(([id, entries]) => referenced.has(id) || entries.filter(({ roles }) => roles.some(counts)).length >= minAlbums ||
      entries.filter(({ roles }) => roles.some(isLeading)).length >= leadMinAlbums)
    .map(([id, entries]) => {
      const tally = new Map();
      for (const { roles } of entries) for (const role of new Set(roles.filter(counts).flatMap(splitRoles).filter(part => !SONGWRITING.test(part)).map(part => part.replace(/\s*\[.*?\]/g, '').trim()))) tally.set(role, (tally.get(role) ?? 0) + 1);
      const topRole = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? ARTIST;
      return {
        id, name: displayArtist(data.people[id]), topRole,
        entries: entries.sort((a, b) => (a.album.year ?? 9999) - (b.album.year ?? 9999)),
      };
    });

  // A name shared by two people (or an unsluggable one) gets the Discogs id on its slug.
  const taken = new Map();
  for (const person of people) taken.set(slug(person.name), (taken.get(slug(person.name)) ?? 0) + 1);
  for (const person of people) {
    person.slug = taken.get(slug(person.name)) > 1 ? `${slug(person.name)}-${person.id}` : slug(person.name);
  }
  return people.sort((a, b) => b.entries.length - a.entries.length || a.name.localeCompare(b.name) || a.id - b.id);
}

let cached;
export function loadPeoplePages() {
  cached ??= buildPeoplePages(loadAlbumPages().albums, enrichment, { referenceSlugs: REFERENCE_SLUGS });
  return cached;
}

// The credits block of an album page for one copy: [{ role, people: [{ name, slug | null }] }]. A combined
// role string is split, so a person appears once under each of their roles. A person links (slug) when they have a page.
export function creditRows(copy, pages, data = enrichment) {
  const slugs = new Map(pages.map(person => [person.id, person.slug]));
  const rows = new Map();
  for (const [id, role] of enrichmentFor(copy, data)?.credits ?? []) {
    for (const part of splitRoles(role)) {
      const row = rows.get(part) ?? [];
      if (!row.some(person => person.id === id)) row.push({ id, name: displayArtist(data.people[id]), slug: slugs.get(id) ?? null });
      rows.set(part, row);
    }
  }
  // Release-level credits arrive sorted and track-level ones after them, so sort here: roles A-Z, names A-Z.
  return [...rows]
    .map(([role, people]) => ({ role, people: people.sort((a, b) => a.name.localeCompare(b.name)).map(({ id, ...person }) => person) }))
    .sort((a, b) => a.role.localeCompare(b.role));
}

// Credit roles fall into four groups for the album page, so production staff don't sit among the players.
// A role is classified by its first part with any [bracketed detail] dropped ("Arranged By, Conductor" is
// writing); anything not recognised (every instrument, vocals, conductor, orchestra ...) is a player.
export const CREDIT_GROUPS = [
  ['players', 'musicians'],
  ['writing', 'written and arranged'],
  ['production', 'production'],
  ['sleeve', 'sleeve'],
];
const WRITING = /^(Written[- ]By|Text By|Script By|Songwriter|Screenwriter|Transcription By|Composed By|Music By|Lyrics By|Words By|Arranged By|Orchestrated By|Adapted By|Libretto|Translated By|Score)/;
const SLEEVE = /(Photograph|Notes|Sleeve|Design|Art Direction|Artwork|Cover|Illustration|Painting|Graphic|Layout|Typography|Creative Director|Concept|Lettering|Drawing|Calligraphy)/i;
const PRODUCTION = /(Produc|Engineer|Recorded|Mixed|Mastered|Remastered|Lacquer|Cut By|Edited|Editor|Supervis|Coordinator|Technician|Management|Manager|A&R|Post Production|Transferred|Restoration|Remix|Compil|Research|Consultant|Administrator|Public Relations|Contractor|Crew|Legal|Stylist|Hair|Make-Up|Promotion|Booking|Marketing|Advisor|Lighting|Lithography|Plated By|Cameraman|Cinematograph|Tape Op|Copyist|Tuner)/i;
export function creditGroup(role) {
  const first = role.split(', ')[0].replace(/\s*\[.*?\]/g, '').trim();
  return WRITING.test(first) ? 'writing' : SLEEVE.test(first) ? 'sleeve' : PRODUCTION.test(first) ? 'production' : 'players';
}

// creditRows() split into the groups above, in that order, skipping empty ones. Each group carries the
// borders of its box on the album page: a top border to click (`top` parts around the [+]/[-] marker and the
// label) and a bottom border with the number of distinct people in the group. Both are FRAME_WIDTH wide.
export function creditGroups(copy, pages, data = enrichment) {
  const rows = creditRows(copy, pages, data);
  return CREDIT_GROUPS
    .map(([key, label]) => ({ key, label, rows: rows.filter(row => creditGroup(row.role) === key) }))
    .filter(group => group.rows.length)
    .map(group => {
      const count = new Set(group.rows.flatMap(row => row.people.map(person => person.name))).size;
      const noun = `${count} ${count === 1 ? 'person' : 'people'}`;
      return {
        ...group, count, noun,
        top: { lead: '╔══ ', gap: ' ═ ', tail: ` ${'═'.repeat(FRAME_WIDTH - 12 - group.label.length)}╗` },
        bottom: `╚${'═'.repeat(FRAME_WIDTH - 6 - noun.length)} ${noun} ══╝`,
      };
    });
}

// One role-column width (in columns) for every group of a copy's credits, so the names line up from box to
// box: as wide as the longest role anywhere in the copy, capped so a very long role wraps instead.
export function roleColumn(groups, max = ROLE_COLUMN_MAX) {
  return Math.min(max, Math.max(0, ...groups.flatMap(group => group.rows.map(row => row.role.length))));
}
export const ROLE_COLUMN_MAX = 34;

// The numbers for the /people/ stats block: people with a page, everyone credited (credits and main artists),
// and how many albums have any credit. They come from the Discogs dump, so the date is the dump's month.
export function peopleStats(albums, pages, data = enrichment) {
  const credited = new Set();
  const withCredits = new Set();
  for (const album of albums) {
    for (const copy of album.copies) {
      const entry = enrichmentFor(copy, data);
      for (const [id] of entry?.credits ?? []) { credited.add(id); withCredits.add(album); }
      for (const id of entry?.artists ?? []) credited.add(id);
    }
  }
  const dumped = new Date(`${data.dumpDate}-01T00:00:00`);
  return {
    pages: pages.length, credited: credited.size, albums: withCredits.size,
    dump: Number.isNaN(dumped.getTime()) ? data.dumpDate : dumped.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
  };
}

// The three lines of the people stats block (the /people/ index and every person's page).
export function peopleStatLines(albums, pages, data = enrichment) {
  const stats = peopleStats(albums, pages, data);
  return [`Stats :: ${stats.pages} people`, `${stats.credited} credited :: on ${stats.albums} albums`, `Discogs dump, ${stats.dump}`];
}
