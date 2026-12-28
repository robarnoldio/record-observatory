#!/usr/bin/env python3
"""Load extracted Discogs data (CC0) into one SQLite database: the lab's enrichment resource.

  python3 discogs-load.py OUT.db EXTRACT_DIR DUMP_DIR [--dump-date YYYY-MM-DD]

EXTRACT_DIR holds discogs-extract.py's output: lp-releases.xml (every vinyl LP) and
collection-releases.xml (the collection, any format). DUMP_DIR holds the masters, artists and
labels dumps (*.xml or *.xml.gz), which are loaded whole.

Every record is kept twice: as normalized rows for querying, and as its raw XML (zlib-compressed,
column `xml`) so later questions never need the dump again. Release rows note whether the release
is in the collection extract. Standard library only; rebuilds OUT.db from scratch.
"""
import gzip
import importlib.util
import json
import os
import re
import sqlite3
import sys
import time
import xml.etree.ElementTree as ET
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('discogs_extract', os.path.join(HERE, 'discogs-extract.py'))
extract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extract)

SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE releases (
  id INTEGER PRIMARY KEY, title TEXT, status TEXT, country TEXT, released TEXT, year INTEGER,
  master_id INTEGER, is_main_release INTEGER, data_quality TEXT, notes TEXT,
  genres TEXT, styles TEXT, is_lp INTEGER, in_collection INTEGER, xml BLOB);
CREATE TABLE release_artists (release_id INTEGER, position INTEGER, artist_id INTEGER, name TEXT, anv TEXT, join_text TEXT);
CREATE TABLE release_credits (release_id INTEGER, artist_id INTEGER, name TEXT, anv TEXT, role TEXT, tracks TEXT);
CREATE TABLE tracks (release_id INTEGER, idx INTEGER, position TEXT, title TEXT, duration TEXT, type TEXT);
CREATE TABLE track_artists (release_id INTEGER, track_idx INTEGER, kind TEXT, artist_id INTEGER, name TEXT, anv TEXT, role TEXT);
CREATE TABLE release_labels (release_id INTEGER, label_id INTEGER, name TEXT, catno TEXT);
CREATE TABLE release_formats (release_id INTEGER, idx INTEGER, name TEXT, qty TEXT, text TEXT, descriptions TEXT);
CREATE TABLE identifiers (release_id INTEGER, type TEXT, description TEXT, value TEXT, digits TEXT);
CREATE TABLE companies (release_id INTEGER, company_id INTEGER, name TEXT, entity TEXT, catno TEXT);
CREATE TABLE masters (
  id INTEGER PRIMARY KEY, title TEXT, year INTEGER, main_release INTEGER, data_quality TEXT,
  genres TEXT, styles TEXT, xml BLOB);
CREATE TABLE master_artists (master_id INTEGER, position INTEGER, artist_id INTEGER, name TEXT, anv TEXT, join_text TEXT);
CREATE TABLE artists (id INTEGER PRIMARY KEY, name TEXT, realname TEXT, profile TEXT, data_quality TEXT, xml BLOB);
CREATE TABLE artist_names (artist_id INTEGER, name TEXT);
CREATE TABLE artist_aliases (artist_id INTEGER, alias_id INTEGER, name TEXT);
CREATE TABLE artist_members (group_id INTEGER, member_id INTEGER, name TEXT);
CREATE TABLE labels (id INTEGER PRIMARY KEY, name TEXT, parent_id INTEGER, parent_name TEXT, profile TEXT, data_quality TEXT, xml BLOB);
"""
INDEXES = """
CREATE INDEX releases_master ON releases(master_id);
CREATE INDEX releases_collection ON releases(in_collection) WHERE in_collection = 1;
CREATE INDEX release_artists_artist ON release_artists(artist_id);
CREATE INDEX release_artists_release ON release_artists(release_id);
CREATE INDEX release_credits_artist ON release_credits(artist_id);
CREATE INDEX release_credits_release ON release_credits(release_id);
CREATE INDEX tracks_release ON tracks(release_id);
CREATE INDEX track_artists_artist ON track_artists(artist_id);
CREATE INDEX track_artists_release ON track_artists(release_id);
CREATE INDEX release_labels_label ON release_labels(label_id);
CREATE INDEX release_labels_release ON release_labels(release_id);
CREATE INDEX release_labels_catno ON release_labels(catno);
CREATE INDEX release_formats_release ON release_formats(release_id);
CREATE INDEX identifiers_digits ON identifiers(digits);
CREATE INDEX identifiers_release ON identifiers(release_id);
CREATE INDEX companies_release ON companies(release_id);
CREATE INDEX master_artists_artist ON master_artists(artist_id);
CREATE INDEX master_artists_master ON master_artists(master_id);
CREATE INDEX artist_names_name ON artist_names(name);
CREATE INDEX artist_aliases_artist ON artist_aliases(artist_id);
CREATE INDEX artist_members_group ON artist_members(group_id);
CREATE INDEX artist_members_member ON artist_members(member_id);
CREATE INDEX labels_parent ON labels(parent_id);
"""


def t(el, tag):
    found = el.find(tag)
    return found.text if found is not None else None


def num(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def year_of(released):
    m = re.match(r'(\d{4})', released or '')
    return int(m.group(1)) if m and m.group(1) != '0000' else None


def texts(el, path):
    return json.dumps([x.text for x in el.findall(path) if x.text]) if el is not None else '[]'


def credit(a):
    return num(t(a, 'id')), t(a, 'name'), t(a, 'anv'), t(a, 'join'), t(a, 'role'), t(a, 'tracks')


class Batch:
    """Collects rows per table and inserts them in bulk."""

    def __init__(self, db, size=20000):
        self.db, self.size, self.rows = db, size, {}

    def add(self, table, row):
        rows = self.rows.setdefault(table, [])
        rows.append(row)
        if len(rows) >= self.size:
            self.flush(table)

    def flush(self, table=None):
        for name in ([table] if table else list(self.rows)):
            rows = self.rows.get(name)
            if rows:
                self.db.executemany(f'INSERT OR IGNORE INTO {name} VALUES ({",".join("?" * len(rows[0]))})', rows)
                rows.clear()


def load_release(b, raw, in_collection):
    r = ET.fromstring(raw)
    rid = int(r.get('id'))
    master = r.find('master_id')
    released = t(r, 'released')
    b.add('releases', (rid, t(r, 'title'), r.get('status'), t(r, 'country'), released, year_of(released),
                       num(master.text) if master is not None else None,
                       int(master.get('is_main_release') == 'true') if master is not None else None,
                       t(r, 'data_quality'), t(r, 'notes'), texts(r, 'genres/genre'), texts(r, 'styles/style'),
                       int(extract.is_lp(raw)), int(in_collection), zlib.compress(raw, 6)))
    for i, a in enumerate(r.findall('artists/artist')):
        aid, name, anv, join, _, _ = credit(a)
        b.add('release_artists', (rid, i, aid, name, anv, join))
    for a in r.findall('extraartists/artist'):
        aid, name, anv, _, role, tracks = credit(a)
        b.add('release_credits', (rid, aid, name, anv, role, tracks))
    for i, tr in enumerate(r.findall('tracklist/track')):
        b.add('tracks', (rid, i, t(tr, 'position'), t(tr, 'title'), t(tr, 'duration'), t(tr, 'type_')))
        for kind, path in (('main', 'artists/artist'), ('credit', 'extraartists/artist')):
            for a in tr.findall(path):
                aid, name, anv, _, role, _ = credit(a)
                b.add('track_artists', (rid, i, kind, aid, name, anv, role))
    for lab in r.findall('labels/label'):
        b.add('release_labels', (rid, num(lab.get('id')), lab.get('name'), lab.get('catno')))
    for i, f in enumerate(r.findall('formats/format')):
        b.add('release_formats', (rid, i, f.get('name'), f.get('qty'), f.get('text'), texts(f, 'descriptions/description')))
    for ident in r.findall('identifiers/identifier'):
        value = ident.get('value') or ''
        b.add('identifiers', (rid, ident.get('type'), ident.get('description'), value, re.sub(r'\D', '', value) or None))
    for c in r.findall('companies/company'):
        b.add('companies', (rid, num(t(c, 'id')), t(c, 'name'), t(c, 'entity_type_name'), t(c, 'catno')))


def load_master(b, raw):
    m = ET.fromstring(raw)
    mid = int(m.get('id'))
    b.add('masters', (mid, t(m, 'title'), num(t(m, 'year')) or None, num(t(m, 'main_release')), t(m, 'data_quality'),
                      texts(m, 'genres/genre'), texts(m, 'styles/style'), zlib.compress(raw, 6)))
    for i, a in enumerate(m.findall('artists/artist')):
        aid, name, anv, join, _, _ = credit(a)
        b.add('master_artists', (mid, i, aid, name, anv, join))


def iter_elements(path, tag):
    """Top-level <tag> elements of a dump (artists and labels have nested same-named tags)."""
    with extract.open_dump(path) as f:
        depth, root = 0, None
        for event, el in ET.iterparse(f, events=('start', 'end')):
            if root is None:
                root = el  # the file's wrapper element (<artists>, <labels>)
                continue
            if el.tag == tag:
                if event == 'start':
                    depth += 1
                else:
                    depth -= 1
                    if depth == 0:
                        yield el
                        root.clear()  # drop finished records so memory stays flat


def load_artist(b, a):
    aid = num(t(a, 'id'))
    b.add('artists', (aid, t(a, 'name'), t(a, 'realname'), t(a, 'profile'), t(a, 'data_quality'),
                      zlib.compress(ET.tostring(a), 6)))
    for n in a.findall('namevariations/name'):
        b.add('artist_names', (aid, n.text))
    for n in a.findall('aliases/name'):
        b.add('artist_aliases', (aid, num(n.get('id')), n.text))
    for n in a.findall('members/name'):
        b.add('artist_members', (aid, num(n.get('id')), n.text))


def load_label(b, lab):
    parent = lab.find('parentLabel')
    b.add('labels', (num(t(lab, 'id')), t(lab, 'name'),
                     num(parent.get('id')) if parent is not None else None, parent.text if parent is not None else None,
                     t(lab, 'profile'), t(lab, 'data_quality'), zlib.compress(ET.tostring(lab), 6)))


def find_dump(dump_dir, kind):
    for name in (f'{kind}.xml', f'{kind}.xml.gz'):
        if os.path.exists(os.path.join(dump_dir, name)):
            return os.path.join(dump_dir, name)
    sys.exit(f'no {kind}.xml(.gz) in {dump_dir}')


def step(label, began):
    print(f'{label}: {time.time() - began:.0f} s', file=sys.stderr)
    return time.time()


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 3:
        sys.exit(__doc__)
    out, extract_dir, dump_dir = args
    dump_date = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--dump-date=')), None)
    if os.path.exists(out):
        os.remove(out)
    db = sqlite3.connect(out)
    db.executescript('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-1000000;' + SCHEMA)
    b, began = Batch(db), time.time()

    collection = os.path.join(extract_dir, 'collection-releases.xml')
    owned = set()
    for rid, raw in extract.records(collection, b'release'):
        load_release(b, raw, True)
        owned.add(rid)
    b.flush()
    db.commit()
    began = step(f'collection releases ({len(owned):,})', began)

    for rid, raw in extract.records(os.path.join(extract_dir, 'lp-releases.xml'), b'release'):
        if rid not in owned:  # owned LPs are already loaded, with in_collection set
            load_release(b, raw, False)
    b.flush()
    db.commit()
    began = step('lp releases', began)

    for _, raw in extract.records(find_dump(dump_dir, 'masters'), b'master'):
        load_master(b, raw)
    b.flush()
    db.commit()
    began = step('masters', began)

    for el in iter_elements(find_dump(dump_dir, 'artists'), 'artist'):
        load_artist(b, el)
    b.flush()
    db.commit()
    began = step('artists', began)

    for el in iter_elements(find_dump(dump_dir, 'labels'), 'label'):
        load_label(b, el)
    b.flush()
    db.commit()
    began = step('labels', began)

    db.executescript(INDEXES)
    db.executemany('INSERT INTO meta VALUES (?, ?)', [
        ('dump_date', dump_date or ''), ('built_at', time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())),
        ('source', 'Discogs data dumps, data.discogs.com, CC0'), ('lp_rule', 'see discogs-extract.py is_lp')])
    db.commit()
    began = step('indexes', began)
    for table in ('releases', 'masters', 'artists', 'labels', 'tracks', 'release_credits'):
        print(f'{table}: {db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]:,}')
    db.execute('PRAGMA journal_mode=DELETE')
    db.close()
    print(f'{out}: {os.path.getsize(out) / 1e9:.1f} GB')


if __name__ == '__main__':
    main()
