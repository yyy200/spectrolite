// Reads the saved runs and works out medians, for summary.mjs and charts.mjs.
import { readFileSync } from 'node:fs';

/** The value below which `share` of the values fall. */
export const at = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b);
  const place = (sorted.length - 1) * share;
  const low = Math.floor(place);
  return sorted[low] + (sorted[Math.ceil(place)] - sorted[low]) * (place - low);
};
export const median = (values) => at(values, 0.5);

/** Memory in MB above the same browser with spectrolite open and no file. */
export const added = (reading, run) => reading.total - run.result.baseline.total;

export const readRuns = (folder, test) =>
  readFileSync(`${folder}/${test}.jsonl`, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
