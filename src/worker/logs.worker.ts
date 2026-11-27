/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import { LogEngine, type SearchOutcome } from '../lib/engine';
import { generateLogs, type GenerateOptions } from '../lib/generator';
import { compileQuery, searchIndices, OPEN_FILTER, type Filter, type Histogram, type Query, type TimeRange } from '../lib/search';
import { cloneStore, type LogStore, type RowBatch } from '../lib/store';

let engine: LogEngine | null = null;

function requireEngine(): LogEngine {
  if (!engine) throw new Error('Logs not generated yet');
  return engine;
}

function storeBuffers(s: LogStore): Transferable[] {
  return [s.ts.buffer, s.sev.buffer, s.src.buffer, s.tpl.buffer, s.a0.buffer, s.a1.buffer] as Transferable[];
}

export interface SearchRequest {
  query: Query;
  filter: Filter;
  range: TimeRange | null;
  bins: number;
}

export interface SearchResponse {
  outcome: SearchOutcome;
  indices: Uint32Array;
  histogram: Histogram;
}

export interface AppendResponse {
  /** New matching rows that also fall inside the time range. */
  indices: Uint32Array;
  histogram: Histogram;
  total: number;
}

export interface BenchResult {
  query: string;
  ms: number;
  matches: number;
}

const api = {
  /** Generate rows here, keep the original, hand the main thread a copy (transferred, not cloned twice). */
  generate(opts: GenerateOptions, onProgress?: (done: number, total: number) => void): LogStore {
    const t = performance.now();
    const store = generateLogs(opts, onProgress ? (d, n) => void onProgress(d, n) : undefined);
    engine = new LogEngine(store);
    const copy = cloneStore(store, opts.headroom ?? 0);
    console.info(`[pulse] generated ${store.count} rows in ${(performance.now() - t).toFixed(0)} ms`);
    return Comlink.transfer(copy, storeBuffers(copy));
  },

  search(req: SearchRequest): SearchResponse {
    const e = requireEngine();
    const outcome = e.search(req.query, req.filter);
    const indices = e.view(req.range).slice();
    const histogram = e.histogram(req.bins);
    return Comlink.transfer({ outcome, indices, histogram }, [indices.buffer, histogram.counts.buffer]);
  },

  append(batch: RowBatch, range: TimeRange | null, bins: number): AppendResponse {
    const e = requireEngine();
    const fresh = e.appendRows(batch);
    let indices = fresh;
    if (range) {
      indices = fresh.filter((i) => e.store.ts[i] >= range.from && e.store.ts[i] < range.to);
    }
    const histogram = e.histogram(bins);
    return Comlink.transfer({ indices, histogram, total: e.total }, [indices.buffer, histogram.counts.buffer]);
  },

  highlight(rows: Uint32Array): number[][] {
    return requireEngine().highlight(rows);
  },

  /** Time a fixed set of full scans, without touching the live result set. */
  benchmark(queries: Query[]): BenchResult[] {
    const e = requireEngine();
    return queries.map((q) => {
      const t = performance.now();
      const c = compileQuery(q);
      const matches = c.ok ? searchIndices(e.store, c.matcher, OPEN_FILTER).length : 0;
      return { query: q.text, ms: performance.now() - t, matches };
    });
  },
};

export type WorkerApi = typeof api;

Comlink.expose(api);
