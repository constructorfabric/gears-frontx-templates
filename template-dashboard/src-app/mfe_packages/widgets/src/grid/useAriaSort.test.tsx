import { render } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useAriaSort } from './useAriaSort';

// A caller whose header sentence is its own, not the one this repo gives the kit grid: the hook
// matches the name it is handed and builds no sentence.
const nameOf = (label: string) => `Sortiere nach ${label}`;

function Table({ labels, sorted, direction, occurrence = 0 }: { labels: string[]; sorted?: string; direction?: 'asc' | 'desc'; occurrence?: number }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useAriaSort(root, sorted, direction, occurrence);
  return (
    <div ref={setRoot}>
      <table>
        <thead>
          <tr>
            {labels.map((label, index) => (
              <th key={index}>
                <button aria-label={nameOf(label)}>{label}</button>
              </th>
            ))}
          </tr>
        </thead>
      </table>
    </div>
  );
}

const sorts = () => [...document.querySelectorAll('th')].map((header) => header.getAttribute('aria-sort'));

describe('useAriaSort', () => {
  it('marks the header the given name belongs to ascending and the others none', async () => {
    const { rerender } = render(<Table labels={['Tag', 'Wert']} sorted={nameOf('Wert')} direction="asc" />);
    await vi.waitFor(() => expect(sorts()).toEqual(['none', 'ascending']));
    rerender(<Table labels={['Tag', 'Wert']} sorted={nameOf('Wert')} direction="desc" />);
    await vi.waitFor(() => expect(sorts()).toEqual(['none', 'descending']));
    rerender(<Table labels={['Tag', 'Wert']} sorted={undefined} direction="asc" />);
    await vi.waitFor(() => expect(sorts()).toEqual(['none', 'none']));
  });

  it('picks the occurrence-th of two headers that share their name', async () => {
    const props = { labels: ['x', 'x', 'y'], sorted: nameOf('x'), direction: 'asc' as const };
    const { rerender } = render(<Table {...props} />);
    await vi.waitFor(() => expect(sorts()).toEqual(['ascending', 'none', 'none']));
    rerender(<Table {...props} occurrence={1} />);
    await vi.waitFor(() => expect(sorts()).toEqual(['none', 'ascending', 'none']));
  });
});
