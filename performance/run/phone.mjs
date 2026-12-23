// Measures spectrolite on an iPhone over Wi-Fi: node performance/run/phone.mjs [--trial]
//
//   --trial            a short check that everything works, saved apart from real results
//   --model "iPhone 15 Pro"  the name saved with the results
//   --port 8765
//
// It prints an address to open in Safari on the phone. The page there asks for one job at a time and
// sends back the result, which is saved at once. Running the same command again continues.
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { parseArgs } from 'node:util';
import { appVersion, jsVersion } from './conditions.mjs';
import { pathOf, sha256 } from './files.mjs';
import { IPHONE, TRIAL } from './paths.mjs';
import { readRuns } from './results.mjs';
import { serve } from './server.mjs';

const { values: options } = parseArgs({
  options: {
    trial: { type: 'boolean', default: false },
    model: { type: 'string', default: 'iPhone 15 Pro' },
    port: { type: 'string', default: '8765' },
  },
});
const { trial, model } = options;
const ROUNDS = trial ? 1 : 5;
const ATTEMPTS = 2;
const MAX_BODY = 4 * 1024 * 1024;
const MOTIONS = [
  { motion: 'pan', scale: 'linear' },
  { motion: 'pan', scale: 'log' },
  { motion: 'zoom', scale: 'linear' },
  { motion: 'zoom', scale: 'log' },
];
const LONG = trial ? ['10min'] : ['120min', '180min', '240min', '360min'];

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * One job is one page load. `parts` are the results it should give. Playback comes first, because
 * the phone only lets a page play audio after a tap. The longest files come last, because they can
 * crash the page.
 */
function plan() {
  const main = trial ? '1min' : '60min';
  const rounds = Array.from({ length: ROUNDS }, (_, i) => i + 1);
  const jobs = [
    {
      test: 'smoothness', file: main, build: 'simd',
      parts: rounds.map((round) => ({ round, motion: 'playback', scale: 'linear' })),
    },
  ];
  for (const round of rounds) {
    const speed = [...new Set([trial ? main : '10min', main])].flatMap((file) =>
      ['simd', 'scalar'].map((build) => ({ test: 'speed', file, build, parts: [{ round }] })),
    );
    // Both Wasm builds run again next to the JavaScript one, so that all three meet the same conditions.
    const js = [...new Set([trial ? main : '10min', main])].flatMap((file) =>
      ['simd', 'scalar', 'js'].map((build) => ({ test: 'js', file, build, parts: [{ round }] })),
    );
    jobs.push(
      ...shuffle([
        ...speed,
        ...js,
        {
          test: 'smoothness', file: main, build: 'simd',
          parts: shuffle(MOTIONS.map((part) => ({ round, ...part }))),
        },
        {
          // One minute would load too quickly to record any movement.
          test: 'smoothness', file: trial ? '10min' : main, build: 'simd',
          parts: [{ round, motion: 'loading', scale: 'linear' }],
        },
      ]),
    );
  }
  for (const file of LONG) jobs.push({ test: 'length', file, build: 'simd', parts: [{ round: 1 }] });
  return jobs;
}

const partKey = ({ file, build }, { round, motion, scale }) =>
  JSON.stringify([round, file, build, motion, scale]);
const nameOf = ({ test, file, build, parts }) =>
  [test, file, test === 'speed' || test === 'js' ? build : '', [...new Set(parts.map((p) => p.motion))].join(' '),
    parts.length === 1 && test !== 'length' ? `round ${parts[0].round}` : ''].filter(Boolean).join(' ');

/** Runs in spectrolite's worker. Lets the longest files be read from the Mac piece by piece. */
const WORKER = `addEventListener('message', ({ data }) => {
  const [kind, name, size] = data.type === 'load' ? data.file.name.split('|') : [];
  if (kind !== 'remote') return;
  Object.defineProperty(data.file, 'size', { value: Number(size) });
  Object.defineProperty(data.file, 'slice', { value: (from, to) => ({
    async arrayBuffer() {
      const range = 'bytes=' + from + '-' + (Math.min(to, size) - 1);
      const response = await fetch('/files/' + name, { headers: { range } });
      if (response.status !== 206) throw new Error('the Mac did not send the file');
      return response.arrayBuffer();
    },
  }) });
});`;

/** The address on the local network. Wi-Fi is en0 on a MacBook. */
function localAddress() {
  const found = Object.entries(networkInterfaces())
    .filter(([name]) => name.startsWith('en'))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .flatMap(([, addresses]) => addresses)
    .find(({ family, internal, address }) => family === 'IPv4' && !internal && !address.startsWith('169.254.'));
  if (!found) throw new Error('this Mac is not on Wi-Fi');
  return found.address;
}

/**
 * From iOS 27, Safari runs plain http pages without its compiler, which makes spectrolite about 50 times
 * slower than on its real https site. So this makes a certificate for the Mac's address. Safari warns
 * about it once, because nobody has vouched for it. It is kept, so that continuing needs no new one.
 */
function certificate(host) {
  const folder = `${TRIAL}/tls`;
  const [key, cert] = [`${folder}/${host}.key`, `${folder}/${host}.crt`];
  mkdirSync(folder, { recursive: true });
  const DAYS = 30;
  if (!existsSync(cert) || Date.now() - statSync(cert).mtimeMs > (DAYS - 1) * 86_400_000) {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', String(DAYS),
      '-subj', '/CN=spectrolite performance test', '-addext', `subjectAltName=IP:${host}`,
      '-addext', 'extendedKeyUsage=serverAuth', '-keyout', key, '-out', cert,
    ], { stdio: 'ignore' });
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

async function readJson(request) {
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (text.length > MAX_BODY) throw new Error('too long');
  }
  return JSON.parse(text);
}

async function main() {
  const app = appVersion();
  if (app.modified && !trial) throw new Error('commit or undo changes to the app before measuring');
  const js = jsVersion();
  let queue = plan();
  const names = [...new Set(queue.map(({ file }) => file))];
  const missing = names.filter((name) => !existsSync(pathOf(name)));
  if (missing.length) {
    throw new Error(`make the test files first: node performance/run/files.mjs ${missing.join(' ')}`);
  }
  const hashes = Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await sha256(pathOf(name))])),
  );

  const folder = trial ? `${TRIAL}/iphone` : IPHONE;
  mkdirSync(folder, { recursive: true });
  const outputOf = (test) => `${folder}/${test}.jsonl`;
  if (!trial) {
    const saved = (test) =>
      (existsSync(outputOf(test)) ? readRuns(folder, test) : []).filter(
        (run) => run.app.build === app.build && run.fileHash === hashes[run.file] && run.machine.model === model &&
          (test !== 'js' || run.js === js),
      );
    const failed = saved('length').filter((run) => run.error);
    const done = new Map(
      ['speed', 'js', 'smoothness', 'length'].map((test) => [
        test, new Set(saved(test).filter((run) => !run.error).map((run) => partKey(run, run))),
      ]),
    );
    for (const job of queue) job.parts = job.parts.filter((part) => !done.get(job.test).has(partKey(job, part)));
    // A length that already failed as often as allowed isn't tried again, and nor is anything longer.
    const limit = LONG.findIndex((file) => failed.filter((run) => run.file === file).length >= ATTEMPTS);
    queue = queue.filter(
      ({ test, file, parts }) =>
        parts.length && !(test === 'length' && limit >= 0 && LONG.indexOf(file) >= limit),
    );
  }
  if (!queue.length) {
    console.log('Everything is measured. See the tables: node performance/run/summary.mjs --iphone');
    return;
  }
  const total = queue.length;
  let owner;
  let active;
  let failures = 0;

  const save = (job, part, values) => {
    const { environment, ...rest } = values;
    const record = {
      test: job.test, browser: 'safari', file: job.file, build: job.build, ...part,
      fileHash: hashes[job.file],
      // Safari's version follows iOS, whose own number in this text is frozen.
      version: environment?.userAgent.match(/Version\/([\d.]+)/)?.[1],
      at: new Date().toISOString(), environment, ...rest, machine: { model }, app, trial,
      ...(job.test === 'js' ? { js } : {}),
    };
    appendFileSync(outputOf(job.test), `${JSON.stringify(record)}\n`);
  };

  /** Ends the active job without a full set of results. */
  function fail(reason) {
    const job = active;
    active = undefined;
    job.tries = (job.tries ?? 0) + 1;
    save(job, job.parts[0], { environment: job.environment, error: reason, attempt: job.tries });
    console.log(`${nameOf(job)}: FAILED, ${reason}`);
    if (job.tries < ATTEMPTS) return;
    if (job.test === 'length') {
      const at = LONG.indexOf(job.file);
      queue = queue.filter(({ test, file }) => test !== 'length' || LONG.indexOf(file) < at);
      console.log(`${job.file} is too long for this phone, so nothing longer is tried.`);
    } else {
      failures += 1;
      queue = queue.filter((other) => other !== job);
    }
  }

  const progress = () => ({ number: total - queue.length + 1, total });
  function answer() {
    if (!queue.length) {
      console.log(
        failures ? `Finished, but ${failures} jobs failed. Run the same command to try them again.` : 'All done.',
      );
      setTimeout(finish, 1000);
      return { done: true };
    }
    return { build: queue[0].build };
  }

  const actions = {
    /** Someone tapped the button. The phone or tab they used takes over. */
    start({ client }) {
      if (owner !== client) active = undefined;
      owner = client;
      return {};
    },
    /** A page has opened and wants work. */
    next({ client, build, environment }) {
      if (client !== owner) return { start: true, ...progress() };
      if (active?.began) fail('the page crashed or was reloaded');
      active = undefined;
      const [job] = queue;
      if (!job || job.build !== build) return answer();
      active = Object.assign(job, { id: randomUUID(), began: false, environment });
      const { id, test, file, parts } = job;
      return {
        ...progress(),
        job: { id, test, file, parts, size: statSync(pathOf(file)).size, motionMs: trial ? 1500 : 8000 },
      };
    },
    /** The file has arrived and the measured work starts, so a page that vanishes now has crashed. */
    begin() {
      active.began = true;
      return {};
    },
    result({ results, error, interrupted }) {
      if (interrupted) {
        console.log(`${nameOf(active)}: interrupted, so it will be repeated`);
        active = undefined;
      } else if (error) fail(String(error).slice(0, 300));
      else {
        const job = active;
        if (!Array.isArray(results) || results.length !== job.parts.length) throw new Error('bad result');
        if (Boolean(job.swapped) !== (job.build === 'js')) throw new Error('the wrong version ran');
        results.forEach((result, i) => save(job, job.parts[i], { environment: job.environment, result }));
        console.log(`${progress().number} of ${total}: ${nameOf(job)}`);
        queue.shift();
        active = undefined;
      }
      return answer();
    },
  };

  async function handle(request, response, pathname) {
    if (pathname === '/js/core.js' && queue.length) queue[0].swapped = true;
    if (pathname === '/') {
      response.writeHead(302, { location: '/spectrolite/?wasm=simd' }).end();
      return true;
    }
    const file = pathname.match(/^\/files\/([\w-]+)$/)?.[1];
    if (names.includes(file)) {
      const { size } = statSync(pathOf(file));
      const range = request.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
      const [start, end] = range ? [Number(range[1]), Math.min(Number(range[2]), size - 1)] : [0, size - 1];
      response.writeHead(range ? 206 : 200, {
        'content-type': 'audio/mpeg',
        'content-length': end - start + 1,
        'cache-control': 'no-store',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
      });
      const stream = createReadStream(pathOf(file), { start, end });
      stream.on('error', () => response.destroy());
      response.on('close', () => stream.destroy());
      stream.pipe(response);
      return true;
    }
    const action = pathname.match(/^\/phone\/(start|next|begin|result)$/)?.[1];
    if (!action || request.method !== 'POST') return false;
    const body = await readJson(request);
    // Only the page that holds the job can report on it.
    const allowed = action === 'start' || action === 'next' || (active && body.id === active.id);
    response.writeHead(allowed ? 200 : 409, { 'content-type': 'application/json' });
    response.end(JSON.stringify(allowed ? actions[action](body) : {}));
    return true;
  }

  // Keeps the Mac awake until this script ends. The Mac's screen can turn off.
  spawn('caffeinate', ['-is', '-w', String(process.pid)], { stdio: 'ignore' }).unref();
  const host = localAddress();
  const server = await serve({
    host, tls: certificate(host), port: Number(options.port), scripts: ['probe.js', 'phone.js'], worker: WORKER, handle,
    // The page is reloaded for every job, so the first job in the queue is the one that it loads for.
    js: () => queue[0]?.build === 'js',
  });
  function finish() {
    server.close();
    process.exitCode = failures ? 1 : 0;
  }
  process.on('SIGINT', () => {
    console.log(`\nStopped with ${queue.length} jobs left. Run the same command to continue.`);
    server.close();
    process.exit();
  });
  console.log(`${total} jobs to do. On the phone, open this address in Safari:\n\n  ${server.url.replace('spectrolite/', '')}\n`);
  console.log('Safari will warn that the connection is not private. Tap Show Details, then visit this website.\n');
}

main().catch((error) => {
  console.error(`error: ${error.code === 'EADDRINUSE' ? 'that port is in use, so choose another with --port' : error.message}`);
  process.exitCode = 1;
});
