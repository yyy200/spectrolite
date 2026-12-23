// Times whole files in two builds of the app, in turns, and prints the medians.
// node performance/decoder/app.mjs <rounds> <old dist-gpu> <new dist-gpu> <results.jsonl>
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch, versionOf } from '../run/browsers.mjs';
import { locked, machine, state } from '../run/conditions.mjs';
import { pathOf } from '../run/files.mjs';
import { serve } from '../run/server.mjs';

const [rounds, before, after, output] = process.argv.slice(2);
const FILE = process.env.FILE ?? '60min';
const QUERIES = {
  wasm: '?backend=wasm&wasm=scalar',
  'wasm SIMD': '?backend=wasm&wasm=simd',
  WebGPU: '?backend=webgpu&wasm=simd',
};
spawn('caffeinate', ['-dis', '-w', String(process.pid)], { stdio: 'ignore' }).unref();
const servers = {
  before: await serve({ dist: resolve(before) }),
  after: await serve({ dist: resolve(after) }),
};
const cases = ['chrome', 'safari'].flatMap((browser) =>
  Object.keys(QUERIES).flatMap((backend) =>
    Object.keys(servers).map((version) => ({ browser, backend, version })),
  ),
);
const all = {};
let failures = 0;
try {
  for (let round = 1; round <= Number(rounds) && failures < 3; round++) {
    const queue = cases.map((run) => [Math.random(), run]).sort(([a], [b]) => a - b);
    for (const [, run] of queue) {
      if (locked()) throw new Error('the Mac is locked');
      const start = state();
      const page = await launch(run.browser, servers[run.version].url + QUERIES[run.backend]);
      let result;
      let error;
      try {
        await sleep(2000);
        await page.evaluate('__perf.newLoad()');
        await page.pick(pathOf(FILE));
        result = await page.evaluate('__perf.finished()');
        if (result.timings.backend !== run.backend) error = `${result.timings.backend} ran instead`;
      } catch (reason) {
        error = String(reason.message ?? reason);
      } finally {
        await page.stop();
      }
      if (error) failures += 1;
      const end = state();
      appendFileSync(output, `${JSON.stringify({ test: 'decoder', round, file: FILE, ...run, browserVersion: versionOf(run.browser), result, error, start, end, machine: machine() })}\n`);
      if (error) console.log(run, error);
      else (all[`${run.browser} ${run.backend} ${run.version}`] ??= []).push(result);
    }
  }
} finally {
  for (const server of Object.values(servers)) server.close();
}
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
for (const name of Object.keys(all).sort()) {
  const runs = all[name].map(({ timings }) => timings);
  const total = runs.map((t) => t.totalMs / 1000);
  console.log(
    name.padEnd(28),
    `total ${median(total).toFixed(2)} s (${Math.min(...total).toFixed(2)}-${Math.max(...total).toFixed(2)})`,
    `decode ${median(runs.map((t) => t.decodeMs / t.minutes)).toFixed(1)}`,
    `stft ${median(runs.map((t) => t.stftMs / t.minutes)).toFixed(1)} ms/min`,
    `${runs.length} runs`,
  );
}
