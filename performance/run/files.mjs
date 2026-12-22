// Makes the synthetic test MP3s: node performance/run/files.mjs [name ...]
// Needs `lame`. Existing files are kept.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FILES, ROOT } from './paths.mjs';

/** Length in seconds and lame options. The source is always 44.1 kHz stereo. */
export const SYNTHETIC = {
  '1min': [60, '-b', '192'],
  '10min': [600, '-b', '192'],
  '60min': [3600, '-b', '192'],
  '120min': [7200, '-b', '192'],
  '180min': [10800, '-b', '192'],
  '240min': [14400, '-b', '192'],
  '360min': [21600, '-b', '192'],
  '10min-128k': [600, '-b', '128'],
  '10min-320k': [600, '-b', '320'],
  '10min-vbr': [600, '-V', '2'],
  '10min-48khz': [600, '-b', '192', '--resample', '48'],
  '10min-mono': [600, '-b', '96', '-m', 'm'],
};

export const pathOf = (name) => `${FILES}/${name}.mp3`;

export async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

const exit = (child) =>
  new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`exit code ${code}`))));
  });

async function make(name) {
  const target = pathOf(name);
  if (existsSync(target)) return;
  const [seconds, ...options] = SYNTHETIC[name];
  // lame reads the WAV from a pipe, so the large uncompressed audio never reaches the disk.
  const wav = spawn(
    process.execPath,
    [`${ROOT}scripts/make-wav.mjs`, '/dev/stdout', String(seconds), 'music'],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const lame = spawn('lame', ['--quiet', ...options, '-', `${target}.part`], {
    stdio: [wav.stdout, 'inherit', 'inherit'],
  });
  // Only lame should hold the pipe, so that the generator stops if lame does.
  wav.stdout.destroy();
  await Promise.all([exit(wav), exit(lame)]);
  renameSync(`${target}.part`, target);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(FILES, { recursive: true });
  const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SYNTHETIC);
  for (const name of names) if (!SYNTHETIC[name]) throw new Error(`unknown file ${name}`);
  // Longest first, four at a time.
  const queue = [...names].sort((a, b) => SYNTHETIC[b][0] - SYNTHETIC[a][0]);
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        await make(name);
        console.log(`${await sha256(pathOf(name))}  ${name}.mp3`);
      }
    }),
  );
}
