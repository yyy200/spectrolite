import type { Core, StftBackend, TileBlock, WasmStft } from './backend';
import type { BackendName, WasmBuild } from './protocol';
import shader from './stft.wgsl?raw';

/** Columns per dispatch. */
const BATCH = 256;
/** Batches that can be on the GPU at once, so that it doesn't wait for this thread. */
const SLOTS = 3;
/** Fixed in the shader. */
const FFT_SIZE = 2048;
/** Bytes between columns: 1025 bins, padded to a multiple of 4. */
const STRIDE = FFT_SIZE / 2 + 4;

interface Gpu {
  device: GPUDevice;
  pipeline: GPUComputePipeline;
  hann: GPUBuffer;
  roots: GPUBuffer;
  /** Rejects when the device is lost. */
  lost: Promise<never>;
}

/** The buffers for one batch. */
interface Slot {
  input: GPUBuffer;
  output: GPUBuffer;
  readback: GPUBuffer;
  bindings: GPUBindGroup;
}

/** Kept for the next file, unless the device is lost. */
let shared: Promise<Gpu> | undefined;

function openGpu(hop: number, rangeDb: number): Promise<Gpu> {
  if (!shared) {
    const opening = createGpu(hop, rangeDb);
    const forget = () => {
      if (shared === opening) shared = undefined;
    };
    opening.then(({ lost }) => lost.catch(forget), forget);
    shared = opening;
  }
  return shared;
}

async function createGpu(hop: number, rangeDb: number): Promise<Gpu> {
  if (!navigator.gpu) throw new Error('this browser has no WebGPU in workers');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('there is no WebGPU adapter');
  const device = await adapter.requestDevice();
  const lost = device.lost.then(({ reason, message }) => {
    throw new Error(`the WebGPU device was lost (${reason}): ${message}`);
  });
  lost.catch(() => {});
  // Results can't be trusted after an error, so treat it like a lost device.
  device.addEventListener('uncapturederror', ({ error }) => {
    console.error(`WebGPU error: ${error.message}`);
    device.destroy();
  });
  const module = device.createShaderModule({ code: shader });
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module, constants: { HOP: hop, RANGE_DB: rangeDb } },
  });
  const table = (values: number[]) => {
    const data = new Float32Array(values);
    const buffer = device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  };
  const angles = Array.from({ length: FFT_SIZE }, (_, n) => (2 * Math.PI * n) / FFT_SIZE);
  return {
    device,
    pipeline,
    hann: table(angles.map((angle) => (2 / FFT_SIZE) * (1 - Math.cos(angle)))),
    roots: table(angles.flatMap((angle) => [Math.cos(angle), -Math.sin(angle)])),
    lost,
  };
}

/** Runs the STFT on the GPU. If that fails, the wasm STFT does the rest of the file. */
export class WebGpuStftBackend implements StftBackend {
  private readonly hop: number;
  private readonly rangeDb: number;
  private readonly tiles;
  private gpu: Gpu | undefined;
  private slots: Slot[] = [];
  private fallback: StftBackend | undefined;
  /** Columns in `tiles`. */
  private columns = 0;
  private samples = 0;
  /** Samples from the start of the next column's window. Starts with half a window of silence. */
  private pending: Float32Array<ArrayBuffer> = new Float32Array(FFT_SIZE / 2);

  /**
   * `wasm` is passed in, not imported, because the worker's main file contains it. Safari runs that
   * file a second time if another file imports it, and then the worker does everything twice.
   */
  constructor(
    private readonly core: Core,
    private readonly build: WasmBuild,
    private readonly wasm: WasmStft,
  ) {
    const layout = core.layout();
    this.hop = layout.hop;
    this.rangeDb = layout.range_db;
    const { fft_size: fftSize } = layout;
    layout.free();
    if (fftSize !== FFT_SIZE) throw new Error(`the shader can't do a window of ${fftSize}`);
    this.tiles = new core.Tiles();
  }

  get name(): BackendName {
    return this.fallback?.name ?? 'WebGPU';
  }

  /** Fails if WebGPU can't be used. */
  async init(): Promise<void> {
    const gpu = await openGpu(this.hop, this.rangeDb);
    this.gpu = gpu;
    this.slots = Array.from({ length: SLOTS }, () => this.createSlot(gpu));
  }

  async process(pcm: Float32Array): Promise<Iterable<TileBlock>> {
    if (this.fallback) return this.fallback.process(pcm);
    const joined = new Float32Array(this.pending.length + pcm.length);
    joined.set(this.pending);
    joined.set(pcm, this.pending.length);
    this.pending = joined;
    this.samples += pcm.length;
    await this.run();
    // Read again, because `run` can have set it.
    return (this.fallback as StftBackend | undefined)?.process(new Float32Array()) ??
      this.wasm.drain(this.tiles);
  }

  async finish(): Promise<Iterable<TileBlock>> {
    if (!this.fallback && this.samples > 0) {
      const missing = Math.floor((this.samples - 1) / this.hop) + 1 - this.columns;
      if (missing > 0) {
        const { pending } = this;
        const needed = (missing - 1) * this.hop + FFT_SIZE;
        this.pending = new Float32Array(Math.max(pending.length, needed));
        this.pending.set(pending);
        await this.run();
      }
    }
    if (this.fallback) return this.fallback.finish();
    this.tiles.finish();
    return this.wasm.drain(this.tiles);
  }

  dispose(): void {
    for (const { input, output, readback } of this.slots) {
      for (const buffer of [input, output, readback]) buffer.destroy();
    }
    this.slots = [];
    if (this.fallback) this.fallback.dispose();
    else this.tiles.free();
  }

  private createSlot({ device, pipeline, hann, roots }: Gpu): Slot {
    const { STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
    const input = device.createBuffer({
      size: ((BATCH - 1) * this.hop + FFT_SIZE) * 4,
      usage: STORAGE | COPY_DST,
    });
    const output = device.createBuffer({ size: BATCH * STRIDE, usage: STORAGE | COPY_SRC });
    const readback = device.createBuffer({ size: BATCH * STRIDE, usage: MAP_READ | COPY_DST });
    const bindings = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [input, hann, roots, output].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    return { input, output, readback, bindings };
  }

  /** Turns every complete window in `pending` into columns in `tiles`. */
  private async run(): Promise<void> {
    const { pending, hop } = this;
    const total = Math.max(0, Math.floor((pending.length - FFT_SIZE) / hop) + 1);
    const before = this.columns;
    try {
      const running: { slot: Slot; count: number; mapped: Promise<unknown> }[] = [];
      let sent = 0;
      while (sent < total || running.length > 0) {
        if (sent < total && running.length < SLOTS) {
          const slot = this.slots[(sent / BATCH) % SLOTS]!;
          const count = Math.min(BATCH, total - sent);
          const mapped = this.submit(slot, sent, count);
          // The loop may stop before it gets to this one.
          mapped.catch(() => {});
          running.push({ slot, count, mapped });
          sent += count;
        } else {
          const { slot, count, mapped } = running.shift()!;
          await mapped;
          const bytes = slot.readback.getMappedRange(0, count * STRIDE);
          this.tiles.push(new Uint8Array(bytes), STRIDE);
          slot.readback.unmap();
          this.columns += count;
        }
      }
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error;
      console.warn('spectrolite: continuing with wasm, because WebGPU failed.', error);
      // The browser may report the loss later than this, and the next file needs a new device.
      shared = undefined;
      this.gpu!.device.destroy();
    }
    const done = this.columns - before;
    this.pending = pending.slice(done * hop);
    if (done < total) {
      const { core, build, columns, samples } = this;
      const analyzer = core.Analyzer.resume(this.tiles, columns, samples, this.pending);
      this.fallback = new this.wasm.WasmStftBackend(core, build, analyzer);
    }
  }

  private submit(slot: Slot, first: number, count: number): Promise<unknown> {
    const { device, pipeline, lost } = this.gpu!;
    const length = (count - 1) * this.hop + FFT_SIZE;
    device.queue.writeBuffer(slot.input, 0, this.pending, first * this.hop, length);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, slot.bindings);
    pass.dispatchWorkgroups(count);
    pass.end();
    encoder.copyBufferToBuffer(slot.output, 0, slot.readback, 0, count * STRIDE);
    device.queue.submit([encoder.finish()]);
    return Promise.race([slot.readback.mapAsync(GPUMapMode.READ, 0, count * STRIDE), lost]);
  }
}
