// Stands in for sonogram's Wasm module, with the same exports as core/src/lib.rs. The MP3 decoder is
// still Wasm. The STFT and the zoom levels are JavaScript.
import startDecoder, { Decoder } from './wasm/decoder.js';
import { FACTOR, LEVELS, Pyramid, TILE_WIDTH } from './pyramid.js';
import { BINS, FFT_SIZE, HOP, RANGE_DB, Stft } from './stft.js';

export default startDecoder;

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

export class Analyzer {
  constructor() {
    this.decoder = new Decoder();
    this.stft = new Stft();
    this.pyramid = new Pyramid();
    /** Decoded samples that have not been analysed. */
    this.waiting = [];
    this.decoded_samples = 0;
    this.ended = false;
  }

  decode(bytes) {
    this.waiting.push(this.decoder.push(bytes));
  }

  finish() {
    this.waiting.push(this.decoder.finish());
    this.ended = true;
  }

  analyze() {
    for (const samples of this.waiting) {
      this.pyramid.push(this.stft.push(samples));
      this.decoded_samples += samples.length;
    }
    this.waiting = [];
    if (this.ended) {
      this.pyramid.push(this.stft.finish());
      this.pyramid.finish();
    }
  }

  next_block() {
    const block = this.pyramid.nextBlock();
    if (!block) return undefined;
    const { level, start, width, data } = block;
    return { level, start, width, into_data: () => data };
  }

  get sample_rate() {
    return this.decoder.sample_rate;
  }

  get total_samples() {
    return this.decoder.total_samples;
  }

  free() {
    this.decoder.free();
  }
}
