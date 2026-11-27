import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { formatClock, formatInt } from '../lib/format';
import { SEVERITIES, SEV_COUNT } from '../lib/schema';
import type { Histogram as HistogramData, TimeRange } from '../lib/search';

interface Props {
  data: HistogramData | null;
  range: TimeRange | null;
  onRangeChange: (r: TimeRange | null) => void;
  theme: string;
}

const HEIGHT = 84;
// Stack order, bottom to top: the rare, loud levels sit on the baseline so spikes read at a glance.
const STACK = [4, 3, 2, 1, 0];
const VARS = ['--sev-debug', '--sev-info', '--sev-warn', '--sev-error', '--sev-crit'];

function readColors(): string[] {
  const cs = getComputedStyle(document.documentElement);
  return VARS.map((v) => cs.getPropertyValue(v).trim() || '#888');
}

export function Histogram({ data, range, onRangeChange, theme }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bins = data?.bins ?? 1;
  const binAt = useCallback(
    (clientX: number) => {
      const rect = canvasRef.current!.getBoundingClientRect();
      return Math.max(0, Math.min(bins - 1, Math.floor(((clientX - rect.left) / rect.width) * bins)));
    },
    [bins],
  );
  const timeOfBin = useCallback((b: number) => (data ? data.t0 + ((data.t1 - data.t0) * b) / data.bins : 0), [data]);

  // Selection in bins, from a drag in progress or the committed range.
  let sel: [number, number] | null = null;
  if (drag) sel = [Math.min(drag.a, drag.b), Math.max(drag.a, drag.b)];
  else if (range && data) {
    const span = data.t1 - data.t0;
    sel = [Math.floor(((range.from - data.t0) / span) * bins), Math.ceil(((range.to - data.t0) / span) * bins) - 1];
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data || width === 0) return;
    const colors = readColors();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = HEIGHT * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);

    let max = 1;
    for (let b = 0; b < data.bins; b++) {
      let sum = 0;
      for (let s = 0; s < SEV_COUNT; s++) sum += data.counts[b * SEV_COUNT + s];
      if (sum > max) max = sum;
    }
    const bw = width / data.bins;
    const gap = bw > 4 ? 1 : 0;
    const top = 6;
    const h = HEIGHT - top;
    for (let b = 0; b < data.bins; b++) {
      const dim = sel !== null && (b < sel[0] || b > sel[1]);
      ctx.globalAlpha = dim ? 0.28 : 1;
      let y = HEIGHT;
      for (const s of STACK) {
        const c = data.counts[b * SEV_COUNT + s];
        if (c === 0) continue;
        const bh = Math.max(1, (c / max) * h);
        ctx.fillStyle = colors[s];
        ctx.fillRect(b * bw, y - bh, Math.max(1, bw - gap), bh);
        y -= bh;
      }
    }
    ctx.globalAlpha = 1;
    if (hover !== null) {
      ctx.fillStyle = colors[1];
      ctx.globalAlpha = 0.12;
      ctx.fillRect(hover * bw, 0, bw, HEIGHT);
      ctx.globalAlpha = 1;
    }
  }, [data, width, theme, sel?.[0], sel?.[1], hover]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!data) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const b = binAt(e.clientX);
    setDrag({ a: b, b });
  };
  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const b = binAt(e.clientX);
    setHover(b);
    if (drag) setDrag({ a: drag.a, b });
  };
  const onUp = () => {
    if (!drag || !data) return;
    const lo = Math.min(drag.a, drag.b);
    const hi = Math.max(drag.a, drag.b);
    setDrag(null);
    // Clicking the single selected bar again clears it.
    if (range && lo === hi && sel && sel[0] === lo && sel[1] === hi) onRangeChange(null);
    else onRangeChange({ from: timeOfBin(lo), to: timeOfBin(hi + 1) });
  };

  const ticks = data ? [0, 0.25, 0.5, 0.75, 1].map((f) => ({ f, label: formatClock(data.t0 + (data.t1 - data.t0) * f) })) : [];
  let peak = 0;
  if (data) {
    for (let b = 0; b < data.bins; b++) {
      let sum = 0;
      for (let s = 0; s < SEV_COUNT; s++) sum += data.counts[b * SEV_COUNT + s];
      peak = Math.max(peak, sum);
    }
  }
  const hoverCounts = hover !== null && data ? SEVERITIES.map((_, s) => data.counts[hover * SEV_COUNT + s]) : null;

  return (
    <section className="histogram" aria-label="Lines over time by level">
      <div className="histogram__meta">
        <span className="histogram__title">Lines over time</span>
        <span className="histogram__hint">Drag across bars to filter by time. Double-click to clear.</span>
        <span className="histogram__peak num">peak {formatInt(peak)} per bar</span>
      </div>
      <div className="histogram__plot" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: HEIGHT }}
          data-testid="histogram"
          role="img"
          aria-label={`Histogram of ${data ? data.bins : 0} time buckets. ${range ? 'A time range is selected.' : 'No time range selected.'}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={() => onRangeChange(null)}
        />
        {hoverCounts && hover !== null && !drag && (
          <div className="histogram__tip" style={{ left: `clamp(80px, ${((hover + 0.5) / bins) * 100}%, calc(100% - 80px))` }}>
            <div className="histogram__tip-time num">
              {formatClock(timeOfBin(hover))} to {formatClock(timeOfBin(hover + 1))}
            </div>
            {[4, 3, 2, 1, 0].map((s) => (
              <div key={s} className="histogram__tip-row">
                <i style={{ background: `var(${VARS[s]})` }} />
                <span>{SEVERITIES[s]}</span>
                <span className="num">{formatInt(hoverCounts[s])}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="histogram__axis num" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t.f}>{t.label}</span>
        ))}
      </div>
    </section>
  );
}
