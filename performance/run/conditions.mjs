// Records what could affect a result. Leaves out anything that identifies this Mac or its owner.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { DIST, ROOT } from './paths.mjs';

const run = (command, ...args) =>
  execFileSync(command, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const sysctl = (name) => run('sysctl', '-n', name);

/** The same for a whole batch. */
export function machine() {
  return {
    model: sysctl('hw.model'),
    chip: sysctl('machdep.cpu.brand_string'),
    cores: Number(sysctl('hw.physicalcpu')),
    memoryGB: Number(sysctl('hw.memsize')) / 1024 ** 3,
    macOS: run('sw_vers', '-productVersion'),
  };
}

/** Identifies the app that was tested, whatever has changed in this folder since. */
export function appVersion(dist = DIST) {
  const code = ['core', 'web', 'scripts', 'package-lock.json'];
  const hash = createHash('sha256');
  for (const name of readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`)
    .sort()) {
    hash.update(readFileSync(name));
  }
  return {
    commit: run('git', 'log', '-1', '--format=%h', '--', ...code),
    modified: run('git', 'status', '--porcelain', '--', ...code) !== '',
    build: hash.digest('hex').slice(0, 16),
  };
}

/** Browsers draw nothing behind the lock screen, and macOS slows them down. */
export const locked = () => /"IOConsoleLocked" = Yes/.test(run('ioreg', '-w0', '-n', 'Root', '-d1'));

/** Identifies the JavaScript version that was tested. */
export function jsVersion() {
  const hash = createHash('sha256');
  for (const name of ['core.js', 'stft.js', 'pyramid.js', 'wasm/decoder_bg.wasm']) {
    hash.update(readFileSync(`${ROOT}performance/js/${name}`));
  }
  return hash.digest('hex').slice(0, 16);
}

/** Read around every run. */
export function state() {
  const idle = run('ioreg', '-c', 'IOHIDSystem', '-d', '4').match(/"HIDIdleTime" = (\d+)/)?.[1];
  return {
    load: Number(loadavg()[0].toFixed(2)),
    power: run('pmset', '-g', 'batt').includes('AC Power') ? 'mains' : 'battery',
    lowPower: /lowpowermode\s+1|powermode\s+1/.test(run('pmset', '-g')),
    thermalWarning: !run('pmset', '-g', 'therm').includes('No thermal warning'),
    /** Seconds since the keyboard, mouse or trackpad was used. */
    idleSeconds: idle ? Math.round(Number(idle) / 1e9) : null,
  };
}
