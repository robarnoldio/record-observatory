// The trail the album pages hang under the main navigation: `[TEXT] :: COVER`, the current view bracketed and the
// other a link to its page. Two static pages, one per view, so paging with prev and next stays in the view you
// chose. The links are mouse targets (`tabindex` -1, the keyboard way is `v`, see albumkeys.astro), so the Tab
// order of the album page does not change. Both states are the same width (15 columns), and the rule's right end is fixed at column 78.
export function viewToggleTrail(view, textHref, coverHref) {
  // One space around each word; the brackets take those spaces when the view is current.
  const segment = (label, here, href) => here
    ? { text: `[${label}]`, current: true }
    : { text: ` ${label} `, href, tabindex: -1, attrs: { 'data-view-toggle': '' } };
  return {
    label: 'Page view',
    segments: [segment('TEXT', view === 'text', textHref), { text: '::', decorative: true }, segment('COVER', view === 'cover', coverHref)],
  };
}
