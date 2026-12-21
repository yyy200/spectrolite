// Writes a synthetic stereo WAV for tests: node scripts/make-wav.mjs <out.wav> <seconds> [sine|music]
import { createWriteStream } from 'node:fs';
import { once } from 'node:events';

const [out, secondsArg, kind = 'sine'] = process.argv.slice(2);
const RATE = 44100;
const total = Math.round(Number(secondsArg) * RATE);
const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + total * 4, 4);
header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(2, 22);
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 4, 28);
header.writeUInt16LE(4, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(total * 4, 40);

const TAU = 2 * Math.PI;
let noise = 1;
function sample(n) {
  const t = n / RATE;
  if (kind === 'sine') return [0.5 * Math.sin(TAU * 1000 * t), 0.5 * Math.sin(TAU * 1000 * t)];
  // Decaying harmonic notes, a slow sweep and a noise burst on every beat.
  const beat = Math.floor(t * 2);
  const age = t * 2 - beat;
  const base = 110 * 2 ** (((beat * 7) % 24) / 12);
  let tone = 0;
  for (let h = 1; h <= 12; h++) tone += Math.sin(TAU * base * h * t) / h;
  noise = (noise * 48271) % 2147483647;
  const hiss = (noise / 1073741823.5 - 1) * Math.exp(-age * 25);
  const sweep = Math.sin(TAU * (200 * (t % 20) + 200 * (t % 20) ** 2));
  const left = 0.2 * tone * Math.exp(-age * 3) + 0.15 * hiss + 0.1 * sweep;
  return [left, 0.8 * left + 0.05 * hiss];
}

const stream = createWriteStream(out);
stream.write(header);
const BLOCK = 65536;
for (let start = 0; start < total; start += BLOCK) {
  const count = Math.min(BLOCK, total - start);
  const buffer = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) {
    const [l, r] = sample(start + i);
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l)) * 32767), i * 4);
    buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r)) * 32767), i * 4 + 2);
  }
  if (!stream.write(buffer)) await once(stream, 'drain');
}
stream.end();
await once(stream, 'finish');
