/** Lowest frequency on the log scale, where 0 Hz would be infinitely far down. */
const LOG_FLOOR_HZ = 30;

/** Maps frequency to height, 0 at the bottom of the plot and 1 at the top. */
export interface FrequencyScale {
  log: boolean;
  minHz: number;
  maxHz: number;
}

export function frequencyScale(log: boolean, sampleRate: number): FrequencyScale {
  return { log, minHz: log ? LOG_FLOOR_HZ : 0, maxHz: sampleRate / 2 };
}

export function frequencyToY({ log, minHz, maxHz }: FrequencyScale, hz: number): number {
  return log ? Math.log(hz / minHz) / Math.log(maxHz / minHz) : hz / maxHz;
}
