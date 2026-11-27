import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SearchBox } from './SearchBox';
import { SeverityChip } from './LogRow';
import { renderMarked } from './marked';
import { FilterBar } from './FilterBar';
import { EMPTY_QUERY, OPEN_FILTER } from '../lib/search';

describe('SearchBox', () => {
  const base = { total: 1_000_000, ms: 12.4, where: 'worker', pending: false, error: null };

  it('shows the match count and query time', () => {
    render(<SearchBox query={EMPTY_QUERY} onChange={() => {}} {...base} />);
    expect(screen.getByTestId('match-count')).toHaveTextContent('1,000,000');
    expect(screen.getByText('12 ms')).toBeInTheDocument();
  });

  it('reports typing and toggles regex mode', () => {
    const onChange = vi.fn();
    render(<SearchBox query={EMPTY_QUERY} onChange={onChange} {...base} />);
    fireEvent.change(screen.getByLabelText('Search log lines'), { target: { value: 'root' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_QUERY, text: 'root' });
    fireEvent.click(screen.getByRole('button', { name: 'Regular expression' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_QUERY, regex: true });
  });

  it('announces an invalid regex next to the field', () => {
    render(<SearchBox query={{ ...EMPTY_QUERY, text: '(', regex: true }} onChange={() => {}} {...base} error="Unterminated group" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Unterminated group');
    expect(screen.getByLabelText('Search log lines')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('renderMarked', () => {
  it('wraps matched runs in <mark>', () => {
    const { container } = render(<p>{renderMarked('Failed password for root', [7, 15], 0)}</p>);
    expect(container.querySelector('mark')).toHaveTextContent('password');
    expect(container).toHaveTextContent('Failed password for root');
  });

  it('applies an offset so source and message can share one range list', () => {
    const { container } = render(<p>{renderMarked('root login', [2, 4, 9, 13], 9)}</p>);
    expect(container.querySelector('mark')).toHaveTextContent('root');
  });
});

describe('FilterBar', () => {
  it('toggles a level off', () => {
    const onFilter = vi.fn();
    render(<FilterBar filter={OPEN_FILTER} onFilter={onFilter} sevTotals={[1, 2, 3, 4, 5]} range={null} onClearRange={() => {}} />);
    fireEvent.click(screen.getByTestId('level-DEBUG'));
    expect(onFilter).toHaveBeenCalledWith({ ...OPEN_FILTER, sevMask: OPEN_FILTER.sevMask & ~1 });
  });

  it('renders a level chip', () => {
    render(<SeverityChip sev={3} />);
    expect(screen.getByText('ERROR')).toHaveClass('sev--error');
  });
});
