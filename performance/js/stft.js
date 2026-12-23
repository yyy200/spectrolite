// The STFT of core/src/stft.rs in plain JavaScript, step for step.
const FFT_SIZE = 2048;
const HOP = 512;
/** Bins per column, from DC to Nyquist inclusive. */
const BINS = FFT_SIZE / 2 + 1;
const RANGE_DB = 90;
const HALF = FFT_SIZE / 2;

/** cos and -sin of 2 pi k / size, the factors of a forward transform. */
function twiddles(size, count) {
  const re = new Float64Array(count);
  const im = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    re[k] = Math.cos((2 * Math.PI * k) / size);
    im[k] = -Math.sin((2 * Math.PI * k) / size);
  }
  return [re, im];
}
const [splitRe, splitIm] = twiddles(FFT_SIZE, HALF / 2 + 1);
const [turnRe, turnIm] = twiddles(HALF, HALF);

/**
 * One radix-4 step of a Stockham transform, which leaves its output in order. `length` is what is
 * left to transform and `stride` is how many transforms are interleaved.
 */
function radix4(xr, xi, yr, yi, length, stride) {
  const quarter = length >> 2;
  const step = quarter * stride;
  for (let p = 0; p < quarter; p++) {
    const w = p * stride;
    const w1r = turnRe[w], w1i = turnIm[w];
    const w2r = turnRe[2 * w], w2i = turnIm[2 * w];
    const w3r = turnRe[3 * w], w3i = turnIm[3 * w];
    const to = 4 * w;
    for (let q = 0; q < stride; q++) {
      const a = w + q, b = a + step, c = b + step, d = c + step;
      const sumR = xr[a] + xr[c], sumI = xi[a] + xi[c];
      const difR = xr[a] - xr[c], difI = xi[a] - xi[c];
      const oddR = xr[b] + xr[d], oddI = xi[b] + xi[d];
      const rotR = xi[b] - xi[d], rotI = xr[d] - xr[b];
      const r1 = difR + rotR, i1 = difI + rotI;
      const r2 = sumR - oddR, i2 = sumI - oddI;
      const r3 = difR - rotR, i3 = difI - rotI;
      const o = to + q, o1 = o + stride, o2 = o1 + stride, o3 = o2 + stride;
      yr[o] = sumR + oddR;
      yi[o] = sumI + oddI;
      yr[o1] = r1 * w1r - i1 * w1i;
      yi[o1] = r1 * w1i + i1 * w1r;
      yr[o2] = r2 * w2r - i2 * w2i;
      yi[o2] = r2 * w2i + i2 * w2r;
      yr[o3] = r3 * w3r - i3 * w3i;
      yi[o3] = r3 * w3i + i3 * w3r;
    }
  }
}

/** The first step, 1024 points with stride 1, without the inner loop. */
function firstStep(xr, xi, yr, yi) {
  for (let a = 0, o = 0; a < 256; a++, o += 4) {
    const b = a + 256, c = a + 512, d = a + 768;
    const w1r = turnRe[a], w1i = turnIm[a], w2r = turnRe[2 * a], w2i = turnIm[2 * a], w3r = turnRe[3 * a], w3i = turnIm[3 * a];
    const sumR = xr[a] + xr[c], sumI = xi[a] + xi[c];
    const difR = xr[a] - xr[c], difI = xi[a] - xi[c];
    const oddR = xr[b] + xr[d], oddI = xi[b] + xi[d];
    const rotR = xi[b] - xi[d], rotI = xr[d] - xr[b];
    const r1 = difR + rotR, i1 = difI + rotI, r2 = sumR - oddR, i2 = sumI - oddI, r3 = difR - rotR, i3 = difI - rotI;
    yr[o] = sumR + oddR; yi[o] = sumI + oddI;
    yr[o + 1] = r1 * w1r - i1 * w1i; yi[o + 1] = r1 * w1i + i1 * w1r;
    yr[o + 2] = r2 * w2r - i2 * w2i; yi[o + 2] = r2 * w2i + i2 * w2r;
    yr[o + 3] = r3 * w3r - i3 * w3i; yi[o + 3] = r3 * w3i + i3 * w3r;
  }
}

/** The last step, 4 points with stride 256, where every factor is 1. */
function lastStep(xr, xi, yr, yi) {
  for (let a = 0; a < 256; a++) {
    const b = a + 256, c = a + 512, d = a + 768;
    const sumR = xr[a] + xr[c], sumI = xi[a] + xi[c];
    const difR = xr[a] - xr[c], difI = xi[a] - xi[c];
    const oddR = xr[b] + xr[d], oddI = xi[b] + xi[d];
    const rotR = xi[b] - xi[d], rotI = xr[d] - xr[b];
    yr[a] = sumR + oddR; yi[a] = sumI + oddI;
    yr[b] = difR + rotR; yi[b] = difI + rotI;
    yr[c] = sumR - oddR; yi[c] = sumI - oddI;
    yr[d] = difR - rotR; yi[d] = difI - rotI;
  }
}

/** Streaming STFT. Column `i` is centred on sample `i * HOP`. */
export class Stft {
  constructor() {
    const scale = 4 / FFT_SIZE;
    this.window = Float64Array.from(
      { length: FFT_SIZE },
      (_, n) => scale * 0.5 * (1 - Math.cos((2 * Math.PI * n) / FFT_SIZE)),
    );
    /** Samples not yet consumed. Starts with half a window of silence. */
    this.pending = new Float32Array(FFT_SIZE / 2);
    this.samples = 0;
    this.columns = 0;
    this.ar = new Float64Array(HALF);
    this.ai = new Float64Array(HALF);
    this.br = new Float64Array(HALF);
    this.bi = new Float64Array(HALF);
    this.power = new Float32Array(BINS);
    /** The same numbers as bit patterns. */
    this.bits = new Int32Array(this.power.buffer);
  }

  /** Adds mono samples and returns every completed column, `BINS` bytes each. */
  push(samples) {
    this.samples += samples.length;
    return this.run(samples, this.pending.length + samples.length);
  }

  /** Pads the end with silence so that every sample is covered by a centred column. */
  finish() {
    if (this.samples === 0) return new Uint8Array(0);
    const missing = Math.max(Math.floor((this.samples - 1) / HOP) + 1 - this.columns, 0);
    const needed = missing > 0 ? (missing - 1) * HOP + FFT_SIZE : 0;
    return this.run(new Float32Array(0), Math.max(this.pending.length, needed));
  }

  run(samples, length) {
    const input = new Float32Array(length);
    input.set(this.pending);
    input.set(samples, this.pending.length);
    const count = Math.max(Math.floor((length - FFT_SIZE) / HOP) + 1, 0);
    const out = new Uint8Array(count * BINS);
    for (let i = 0; i < count; i++) this.column(input, i * HOP, out, i * BINS);
    this.columns += count;
    this.pending = input.slice(count * HOP);
    return out;
  }

  column(input, from, out, to) {
    const { window, ar, ai, br, bi, power, bits } = this;
    // Even samples become the real part and odd ones the imaginary part, so half the size will do.
    for (let n = 0, i = 0; n < HALF; n++, i += 2) {
      ar[n] = input[from + i] * window[i];
      ai[n] = input[from + i + 1] * window[i + 1];
    }
    firstStep(ar, ai, br, bi);
    radix4(br, bi, ar, ai, 256, 4);
    radix4(ar, ai, br, bi, 64, 16);
    radix4(br, bi, ar, ai, 16, 64);
    lastStep(ar, ai, br, bi);
    power[0] = (br[0] + bi[0]) ** 2;
    power[HALF] = (br[0] - bi[0]) ** 2;
    // Separates the spectra of the even and odd samples, then joins them into the full one.
    for (let k = 1, m = HALF - 1; k <= m; k++, m--) {
      const evenR = 0.5 * (br[k] + br[m]), evenI = 0.5 * (bi[k] - bi[m]);
      const oddR = 0.5 * (bi[k] + bi[m]), oddI = 0.5 * (br[m] - br[k]);
      const turnedR = oddR * splitRe[k] - oddI * splitIm[k];
      const turnedI = oddR * splitIm[k] + oddI * splitRe[k];
      const lowR = evenR + turnedR, lowI = evenI + turnedI;
      const highR = evenR - turnedR, highI = evenI - turnedI;
      power[k] = lowR * lowR + lowI * lowI;
      power[m] = highR * highR + highI * highI;
    }
    for (let k = 0; k < BINS; k++) {
      const level = levels[bits[k] >>> SHIFT];
      // Adds 1 from the next level's first power on. A comparison is slower, as it's hard to predict.
      out[to + k] = level + ((last[level] - bits[k]) >>> 31);
    }
  }
}

/** Maps a magnitude (1 = full scale) to 0..255. */
const quantize = (magnitude) =>
  Math.min(Math.max(Math.floor((20 * Math.log10(magnitude + 1e-10) + RANGE_DB) * (255 / RANGE_DB) + 0.5), 0), 255);

// The lookup table of core/src/stft.rs. The exponent and top mantissa bits of a power are the
// index. Each entry has the level at its start, and holds at most one change of level. This table
// covers every positive float, because limiting the index costs more time here than in Wasm.
const SHIFT = 23 - 5;
/** Powers of 2^-30 or less are level 0, and powers of 1 or more are level 255. */
const LOW = (127 - 30) << 23;
const HIGH = 127 << 23;
const float = new Float32Array(1);
const pattern = new Int32Array(float.buffer);
function levelAt(bits) {
  pattern[0] = bits;
  return quantize(Math.sqrt(float[0]));
}
const levels = Uint8Array.from({ length: 1 << (31 - SHIFT) }, (_, i) =>
  levelAt(Math.min(Math.max(i << SHIFT, LOW), HIGH)),
);
/** Bit pattern of the largest power in each level. */
const last = new Int32Array(256).fill(0x7fffffff);
for (let level = 0, from = LOW; level < 255; level++) {
  let to = HIGH;
  while (from < to) {
    const middle = from + ((to - from) >> 1);
    if (levelAt(middle) > level) to = middle;
    else from = middle + 1;
  }
  last[level] = from - 1;
}

export { BINS, FFT_SIZE, HOP, RANGE_DB };
