// Writes the list of albums the cover sync has to find art for.
//
//   node scripts/cover-worklist.mjs > /tmp/worklist.json
//
// One entry per album page. `releaseIds` are every copy's Discogs release id, because the sync's result is
// keyed by release id and applies to each copy (a repeated release_id is the same release, so the same cover).
import { loadAlbumPages } from '../src/lib/albums.js';
import { enrichmentFor } from '../src/lib/enrichment.js';

const { albums } = loadAlbumPages();
const items = albums.map(album => {
  const copies = album.copies.filter(copy => /^\d+$/.test(copy.release_id));
  const masters = [...new Set(copies.map(copy => enrichmentFor(copy)?.masterId).filter(Boolean))];
  return {
    href: album.href,
    releaseIds: [...new Set(copies.map(copy => copy.release_id))],
    masterIds: masters,
    artist: album.artist,
    title: album.title.replace(/ \(\d{4}\)$/, ''),
    year: album.year ?? null,
  };
}).filter(item => item.releaseIds.length > 0);

process.stdout.write(JSON.stringify(items, null, 1));
console.error(`${items.length} albums, ${items.filter(i => i.masterIds.length).length} with a master`);
