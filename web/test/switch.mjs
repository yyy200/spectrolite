// Checks the wasm and WebGPU switch in the built app: node web/test/switch.mjs [chrome|safari]
//
// The label could be wrong, so this counts the work the worker gives to the GPU, and the requests
// for the WebGPU code. Needs `npm run build:gpu` first. Safari opens a window.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { launch, versionOf } from '../../performance/run/browsers.mjs';
import { DIST_GPU } from '../../performance/run/paths.mjs';
import { serve } from '../../performance/run/server.mjs';

const browser = process.argv[2] ?? 'chrome';
const song = fileURLToPath(new URL('fixtures/music-30s.mp3', import.meta.url));

// Runs in the worker before spectrolite's code.
const countGpuWork = `{
  const channel = new BroadcastChannel('gpu-work');
  channel.postMessage('worker started');
  const { submit } = globalThis.GPUQueue?.prototype ?? {};
  if (submit) GPUQueue.prototype.submit = function (...args) {
    channel.postMessage(1);
    return submit.apply(this, args);
  };
}`;

let chunkRequests = 0;
const server = await serve({
  dist: DIST_GPU,
  worker: countGpuWork,
  handle(_request, _response, pathname) {
    if (/\/webgpu-[^/]*\.js$/.test(pathname)) chunkRequests += 1;
    return false;
  },
});

const page = await launch(browser, server.url, { headless: browser !== 'safari' });
try {
  await page.evaluate(`(() => {
    window.gpuWork = 0;
    window.restarts = 0;
    window.channel = new BroadcastChannel('gpu-work');
    channel.onmessage = ({ data }) => (data === 1 ? (gpuWork += 1) : (restarts += 1));
  })()`);
  const state = async () => ({
    ...(await page.evaluate(`(() => ({
      on: document.getElementById('webgpu').checked,
      label: document.getElementById('backend').textContent,
      time: document.getElementById('time').textContent,
      axis: document.getElementById('time-axis').innerText,
      gpuWork,
      restarts,
    }))()`)),
    chunkRequests,
  });
  /** Runs `action`, waits for the analysis it starts, and returns what happened. */
  const analysed = async (what, action) => {
    const before = await state();
    await page.evaluate('__perf.newLoad()');
    await action();
    const { timings } = await page.evaluate('__perf.finished()');
    // Messages from the worker's counter arrive separately from the app's own.
    await new Promise((resolve) => setTimeout(resolve, 200));
    const after = await state();
    const batches = after.gpuWork - before.gpuWork;
    console.log(
      `${what}: switch ${after.on ? 'on' : 'off'}, label "${after.label}", ` +
        `${batches} GPU batches, WebGPU code requested ${after.chunkRequests} times`,
    );
    // Safari did this when the WebGPU code imported the worker's main file.
    assert.equal(after.restarts, 0, 'the worker ran its code twice');
    return { ...after, batches, backend: timings.backend };
  };
  const expectWasm = (result) => {
    assert.equal(result.on, false);
    assert.match(result.backend, /^wasm/);
    assert.equal(result.label, `Used ${result.backend}`);
    assert.equal(result.batches, 0);
  };
  const expectWebGpu = (result) => {
    assert.equal(result.on, true);
    assert.equal(result.backend, 'WebGPU');
    assert.equal(result.label, 'Used WebGPU');
    // 30 seconds are 2584 columns, in batches of up to 256. The end of a slice can cut one short.
    assert.ok(result.batches >= 11 && result.batches <= 13, `${result.batches} batches`);
  };
  const toggle = () => page.click('#webgpu');

  console.log(`${browser} ${versionOf(browser)}`);
  const first = await analysed('Open a file', () => page.pick(song));
  expectWasm(first);
  assert.equal(first.chunkRequests, 0, 'the WebGPU code was loaded before it was needed');

  // Zoom in to see that switching keeps it.
  await page.evaluate(`(async () => {
    const plot = document.getElementById('plot');
    plot.focus();
    for (const key of ['+', '+', 'ArrowRight'])
      plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
  })()`);
  const zoomed = await state();
  assert.notEqual(zoomed.axis, first.axis);

  for (let round = 1; round <= 3; round++) {
    const on = await analysed('Switch on', toggle);
    expectWebGpu(on);
    const off = await analysed('Switch off', toggle);
    expectWasm(off);
    for (const { axis, time } of [on, off]) {
      assert.equal(axis, zoomed.axis, 'switching changed the zoom');
      assert.equal(time, zoomed.time, 'switching changed the length or the playback position');
    }
  }

  await analysed('Switch on, off and on without waiting', async () => {
    await page.evaluate(`(() => {
      for (let i = 0; i < 3; i++) document.getElementById('webgpu').click();
    })()`);
  }).then((result) => {
    assert.equal(result.on, true);
    assert.equal(result.backend, 'WebGPU');
  });
  expectWebGpu(await analysed('Open a file with the switch on', () => page.pick(song)));
  console.log('The switch works.');
} finally {
  await page.stop();
  server.close();
}
