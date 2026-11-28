import { describe, expect, it } from 'vitest';
import { generateLogs } from './generator';
import { haystackAt } from './format';
import { canNarrow, compileQuery, escapeRegExp, MAX_RANGES, OPEN_FILTER, searchIndices, type Query } from './search';

const q = (text: string, extra: Partial<Query> = {}): Query => ({ text, regex: false, caseSensitive: false, ...extra });

function matcherFor(query: Query) {
  const c = compileQuery(query);
  if (!c.ok) throw new Error(c.error);
  return c.matcher!;
}

describe('compileQuery', () => {
  it('treats an empty query as match-all', () => {
    expect(compileQuery(q(''))).toEqual({ ok: true, matcher: null });
  });

  it('matches plain text case-insensitively by default', () => {
    const m = matcherFor(q('failed PASSWORD'));
    expect(m.test('auth-gateway Failed password for root')).toBe(true);
    expect(m.test('auth-gateway Accepted publickey')).toBe(false);
  });

  it('respects match case', () => {
    const m = matcherFor(q('Failed', { caseSensitive: true }));
    expect(m.test('Failed password')).toBe(true);
    expect(m.test('failed password')).toBe(false);
  });

  it('escapes regex characters in plain mode', () => {
    const m = matcherFor(q('10.0.1.5'));
    expect(m.test('from 10.0.1.5 port')).toBe(true);
    expect(m.test('from 10a0b1c5 port')).toBe(false);
    expect(escapeRegExp('a.b*c')).toBe('a\\.b\\*c');
  });

  it('supports regular expressions', () => {
    const m = matcherFor(q('port (22|443)\\b', { regex: true }));
    expect(m.test('from 10.0.0.1 port 443')).toBe(true);
    expect(m.test('from 10.0.0.1 port 4431')).toBe(false);
  });

  it('reports an invalid regex instead of throwing', () => {
    const c = compileQuery(q('fail(', { regex: true }));
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error.length).toBeGreaterThan(0);
  });

  it('rejects pathological regexes with nested quantifiers or quantified alternations', () => {
    for (const bad of ['(a+)+', '((a+)b)*', '(a|aa)+', '(.*a){3,}', 'a{101}']) {
      const c = compileQuery(q(bad, { regex: true }));
      expect(c.ok).toBe(false);
      if (!c.ok) expect(c.error.length).toBeGreaterThan(0);
    }
    expect(compileQuery(q('[a+]+', { regex: true })).ok).toBe(true);
    expect(compileQuery(q('(22|443)\\b', { regex: true })).ok).toBe(true);
  });

  it('returns highlight ranges for every match', () => {
    const m = matcherFor(q('ab'));
    expect(m.ranges('xxABxab')).toEqual([2, 4, 5, 7]);
  });

  it('skips zero-length matches and caps the range count', () => {
    expect(matcherFor(q('x*', { regex: true })).ranges('aaxa')).toEqual([2, 3]);
    expect(matcherFor(q('.', { regex: true })).ranges('a'.repeat(100)).length).toBe(MAX_RANGES * 2);
  });
});

describe('searchIndices', () => {
  const store = generateLogs({ count: 30_000, seed: 9, endTime: Date.UTC(2026, 0, 1) });

  it('returns every row for an empty query and open filter', () => {
    const all = searchIndices(store, null, OPEN_FILTER);
    expect(all.length).toBe(store.count);
    expect(all[0]).toBe(0);
    expect(all[all.length - 1]).toBe(store.count - 1);
  });

  it('agrees with a brute-force scan', () => {
    const query = q('failed');
    const m = matcherFor(query);
    const got = Array.from(searchIndices(store, m, OPEN_FILTER));
    const want: number[] = [];
    for (let i = 0; i < store.count; i++) if (/failed/i.test(haystackAt(store, i))) want.push(i);
    expect(got).toEqual(want);
    expect(got.length).toBeGreaterThan(0);
  });

  it('matches on the source name too', () => {
    const got = searchIndices(store, matcherFor(q('vault-agent')), OPEN_FILTER);
    expect(got.length).toBeGreaterThan(0);
  });

  it('narrows from previous results to the same answer as a full scan', () => {
    const prev = searchIndices(store, matcherFor(q('fail')), OPEN_FILTER);
    const narrowed = searchIndices(store, matcherFor(q('failed pass')), OPEN_FILTER, prev);
    const full = searchIndices(store, matcherFor(q('failed pass')), OPEN_FILTER);
    expect(Array.from(narrowed)).toEqual(Array.from(full));
  });
});

describe('canNarrow', () => {
  const f = OPEN_FILTER;
  it('allows extending a plain query', () => {
    expect(canNarrow(q('fail'), q('failed'), f, f)).toBe(true);
    expect(canNarrow(q('FAIL'), q('xfailed'), f, f)).toBe(true);
  });
  it('refuses regex, shortened queries, case changes and wider filters', () => {
    expect(canNarrow(q('fail', { regex: true }), q('failed'), f, f)).toBe(false);
    expect(canNarrow(q('failed'), q('fail'), f, f)).toBe(false);
    expect(canNarrow(q('fail'), q('failed', { caseSensitive: true }), f, f)).toBe(false);
    expect(canNarrow(q(''), q('a'), f, f)).toBe(false);
    expect(canNarrow(q('fail'), q('failed'), { ...f, sevMask: 1 }, f)).toBe(false);
  });
});
