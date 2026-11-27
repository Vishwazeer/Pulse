import { useCallback, useEffect, useRef, useState } from 'react';
import { LogEngine } from '../lib/engine';
import { makeLiveBatch } from '../lib/generator';
import { setMetrics } from '../lib/metrics';
import { compileQuery, EMPTY_QUERY, OPEN_FILTER, searchIndices, type Filter, type Histogram, type Query, type TimeRange } from '../lib/search';
import type { LogStore } from '../lib/store';
import { Comlink, getWorker } from '../lib/workerClient';
import { useDebounced } from './useDebounced';

export type Mode = 'optimized' | 'naive';

export const ROW_COUNT = 1_000_000;
export const SEED = 0x5eed;
export const BINS = 160;
export const NAIVE_CAP = 20_000;
export const DEBOUNCE_MS = 150;
const LIVE_TICK_MS = 100; // 5 rows per tick: ~50 lines/s
const HEADROOM = 200_000;

export interface Results {
  /** Store indices of visible rows; only the first `len` entries are valid. */
  buf: Uint32Array;
  len: number;
  /** Changes on every new search, so lists can reset scroll and selection. */
  key: number;
}

export interface SearchInfo {
  total: number;
  ms: number | null;
  where: 'worker' | 'main thread';
  error: string | null;
  narrowed: boolean;
  pending: boolean;
}

export interface BenchRow {
  query: string;
  matches: number;
  mainMs: number;
  workerMs: number;
}

const BENCH_QUERIES: Query[] = [
  { text: 'failed password', regex: false, caseSensitive: false },
  { text: '203\\.0\\.113\\.\\d+ port (22|443)', regex: true, caseSensitive: false },
  { text: 'snapshot', regex: false, caseSensitive: false },
];

let generation: Promise<LogStore> | null = null;

function requestKey(mode: Mode, q: Query, f: Filter, r: TimeRange | null): string {
  return `${mode}|${q.regex ? 1 : 0}${q.caseSensitive ? 1 : 0}|${f.sevMask}|${f.srcMask}|${r ? `${r.from}-${r.to}` : ''}|${q.text}`;
}

export function useLogExplorer() {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [progress, setProgress] = useState({ done: 0, total: ROW_COUNT });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [store, setStore] = useState<LogStore | null>(null);
  const mainEngine = useRef<LogEngine | null>(null);

  const [mode, setMode] = useState<Mode>('optimized');
  const [query, setQuery] = useState<Query>(EMPTY_QUERY);
  const debouncedQuery = useDebounced(query, DEBOUNCE_MS);
  const [filter, setFilter] = useState<Filter>(OPEN_FILTER);
  const [range, setRange] = useState<TimeRange | null>(null);
  const [results, setResults] = useState<Results>({ buf: new Uint32Array(0), len: 0, key: 0 });
  const [histogram, setHistogram] = useState<Histogram | null>(null);
  const [info, setInfo] = useState<Omit<SearchInfo, 'pending'>>({ total: 0, ms: null, where: 'worker', error: null, narrowed: false });
  /** Key of the last request whose answer has arrived; while it differs from the current one, a search is pending. */
  const [appliedKey, setAppliedKey] = useState('');
  const [live, setLive] = useState(false);
  const [rowCount, setRowCount] = useState(0);

  const modeRef = useRef(mode);
  const rangeRef = useRef(range);
  useEffect(() => {
    modeRef.current = mode;
    rangeRef.current = range;
  }, [mode, range]);

  // 1. Generate a million rows off the main thread.
  useEffect(() => {
    const endTime = Math.floor(Date.now() / 60000) * 60000;
    generation ??= getWorker().generate(
      { count: ROW_COUNT, seed: SEED, endTime, headroom: HEADROOM },
      Comlink.proxy((done: number, total: number) => setProgress({ done, total })),
    );
    let cancelled = false;
    generation
      .then((s) => {
        if (cancelled) return;
        mainEngine.current = new LogEngine(s);
        setStore(s);
        setRowCount(s.count);
        setProgress({ done: s.count, total: s.count });
        setPhase('ready');
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : String(e));
        setPhase('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Search whenever the debounced query, filters, range or mode change.
  useEffect(() => {
    if (phase !== 'ready' || !store) return;
    let stale = false;
    const key = requestKey(mode, debouncedQuery, filter, range);

    const apply = (indices: Uint32Array, hist: Histogram, total: number, ms: number, narrowed: boolean, where: SearchInfo['where']) => {
      setResults((prev) => ({ buf: indices, len: indices.length, key: prev.key + 1 }));
      setHistogram(hist);
      setInfo({ total, ms, where, error: null, narrowed });
      setAppliedKey(key);
      setMetrics({ searchMs: ms, searchWhere: where });
    };

    if (mode === 'optimized') {
      getWorker()
        .search({ query: debouncedQuery, filter, range, bins: BINS })
        .then(({ outcome, indices, histogram: hist }) => {
          if (stale) return;
          if (!outcome.ok) {
            setInfo((i) => ({ ...i, error: outcome.error ?? 'Invalid query' }));
            setAppliedKey(key);
            return;
          }
          apply(indices, hist, outcome.total, outcome.ms, outcome.narrowed, 'worker');
        });
    } else {
      // Naive: the same engine, run synchronously on the main thread. The UI freezes for the duration.
      const engine = mainEngine.current!;
      const outcome = engine.search(debouncedQuery, filter);
      if (!outcome.ok) {
        setInfo((i) => ({ ...i, error: outcome.error ?? 'Invalid query' }));
        setAppliedKey(key);
      } else {
        apply(engine.view(range).slice(), engine.histogram(BINS), outcome.total, outcome.ms, outcome.narrowed, 'main thread');
      }
    }
    return () => {
      stale = true;
    };
  }, [phase, store, mode, debouncedQuery, filter, range]);

  const appendResults = useCallback((fresh: Uint32Array) => {
    if (fresh.length === 0) return;
    setResults((prev) => {
      const need = prev.len + fresh.length;
      let buf = prev.buf;
      if (need > buf.length) {
        buf = new Uint32Array(Math.max(1024, need * 2));
        buf.set(prev.buf.subarray(0, prev.len));
      }
      buf.set(fresh, prev.len);
      return { buf, len: need, key: prev.key };
    });
  }, []);

  // 3. Live mode: ~50 lines/s, appended to both threads' stores.
  useEffect(() => {
    if (!live || phase !== 'ready' || !store) return;
    const id = setInterval(() => {
      const engine = mainEngine.current!;
      const s = engine.store;
      const n = 4 + Math.floor(Math.random() * 3);
      const batch = makeLiveBatch(SEED, s.count, n, Date.now(), s.ts[s.count - 1]);
      const fresh = engine.appendRows(batch);
      setRowCount(s.count);
      const r = rangeRef.current;
      if (modeRef.current === 'naive') {
        appendResults(r ? fresh.filter((i) => s.ts[i] >= r.from && s.ts[i] < r.to) : fresh);
        setHistogram(engine.histogram(BINS));
        setInfo((i) => ({ ...i, total: engine.total }));
      } else {
        void getWorker()
          .append(batch, r, BINS)
          .then((res) => {
            appendResults(res.indices);
            setHistogram(res.histogram);
            setInfo((i) => ({ ...i, total: res.total }));
          });
      }
    }, LIVE_TICK_MS);
    return () => clearInterval(id);
  }, [live, phase, store, appendResults]);

  const runBenchmark = useCallback(async (): Promise<BenchRow[]> => {
    const s = mainEngine.current?.store;
    if (!s) return [];
    const worker = await getWorker().benchmark(BENCH_QUERIES);
    return BENCH_QUERIES.map((q, k) => {
      const t = performance.now();
      const c = compileQuery(q);
      const matches = c.ok ? searchIndices(s, c.matcher, OPEN_FILTER).length : 0;
      return { query: q.text, matches, mainMs: performance.now() - t, workerMs: worker[k].ms };
    });
  }, []);

  const pending = phase === 'ready' && (query !== debouncedQuery || appliedKey !== requestKey(mode, debouncedQuery, filter, range));

  return {
    phase,
    progress,
    loadError,
    store,
    rowCount,
    mode,
    setMode,
    query,
    setQuery,
    debouncedQuery,
    filter,
    setFilter,
    range,
    setRange,
    results,
    histogram,
    info: { ...info, pending } as SearchInfo,
    live,
    setLive,
    runBenchmark,
  };
}

export type Explorer = ReturnType<typeof useLogExplorer>;
