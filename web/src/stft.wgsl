// The STFT of core/src/stft.rs. Each workgroup turns one window of samples into one column.
//
// A real FFT of 2048 samples is a complex FFT of half the size plus a step that separates the
// two halves. The 1024-point FFT takes five radix-4 Stockham stages, which leave the bins in
// order, so nothing needs bit reversal. 256 invocations each do one butterfly per stage and
// exchange values through workgroup memory.

override HOP: u32;
override RANGE_DB: f32;

const HALF = 1024u;
const LANES = 256u;
/// Bytes 0 to 1024 of a column, padded to whole words.
const WORDS = 257u;

@group(0) @binding(0) var<storage, read> samples: array<f32>;
/// Hann window, scaled so that a full-scale sine has magnitude 1.
@group(0) @binding(1) var<storage, read> hann: array<f32>;
/// exp(-2 pi i n / 2048). A table, because WGSL allows sin and cos to be quite inaccurate.
@group(0) @binding(2) var<storage, read> roots: array<vec2f>;
@group(0) @binding(3) var<storage, read_write> columns: array<u32>;

var<workgroup> z: array<vec2f, HALF>;

fn multiply(a: vec2f, b: vec2f) -> vec2f {
  return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

fn radix4(v: array<vec2f, 4>) -> array<vec2f, 4> {
  let a = v[0] + v[2];
  let b = v[0] - v[2];
  let c = v[1] + v[3];
  let d = v[1] - v[3];
  let e = vec2f(d.y, -d.x);
  return array(a + c, b + e, a - c, b - e);
}

/// Bin `k` from 0 to 1024 as 0..=255, once `z` holds the half-size spectrum.
fn level(k: u32) -> u32 {
  let a = z[k % HALF];
  let b = z[(HALF - k) % HALF] * vec2f(1, -1);
  let even = 0.5 * (a + b);
  let odd = 0.5 * (a - b);
  let magnitude = length(even + multiply(roots[k], vec2f(odd.y, -odd.x)));
  // 20 log10(x) is 20 log10(2) log2(x).
  let db = 6.020599913 * log2(magnitude + 1e-10);
  return u32(clamp((db + RANGE_DB) * (255.0 / RANGE_DB) + 0.5, 0.0, 255.0));
}

@compute @workgroup_size(LANES)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let column = group.x;
  var v: array<vec2f, 4>;
  for (var i = 0u; i < 4; i++) {
    let n = 2 * (lane + i * LANES);
    v[i] = vec2f(samples[column * HOP + n] * hann[n], samples[column * HOP + n + 1] * hann[n + 1]);
  }
  v = radix4(v);
  // `span` is the length of the transforms finished so far, divided by 4.
  for (var span = 1u; span < LANES; span *= 4) {
    let done = lane % span;
    for (var i = 0u; i < 4; i++) {
      z[(lane - done) * 4 + done + i * span] = v[i];
    }
    workgroupBarrier();
    let turn = lane % (span * 4) * (128 / span);
    for (var i = 0u; i < 4; i++) {
      v[i] = multiply(z[lane + i * LANES], roots[i * turn]);
    }
    workgroupBarrier();
    v = radix4(v);
  }
  for (var i = 0u; i < 4; i++) {
    z[lane + i * LANES] = v[i];
  }
  workgroupBarrier();

  let k = lane * 4;
  columns[column * WORDS + lane] =
    level(k) | (level(k + 1) << 8) | (level(k + 2) << 16) | (level(k + 3) << 24);
  if (lane == 0) {
    columns[column * WORDS + LANES] = level(HALF);
  }
}
