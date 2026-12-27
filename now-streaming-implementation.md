# Cloudflare Worker: CORS for Now Playing Widget

## Purpose

The Record Observatory Now Playing widget consumes a live MP3 stream with embedded ICY metadata from an MPD server running under moOde.

The stream is publicly accessible through Cloudflare Tunnel, but browser JavaScript requires additional CORS support.

A Cloudflare Worker handles these requirements without modifying the MPD streaming implementation.

## Architecture

| Component | Address / Role |
|---|---|
| MPD / moOde | `http://radio.local:8000/` |
| Cloudflare Tunnel | Publishes the MPD stream |
| Public stream | `https://wtf.robarnold.dev/` |
| Cloudflare Worker | Handles CORS and preflight requests |
| Record Observatory | `https://obs.robarnold.io` |

## Worker Responsibilities

The Worker provides three essential functions:

1. **CORS preflight:** Responds to `OPTIONS` requests so browsers can send the non-standard `Icy-MetaData` header.
2. **Response headers:** Adds the required CORS headers to streaming responses.
3. **Streaming passthrough:** Preserves the MP3 audio and embedded ICY metadata without buffering or modifying the stream.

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

The prototype is `public/record-observatory-radio.html`.

- **Polling:** each poll opens the stream, reads up to the first `StreamTitle` (about 8 KB), and
  disconnects. Every poll is a Worker request (free plan: 100,000/day), so the interval is 15 s
  while playing (fresh lock-screen titles) and 2 minutes otherwise: an idle visible tab costs 720
  requests a day instead of 5,760. Pressing Play brings the next poll forward. Failed polls double
  the interval, up to 5 minutes. Background tabs don't poll unless audio is playing (a locked
  iPhone counts as a background page).
- **Presence:** the widget starts hidden and is shown only while polls succeed. A failed poll hides
  it again unless audio is playing.
- **Playback:** a separate `<audio>` connection, created on Play. Stop (not pause) removes the
  source, so playing again rejoins the live feed instead of a stale buffer. Media keys or the OS
  pausing count as Stop; `error`, `stalled` and `ended` reset the button.
- **Media Session:** title, artist and album go to `navigator.mediaSession` on the audio `playing`
  event (iOS ignores metadata set before playback starts) and on every poll. Play, pause and stop
  handlers are set; seek and skip are disabled. There is no artwork: the stream carries no cover
  and iOS won't use an SVG.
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

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    const corsHeaders = ALLOWED_ORIGINS.has(origin) ? {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Icy-MetaData",
      "Access-Control-Expose-Headers": "icy-metaint",
      "Access-Control-Max-Age": "86400",
    } : {};

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...corsHeaders, "Vary": "Origin" } });
    }

    // Pass normal requests to the existing Tunnel.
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
```

## Status

**Verified working: December 25, 2026.**

The public stream successfully delivers MP3 audio, station metadata, and embedded track information with the necessary CORS headers for the Record Observatory widget.

**Updated December 27, 2026:** multi-origin Worker deployed (production plus the `astro dev`
origins), verified from `http://localhost:4321`. Widget polling, presence, stop/rejoin and Media
Session details verified on iOS Safari in a normal tab, including reconnecting from the lock screen.

