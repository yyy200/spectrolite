// Compares the JavaScript version's output with the Wasm version's, byte by byte:
// node performance/js/check.mjs [file ...]
import { readFileSync } from 'node:fs';
import { pathOf } from '../run/files.mjs';
import { ROOT } from '../run/paths.mjs';
import * as js from './core.js';
import * as wasm from '../../web/src/wasm/simd/spectrogram_core.js';

const SLICE_BYTES = 1024 * 1024;
const names = process.argv.length > 2 ? process.argv.slice(2) : ['1min', '10min', '10min-48khz', '10min-mono', '10min-vbr'];
const read = (path) => readFileSync(`${ROOT}${path}`);
await js.default({ module_or_path: read('performance/js/wasm/decoder_bg.wasm') });
await wasm.default({ module_or_path: read('web/src/wasm/simd/spectrogram_core_bg.wasm') });

function run({ Decoder, Analyzer }, bytes) {
  const decoder = new Decoder();
  const analyzer = new Analyzer();
  const blocks = [];
  let decoded = 0;
  let [decodeMs, stftMs, tilesMs] = [0, 0, 0];
  for (let from = 0; from < bytes.length; from += SLICE_BYTES) {
    const slice = bytes.subarray(from, from + SLICE_BYTES);
    const t0 = performance.now();
    const last = from + SLICE_BYTES >= bytes.length;
    decoder.decode(slice);
    if (last) decoder.finish();
    const samples = decoder.take_samples();
    decoded += samples.length;
    const t1 = performance.now();
    analyzer.analyze(samples);
    if (last) analyzer.finish();
    const t2 = performance.now();
    for (let block = analyzer.next_block(); block; block = analyzer.next_block()) {
      const { level, start, width } = block;
      blocks.push({ level, start, width, data: block.into_data() });
    }
    decodeMs += t1 - t0;
    stftMs += t2 - t1;
    tilesMs += performance.now() - t2;
  }
  const minutes = decoded / decoder.sample_rate / 60;
  return { blocks, times: [decodeMs, stftMs, tilesMs].map((ms) => ms / minutes) };
}

let failed = false;
for (const name of names) {
  const bytes = readFileSync(pathOf(name));
  const [a, b] = [run(wasm, bytes), run(js, bytes)];
  let [values, different, worst] = [0, 0, 0];
  let same = a.blocks.length === b.blocks.length;
  for (let i = 0; same && i < a.blocks.length; i++) {
    const [x, y] = [a.blocks[i], b.blocks[i]];
    same = ['level', 'start', 'width'].every((key) => x[key] === y[key]) && x.data.length === y.data.length;
    for (let k = 0; k < x.data.length; k++) {
      const gap = Math.abs(x.data[k] - y.data[k]);
      if (gap) different += 1;
      if (gap > worst) worst = gap;
    }
    values += x.data.length;
  }
  const ok = same && worst <= 1;
  failed ||= !ok;
  const show = ({ times }) => times.map((ms) => ms.toFixed(1)).join(' / ');
  console.log(
    `${ok ? 'ok' : 'FAILED'} ${name}: ${values} values, ${((different / values) * 100).toFixed(4)}% differ, by at most ${worst} of 255\n` +
      `   ms per minute, decode / STFT / tiles: Wasm ${show(a)}, JavaScript ${show(b)}`,
  );
}
process.exitCode = failed ? 1 : 0;
