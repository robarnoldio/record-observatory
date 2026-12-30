#!/usr/bin/env python3
"""Mark which releases in the Discogs SQLite database are in your collection, from a collection export CSV.

  python3 discogs-flag.py observatory.db Robarnold-collection-YYYYMMDD-HHMM.csv            # dry run: report only
  python3 discogs-flag.py observatory.db Robarnold-collection-YYYYMMDD-HHMM.csv --apply    # write the flags

discogs-export.py exports the rows with releases.in_collection = 1, so run this after each new CSV and before
the export. It sets the flag to 1 for every CSV release_id that is in the database and to 0 for every other
release, then lists what changed and the CSV ids the database does not have (those need a fresh extract from a
Discogs dump, see the README). The database is opened read-only unless --apply is given. Standard library only.
"""
import csv
import sqlite3
import sys


def main(db_path, csv_path, apply):
    with open(csv_path, encoding='utf-8-sig', newline='') as f:
        rows = [row for row in csv.DictReader(f) if row.get('release_id', '').strip().isdigit()]
    wanted = {int(row['release_id']): f"{row['Artist']} — {row['Title']} [{row['Format']}]" for row in rows}

    mode = 'rw' if apply else 'ro'
    db = sqlite3.connect(f'file:{db_path}?mode={mode}', uri=True)
    flagged = {r[0] for r in db.execute('select id from releases where in_collection = 1')}
    known = {r[0] for r in db.execute(f'select id from releases where id in ({",".join("?" * len(wanted))})', list(wanted))}

    to_set, to_clear, missing = known - flagged, flagged - set(wanted), set(wanted) - known
    print(f'CSV releases: {len(wanted)}   in the database: {len(known)}   flagged now: {len(flagged)}')
    for label, ids in (('will be flagged', to_set), ('will be un-flagged (not in the CSV)', to_clear)):
        print(f'\n{label}: {len(ids)}')
        for i in sorted(ids):
            print(f'  {i}', wanted.get(i, ''))
    print(f'\nnot in the database (no enrichment possible without a new extract): {len(missing)}')
    for i in sorted(missing):
        print(f'  {i}', wanted[i])

    if not apply:
        print('\nDry run: nothing written. Add --apply to write the flags.')
        return
    with db:
        db.executemany('update releases set in_collection = 1 where id = ?', [(i,) for i in to_set])
        db.executemany('update releases set in_collection = 0 where id = ?', [(i,) for i in to_clear])
    print(f'\nWrote {len(to_set)} flags and cleared {len(to_clear)}.')


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2:
        sys.exit(__doc__)
    main(args[0], args[1], '--apply' in sys.argv)
