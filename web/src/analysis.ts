import type { LoadRequest, WorkerRequest, WorkerResponse } from './protocol';

type Handlers = {
  [T in WorkerResponse['type']]: (message: Extract<WorkerResponse, { type: T }>) => void;
};

/** Main-thread side of the worker protocol. Only replies for the latest file reach the handlers. */
export class Analysis {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private id = 0;

  constructor(handlers: Handlers) {
    this.worker.addEventListener('message', ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.id !== this.id) return;
      // Looked up by the message's own type, so the handler always matches.
      (handlers[data.type] as (message: WorkerResponse) => void)(data);
      if (data.type === 'block') this.send({ type: 'ack', id: data.id });
    });
    this.worker.addEventListener('error', () => {
      handlers.error({ type: 'error', id: this.id, message: 'the analysis worker could not start' });
    });
  }

  load(file: File, options: Pick<LoadRequest, 'build' | 'backend'>): void {
    this.id += 1;
    this.send({ type: 'load', id: this.id, file, ...options });
  }

  private send(request: WorkerRequest): void {
    this.worker.postMessage(request);
  }
}
