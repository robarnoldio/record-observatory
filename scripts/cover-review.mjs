// The review page: a small web server on this Mac only, saving each click to the session folder.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import * as ingest from '../src/lib/coveringest.js';
import { repo } from './cover-session.mjs';

const describe = release => release && {
  id: release.release_id, artist: release.Artist, title: release.Title, catalog: release['Catalog#'],
  label: release.Label, year: release.Released, folder: release.CollectionFolder,
};

export function serve(store, memo, port = 4545) {
  let busy = false;

  const state = session => {
    const { rows } = ingest.review(session, store.releases, memo);
    const leftover = ingest.addPairs(structuredClone(session), store.files());
    return {
      leftover,
      rows: rows.map(row => ({
        n: row.n, status: row.status, flags: row.flags, release: describe(row.release), others: row.others.map(describe),
        photos: row.photos.map(photo => ({ file: photo.file, key: photo.key, corners: Boolean(photo.corners), rotate: photo.rotate ?? 0 })),
        published: Boolean(row.release && session.live?.[row.release.release_id]),
      })),
    };
  };

  const search = text => {
    const fold = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    const terms = fold(text).split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return store.releases.filter(release => {
      const haystack = fold([release.Artist, release.Title, release['Catalog#'], release.Label, release.release_id].join(' '));
      const squashed = haystack.replace(/[^a-z0-9]/g, '');
      return terms.every(term => haystack.includes(term) || (/\d/.test(term) && squashed.includes(term.replace(/[^a-z0-9]/g, ''))));
    }).slice(0, 20).map(describe);
  };

  async function act({ type, n, id, file, corners }) {
    const session = store.load(); // read each time, so the command line can be used alongside
    const files = store.files();
    let log = [];
    if (type === 'set') ingest.setRelease(session, n, id, store.releases);
    else if (type === 'skip') ingest.skip(session, n);
    else if (type === 'reopen') ingest.reopen(session, n);
    else if (type === 'swap') ingest.swap(session, n);
    else if (type === 'noBack') ingest.noBack(session, files, n);
    else if (type === 'expectBack') ingest.expectBack(session, files, n);
    else if (type === 'removeShot') ingest.removeShot(session, files, n, file);
    else if (type === 'acceptCrop') ingest.acceptCrop(session, n);
    else if (type === 'rotate') ingest.rotate(session, files, file, ((session.photos[file]?.rotate ?? 0) + 90) % 360);
    else if (type === 'corners') ingest.setCorners(session, files, file, corners);
    else if (type === 'confirmAll') ingest.confirm(session, 'all', ingest.review(session, store.releases, memo).rows);
    else if (type === 'publish') log = await store.publish(session, memo);
    else throw new Error(`Unknown action ${type}`);
    store.scan(session);
    store.save(session);
    return { ...state(session), log };
  }

  const allowed = [`127.0.0.1:${port}`, `localhost:${port}`];
  const server = http.createServer(async (request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      response.end(body);
    };
    const json = (status, value) => send(status, 'application/json', JSON.stringify(value));
    try {
      // Another web page must not be able to read or drive this one: check who is asking and for whom.
      if (!allowed.includes(request.headers.host)) return send(403, 'text/plain', 'forbidden');
      const url = new URL(request.url, `http://${request.headers.host}`);
      if (request.method === 'POST' && url.pathname === '/action') {
        const origin = request.headers.origin;
        if (request.headers['content-type'] !== 'application/json' || (origin && !allowed.includes(new URL(origin).host))) return send(403, 'text/plain', 'forbidden');
        let body = '';
        for await (const chunk of request) body += chunk;
        if (busy) return json(409, { error: 'Still working on the last change' });
        busy = true;
        try { return json(200, await act(JSON.parse(body))); }
        finally { busy = false; }
      }
      if (url.pathname === '/') return send(200, 'text/html; charset=utf-8', fs.readFileSync(path.join(repo, 'scripts/cover-review.html')));
      if (url.pathname === '/state') return json(200, state(store.load()));
      if (url.pathname === '/search') return json(200, search(url.searchParams.get('q') ?? ''));
      const image = url.pathname.match(/^\/(crop|whole)\/(.+)$/);
      if (image) {
        const session = store.load(), file = decodeURIComponent(image[2]);
        if (!Object.hasOwn(session.photos, file)) return send(404, 'text/plain', 'no such photo');
        const source = image[1] === 'crop' ? path.join(store.work, `${file}.jpg`) : store.preview(session, file);
        return send(200, 'image/jpeg', fs.readFileSync(source));
      }
      return send(404, 'text/plain', 'not found');
    } catch (error) {
      console.error(error);
      return json(400, { error: error.message });
    }
  });
  server.listen(port, '127.0.0.1', () => {
    const address = `http://127.0.0.1:${port}/`;
    console.log(`\nreview page: ${address}   (Ctrl-C here when you are done)`);
    if (!process.env.COVERS_NO_OPEN) execFile('open', [address]);
  });
  return server;
}
