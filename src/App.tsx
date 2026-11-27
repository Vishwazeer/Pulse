import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DetailPanel } from './components/DetailPanel';
import { FilterBar } from './components/FilterBar';
import { Histogram } from './components/Histogram';
import { Loader } from './components/Loader';
import { LogoMark } from './components/LogoMark';
import { LogTable } from './components/LogTable';
import { PerfLab } from './components/PerfLab';
import { SearchBox } from './components/SearchBox';
import { useLogExplorer } from './hooks/useLogExplorer';
import { useTheme } from './hooks/useTheme';
import { formatInt } from './lib/format';
import { OPEN_FILTER, severityTotals } from './lib/search';
import { BYTES_PER_ROW } from './lib/store';
import { SEV_COUNT } from './lib/schema';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export default function App() {
  const x = useLogExplorer();
  const [theme, toggleTheme] = useTheme();
  const [labOpen, setLabOpen] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // A new result set invalidates the selection.
  const [resultKey, setResultKey] = useState(x.results.key);
  if (resultKey !== x.results.key) {
    setResultKey(x.results.key);
    setSelected(null);
    setDetailOpen(false);
  }

  const len = x.results.len;
  const onSelect = useCallback((pos: number, open: boolean) => {
    setSelected(pos);
    if (open) setDetailOpen(true);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/' && !isTyping(e.target)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (isTyping(e.target)) return;
      if (e.key === 'j' || e.key === 'k') {
        if (len === 0) return;
        e.preventDefault();
        const d = e.key === 'j' ? 1 : -1;
        setSelected((s) => {
          const next = s === null ? 0 : Math.max(0, Math.min(len - 1, s + d));
          selectedRef.current = next;
          return next;
        });
      } else if (e.key === 'Enter' && selectedRef.current !== null) {
        e.preventDefault();
        setDetailOpen(true);
      } else if (e.key === 'Escape') {
        setDetailOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [len]);

  const sevTotals = useMemo(() => (x.histogram ? severityTotals(x.histogram) : new Array<number>(SEV_COUNT).fill(0)), [x.histogram]);

  if (x.phase !== 'ready' || !x.store) {
    return <Loader done={x.progress.done} total={x.progress.total} error={x.loadError} />;
  }

  const store = x.store;
  const filtersActive = x.filter.sevMask !== OPEN_FILTER.sevMask || x.filter.srcMask !== OPEN_FILTER.srcMask || x.range !== null;
  const detailIndex = selected !== null && selected < len ? x.results.buf[selected] : null;

  return (
    <div className="app" data-mode={x.mode}>
      <a className="skip" href="#log-table">
        Skip to log lines
      </a>
      <header className="bar">
        <div className="brand">
          <LogoMark size={22} title="Pulse" />
          <span className="brand__name">Pulse</span>
          <span className="brand__kicker">1M-row log explorer</span>
        </div>
        <SearchBox
          ref={searchRef}
          query={x.query}
          onChange={x.setQuery}
          total={x.info.total}
          ms={x.info.ms}
          where={x.info.where}
          pending={x.info.pending}
          error={x.info.error}
        />
        <div className="bar__actions">
          <button
            type="button"
            className="btn btn--live"
            aria-pressed={x.live}
            onClick={() => x.setLive(!x.live)}
            data-testid="live-toggle"
            title="Append about 50 lines per second"
          >
            <i className="live-dot" aria-hidden="true" />
            {x.live ? 'Live' : 'Paused'}
          </button>
          <button type="button" className="btn" aria-pressed={labOpen} onClick={() => setLabOpen((o) => !o)} data-testid="lab-toggle">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M1.5 9.5h3l1.5-4 2.5 7 2-5 1 2h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Performance lab
          </button>
          <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} title="Toggle theme">
            {theme === 'dark' ? (
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        </div>
      </header>

      <div className="body">
        <main className="work" id="log-table">
          <Histogram data={x.histogram} range={x.range} onRangeChange={x.setRange} theme={theme} />
          <FilterBar filter={x.filter} onFilter={x.setFilter} sevTotals={sevTotals} range={x.range} onClearRange={() => x.setRange(null)} />
          <LogTable
            store={store}
            results={x.results}
            mode={x.mode}
            query={x.debouncedQuery}
            live={x.live}
            selected={selected}
            onSelect={onSelect}
            empty={
              <div className="empty">
                <p className="empty__title">No lines match.</p>
                <p className="empty__body">
                  {x.query.text ? <>Nothing contains “{x.query.text}” with the current filters. </> : 'The current filters hide every line. '}
                  {filtersActive ? 'Widen the levels, sources or time range, or clear them all.' : 'Try a shorter query.'}
                </p>
                {filtersActive && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      x.setFilter(OPEN_FILTER);
                      x.setRange(null);
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            }
          />
          {detailOpen && detailIndex !== null && (
            <DetailPanel store={store} index={detailIndex} pos={selected!} total={len} onClose={() => setDetailOpen(false)} />
          )}
        </main>
        {labOpen && <PerfLab mode={x.mode} onMode={x.setMode} onClose={() => setLabOpen(false)} runBenchmark={x.runBenchmark} theme={theme} />}
      </div>

      <footer className="status num" aria-label="Status">
        <span className="status__cell" data-testid="row-count">
          {formatInt(x.rowCount)} lines
        </span>
        <span className="status__cell">{((x.rowCount * BYTES_PER_ROW) / 1048576).toFixed(1)} MB in typed arrays</span>
        <span className="status__cell">
          {x.mode === 'optimized' ? 'Optimized: worker search, virtual list' : 'Naive: main-thread search, full DOM'}
        </span>
        {x.info.narrowed && <span className="status__cell status__cell--accent">Narrowed from previous results</span>}
        <span className="status__grow" />
        <span className="status__cell status__keys">
          <kbd>/</kbd> search <kbd>j</kbd>
          <kbd>k</kbd> move <kbd>Enter</kbd> details <kbd>Esc</kbd> close
        </span>
      </footer>
    </div>
  );
}
