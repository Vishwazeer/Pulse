import { describe, expect, it } from 'vitest';
import { generateLogs, incidentsFor, makeLiveBatch } from './generator';
import { formatMessage, messageAt } from './format';
import { SEVERITIES, SOURCES, TEMPLATES } from './schema';

const END = Date.UTC(2026, 10, 26, 12, 0, 0);
const opts = { count: 20_000, seed: 42, endTime: END };

describe('generateLogs', () => {
  it('is deterministic for the same seed', () => {
    const a = generateLogs(opts);
    const b = generateLogs(opts);
    expect(a.count).toBe(20_000);
    expect(Array.from(a.ts)).toEqual(Array.from(b.ts));
    expect(Array.from(a.sev)).toEqual(Array.from(b.sev));
    expect(Array.from(a.src)).toEqual(Array.from(b.src));
    expect(Array.from(a.tpl)).toEqual(Array.from(b.tpl));
    expect(Array.from(a.a0)).toEqual(Array.from(b.a0));
    expect(Array.from(a.a1)).toEqual(Array.from(b.a1));
    expect(messageAt(a, 1234)).toBe(messageAt(b, 1234));
  });

  it('changes with the seed', () => {
    const a = generateLogs(opts);
    const b = generateLogs({ ...opts, seed: 43 });
    let same = 0;
    for (let i = 0; i < a.count; i++) if (a.tpl[i] === b.tpl[i] && a.a0[i] === b.a0[i]) same++;
    expect(same).toBeLessThan(a.count * 0.05);
  });

  it('keeps a snapshot of the first lines stable', () => {
    const s = generateLogs({ ...opts, count: 3 });
    const lines = [0, 1, 2].map((i) => `${SEVERITIES[s.sev[i]]} ${SOURCES[s.src[i]]} ${messageAt(s, i)}`);
    expect(lines).toMatchSnapshot();
  });

  it('produces sorted timestamps ending at endTime', () => {
    const s = generateLogs(opts);
    for (let i = 1; i < s.count; i++) expect(s.ts[i]).toBeGreaterThanOrEqual(s.ts[i - 1]);
    expect(s.ts[s.count - 1]).toBeLessThanOrEqual(END);
    expect(s.ts[0]).toBeGreaterThanOrEqual(END - 24 * 3600 * 1000);
  });

  it('keeps severity and source consistent with the template', () => {
    const s = generateLogs(opts);
    for (let i = 0; i < 2000; i++) {
      const t = TEMPLATES[s.tpl[i]];
      expect(s.sev[i]).toBe(t.sev);
      expect(t.sources).toContain(SOURCES[s.src[i]]);
    }
  });

  it('reports progress and reserves headroom', () => {
    const seen: number[] = [];
    const s = generateLogs({ ...opts, headroom: 500 }, (d) => seen.push(d), 5000);
    expect(seen).toEqual([5000, 10000, 15000, 20000, 20000]);
    expect(s.capacity).toBe(20_500);
  });

  it('places incidents from the seed alone', () => {
    expect(incidentsFor(7)).toEqual(incidentsFor(7));
    expect(incidentsFor(7)).not.toEqual(incidentsFor(8));
  });
});

describe('makeLiveBatch', () => {
  it('regenerates the same rows for the same indices', () => {
    const a = makeLiveBatch(42, 1_000_000, 5, END, END);
    const b = makeLiveBatch(42, 1_000_000, 5, END, END);
    expect(Array.from(a.tpl)).toEqual(Array.from(b.tpl));
    expect(Array.from(a.ts)).toEqual(Array.from(b.ts));
  });

  it('never goes back in time', () => {
    const b = makeLiveBatch(42, 0, 50, END - 10_000, END);
    expect(b.ts[0]).toBeGreaterThanOrEqual(END);
    for (let i = 1; i < b.length; i++) expect(b.ts[i]).toBeGreaterThanOrEqual(b.ts[i - 1]);
  });
});

describe('formatMessage', () => {
  it('fills every placeholder', () => {
    TEMPLATES.forEach((_, t) => {
      const msg = formatMessage(t, 123456789, 987654321);
      expect(msg).not.toMatch(/\{\w+\}/);
    });
  });
});
