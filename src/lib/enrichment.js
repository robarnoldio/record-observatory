import enrichment from '../../data/discogs-enrichment.json' with { type: 'json' };
import { FRAME_WIDTH } from './frame.js';
import { SLOT, leaderGap, shorten } from './text.js';

// Per-release data exported from the Discogs dump (scripts/discogs-export.py), keyed by the CSV's
// release_id. A release the dump doesn't have yet (logged after the dump month) simply has no entry,
// and its page shows the CSV view only. Look copies up by `copy.release_id`, never mutate the entries.
export function enrichmentFor(copy, data = enrichment) {
  return data.releases?.[copy.release_id];
}

// "6:02" or "1:02:03" in seconds; null for anything else (empty, "side-long", "3'12").
export function parseDuration(text) {
  const parts = /^\d+(:\d{1,2}){1,2}$/.test(text ?? '') ? text.split(':').map(Number) : null;
  return parts && parts.reduce((total, part) => total * 60 + part, 0);
}

export function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = seconds % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// The master's (original) year when it is earlier than this copy's pressing year; otherwise null.
export function originalYear(entry, copy) {
  const pressed = /^\d{4}$/.test(copy.Released ?? '') ? Number(copy.Released) : null;
  return entry?.masterYear && pressed && entry.masterYear < pressed ? entry.masterYear : null;
}

// Group [position, title, duration] tracks by LP side ("A1", "B2", or a bare "C" for a one-track side). A track with no side
// position (a CD-style "3", or none at all) stays with the side before it, or in one unnamed group.
// A side's `total` (seconds) is set only when every track on it has a duration.
//
// The dump marks headings ("Side 1 (20:34)", "Part II") only as entries with a title and nothing else.
// Where other tracks have positions, an entry with neither a position nor a duration is such a heading
// and is dropped; where nothing has a position (a classical list, say) every entry is a track.
export function tracklistSides(tracks = []) {
  const sides = [];
  const positioned = tracks.some(([position]) => position);
  for (const [position, title, duration] of tracks) {
    if (positioned && !position && !duration) continue;
    const side = position.match(/^([A-Z]+)(?:\d|$)/)?.[1] ?? null;
    let current = sides.at(-1);
    if (!current || (side && side !== current.side)) {
      current = { side: side ?? null, tracks: [] };
      sides.push(current);
    }
    current.tracks.push({ position, title, duration });
  }
  for (const side of sides) {
    const seconds = side.tracks.map(track => parseDuration(track.duration));
    side.total = seconds.length && seconds.every(value => value !== null)
      ? seconds.reduce((sum, value) => sum + value, 0) : null;
  }
  return sides;
}

// One row as three parts so the page can hide the decorative dots from screen readers.
// `right` is empty (and there are no dots) when there is nothing to right-justify.
function leaderLine(left, right, width) {
  if (!right) return { left, dots: '', right: '' };
  return { left, dots: leaderGap(left.length + right.length, width).slice(1, -1), right };
}

// A box border as [text, decorative] parts: "╔══ side A ═════ 18:35 ══════╗". `leftText` follows the
// corner, `rightText` sits near the other end; both are optional. The right text starts at the same
// column whatever its length (the box rule is 11 columns from the corner to where it starts).
function border(cornerLeft, cornerRight, leftText, rightText, width) {
  const open = `${cornerLeft}══`;
  const left = leftText ? ` ${leftText} ` : '';
  const right = rightText ? ` ${rightText} ` : '';
  const close = (rightText ? '═'.repeat(Math.max(2, 11 - rightText.length)) : '') + cornerRight;
  const fill = '═'.repeat(Math.max(0, width - open.length - left.length - right.length - close.length));
  return [[open, true], [left, false], [fill, true], [right, false], [close, true]].filter(([text]) => text);
}

export const borderText = parts => parts.map(([text]) => text).join('');
// The plain text of a row from tracklistBoxes, as it reads on the page.
export function rowText({ left, dots, right }) {
  return right ? `${left} ${dots} ${right}` : left;
}

// LP sides pair up on one record (A and B, then C and D ...); anything else stands alone.
function discs(sides) {
  const out = [];
  for (const side of sides) {
    const key = /^[A-Z]$/.test(side.side ?? '') ? Math.floor((side.side.charCodeAt(0) - 65) / 2) : null;
    if (key !== null && out.at(-1)?.key === key) out.at(-1).sides.push(side);
    else out.push({ key, sides: [side] });
  }
  return out.map(disc => disc.sides);
}

// One box per record for the album page. The top border names the first side with its total (when
// every track has a duration); the bottom border mirrors it for the second side, so the box reads as
// the record flipped. A lone side or an unnamed list gets a plain bottom. Rows have `rowWidth`
// columns of content with a two-column margin on each side (the same 74 as names elsewhere);
// borders span `width`. Titles are shortened like names elsewhere.
export function tracklistBoxes(sides, rowWidth = SLOT, width = FRAME_WIDTH) {
  const name = side => (side.side ? `side ${side.side}` : 'tracks');
  const total = side => (side.total === null ? '' : formatDuration(side.total));
  const rows = side => {
    const hasPositions = side.tracks.some(track => track.position);
    const posWidth = Math.max(...side.tracks.map(track => track.position.length)) + (hasPositions ? 2 : 0);
    return side.tracks.map(track => {
      const room = rowWidth - posWidth - (track.duration ? track.duration.length + 5 : 0);
      return leaderLine(`  ${track.position.padEnd(posWidth)}${shorten(track.title, Math.max(room, 12))}`, track.duration, rowWidth + 2);
    });
  };
  return discs(sides).map(([first, second]) => ({
    top: border('╔', '╗', name(first), total(first), width),
    rows: [...rows(first), ...(second ? [{ left: ' ', dots: '', right: '' }, ...rows(second)] : [])],
    bottom: second ? border('╚', '╝', total(second), name(second), width) : border('╚', '╝', '', '', width),
  }));
}
