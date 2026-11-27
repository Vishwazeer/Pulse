import { useState } from 'react';
import { formatTs, haystackAt, messageAt } from '../lib/format';
import { SEVERITIES, SOURCES, TEMPLATES } from '../lib/schema';
import type { LogStore } from '../lib/store';
import { SeverityChip } from './LogRow';

interface Props {
  store: LogStore;
  index: number;
  pos: number;
  total: number;
  onClose: () => void;
}

export function DetailPanel({ store, index, pos, total, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const iso = new Date(store.ts[index]).toISOString();
  const line = `${iso} ${SEVERITIES[store.sev[index]]} ${haystackAt(store, index)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="detail" aria-label="Line details" data-testid="detail-panel">
      <header className="detail__head">
        <SeverityChip sev={store.sev[index]} />
        <span className="detail__title num">
          Line {(pos + 1).toLocaleString('en-US')} of {total.toLocaleString('en-US')}
        </span>
        <span className="detail__spacer" />
        <button type="button" className="btn btn--ghost" onClick={copy}>
          {copied ? 'Copied' : 'Copy line'}
        </button>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details" title="Close (Esc)">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <p className="detail__msg">{messageAt(store, index)}</p>
      <dl className="detail__grid">
        <dt>Timestamp</dt>
        <dd className="num">{iso}</dd>
        <dt>Shown as</dt>
        <dd className="num">{formatTs(store.ts[index])} UTC</dd>
        <dt>Source</dt>
        <dd className="num">{SOURCES[store.src[index]]}</dd>
        <dt>Template</dt>
        <dd className="num">
          #{store.tpl[index]} <span className="muted">{TEMPLATES[store.tpl[index]].text}</span>
        </dd>
        <dt>Stored as</dt>
        <dd className="num">
          row {index}, args [{store.a0[index]}, {store.a1[index]}], 20 bytes
        </dd>
      </dl>
    </section>
  );
}
