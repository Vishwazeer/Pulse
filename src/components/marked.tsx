import type { ReactNode } from 'react';

export const ROW_HEIGHT = 24;

/** Split `text` into plain runs and <mark> runs. `ranges` are offsets into the full haystack; `offset` is where `text` starts in it. */
export function renderMarked(text: string, ranges: number[] | undefined, offset: number): ReactNode {
  if (!ranges || ranges.length === 0) return text;
  const out: ReactNode[] = [];
  let cursor = 0;
  for (let k = 0; k < ranges.length; k += 2) {
    const s = Math.max(0, ranges[k] - offset);
    const e = Math.min(text.length, ranges[k + 1] - offset);
    if (e <= s || e <= cursor) continue;
    const from = Math.max(s, cursor);
    if (from > cursor) out.push(text.slice(cursor, from));
    out.push(<mark key={k}>{text.slice(from, e)}</mark>);
    cursor = e;
  }
  if (out.length === 0) return text;
  if (cursor < text.length) out.push(text.slice(cursor));
  return out;
}
