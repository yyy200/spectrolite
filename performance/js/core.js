// Stands in for spectrolite's Wasm module, with the exports of core/src/lib.rs that the app uses without
// WebGPU. The MP3 decoder is still Wasm. The STFT and the zoom levels are JavaScript.
import { FACTOR, LEVELS, Pyramid, TILE_WIDTH } from './pyramid.js';
import { BINS, FFT_SIZE, HOP, RANGE_DB, Stft } from './stft.js';

export { default, Decoder } from './wasm/decoder.js';

export const layout = () => ({
  fft_size: FFT_SIZE,
  hop: HOP,
  bins: BINS,
  range_db: RANGE_DB,
  tile_width: TILE_WIDTH,
  levels: LEVELS,
  level_factor: FACTOR,
  free() {},
});

/** Leaves out `resume` and the class `Tiles`, which only the WebGPU version uses. */
export class Analyzer {
  constructor() {
    this.stft = new Stft();
    this.pyramid = new Pyramid();
  }

  analyze(samples) {
    this.pyramid.push(this.stft.push(samples));
  }

  finish() {
    this.pyramid.push(this.stft.finish());
    this.pyramid.finish();
  }

  next_block() {
    const block = this.pyramid.nextBlock();
    if (!block) return undefined;
    const { level, start, width, data } = block;
    return { level, start, width, into_data: () => data };
  }

  free() {}
}
