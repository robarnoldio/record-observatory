#!/usr/bin/env python3
"""Export the collection's enrichment from the Discogs SQLite database to one flat JSON file.

  python3 discogs-export.py observatory.db OUT.json

Run where the database lives (it is not committed); commit OUT.json as data/discogs-enrichment.json.
One entry per collection release, keyed by Discogs release_id (as a string):

  "masterId":   the Discogs master this release belongs to (the recording, across pressings), if any
  "masterYear": the master's (original) year, omitted when there is none
  "tracks":     [[position, title, duration], ...] in Discogs order; duration is "" when unknown
  "credits":    [[artist_id, role], ...] one per person and role: the release-level credits in Discogs
                order, then any credits attached to individual tracks (credits without a Discogs artist
                id are left out; which tracks a credit covers is not kept)

  "artists":    [artist_id, ...] the release's main artists, in Discogs order (Various and Unknown Artist
                are left out)

and a top-level "people" map of artist_id (string) to name for every id used in a credit or as a main artist.

Only data the pages show is exported: no marketplace or community fields (the dump has none) and no
raw XML. Standard library only.
"""
import json
import sqlite3
import sys


def main(db_path, out_path):
    db = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
    dump_date = db.execute("select value from meta where key = 'dump_date'").fetchone()[0]
    releases = {}
    rows = db.execute(
        """select r.id, r.master_id, m.year from releases r left join masters m on m.id = r.master_id
           where r.in_collection = 1 order by r.id""")
    for release_id, master_id, master_year in rows:
        entry = {}
        if master_id and master_id > 0:
            entry['masterId'] = master_id
        if master_year and master_year > 0:
            entry['masterYear'] = master_year
        releases[str(release_id)] = entry
    for release_id, position, title, duration in db.execute(
            """select t.release_id, t.position, t.title, t.duration from tracks t
               join releases r on r.id = t.release_id where r.in_collection = 1
               order by t.release_id, t.idx"""):
        releases[str(release_id)].setdefault('tracks', []).append([position or '', title or '', duration or ''])
    people = {}
    for release_id, artist_id, name, role in db.execute(
            """select x.release_id, x.artist_id, x.name, x.role from release_credits x
               join releases r on r.id = x.release_id
               where r.in_collection = 1 and x.artist_id > 0 and coalesce(x.role, '') <> ''
               order by x.release_id, x.rowid"""):
        # Various (194) and Unknown Artist (355) are Discogs placeholders, not people.
        if artist_id in (194, 355):
            continue
        credit = [artist_id, role]
        credits = releases[str(release_id)].setdefault('credits', [])
        if credit not in credits:
            credits.append(credit)
            people[str(artist_id)] = name
    # Credits can also be attached to individual tracks (a session cast on "The Dude" is credited this way,
    # and 37 releases have no other credits). They merge in after the release-level ones, once per person and role.
    for release_id, artist_id, name, role in db.execute(
            """select t.release_id, t.artist_id, t.name, t.role from track_artists t
               join releases r on r.id = t.release_id
               where r.in_collection = 1 and t.kind = 'credit' and t.artist_id > 0 and coalesce(t.role, '') <> ''
               order by t.release_id, t.track_idx, t.rowid"""):
        if artist_id in (194, 355):
            continue
        credit = [artist_id, role]
        credits = releases[str(release_id)].setdefault('credits', [])
        if credit not in credits:
            credits.append(credit)
            people.setdefault(str(artist_id), name)
    for release_id, artist_id, name in db.execute(
            """select a.release_id, a.artist_id, a.name from release_artists a
               join releases r on r.id = a.release_id
               where r.in_collection = 1 and a.artist_id > 0 order by a.release_id, a.position"""):
        if artist_id in (194, 355):
            continue
        artists = releases[str(release_id)].setdefault('artists', [])
        if artist_id not in artists:
            artists.append(artist_id)
            people.setdefault(str(artist_id), name)
    out = {'schemaVersion': 1, 'dumpDate': dump_date, 'people': people, 'releases': releases}
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(f'{len(releases)} releases, {sum(len(r.get("tracks", [])) for r in releases.values())} tracks, '
          f'{sum(len(r.get("credits", [])) for r in releases.values())} credits, {len(people)} people, dump {dump_date}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
