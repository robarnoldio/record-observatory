## Look and feel

Monospace text with box-drawing frames, `[SELECTED]` brackets, and a 78-column frame
(`FRAME_WIDTH` in `src/lib/frame.js`; 74 usable columns for names). Phones shrink the root font so 78
columns fit (`src/styles/base.css`). Sparse `·` dots are decoration only: mark them `aria-hidden`.
Links are the browser's link blue with no underline and no visited color. Focus is an inverse-video
cursor. Vertical spacing on album pages is deliberately tight. Names are shortened at the first comma,
slash or paren; the width is a preference, so a title may run past it when shortening would make
sibling albums indistinguishable.

## Keyboard and links

Some browsers (Safari, Vivaldi) skip plain links on Tab, so links that should be reachable carry an
explicit `tabindex="0"`. Album pages take the main nav out of the tab order (`tabindex="-1"`); Tab runs
Discogs, prev, return to index, next. Pickers are one tab stop (roving tabindex) with arrow keys.
