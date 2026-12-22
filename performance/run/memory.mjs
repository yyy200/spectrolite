// Reads macOS's physical footprint, the "Memory" column in Activity Monitor.
import { execFile } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MB = 1024 * 1024;

/**
 * macOS starts WebKit's helpers itself, so their parent says nothing about whose they are. Mail and
 * other apps use the same helpers. This asks macOS which app each one works for, through a system
 * call that Node can't make but the system's Python can.
 */
const OWNERS = `
import ctypes, sys
owner = ctypes.CDLL(None).responsibility_get_pid_responsible_for_pid
for pid in sys.argv[1:]: print(pid, owner(int(pid)))
`;
const owners = new Map();
async function learnOwners(pids) {
  const unknown = pids.filter((pid) => !owners.has(pid));
  if (!unknown.length) return;
  const { stdout } = await run('python3', ['-c', OWNERS, ...unknown]);
  for (const line of stdout.trim().split('\n')) {
    const [pid, owner] = line.split(' ');
    // A negative owner means that the process has already ended.
    if (Number(owner) > 0) owners.set(pid, owner);
  }
}

/** The browser's processes, as a map from process id to kind. */
async function processes(browser, root) {
  const { stdout } = await run('ps', ['-Axww', '-o', 'pid=,ppid=,command='], { maxBuffer: 64 * MB });
  const rows = stdout
    .split('\n')
    .map((line) => line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)?.slice(1))
    .filter(Boolean);
  const found = new Map();
  if (browser === 'safari') {
    const helpers = new Map();
    for (const [pid, , command] of rows) {
      const helper = command.match(/com\.apple\.WebKit\.(\w+)/)?.[1];
      if (helper) helpers.set(pid, helper);
      else if (/\/Safari\.app\/Contents\/MacOS\/Safari( |$)/.test(command)) found.set(pid, 'main');
    }
    await learnOwners([...helpers.keys()]);
    for (const [pid, helper] of helpers) if (found.has(owners.get(pid))) found.set(pid, helper);
    return found;
  }
  found.set(String(root), 'main');
  for (let size = 0; size !== found.size; ) {
    size = found.size;
    for (const [pid, parent, command] of rows) {
      if (!found.has(parent) || found.has(pid)) continue;
      const kind =
        browser === 'chrome' ? command.match(/--type=([\w-]+)/)?.[1] : command.split(' ').at(-1);
      found.set(pid, kind ?? 'other');
    }
  }
  return found;
}

/** One reading in MB, in total and by kind of process. */
async function read(browser, root) {
  const kinds = await processes(browser, root);
  const args = ['--noCategories', '-f', 'bytes', ...[...kinds.keys()].flatMap((pid) => ['-p', pid])];
  // footprint fails if a process ended since it was listed, but still prints the others.
  const { stdout } = await run('footprint', args).catch((error) => error);
  const byKind = {};
  let total = 0;
  for (const [, pid, bytes] of stdout.matchAll(/\[(\d+)\]:.*?Footprint: (\d+) B/g)) {
    const kind = kinds.get(pid) ?? 'other';
    byKind[kind] = (byKind[kind] ?? 0) + bytes / MB;
    total += bytes / MB;
  }
  if (!total) throw new Error('could not read the memory of any process');
  return { total, byKind };
}

const highest = (samples) => samples.reduce((a, b) => (b.total > a.total ? b : a));

/** Samples as fast as it can until `task` ends. Returns the highest reading. */
export async function peakDuring(browser, root, task) {
  let running = true;
  const stopped = task.finally(() => (running = false));
  stopped.catch(() => {});
  const samples = [];
  const began = performance.now();
  while (running) samples.push(await read(browser, root));
  const sampleMs = (performance.now() - began) / samples.length;
  await stopped;
  return { ...highest(samples), sampleMs };
}

/** The median of five readings, after giving the browser time to tidy up. */
export async function settled(browser, root) {
  await sleep(3000);
  const samples = [];
  for (let i = 0; i < 5; i++) samples.push(await read(browser, root));
  return samples.sort((a, b) => a.total - b.total)[2];
}
