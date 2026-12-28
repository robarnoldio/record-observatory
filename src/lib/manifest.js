import { headingLine } from './text.js';

// Bump when a field is renamed, removed or changes meaning, so older tools fail loudly.
// Adding a field does not need a bump.
export const SCHEMA_VERSION = 1;

// The published album manifest (`/albums.json`): one entry per album page, in index order.
// It carries only what the pages already show, and none of Discogs' marketplace/community fields.
// `artist` and `title` are the full names; `shortArtist` and `shortTitle` are the shortened
// forms the album-page heading uses (headingLine), so a tool prints what the site shows.
export function buildManifest(albums, exportDateString) {
  const titlesByArtist = new Map();
  for (const album of albums) {
    const titles = titlesByArtist.get(album.artistKey) ?? [];
    titles.push(album.title);
    titlesByArtist.set(album.artistKey, titles);
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    collectionExport: exportDateString,
    albums: albums.map(album => {
      const heading = headingLine(album.artist, album.title,
        titlesByArtist.get(album.artistKey).filter(title => title !== album.title));
      return {
        href: album.href,
        artist: album.artist,
        title: album.title,
        shortArtist: heading.artistText,
        shortTitle: heading.titleText,
        year: album.year,
        copies: album.copies.length,
      };
    }),
  };
}
