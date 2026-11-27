import { haystackAt } from './format';
import {
  canNarrow,
  compileQuery,
  computeHistogram,
  EMPTY_QUERY,
  OPEN_FILTER,
  passesFilter,
  searchIndices,
  sliceByTime,
  type Filter,
  type Histogram,
  type Matcher,
  type Query,
  type TimeRange,
} from './search';
import { appendBatch, type LogStore, type RowBatch } from './store';

export interface SearchOutcome {
  ok: boolean;
  error?: string;
  /** Rows matching query + filter, before the time range. */
  total: number;
  ms: number;
  /** Scanned only the previous result set. */
  narrowed: boolean;
  /** Query and filter unchanged; nothing was scanned. */
  cached: boolean;
}

const sameQuery = (a: Query, b: Query) => a.text === b.text && a.regex === b.regex && a.caseSensitive === b.caseSensitive;
const sameFilter = (a: Filter, b: Filter) => a.sevMask === b.sevMask && a.srcMask === b.srcMask;

/**
 * Owns a store and the current result set. The worker runs one (Optimized);
 * the main thread runs another for Naive mode, so both modes use the same logic.
 */
export class LogEngine {
  readonly store: LogStore;
  private query: Query = EMPTY_QUERY;
  private filter: Filter = OPEN_FILTER;
  private matcher: Matcher | null = null;
  private base: Uint32Array = new Uint32Array(0);
  private baseLen = 0;
  private searched = false;

  constructor(store: LogStore) {
    this.store = store;
  }

  get total(): number {
    return this.baseLen;
  }

  search(query: Query, filter: Filter): SearchOutcome {
    const t = performance.now();
    if (this.searched && sameQuery(query, this.query) && sameFilter(filter, this.filter)) {
      return { ok: true, total: this.baseLen, ms: 0, narrowed: false, cached: true };
    }
    const compiled = compileQuery(query);
    if (!compiled.ok) return { ok: false, error: compiled.error, total: this.baseLen, ms: 0, narrowed: false, cached: true };
    const narrowed = this.searched && canNarrow(this.query, query, this.filter, filter);
    const candidates = narrowed ? this.base.subarray(0, this.baseLen) : null;
    const result = searchIndices(this.store, compiled.matcher, filter, candidates);
    this.base = result;
    this.baseLen = result.length;
    this.query = query;
    this.filter = filter;
    this.matcher = compiled.matcher;
    this.searched = true;
    return { ok: true, total: this.baseLen, ms: performance.now() - t, narrowed, cached: false };
  }

  /** Current results inside the time range. A view, not a copy. */
  view(range: TimeRange | null): Uint32Array {
    const [lo, hi] = sliceByTime(this.store, this.base, this.baseLen, range);
    return this.base.subarray(lo, hi);
  }

  histogram(bins: number): Histogram {
    return computeHistogram(this.store, this.base, this.baseLen, bins);
  }

  /**
   * Add rows. With `store` false the rows are already in the store (shared with a caller).
   * Returns the store indices of the new rows that match the current query and filter.
   */
  appendRows(batch: RowBatch, opts: { write?: boolean } = {}): Uint32Array {
    const start = opts.write === false ? this.store.count - batch.length : appendBatch(this.store, batch);
    if (!this.searched) return new Uint32Array(0);
    const fresh = new Uint32Array(batch.length);
    let n = 0;
    for (let i = start; i < start + batch.length; i++) {
      if (!passesFilter(this.store, i, this.filter)) continue;
      if (this.matcher && !this.matcher.test(haystackAt(this.store, i))) continue;
      fresh[n++] = i;
    }
    if (n > 0) {
      if (this.baseLen + n > this.base.length) {
        const grown = new Uint32Array(Math.max(1024, (this.baseLen + n) * 2));
        grown.set(this.base.subarray(0, this.baseLen));
        this.base = grown;
      }
      this.base.set(fresh.subarray(0, n), this.baseLen);
      this.baseLen += n;
    }
    return fresh.slice(0, n);
  }

  /** Highlight ranges (offsets into `source message`) for the given store rows. */
  highlight(rows: ArrayLike<number>): number[][] {
    const out: number[][] = [];
    for (let k = 0; k < rows.length; k++) {
      out.push(this.matcher ? this.matcher.ranges(haystackAt(this.store, rows[k])) : []);
    }
    return out;
  }
}
