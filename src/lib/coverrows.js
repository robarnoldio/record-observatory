// The text under the cover on the cover view sits in fixed rows, each cut to fit the 78-column frame, so flipping
// through albums never moves anything (see README, "Cover view"). The rules for cutting live here.
import { FRAME_WIDTH } from './frame.js';

// The rows sit 4 columns in from the rules above and below, so they have the 74 columns between.
export const ROW_WIDTH = FRAME_WIDTH - 4;
import { shorten } from './text.js';

// "year :: label :: catalog#" within `max` columns: the catalog number goes first, then the label is shortened.
export function placeLine({ year, labels, catalog }, max = ROW_WIDTH) {
  const fits = parts => parts.filter(Boolean).join(' :: ');
  const full = fits([year, labels, catalog]);
  if (full.length <= max) return full;
  const withoutCatalog = fits([year, labels]);
  if (withoutCatalog.length <= max) return withoutCatalog;
  const room = max - (year ? `${year} :: `.length : 0);
  return fits([year, shorten(labels ?? '', room)]);
}

// Items joined by " · " within `max` columns: the last items are dropped until the rest fit; a lone first
// item that is still too long is shortened.
export function fitList(items, max = ROW_WIDTH, separator = ' · ') {
  let shown = items.filter(Boolean);
  while (shown.length > 1 && shown.join(separator).length > max) shown = shown.slice(0, -1);
  return shorten(shown.join(separator), max);
}

// The bottom rule of the cover view, closing the nav box above: `╚═══════ exported dec 15 :: cover art o--> MusicBrainz
// (*) <--o ═══════╝`, exactly `width` columns. The text starts at a fixed column and the closing run of ═ takes up the
// slack, so the text does not move with the (*). `credited` adds the cover credit (a
// link); `groupArt` marks it with (*) because the art may be from another pressing. Returns the parts to print
// between `lead` and `tail`; each is { text, decorative?, link?, note? }.
export const CLOSING_LEAD = 7;
export function closingRule({ date, credited = false, groupArt = false, width = FRAME_WIDTH }) {
  const parts = [{ text: `exported ${date}` }];
  if (credited) {
    parts.push({ text: ' :: cover art ' }, { text: 'o--> ', decorative: true }, { text: 'MusicBrainz', link: true });
    if (groupArt) parts.push({ text: ' (*)', note: true });
    parts.push({ text: ' <--o', decorative: true });
  }
  const used = parts.reduce((n, part) => n + part.text.length, 0);
  const right = Math.max(2, width - 1 - CLOSING_LEAD - 2 - used - 1); // corners and the space on each side
  return { lead: `╚${'═'.repeat(CLOSING_LEAD)} `, parts, tail: ` ${'═'.repeat(right)}╝` };
}
