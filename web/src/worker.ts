import { simd } from 'wasm-feature-detect';
import type { Layout, LoadRequest, WasmBuild, WorkerRequest, WorkerResponse } from './protocol';

type Core = typeof import('./wasm/simd/sonogram_core.js');

const SLICE_BYTES = 1024 * 1024;
/** Blocks sent but not yet used by the main thread. A slice yields at least one per level. */
const MAX_UNACKED = 24;

let currentId = -1;
let unacked = 0;
let wake: (() => void) | undefined;

function post(message: WorkerResponse, transfer: Transferable[] = []): void {
  postMessage(message, { transfer });
}

const cores = new Map<WasmBuild, Promise<Core>>();

function loadCore(build: WasmBuild): Promise<Core> {
  let core = cores.get(build);
  if (!core) {
    core = (async () => {
      const module: Core =
        build === 'simd'
          ? await import('./wasm/simd/sonogram_core.js')
          : await import('./wasm/scalar/sonogram_core.js');
      await module.default();
      return module;
    })();
    cores.set(build, core);
    // A failed download can be retried with the next file.
    core.catch(() => cores.delete(build));
  }
  return core;
}

function readLayout(core: Core): Layout {
  const raw = core.layout();
  const layout: Layout = {
    hop: raw.hop,
    bins: raw.bins,
    rangeDb: raw.range_db,
    tileWidth: raw.tile_width,
    levels: raw.levels,
    levelFactor: raw.level_factor,
  };
  raw.free();
  return layout;
}

async function load({ id, file, build: requested }: LoadRequest): Promise<void> {
  const began = performance.now();
  const build = requested === 'auto' ? ((await simd()) ? 'simd' : 'scalar') : requested;
  const core = await loadCore(build);
  if (id !== currentId) return;

  const analyzer = new core.Analyzer();
  let decodeMs = 0;
  let stftMs = 0;
  let firstBlockMs = 0;
  let opened = false;
  try {
    let offset = 0;
    let last = false;
    while (!last) {
      const bytes = new Uint8Array(await file.slice(offset, offset + SLICE_BYTES).arrayBuffer());
      if (id !== currentId) return;
      offset += bytes.length;
      last = offset >= file.size || bytes.length === 0;

      const t0 = performance.now();
      analyzer.decode(bytes);
      if (last) analyzer.finish();
      const t1 = performance.now();
      analyzer.analyze();
      const t2 = performance.now();
      decodeMs += t1 - t0;
      stftMs += t2 - t1;

      if (!opened && analyzer.sample_rate > 0) {
        opened = true;
        post({ type: 'opened', id, sampleRate: analyzer.sample_rate, layout: readLayout(core) });
      }
      for (let block = analyzer.next_block(); block; block = analyzer.next_block()) {
        const { level, start, width } = block;
        const data = block.into_data() as Uint8Array<ArrayBuffer>;
        post({ type: 'block', id, level, start, width, data }, [data.buffer]);
        unacked += 1;
        firstBlockMs ||= performance.now() - began;
      }
      const decodedSamples = analyzer.decoded_samples;
      post({
        type: 'progress',
        id,
        bytesRead: offset,
        totalBytes: file.size,
        decodedSamples,
        estimatedSamples: Math.max(
          decodedSamples,
          analyzer.total_samples || (decodedSamples * file.size) / Math.max(offset, 1),
        ),
      });
      while (unacked >= MAX_UNACKED && id === currentId) {
        await new Promise<void>((resolve) => (wake = resolve));
      }
      if (id !== currentId) return;
    }
    const samples = analyzer.decoded_samples;
    post({
      type: 'done',
      id,
      samples,
      timings: {
        build,
        minutes: samples / analyzer.sample_rate / 60,
        decodeMs,
        stftMs,
        firstBlockMs,
        totalMs: performance.now() - began,
      },
    });
  } finally {
    analyzer.free();
  }
}

addEventListener('message', ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === 'load') {
    currentId = data.id;
    unacked = 0;
    wake?.();
    load(data).catch((error: unknown) => {
      if (data.id !== currentId) return;
      // After a wasm trap the module's memory can't be trusted.
      if (error instanceof WebAssembly.RuntimeError) cores.clear();
      const message = error instanceof Error ? error.message : String(error);
      post({ type: 'error', id: data.id, message });
    });
  } else if (data.id === currentId) {
    unacked -= 1;
    wake?.();
  }
});
