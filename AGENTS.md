## Development

Open work lives in `BACKLOG.md`: check it first and tick items off in the same commit as the work.

```
astro dev --background     # start the dev server (manage with `astro dev stop|status|logs`)
npm test
npm run build
```

Tests and the build must pass before every commit.
The Astro dev toolbar is disabled in `astro.config.mjs`: its buttons add Tab stops ahead of the page,
which gets in the way of testing keyboard navigation.
`README.md` is the design record
for the pages (URLs, grouping, flags, picker, truncation, keyboard); read it before changing them.

`CLAUDE.md` is a symlink to this file. Edit `AGENTS.md` and never write to `CLAUDE.md`: a write
through the symlink replaces this file.

## Data

- `data/collection/Robarnold-collection-*.csv`: the newest file (by filename) is used automatically.
- `data/artist-groups.json`: editorial artist groupings and short names (a group of one shortens a
  long credit). Unknown credits or duplicate assignments fail the build on purpose, as do
  unresolved URL collisions.
- `data/special-flags.json`: hand-written album-page flags keyed by Discogs `release_id`, for things
  the CSV can't say. An unknown `release_id` fails the build.
- `data/labels.json`: the labels that get a page under `/labels/` (slug, display name, optional
  `short` name, case-insensitive `match` pattern). A malformed entry or a label that matches no
  albums fails the build.
- `reference/*.json`: curated artist catalogs that drive the artists pages and completeness bars.
  The filename is the artist's URL and display name (`/artists/<slug>/`), so name it with the slug of
  the artist's display name on the album pages (`antonio-carlos-jobim.json`, not `jobim.json`). The
  top-artists widget links an artist to its catalog only when those slugs match; otherwise it falls
  back to the artist's entry on the album index, silently.

The CSV is not clean. `release_id` is not unique (about 20 repeats), so match records to album
copies by object identity (`hrefs` from `loadAlbumPages()`), never by `release_id`.
`loadLpCollection()` is cached so every consumer shares the same record objects; don't mutate them.

## Code layout

- Shared rules live in `src/lib/`, not in components.
- Homepage widgets mostly take `collection` as a prop; the album components call `loadAlbumPages()`
  directly. Follow the neighbouring component.

## Commits

Small and focused: one logical change per commit, with the build and tests passing so each
commit is deployable (`main` feeds `.github/workflows/daily-deploy.yml`). Keep unrelated edits
out. Don't push unless asked. Don't rewrite pushed history.
