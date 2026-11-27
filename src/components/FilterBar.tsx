import { useEffect, useRef, useState } from 'react';
import { formatClock, formatInt } from '../lib/format';
import { ALL_SOURCES_MASK, SEVERITIES, SOURCES } from '../lib/schema';
import type { Filter, TimeRange } from '../lib/search';

interface Props {
  filter: Filter;
  onFilter: (f: Filter) => void;
  sevTotals: number[];
  range: TimeRange | null;
  onClearRange: () => void;
}

function popcount(n: number): number {
  let c = 0;
  while (n) {
    n &= n - 1;
    c++;
  }
  return c;
}

export function FilterBar({ filter, onFilter, sevTotals, range, onClearRange }: Props) {
  return (
    <div className="filters" role="toolbar" aria-label="Filters">
      <div className="filters__group" role="group" aria-label="Levels">
        {SEVERITIES.map((name, s) => {
          const on = ((filter.sevMask >>> s) & 1) === 1;
          return (
            <button
              key={name}
              type="button"
              className={`level level--${name.toLowerCase()}`}
              aria-pressed={on}
              onClick={(e) => {
                // Alt/Option-click isolates one level.
                const mask = e.altKey ? 1 << s : filter.sevMask ^ (1 << s);
                onFilter({ ...filter, sevMask: mask });
              }}
              title={`Show ${name} lines. Alt-click to show only ${name}.`}
              data-testid={`level-${name}`}
            >
              <i className="level__dot" aria-hidden="true" />
              <span className="level__name">{name}</span>
              <span className="level__count num">{on ? formatInt(sevTotals[s] ?? 0) : 'off'}</span>
            </button>
          );
        })}
      </div>
      <SourcePicker filter={filter} onFilter={onFilter} />
      {range && (
        <button type="button" className="chip" onClick={onClearRange} aria-label="Clear time range" data-testid="range-chip">
          <span className="num">
            {formatClock(range.from)} to {formatClock(range.to)}
          </span>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 2l6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

function SourcePicker({ filter, onFilter }: Pick<Props, 'filter' | 'onFilter'>) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = popcount(filter.srcMask & ALL_SOURCES_MASK);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const label = selected === SOURCES.length ? 'All sources' : selected === 1 ? SOURCES[Math.log2(filter.srcMask & ALL_SOURCES_MASK)] : `${selected} sources`;

  return (
    <div className="picker" ref={ref}>
      <button
        type="button"
        className="picker__btn"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="source-picker"
      >
        {label}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="picker__menu" role="group" aria-label="Sources">
          <div className="picker__actions">
            <button type="button" onClick={() => onFilter({ ...filter, srcMask: ALL_SOURCES_MASK })}>
              Select all
            </button>
            <button type="button" onClick={() => onFilter({ ...filter, srcMask: 0 })}>
              Clear
            </button>
          </div>
          {SOURCES.map((name, i) => (
            <label key={name} className="picker__item">
              <input
                type="checkbox"
                checked={((filter.srcMask >>> i) & 1) === 1}
                onChange={() => onFilter({ ...filter, srcMask: filter.srcMask ^ (1 << i) })}
              />
              <span>{name}</span>
              <button
                type="button"
                className="picker__only"
                onClick={(e) => {
                  e.preventDefault();
                  onFilter({ ...filter, srcMask: 1 << i });
                }}
              >
                Only
              </button>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
