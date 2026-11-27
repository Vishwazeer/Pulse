import { Profiler, useEffect, useMemo, useRef, useState, type ProfilerOnRenderCallback, type ReactNode } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { compileQuery, type Query } from '../lib/search';
import { haystackAt, formatInt } from '../lib/format';
import { reportRender } from '../lib/metrics';
import type { LogStore } from '../lib/store';
import { getWorker } from '../lib/workerClient';
import { useFollowTail } from '../hooks/useFollowTail';
import { NAIVE_CAP, type Mode, type Results } from '../hooks/useLogExplorer';
import { LogRow } from './LogRow';
import { ROW_HEIGHT } from './marked';

interface Props {
  store: LogStore;
  results: Results;
  mode: Mode;
  query: Query;
  live: boolean;
  selected: number | null;
  onSelect: (pos: number, open: boolean) => void;
  empty: ReactNode;
}

const onRender: ProfilerOnRenderCallback = (_id, _phase, actualDuration) => reportRender(actualDuration);

export function LogTable(props: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { results, live, mode } = props;
  const { unseen, jumpToLatest } = useFollowTail(scrollRef, results.len, live, results.key);

  // New search: back to the top.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [results.key]);

  return (
    <div className="table" role="table" aria-label="Log lines" aria-rowcount={results.len}>
      <div className="table__head" role="row">
        <span className="cell cell--ts" role="columnheader">
          Time (UTC)
        </span>
        <span className="cell cell--sev" role="columnheader">
          Level
        </span>
        <span className="cell cell--src" role="columnheader">
          Source
        </span>
        <span className="cell cell--msg" role="columnheader">
          Message
        </span>
      </div>
      <div className="table__body" ref={scrollRef} tabIndex={-1} data-testid="log-scroll">
        <Profiler id="log-list" onRender={onRender}>
          {results.len === 0 ? props.empty : mode === 'naive' ? <NaiveBody {...props} scrollRef={scrollRef} /> : <VirtualBody {...props} scrollRef={scrollRef} />}
        </Profiler>
      </div>
      {unseen > 0 && (
        <div className="pill" role="status">
          <span className="num">{formatInt(unseen)}</span>&nbsp;new {unseen === 1 ? 'line' : 'lines'}
          <button type="button" className="pill__btn" onClick={jumpToLatest}>
            Jump to latest
          </button>
        </div>
      )}
    </div>
  );
}

interface BodyProps extends Props {
  scrollRef: React.RefObject<HTMLDivElement | null>;
}

/** Optimized: only the ~40 rows in view exist in the DOM. Highlight ranges come from the worker. */
function VirtualBody({ store, results, selected, onSelect, query, scrollRef }: BodyProps) {
  const v = useVirtualizer({
    count: results.len,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const items = v.getVirtualItems();
  const first = items[0]?.index ?? 0;
  const last = items[items.length - 1]?.index ?? -1;

  const [hl, setHl] = useState<{ key: number; map: Map<number, number[]> }>({ key: -1, map: new Map() });
  const hasQuery = query.text.length > 0;

  useEffect(() => {
    if (!hasQuery || last < first) return;
    const map = hl.key === results.key ? hl.map : new Map<number, number[]>();
    const need: number[] = [];
    for (let p = first; p <= last; p++) {
      const idx = results.buf[p];
      if (!map.has(idx)) need.push(idx);
    }
    if (need.length === 0) return;
    const key = results.key;
    let cancelled = false;
    void getWorker()
      .highlight(Uint32Array.from(need))
      .then((ranges) => {
        if (cancelled) return;
        setHl((prev) => {
          const next = new Map(prev.key === key ? prev.map : undefined);
          need.forEach((idx, k) => next.set(idx, ranges[k]));
          // Keep the cache bounded while scrolling through a million rows.
          if (next.size > 4000) return { key, map: new Map(need.map((idx, k) => [idx, ranges[k]])) };
          return { key, map: next };
        });
      });
    return () => {
      cancelled = true;
    };
  }, [first, last, results.key, results.buf, hasQuery, hl]);

  useEffect(() => {
    if (selected !== null) v.scrollToIndex(selected, { align: 'auto' });
  }, [selected, v]);

  const map = hasQuery && hl.key === results.key ? hl.map : null;

  return (
    <div className="table__spacer" style={{ height: v.getTotalSize() }}>
      {items.map((item) => {
        const idx = results.buf[item.index];
        return (
          <LogRow
            key={idx}
            store={store}
            index={idx}
            pos={item.index}
            selected={selected === item.index}
            ranges={map?.get(idx)}
            onSelect={onSelect}
            style={{ transform: `translateY(${item.start}px)` }}
          />
        );
      })}
    </div>
  );
}

/** Naive: every row up to the cap is a real DOM node; highlighting runs on the main thread during render. */
function NaiveBody({ store, results, selected, onSelect, query, scrollRef }: BodyProps) {
  const count = Math.min(results.len, NAIVE_CAP);
  const matcher = useMemo(() => {
    const c = compileQuery(query);
    return c.ok ? c.matcher : null;
  }, [query]);

  useEffect(() => {
    const el = scrollRef.current;
    if (selected === null || !el) return;
    const top = selected * ROW_HEIGHT;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_HEIGHT - el.clientHeight;
  }, [selected, scrollRef]);

  const rows: ReactNode[] = [];
  for (let p = 0; p < count; p++) {
    const idx = results.buf[p];
    rows.push(
      <LogRow
        key={idx}
        store={store}
        index={idx}
        pos={p}
        selected={selected === p}
        ranges={matcher ? matcher.ranges(haystackAt(store, idx)) : undefined}
        onSelect={onSelect}
      />,
    );
  }
  return (
    <div className="table__flow">
      {rows}
      {results.len > NAIVE_CAP && (
        <div className="table__cap" role="note">
          Naive mode stops at {formatInt(NAIVE_CAP)} rows. {formatInt(results.len - NAIVE_CAP)} more lines match; switch to Optimized to scroll all of them.
        </div>
      )}
    </div>
  );
}
