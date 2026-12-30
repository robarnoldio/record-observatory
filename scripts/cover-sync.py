#!/usr/bin/env python3
"""Find and store cover art for the collection from MusicBrainz and the Cover Art Archive (CAA).

Runs on the host that serves the covers (standard library only):

    node scripts/cover-worklist.mjs > worklist.json            # on the dev machine
    python3 cover-sync.py worklist.json covers/ \\
        --db ~/observatory/observatory.db --user-agent 'App/0.1 ( contact )'

For each album it walks a ladder and stops at the first rung that yields an image:

  1. release-link   a MusicBrainz release linked to the copy's Discogs release id
  2. barcode        a MusicBrainz release with the copy's barcode (from the Discogs dump) and a matching title
  3. group-link     a release group linked to the Discogs master id
  4. search         a release-group search on artist and title; titles must match (see title_match)

Results go in OUT/ (the three JSON files are rewritten every 25 albums and at the end):  img/<hash>-250.jpg and img/<hash>-500.jpg, covers.json (release_id -> cover),
review.json (matches worth a human look), misses.json, and state.json (what was tried, so a rerun resumes).
Nothing here talks to Discogs. MusicBrainz is paced at one request per 1.1 s; backoff honours Retry-After.
"""
import argparse, collections, hashlib, json, os, re, sqlite3, sys, time, unicodedata
import urllib.error, urllib.parse, urllib.request

MB, CAA = 'https://musicbrainz.org/ws/2', 'https://coverartarchive.org'
SIZES = (250, 500)
stats = collections.Counter()
clock = [0.0]


class Incomplete(Exception):
    """A lookup failed for good (retries exhausted), so the album is left unrecorded and retried on the next run."""


# --- HTTP -------------------------------------------------------------------------------------------------

def request(url, ua, mb=False, tries=8):
    """GET url, following redirects. Returns (status, body); 404 is (404, b''), exhausted retries is (0, b'')."""
    for attempt in range(tries):
        if mb:
            wait = 1.1 - (time.time() - clock[0])
            if wait > 0:
                time.sleep(wait)
            clock[0] = time.time()
        host = 'mb' if mb else 'caa'
        try:
            req = urllib.request.Request(url, headers={'User-Agent': ua, 'Accept': '*/*'})
            with urllib.request.urlopen(req, timeout=30) as r:
                stats[f'{host} {r.status}'] += 1
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            stats[f'{host} {e.code}'] += 1
            if e.code == 404:
                return 404, b''
            if e.code in (429, 503):
                retry = e.headers.get('Retry-After')
                pause = max(int(retry) if retry and retry.isdigit() else 0, min(30, 2 ** attempt))  # MusicBrainz's 503s come from a global zone and say 1 s
                stats['throttled seconds'] += pause
                time.sleep(pause)
                continue
            return e.code, b''
        except Exception:
            stats[f'{host} error'] += 1
            time.sleep(3)
    return 0, b''


def musicbrainz(path, ua, **query):
    status, body = request(f'{MB}/{path}?{urllib.parse.urlencode({**query, "fmt": "json"})}', ua, mb=True)
    if status not in (200, 404):
        raise Incomplete(f'{path} -> {status}')  # throttled or unreachable: not evidence that there is no match
    return json.loads(body) if status == 200 and body else None


def fetch_images(kind, mbid, ua):
    """Download front-250 and front-500 for a release or release group. None when there is no art."""
    images = {}
    for size in SIZES:
        status, body = request(f'{CAA}/{kind}/{mbid}/front-{size}', ua)
        time.sleep(0.3)
        if status != 200 or len(body) < 1000 or body[:2] != b'\xff\xd8':
            if size == SIZES[0]:
                return None
            continue
        images[size] = body
    return images


# --- Matching ---------------------------------------------------------------------------------------------

def fold(s):
    return unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()


def norm(s):
    s = re.sub(r'\([^)]*\)|\[[^\]]*\]', ' ', fold(s).replace('&', ' and '))
    s = re.sub(r'^\s*the\s+', '', s)
    return re.sub(r'[^a-z0-9]', '', s)


def lead(s):
    """The title before its first subtitle separator: 'Les Noces / Renard' -> 'Les Noces'."""
    return norm(re.split(r' / | - | – |: ', re.sub(r'\([^)]*\)', ' ', s), maxsplit=1)[0])


def title_match(want, got):
    """'exact' when the normalised titles are equal; 'loose' for equal lead titles or a long mutual containment
    (the shorter at least 80% of the longer, so 'Concerts' does not match 'Sun Bear Concerts'); else None."""
    a, b = norm(want), norm(got)
    if a and a == b:
        return 'exact'
    la, lb = lead(want), lead(got)
    if len(la) >= 4 and la == lb:
        return 'loose'
    short, long_ = sorted((a, b), key=len)
    if len(short) >= 8 and short in long_ and len(short) / len(long_) >= 0.8:
        return 'loose'
    return None


def tokens(s):
    return set(re.findall(r'[a-z0-9]{3,}', fold(s)))


def credit_text(entity):
    parts = []
    for c in entity.get('artist-credit', []):
        if isinstance(c, dict):
            parts += [c.get('name', ''), (c.get('artist') or {}).get('name', '')]
    return ' '.join(parts)


def artist_ok(want, entity):
    if want.lower().startswith('various') or 'various' in credit_text(entity).lower():
        return True
    wanted = tokens(want)
    return bool(wanted) and len(wanted & tokens(credit_text(entity))) / len(wanted) >= 0.5


def quote(s):
    return s.replace('\\', ' ').replace('"', ' ')


# --- The ladder -------------------------------------------------------------------------------------------

def barcodes_for(db, release_ids):
    found = []
    for rid in release_ids:
        for (digits,) in db.execute("select distinct digits from identifiers where release_id = ? and lower(type) like 'barcode%'", (int(rid),)):
            if digits and digits.isdigit() and len(digits) >= 8 and digits not in found:
                found.append(digits)
    return found[:2]


def candidates(item, db, ua):
    """Yield (source, kind, mbid, mbtitle, note) in ladder order. Cheaper and stronger rungs first."""
    for rid in item['releaseIds'][:2]:
        d = musicbrainz('url', ua, resource=f'https://www.discogs.com/release/{rid}', inc='release-rels')
        for rel in (x['release'] for x in (d or {}).get('relations', []) if x.get('release')):
            yield 'release-link', 'release', rel['id'], rel.get('title', ''), None
    for code in barcodes_for(db, item['releaseIds']):
        d = musicbrainz('release', ua, query=f'barcode:{code}', limit='5')
        for rel in (d or {}).get('releases', []):
            tm = title_match(item['title'], rel.get('title', ''))
            if tm:
                yield 'barcode', 'release', rel['id'], rel['title'], tm
    for master in item['masterIds'][:2]:
        d = musicbrainz('url', ua, resource=f'https://www.discogs.com/master/{master}', inc='release-group-rels')
        for x in (d or {}).get('relations', []):
            rg = x.get('release_group') or x.get('release-group')
            if rg:
                yield 'group-link', 'release-group', rg['id'], rg.get('title', ''), None
    title, artist = quote(item['title']), quote(item['artist'])
    queries = [f'releasegroup:"{title}" AND artist:"{artist}"', f'releasegroup:"{title}"']
    seen = set()
    for query in queries:
        d = musicbrainz('release-group', ua, query=query, limit='10')
        for rg in (d or {}).get('release-groups', []):
            tm = title_match(item['title'], rg.get('title', ''))
            if tm and rg['id'] not in seen and artist_ok(item['artist'], rg):
                seen.add(rg['id'])
                yield ('search' if tm == 'exact' else 'search-loose'), 'release-group', rg['id'], rg['title'], tm


def find_cover(item, db, ua, out):
    tried = 0
    for source, kind, mbid, mbtitle, note in candidates(item, db, ua):
        images = fetch_images(kind, mbid, ua)
        tried += 1
        if images:
            digest = hashlib.sha256(images[500] if 500 in images else images[250]).hexdigest()[:16]
            for size, body in images.items():
                with open(os.path.join(out, 'img', f'{digest}-{size}.jpg'), 'wb') as f:
                    f.write(body)
            result = {'hash': digest, 'source': source, 'kind': kind, 'mbid': mbid, 'mbtitle': mbtitle}
            if source in ('release-link', 'group-link') and not title_match(item['title'], mbtitle):
                result['titleDiffers'] = True
            return result
        if tried >= 4:
            break
    return None


# --- Driver -----------------------------------------------------------------------------------------------

def save(path, data):
    with open(path + '.tmp', 'w') as f:
        json.dump(data, f, indent=1, sort_keys=True)
    os.replace(path + '.tmp', path)


def write_outputs(items, state, out):
    """covers.json, review.json and misses.json from what is in `state` so far (atomic, so a reader never sees half a file)."""
    covers, review, misses = {}, [], []
    for item in items:
        entry = state.get(item['releaseIds'][0])
        if entry is None and item['releaseIds'][0] in state:
            misses.append({'href': item['href'], 'artist': item['artist'], 'title': item['title'], 'year': item['year'], 'releaseIds': item['releaseIds']})
        if entry:
            for rid in item['releaseIds']:
                covers[rid] = {k: entry[k] for k in ('hash', 'source', 'kind', 'mbid')}
            if entry['source'] == 'search-loose' or entry.get('titleDiffers'):
                review.append({'href': item['href'], 'artist': item['artist'], 'title': item['title'],
                               'matched': entry['mbtitle'], 'source': entry['source'], 'mbid': entry['mbid']})
    save(os.path.join(out, 'covers.json'), covers)
    save(os.path.join(out, 'review.json'), review)
    save(os.path.join(out, 'misses.json'), misses)
    return covers, review, misses


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('worklist'); p.add_argument('out')
    p.add_argument('--db', required=True, help='Discogs dump SQLite database (for barcodes)')
    p.add_argument('--user-agent', required=True, help="MusicBrainz asks for 'App/version ( contact )'")
    p.add_argument('--limit', type=int, help='stop after this many albums this run')
    p.add_argument('--retry-misses', action='store_true', help='look again at albums recorded as misses')
    args = p.parse_args()

    os.makedirs(os.path.join(args.out, 'img'), exist_ok=True)
    state_path = os.path.join(args.out, 'state.json')
    state = json.load(open(state_path)) if os.path.exists(state_path) else {}
    items = json.load(open(args.worklist))
    db = sqlite3.connect(f'file:{os.path.expanduser(args.db)}?mode=ro', uri=True)

    done = 0
    for n, item in enumerate(items, 1):
        key = item['releaseIds'][0]
        if key in state and not (args.retry_misses and state[key] is None):
            continue
        if args.limit is not None and done >= args.limit:
            break
        began = time.time()
        try:
            found = find_cover(item, db, args.user_agent, args.out)
        except Incomplete as why:
            stats['incomplete'] += 1
            print(f'{n}/{len(items)} {item["title"][:32]} -> incomplete ({why}); will retry next run', flush=True)
            continue
        state[key] = found and {**found, 'releaseIds': item['releaseIds']}
        item_state = state[key]
        save(state_path, state)
        done += 1
        if done % 25 == 0:
            write_outputs(items, state, args.out)  # a long run can be pulled while it goes
        print(f'{n}/{len(items)} {item["artist"][:26]:26} :: {item["title"][:32]:32} -> '
              f'{item_state["source"] if item_state else "none"} ({time.time() - began:.0f}s)', flush=True)

    covers, review, misses = write_outputs(items, state, args.out)
    by_source = collections.Counter(e['source'] if e else 'none' for e in state.values())
    print(f'\nthis run: {done} albums. totals: {dict(by_source)}; review {len(review)}; misses {len(misses)}')
    print('http:', dict(stats))


if __name__ == '__main__':
    main()
