// Draws the charts in performance/charts/ from the saved results: node performance/run/charts.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { IPHONE, RESULTS, ROOT } from './paths.mjs';
import { added, median, readRuns } from './results.mjs';

const WIDTH = 760;
const HEIGHT = 400;
const PLOT = { left: 76, right: WIDTH - 24, top: 104, bottom: HEIGHT - 40 };
const INK = '#191919';
const MUTED = '#666666';
const GRID = '#e4e4e4';
const COLORS = ['#257de0', '#f47230', '#00b894'];
const NAMES = { chrome: 'Chrome 159', firefox: 'Firefox 162', safari: 'Safari 26.6' };
const BROWSERS = Object.keys(NAMES);
const PHONES = ['iPhone 17 Pro Max', 'iPhone 15 Pro'];

const number = (value, digits = 0) =>
  value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const text = (x, y, value, { size = 12, color = MUTED, anchor = 'start', weight = 400 } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${value}</text>`;
/** A column with rounded top corners and a square foot. */
const column = (x, y, width, color) =>
  `<path d="M${x} ${PLOT.bottom}V${y + 4}q0-4 4-4h${width - 8}q4 0 4 4V${PLOT.bottom}z" fill="${color}"/>`;

function frame({ title, subtitle, series, max, step, unit }, draw) {
  const y = (value) => PLOT.bottom - (value / max) * (PLOT.bottom - PLOT.top);
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif" role="img" aria-label="${title}. ${subtitle}">`,
    `<rect width="${WIDTH}" height="${HEIGHT}" rx="8" fill="#ffffff"/>`,
    text(24, 32, title, { size: 16, color: INK, weight: 600 }),
    text(24, 52, subtitle),
  ];
  series.forEach((name, i) => {
    parts.push(`<rect x="${24 + i * 112}" y="67" width="10" height="10" rx="2" fill="${COLORS[i]}"/>`);
    parts.push(text(40 + i * 112, 76, name, { color: INK }));
  });
  for (let value = 0; value <= max; value += step) {
    parts.push(`<path d="M${PLOT.left} ${y(value)}H${PLOT.right}" stroke="${GRID}"/>`);
    parts.push(text(PLOT.left - 8, y(value) + 4, `${number(value)}${value === max ? ` ${unit}` : ''}`, { anchor: 'end' }));
  }
  draw(parts, y);
  parts.push('</svg>');
  return `${parts.join('\n')}\n`;
}

/** `groups` is a list of { label, values, limit }, with one value for each series. */
const columns = ({ groups, digits = 0, ...options }) =>
  frame(options, (parts, y) => {
    const slot = (PLOT.right - PLOT.left) / groups.length;
    const [width, gap] = [24, 22];
    groups.forEach(({ label, values, limit }, g) => {
      const middle = PLOT.left + slot * (g + 0.5);
      const start = middle - (values.length * width + (values.length - 1) * gap) / 2;
      values.forEach((value, i) => {
        const x = start + i * (width + gap);
        parts.push(column(x, y(value), width, COLORS[i]));
      });
      if (limit) {
        parts.push(`<path d="M${PLOT.left + slot * g} ${y(limit)}h${slot}" stroke="${MUTED}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
      }
      // A white edge keeps a number readable where it meets a line.
      parts.push('<g stroke="#ffffff" stroke-width="4" paint-order="stroke">');
      values.forEach((value, i) => {
        const x = start + i * (width + gap) + width / 2;
        parts.push(text(x, y(value) - 6, number(value, digits), { color: INK, anchor: 'middle' }));
      });
      parts.push('</g>');
      parts.push(text(middle, PLOT.bottom + 22, label, { color: INK, anchor: 'middle' }));
    });
  });

const lines = ({ rows, labels, ...options }) =>
  frame(options, (parts, y) => {
    const x = (i) => PLOT.left + 40 + (i * (PLOT.right - PLOT.left - 80)) / (labels.length - 1);
    rows.forEach((values, s) => {
      parts.push(`<path d="M${values.map((value, i) => `${x(i)} ${y(value)}`).join('L')}" fill="none" stroke="${COLORS[s]}" stroke-width="2" stroke-linejoin="round"/>`);
      values.forEach((value, i) =>
        parts.push(`<circle cx="${x(i)}" cy="${y(value)}" r="4.5" fill="${COLORS[s]}" stroke="#ffffff" stroke-width="2"/>`),
      );
      parts.push(text(x(labels.length - 1) + 10, y(values.at(-1)) + 4, number(values.at(-1)), { color: INK }));
    });
    labels.forEach((label, i) => parts.push(text(x(i), PLOT.bottom + 22, label, { color: INK, anchor: 'middle' })));
  });

const pick = (runs, match, value) =>
  median(runs.filter((run) => !run.error && Object.keys(match).every((key) => run[key] === match[key])).map(value));
const speed = readRuns(RESULTS, 'speed');
const phoneSpeed = readRuns(IPHONE, 'speed');
const memory = readRuns(RESULTS, 'memory');
const reopen = readRuns(RESULTS, 'reopen');
const js = readRuns(RESULTS, 'js');
const phoneJs = readRuns(IPHONE, 'js');

const charts = {
  speed: columns({
    title: 'Time to load a 60-minute MP3',
    subtitle: 'Seconds from the start of decoding to the last column. Median of 10 runs on the Mac and 5 on each phone.',
    series: ['SIMD build', 'Scalar build'],
    max: 10, step: 2, unit: 's', digits: 1,
    groups: [
      ...BROWSERS.map((browser) => [NAMES[browser], speed.filter((run) => run.browser === browser)]),
      ...PHONES.map((phone) => [phone, phoneSpeed.filter((run) => run.machine.model === phone)]),
    ].map(([label, runs]) => ({
      label,
      values: ['simd', 'scalar'].map((build) =>
        pick(runs, { build, file: '60min' }, (run) => run.result.timings.totalMs / 1000),
      ),
    })),
  }),
  js: columns({
    title: 'STFT time in WebAssembly and in plain JavaScript',
    subtitle: 'Milliseconds for each minute of audio, 60-minute MP3. Median of 5 runs. Lower is faster.',
    series: ['Wasm, SIMD', 'Wasm, scalar', 'JavaScript'],
    max: 80, step: 20, unit: 'ms',
    groups: [
      ...BROWSERS.map((browser) => [NAMES[browser], js.filter((run) => run.browser === browser)]),
      ...PHONES.map((model) => [model, phoneJs.filter((run) => run.machine.model === model)]),
    ].map(([label, runs]) => ({
      label,
      values: ['simd', 'scalar', 'js'].map((build) =>
        pick(runs, { build, file: '60min' }, ({ result: { timings } }) => timings.stftMs / timings.minutes),
      ),
    })),
  }),
  memory: columns({
    title: 'Peak memory added by a file',
    subtitle: 'MB above the same browser with spectrolite open and no file. Median of 5 runs. Dashed line: target for 1 hour.',
    series: Object.values(NAMES),
    max: 3000, step: 500, unit: 'MB',
    groups: [['60min', '1 hour', 1000], ['120min', '2 hours'], ['180min', '3 hours'], ['240min', '4 hours']].map(([file, label, limit]) => ({
      label,
      limit,
      values: BROWSERS.map((browser) =>
        pick(memory, { browser, file }, (run) => added(run.result.loads[0].peak, run)),
      ),
    })),
  }),
  reopen: lines({
    title: 'Memory after opening the 60-minute file five times',
    subtitle: 'MB added a few seconds after each load. Median of 5 runs.',
    series: Object.values(NAMES),
    max: 1200, step: 300, unit: 'MB',
    labels: [1, 2, 3, 4, 5].map((n) => `File ${n}`),
    rows: BROWSERS.map((browser) =>
      [0, 1, 2, 3, 4].map((i) => pick(reopen, { browser }, (run) => added(run.result.loads[i].settled, run))),
    ),
  }),
};

mkdirSync(`${ROOT}performance/charts`, { recursive: true });
for (const [name, svg] of Object.entries(charts)) writeFileSync(`${ROOT}performance/charts/${name}.svg`, svg);
