// Decodes a whole file in different ways, in a worker like the app's, and reports the times.
import { findFrames, split } from './frames.js';

const SLICE = 1024 * 1024;

/** Collects samples if they will be compared. Timed runs only count them, to save memory. */
let keep = false;
const collect = (part) => (keep ? part : { length: part.length });
const cores = {};
async function load(name) {
  if (!cores[name]) {
    cores[name] = await import(`/wasm/${name}/core.js`);
    await cores[name].default();
  }
  return cores[name];
}

function serial(core, bytes) {
  const decoder = new core.Decoder();
  const out = [];
  for (let i = 0; i < bytes.length; i += SLICE) {
    decoder.decode(bytes.subarray(i, i + SLICE));
    if (i + SLICE >= bytes.length) decoder.finish();
    out.push(collect(decoder.take_samples()));
  }
  decoder.free();
  return out;
}

const pools = {};
async function pool(name, size) {
  const key = `${name}-${size}`;
  pools[key] ??= Promise.all(
    Array.from({ length: size }, async () => {
      const worker = new Worker('./pool-worker.js', { type: 'module' });
      await new Promise((resolve, reject) => {
        worker.onmessage = resolve;
        worker.onerror = reject;
        worker.postMessage({ module: `/wasm/${name}/core.js` });
      });
      return worker;
    }),
  );
  return pools[key];
}

async function parallel(workers, bytes) {
  const { offsets, samples } = findFrames(bytes);
  const parts = split(offsets, 1024);
  const out = new Array(parts.length);
  let next = 0;
  await Promise.all(
    workers.map(async (worker) => {
      while (next < parts.length) {
        const index = next++;
        const { from, to, warmUp } = parts[index];
        const part = bytes.slice(from, to).buffer;
        const { data } = await new Promise((resolve, reject) => {
          worker.onmessage = resolve;
          worker.onerror = reject;
          worker.postMessage({ index, bytes: part, drop: warmUp * samples }, [part]);
        });
        out[index] = collect(data.samples);
      }
    }),
  );
  return out;
}

/** The browser's own decoder, one chunk for each frame, mixed to mono here. */
async function webCodecs(bytes) {
  const { offsets, rate, channels, samples } = findFrames(bytes);
  const config = { codec: 'mp3', sampleRate: rate, numberOfChannels: channels };
  if (!(await AudioDecoder.isConfigSupported(config)).supported) throw new Error('no mp3');
  const out = [];
  let failed;
  const plane = new Float32Array(1 << 16);
  const decoder = new AudioDecoder({
    output(audio) {
      const n = audio.numberOfFrames;
      const mono = new Float32Array(n);
      audio.copyTo(mono, { planeIndex: 0, format: 'f32-planar' });
      if (audio.numberOfChannels > 1) {
        const right = plane.subarray(0, n);
        audio.copyTo(right, { planeIndex: 1, format: 'f32-planar' });
        for (let i = 0; i < n; i += 1) mono[i] = (mono[i] + right[i]) * 0.5;
      }
      audio.close();
      out.push(collect(mono));
    },
    error: (error) => (failed = error),
  });
  decoder.configure(config);
  for (let i = 0; i + 1 < offsets.length && !failed; i += 1) {
    decoder.decode(
      new EncodedAudioChunk({
        type: 'key',
        timestamp: Math.round((i * samples * 1e6) / rate),
        data: bytes.subarray(offsets[i], offsets[i + 1]),
      }),
    );
    if (decoder.decodeQueueSize > 500) {
      await new Promise((resolve) => decoder.addEventListener('dequeue', resolve, { once: true }));
    }
  }
  await decoder.flush();
  if (failed) throw failed;
  decoder.close();
  return out;
}

async function prepare(method) {
  const [kind, name, size] = method.split(':');
  if (kind === 'serial') {
    const core = await load(name);
    return (bytes) => serial(core, bytes);
  }
  if (kind === 'pool') {
    const workers = await pool(name, Number(size));
    return (bytes) => parallel(workers, bytes);
  }
  return webCodecs;
}

function join(parts) {
  const all = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** Largest difference from the reference, once `skip` samples of encoder delay are dropped. */
function compare(actual, expected) {
  let best = { worst: Infinity };
  for (const skip of [0, 576, 1105, 1152, 528, 529, 1681, 2257]) {
    let worst = 0;
    const n = Math.min(expected.length, actual.length - skip);
    for (let i = 0; i < n; i += 1) worst = Math.max(worst, Math.abs(actual[i + skip] - expected[i]));
    if (worst < best.worst) best = { worst, skip, compared: n };
  }
  return best;
}

onmessage = async ({ data: { file, methods, rounds, check } }) => {
  const bytes = new Uint8Array(await (await fetch(file)).arrayBuffer());
  const { offsets, rate, samples } = findFrames(bytes);
  const minutes = ((offsets.length - 1) * samples) / rate / 60;
  const results = {};
  const run = {};
  for (const method of methods) {
    try {
      run[method] = await prepare(method);
      results[method] = { ms: [] };
      keep = Boolean(check);
      const began = performance.now();
      const out = await run[method](bytes);
      // The first run includes the browser compiling the wasm, as in the app.
      results[method].firstMs = (performance.now() - began) / minutes;
      results[method].samples = out.reduce((n, part) => n + part.length, 0);
      if (check) {
        results[method].check = compare(join(out), join(serial(await load('base'), bytes)));
      }
      keep = false;
    } catch (error) {
      results[method] = { error: String(error) };
      delete run[method];
    }
  }
  for (let round = 0; round < rounds; round += 1) {
    for (const method of Object.keys(run).sort(() => Math.random() - 0.5)) {
      const began = performance.now();
      await run[method](bytes);
      results[method].ms.push((performance.now() - began) / minutes);
    }
  }
  postMessage({ file, minutes, results });
};

onerror = (error) => postMessage({ error: String(error.message ?? error) });
onunhandledrejection = (event) => postMessage({ error: String(event.reason) });
