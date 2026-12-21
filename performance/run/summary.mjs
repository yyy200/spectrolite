// Prints the saved results as Markdown tables: node performance/run/summary.mjs [--trial]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { RESULTS, TRIAL } from './paths.mjs';

const folder = process.argv.includes('--trial') ? TRIAL : RESULTS;
/** One frame at 60 fps, with a tenth to spare for timer rounding. */
const ON_TIME_MS = (1000 / 60) * 1.1;
const STALL_MS = 50;

const at = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b);
  const place = (sorted.length - 1) * share;
  const low = Math.floor(place);
  return sorted[low] + (sorted[Math.ceil(place)] - sorted[low]) * (place - low);
};
const median = (values) => at(values, 0.5);
/** Median, with the range of the middle half of the runs. */
const spread = (values, digits = 1) =>
  `${median(values).toFixed(digits)} (${at(values, 0.25).toFixed(digits)} to ${at(values, 0.75).toFixed(digits)})`;

const load = (runs) => {
  const per = (key) => runs.map(({ result: { timings } }) => timings[key] / timings.minutes);
  const has = (key) => runs.every(({ result }) => result[key] !== undefined);
  return {
    'Decode, ms per minute': spread(per('decodeMs')),
    'STFT, ms per minute': spread(per('stftMs')),
    'First columns, ms': has('firstFrameMs') ? spread(runs.map((r) => r.result.firstFrameMs), 0) : '',
    'Whole file, s': spread(runs.map((r) => r.result.timings.totalMs / 1000), 2),
  };
};
const added = (reading, run) => reading.total - run.result.baseline.total;
const COLUMNS = {
  speed: load,
  variety: load,
  native: load,
  memory: (runs) => ({
    'Browser before, MB': spread(runs.map((r) => r.result.baseline.total), 0),
    'Added at peak, MB': spread(runs.map((r) => added(r.result.loads[0].peak, r)), 0),
    'Added when settled, MB': spread(runs.map((r) => added(r.result.loads[0].settled, r)), 0),
  }),
  reopen: (runs) =>
    Object.fromEntries(
      runs[0].result.loads.map((_, i) => [
        `Settled after file ${i + 1}, MB`,
        spread(runs.map((r) => added(r.result.loads[i].settled, r)), 0),
      ]),
    ),
  smoothness: (runs) => {
    const frames = runs.flatMap((r) => r.result.intervals);
    return {
      'Idle frame, ms': median(runs.flatMap((r) => r.result.idle)).toFixed(1),
      'Median frame, ms': median(frames).toFixed(1),
      '99th percentile, ms': at(frames, 0.99).toFixed(1),
      'Longest, ms': Math.max(...frames).toFixed(1),
      'On time at 60 fps': `${((frames.filter((ms) => ms <= ON_TIME_MS).length / frames.length) * 100).toFixed(1)}%`,
      [`Over ${STALL_MS} ms`]: frames.filter((ms) => ms > STALL_MS).length,
    };
  },
};

const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.jsonl')) : [];
if (!files.length) console.log('No results yet.');
for (const name of files.sort()) {
  const test = name.replace('.jsonl', '');
  const runs = readFileSync(`${folder}/${name}`, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const groups = new Map();
  for (const run of runs) {
    if (run.error) continue;
    // Different builds, browser versions or test files are never mixed.
    const key = [run.browser, run.version, run.file, run.build, run.motion, run.scale, run.app.build, run.fileHash];
    const group = groups.get(key.join()) ?? [];
    groups.set(key.join(), [...group, run]);
  }
  const rows = [...groups.values()].map((group) => {
    const { browser, version, file, build, motion, scale } = group[0];
    return {
      Browser: version ? `${browser} ${version.split('.')[0]}` : browser,
      File: file,
      ...(build ? { Build: build } : {}),
      ...(motion ? { Motion: motion, Scale: scale } : {}),
      ...COLUMNS[test](group),
      Runs: group.length,
      'Mac in use': group.filter((run) => run.disturbed).length,
    };
  });
  const order = (row) => `${row.File.padStart(12)} ${row.Browser} ${row.Build ?? ''} ${row.Motion ?? ''} ${row.Scale ?? ''}`;
  rows.sort((a, b) => order(a).localeCompare(order(b), 'en', { numeric: true }));
  console.log(`\n## ${test}\n`);
  if (rows.length) {
    const titles = Object.keys(rows[0]);
    console.log(`| ${titles.join(' | ')} |\n|${' --- |'.repeat(titles.length)}`);
    for (const row of rows) console.log(`| ${Object.values(row).join(' | ')} |`);
  }
  const failed = runs.filter((run) => run.error).length;
  if (failed) console.log(`\n${failed} failed runs are left out.`);
}
