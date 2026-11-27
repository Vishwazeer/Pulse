import { formatInt } from '../lib/format';
import { LogoMark } from './LogoMark';

interface Props {
  done: number;
  total: number;
  error?: string | null;
}

const SKELETON_ROWS = 14;

export function Loader({ done, total, error }: Props) {
  const pct = total > 0 ? done / total : 0;
  return (
    <div className="loader" data-testid="loader">
      <div className="loader__skeleton" aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <div key={i} className="loader__skeleton-row" style={{ opacity: 1 - i / SKELETON_ROWS }}>
            <span style={{ width: 132 }} />
            <span style={{ width: 44 }} />
            <span style={{ width: 96 }} />
            <span style={{ width: `${38 + ((i * 37) % 40)}%` }} />
          </div>
        ))}
      </div>
      <div className="loader__card">
        <LogoMark size={44} animated />
        <h1 className="loader__name">Pulse</h1>
        <p className="loader__tagline">A million log lines. Not one dropped frame.</p>
        <div
          className="loader__bar"
          role="progressbar"
          aria-label="Generating log lines"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <div className="loader__fill" style={{ transform: `scaleX(${pct})` }} />
        </div>
        {error ? (
          <p className="loader__status loader__status--error" role="alert">
            {error}
          </p>
        ) : (
          <p className="loader__status">
            <span className="num">{formatInt(done)}</span>
            <span className="loader__of"> of {formatInt(total)} lines generated in a Web Worker</span>
          </p>
        )}
      </div>
    </div>
  );
}
