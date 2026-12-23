import type { BackendName, WasmBuild } from './protocol';

export type Core = typeof import('./wasm/simd/spectrogram_core.js');

/** Finished columns for part of one tile. See `BlockMessage` for the format. */
export interface TileBlock {
  level: number;
  start: number;
  width: number;
  data: Uint8Array<ArrayBuffer>;
}

/** Turns the samples of one file into tiles. */
export interface StftBackend {
  /** What is doing the work now. It can change if the backend has to fall back. */
  readonly name: BackendName;
  init(): Promise<void>;
  /** Takes the next mono samples. Tiles that aren't used up are returned by the next call too. */
  process(pcm: Float32Array): Promise<Iterable<TileBlock>>;
  /** Covers the end of the file, where the last windows are only partly filled. */
  finish(): Promise<Iterable<TileBlock>>;
  dispose(): void;
}

/** Takes blocks out of a wasm object one at a time, so that few exist at once. */
export function* drain(source: InstanceType<Core['Analyzer' | 'Tiles']>): Iterable<TileBlock> {
  for (let block = source.next_block(); block; block = source.next_block()) {
    const { level, start, width } = block;
    yield { level, start, width, data: block.into_data() as Uint8Array<ArrayBuffer> };
  }
}

export class WasmStftBackend implements StftBackend {
  readonly name: BackendName;

  /** `analyzer` can be one that carries on from another backend. */
  constructor(
    core: Core,
    build: WasmBuild,
    private readonly analyzer = new core.Analyzer(),
  ) {
    this.name = build === 'simd' ? 'wasm SIMD' : 'wasm';
  }

  async init(): Promise<void> {}

  async process(pcm: Float32Array): Promise<Iterable<TileBlock>> {
    this.analyzer.analyze(pcm);
    return drain(this.analyzer);
  }

  async finish(): Promise<Iterable<TileBlock>> {
    this.analyzer.finish();
    return drain(this.analyzer);
  }

  dispose(): void {
    this.analyzer.free();
  }
}

/** The parts of this file that the WebGPU backend uses. */
export interface WasmStft {
  drain: typeof drain;
  WasmStftBackend: typeof WasmStftBackend;
}
