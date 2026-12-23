// Times ways to decode an MP3 in a browser. Run build.sh first.
// node performance/decoder/bench.mjs <chrome|safari> <check|time> <rounds> <file.mp3>...
import { createReadStream, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename } from 'node:path';
import { launch, versionOf } from '../run/browsers.mjs';
import { locked, state } from '../run/conditions.mjs';

const [browser, mode, rounds, ...files] = process.argv.slice(2);
const METHODS = ['serial:base', 'serial:new', 'pool:new:2', 'pool:new:4', 'pool:new:8', 'webcodecs'];
const here = new URL('.', import.meta.url).pathname;
const page = `<!doctype html><title>Decoder timings</title><p>Timing MP3 decoders, please leave this window open.</p>
<script>
window.__perf = true;
window.bench = (job) => new Promise((resolve, reject) => {
  const worker = new Worker('/bench-worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => { worker.terminate(); data.error ? reject(new Error(data.error)) : resolve(data); };
  worker.onerror = (event) => reject(new Error(event.message || 'worker failed'));
  worker.postMessage(job);
});
</script>`;
const types = { js: 'text/javascript', wasm: 'application/wasm' };
const server = createServer((request, response) => {
  const path = request.url.split('?')[0];
  const file = files.find((name) => path === `/files/${basename(name)}`);
  if (path === '/') return response.writeHead(200, { 'content-type': 'text/html' }).end(page);
  if (file) {
    response.writeHead(200, { 'cache-control': 'no-store' });
    return createReadStream(file).pipe(response);
  }
  if (!/^\/(wasm\/(base|new)\/)?[\w-]+\.(js|wasm)$/.test(path)) return response.writeHead(404).end();
  try {
    const body = readFileSync(here + path.slice(1));
    response.writeHead(200, { 'content-type': types[path.split('.').pop()] }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
if (locked()) throw new Error('unlock the Mac first');
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const before = state();
try {
  for (const file of files) {
    // A new browser for each file, so that the first run is a cold one.
    const tab = await launch(browser, `http://127.0.0.1:${server.address().port}/`);
    try {
      const job = {
        file: `/files/${basename(file)}`,
        methods: METHODS,
        rounds: mode === 'check' ? 0 : Number(rounds),
        check: mode === 'check',
      };
      const { minutes, results } = await tab.evaluate(`bench(${JSON.stringify(job)})`);
      console.log(`${browser} ${versionOf(browser)}, ${basename(file)}, ${minutes.toFixed(2)} min`);
      for (const [method, r] of Object.entries(results)) {
        const text = r.error
          ? r.error
          : r.check
            ? `${r.samples} samples, ${JSON.stringify(r.check)}`
            : `median ${median(r.ms).toFixed(2)} (${Math.min(...r.ms).toFixed(2)}-${Math.max(...r.ms).toFixed(2)}), first ${r.firstMs.toFixed(2)} ms/min`;
        console.log(`  ${method.padEnd(12)} ${text}`);
      }
    } finally {
      await tab.stop();
    }
  }
} finally {
  server.closeAllConnections();
  server.close();
}
console.log(JSON.stringify({ before, after: state() }));
