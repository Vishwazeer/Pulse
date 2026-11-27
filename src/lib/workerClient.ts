import * as Comlink from 'comlink';
import type { WorkerApi } from '../worker/logs.worker';

let remote: Comlink.Remote<WorkerApi> | null = null;

export function getWorker(): Comlink.Remote<WorkerApi> {
  if (!remote) {
    const worker = new Worker(new URL('../worker/logs.worker.ts', import.meta.url), { type: 'module', name: 'pulse-logs' });
    remote = Comlink.wrap<WorkerApi>(worker);
  }
  return remote;
}

export { Comlink };
