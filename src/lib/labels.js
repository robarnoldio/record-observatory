import config from '../../data/labels.json' with { type: 'json' };

// The Discogs Label column repeats itself ("Impulse!, Impulse!", "UMe, Blue Note, UMe, Blue Note"),
// so split on ", " and drop repeats, keeping first-seen order.
export function labelsOf(record) {
  return [...new Set((record.Label ?? '').split(', ').map(part => part.trim()).filter(Boolean))];
}

// Like the other data files, a bad label config fails the build instead of quietly showing nothing.
function compileLabels(labels) {
  if (!Array.isArray(labels) || !labels.length) throw new Error('labels.json must be a non-empty array');
  const slugs = new Set();
  return labels.map(label => {
    const { slug, name, short, match } = label ?? {};
    if (typeof slug !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error(`Invalid label slug in labels.json: ${slug}`);
    if (typeof name !== 'string' || !name.trim()) throw new Error(`Missing name for label ${slug}`);
    if (slugs.has(slug)) throw new Error(`Duplicate label slug in labels.json: ${slug}`);
    if (short !== undefined && (typeof short !== 'string' || !short.trim())) throw new Error(`Invalid short name for label ${slug}`);
    slugs.add(slug);
    let pattern;
    try { pattern = new RegExp(match, 'i'); } catch { throw new Error(`Invalid match pattern for label ${slug}: ${match}`); }
    return { slug, name, short: short ?? name, pattern };
  });
}

// One page per configured label (`short` is the name for tight spots like the link row; it defaults to `name`). An album belongs to a label when any label string on any owned
// copy matches (not just the first: "A&M Records, CTI Records" is a CTI pressing, and the Coltrane
// reissues list Impulse! before Verve). Albums keep the index's artist/title order within a year;
// undated albums go last. `also` names the other configured labels the same album is on, so an
// album that is both Impulse! and Verve shows on both pages and says so.
export function buildLabelPages(albums, labels = config) {
  const compiled = compileLabels(labels);
  const onLabel = (album, { pattern }) => album.copies.some(copy => labelsOf(copy).some(label => pattern.test(label)));
  return compiled.map(label => {
    const entries = albums
      .filter(album => onLabel(album, label))
      .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))
      .map(album => ({
        album,
        also: compiled.filter(other => other !== label && onLabel(album, other)).map(other => other.name),
      }));
    if (!entries.length) throw new Error(`Label matches no albums: ${label.slug}`);
    return {
      slug: label.slug, name: label.name, short: label.short, entries,
      copyCount: entries.reduce((total, { album }) => total + album.copies.length, 0),
    };
  });
}

// [label, records, slug] for the homepage widget, biggest first (ties alphabetical). `slug` is the
// configured label page the row belongs to, or null when the label has no page. Each record counts
// once under each of its distinct labels, so the counts add up to more than the record total. Spelling
// variants of a configured label (`Impulse!`, `ABC Impulse!`, `MCA Impulse!`) fold into the spelling
// the collection uses most; a label with a single spelling keeps it ("CTI Records" stays as written).
export function labelCounts(records, labels = config) {
  const compiled = compileLabels(labels);
  const seen = new Map();
  for (const record of records) for (const label of labelsOf(record)) seen.set(label, (seen.get(label) ?? 0) + 1);
  const canonical = new Map();
  const slugs = new Map();
  for (const { slug, pattern } of compiled) {
    const group = [...seen].filter(([label]) => pattern.test(label))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    for (const [label] of group) if (!canonical.has(label)) {
      canonical.set(label, group[0][0]);
      slugs.set(group[0][0], slug);
    }
  }
  const counts = new Map();
  for (const record of records) {
    for (const label of new Set(labelsOf(record).map(raw => canonical.get(raw) ?? raw))) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return [...counts].map(([label, count]) => [label, count, slugs.get(label) ?? null])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
