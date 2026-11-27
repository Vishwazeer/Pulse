import { useSyncExternalStore } from 'react';
import type { Metric } from 'web-vitals';

export type Rating = 'good' | 'needs-improvement' | 'poor';

export interface VitalValue {
  value: number;
  rating: Rating;
}

export interface Metrics {
  fps: number;
  /** One sample per 250 ms, newest last. */
  fpsHistory: number[];
  fpsMin: number;
  renderMs: number | null;
  renderPeakMs: number;
  searchMs: number | null;
  searchWhere: 'worker' | 'main thread' | null;
  longTasks: number;
  blockingMs: number;
  domNodes: number;
  rowsMounted: number;
  heapMb: number | null;
  inp: VitalValue | null;
  lcp: VitalValue | null;
  cls: VitalValue | null;
}

const HISTORY = 120; // 30 s at 4 samples/s

let state: Metrics = {
  fps: 0,
  fpsHistory: [],
  fpsMin: 0,
  renderMs: null,
  renderPeakMs: 0,
  searchMs: null,
  searchWhere: null,
  longTasks: 0,
  blockingMs: 0,
  domNodes: 0,
  rowsMounted: 0,
  heapMb: null,
  inp: null,
  lcp: null,
  cls: null,
};

const listeners = new Set<() => void>();

export function setMetrics(patch: Partial<Metrics>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getMetrics(): Metrics {
  return state;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Subscribe a component to the metrics store. Only Perf Lab reads it, so the log list never re-renders for metrics. */
export function useMetrics(): Metrics {
  return useSyncExternalStore(subscribe, getMetrics, getMetrics);
}

/** Profiler callbacks fire per commit; buffer them and publish on the next sample tick. */
let pendingRender: number | null = null;
let pendingPeak = 0;
export function reportRender(ms: number): void {
  pendingRender = ms;
  if (ms > pendingPeak) pendingPeak = ms;
}

export function resetPeaks(): void {
  setMetrics({ renderPeakMs: 0, longTasks: 0, blockingMs: 0, fpsMin: state.fps });
}

let started = false;

/** rAF frame counter + long-task observer + periodic DOM sampling. */
export function startMonitoring(): void {
  if (started || typeof window === 'undefined') return;
  started = true;

  let frames = 0;
  let last = performance.now();
  const tick = (now: number) => {
    frames++;
    const dt = now - last;
    if (dt >= 250) {
      const fps = Math.min(240, (frames * 1000) / dt);
      frames = 0;
      last = now;
      const fpsHistory = state.fpsHistory.length >= HISTORY ? state.fpsHistory.slice(1) : state.fpsHistory.slice();
      fpsHistory.push(fps);
      const perf = performance as Performance & { memory?: { usedJSHeapSize: number } };
      const patch: Partial<Metrics> = {
        fps,
        fpsHistory,
        fpsMin: state.fpsHistory.length === 0 ? fps : Math.min(...fpsHistory),
        domNodes: document.getElementsByTagName('*').length,
        rowsMounted: document.querySelectorAll('[data-row]').length,
        heapMb: perf.memory ? perf.memory.usedJSHeapSize / 1048576 : null,
      };
      if (pendingRender !== null) {
        patch.renderMs = pendingRender;
        patch.renderPeakMs = Math.max(state.renderPeakMs, pendingPeak);
        pendingRender = null;
        pendingPeak = 0;
      }
      setMetrics(patch);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  try {
    const po = new PerformanceObserver((list) => {
      let n = 0;
      let blocking = 0;
      for (const e of list.getEntries()) {
        n++;
        blocking += Math.max(0, e.duration - 50);
      }
      setMetrics({ longTasks: state.longTasks + n, blockingMs: state.blockingMs + blocking });
    });
    po.observe({ type: 'longtask', buffered: true });
  } catch {
    // longtask is Chromium-only; the tile shows a dash elsewhere.
  }

  void import('web-vitals').then(({ onINP, onLCP, onCLS }) => {
    const put = (key: 'inp' | 'lcp' | 'cls') => (m: Metric) => setMetrics({ [key]: { value: m.value, rating: m.rating } });
    onINP(put('inp'), { reportAllChanges: true });
    onLCP(put('lcp'), { reportAllChanges: true });
    onCLS(put('cls'), { reportAllChanges: true });
  });
}
