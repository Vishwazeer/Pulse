import { useEffect, useRef, useState } from 'react';
import { formatInt } from '../lib/format';
import { resetPeaks, useMetrics, type VitalValue } from '../lib/metrics';
import { NAIVE_CAP, type BenchRow, type Mode } from '../hooks/useLogExplorer';

interface Props {
  mode: Mode;
  onMode: (m: Mode) => void;
  onClose: () => void;
  runBenchmark: () => Promise<BenchRow[]>;
  theme: string;
}

type Tone = 'good' | 'warn' | 'bad' | 'none';

const toneFor = (v: number | null, warn: number, bad: number, higherIsBetter = false): Tone => {
  if (v === null) return 'none';
  if (higherIsBetter) return v >= warn ? 'good' : v >= bad ? 'warn' : 'bad';
  return v <= warn ? 'good' : v <= bad ? 'warn' : 'bad';
};

const ms = (v: number | null) => (v === null ? '-' : v < 10 ? v.toFixed(1) : formatInt(v));

function Sparkline({ values, theme }: { values: number[]; theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue('--accent').trim();
    const danger = cs.getPropertyValue('--danger').trim();
    const grid = cs.getPropertyValue('--border-strong').trim();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const max = 75;
    const y = (v: number) => h - 2 - (Math.min(v, max) / max) * (h - 4);
    // Guides at 60 and 30 fps.
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    for (const g of [60, 30]) {
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y(g)) + 0.5);
      ctx.lineTo(w, Math.round(y(g)) + 0.5);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (values.length < 2) return;
    const step = w / 119;
    const x0 = w - (values.length - 1) * step;
    // Frames below 30 fps get a red floor so the eye finds them.
    ctx.fillStyle = danger;
    ctx.globalAlpha = 0.22;
    values.forEach((v, i) => {
      if (v < 30) ctx.fillRect(x0 + i * step - step / 2, y(v), step, h - y(v));
    });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    values.forEach((v, i) => (i === 0 ? ctx.moveTo(x0, y(v)) : ctx.lineTo(x0 + i * step, y(v))));
    ctx.stroke();
  }, [values, theme]);
  return <canvas ref={ref} className="lab__spark" aria-hidden="true" />;
}

const VITALS: { key: 'inp' | 'lcp' | 'cls'; name: string; full: string; good: string; fmt: (v: number) => string }[] = [
  { key: 'inp', name: 'INP', full: 'Interaction to Next Paint', good: 'good under 200 ms', fmt: (v) => `${formatInt(v)} ms` },
  { key: 'lcp', name: 'LCP', full: 'Largest Contentful Paint', good: 'good under 2.5 s', fmt: (v) => `${(v / 1000).toFixed(2)} s` },
  { key: 'cls', name: 'CLS', full: 'Cumulative Layout Shift', good: 'good under 0.1', fmt: (v) => v.toFixed(3) },
];

function Vital({ name, full, good, value, fmt }: { name: string; full: string; good: string; value: VitalValue | null; fmt: (v: number) => string }) {
  const tone: Tone = !value ? 'none' : value.rating === 'good' ? 'good' : value.rating === 'poor' ? 'bad' : 'warn';
  return (
    <div className="vital" data-tone={tone}>
      <abbr className="vital__name" title={full}>
        {name}
      </abbr>
      <span className="vital__value num">{value ? fmt(value.value) : 'waiting'}</span>
      <span className="vital__good">{good}</span>
    </div>
  );
}

export function PerfLab({ mode, onMode, onClose, runBenchmark, theme }: Props) {
  const m = useMetrics();
  const [bench, setBench] = useState<BenchRow[] | null>(null);
  const [benchRunning, setBenchRunning] = useState(false);

  const fpsTone = toneFor(m.fps, 55, 30, true);

  const bench1 = async () => {
    setBenchRunning(true);
    // Let the button paint its busy state before the main thread is blocked.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      setBench(await runBenchmark());
    } finally {
      setBenchRunning(false);
    }
  };

  return (
    <aside className="lab" aria-label="Performance lab" data-testid="perf-lab">
      <header className="lab__head">
        <h2 className="lab__title">Performance lab</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close performance lab">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="seg" role="radiogroup" aria-label="Rendering strategy">
        {(['optimized', 'naive'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={mode === k}
            className="seg__opt"
            onClick={() => onMode(k)}
            data-testid={`mode-${k}`}
          >
            {k === 'optimized' ? 'Optimized' : 'Naive'}
          </button>
        ))}
      </div>
      <p className="lab__mode-note">
        {mode === 'optimized'
          ? 'Virtualized list with about 40 rows in the DOM. Search, filters and highlighting run in a Web Worker.'
          : `Mounts the first ${formatInt(NAIVE_CAP)} matching rows as real DOM nodes. Search and highlighting run on the main thread.`}
      </p>
      {mode === 'naive' && (
        <p className="lab__warn" role="note" data-testid="naive-warning">
          Expect dropped frames. Typing a query freezes the page while a million lines are scanned on the main thread, and scrolling
          drags {formatInt(NAIVE_CAP)} rows through layout.
        </p>
      )}

      <div className="lab__fps" data-tone={fpsTone}>
        <div className="lab__fps-row">
          <span className="lab__fps-value num" data-testid="fps">
            {Math.round(m.fps)}
          </span>
          <span className="lab__fps-unit">fps</span>
          <span className="lab__fps-min num">low {Math.round(m.fpsMin)}</span>
        </div>
        <Sparkline values={m.fpsHistory} theme={theme} />
        <div className="lab__fps-legend num" aria-hidden="true">
          <span>30 s ago</span>
          <span>now</span>
        </div>
      </div>

      <dl className="tiles">
        <div className="tile" data-tone={toneFor(m.renderMs, 8, 16)}>
          <dt>Last list render</dt>
          <dd className="num">
            {ms(m.renderMs)}
            <small>ms</small>
          </dd>
          <span className="tile__sub num">peak {ms(m.renderPeakMs)} ms</span>
        </div>
        <div className="tile" data-tone={toneFor(m.searchMs, 100, 300)}>
          <dt>Last search</dt>
          <dd className="num">
            {ms(m.searchMs)}
            <small>ms</small>
          </dd>
          <span className="tile__sub">{m.searchWhere ?? 'not run yet'}</span>
        </div>
        <div className="tile" data-tone={m.longTasks === 0 ? 'good' : m.blockingMs > 300 ? 'bad' : 'warn'}>
          <dt>Long tasks</dt>
          <dd className="num">{formatInt(m.longTasks)}</dd>
          <span className="tile__sub num">{formatInt(m.blockingMs)} ms blocking</span>
        </div>
        <div className="tile" data-tone={toneFor(m.domNodes, 1500, 8000)}>
          <dt>DOM nodes</dt>
          <dd className="num" data-testid="dom-nodes">
            {formatInt(m.domNodes)}
          </dd>
          <span className="tile__sub num">{formatInt(m.rowsMounted)} rows mounted</span>
        </div>
      </dl>
      <div className="lab__row">
        <span className="lab__heap num">{m.heapMb === null ? 'JS heap: not exposed by this browser' : `JS heap ${m.heapMb.toFixed(0)} MB`}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={resetPeaks}>
          Reset peaks
        </button>
      </div>

      <h3 className="lab__sub">Core Web Vitals</h3>
      <div className="vitals">
        {VITALS.map((v) => (
          <Vital key={v.key} name={v.name} full={v.full} good={v.good} value={m[v.key]} fmt={v.fmt} />
        ))}
      </div>

      <h3 className="lab__sub">Search benchmark</h3>
      <p className="lab__note">Three full scans of every line, once on the main thread and once in the worker. The page freezes during the main-thread pass.</p>
      <button type="button" className="btn btn--primary" onClick={bench1} disabled={benchRunning} data-testid="run-bench">
        {benchRunning ? 'Running' : 'Run benchmark'}
      </button>
      {bench && (
        <table className="bench" data-testid="bench-table">
          <thead>
            <tr>
              <th scope="col">Query</th>
              <th scope="col">Main</th>
              <th scope="col">Worker</th>
            </tr>
          </thead>
          <tbody>
            {bench.map((r) => (
              <tr key={r.query}>
                <td title={`${formatInt(r.matches)} matches`}>{r.query}</td>
                <td className="num">{ms(r.mainMs)} ms</td>
                <td className="num">{ms(r.workerMs)} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {bench && (
        <p className="lab__note">
          Similar scan times; the difference is where they run. In the worker the page keeps painting at full frame rate while it
          scans.
        </p>
      )}
    </aside>
  );
}
