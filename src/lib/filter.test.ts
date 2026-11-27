import { describe, expect, it } from 'vitest';
import { LogEngine } from './engine';
import { generateLogs, makeLiveBatch } from './generator';
import { SEVERITIES, SOURCES, SEV_COUNT } from './schema';
import { cloneStore, ensureCapacity, createStore } from './store';
import { computeHistogram, OPEN_FILTER, passesFilter, searchIndices, severityTotals, sliceByTime, type Filter } from './search';

const END = Date.UTC(2026, 5, 1);
const base = generateLogs({ count: 25_000, seed: 3, endTime: END });

const sev = (name: (typeof SEVERITIES)[number]) => SEVERITIES.indexOf(name);
const src = (name: (typeof SOURCES)[number]) => SOURCES.indexOf(name);

describe('filters', () => {
  it('keeps only enabled severities', () => {
    const filter: Filter = { ...OPEN_FILTER, sevMask: (1 << sev('ERROR')) | (1 << sev('CRIT')) };
    const idx = searchIndices(base, null, filter);
    expect(idx.length).toBeGreaterThan(0);
    for (const i of idx) expect([sev('ERROR'), sev('CRIT')]).toContain(base.sev[i]);
  });

  it('keeps only enabled sources', () => {
    const filter: Filter = { ...OPEN_FILTER, srcMask: 1 << src('edge-proxy') };
    const idx = searchIndices(base, null, filter);
    expect(idx.length).toBeGreaterThan(0);
    for (const i of idx) expect(base.src[i]).toBe(src('edge-proxy'));
  });

  it('returns nothing when every source is off', () => {
    expect(searchIndices(base, null, { ...OPEN_FILTER, srcMask: 0 }).length).toBe(0);
  });

  it('agrees with passesFilter row by row', () => {
    const filter: Filter = { sevMask: 0b00110, srcMask: 0b1010101010101010 };
    const idx = new Set(searchIndices(base, null, filter));
    for (let i = 0; i < base.count; i += 7) expect(idx.has(i)).toBe(passesFilter(base, i, filter));
  });
});

describe('time range', () => {
  it('slices sorted indices by timestamp with binary search', () => {
    const idx = searchIndices(base, null, OPEN_FILTER);
    const from = base.ts[5000];
    const to = base.ts[9000];
    const [lo, hi] = sliceByTime(base, idx, idx.length, { from, to });
    for (let k = lo; k < hi; k++) {
      expect(base.ts[idx[k]]).toBeGreaterThanOrEqual(from);
      expect(base.ts[idx[k]]).toBeLessThan(to);
    }
    if (lo > 0) expect(base.ts[idx[lo - 1]]).toBeLessThan(from);
    if (hi < idx.length) expect(base.ts[idx[hi]]).toBeGreaterThanOrEqual(to);
  });

  it('is a no-op without a range', () => {
    const idx = searchIndices(base, null, OPEN_FILTER);
    expect(sliceByTime(base, idx, idx.length, null)).toEqual([0, idx.length]);
  });
});

describe('histogram', () => {
  it('counts every row exactly once', () => {
    const idx = searchIndices(base, null, OPEN_FILTER);
    const h = computeHistogram(base, idx, idx.length, 100);
    expect(h.counts.length).toBe(100 * SEV_COUNT);
    expect(severityTotals(h).reduce((a, b) => a + b, 0)).toBe(base.count);
    const errors = Array.from(base.sev).filter((s) => s === sev('ERROR')).length;
    expect(severityTotals(h)[sev('ERROR')]).toBe(errors);
  });
});

describe('LogEngine', () => {
  it('adds matching live rows to the result set', () => {
    const engine = new LogEngine(cloneStore(base, 100));
    engine.search({ text: '', regex: false, caseSensitive: false }, { ...OPEN_FILTER, sevMask: 1 << sev('INFO') });
    const before = engine.total;
    const batch = makeLiveBatch(3, engine.store.count, 50, END + 1000, END);
    const fresh = engine.appendRows(batch);
    expect(engine.store.count).toBe(base.count + 50);
    for (const i of fresh) expect(engine.store.sev[i]).toBe(sev('INFO'));
    expect(engine.total).toBe(before + fresh.length);
  });

  it('returns a cached outcome for an unchanged query', () => {
    const engine = new LogEngine(cloneStore(base));
    const q = { text: 'denied', regex: false, caseSensitive: false };
    expect(engine.search(q, OPEN_FILTER).cached).toBe(false);
    expect(engine.search(q, OPEN_FILTER).cached).toBe(true);
    expect(engine.search({ ...q, text: 'denied create' }, OPEN_FILTER).narrowed).toBe(true);
  });

  it('keeps the old results when the regex is invalid', () => {
    const engine = new LogEngine(cloneStore(base));
    engine.search({ text: 'root', regex: false, caseSensitive: false }, OPEN_FILTER);
    const total = engine.total;
    const out = engine.search({ text: '(', regex: true, caseSensitive: false }, OPEN_FILTER);
    expect(out.ok).toBe(false);
    expect(engine.total).toBe(total);
  });
});

describe('store growth', () => {
  it('doubles capacity and keeps data', () => {
    const s = createStore(2);
    s.ts[0] = 5;
    s.count = 1;
    ensureCapacity(s, 3000);
    expect(s.capacity).toBeGreaterThanOrEqual(3000);
    expect(s.ts[0]).toBe(5);
  });
});
