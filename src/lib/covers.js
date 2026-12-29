// Cover art. The images live on the covers host (see covers-server/), never in this repo; the repo holds only
// which image belongs to which release. `data/covers.json` is the sync's output (scripts/cover-sync.py):
// { "<release_id>": { hash, source, kind, mbid } }. `data/cover-overrides.json` is hand-written and wins over the
// sync: { "<release_id>": "<16-hex hash of an image already on the host>" }, or null to show no cover for a
// release whose automatic match is wrong.
import covers from '../../data/covers.json' with { type: 'json' };
import overrides from '../../data/cover-overrides.json' with { type: 'json' };

export const COVER_HOST = 'https://covers.robarnold.io';
const HASH = /^[0-9a-f]{16}$/;

export function coverUrl(hash, size) {
  return `${COVER_HOST}/img/${hash}-${size}.jpg`;
}

// The cover for one release id, or null. An override has no MusicBrainz id, so it carries no credit link.
export function coverFor(releaseId, data = covers, manual = overrides) {
  const overridden = Object.hasOwn(manual, releaseId);
  const hash = overridden ? manual[releaseId] : data[releaseId]?.hash;
  if (!hash) return null;
  const entry = overridden ? null : data[releaseId];
  return {
    hash,
    src: coverUrl(hash, 250),
    src2x: coverUrl(hash, 500),
    // 'release' art is this pressing's own; 'release-group' art is the album's, possibly from another pressing.
    kind: entry?.kind ?? 'manual',
    credit: entry?.mbid ? `https://musicbrainz.org/${entry.kind}/${entry.mbid}` : null,
  };
}

// An album page's cover: the first copy that has one.
export function albumCover(album, data = covers, manual = overrides) {
  for (const copy of album.copies) {
    const cover = coverFor(copy.release_id, data, manual);
    if (cover) return cover;
  }
  return null;
}

// Fails loudly on an override that cannot work: a malformed hash or a release not in the collection.
export function checkOverrides(releaseIds, manual = overrides) {
  const known = new Set(releaseIds);
  for (const [id, hash] of Object.entries(manual)) {
    if (!known.has(id)) throw new Error(`data/cover-overrides.json: release_id ${id} is not in the collection`);
    if (hash !== null && !HASH.test(hash)) throw new Error(`data/cover-overrides.json: ${id} needs a 16-character hex hash or null, got ${hash}`);
  }
}

// What an album page credits in its footer: the distinct MusicBrainz pages behind its covers, and whether any
// cover is a release group's (the album's art, possibly from another pressing).
export function coverCredits(covers) {
  return {
    credits: [...new Set(covers.map(cover => cover?.credit).filter(Boolean))],
    groupArt: covers.some(cover => cover?.kind === 'release-group'),
  };
}
