# Record Observatory

## CSV-driven LP album pages

Visit `/albums/` (also linked from the homepage) to browse every owned LP album.
Pages at `/albums/[artist]/[album]/` use the latest collection CSV selected by
`loadLpCollection()`, with its existing LP-only format filter. Each exact full
title within an artist/group gets one page; all matching owned rows appear as
separate copy sections. No reference JSON, artwork, API, or database is required.
The existing curated artist catalogs are unchanged.

`data/artist-groups.json` optionally maps a display name to exact CSV Artist values:

```json
{
  "Short display name": ["Exact CSV artist credit", "Another exact credit"]
}
```

Leave it `{}` to use original artist credits. A group of one can shorten a long
credit (the 46 credits over 70 characters each have one, named so related records sort together); a group of many combines related credits. Each copy shows its own artist
credit, with numeric Discogs disambiguators suppressed. Unknown credits or duplicate assignments fail the build. Grouping
does not create a curated artist page. Identical full titles within a group merge;
case and punctuation differences remain separate albums.

The initial grouping pass combines recurring classical composer credits across
performers, solo artists with their named ensembles, and a few clearly equivalent
collaboration credits. Mixed-composer records and most co-equal collaborations
remain separate. These are explicit editorial assignments, not automatic matching;
review or refine the exact member arrays in `data/artist-groups.json` as needed.
The dev preview tracks this JSON as a module dependency, so saving grouping edits
refreshes the album index and related pages without restarting the server.

URLs normalize accents and punctuation to lowercase ASCII hyphenated slugs. Title
slugs are capped at 40 characters after normalization. Empty normalized names use
a deterministic hash fallback. Collisions get deterministic hash suffixes (within
the title's 40-character cap), never silent merges. Changing names/grouping can
change URLs; there is no redirect registry. Artist sorting ignores a leading
"The"; automatic artist slugs omit it too. An explicit grouping name controls its
slug, so mapping `"The Beatles": ["The Beatles"]` retains `the-beatles`. Numeric
Discogs artist suffixes such as `(2)` are hidden in displayed credits and slugs,
but original CSV identities are retained internally to prevent accidental merges.

The LP index and detail pages use compact monospace text (1.15 line-height), connected navigation boxes,
and a five-row library statistics header: a sparse `·` dot lattice with three
indented text lines (artists, albums and LP copies, export date). The dots are
decoration and hidden from assistive tech. Brackets identify the selected LP ALBUMS navigation
section. Artist groups place their upper rule before the album list and their
count-bearing lower rule after it. Each album line starts with the album's year: the earliest of its
owned copies' pressing years and the Discogs master's year (`album.year`; the enrichment data supplies the
master year), so a 1974 reissue of a 1968 album shows 1968 and an undated copy takes its master's year.
Albums sort chronologically within each artist by that year (unknown years last, titles breaking ties).
`album.pressingYear` keeps the oldest year of a copy you own, which `yearCopy` uses to pick the copy whose
label and catalog number are shown. Copies remain together and keep
their individual years on the detail page. Only multiple-copy albums show a count
after the title. Album details use dashboard-sized monospace text, with a plain
single-line `artist :: title` heading instead of an H1. Long headings scroll
horizontally rather than wrapping.

The album index has a QWERTY-shaped letter picker under the heading. The selected
letter is bracketed and none is selected by default; clicking it again clears the
filter. Selecting a letter hides every artist group whose display name (ignoring a
leading "The" and accents) starts with another letter. The `*` key after M selects names that don't start with A-Z (like "Weird Al" Yankovic). Vertical
spacing on the album pages is deliberately tight; keep new blocks compact.

Links are the browser's link blue with no underline and no visited color (`src/styles/base.css`).

A two-tier year picker sits to the right of the letter picker (the decade row `? 50s … 20s`,
and, once a decade is chosen, a second row of its two-digit years). Choosing a decade or year
regroups the index by year (the album's year as above, undated albums under `?`), filtered to it,
with two-line rows in artist order (line 1: the artist at the left and the title, the only link,
right-justified, joined by a dot leader; line 2: year and label); choosing again clears. Years are taken
from the Discogs export as-is: a reissue's year is its pressing year, which is accepted noise. The two pickers are
mutually exclusive: using one clears the other. The year list is rendered at build time (hidden
until used) from `groupByYear()` in `src/lib/years.js`.

Keyboard: Tab and Shift-Tab step through nav, the letter picker and every album link in order.
The focused element is an inverse-video cursor (`:focus-visible`, global), album links carry an
explicit `tabindex="0"` so Safari includes them, and the picker is one tab stop (roving
tabindex): the arrow keys, Home and End move between keys and Space or Enter selects.
A focused link also activates on Space (the shared shell adds this; plain links only take Enter,
and Space would scroll the page instead), so links behave like the picker keys.

Names are fitted to the 78-column frame (74 usable columns, indented 2 on each side).
`shorten()` in `src/lib/text.js` cuts a too-long title or artist at its first comma,
slash or paren (leaving at least 8 characters) and adds `…`; with no such marker it
cuts hard at the limit. The album-page heading is `artist :: title` in 74 columns,
shortening the title first and the artist only if the title would get under 12
columns. Album-index rows allow 66 columns for the title (after the year column) and
divider names allow 70. The width is a preference, not a hard rule: if shortening would
make two of an artist's albums read the same, `shortenUnique()` cuts at the first
marker that tells them apart even past the limit, and keeps the whole title when
only the ending does (Volume I vs Volume II). The full text stays available: the copy's `Title` row, a
link's accessible name, and hidden text next to a shortened heading.

Each copy always shows media condition, sleeve condition, and
location (`CollectionFolder`), using `unknown` for missing values. Formats expand
common Discogs abbreviations, multiple-LP counts, and comma/plus-separated tokens;
unrecognized details remain verbatim rather than guessing their meaning.
A `Source` row (`Collection Source`) appears only when populated, and Mono copies
add a `++ in glorious mono ++` line below the listing.

Each copy's divider gains a framed flag line when any of these apply, in priority
order (lowest priorities are dropped if the line would overflow): hand-written
flags from `data/special-flags.json`, `UPGRADE CANDIDATE` (media condition VG or
worse, the same rule as the homepage widget), `BOX SET` (a `Box` token or 3+
discs), vinyl color, `AUDIOPHILE PRESSING` (180 g, Quad, DMM), and
`LIMITED EDITION` (Ltd, Num, RSD). `data/special-flags.json` maps a Discogs
`release_id` to custom flags for details the CSV lacks, such as an 85 LP set
whose Format is only `LP, Comp`; an unknown `release_id` fails the build.

`Collection dedupe` is not interpreted
by these pages yet: its existing reference-matching behavior is unchanged, and a
future album-identity marker convention remains to be defined.

Label pages: `data/labels.json` lists the labels that get a page (slug, display name, an optional `short` name for
the `labels:` row, and a case-insensitive `match` pattern tested against each label string). `/labels/` lists them with
album counts, biggest first, and `/labels/<slug>/` lists the albums, linked from a `labels:` row under the pickers on
the album index. The Discogs `Label` column repeats itself (`Impulse!, Impulse!`), so labels are split
on `, ` and deduped (`labelsOf()` in `src/lib/labels.js`). An album is on a label when any label string on
any owned copy matches, not only the first (`A&M Records, CTI Records` is a CTI pressing), and spelling
variants merge through the pattern (`Impulse!`, `ABC Impulse!`, `MCA Impulse!`). Rows follow the index's
year view (artist and title on line 1, year, catalog number and `also <label>` on line 2), in year order
with undated albums last and the index's artist order within a year. An album on two configured labels
appears on both pages and names the other. A malformed config, a duplicate slug, or a label that matches
no albums fails the build. The label pages bracket the LP ALBUMS nav tab.
The homepage top-labels widget counts with the same rule (`labelCounts()`): labels split and deduped per
record, spelling variants of a configured label folded into its most common spelling, biggest first. It counts
records (copies), so its numbers can run higher than the album counts on the label pages.

The homepage, artist index, and album pages share `navigation.astro`; only the
active navigation section is bracketed and marked with `aria-current`.

The homepage starts with `nowstreaming.astro`: a frame that appears only while playa (moOde) is
playing, filled in by the browser from the Worker's `/now.json` and `/cover` (see
`now-streaming-implementation.md`), so it reflects the moment rather than the build. Title, artist,
and album with year sit beside the cover (8 columns by 4 lines), each shortened like other names to
the columns left (64 with a cover, 74 without), with the full text as a tooltip. The control is ASCII
in the frame header, `[ PLAY ]` / `[ STOP ]` (no ▶/■ glyphs), with its label in inverse video like
a key; keyboard focus inverts the whole control, brackets included, so it stays distinct from the
resting key. The frame's appearance pushes the rest of the page down after the first poll.
`/record-observatory-radio/` is a standalone page (no nav) with the same component pointed at the
always-on test stream (`stream="https://wtf.robarnold.dev/"`); it replaces the original prototype.

The homepage ends with `latestacquisitions.astro`: the 20 most recently acquired
LP copies by CSV `Date Added`, with LAST 20 / LAST 5 controls. Each acquisition
counts separately, including additional copies of an existing album. Undated or
invalid-date entries are excluded. Each entry links to that copy's section on its
album page. Entries display titles only within a 78-character-wide widget; long
titles wrap. Controls are scoped to this component, independent of other dashboard
filters. Deferred UI work is tracked in [BACKLOG.md](BACKLOG.md).

Record of the day and Upgrade candidates link each record to its owned copy's
section on its album page. Records are matched to copies by object identity
(`copyHrefs()`), because Discogs `release_id` values repeat in the CSV. The
aggregate widgets (months, years, source/condition) have no
single album to link to. The top-labels widget links a label to its page (`/labels/<slug>/`) when it is one of
the labels in `data/labels.json`, in both the TOP20 list and the RANDOM pick (built with DOM nodes, not HTML);
other labels stay plain text.
The top-artists widget counts records per grouped artist through the album pages (`artistCounts()` in
`src/lib/albums.js`), so credits that `data/artist-groups.json` folds together add up (Frank Zappa and The
Mothers are one row; "Various" is left out, as it is not an artist). Each row links to the artist's `/artists/<slug>/` catalog page when `reference/<slug>.json`
exists for the artist's display-name slug, and otherwise to the artist's spot on the album index.

`404.astro` is the not-found page: the shared shell and a 78-column frame that names the missing path,
explains that album URLs change when artists are regrouped or titles change (stale sleeve-insert codes),
and suggests up to six pages. It embeds `[href, artist, title]` for every album page plus the artist
catalog and label slugs (about 25 KB compressed), and the browser compares the missing path's slug words
against them: an identical title slug under another artist ranks first, a title in the URL must share
words with the album's title, `/albums/<artist>/` alone lists that artist's albums, and misspelled
`/artists/` and `/labels/` paths find their page. Collision hash suffixes are ignored when matching.

Validate with `node --test src/lib/albums.test.js` and `npm run build`.



## Album manifest (`/albums.json`)

A static file written at build time by `src/pages/albums.json.js` from `buildManifest()`
(`src/lib/manifest.js`), for tools that consume the site (the sleeve-insert printer). It is a second
output of the same album pages, one entry per page in index order: `href`, `artist`, `title`,
`shortArtist`, `shortTitle` (the shortened forms of the album-page heading, so a tool prints what the
site shows), `year` (or null) and `copies`. Top level: `schemaVersion` (bumped when a field is
renamed, removed or changes meaning; adding a field does not bump it) and `collectionExport`. It holds
only what the pages already show. `src/lib/manifest.test.js` compares it with the real page headings.

## Discogs enrichment

`data/discogs-enrichment.json` is exported from the Discogs-dump SQLite database
(`scripts/discogs-export.py`, run where the database lives; see `scripts/discogs-load.py`) and
committed. It is keyed by the CSV's `release_id`; a release logged after the dump month has no entry and
its page shows the CSV view only. The CSV stays authoritative: whatever release you logged is the
release enriched. The file is only read at build time. `src/lib/enrichment.js` holds the rules:

- **Tracklist**: one box per record under each copy's details. The top border names side A and its
  total, the bottom border mirrors side B; sides pair A/B, C/D and so on. A side total shows only when
  every track on that side has a duration. The dump keeps no track type, so a heading ("Side 1 (20:34)",
  "Part II") is an entry with neither a position nor a duration, and it is dropped wherever other
  tracks have positions. Rows are 76 columns (74 plus a two-column margin each side).
- **Original year**: a row under Released when the Discogs master's year is earlier than the pressing's.
- **Different recordings split**: copies with the same artist and title normally share a page, but when
  they belong to different Discogs masters they are different recordings, and each master gets its own
  page titled `Title (master year)` (`buildAlbumPages`' `masterOf` option; four conductors' "The Planets"
  became four pages). A copy with no master joins the lowest master's page. The `Collection dedupe`
  column is a different thing (intentional duplicates of one recording) and still isn't read by the pages.
- **Credits**: each copy ends with its credits in up to four boxes: musicians, written and arranged,
  production, sleeve. Each box's top border is its toggle (musicians start open, the rest closed) and its
  bottom border counts the distinct people in it. Credits include those Discogs attaches to individual
  tracks (a session cast is credited that way), and a combined role ("Backing Vocals, Arranged By [Vocals]")
  is split so a person appears once under each role. The role column is one width per copy (the longest
  role, at most 34 columns) and names wrap at column 78, the right edge of the borders. Each toggle is a tab
  stop (`tabindex="0"`), placed after the Discogs link.
- **People**: a person gets a page at `/people/<slug>/`, linked from the credits, when they are credited
  on at least `MIN_ALBUMS` (8) albums, or on at least `LEAD_MIN_ALBUMS` (5) in a leading role (arranger,
  orchestrator, conductor, producer, composer); both constants are in `src/lib/people.js`. Songwriting
  credits (`Written-By`) don't count toward either, or every Tin Pan Alley songwriter would get a page.
  Every artist with a catalog in `reference/` (the ARTISTS page) also gets one, whatever their credits;
  a catalog that matches no Discogs artist fails the build. A page lists every album the person is on:
  their credits, plus the albums they are the main artist of (role "Artist"; a band such as Led Zeppelin
  gets a page that lists its albums, but its members aren't credited). `data/people.json` lists people to
  leave without a page, by Discogs artist id and name (session players); an unknown id, a name that
  doesn't match, or an artist with a reference catalog fails the build. The `/people/` index lists them
  most albums first with their most common role. People are told apart by Discogs artist id, so a shared
  name gets the id on its slug. Credit links on album pages are not tab stops (`tabindex="-1"`), so
  Tab runs Discogs, credits toggles, prev, return to index, next. People pages bracket their own PEOPLE
  tab (the fourth, lowered like ARTISTS; the tab rules are drawn from the tab names by `navRules()` in
  `src/lib/frame.js`). The `/people/` stats block is people-centric: people with a page, everyone credited,
  albums with credits, and the Discogs dump month the credits come from (`peopleStats()`).

## Refreshing the data

After a new Discogs collection export, put the CSV in `data/collection/` and run one command:

```
npm run refresh                 # enrichment, covers, build, tests, report
npm run refresh -- --dry-run    # what changed in the export; writes nothing
npm run refresh -- --wait 600   # wait longer for the cover sync (default 180 s, 0 = don't wait)
npm run refresh -- --no-covers  # enrichment only
```

`scripts/refresh.mjs` talks to the data host (`dinkyboi`, override with `REFRESH_HOST`) over ssh. It copies the
CSV and the scripts over; runs `scripts/discogs-flag.py --apply` (marks the CSV's releases `in_collection` in
`~/observatory/observatory.db`) and `discogs-export.py`; copies `data/discogs-enrichment.json` back; writes the
cover worklist, starts `cover-sync.py` in `~/covers` unless one is already running, waits for it up to the time
given, and copies back whatever `covers.json` it has (the sync rewrites its outputs every 25 albums, and the images
are stored before an album is recorded, so a copy mid-run never points at a missing image); builds; runs the tests;
and reports what changed and how far the sync got. It commits and pushes nothing. A long sync (a first run, or a
big batch of new albums) keeps running on the host: run `npm run refresh` again later, it picks up the progress.
Needs once, on the host: `~/covers/user-agent.txt` holding MusicBrainz's `App/version ( contact )` string.

A CSV release that is not in the database (it names them) has no enrichment; fixing that means a fresh extract
from a Discogs dump (`scripts/discogs-extract.py`, then `discogs-load.py`, which rebuilds the database).

## Browsing the enrichment database

`datasette/` is a Datasette front end over `~/observatory/observatory.db` on the data host (read-only, opened
immutable). Its compose file lives where the host keeps them, `/opt/compose/datasette/` (copy `compose.yml` and
`metadata.yml` there; `docker compose up -d`). It listens on the host's LAN address only (no login, so it is not behind the tunnel): open
http://192.168.1.20:8001/ from the home network. `metadata.yml` holds the saved queries
(musicians and pairs credited on the most of your albums, companies, label catalog runs, other pressings of
masters you own, an artist's albums with owned or not); add more there and restart the container.

## Cover art

### Your own photos

Camera settings and the session checklist: [docs/cover-capture.md](docs/cover-capture.md).

`npm run covers -- <session folder> --review` (macOS, needs the Xcode command line tools) turns a folder of
sleeve photos, front then back in filename order, into named covers. It straightens and crops each sleeve
(`scripts/cover-scan.swift`, Vision), reads its text, suggests the release from a full collection export (the
newest one in the session folder, else in `data/collection/`) and opens a review page served on this Mac only
(`scripts/cover-review.mjs`, port 4545). There you accept or search for a name, leave a pair out, turn or swap
shots, pick a crop's corners by hand, say a back was never shot or a shot is a stray (later pairs are made
again), and publish. `--folder "<name>"` prefers the releases in that Discogs folder. The same corrections
exist as command line options (see `scripts/cover-ingest.mjs`). Decisions are saved in the folder's
`session.json`; photos are only read.

Publishing takes the confirmed pairs: it makes square 250 and 500 px fronts, copies them to the covers host
and checks they are served, archives the photos untouched in `~/covers/originals/<release_id>/` there, and
adds the hashes to `data/cover-overrides.json`. Publishing again sends only what changed and withdraws a cover
whose name was taken back. Then test, build, commit and push. A release that is only in the session folder's
newer export is brought in with `npm run refresh` first. The export is read at startup, so restart the page
after adding one. Rules and tests: `src/lib/coveringest.js`.

### Automatic covers

Covers come from MusicBrainz and the Cover Art Archive (CAA), never from Discogs (its API terms limit caching
and storing content). The images are stored and served by a small container; the repo keeps only which
image belongs to which release.

- **Sync** (`scripts/cover-worklist.mjs` writes the albums to look up; `scripts/cover-sync.py` runs on the
  host that serves the covers, standard library only, resumable). For each album it tries, in order, and
  stops at the first rung with art: a MusicBrainz release linked to the copy's Discogs release id; a barcode
  match (barcodes come from the Discogs dump) with a matching title; the release group linked to the Discogs
  master id; an artist and title search. Titles must be equal after dropping parentheticals, "the" and
  punctuation; a looser match (equal lead title before a ` / ` or `: `, or one title containing the other at
  80% length) is accepted only with a matching artist and listed in `review.json`. Containment alone is not
  enough ("Concerts" is not "Sun Bear Concerts"). It sends the `User-Agent` it is given, MusicBrainz asks for
  `App/version ( contact )`, and paces itself at 1.1 s a request; MusicBrainz also sheds load from a shared
  global zone (HTTP 503, `Retry-After: 1`), so a lookup that is still refused after eight backoffs is left
  unrecorded and retried on the next run, never recorded as "no cover". A full run took about nine hours.
- **Output** (`out/`): `img/<hash>-250.jpg` and `-500.jpg` (the hash is of the image, so a file never
  changes), `covers.json`, `review.json` (loose matches and links whose title differs, to check by eye),
  `misses.json` (albums with no cover), and `state.json`.
- **Serving** (`covers-server/`): nginx in a container on the same host, `docker compose up -d` from
  `/opt/compose/covers` (copy `compose.yml` and `nginx.conf` there; the images stay in `~/covers/out/img`, where the sync writes them), read-only, answering only `/img/<16 hex>-250|500.jpg` with a one-year immutable cache
  header. A cloudflared tunnel route points `covers.robarnold.io` at `http://localhost:8083`. It never fetches
  on a miss. To take a cover down, delete its files and drop it from `data/covers.json`.
- **In the repo**: `data/covers.json` (the sync's `release_id` to `{hash, source, kind, mbid}` map, copied
  from the host) and `data/cover-overrides.json`: `{ "<release_id>": "<hash of an image on the host>" }` for a
  scan of your own, or `null` to show no cover where the automatic one is wrong. An override beats the sync,
  and an unknown release id or a malformed hash fails the build (`src/lib/covers.js`).
- **On the page**: a 250 x 250 slot as a third column of each copy's details block, right edge on column 78,
  with the Discogs link under it (still the first Tab stop). Each copy shows its own release's cover when it
  has one, otherwise the album's. Clicking it opens the 500 px image in a `<dialog>`; click or Esc closes it
  (mouse only, so the Tab order is unchanged). An album without a cover gets a bordered "no cover" box of the
  same size. The credit is a stepped footer (`stairPrefixes()` in `frame.js`) with a MusicBrainz link, and it
  says so when the art is a release group's and may be another pressing.
- **Swipe on the text view too**: a swipe left or right on the text page goes to the next or previous album
  (`<AlbumKeys swipe />`), with the same rules and a hint on touch devices. Space and the arrow keys stay scroll
  keys there, since the page is long.
- **Cover view** (`/albums/<artist>/<album>/cover/`, `src/pages/albums/[artist]/[album]/cover.astro`): a second
  page per album for flipping through the collection like a crate, laid out like a terminal screen so nothing
  moves between albums. It starts at the nav's left edge; the rows under the cover are indented 4 columns
  (the closing rule is not), and each row is cut to 74 columns by `src/lib/coverrows.js`: (1) `artist :: title` (`headingLine`), (2) `year :: label :: catalog#`
  (copy 1; the catalog number goes first, then the label is shortened), (3) format flags and conditions (the last
  items drop first), (4) `[+] N copies` when there are two or more (a `<details>`; the list pushes the rows below it and the closing rule down; Esc closes it), (5) blank, and (6) a closing rule that shuts the nav box: `╚═══════ exported dec 15 :: cover art o--> MusicBrainz (*) <--o ═════════════╝` (the text starts at a fixed column; the closing run of `═` takes up the slack, and `(*)` is left out when the art is this pressing's)
  (the `(*)` means the art may be from another pressing). No tracks or credits. The `[TEXT] :: COVER` toggle
  links the two views. It lives in the nav (below).
  There is no visible prev/next row: visually hidden links (out of the Tab order) carry `data-prev`, `data-next` and
  `data-index` for the keys and swipes, and stay in the view you are in. The Discogs link is in the nav's rule
  (`discogs`, the first copy's release) and is the only Tab stop besides the copies toggle; the view toggle is a mouse target. Keys (`albumkeys.astro`): `v`
  switches view on either page; on the cover view Space shows the next album, Shift+Space the previous, and
  the arrow keys do the same, whenever no link, button or dialog has focus. On a touch screen a swipe left
  shows the next album and a swipe right the previous (one finger, at least 60 px and mostly sideways, ignored
  while pinch-zoomed or on a line that scrolls sideways), and a swipe up goes to the index, but only when the page
  was already scrolled to its end (otherwise it is a scroll). The text view shows a dim hint on touch devices;
  the cover view has none (a focused link keeps Shell's Space-activates-link rule). The index and the other pages
  still link to the text view.
- **A subordinate row in the nav**: `Navigation` takes `through` (hide the tabs after that one) and `trail`
  (`{ segments, note }`), passed down through `Shell` and `AlbumTextLayout` as `navThrough` and `navTrail`. The
  bottom rule then carries on past the last tab, in the place the next tab would take, to column 78, with the
  segments set into it and an optional note: `navRules(texts, indent, trail)` in `src/lib/frame.js` draws it. After
  a raised tab (LP ALBUMS) nothing is drawn under the tab and the rule starts with `╚` under its right bar; after
  a lowered one (ARTISTS) the tab loses its right bar and its own rule just keeps going. The album pages end the
  nav at LP ALBUMS (PEOPLE is hidden) and put the view toggle in the rule (`viewToggleTrail()` in
  `src/lib/navtrail.js`; the other view is a link, `tabindex="-1"`, so the Tab order is unchanged); an artist's
  catalog page ends it at ARTISTS and names the artist and the export date in the rule. Other pages show the
  four tabs as before. The right end is column 78 counted from the nav's own left edge; on a wide window the
  frames below are indented 4rem, so it lines up with them on phones and narrow windows, not on wide ones.
