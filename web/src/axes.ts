import { frequencyToY, type FrequencyScale } from './frequency';

export interface Tick {
  /** 0..1 along the axis, from the left or from the bottom. */
  position: number;
  label: string;
}

const TIME_STEPS = [
  0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600,
];
const HZ_STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10_000];
const LOG_HZ = [50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000];

export function formatTime(seconds: number, decimals = 0): string {
  // Round first, so that 59.99 becomes 1:00 and not 0:60.
  const unit = 10 ** decimals;
  const rounded = Math.round(seconds * unit) / unit;
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const rest = (rounded % 60).toFixed(decimals).padStart(decimals ? decimals + 3 : 2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export function timeTicks(start: number, span: number, widthPx: number): Tick[] {
  const minStep = (span / widthPx) * 90;
  const step = TIME_STEPS.find((s) => s >= minStep) ?? Math.ceil(minStep / 3600) * 3600;
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  const ticks: Tick[] = [];
  for (let i = Math.ceil(start / step); i * step <= start + span; i++) {
    ticks.push({ position: (i * step - start) / span, label: formatTime(i * step, decimals) });
  }
  return ticks;
}

export function frequencyTicks(scale: FrequencyScale, heightPx: number): Tick[] {
  let values = LOG_HZ;
  if (!scale.log) {
    const minStep = (scale.maxHz / heightPx) * 36;
    const step = HZ_STEPS.find((s) => s >= minStep) ?? 20_000;
    values = Array.from({ length: Math.floor(scale.maxHz / step) + 1 }, (_, i) => i * step);
  }
  return values
    .filter((hz) => hz >= scale.minHz && hz <= scale.maxHz)
    .map((hz) => ({
      position: frequencyToY(scale, hz),
      label: hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`,
    }));
}

/** Replaces an axis element's ticks. `side` is the CSS property that positions them. */
export function renderTicks(axis: HTMLElement, ticks: Tick[], side: 'left' | 'bottom'): void {
  axis.replaceChildren(
    ...ticks.map(({ position, label }) => {
      const tick = document.createElement('span');
      tick.style[side] = `${position * 100}%`;
      tick.textContent = label;
      return tick;
    }),
  );
}
