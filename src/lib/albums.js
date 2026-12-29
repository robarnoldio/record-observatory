import { createHash } from 'node:crypto';
import groups from '../../data/artist-groups.json' with { type: 'json' };
import { loadLpCollection } from './collection.js';
import { enrichmentFor } from './enrichment.js';
import { validateSpecialFlags } from './formats.js';

function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 10);
}

export function slug(value, limit = Infinity) {
  const normalized = value.normalize('NFKD').toLowerCase()
    .replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return (normalized || `untitled-${fingerprint(value)}`).slice(0, limit).replace(/-+$/g, '');
}

export function displayArtist(artist) {
  return artist.replace(/\s*\(\d+\)/g, '').replace(/\s+/g, ' ').trim();
}

function artistSortKey(artist) {
  return artist.replace(/^the\s+/i, '');
}

// A-Z initial used by the album index letter picker; anything else groups under '#'.
export function artistInitial(artist) {
  const first = artistSortKey(artist).normalize('NFKD').replace(/\p{M}/gu, '').trim()[0]?.toUpperCase();
  return /^[A-Z]$/.test(first ?? '') ? first : '#';
}

// `masterOf(record)` (optional) returns `{ id, year }` for the Discogs master a copy belongs to. Copies of
// one artist and title normally share a page, but when they belong to different masters they are different
// recordings (four conductors' "The Planets") and each master gets its own page, titled "Title (year)" with
// the master's year. A copy without a master joins the page of the lowest master id.
export function buildAlbumPages(records, groups = {}, { masterOf } = {}) {
  const assignments = new Map();
  const credits = new Set(records.map(record => record.Artist));
  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) {
    throw new Error('Artist groups must be an object mapping display names to CSV artist arrays');
  }
  for (const [name, members] of Object.entries(groups)) {
    if (!name.trim() || !Array.isArray(members) || !members.length) {
      throw new Error(`Invalid artist group: ${name}`);
    }
    for (const credit of members) {
      if (!credits.has(credit)) throw new Error(`Unknown CSV artist in group ${name}: ${credit}`);
      if (assignments.has(credit)) throw new Error(`Artist assigned more than once: ${credit}`);
      assignments.set(credit, name);
    }
  }

  const recordingsOf = new Map(); // [artistKey, title] -> Map(master id -> master year)
  const titleKey = record => JSON.stringify([assignments.get(record.Artist) ?? record.Artist, record.Title]);
  for (const record of records) {
    const master = masterOf?.(record);
    if (!master?.id) continue;
    const masters = recordingsOf.get(titleKey(record)) ?? new Map();
    if (!masters.get(master.id)) masters.set(master.id, master.year ?? null);
    recordingsOf.set(titleKey(record), masters);
  }

  const albums = new Map();
  for (const record of records) {
    if (!record.Artist?.trim() || !record.Title?.trim()) {
      throw new Error(`Missing artist or title for Discogs release ${record.release_id}`);
    }
    const artistKey = assignments.get(record.Artist) ?? record.Artist;
    const artist = displayArtist(artistKey);
    const masters = recordingsOf.get(titleKey(record));
    const masterId = masters?.size > 1 ? (masterOf(record)?.id ?? Math.min(...masters.keys())) : null;
    const title = masterId && masters.get(masterId) ? `${record.Title} (${masters.get(masterId)})` : record.Title;
    const identity = JSON.stringify(masterId ? [artistKey, record.Title, masterId] : [artistKey, record.Title]);
    if (!albums.has(identity)) {
      albums.set(identity, {
        identity, artistKey, artist, title,
        artistSlug: slug(assignments.has(record.Artist) ? artist : artistSortKey(artist)),
        albumSlug: slug(title, 40), copies: [],
      });
    }
    albums.get(identity).copies.push(record);
  }

  // `year` is when the album first came out: the earliest of its copies' pressing years and the Discogs master's
  // year, so a 1974 reissue of a 1968 album sorts as 1968 and an undated copy takes its master's year.
  // `pressingYear` stays the earliest year of a copy you own (null when none is dated).
  const validYear = value => /^\d{4}$/.test(String(value ?? '').trim()) && Number(value) > 0 ? Number(value) : null;
  for (const album of albums.values()) {
    const pressed = album.copies.map(copy => validYear(copy.Released)).filter(Boolean);
    const original = album.copies.map(copy => validYear(masterOf?.(copy)?.year)).filter(Boolean);
    album.pressingYear = pressed.length ? Math.min(...pressed) : null;
    album.year = pressed.length || original.length ? Math.min(...pressed, ...original) : null;
  }

  const artistsBySlug = new Map();
  for (const album of albums.values()) {
    const names = artistsBySlug.get(album.artistSlug) ?? new Set();
    names.add(album.artistKey);
    artistsBySlug.set(album.artistSlug, names);
  }
  for (const album of albums.values()) {
    if (artistsBySlug.get(album.artistSlug).size > 1) {
      album.artistSlug += `-${fingerprint(album.artistKey)}`;
    }
  }

  const routes = new Map();
  for (const album of albums.values()) {
    const route = `${album.artistSlug}/${album.albumSlug}`;
    routes.set(route, (routes.get(route) ?? 0) + 1);
  }
  const finalRoutes = new Set();
  for (const album of albums.values()) {
    if (routes.get(`${album.artistSlug}/${album.albumSlug}`) > 1) {
      album.albumSlug = `${album.albumSlug.slice(0, 29).replace(/-+$/g, '')}-${fingerprint(album.identity)}`;
    }
    album.href = `/albums/${album.artistSlug}/${album.albumSlug}/`;
    // Also guard against a generated suffix matching another title's natural slug.
    if (finalRoutes.has(album.href)) throw new Error(`Unresolved album URL collision: ${album.href}`);
    finalRoutes.add(album.href);
  }
  return [...albums.values()].sort((a, b) =>
    artistSortKey(a.artist).localeCompare(artistSortKey(b.artist)) ||
    a.artistKey.localeCompare(b.artistKey) ||
    (a.year ?? Infinity) - (b.year ?? Infinity) || a.title.localeCompare(b.title));
}

// [artist, records, href] per grouped artist for the homepage widget, biggest first (ties by name).
// Records are counted through the album pages, so every credit that artist-groups.json folds into one
// artist (Frank Zappa and The Mothers) counts together. An artist with a curated catalog (a
// `reference/<slug>.json`) links to its /artists/ page; the rest link to their spot on the album index.
export function artistCounts(albums, referenceSlugs = []) {
  const references = new Set(referenceSlugs);
  const artists = new Map();
  for (const album of albums) {
    const entry = artists.get(album.artistKey) ?? {
      artist: album.artist, count: 0,
      href: references.has(slug(album.artist)) ? `/artists/${slug(album.artist)}/` : `/albums/#artist-${album.artistSlug}`,
    };
    entry.count += album.copies.length;
    artists.set(album.artistKey, entry);
  }
  return [...artists.values()]
    .sort((a, b) => b.count - a.count || a.artist.localeCompare(b.artist))
    .map(({ artist, count, href }) => [artist, count, href]);
}

export function latestAcquisitions(albums, limit = 20) {
  return albums.flatMap(album => album.copies.map((copy, copyIndex) => {
    const dateAdded = copy['Date Added']?.trim() ?? '';
    const timestamp = Date.parse(dateAdded.replace(' ', 'T'));
    return { album, copy, copyIndex, dateAdded, timestamp };
  }))
    .filter(entry => Number.isFinite(entry.timestamp))
    .sort((a, b) => b.timestamp - a.timestamp ||
      a.album.identity.localeCompare(b.album.identity) ||
      (a.copy.release_id ?? '').localeCompare(b.copy.release_id ?? ''))
    .slice(0, limit);
}

// Map each LP record (by object identity) to its album-page URL, anchored at the owned copy.
export function copyHrefs(albums) {
  const hrefs = new Map();
  for (const album of albums) {
    album.copies.forEach((copy, index) => hrefs.set(copy, `${album.href}#copy-${index + 1}`));
  }
  return hrefs;
}

let collection;
export function loadAlbumPages() {
  if (!collection) {
    const { lpCollection, exportDateString } = loadLpCollection();
    validateSpecialFlags(lpCollection);
    const albums = buildAlbumPages(lpCollection, groups, {
      masterOf: record => {
        const entry = enrichmentFor(record);
        return entry?.masterId && { id: entry.masterId, year: entry.masterYear };
      },
    });
    collection = {
      albums, exportDateString, hrefs: copyHrefs(albums),
      artistCount: new Set(albums.map(album => album.artistKey)).size,
      copyCount: lpCollection.length,
    };
  }
  return collection;
}
