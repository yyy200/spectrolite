import './style.css';
import { Analysis } from './analysis';
import { frequencyTicks, renderTicks, timeTicks } from './axes';
import { frequencyScale } from './frequency';
import { attachGestures } from './gestures';
import type { Layout, LoadRequest } from './protocol';
import { Renderer, type Style } from './renderer';
import { View } from './view';

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const plot = byId('plot');
const canvas = byId<HTMLCanvasElement>('canvas');
const message = byId('message');
const fileName = byId('name');
const fileInput = byId<HTMLInputElement>('file');

/** `?wasm=scalar` or `?wasm=simd` overrides the SIMD check, for benchmarks. */
const requestedBuild = new URLSearchParams(location.search).get('wasm');
const build: LoadRequest['build'] =
  requestedBuild === 'simd' || requestedBuild === 'scalar' ? requestedBuild : 'auto';

const view = new View();
const style: Style = {
  colormap: 'viridis',
  gainDb: 20,
  rangeDb: 70,
  frequency: frequencyScale(false, 44_100),
};
let renderer: Renderer | undefined;
let track: { file: File; sampleRate: number; layout: Layout } | undefined;

let frameRequested = false;
function invalidate(): void {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(() => {
    frameRequested = false;
    render();
  });
}

function render(): void {
  renderer?.draw(view, style);
  if (!track) return;
  const secondsPerColumn = track.layout.hop / track.sampleRate;
  const { clientWidth, clientHeight } = plot;
  const time = timeTicks(view.start * secondsPerColumn, view.span * secondsPerColumn, clientWidth);
  renderTicks(byId('time-axis'), time, 'left');
  renderTicks(byId('hz-axis'), frequencyTicks(style.frequency, clientHeight), 'bottom');
}

function showMessage(text: string): void {
  message.textContent = text;
  message.hidden = !text;
}

const analysis = new Analysis({
  opened({ sampleRate, layout }) {
    if (!current) return;
    renderer?.reset(layout);
    track = { file: current, sampleRate, layout };
    style.frequency = frequencyScale(style.frequency.log, sampleRate);
    showMessage('');
  },
  block(block) {
    renderer?.addBlock(block);
    invalidate();
  },
  progress({ estimatedSamples }) {
    if (track) view.setTotal(estimatedSamples / track.layout.hop);
    invalidate();
  },
  done({ samples, timings }) {
    if (track) view.setTotal(samples / track.layout.hop);
    invalidate();
    console.info('sonogram timings', timings);
  },
  error({ message: reason }) {
    showMessage(`Can't show ${current?.name ?? 'this file'}: ${reason}.`);
  },
});

let current: File | undefined;
function open(file: File): void {
  current = file;
  track = undefined;
  renderer?.reset();
  view.reset();
  fileName.textContent = file.name;
  showMessage('Reading the file…');
  analysis.load(file, build);
  invalidate();
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) open(file);
  // Lets the same file be picked again.
  fileInput.value = '';
});

let dragDepth = 0;
addEventListener('dragenter', () => {
  dragDepth += 1;
  plot.classList.add('dropping');
});
addEventListener('dragleave', () => {
  dragDepth -= 1;
  if (dragDepth === 0) plot.classList.remove('dropping');
});
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  plot.classList.remove('dropping');
  const file = event.dataTransfer?.files[0];
  if (file) open(file);
});

attachGestures(plot, {
  zoom(x, factor) {
    view.zoomAt(x, factor);
    invalidate();
  },
  pan(fraction) {
    view.panBy(fraction);
    invalidate();
  },
  tap() {},
});

function startRenderer(): void {
  try {
    renderer = new Renderer(canvas);
  } catch (error) {
    renderer = undefined;
    showMessage(error instanceof Error ? error.message : String(error));
  }
}

canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
canvas.addEventListener('webglcontextrestored', () => {
  // The tiles only lived on the GPU, so read the file again.
  startRenderer();
  if (current) open(current);
});

new ResizeObserver(() => {
  canvas.width = Math.max(1, Math.round(plot.clientWidth * devicePixelRatio));
  canvas.height = Math.max(1, Math.round(plot.clientHeight * devicePixelRatio));
  // Resizing clears the canvas, so draw before it is shown.
  render();
}).observe(plot);

startRenderer();
