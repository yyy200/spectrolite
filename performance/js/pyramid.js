// The zoom levels of core/src/pyramid.rs in plain JavaScript, step for step.
import { BINS } from './stft.js';

export const FACTOR = 4;
export const LEVELS = 5;
export const TILE_WIDTH = 4096;

class Level {
  constructor() {
    /** Finished columns not yet handed out, one after another. Grows as needed. */
    this.ready = new Uint8Array(64 * BINS);
    this.length = 0;
    this.emitted = 0;
    /** Running sum for the next column of the level above. */
    this.sum = new Uint16Array(BINS);
    this.summed = 0;
  }

  append(columns) {
    const needed = this.length + columns.length;
    if (needed > this.ready.length) {
      const larger = new Uint8Array(Math.max(needed, this.ready.length * 2));
      larger.set(this.ready.subarray(0, this.length));
      this.ready = larger;
    }
    this.ready.set(columns, this.length);
    this.length = needed;
  }
}

export class Pyramid {
  constructor() {
    this.levels = Array.from({ length: LEVELS }, () => new Level());
    this.average = new Uint8Array(BINS);
  }

  /** Adds full-resolution columns, `BINS` bytes each. */
  push(columns) {
    this.add(0, columns);
  }

  /** Completes the averages that did not get `FACTOR` columns. */
  finish() {
    for (let index = 0; index < LEVELS - 1; index++) {
      if (this.levels[index].summed > 0) this.carry(index);
    }
  }

  add(index, columns) {
    const level = this.levels[index];
    level.append(columns);
    if (index + 1 === LEVELS) return;
    const { sum } = level;
    for (let from = 0; from < columns.length; from += BINS) {
      for (let y = 0; y < BINS; y++) sum[y] += columns[from + y];
      level.summed += 1;
      if (level.summed === FACTOR) this.carry(index);
    }
  }

  carry(index) {
    const level = this.levels[index];
    const { sum, summed } = level;
    const { average } = this;
    const half = summed >> 1;
    for (let y = 0; y < BINS; y++) average[y] = ((sum[y] + half) / summed) | 0;
    sum.fill(0);
    level.summed = 0;
    // The level above copies the values before it can overwrite them.
    this.add(index + 1, average);
  }

  /** Takes the next block of finished columns, coarse levels last. */
  nextBlock() {
    const index = this.levels.findIndex(({ length }) => length > 0);
    if (index < 0) return undefined;
    const level = this.levels[index];
    const start = level.emitted;
    const width = Math.min(level.length / BINS, TILE_WIDTH - (start % TILE_WIDTH));
    const data = new Uint8Array(width * BINS);
    transpose(level.ready, width, data);
    level.ready.copyWithin(0, width * BINS, level.length);
    level.length -= width * BINS;
    level.emitted += width;
    return { level: index, start, width, data };
  }
}

/** Turns `width` columns of `BINS` bytes into `BINS` rows of `width` bytes. */
function transpose(columns, width, rows) {
  // Small squares keep both sides in cache.
  const SQUARE = 32;
  for (let x0 = 0; x0 < width; x0 += SQUARE) {
    const x1 = Math.min(x0 + SQUARE, width);
    for (let y0 = 0; y0 < BINS; y0 += SQUARE) {
      const y1 = Math.min(y0 + SQUARE, BINS);
      for (let x = x0; x < x1; x++) {
        for (let y = y0, from = x * BINS + y0, to = y0 * width + x; y < y1; y++, from++, to += width) {
          rows[to] = columns[from];
        }
      }
    }
  }
}
