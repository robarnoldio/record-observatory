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

The following configuration was verified:

```http
Access-Control-Allow-Origin: https://obs.robarnold.io
Access-Control-Allow-Methods: GET, OPTIONS
Access-Control-Allow-Headers: Icy-MetaData
Access-Control-Expose-Headers: icy-metaint
Access-Control-Max-Age: 86400
```

The allowed origin is restricted to Record Observatory rather than using `*`.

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

## Important Implementation Notes

- The Cloudflare Worker handles browser compatibility, not metadata generation.
- MPD generates the audio and ICY metadata.
- Cloudflare Tunnel provides public connectivity.
- The browser widget parses ICY metadata from the streaming response.
- The client must explicitly request `Icy-MetaData: 1`.
- A normal browser audio element can play the stream without necessarily exposing its metadata to JavaScript.

## source - worker.js
```javascript
export default {
  async fetch(request) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "https://obs.robarnold.io",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Icy-MetaData",
      "Access-Control-Expose-Headers": "icy-metaint",
      "Access-Control-Max-Age": "86400"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    // Pass normal requests to the existing Tunnel.
    const response = await fetch(request);
    const headers = new Headers(response.headers);

    for (const [key, value] of Object.entries(corsHeaders)) {
      headers.set(key, value);
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
};
```

## Status

**Verified working: December 25, 2026.**

The public stream successfully delivers MP3 audio, station metadata, and embedded track information with the necessary CORS headers for the Record Observatory widget.

**Documentation note:** This records the verified behavior and configuration, not the Worker's exact deployed JavaScript source.