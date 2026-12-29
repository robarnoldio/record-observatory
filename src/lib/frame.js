export const FRAME_WIDTH = 78;

export function frameHeader(
  label,
  options,
  selected = options[0],
  width = FRAME_WIDTH
) {
  const renderedOptions = options.map((option) =>
    option === selected
      ? `[${option}]`
      : ` ${option} `
  );
  const content =
    `${label} ══${renderedOptions.join("═")}`;

  const left = `╔════ ${content} `;
  const fill = "═".repeat(
    Math.max(0, width - left.length - 1)
  );

  return `${left}${fill}╗`;
}

export function frameFooter(
  width = FRAME_WIDTH
) {

  const left = "╚";
  const fill = "═".repeat(
    Math.max(0, width - left.length - 1)
  );
  return `${left}${fill}╝`;
}  

export function fillTo(
  left,
  right,
  width,
  fill = '.'
) {
  let available =
    width -
    left.length -
    right.length;

  if (available <= 0) {
    left = left.slice(
      0,
      width - right.length - 1
    );

    available =
      width -
      left.length -
      right.length;
  }

  const repeated = fill.repeat(
    Math.ceil(available / fill.length)
  );

  return (
    left +
    repeated.slice(0, available) +
    right
  );
}

// Rows for a stats block: text lines float in a sparse `·` lattice, each indented two
// columns more than the last. Dots fill the top, bottom and middle rows only.
export function statsFieldRows(lines, frameWidth = FRAME_WIDTH, firstStart = 11, indent = 2) {
  const width = Math.max(frameWidth, ...lines.map((text, i) => firstStart + indent * i + text.length + 4));
  const lattice = offset => Array.from({ length: width }, (_, col) => (col % 4 === offset ? '·' : ' '));
  const dotRow = lattice(3).join('').trimEnd();
  const middle = Math.floor(lines.length / 2);
  const rows = lines.map((text, i) => {
    const start = firstStart + indent * i;
    const end = start + text.length;
    const cells = lattice(1);
    if (i !== middle) cells.fill(' ');
    cells.fill(' ', start - 1, end + 1); // a clear space on both sides of the text
    return { text, lead: cells.slice(0, start).join(''), trail: cells.slice(end).join('').trimEnd() };
  });
  return { dotRow, rows };
}

// fillTo(), split into the left text as shown (cut if the row is too tight) and everything after it,
// so the left text alone can be a link.
export function fillParts(left, right, width, fill = '.') {
  const row = fillTo(left, right, width, fill);
  const shown = row.startsWith(left) ? left : left.slice(0, width - right.length - 1);
  return [shown, row.slice(shown.length)];
}

// The rules drawn above and below the main navigation tabs. Tabs alternate: the 1st, 3rd ... are raised (a
// top rule, "╔═══╗"), the 2nd, 4th ... are lowered (a bottom rule, "╚═══╝"). Each tab is its text plus a
// space or bracket on each side, with a bar between tabs; the rules start `indent` columns in, and a rule's
// corners sit exactly over the bars on either side of its tab.
//
// With a `trail` ({ length, note, width }) the bottom rule goes on past the last tab as a subordinate row, the
// way an artist page names its artist: `═══<label>═══…═ <note> ══╗`, ending exactly at `width` columns. It takes
// the place of the next tab. After a lowered last tab (ARTISTS) the tab's own rule just keeps going and the
// tab has no right bar (`openRight`, so the row of tabs ends at its bracket). After a raised last tab (LP ALBUMS)
// the tab keeps its bar, nothing is drawn under it, and the rule starts with `╚` under the bar. The label is
// `length` columns of markup the page fills in (it brings its own spaces or brackets, as the tabs do); the
// result's `trail` is { lead, tailLead, note, tailEnd, openRight } to print around it, so the whole row is
// bottom + lead + label + tailLead + note + tailEnd.
export function navRules(texts, indent = 7, trail = null) {
  const widths = texts.map(text => text.length + 2);
  const bars = [indent];
  for (const width of widths) bars.push(bars.at(-1) + width + 1);
  const rule = (raised, left, right) => {
    const cells = Array(bars.at(-1) + 1).fill(' ');
    widths.forEach((_, i) => {
      if ((i % 2 === 0) !== raised) return;
      cells[bars[i]] = left;
      cells.fill('═', bars[i] + 1, bars[i + 1]);
      cells[bars[i + 1]] = right;
    });
    return cells;
  };
  const top = rule(true, '╔', '╗').join('').trimEnd();
  const bottomCells = rule(false, '╚', '╝');
  if (!trail) return { top, bottom: bottomCells.join('').trimEnd(), indent: ' '.repeat(indent) };

  const last = texts.length - 1;
  const openRight = last % 2 === 1;
  bottomCells[bars[last + 1]] = openRight ? '═' : '╚';
  const lead = '═══';
  const { length, note = '', width = FRAME_WIDTH } = trail;
  const room = width - (bars[last + 1] + 1) - lead.length - length; // columns for everything after the label
  // with a note: ═…═ <note> ══╗ (at least two ═ before it); without: ═…═╗
  const fill = Math.max(note ? 2 : 1, room - (note ? note.length + 5 : 1));
  return {
    top,
    bottom: bottomCells.join(''),
    indent: ' '.repeat(indent),
    trail: note
      ? { lead, tailLead: `${'═'.repeat(fill)} `, note, tailEnd: ' ══╗', openRight }
      : { lead, tailLead: `${'═'.repeat(fill)}╗`, note: '', tailEnd: '', openRight },
  };
}

// The rule in front of each line of a stepped footer: `╔═ `, `╠════ `, `╚═══════ `. Each rule is three columns
// longer than the one above it, and the last line (or a lone line) closes with `╚`.
export function stairPrefixes(count, indent = 9) {
  return Array.from({ length: count }, (_, i) => {
    const corner = i === count - 1 ? '╚' : i === 0 ? '╔' : '╠';
    return `${' '.repeat(indent)}${corner}${'═'.repeat(1 + 3 * i)} `;
  });
}
