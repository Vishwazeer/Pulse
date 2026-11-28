import { ALL_SEVERITIES_MASK, ALL_SOURCES_MASK, SEV_COUNT } from './schema';
import { haystackAt } from './format';
import type { LogStore } from './store';

export interface Query {
  text: string;
  regex: boolean;
  caseSensitive: boolean;
}

export interface Filter {
  /** Bit i set = severity i visible. */
  sevMask: number;
  /** Bit i set = source i visible. */
  srcMask: number;
}

export interface TimeRange {
  from: number;
  to: number;
}

export const EMPTY_QUERY: Query = { text: '', regex: false, caseSensitive: false };
export const OPEN_FILTER: Filter = { sevMask: ALL_SEVERITIES_MASK, srcMask: ALL_SOURCES_MASK };

export const MAX_QUERY_LENGTH = 256;
export const MAX_QUANTIFIER_BOUND = 100;
/** Highlights per line are capped; a regex like `.` would otherwise mark every character. */
export const MAX_RANGES = 32;

interface GroupFrame {
  hasQuantifier: boolean;
  hasAlternation: boolean;
}

/**
 * Rejects regex patterns prone to catastrophic backtracking (nested quantifiers,
 * quantified alternations, or oversized bounded repetitions) before compilation.
 */
function checkRegexSafety(pattern: string): string | null {
  const stack: GroupFrame[] = [];
  let inClass = false;
  let lastClosedGroup: GroupFrame | null = null;

  const markQuantifier = (): string | null => {
    if (lastClosedGroup) {
      if (lastClosedGroup.hasQuantifier) return 'Regex is too complex (nested quantifiers)';
      if (lastClosedGroup.hasAlternation) return 'Regex is too complex (quantified alternation)';
    }
    const top = stack[stack.length - 1];
    if (top) top.hasQuantifier = true;
    lastClosedGroup = null;
    return null;
  };

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      i++;
      lastClosedGroup = null;
      continue;
    }
    if (inClass) {
      if (ch === ']') inClass = false;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      lastClosedGroup = null;
      continue;
    }
    if (ch === '(') {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      lastClosedGroup = null;
      continue;
    }
    if (ch === ')') {
      lastClosedGroup = stack.pop() ?? null;
      if (lastClosedGroup && stack.length > 0 && lastClosedGroup.hasQuantifier) {
        stack[stack.length - 1].hasQuantifier = true;
      }
      continue;
    }
    if (ch === '|') {
      const top = stack[stack.length - 1];
      if (top) top.hasAlternation = true;
      lastClosedGroup = null;
      continue;
    }
    if (ch === '*' || ch === '+') {
      const err = markQuantifier();
      if (err) return err;
      continue;
    }
    if (ch === '?') {
      const prev = i > 0 ? pattern[i - 1] : '';
      if (prev !== '*' && prev !== '+' && prev !== '}' && prev !== '?') {
        lastClosedGroup = null;
      }
      continue;
    }
    if (ch === '{') {
      const m = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(i));
      if (m) {
        const min = Number(m[1]);
        const max = m[2] === undefined ? min : m[2] === '' ? Infinity : Number(m[2]);
        if (min > MAX_QUANTIFIER_BOUND || (Number.isFinite(max) && max > MAX_QUANTIFIER_BOUND)) {
          return `Regex quantifier exceeds ${MAX_QUANTIFIER_BOUND} repetitions`;
        }
        if (max > 1) {
          const err = markQuantifier();
          if (err) return err;
        } else {
          lastClosedGroup = null;
        }
        i += m[0].length - 1;
        continue;
      }
    }
    lastClosedGroup = null;
  }
  return null;
}

export interface Matcher {
  test(s: string): boolean;
  /** Flat [start, end, start, end, ...] offsets of every match. */
  ranges(s: string): number[];
}

export type CompileResult = { ok: true; matcher: Matcher | null } | { ok: false; error: string };

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rangesOf(global: RegExp, s: string): number[] {
  const out: number[] = [];
  global.lastIndex = 0;
  let m: RegExpExecArray | null;
  while (out.length < MAX_RANGES * 2 && (m = global.exec(s))) {
    if (m[0].length === 0) {
      global.lastIndex++;
      continue;
    }
    out.push(m.index, m.index + m[0].length);
  }
  return out;
}

/** Turn a query into a matcher. An empty query matches everything (`matcher: null`). */
export function compileQuery(q: Query): CompileResult {
  const text = q.text;
  if (text.length === 0) return { ok: true, matcher: null };
  if (text.length > MAX_QUERY_LENGTH) return { ok: false, error: `Query is longer than ${MAX_QUERY_LENGTH} characters` };
  if (q.regex) {
    const safetyError = checkRegexSafety(text);
    if (safetyError) return { ok: false, error: safetyError };
  }
  const flags = q.caseSensitive ? '' : 'i';
  const source = q.regex ? text : escapeRegExp(text);
  let single: RegExp;
  let global: RegExp;
  try {
    single = new RegExp(source, flags);
    global = new RegExp(source, flags + 'g');
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: msg.replace(/^Invalid regular expression: /, '').replace(/^\/.*\/[a-z]*: /, '') };
  }
  if (!q.regex && q.caseSensitive) {
    // Plain, case-sensitive: indexOf beats the regex engine.
    return {
      ok: true,
      matcher: {
        test: (s) => s.includes(text),
        ranges: (s) => rangesOf(global, s),
      },
    };
  }
  return { ok: true, matcher: { test: (s) => single.test(s), ranges: (s) => rangesOf(global, s) } };
}

export function isOpenFilter(f: Filter): boolean {
  return (f.sevMask & ALL_SEVERITIES_MASK) === ALL_SEVERITIES_MASK && (f.srcMask & ALL_SOURCES_MASK) === ALL_SOURCES_MASK;
}

export function passesFilter(store: LogStore, i: number, f: Filter): boolean {
  return ((f.sevMask >>> store.sev[i]) & 1) === 1 && ((f.srcMask >>> store.src[i]) & 1) === 1;
}

/**
 * Store indices that pass the filter and match. Filters run first (two bit tests),
 * so the expensive message expansion only happens for rows that survive them.
 * `candidates` narrows the scan to a previous result set.
 */
export function searchIndices(
  store: LogStore,
  matcher: Matcher | null,
  filter: Filter,
  candidates: Uint32Array | null = null,
  start = 0,
): Uint32Array {
  const open = isOpenFilter(filter);
  const total = candidates ? candidates.length : store.count - start;
  if (!matcher && open && !candidates) {
    const all = new Uint32Array(total);
    for (let k = 0; k < total; k++) all[k] = start + k;
    return all;
  }
  const out = new Uint32Array(total);
  let n = 0;
  for (let k = 0; k < total; k++) {
    const i = candidates ? candidates[k] : start + k;
    if (!open && !passesFilter(store, i, filter)) continue;
    if (matcher && !matcher.test(haystackAt(store, i))) continue;
    out[n++] = i;
  }
  return out.slice(0, n);
}

/** True when `next` can only match a subset of `prev`, so we may scan prev's results only. */
export function canNarrow(prev: Query, next: Query, prevFilter: Filter, nextFilter: Filter): boolean {
  if (prev.regex || next.regex || prev.caseSensitive !== next.caseSensitive) return false;
  if (prev.text.length === 0) return false;
  // Next filter must be at least as strict as the previous one.
  if ((nextFilter.sevMask & ~prevFilter.sevMask) !== 0 || (nextFilter.srcMask & ~prevFilter.srcMask) !== 0) return false;
  return next.caseSensitive ? next.text.includes(prev.text) : next.text.toLowerCase().includes(prev.text.toLowerCase());
}

function lowerBound(store: LogStore, idx: Uint32Array, len: number, t: number): number {
  let lo = 0;
  let hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (store.ts[idx[mid]] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Indices are in store order and timestamps are sorted, so a time range is a binary search. */
export function sliceByTime(store: LogStore, idx: Uint32Array, len: number, range: TimeRange | null): [number, number] {
  if (!range) return [0, len];
  return [lowerBound(store, idx, len, range.from), lowerBound(store, idx, len, range.to)];
}

export interface Histogram {
  bins: number;
  t0: number;
  t1: number;
  /** counts[bin * SEV_COUNT + sev] */
  counts: Uint32Array;
}

export function computeHistogram(store: LogStore, idx: Uint32Array, len: number, bins: number): Histogram {
  const counts = new Uint32Array(bins * SEV_COUNT);
  const t0 = store.count > 0 ? store.ts[0] : 0;
  const t1 = store.count > 0 ? store.ts[store.count - 1] + 1 : 1;
  const scale = bins / (t1 - t0);
  for (let k = 0; k < len; k++) {
    const i = idx[k];
    let b = Math.floor((store.ts[i] - t0) * scale);
    if (b >= bins) b = bins - 1;
    counts[b * SEV_COUNT + store.sev[i]]++;
  }
  return { bins, t0, t1, counts };
}

/** Total per severity, from a histogram. */
export function severityTotals(h: Histogram): number[] {
  const out = new Array<number>(SEV_COUNT).fill(0);
  for (let b = 0; b < h.bins; b++) for (let s = 0; s < SEV_COUNT; s++) out[s] += h.counts[b * SEV_COUNT + s];
  return out;
}
