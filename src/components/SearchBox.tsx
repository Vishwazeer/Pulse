import { forwardRef } from 'react';
import type { Query } from '../lib/search';
import { formatInt } from '../lib/format';

interface Props {
  query: Query;
  onChange: (q: Query) => void;
  total: number;
  ms: number | null;
  where: string;
  pending: boolean;
  error: string | null;
}

export const SearchBox = forwardRef<HTMLInputElement, Props>(function SearchBox({ query, onChange, total, ms, where, pending, error }, ref) {
  return (
    <div className={error ? 'search search--error' : 'search'}>
      <svg className="search__icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <input
        ref={ref}
        className="search__input"
        type="search"
        spellCheck={false}
        autoComplete="off"
        placeholder={query.regex ? 'Regular expression, e.g. fail(ed)? .* root' : 'Search messages and sources'}
        aria-label="Search log lines"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'search-error' : 'search-stats'}
        value={query.text}
        onChange={(e) => onChange({ ...query, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (query.text) onChange({ ...query, text: '' });
            else e.currentTarget.blur();
          }
        }}
        data-testid="search-input"
      />
      {!query.text && <kbd className="search__kbd">/</kbd>}
      <span
        id="search-stats"
        className={pending ? 'search__stats search__stats--pending num' : 'search__stats num'}
        aria-live="polite"
        aria-busy={pending}
        data-testid="search-stats"
      >
        <span data-testid="match-count">{formatInt(total)}</span>
        <span className="search__unit">{total === 1 ? 'match' : 'matches'}</span>
        {ms !== null && (
          <span className="search__ms" title={`Last search ran on the ${where}`}>
            {ms < 1 ? ms.toFixed(2) : ms.toFixed(0)} ms
          </span>
        )}
      </span>
      <div className="search__toggles">
        <button
          type="button"
          className="toggle"
          aria-pressed={query.regex}
          title="Regular expression"
          aria-label="Regular expression"
          onClick={() => onChange({ ...query, regex: !query.regex })}
          data-testid="regex-toggle"
        >
          .*
        </button>
        <button
          type="button"
          className="toggle"
          aria-pressed={query.caseSensitive}
          title="Match case"
          aria-label="Match case"
          onClick={() => onChange({ ...query, caseSensitive: !query.caseSensitive })}
        >
          Aa
        </button>
      </div>
      {error && (
        <p id="search-error" className="search__error" role="alert" data-testid="search-error">
          {error}
        </p>
      )}
    </div>
  );
});
