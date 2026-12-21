import type { Tick } from './axes';

const LEFT = 64;
const RIGHT = 32;
const TOP = 12;
const BOTTOM = 32;

export interface Picture {
  /** WebGL canvas, drawn earlier in the same task so that its pixels are still there. */
  plot: HTMLCanvasElement;
  /** Device pixels per CSS pixel. */
  scale: number;
  time: Tick[];
  frequency: Tick[];
}

/**
 * Adds axes to the current view and encodes it as a PNG.
 * The spectrogram pixels come from WebGL. Canvas 2D only places them and draws the labels.
 */
export function toPng({ plot, scale, time, frequency }: Picture): Promise<Blob> {
  const width = plot.width / scale;
  const height = plot.height / scale;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((LEFT + width + RIGHT) * scale);
  canvas.height = Math.round((TOP + height + BOTTOM) * scale);
  const context = canvas.getContext('2d')!;
  const css = getComputedStyle(document.documentElement);
  context.scale(scale, scale);
  context.fillStyle = css.getPropertyValue('--paper');
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(plot, LEFT, TOP, width, height);

  context.fillStyle = css.getPropertyValue('--ink');
  context.font = `12px ${css.fontFamily}`;
  context.textAlign = 'center';
  context.textBaseline = 'top';
  for (const { position, label } of time) {
    const x = LEFT + position * width;
    context.fillRect(x - 0.5, TOP + height, 1, 6);
    context.fillText(label, x, TOP + height + 10);
  }
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (const { position, label } of frequency) {
    const y = TOP + (1 - position) * height;
    context.fillRect(LEFT - 6, y - 0.5, 6, 1);
    context.fillText(label, LEFT - 10, y);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('the image could not be encoded'));
    }, 'image/png');
  });
}

export function download(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Safari starts the download after the click event has finished.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
