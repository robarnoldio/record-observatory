# Now Streaming: Cloudflare Worker and Widget

## Purpose

The Record Observatory Now Playing widget plays a live MP3 stream from an MPD server running under
moOde and shows what is playing, with the album cover.

The stream is published through Cloudflare Tunnel. A Cloudflare Worker in front of it adds CORS
and also serves what is playing and its cover, looked up on moOde's web UI over a second tunnel
hostname that only the Worker can reach (Cloudflare Access). Nothing on moOde or MPD is modified.

The widget first read titles from the stream's ICY metadata (still described below). It now polls
the Worker's `/now.json`, because a paused MPD keeps streaming silence with the title still in it.

## Architecture

| Component | Address / Role |
|---|---|
| MPD / moOde (playa) | stream on port 8000, web UI on port 80 |
| Cloudflare Tunnel | Publishes both: the stream and the moOde web UI |
| Public stream | `https://jazz.robarnold.dev/` (Worker: stream, `/now.json`, `/cover`) |
| moOde web UI | `https://jazz-moode.robarnold.dev` (behind Access; only the Worker gets in) |
| Cloudflare Worker | CORS, `/now.json` and `/cover` |
| Record Observatory | `https://obs.robarnold.io` |
| Earlier test stream | `https://wtf.robarnold.dev/` (radio.local, always playing; stream and CORS only) |

## Worker Responsibilities

The Worker provides:

1. **Streaming passthrough:** Preserves the MP3 audio and embedded ICY metadata without buffering or modifying the stream. `<audio>` needs no CORS.
2. **CORS for scripts:** Answers `OPTIONS` preflights (for the non-standard `Icy-MetaData` header) and adds CORS headers to stream responses, so a script can read the ICY metadata. The widget no longer does, but the support is kept.
3. **`/now.json`:** moOde's current song, trimmed to `{state, artist, album, title, track, date, remaining}`. No file or cover paths. `{"state":"offline"}` with a 503 when moOde can't be reached. Plain GET, so no preflight; the allowed origin is echoed.
4. **`/cover`:** the current song's cover image, `Cache-Control: public, max-age=86400`. 404 when there is none (moOde redirects to its default cover, which the Worker treats as none).

Every request to the hostname, including each `/now.json` poll and `/cover`, is one Worker request
(free plan: 100,000/day). The Worker's calls to moOde are subrequests and don't count.

### CORS Headers

The following configuration was verified for an allowed origin:

```http
Access-Control-Allow-Origin: <the request's Origin>
Access-Control-Allow-Methods: GET, OPTIONS
Access-Control-Allow-Headers: Icy-MetaData
Access-Control-Expose-Headers: icy-metaint
Access-Control-Max-Age: 86400
Vary: Origin
```

The allowed origins are an explicit list rather than `*`: Record Observatory
(`https://obs.robarnold.io`) and the `astro dev` server (`http://localhost:4321`,
`http://127.0.0.1:4321`). The header can name only one origin, so the Worker echoes the request's
`Origin` when it is on the list; any other origin gets no CORS headers, so browsers block scripts
from reading the stream (plain `<audio>` playback and curl are unaffected). `Vary: Origin` keeps a
cache from serving one origin's answer to another.

The `icy-metaint` header must be exposed explicitly because browser JavaScript needs to read it to locate metadata blocks within the audio stream.

## ICY Metadata

The widget requests the stream using:

```http
Icy-MetaData: 1
```

MPD responds with:

```http
Content-Type: audio/mpeg
icy-metaint: 8192
```

This indicates that ICY metadata blocks are inserted after every 8,192 bytes of audio.

Example metadata:

```text
StreamTitle='Possibilities - Herbie Hancock - Sister Moon (feat. Sting)';StreamUrl='';
```

The track information is carried **inside the response body**, not in ordinary HTTP headers.

The Worker must preserve this data unchanged.

Observed MPD behavior the widget relies on:

- **Every new connection gets the current title in its first metadata block**, right after the
  first 8,192 bytes of audio. Later blocks are empty (length 0) until the track changes. This is
  what lets the widget poll with short connections instead of reading the stream continuously.
- **`StreamTitle` is `album - artist - title`**, joined with `" - "` from whichever of those tags
  are set. It can only be split reliably when there are exactly three parts; the widget shows
  anything else whole as the title.
- **Quotes are not escaped.** `StreamTitle='Possibilities - Herbie Hancock - Don't Explain';`
  is sent as-is, so the title ends at the `';` before the next field (or the end of the block), not
  at the first `'`.

## moOde Origin and Access

moOde's `/command/?cmd=get_currentsong` returns the current song as JSON (`file`, `artist`, `album`,
`title`, `coverurl`, `state`, `elapsed`, `duration`, …), and `coverurl` is
`/coverart.php/<url-encoded file path>`, which returns the image. `/command/` also controls
playback and volume, and moOde's UI includes system settings, so the web UI must never be public.

- **Tunnel:** public hostname `jazz-moode.robarnold.dev` → HTTP → playa port 80.
- **Access:** a self-hosted application for `jazz-moode.robarnold.dev` (whole host), with one policy:
  Action **Service Auth**, Include **Service Token** `jazz-cover-worker`. No login methods.
- **Worker variables:** `MOODE_ORIGIN` (text, `https://jazz-moode.robarnold.dev`, no trailing slash),
  `ACCESS_CLIENT_ID` and `ACCESS_CLIENT_SECRET` (secrets, from the service token).
- **Service token expiry:** when it expires, `/now.json` reports `offline` and the widget stays
  hidden. The account's Zero Trust plan may not allow creating a new token, so check before it does.

**Always check it is locked:** without a token the hostname must answer 403 (401 with a wrong
token). During setup the Access application was filled in but never added, and moOde was public
while the Worker worked normally, so the Worker working proves nothing about Access.

```bash
curl -sS -o /dev/null -w '%{http_code}\n' 'https://jazz-moode.robarnold.dev/command/?cmd=get_currentsong'  # 403
curl -sS -H 'Origin: https://obs.robarnold.io' https://jazz.robarnold.dev/now.json                     # state, track
curl -sS -o /tmp/c.jpg -w '%{http_code} %{content_type}\n' https://jazz.robarnold.dev/cover             # 200 image/jpeg
```

Observed MPD/moOde behavior:

- **Paused:** MPD keeps streaming at full bitrate (320 kbps of digital silence, −91 dB) with the
  current title in the ICY metadata, so the stream can't tell playing from paused. Only moOde's
  `state` can.
- **Stopped:** moOde's UI has no stop button; MPD stops when the queue runs out with repeat off.
  The widget treats anything but `play` as not live.
- **No cover:** `coverart.php` for a file without art redirects (302) to
  `/images/default-album-cover.jpg`. Covers seen so far are JPEGs around 1000×1000.

## Verification

The public endpoint was tested using:

```bash
curl -sS -D - -o /dev/null \
  -H 'Icy-MetaData: 1' \
  --max-time 2 \
  https://wtf.robarnold.dev/
```

Verified results:

- HTTP 200 response.
- Required CORS headers present.
- `icy-metaint: 8192` preserved.
- MPD station metadata preserved.
- Embedded `StreamTitle` metadata successfully retrieved.

A timeout from `curl` is expected because the audio stream is continuous.

CORS per origin (add `-H 'Origin: …'`):

```bash
# Preflight from the dev server: expect 204 and Access-Control-Allow-Origin: http://localhost:4321
curl -sS -D - -o /dev/null -X OPTIONS \
  -H 'Origin: http://localhost:4321' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Headers: icy-metadata' \
  https://wtf.robarnold.dev/

# Unlisted origin: expect no Access-Control-* headers
curl -sS -D - -o /dev/null --max-time 2 \
  -H 'Origin: https://example.com' -H 'Icy-MetaData: 1' \
  https://wtf.robarnold.dev/ | grep -i access-control
```

If an allowed origin gets back `https://obs.robarnold.io` and no `Vary` header, the old Worker is
still live: check the Worker's Deployments tab for a failed deploy.

## Important Implementation Notes

- The Cloudflare Worker handles browser compatibility, not metadata generation.
- MPD generates the audio and ICY metadata.
- Cloudflare Tunnel provides public connectivity.
- The browser widget parses ICY metadata from the streaming response.
- The client must explicitly request `Icy-MetaData: 1`.
- A normal browser audio element can play the stream without necessarily exposing its metadata to JavaScript.

## Widget Behavior

The widget is `src/components/nowstreaming.astro`, the top frame on the homepage (it replaced the
standalone prototype `public/record-observatory-radio.html`). Its `stream` prop picks the stream; that stream's Worker
must serve `/now.json` and `/cover` on the same host. `/record-observatory-radio/` uses it with
`https://wtf.robarnold.dev/`. A response that isn't JSON (a Worker without the routes passes the
request to MPD, which answers any path with audio) counts as a failed poll and is closed unread.

- **Polling:** each poll is a GET of `/now.json` (a few hundred bytes). Every poll is a Worker
  request, so the interval is 15 s while playing (fresh lock-screen titles) and 2 minutes otherwise:
  an idle visible tab costs 720 requests a day instead of 5,760. Pressing Play brings the next poll
  forward. Failed polls double the interval, up to 5 minutes. Background tabs don't poll unless
  audio is playing (a locked iPhone counts as a background page).
- **Presence:** the widget starts hidden and is shown only while `state` is `play`. Pause, stop and
  `offline` hide it; if the listener was playing, the audio stops too (it would only be silence). A
  failed request hides it unless audio is playing.
- **Cover:** on each new track the widget loads `/cover?t=<artist, album, title>`. The Worker serves
  whatever is current; `?t=` gives each track its own URL so the browser caches covers per track. A
  404 leaves the image hidden. The cover is one Worker request per track per viewer.
- **Playback:** a separate `<audio>` connection, created on Play. Stop (not pause) removes the
  source, so playing again rejoins the live feed instead of a stale buffer. Media keys or the OS
  pausing count as Stop; `error`, `stalled` and `ended` reset the button.
- **Media Session:** title, artist, album and (once loaded) the cover go to
  `navigator.mediaSession` on the audio `playing` event (iOS ignores metadata set before playback
  starts), on each new track and when the cover loads. Play, pause and stop handlers are set; seek
  and skip are disabled.
- **Lag:** moOde's state runs a few seconds ahead of the audio, so titles and covers can change
  slightly before the music does.
- **Private Browsing:** Safari (macOS and iOS) sends empty Now Playing details from private tabs,
  including the fallback page title, while the audio still plays. WebKit returns early for
  ephemeral sessions in `MediaElementSession::computeNowPlayingInfo`, before Media Session
  metadata is merged. Test lock-screen details in a normal tab.

## source - worker.js
```javascript
const ALLOWED_ORIGINS = new Set([
  "https://obs.robarnold.io",
  "http://localhost:4321",   // astro dev
  "http://127.0.0.1:4321",
]);

const allowOrigin = request => {
  const origin = request.headers.get("Origin");
  return ALLOWED_ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin } : {};
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/now.json") return now(request, env);
    if (pathname === "/cover") return cover(request, env);

    const corsHeaders = ALLOWED_ORIGINS.has(request.headers.get("Origin")) ? {
      ...allowOrigin(request),
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Icy-MetaData",
      "Access-Control-Expose-Headers": "icy-metaint",
      "Access-Control-Max-Age": "86400",
    } : {};

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...corsHeaders, "Vary": "Origin" } });
    }

    // Pass normal requests (the audio stream) to the existing Tunnel.
    const response = await fetch(request);
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
    headers.append("Vary", "Origin");

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
};

// moOde behind Cloudflare Access. redirect: "manual" so an Access login
// redirect (bad token) or moOde's default cover counts as a failure.
const moode = (env, path) => fetch(env.MOODE_ORIGIN + path, {
  headers: {
    "CF-Access-Client-Id": env.ACCESS_CLIENT_ID,
    "CF-Access-Client-Secret": env.ACCESS_CLIENT_SECRET,
  },
  redirect: "manual",
});

async function currentSong(env) {
  const response = await moode(env, "/command/?cmd=get_currentsong");
  if (!response.ok) throw Error("moOde " + response.status);
  return response.json();
}

// What's playing, without the library layout: no file path, no cover path.
// The paused stream keeps sending silence, so state is the only reliable signal.
async function now(request, env) {
  const headers = { ...allowOrigin(request), "Vary": "Origin", "Cache-Control": "no-store",
                    "Content-Type": "application/json" };
  try {
    const song = await currentSong(env);
    const remaining = Number(song.duration) - Number(song.elapsed);
    return new Response(JSON.stringify({
      state: song.state,                       // "play" | "pause" | "stop"
      artist: song.artist || "",
      album: song.album || "",
      title: song.title || "",
      track: song.track || "",
      date: song.date || "",
      remaining: Number.isFinite(remaining) && remaining > 0 ? Math.round(remaining) : null,
    }), { headers });
  } catch {
    return new Response(JSON.stringify({ state: "offline" }), { status: 503, headers });
  }
}

// The current track's cover. Only the image leaves the Worker.
async function cover(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  const none = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  try {
    const { coverurl } = await currentSong(env);
    if (typeof coverurl !== "string" || !coverurl.startsWith("/coverart.php/")) return none();
    const image = await moode(env, coverurl);
    const type = image.headers.get("Content-Type") || "";
    if (image.status !== 200 || !type.startsWith("image/")) return none();
    return new Response(request.method === "HEAD" ? null : image.body, {
      headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400" },
    });
  } catch {
    return none();
  }
}
```

## Status

**Verified working: December 25, 2026.**

The public stream successfully delivers MP3 audio, station metadata, and embedded track information with the necessary CORS headers for the Record Observatory widget.

**Updated December 27, 2026:** multi-origin Worker deployed (production plus the `astro dev`
origins), verified from `http://localhost:4321`. Widget polling, presence, stop/rejoin and Media
Session details verified on iOS Safari in a normal tab, including reconnecting from the lock screen.

**Updated December 27, 2026 (later):** `jazz.robarnold.dev` Worker with `/now.json` and `/cover`
deployed; moOde web UI on `jazz-moode.robarnold.dev` behind Access (403 without the token, 401 with
a wrong one). `/now.json` matched playa while paused; `/cover` returned the current JPEG. Widget
switched to `jazz.robarnold.dev` and `/now.json`, with cover art; tested in Node against the live
Worker, not yet on a device.

