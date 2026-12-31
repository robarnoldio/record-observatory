import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

// Discogs joins some formats with " + " (`3xLP + Box`), so split on both, as formats.js does.
export function isLp(record) {
  return Boolean(record.Format?.split(/[,+]/).some(x => /^\d*xLP$|^LP$/.test(x.trim())));
}

let cached;
export function loadLpCollection() {
  // Cached so every consumer sees the same record objects (album links match by identity).
  return (cached ??= readLpCollection());
}

function readLpCollection() {
  const collectionDir = path.resolve('data/collection');

  const csvFiles = fs
    .readdirSync(collectionDir)
    .filter(name => /^Robarnold-collection-.*\.csv$/.test(name))
    .sort();

  if (csvFiles.length === 0) {
    throw new Error('No Discogs collection CSV found');
  }

  const csvFilename = csvFiles.at(-1);
  const csvPath = path.join(collectionDir, csvFilename);

  const csvText = fs.readFileSync(csvPath, 'utf8');

  const collection = parse(csvText, {
    columns: true,
    skip_empty_lines: true,
  });

  const lpCollection = collection.filter(isLp);
// date of the export file for humans to enjoy
const exportTimestamp =
  csvFilename.match(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);

const exportDate = exportTimestamp
  ? new Date(
      Number(exportTimestamp[1]),
      Number(exportTimestamp[2]) - 1,
      Number(exportTimestamp[3]),
      Number(exportTimestamp[4]),
      Number(exportTimestamp[5])
    )
  : null;

const exportDateString = exportDate
  ? exportDate.toLocaleString()
  : 'Unknown';

const exportDateShort = new Date(exportDateString)
  .toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })
  .toLowerCase();


  return {
    csvFilename,
    collection,
    lpCollection,
    exportDateString,
    exportDateShort
  };
}
 // these helpers sort arrays 
export function sortByCount(entries) {
  return [...entries].sort(([, a], [, b]) => b - a);
}

export function sortByNumKey(entries) {
  return [...entries].sort(([a], [b]) => Number(a) - Number(b));
}

export function sortByDateKey(entries) {
  return [...entries].sort(
    ([a], [b]) => new Date(a) - new Date(b)
  );

}

// Media conditions at or below VG are flagged for replacement.
export const UPGRADE_CONDITIONS = [
  'Fair (F)',
  'Good (G)',
  'Good Plus (G+)',
  'Very Good (VG)'
];

export function isUpgradeCandidate(record) {
  return UPGRADE_CONDITIONS.includes(record['Collection Media Condition']);
}
