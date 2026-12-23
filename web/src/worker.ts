import { simd } from 'wasm-feature-detect';
import { drain, WasmStftBackend, type Core, type StftBackend } from './backend';
import type { Layout, LoadRequest, WasmBuild, WorkerRequest, WorkerResponse } from './protocol';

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
          ? await import('./wasm/simd/spectrogram_core.js')
          : await import('./wasm/scalar/spectrogram_core.js');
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

async function openBackend(
  core: Core,
  build: WasmBuild,
  requested: LoadRequest['backend'],
): Promise<StftBackend> {
  // Compared here so that a build without the flag drops the import and all WebGPU code.
  if (import.meta.env.VITE_ENABLE_WEBGPU === 'true') {
    if (requested === 'webgpu') {
      const { WebGpuStftBackend } = await import('./webgpu');
      const backend = new WebGpuStftBackend(core, build, { drain, WasmStftBackend });
      try {
        await backend.init();
        return backend;
      } catch (error) {
        backend.dispose();
        console.info('spectrolite: using wasm.', error);
      }
    }
  }
  const backend = new WasmStftBackend(core, build);
  await backend.init();
  return backend;
}

async function load({ id, file, build: requested, backend: wanted }: LoadRequest): Promise<void> {
  const began = performance.now();
  const build = requested === 'auto' ? ((await simd()) ? 'simd' : 'scalar') : requested;
  const core = await loadCore(build);
  if (id !== currentId) return;

  const decoder = new core.Decoder();
  let backend: StftBackend | undefined;
  let samples = 0;
  let decodeMs = 0;
  let stftMs = 0;
  let firstBlockMs = 0;
  let opened = false;
  try {
    backend = await openBackend(core, build, wanted);
    if (id !== currentId) return;

    let offset = 0;
    let last = false;
    while (!last) {
      const bytes = new Uint8Array(await file.slice(offset, offset + SLICE_BYTES).arrayBuffer());
      if (id !== currentId) return;
      offset += bytes.length;
      last = offset >= file.size || bytes.length === 0;

      const t0 = performance.now();
      decoder.decode(bytes);
      if (last) decoder.finish();
      const pcm = decoder.take_samples();
      decodeMs += performance.now() - t0;
      samples += pcm.length;

      if (!opened && decoder.sample_rate > 0) {
        opened = true;
        post({ type: 'opened', id, sampleRate: decoder.sample_rate, layout: readLayout(core) });
      }
      const t1 = performance.now();
      let blocks = await backend.process(pcm);
      if (last) blocks = await backend.finish();
      stftMs += performance.now() - t1;
      if (id !== currentId) return;
      if (import.meta.env.VITE_ENABLE_WEBGPU === 'true') {
        post({ type: 'backend', id, name: backend.name });
      }
      for (const block of blocks) {
        post({ type: 'block', id, ...block }, [block.data.buffer]);
        unacked += 1;
        firstBlockMs ||= performance.now() - began;
      }
      post({
        type: 'progress',
        id,
        bytesRead: offset,
        totalBytes: file.size,
        decodedSamples: samples,
        estimatedSamples: Math.max(
          samples,
          decoder.total_samples || (samples * file.size) / Math.max(offset, 1),
        ),
      });
      while (unacked >= MAX_UNACKED && id === currentId) {
        await new Promise<void>((resolve) => (wake = resolve));
      }
      if (id !== currentId) return;
    }
    post({
      type: 'done',
      id,
      samples,
      timings: {
        build,
        ...(import.meta.env.VITE_ENABLE_WEBGPU === 'true' && { backend: backend.name }),
        minutes: samples / decoder.sample_rate / 60,
        decodeMs,
        stftMs,
        firstBlockMs,
        totalMs: performance.now() - began,
      },
    });
  } finally {
    backend?.dispose();
    decoder.free();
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
