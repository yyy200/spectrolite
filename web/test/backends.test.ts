import { beforeAll, describe, expect, test } from 'vitest';
import { drain, WasmStftBackend, type StftBackend, type TileBlock } from '../src/backend';
import { WebGpuStftBackend } from '../src/webgpu';
import * as core from '../src/wasm/simd/spectrogram_core.js';
import mp3Url from './fixtures/music-30s.mp3?url';

const RATE = 44_100;
/** 2 steps of 90 / 255 dB are 0.7 dB, and 3 would be just over 1 dB. */
const MAX_STEPS = 2;

const hasGpu = Boolean(await navigator.gpu?.requestAdapter());

/** The device in use, which the tests need to break it. */
let device: GPUDevice | undefined;
if (hasGpu) {
  const { requestDevice } = GPUAdapter.prototype;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    return (device = await requestDevice.apply(this, args));
  };
}

beforeAll(async () => {
  await core.default();
});

function sine(): Float32Array {
  return Float32Array.from({ length: 10 * RATE }, (_, n) =>
    0.5 * Math.sin((2 * Math.PI * 1000 * n) / RATE),
  );
}

/** Rises from 20 Hz to 20 kHz in 20 seconds. */
function chirp(): Float32Array {
  const seconds = 20;
  const slope = (20_000 - 20) / seconds;
  return Float32Array.from({ length: seconds * RATE }, (_, n) => {
    const t = n / RATE;
    return 0.8 * Math.sin(2 * Math.PI * (20 * t + (slope * t * t) / 2));
  });
}

async function mp3(): Promise<Float32Array> {
  const decoder = new core.Decoder();
  decoder.decode(new Uint8Array(await (await fetch(mp3Url)).arrayBuffer()));
  decoder.finish();
  const samples = decoder.take_samples();
  decoder.free();
  expect(samples.length).toBe(30 * RATE);
  return samples;
}

type Analysis = { blocks: TileBlock[]; name: string };

/** `between` runs before each slice. */
async function analyse(
  backend: StftBackend,
  pcm: Float32Array,
  { slice = 400_000, between }: { slice?: number; between?: (index: number) => void } = {},
): Promise<Analysis> {
  const blocks: TileBlock[] = [];
  await backend.init();
  try {
    for (let start = 0; start < pcm.length; start += slice) {
      between?.(start / slice);
      blocks.push(...(await backend.process(pcm.subarray(start, start + slice))));
    }
    blocks.push(...(await backend.finish()));
    return { blocks, name: backend.name };
  } finally {
    backend.dispose();
  }
}

const wasm = () => new WasmStftBackend(core, 'simd');
const gpu = () => new WebGpuStftBackend(core, 'simd', { drain, WasmStftBackend });

/** Checks every value of every column at every level. */
function expectSame(actual: Analysis, expected: Analysis): void {
  const spans = ({ blocks }: Analysis) => blocks.map(({ level, start, width }) => [level, start, width]);
  expect(spans(actual)).toEqual(spans(expected));
  const steps: number[] = [];
  actual.blocks.forEach(({ data }, i) => {
    const other = expected.blocks[i]!.data;
    expect(data.length).toBe(other.length);
    data.forEach((value, k) => {
      const step = Math.abs(value - other[k]!);
      steps[step] = (steps[step] ?? 0) + 1;
    });
  });
  console.info('values by steps of difference:', JSON.stringify(steps));
  expect(steps.length - 1).toBeLessThanOrEqual(MAX_STEPS);
}

describe.skipIf(!hasGpu)('WebGPU matches wasm', () => {
  test.for([
    ['a 1 kHz sine', sine],
    ['a chirp', chirp],
    ['an MP3', mp3],
  ] as const)('for %s', async ([, make]) => {
    const pcm = await make();
    const result = await analyse(gpu(), pcm);
    expect(result.name).toBe('WebGPU');
    expectSame(result, await analyse(wasm(), pcm));
  });

  test('for any length and slice size', async () => {
    const pcm = chirp();
    for (const length of [0, 1, 512, 513, 2048, 132_608, 140_001]) {
      const part = pcm.subarray(0, length);
      expectSame(await analyse(gpu(), part), await analyse(wasm(), part));
    }
    const part = pcm.subarray(0, 20_001);
    expectSame(await analyse(gpu(), part, { slice: 1151 }), await analyse(wasm(), part, { slice: 1151 }));
  });
});

describe.skipIf(!hasGpu)('when the device is lost', () => {
  test.for([
    ['between slices', () => device!.destroy()],
    // Runs at the first pause in `process`, when several batches have been submitted.
    ['during a slice', () => queueMicrotask(() => device!.destroy())],
  ] as const)('%s, wasm does the rest of the file', async ([, lose]) => {
    const pcm = await mp3();
    const names: string[] = [];
    const backend = gpu();
    const result = await analyse(backend, pcm, {
      between(index) {
        names.push(backend.name);
        if (index === 2) lose();
      },
    });
    expect(names).toEqual(['WebGPU', 'WebGPU', 'WebGPU', 'wasm SIMD']);
    expectSame(result, await analyse(wasm(), pcm));
    // The next file gets a new device.
    expect((await analyse(gpu(), pcm)).name).toBe('WebGPU');
  });
});
