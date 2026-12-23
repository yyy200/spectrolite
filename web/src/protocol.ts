/** Messages between the main thread and the analysis worker. */

export interface Layout {
  hop: number;
  bins: number;
  /** Decibels covered by one byte: 0 is -rangeDb, 255 is 0 dBFS. */
  rangeDb: number;
  tileWidth: number;
  levels: number;
  /** Columns of level n averaged into one column of level n + 1. */
  levelFactor: number;
}

export interface LoadRequest {
  type: 'load';
  /** Echoed in every response, so that replies for a replaced file can be ignored. */
  id: number;
  file: File;
  /** 'auto' checks for SIMD support. */
  build: 'auto' | WasmBuild;
  /** 'webgpu' falls back to wasm if the build doesn't have it or it doesn't work here. */
  backend: 'wasm' | 'webgpu';
}

/** Sent once per block after it has been used. Keeps the worker from running far ahead. */
export interface BlockAck {
  type: 'ack';
  id: number;
}

export type WorkerRequest = LoadRequest | BlockAck;

export type WasmBuild = 'simd' | 'scalar';

/** What runs the STFT, as shown to the user. */
export type BackendName = 'wasm SIMD' | 'wasm' | 'WebGPU';

/** The audio stream was found. Sent before any block. */
export interface OpenedMessage {
  type: 'opened';
  id: number;
  sampleRate: number;
  layout: Layout;
}

/** Finished columns for part of one tile, as `bins` rows of `width` bytes, lowest frequency first. */
export interface BlockMessage {
  type: 'block';
  id: number;
  level: number;
  start: number;
  width: number;
  data: Uint8Array<ArrayBuffer>;
}

/** Which backend is in use. Only sent by builds with WebGPU. */
export interface BackendMessage {
  type: 'backend';
  id: number;
  name: BackendName;
}

export interface ProgressMessage {
  type: 'progress';
  id: number;
  bytesRead: number;
  totalBytes: number;
  decodedSamples: number;
  /** From the file's header if present, otherwise extrapolated from what has been read. */
  estimatedSamples: number;
}

export interface Timings {
  build: WasmBuild;
  /** What finished the STFT. Only set by builds with WebGPU. */
  backend?: BackendName;
  minutes: number;
  decodeMs: number;
  stftMs: number;
  /** Wall time from the request to the first block, and to the end. */
  firstBlockMs: number;
  totalMs: number;
}

export interface DoneMessage {
  type: 'done';
  id: number;
  samples: number;
  timings: Timings;
}

export interface ErrorMessage {
  type: 'error';
  id: number;
  message: string;
}

export type WorkerResponse =
  | OpenedMessage
  | BlockMessage
  | BackendMessage
  | ProgressMessage
  | DoneMessage
  | ErrorMessage;
