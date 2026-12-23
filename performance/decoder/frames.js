// Finds MPEG audio layer 3 frames, so that a file can be split between decoders.

const BITRATES = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function header(bytes, i) {
  if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe6) !== 0xe2) return;
  const version = (bytes[i + 1] >> 3) & 3;
  const kbps = BITRATES[version === 3 ? 1 : 2][bytes[i + 2] >> 4];
  const rate = RATES[version]?.[(bytes[i + 2] >> 2) & 3];
  if (!kbps || !rate) return;
  const samples = version === 3 ? 1152 : 576;
  const size = Math.floor((samples * 125 * kbps) / rate) + ((bytes[i + 2] >> 1) & 1);
  const channels = bytes[i + 3] >> 6 === 3 ? 1 : 2;
  return { size, rate, samples, channels, version };
}

/** Offsets of all frames and the end of the last, without the Xing or Info frame. */
export function findFrames(bytes) {
  let i = 0;
  while (bytes[i] === 0x49 && bytes[i + 1] === 0x44 && bytes[i + 2] === 0x33) {
    i += 10 + ((bytes[i + 6] << 21) | (bytes[i + 7] << 14) | (bytes[i + 8] << 7) | bytes[i + 9]);
  }
  const offsets = [];
  let format;
  while (i + 4 <= bytes.length) {
    const h = header(bytes, i);
    if (!h || (!format && !header(bytes, i + h.size))) {
      i += 1;
      continue;
    }
    if (i + h.size > bytes.length) break;
    const side = h.version === 3 ? (h.channels === 1 ? 17 : 32) : h.channels === 1 ? 9 : 17;
    const tag = String.fromCharCode(...bytes.subarray(i + 4 + side, i + 8 + side));
    if (format || (tag !== 'Xing' && tag !== 'Info')) offsets.push(i);
    format ??= h;
    i += h.size;
  }
  offsets.push(i);
  return { ...format, offsets };
}

/**
 * Splits frames into parts. A part starts a few frames early, because a frame uses up to 511 bytes
 * of the frames before it, and the overlap and the synthesis carry over about two more. The
 * samples of those `warmUp` frames have to be dropped.
 */
export function split(offsets, framesPerPart) {
  const parts = [];
  const count = offsets.length - 1;
  for (let first = 0; first < count; first += framesPerPart) {
    let start = first;
    while (start > 0 && (offsets[first] - offsets[start] < 1024 || first - start < 4)) start -= 1;
    const end = Math.min(first + framesPerPart, count);
    parts.push({ from: offsets[start], to: offsets[end], warmUp: first - start });
  }
  return parts;
}
