import { memo, type CSSProperties } from 'react';
import { renderMarked } from './marked';
import { formatTs, messageAt } from '../lib/format';
import { SEVERITIES, SOURCES } from '../lib/schema';
import type { LogStore } from '../lib/store';

export function SeverityChip({ sev }: { sev: number }) {
  const name = SEVERITIES[sev];
  return <span className={`sev sev--${name.toLowerCase()}`}>{name}</span>;
}

interface Props {
  store: LogStore;
  index: number;
  pos: number;
  selected: boolean;
  ranges?: number[];
  style?: CSSProperties;
  onSelect: (pos: number, open: boolean) => void;
}

export const LogRow = memo(function LogRow({ store, index, pos, selected, ranges, style, onSelect }: Props) {
  const source = SOURCES[store.src[index]];
  const message = messageAt(store, index);
  return (
    <div
      className={selected ? 'row row--selected' : 'row'}
      style={style}
      data-row={pos}
      role="row"
      aria-selected={selected}
      onMouseDown={(e) => {
        // Keep double-click for "open details" instead of word selection.
        if (e.detail > 1) e.preventDefault();
      }}
      onClick={() => onSelect(pos, false)}
      onDoubleClick={() => onSelect(pos, true)}
    >
      <span className="cell cell--ts" role="cell">
        {formatTs(store.ts[index])}
      </span>
      <span className="cell cell--sev" role="cell">
        <SeverityChip sev={store.sev[index]} />
      </span>
      <span className="cell cell--src" role="cell">
        {renderMarked(source, ranges, 0)}
      </span>
      <span className="cell cell--msg" role="cell">
        {renderMarked(message, ranges, source.length + 1)}
      </span>
    </div>
  );
});
