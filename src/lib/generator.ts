import { hash32, mulberry32 } from './rng';
import { SOURCES, TEMPLATES } from './schema';
import { createBatch, createStore, type LogStore, type RowBatch } from './store';

export interface GenerateOptions {
  count: number;
  seed: number;
  /** Timestamp (ms) of the last generated row. */
  endTime: number;
  /** How much history the rows span, in ms. Default 24 h. */
  spanMs?: number;
  /** Extra capacity reserved for live appends. */
  headroom?: number;
}

const SOURCE_INDEX = new Map<string, number>(SOURCES.map((s, i) => [s, i]));
const TPL_SOURCES = TEMPLATES.map((t) => Uint8Array.from(t.sources.map((s) => SOURCE_INDEX.get(s) ?? 0)));

function cumulative(weights: number[]): Float64Array {
  const out = new Float64Array(weights.length);
  let sum = 0;
  weights.forEach((w, i) => {
    sum += w;
    out[i] = sum;
  });
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

const CUM_NORMAL = cumulative(TEMPLATES.map((t) => t.w));
const CUM_INCIDENT = cumulative(TEMPLATES.map((t) => t.wi));

function pick(cum: Float64Array, r: number): number {
  // Binary search over ~45 entries.
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cum[mid] < r) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface Incident {
  center: number; // 0..1 along the timeline
  width: number;
}

/** Incident windows are a function of the seed, so the histogram shape is reproducible. */
export function incidentsFor(seed: number): Incident[] {
  const rand = mulberry32(hash32(seed ^ 0xa11ce));
  const n = 5 + Math.floor(rand() * 3);
  return Array.from({ length: n }, () => ({ center: 0.04 + rand() * 0.92, width: 0.003 + rand() * 0.012 }));
}

export function intensityAt(incidents: Incident[], frac: number): number {
  let best = 0;
  for (const inc of incidents) {
    const z = (frac - inc.center) / inc.width;
    const v = Math.exp(-z * z);
    if (v > best) best = v;
  }
  return best * 0.85;
}

interface RowOut {
  sev: Uint8Array;
  src: Uint8Array;
  tpl: Uint16Array;
  a0: Uint32Array;
  a1: Uint32Array;
}

/**
 * Fill row `at` of `out` with the row whose global index is `index`.
 * Every row is a pure function of (seed, index, intensity) — rows can be regenerated alone.
 * Returns a jitter value in [0, 1) for the caller's timestamp.
 */
export function writeRow(out: RowOut, at: number, seed: number, index: number, intensity: number): number {
  const rand = mulberry32(hash32((seed ^ hash32(index + 0x9e3779b9)) >>> 0));
  const tpl = pick(rand() < intensity ? CUM_INCIDENT : CUM_NORMAL, rand());
  const srcs = TPL_SOURCES[tpl];
  out.tpl[at] = tpl;
  out.sev[at] = TEMPLATES[tpl].sev;
  out.src[at] = srcs[Math.floor(rand() * srcs.length)];
  out.a0[at] = (rand() * 4294967296) >>> 0;
  out.a1[at] = (rand() * 4294967296) >>> 0;
  return rand();
}

export type ProgressFn = (done: number, total: number) => void;

/** Traffic rate along the timeline: a daily swell plus bursts during incidents. */
export function rateAt(incidents: Incident[], frac: number, phase: number): number {
  return 1 + 0.45 * Math.sin(2 * Math.PI * (frac + phase)) + 2.2 * intensityAt(incidents, frac);
}

const GRID = 4096;

export function generateLogs(opts: GenerateOptions, onProgress?: ProgressFn, chunk = 50_000): LogStore {
  const { count, seed, endTime } = opts;
  const span = opts.spanMs ?? 24 * 60 * 60 * 1000;
  const store = createStore(count + (opts.headroom ?? 0));
  const incidents = incidentsFor(seed);
  const phase = mulberry32(seed)();
  const start = endTime - span;

  // Cumulative traffic over a fine grid; rows are placed by inverting it, so busy periods get more rows.
  const cum = new Float64Array(GRID + 1);
  for (let g = 0; g < GRID; g++) cum[g + 1] = cum[g] + rateAt(incidents, (g + 0.5) / GRID, phase);
  const totalRate = cum[GRID];

  let g = 0;
  for (let i = 0; i < count; i++) {
    const jitter = hash32((seed * 31) ^ hash32(i)) / 4294967296;
    // u increases with i, so the walk along the grid only moves forward and timestamps stay sorted.
    const u = ((i + jitter * 0.9) / count) * totalRate;
    while (g < GRID - 1 && cum[g + 1] < u) g++;
    const frac = (g + (u - cum[g]) / (cum[g + 1] - cum[g])) / GRID;
    writeRow(store, i, seed, i, intensityAt(incidents, frac));
    store.ts[i] = Math.floor(start + frac * span);
    if (onProgress && (i + 1) % chunk === 0) onProgress(i + 1, count);
  }
  store.count = count;
  onProgress?.(count, count);
  return store;
}

/** Rows for live mode: same row model, timestamps at `now`, a low steady background of incident traffic. */
export function makeLiveBatch(seed: number, startIndex: number, n: number, now: number, lastTs: number): RowBatch {
  const batch = createBatch(n);
  let ts = Math.max(now, lastTs);
  for (let k = 0; k < n; k++) {
    const jitter = writeRow(batch, k, seed, startIndex + k, 0.12);
    ts += Math.floor(jitter * 4);
    batch.ts[k] = ts;
  }
  return batch;
}
