// Runs one part of the suite: node performance/run/suite.mjs <test> [options]
//
//   speed | variety | memory | reopen | smoothness | native | js | panel | backends
//
//   --browser chrome,safari   only these browsers
//   --minutes 10              stop starting new runs after this long (default 10)
//   --trial                   one run of each on short files, saved apart from real results
//   --headless                hide the browser windows, for trials only
//
// Every finished run is saved at once. Running the same command again continues where it stopped.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { BROWSERS, launch, versionOf } from './browsers.mjs';
import { appVersion, jsVersion, locked, machine, state } from './conditions.mjs';
import { pathOf, sha256 } from './files.mjs';
import { peakDuring, settled } from './memory.mjs';
import { DIST_GPU, FILES, RESULTS, ROOT, TRIAL } from './paths.mjs';
import { serve } from './server.mjs';

const { positionals, values: options } = parseArgs({
  allowPositionals: true,
  options: {
    browser: { type: 'string', default: BROWSERS.join() },
    minutes: { type: 'string', default: '10' },
    trial: { type: 'boolean', default: false },
    headless: { type: 'boolean', default: false },
  },
});
const { trial, headless } = options;
const [test] = positionals;
/** A crashed page never answers, so give up on a run after this long. */
const TIMEOUT_MS = 180_000;
const MOTION_MS = trial ? 1500 : 8000;

const pick = async (page, file) => {
  await page.evaluate('__perf.newLoad()');
  await page.pick(pathOf(file));
};
const finished = (page) => page.evaluate('__perf.finished()');

async function measureLoad({ page, file }) {
  await pick(page, file);
  return finished(page);
}

/** Address options that force each backend. */
const BACKENDS = {
  wasm: '?backend=wasm&wasm=scalar',
  'wasm SIMD': '?backend=wasm&wasm=simd',
  WebGPU: '?backend=webgpu&wasm=simd',
};

async function measureBackend({ page, file, backend }) {
  const result = await measureLoad({ page, file });
  const used = result.timings.backend;
  if (used !== backend) throw new Error(`${used} ran instead of ${backend}`);
  return result;
}

async function measureMemory({ page, browser, file, opens }) {
  const baseline = await settled(browser, page.pid);
  const loads = [];
  for (let i = 0; i < opens; i++) {
    // Picking is part of the measured task, or the start of the load would be missed.
    const loading = (async () => {
      await pick(page, file);
      await finished(page);
    })();
    const peak = await peakDuring(browser, page.pid, loading);
    loads.push({ peak, settled: await settled(browser, page.pid) });
  }
  return { baseline, loads };
}

async function measureMotion({ page, file, motion, scale }) {
  const idle = await page.evaluate('__perf.idle()');
  await pick(page, file);
  if (motion === 'loading') return { idle, ...(await page.evaluate('__perf.panWhileLoading()')) };
  await finished(page);
  if (motion === 'playback') await page.click('#play');
  const intervals = await page.evaluate(
    `__perf.motion('${motion}', ${scale === 'log'}, ${MOTION_MS})`,
  );
  if (motion === 'playback') {
    const playing = await page.evaluate(`document.getElementById('play').textContent`);
    if (playing !== 'Pause') throw new Error('playback did not start');
  }
  return { idle, intervals };
}

const cross = (...lists) =>
  lists.reduce((rows, list) => rows.flatMap((row) => list.map((item) => ({ ...row, ...item }))), [{}]);
const each = (key, items) => items.map((item) => ({ [key]: item }));

/** What each test covers, and how often. */
const TESTS = {
  speed: {
    runs: 10,
    measure: measureLoad,
    cases: (browsers) =>
      cross(
        browsers,
        each('file', trial ? ['1min'] : ['1min', '10min', '60min']),
        each('build', ['simd', 'scalar']),
      ),
  },
  variety: {
    runs: 10,
    browsers: ['chrome'],
    measure: measureLoad,
    cases: (browsers) => {
      const real = existsSync(`${FILES}/real`)
        ? readdirSync(`${FILES}/real`).filter((name) => name.endsWith('.mp3'))
        : [];
      const files = [
        '10min', '10min-128k', '10min-320k', '10min-vbr', '10min-48khz', '10min-mono',
        ...real.map((name) => `real/${name.slice(0, -4)}`),
      ];
      return cross(browsers, each('file', files));
    },
  },
  memory: {
    runs: 5,
    measure: measureMemory,
    cases: (browsers) =>
      cross(
        browsers,
        each('file', trial ? ['1min'] : ['60min', '120min', '180min', '240min']),
        each('opens', [1]),
      ),
  },
  reopen: {
    runs: 5,
    measure: measureMemory,
    cases: (browsers) =>
      cross(browsers, each('file', [trial ? '1min' : '60min']), each('opens', [trial ? 2 : 5])),
  },
  smoothness: {
    runs: 5,
    measure: measureMotion,
    cases: (browsers) =>
      cross(browsers, each('file', [trial ? '10min' : '60min']), [
        { motion: 'pan', scale: 'linear' },
        { motion: 'pan', scale: 'log' },
        { motion: 'zoom', scale: 'linear' },
        { motion: 'zoom', scale: 'log' },
        { motion: 'playback', scale: 'linear' },
        { motion: 'loading', scale: 'linear' },
      ]),
  },
  js: {
    runs: 5,
    measure: measureLoad,
    cases: (browsers) =>
      cross(
        browsers,
        each('file', trial ? ['1min'] : ['10min', '60min']),
        each('build', ['simd', 'scalar', 'js']),
      ),
  },
  panel: {
    runs: 5,
    browsers: ['chrome', 'safari'],
    measure: measureLoad,
    cases: (browsers) =>
      cross(browsers, each('file', [trial ? '1min' : '60min']), each('build', ['simd', 'scalar', 'js'])),
  },
  backends: {
    runs: 10,
    browsers: ['chrome', 'safari'],
    dist: DIST_GPU,
    measure: measureBackend,
    cases: (browsers) =>
      cross(
        browsers,
        each('file', trial ? ['1min'] : ['1min', '10min', '60min']),
        each('backend', Object.keys(BACKENDS)),
      ),
  },
  native: {
    runs: 10,
    browsers: ['native'],
    cases: () => [{ browser: 'native', file: '10min' }],
  },
};

function runNative({ file }) {
  const target = `${ROOT}performance/native`;
  const output = execFileSync(`${target}/target/release/spectrogram-native-bench`, [pathOf(file), '1']);
  return { timings: JSON.parse(output) };
}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

const keyOf = ({ round, browser, file, build, opens, motion, scale, backend }) =>
  JSON.stringify([round, browser, file, build, opens, motion, scale, backend]);

async function main() {
  const plan = TESTS[test];
  if (!plan) throw new Error(`choose a test: ${Object.keys(TESTS).join(', ')}`);
  if (headless && !trial) throw new Error('--headless is only for trials');
  const chosen = options.browser.split(',');
  for (const name of chosen) if (!BROWSERS.includes(name)) throw new Error(`no browser ${name}`);
  const browsers = chosen.filter((name) => !plan.browsers || plan.browsers.includes(name));
  const cases = plan.cases(each('browser', browsers));
  if (!cases.length) throw new Error(`${test} only runs in ${plan.browsers.join()}`);

  if (test === 'native') {
    execFileSync('bash', [
      `${ROOT}scripts/cargo.sh`, 'build', '--release', '--quiet',
      '--manifest-path', `${ROOT}performance/native/Cargo.toml`,
    ], { stdio: 'inherit' });
  }
  if (locked()) throw new Error('unlock the Mac first');
  const app = appVersion(plan.dist);
  if (app.modified && !trial) throw new Error('commit or undo changes to the app before measuring');
  const js = ['js', 'panel'].includes(test) ? jsVersion() : undefined;
  const hashes = {};
  for (const { file } of cases) {
    if (!existsSync(pathOf(file))) throw new Error(`make the test files first: ${file} is missing`);
    hashes[file] ??= await sha256(pathOf(file));
  }
  const versions = Object.fromEntries(
    cases.filter(({ browser }) => browser !== 'native').map(({ browser }) => [browser, versionOf(browser)]),
  );

  const folder = trial ? TRIAL : RESULTS;
  mkdirSync(folder, { recursive: true });
  const output = `${folder}/${test}.jsonl`;
  const saved = existsSync(output)
    ? readFileSync(output, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : [];
  // A run only counts towards this build, browser version and test file.
  const done = new Set(
    saved
      .filter((run) => !run.error && run.app.build === app.build && run.js === js)
      .filter((run) => run.fileHash === hashes[run.file] && run.version === versions[run.browser])
      .map(keyOf),
  );
  // Every round covers all cases in a new order, so that drift over time affects them equally.
  const queue = [];
  for (let round = 1; round <= (trial ? 1 : plan.runs); round++) {
    const left = cases.map((item) => ({ ...item, round })).filter((run) => trial || !done.has(keyOf(run)));
    queue.push(...shuffle(left));
  }
  console.log(`${test}: ${queue.length} runs to do`);

  const shared = { machine: machine(), app, js, trial, headless };
  // Keeps the Mac and its screen awake until this script ends.
  spawn('caffeinate', ['-dis', '-w', String(process.pid)], { stdio: 'ignore' }).unref();
  const server = await serve({ dist: plan.dist });
  const jsServer = js && (await serve({ js: true }));
  let page;
  let stopping = false;
  process.on('SIGINT', () => {
    if (stopping) return;
    stopping = true;
    console.log('\nStopping. The run in progress is not saved.');
    page?.stop();
  });

  const deadline = Date.now() + Number(options.minutes) * 60_000;
  let failures = 0;
  let left = queue.length;
  while (queue.length && Date.now() < deadline && !stopping) {
    const run = queue.shift();
    const record = {
      test, ...run, fileHash: hashes[run.file], version: versions[run.browser],
      at: new Date().toISOString(), before: state(),
    };
    const began = Date.now();
    try {
      if (run.browser === 'native') Object.assign(record, { result: runNative(run) });
      else {
        // The page doesn't know about the JavaScript version, and thinks that it runs the SIMD one.
        const query = BACKENDS[run.backend] ?? `?wasm=${run.build === 'js' ? 'simd' : (run.build ?? 'simd')}`;
        const { url } = run.build === 'js' ? jsServer : server;
        page = await launch(run.browser, url + query, { headless });
        record.environment = await page.evaluate('__perf.environment()');
        // Let the browser finish its own start-up work.
        await sleep(2000);
        if (stopping) break;
        const timeout = new AbortController();
        record.result = await Promise.race([
          plan.measure({ page, ...run }),
          sleep(TIMEOUT_MS, undefined, { signal: timeout.signal }).then(() => {
            throw new Error('the page stopped answering');
          }),
        ]).finally(() => timeout.abort());
      }
    } catch (error) {
      record.error = error.message;
      failures += 1;
    } finally {
      await page?.stop();
      page = undefined;
    }
    if (stopping) break;
    if (locked()) {
      console.log('Stopping, because the Mac is locked. The last run is not saved.');
      break;
    }
    if (!record.error) left -= 1;
    record.after = state();
    record.seconds = Math.round((Date.now() - began) / 1000);
    // Someone used the Mac if the last input came after this run began.
    record.disturbed = record.after.idleSeconds !== null && record.after.idleSeconds < record.seconds;
    appendFileSync(output, `${JSON.stringify({ ...record, ...shared })}\n`);
    const label = [run.browser, run.file, run.build, run.backend, run.motion, run.scale].filter(Boolean).join(' ');
    const note = record.error ? `FAILED: ${record.error}` : record.disturbed ? '(Mac in use)' : '';
    console.log(`${label}, round ${run.round}, ${record.seconds} s ${note}`);
    if (failures >= 3) {
      console.log('Stopping after three failures.');
      break;
    }
  }
  server.close();
  jsServer?.close();
  console.log(left ? `${left} runs left. Run the same command to continue.` : 'All done.');
  process.exitCode = failures ? 1 : 0;
}

main().catch((error) => {
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
});
