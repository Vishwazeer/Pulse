/**
 * Column store for log rows. One million rows cost ~20 MB:
 * ts 8 B + sev 1 B + src 1 B + tpl 2 B + a0 4 B + a1 4 B = 20 B per row.
 * Plain typed arrays, so the whole store is structured-cloneable between threads.
 */
export interface LogStore {
  count: number;
  capacity: number;
  ts: Float64Array;
  sev: Uint8Array;
  src: Uint8Array;
  tpl: Uint16Array;
  a0: Uint32Array;
  a1: Uint32Array;
}

/** A small run of rows produced by live mode, sent to both threads. */
export interface RowBatch {
  length: number;
  ts: Float64Array;
  sev: Uint8Array;
  src: Uint8Array;
  tpl: Uint16Array;
  a0: Uint32Array;
  a1: Uint32Array;
}

export const BYTES_PER_ROW = 8 + 1 + 1 + 2 + 4 + 4;

export function createStore(capacity: number): LogStore {
  return {
    count: 0,
    capacity,
    ts: new Float64Array(capacity),
    sev: new Uint8Array(capacity),
    src: new Uint8Array(capacity),
    tpl: new Uint16Array(capacity),
    a0: new Uint32Array(capacity),
    a1: new Uint32Array(capacity),
  };
}

function grow<T extends Float64Array | Uint8Array | Uint16Array | Uint32Array>(arr: T, capacity: number, make: (n: number) => T): T {
  const next = make(capacity);
  next.set(arr);
  return next;
}

/** Make room for `needed` rows in total. Doubles, so appends stay amortised O(1). */
export function ensureCapacity(store: LogStore, needed: number): void {
  if (needed <= store.capacity) return;
  let cap = Math.max(store.capacity, 1024);
  while (cap < needed) cap *= 2;
  store.ts = grow(store.ts, cap, (n) => new Float64Array(n));
  store.sev = grow(store.sev, cap, (n) => new Uint8Array(n));
  store.src = grow(store.src, cap, (n) => new Uint8Array(n));
  store.tpl = grow(store.tpl, cap, (n) => new Uint16Array(n));
  store.a0 = grow(store.a0, cap, (n) => new Uint32Array(n));
  store.a1 = grow(store.a1, cap, (n) => new Uint32Array(n));
  store.capacity = cap;
}

export function createBatch(length: number): RowBatch {
  return {
    length,
    ts: new Float64Array(length),
    sev: new Uint8Array(length),
    src: new Uint8Array(length),
    tpl: new Uint16Array(length),
    a0: new Uint32Array(length),
    a1: new Uint32Array(length),
  };
}

/** Append a batch; returns the store index of the first appended row. */
export function appendBatch(store: LogStore, batch: RowBatch): number {
  const start = store.count;
  ensureCapacity(store, start + batch.length);
  store.ts.set(batch.ts.subarray(0, batch.length), start);
  store.sev.set(batch.sev.subarray(0, batch.length), start);
  store.src.set(batch.src.subarray(0, batch.length), start);
  store.tpl.set(batch.tpl.subarray(0, batch.length), start);
  store.a0.set(batch.a0.subarray(0, batch.length), start);
  store.a1.set(batch.a1.subarray(0, batch.length), start);
  store.count = start + batch.length;
  return start;
}

/** Independent copy, trimmed to `count` plus `headroom` rows. */
export function cloneStore(store: LogStore, headroom = 0): LogStore {
  const cap = store.count + headroom;
  const copy = createStore(cap);
  copy.ts.set(store.ts.subarray(0, store.count));
  copy.sev.set(store.sev.subarray(0, store.count));
  copy.src.set(store.src.subarray(0, store.count));
  copy.tpl.set(store.tpl.subarray(0, store.count));
  copy.a0.set(store.a0.subarray(0, store.count));
  copy.a1.set(store.a1.subarray(0, store.count));
  copy.count = store.count;
  return copy;
}
