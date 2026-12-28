#!/usr/bin/env python3
"""Cut the Discogs data dumps down to the parts this site uses, in streaming passes.

The monthly dumps (data.discogs.com, CC0) are XML: releases is about 63 GB uncompressed, masters
about 0.6 GB gzipped. Records are `<release id="N" …>…</release>` or `<master id="N">…</master>`,
not one per line (notes contain newlines), so this scans raw bytes for record boundaries and copies
whole records out; nothing is held in memory beyond one read buffer. Inputs may be .xml or .xml.gz.
Outputs are valid XML files of whole records. Standard library only.

  collection DUMP CSV OUTDIR [--lp]
      Releases whose release_id is in the collection CSV -> OUTDIR/collection-releases.xml.
      --lp also writes every vinyl LP release -> OUTDIR/lp-releases.xml (about 3.5 M releases,
      15 GB for the 2026-11 dump; see is_lp for what counts as an LP).

  artist-ids COLLECTION_XML > artist-ids.txt
      The main (release-level) artist IDs of the collection's releases, one per line, without
      Discogs pseudo-artists (Various, Unknown Artist, No Artist).

  artists DUMP IDS OUT.xml
      Every release (or master, for the masters dump) whose main artists include one of IDS:
      the full Discogs catalog of the collection's artists.

Progress goes to stderr; a summary to stdout.
"""
import csv
import gzip
import os
import re
import sys
import time

CHUNK = 64 * 1024 * 1024
# Discogs pseudo-artists: crediting them is not "having" an artist.
PSEUDO_ARTISTS = {b'194', b'355', b'118760'}  # Various, Unknown Artist, No Artist
# LP: a Vinyl <format> described as "LP", or (for albums entered without the LP tag, about 1.4%
# more) a 12" or 10" Vinyl album or compilation that isn't a single, EP or maxi-single.
FORMAT = re.compile(rb'<format name="([^"]*)"[^>]*?(?:/>|>(.*?)</format>)', re.S)
DESCRIPTION = re.compile(rb'<description>([^<]*)</description>')
NOT_ALBUM = {b'Single', b'EP', b'Maxi-Single', b'45 RPM'}


def is_lp(record):
    for name, body in FORMAT.findall(record):
        if name != b'Vinyl':
            continue
        d = set(DESCRIPTION.findall(body or b''))
        if b'LP' in d:
            return True
        if d & {b'12"', b'10"'} and d & {b'Album', b'Compilation'} and not d & NOT_ALBUM:
            return True
    return False
# The release-level <artists> block is the first one in a record (tracks have their own later).
MAIN_ARTISTS = re.compile(rb'<artists>(.*?)</artists>', re.S)
ARTIST_ID = re.compile(rb'<artist><id>(\d+)</id>')


def open_dump(path):
    return gzip.open(path, 'rb') if path.endswith('.gz') else open(path, 'rb')


def records(path, tag):
    """Yield (id, record bytes) for each <tag id="N"> record, streaming."""
    start = re.compile(rb'<' + tag + rb' id="(\d+)"')
    end_tag = b'</' + tag + b'>'
    size, done, began, count = os.path.getsize(path), 0, time.time(), 0
    buf = b''
    with open_dump(path) as src:
        raw = getattr(src, 'fileobj', None)  # gzip: report progress on compressed bytes
        while True:
            chunk = src.read(CHUNK)
            buf += chunk
            pos = 0
            while True:
                m = start.search(buf, pos)
                if not m:
                    break
                end = buf.find(end_tag, m.end())
                if end < 0:
                    break  # record continues in the next chunk
                end += len(end_tag)
                count += 1
                yield m.group(1), buf[m.start():end]
                pos = end
            buf = buf[pos:]
            done = raw.tell() if raw else done + len(chunk)
            elapsed = time.time() - began
            print(f'\r{done / size:6.1%}  {done / elapsed / 1e6 if elapsed else 0:6.0f} MB/s  '
                  f'{count:,} {tag.decode()}s', end='', file=sys.stderr, flush=True)
            if not chunk:
                break
    print(file=sys.stderr)


def main_artist_ids(record):
    block = MAIN_ARTISTS.search(record)
    return set(ARTIST_ID.findall(block.group(1))) if block else set()


class Out:
    def __init__(self, path, root):
        self.f, self.root, self.count = open(path, 'wb'), root, 0
        self.f.write(b'<?xml version="1.0" encoding="UTF-8"?>\n<' + root + b'>\n')

    def write(self, record):
        self.f.write(record + b'\n')
        self.count += 1

    def close(self):
        self.f.write(b'</' + self.root + b'>\n')
        self.f.close()


def cmd_collection(dump, csv_path, outdir, want_lp):
    with open(csv_path, encoding='utf-8-sig', newline='') as f:
        wanted = {row['release_id'].strip().encode() for row in csv.DictReader(f) if row.get('release_id', '').strip()}
    os.makedirs(outdir, exist_ok=True)
    coll = Out(os.path.join(outdir, 'collection-releases.xml'), b'releases')
    lp = Out(os.path.join(outdir, 'lp-releases.xml'), b'releases') if want_lp else None
    found, began = set(), time.time()
    for rid, record in records(dump, b'release'):
        if rid in wanted:
            coll.write(record)
            found.add(rid)
        if lp and is_lp(record):
            lp.write(record)
    coll.close()
    if lp:
        lp.close()
    print(f'{time.time() - began:.0f} s; collection: {len(found):,} of {len(wanted):,} release IDs found')
    if lp:
        print(f'lp: {lp.count:,} releases')
    missing = sorted(wanted - found, key=int)
    if missing:
        shown = ', '.join(m.decode() for m in missing[:20])
        print(f'not in this dump ({len(missing)}): {shown}{" …" if len(missing) > 20 else ""}')


def cmd_artist_ids(collection_xml):
    ids = set()
    for _, record in records(collection_xml, b'release'):
        ids |= main_artist_ids(record)
    ids -= PSEUDO_ARTISTS
    for i in sorted(ids, key=int):
        print(i.decode())
    print(f'{len(ids):,} artists', file=sys.stderr)


def cmd_artists(dump, ids_path, out_path):
    with open(ids_path, 'rb') as f:
        wanted = {line.strip() for line in f if line.strip()}
    tag = b'master' if b'master' in os.path.basename(dump).encode() else b'release'
    out, began, per_artist = Out(out_path, tag + b's'), time.time(), {}
    for _, record in records(dump, tag):
        hits = main_artist_ids(record) & wanted
        if hits:
            out.write(record)
            for a in hits:
                per_artist[a] = per_artist.get(a, 0) + 1
    out.close()
    print(f'{time.time() - began:.0f} s; {out.count:,} {tag.decode()}s for {len(per_artist):,} of {len(wanted):,} artists')
    top = sorted(per_artist.items(), key=lambda kv: -kv[1])[:10]
    print('most: ' + ', '.join(f'{a.decode()}={n:,}' for a, n in top))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) == 4 and args[0] == 'collection':
        cmd_collection(*args[1:], want_lp='--lp' in sys.argv)
    elif len(args) == 2 and args[0] == 'artist-ids':
        cmd_artist_ids(args[1])
    elif len(args) == 4 and args[0] == 'artists':
        cmd_artists(*args[1:])
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
