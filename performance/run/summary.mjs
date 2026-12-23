// Prints the saved results as Markdown tables: node performance/run/summary.mjs [--iphone] [--trial]
import { existsSync, readdirSync } from 'node:fs';
import { IPHONE, RESULTS, TRIAL } from './paths.mjs';
import { added, at, median, readRuns } from './results.mjs';

const trial = process.argv.includes('--trial');
const iphone = process.argv.includes('--iphone');
const folder = iphone ? (trial ? `${TRIAL}/iphone` : IPHONE) : trial ? TRIAL : RESULTS;
/** One frame at 60 fps, with a tenth to spare for timer rounding. */
const ON_TIME_MS = (1000 / 60) * 1.1;
const STALL_MS = 50;

/** Median, with the range of the middle half of the runs. */
const spread = (values, digits = 1) =>
  `${median(values).toFixed(digits)} (${at(values, 0.25).toFixed(digits)} to ${at(values, 0.75).toFixed(digits)})`;

const load = (runs) => {
  const per = (key) => runs.map(({ result: { timings } }) => timings[key] / timings.minutes);
  // A short file can finish loading before the browser draws a frame, which leaves no time to report.
  const frames = runs.map(({ result }) => result.firstFrameMs).filter((ms) => ms !== undefined);
  return {
    'Decode, ms per minute': spread(per('decodeMs')),
    'STFT, ms per minute': spread(per('stftMs')),
    'First columns, ms': frames.length > runs.length / 2 ? spread(frames, 0) : '',
    'Whole file, s': spread(runs.map((r) => r.result.timings.totalMs / 1000), 2),
  };
};
const COLUMNS = {
  speed: load,
  variety: load,
  backends: load,
  native: load,
  js: load,
  panel: load,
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
  // Reading over Wi-Fi sets the pace of these, so their times say nothing about the phone.
  length: (runs) => ({
    Loaded: runs.some((run) => !run.error) ? 'yes' : 'no',
    'Failed attempts': runs.filter((run) => run.error).length,
    Reason: [...new Set(runs.filter((run) => run.error).map((run) => run.error))].join('; '),
  }),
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
  const runs = readRuns(folder, test);
  const groups = new Map();
  for (const run of runs) {
    if (run.error && test !== 'length') continue;
    // Different devices, builds, browser versions or test files are never mixed.
    const key = [run.browser, run.version, run.file, run.build, run.backend, run.motion, run.scale, run.app.build, run.js, run.fileHash, run.machine.model];
    const group = groups.get(key.join()) ?? [];
    groups.set(key.join(), [...group, run]);
  }
  const rows = [...groups.values()].map((group) => {
    const { browser, version, file, build, backend, motion, scale, machine } = group[0];
    return {
      ...(iphone ? { Phone: machine.model } : {}),
      Browser: version ? `${browser} ${version.split('.')[0]}` : browser,
      File: file,
      ...(build ? { Build: build } : {}),
      ...(backend ? { Backend: backend } : {}),
      ...(motion ? { Motion: motion, Scale: scale } : {}),
      ...COLUMNS[test](group),
      Runs: group.length,
      ...(iphone ? {} : { 'Mac in use': group.filter((run) => run.disturbed).length }),
    };
  });
  const order = (row) => `${row.Phone ?? ''} ${row.File.padStart(12)} ${row.Browser} ${row.Build ?? row.Backend ?? ''} ${row.Motion ?? ''} ${row.Scale ?? ''}`;
  rows.sort((a, b) => order(a).localeCompare(order(b), 'en', { numeric: true }));
  console.log(`\n## ${test}\n`);
  if (rows.length) {
    const titles = Object.keys(rows[0]);
    console.log(`| ${titles.join(' | ')} |\n|${' --- |'.repeat(titles.length)}`);
    for (const row of rows) console.log(`| ${Object.values(row).join(' | ')} |`);
  }
  const failed = runs.filter((run) => run.error).length;
  if (failed && test !== 'length') console.log(`\n${failed} failed runs are left out.`);
}
