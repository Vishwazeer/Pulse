import { HOSTS, PATHS, SEVERITIES, SOURCES, TEMPLATES, USERS } from './schema';
import { hash32 } from './rng';
import type { LogStore } from './store';

const KINDS = ['user', 'ip', 'xip', 'port', 'n', 'hash', 'ms', 'path', 'host', 'bytes', 'pct'] as const;
type Kind = number;

interface CompiledTemplate {
  parts: string[]; // literal text, length = kinds.length + 1
  kinds: Kind[];
}

function compile(text: string): CompiledTemplate {
  const parts: string[] = [];
  const kinds: Kind[] = [];
  const re = /\{(\w+)\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const kind = KINDS.indexOf(m[1] as (typeof KINDS)[number]);
    if (kind < 0) throw new Error(`Unknown placeholder {${m[1]}} in "${text}"`);
    parts.push(text.slice(last, m.index));
    kinds.push(kind);
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return { parts, kinds };
}

export const COMPILED: readonly CompiledTemplate[] = TEMPLATES.map((t) => compile(t.text));

export function formatBytes(v: number): string {
  if (v < 1024) return `${v} B`;
  if (v < 1024 ** 2) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1024 ** 3) return `${(v / 1024 ** 2).toFixed(1)} MB`;
  return `${(v / 1024 ** 3).toFixed(1)} GB`;
}

function fill(kind: Kind, v: number): string {
  switch (kind) {
    case 0:
      return USERS[v % USERS.length];
    case 1: {
      const k = v % 1024;
      return `10.0.${k >>> 8}.${k & 255}`;
    }
    case 2: {
      const k = v % 512;
      return k < 256 ? `198.51.100.${k}` : `203.0.113.${k - 256}`;
    }
    case 3:
      return String(1024 + (v % 60000));
    case 4:
      return String(1 + (v % 500));
    case 5:
      return (v >>> 0).toString(16).padStart(8, '0');
    case 6:
      return String(v % 2400);
    case 7:
      return PATHS[v % PATHS.length];
    case 8:
      return HOSTS[v % HOSTS.length];
    case 9:
      return formatBytes(v % 2147483648);
    case 10:
      return String(v % 100);
    default:
      return '';
  }
}

/** Expand template + two numeric args into the message text. */
export function formatMessage(tpl: number, a0: number, a1: number): string {
  const c = COMPILED[tpl];
  let out = c.parts[0];
  for (let k = 0; k < c.kinds.length; k++) {
    const v = k === 0 ? a0 : k === 1 ? a1 : hash32(a0 ^ Math.imul(a1, 31) ^ k);
    out += fill(c.kinds[k], v) + c.parts[k + 1];
  }
  return out;
}

export function messageAt(store: LogStore, i: number): string {
  return formatMessage(store.tpl[i], store.a0[i], store.a1[i]);
}

/**
 * The text a search runs against: `source message`.
 * Highlight ranges are offsets into this string; `SOURCE_OFFSET` helpers split them back out.
 */
export function haystackAt(store: LogStore, i: number): string {
  return SOURCES[store.src[i]] + ' ' + messageAt(store, i);
}

export function severityAt(store: LogStore, i: number): (typeof SEVERITIES)[number] {
  return SEVERITIES[store.sev[i]];
}

const pad2 = (n: number) => (n < 10 ? '0' : '') + n;
const pad3 = (n: number) => (n < 10 ? '00' : n < 100 ? '0' : '') + n;

/** `11-26 14:03:22.481` in UTC. Hand-rolled: Intl is too slow for 20k rows a frame. */
export function formatTs(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}.${pad3(d.getUTCMilliseconds())}`;
}

export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}
