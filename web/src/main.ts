import './style.css';
import { Analysis } from './analysis';
import { formatTime, frequencyTicks, renderTicks, timeTicks, type Tick } from './axes';
import type { ColormapName } from './colormaps';
import { download, toPng } from './export';
import { frequencyScale } from './frequency';
import { attachGestures } from './gestures';
import { Player } from './player';
import type { LoadRequest } from './protocol';
import { Renderer, type Style } from './renderer';
import { addSpeedDialog, BETA } from './speed';
import { View } from './view';

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const plot = byId('plot');
const canvas = byId<HTMLCanvasElement>('canvas');
const cursor = byId('cursor');
const message = byId('message');
const welcome = byId('welcome');
const fileInput = byId<HTMLInputElement>('file');
const playButton = byId<HTMLButtonElement>('play');
const fitButton = byId<HTMLButtonElement>('fit');
const exportButton = byId<HTMLButtonElement>('export');
const gain = byId<HTMLInputElement>('gain');
const range = byId<HTMLInputElement>('range');
const colormap = byId<HTMLSelectElement>('colormap');
const logScale = document.querySelector<HTMLInputElement>('input[name=scale][value=log]')!;

/** `?wasm=scalar` or `?wasm=simd` overrides the SIMD check, for benchmarks. */
const query = new URLSearchParams(location.search);
const requestedBuild = query.get('wasm');
const build: LoadRequest['build'] =
  requestedBuild === 'simd' || requestedBuild === 'scalar' ? requestedBuild : 'auto';

/** What the switch asks for. `?backend=webgpu` starts with it on. */
let backend: LoadRequest['backend'] = 'wasm';
/** Shows what really ran, which is wasm if WebGPU fails. */
let backendLabel: HTMLElement | undefined;
if (import.meta.env.VITE_ENABLE_WEBGPU === 'true') {
  if (query.get('backend') === 'webgpu' && navigator.gpu) backend = 'webgpu';
  byId('name').insertAdjacentHTML(
    'afterend',
    `<p id="backend" role="status"></p>
    <label id="backend-switch">
      <span>wasm</span>
      <input id="webgpu" type="checkbox" role="switch" aria-label="Use WebGPU (beta)" />
      <span>WebGPU ${BETA}</span>
    </label>`,
  );
  addSpeedDialog(exportButton);
  backendLabel = byId('backend');
  const webgpu = byId<HTMLInputElement>('webgpu');
  // Set here too, because browsers can restore the old state when a page is reloaded.
  webgpu.checked = backend === 'webgpu';
  webgpu.disabled = !navigator.gpu;
  byId('backend-switch').title = navigator.gpu
    ? 'What computes the spectrogram'
    : 'This browser has no WebGPU';
  webgpu.addEventListener('change', () => {
    backend = webgpu.checked ? 'webgpu' : 'wasm';
    // The zoom and playback position stay as they are.
    if (file) analyse(file);
  });
}

let file: File | undefined;
/** Known once the worker has found the audio stream. */
let track: { sampleRate: number; columnsPerSecond: number } | undefined;
let renderer: Renderer | undefined;
/** Percentage read, or undefined when nothing is loading. */
let loading: number | undefined;
/** True once the length is final, which it stays when the same file is analysed again. */
let lengthKnown = false;

const view = new View();
const player = new Player(updatePlayback);

// Drawing

let frameRequested = false;
function invalidate(): void {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(() => {
    frameRequested = false;
    render();
  });
}

function currentStyle(sampleRate: number): Style {
  return {
    colormap: colormap.value as ColormapName,
    gainDb: gain.valueAsNumber,
    rangeDb: range.valueAsNumber,
    frequency: frequencyScale(logScale.checked, sampleRate),
  };
}

function render(): { time: Tick[]; frequency: Tick[] } {
  const style = currentStyle(track?.sampleRate ?? 44_100);
  renderer?.draw(view, style);
  let time: Tick[] = [];
  let frequency: Tick[] = [];
  if (track) {
    const rate = track.columnsPerSecond;
    time = timeTicks(view.start / rate, view.span / rate, plot.clientWidth);
    frequency = frequencyTicks(style.frequency, plot.clientHeight);
  }
  renderTicks(byId('time-axis'), time, 'left');
  renderTicks(byId('hz-axis'), frequency, 'bottom');
  updateCursor();
  return { time, frequency };
}

function updateCursor(): void {
  const x = track ? view.toX(player.time * track.columnsPerSecond) : -1;
  cursor.hidden = x < 0 || x > 1;
  cursor.style.transform = `translateX(${x * plot.clientWidth}px)`;
}

/**
 * Sets text only if it changed. Safari drops a click when the text under the pointer is replaced
 * between press and release, which would happen on every frame during playback.
 */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function updateTime(): void {
  const text = track
    ? `${formatTime(player.time)} of ${formatTime(view.total / track.columnsPerSecond)}` +
      (loading === undefined ? '' : `, reading ${loading}%`)
    : '';
  setText(byId('time'), text);
}

function updatePlayback(): void {
  setText(playButton, player.playing ? 'Pause' : 'Play');
  updateTime();
  const wasVisible = !cursor.hidden;
  updateCursor();
  // Turn the page when the cursor runs off the right edge, but not if the user scrolled away.
  if (player.playing && wasVisible && cursor.hidden && !plot.matches(':active')) {
    view.panBy(1);
    invalidate();
  }
}

function showMessage(text: string): void {
  message.textContent = text;
  message.hidden = !text;
}

function setReady(ready: boolean): void {
  for (const button of [playButton, fitButton, exportButton]) button.disabled = !ready;
}

// Loading

const analysis = new Analysis({
  opened({ sampleRate, layout }) {
    renderer?.reset(layout);
    track = { sampleRate, columnsPerSecond: sampleRate / layout.hop };
    showMessage('');
    setReady(true);
  },
  block(block) {
    renderer?.addBlock(block);
    invalidate();
  },
  backend({ name }) {
    if (!backendLabel) return;
    const failed = backend === 'webgpu' && name !== 'WebGPU';
    setText(backendLabel, failed ? `WebGPU failed, used ${name}` : `Used ${name}`);
  },
  progress({ bytesRead, totalBytes, estimatedSamples }) {
    loading = Math.floor((bytesRead / totalBytes) * 100);
    if (lengthKnown) updateTime();
    else setLength(estimatedSamples);
  },
  done({ samples, timings }) {
    loading = undefined;
    lengthKnown = true;
    setLength(samples);
    const perMinute = (ms: number) => (ms / timings.minutes).toFixed(1);
    console.info(
      `spectrolite timings (${timings.backend ?? timings.build}), per minute of audio: ` +
        `decode ${perMinute(timings.decodeMs)} ms, STFT ${perMinute(timings.stftMs)} ms`,
      JSON.stringify(timings),
    );
  },
  error({ message: reason }) {
    loading = undefined;
    updateTime();
    showMessage(`Can't read ${file?.name ?? 'this file'}: ${reason}.`);
  },
});

function setLength(samples: number): void {
  if (!track) return;
  view.setTotal((samples / track.sampleRate) * track.columnsPerSecond);
  updateTime();
  invalidate();
}

function open(next: File): void {
  file = next;
  welcome.hidden = true;
  track = undefined;
  lengthKnown = false;
  renderer?.reset();
  view.reset();
  setReady(false);
  byId('name').textContent = file.name;
  document.title = `${file.name} | spectrolite`;
  showMessage('Reading the file…');
  player.load(file);
  analyse(file);
  updatePlayback();
  invalidate();
}

/** Computes the spectrogram. An earlier one stays on screen until the new one starts. */
function analyse(target: File): void {
  loading = 0;
  if (backendLabel) backendLabel.textContent = '';
  analysis.load(target, { build, backend });
  updateTime();
}

fileInput.addEventListener('change', () => {
  const picked = fileInput.files?.[0];
  if (picked) open(picked);
  // Lets the same file be picked again.
  fileInput.value = '';
});

// A sample is only offered if the build names one. See .env.example.
const sampleName = import.meta.env.VITE_SAMPLE;
if (sampleName) {
  const sample = byId('sample');
  const button = sample.querySelector('button')!;
  sample.hidden = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    setText(button, 'Fetching the sample…');
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sample.mp3`);
      if (!response.ok) throw new Error(`status ${response.status}`);
      const song = new File([await response.blob()], sampleName, { type: 'audio/mpeg' });
      // Another file may have been opened in the meantime.
      if (!file) open(song);
    } catch (error) {
      console.warn('the sample did not load', error);
      button.disabled = false;
      setText(button, "Couldn't fetch the sample. Try again");
    }
  });
}

addEventListener('dragover', (event) => {
  event.preventDefault();
  plot.classList.add('dropping');
});
addEventListener('dragleave', (event) => {
  // No related target means the pointer left the window.
  if (!event.relatedTarget) plot.classList.remove('dropping');
});
addEventListener('drop', (event) => {
  event.preventDefault();
  plot.classList.remove('dropping');
  const dropped = event.dataTransfer?.files[0];
  if (dropped) open(dropped);
});

// Controls

function zoom(x: number, factor: number): void {
  view.zoomAt(x, factor);
  invalidate();
}

function pan(fraction: number): void {
  view.panBy(fraction);
  invalidate();
}

function fit(): void {
  view.fit();
  invalidate();
}

attachGestures(plot, {
  zoom,
  pan,
  tap(x) {
    if (track) player.seek(view.toColumn(x) / track.columnsPerSecond);
    updatePlayback();
  },
});

plot.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || !track) return;
  const actions: Record<string, () => void> = {
    ' ': () => player.toggle(),
    ArrowLeft: () => pan(-0.1),
    ArrowRight: () => pan(0.1),
    '+': () => zoom(0.5, 1 / 1.5),
    '=': () => zoom(0.5, 1 / 1.5),
    '-': () => zoom(0.5, 1.5),
    '0': fit,
  };
  const action = actions[event.key];
  if (!action) return;
  event.preventDefault();
  action();
});

function updateOutputs(): void {
  for (const slider of [gain, range]) {
    document.querySelector(`output[for=${slider.id}]`)!.textContent = `${slider.value} dB`;
  }
}
byId('time').closest('footer')!.addEventListener('input', () => {
  updateOutputs();
  invalidate();
});

playButton.addEventListener('click', () => player.toggle());
fitButton.addEventListener('click', fit);
exportButton.addEventListener('click', async () => {
  // Draw and copy in one task, because WebGL discards the pixels afterwards.
  const ticks = render();
  try {
    const png = await toPng({ plot: canvas, scale: canvas.width / plot.clientWidth, ...ticks });
    download(png, `${file?.name.replace(/\.[^.]+$/, '')}-spectrogram.png`);
  } catch (error) {
    alert(`Export failed: ${error instanceof Error ? error.message : String(error)}.`);
  }
});

// Startup

function startRenderer(): void {
  try {
    renderer = new Renderer(canvas);
  } catch (error) {
    renderer = undefined;
    welcome.hidden = true;
    showMessage(error instanceof Error ? error.message : String(error));
    fileInput.disabled = true;
  }
}

canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
canvas.addEventListener('webglcontextrestored', () => {
  // The tiles only lived on the GPU, so read the file again.
  startRenderer();
  if (file) open(file);
});

new ResizeObserver(() => {
  canvas.width = Math.max(1, Math.round(plot.clientWidth * devicePixelRatio));
  canvas.height = Math.max(1, Math.round(plot.clientHeight * devicePixelRatio));
  // Resizing clears the canvas, so draw before it is shown.
  render();
}).observe(plot);

updateOutputs();
startRenderer();
