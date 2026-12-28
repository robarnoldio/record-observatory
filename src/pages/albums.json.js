import { loadAlbumPages } from '../lib/albums.js';
import { buildManifest } from '../lib/manifest.js';

// Static at build time: /albums.json, the single source for tools that consume the site.
export function GET() {
  const { albums, exportDateString } = loadAlbumPages();
  return new Response(JSON.stringify(buildManifest(albums, exportDateString), null, 1) + '\n', {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
