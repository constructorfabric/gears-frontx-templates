import { render } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useAriaSort } from './useAriaSort';

function Table({ sorted, direction }: { sorted?: string; direction?: 'asc' | 'desc' }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useAriaSort(root, sorted, direction);
  return (
    <div ref={setRoot}>
      <table>
        <thead>
          <tr>
            <th data-column-id="col_0">
              <button aria-label="Sortiere nach 0">0</button>
            </th>
            <th data-column-id="col_1">
              <button aria-label="Sortiere nach 1">1</button>
            </th>
            <th data-column-id="col_2">still</th>
          </tr>
        </thead>
      </table>
    </div>
  );
}

function GroupedTable({ sorted, direction }: { sorted?: string; direction?: 'asc' | 'desc' }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useAriaSort(root, sorted, direction);
  // The kit draws the members of a group into a second header row, so the page does not draw the headers in
  // column order: the header of the first column stands third.
  return (
    <div ref={setRoot}>
      <table>
        <thead>
          <tr>
            <th>group</th>
            <th data-column-id="col_2">
              <button aria-label="Sortiere nach 2">2</button>
            </th>
          </tr>
          <tr>
            <th data-column-id="col_0">
              <button aria-label="Sortiere nach 0">0</button>
            </th>
            <th data-column-id="col_1">
              <button aria-label="Sortiere nach 1">1</button>
            </th>
          </tr>
        </thead>
      </table>
    </div>
  );
}

const sorts = () => [...document.querySelectorAll('th')].map((header) => header.getAttribute('aria-sort'));

describe('useAriaSort', () => {
  it('marks the header the given column id names ascending and the others none', async () => {
    const { rerender } = render(<Table sorted="col_1" direction="asc" />);
    await vi.waitFor(() => expect(sorts()).toEqual(['none', 'ascending', null]));
    rerender(<Table sorted="col_1" direction="desc" />);
    await vi.waitFor(() => expect(sorts()).toEqual(['none', 'descending', null]));
    rerender(<Table sorted={undefined} direction="asc" />);
    await vi.waitFor(() => expect(sorts()).toEqual(['none', 'none', null]));
  });

  it('marks the header by its id, not by its place among the drawn rows', async () => {
    render(<GroupedTable sorted="col_0" direction="asc" />);
    await vi.waitFor(() => expect(sorts()).toEqual([null, 'none', 'ascending', 'none']));
  });
});
