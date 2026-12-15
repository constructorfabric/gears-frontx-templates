import { describe, expect, it } from 'vitest';

import type { GridRender, GridValue } from '../types';
import { checkGrid, pinnedCount, searchRows, shownTextOf, sortRows } from './gridModel';

const columns = (...keys: string[]) => keys.map((key) => ({ key }));
const rows = (width: number, count = 1): GridValue[][] => Array.from({ length: count }, () => Array.from({ length: width }, () => null));

describe('grid checks', () => {
  it('passes a consistent configuration', () => {
    const render: GridRender = { columns: columns('a', 'b', 'c'), column_groups: [{ title: 'G', members: ['b', 'c'] }], row_color: 'a' };
    expect(checkGrid(render, { rows: rows(3, 2) })).toBeNull();
  });

  it.each<[string, GridRender, number]>([
    ['column key b repeats', { columns: columns('a', 'b', 'b') }, 3],
    ['names z, which is not a column', { columns: columns('a', 'b'), column_groups: [{ title: 'G', members: ['z'] }] }, 2],
    ['is not contiguous', { columns: columns('a', 'b', 'c'), column_groups: [{ title: 'G', members: ['a', 'c'] }] }, 3],
    ['repeats a', { columns: columns('a', 'b'), column_groups: [{ title: 'G', members: ['a', 'a'] }] }, 2],
    ['column b is in groups G and H', { columns: columns('a', 'b', 'c'), column_groups: [{ title: 'G', members: ['a', 'b'] }, { title: 'H', members: ['b', 'c'] }] }, 3],
    ['row_color names z', { columns: columns('a'), row_color: 'z' }, 1],
  ])('fails when %s', (expected, render, width) => {
    expect(checkGrid(render, { rows: rows(width) })).toContain(expected);
  });

  it('fails a row that does not have one value per column, naming its index', () => {
    expect(checkGrid({ columns: columns('a', 'b') }, { rows: [[1, 2], [1]] })).toContain('row 1');
  });

  it.each([1, 0, -1])('fails total_rows %s, below the 2 rows delivered, naming no number', (total_rows) => {
    expect(checkGrid({ columns: columns('a') }, { rows: rows(1, 2), total_rows })).toBe('grid: total_rows is below the number of rows');
  });

  it.each([2.5, 1200.5, 1.5])('fails total_rows %s, not a whole number, naming no number', (total_rows) => {
    expect(checkGrid({ columns: columns('a') }, { rows: rows(1, 2), total_rows })).toBe('grid: total_rows is not a whole number');
  });

  it.each([2, 650, null, undefined])('passes total_rows %s with 2 rows delivered', (total_rows) => {
    expect(checkGrid({ columns: columns('a') }, { rows: rows(1, 2), total_rows })).toBeNull();
  });
});

describe('grid sort', () => {
  const values: GridValue[] = ['beta', 10, null, 'Alpha', 2, { text: 'alpha 2', href: '/a' }, 10];
  const sort = (direction: 'asc' | 'desc') => sortRows(values.map((value, index) => ({ value, index })), (item) => item.value, direction, 'en');

  it('puts numbers first, then strings by the collator, then nulls, keeping equal values in delivered order', () => {
    expect(sort('asc').map((item) => item.index)).toEqual([4, 1, 6, 3, 5, 0, 2]);
  });

  it('reverses within each group and keeps nulls last when descending', () => {
    expect(sort('desc').map((item) => item.index)).toEqual([1, 6, 4, 0, 5, 3, 2]);
  });

  // A cell of text and value shows and is searched by its text and sorts by its value: a date in words
  // keeps the order of its dates, not the order of its words.
  it('sorts a text and value cell by the value it carries, so a date in words sorts by its date', () => {
    const dates: GridValue[] = [
      { text: '15 Sep 2026', value: '2026-09-15' },
      { text: '1 Oct 2026', value: '2026-10-01' },
      { text: '2 Aug 2026', value: '2026-08-02' },
    ];
    const sortDates = (direction: 'asc' | 'desc') => sortRows(dates.map((value, index) => ({ value, index })), (item) => item.value, direction, 'en');
    expect(sortDates('asc').map((item) => (item.value as { text: string }).text)).toEqual(['2 Aug 2026', '15 Sep 2026', '1 Oct 2026']);
    expect(sortDates('desc').map((item) => (item.value as { text: string }).text)).toEqual(['1 Oct 2026', '15 Sep 2026', '2 Aug 2026']);
  });

  it('sorts numbers numerically first and keeps a null value last in both directions', () => {
    const cells: GridValue[] = [
      { text: 'Ten', value: 10 },
      { text: 'Unknown', value: null },
      { text: 'Two', value: 2 },
      { text: 'Words', value: 'beta' },
    ];
    const sortCells = (direction: 'asc' | 'desc') => sortRows(cells.map((value, index) => ({ value, index })), (item) => item.value, direction, 'en');
    expect(sortCells('asc').map((item) => (item.value as { text: string }).text)).toEqual(['Two', 'Ten', 'Words', 'Unknown']);
    expect(sortCells('desc').map((item) => (item.value as { text: string }).text)).toEqual(['Ten', 'Two', 'Words', 'Unknown']);
  });

  it('shows and searches a text and value cell by its text', () => {
    const column = { key: 'when' };
    expect(shownTextOf({ text: '15 Sep 2026', value: '2026-09-15' }, column, undefined, 'en')).toBe('15 Sep 2026');
    const items = [{ row: [{ text: '15 Sep 2026', value: '2026-09-15' } as GridValue] }, { row: ['Billing'] }];
    const found = searchRows(items, (item) => item.row, 'sep', [column], undefined, 'en');
    expect(found).toEqual([items[0]]);
  });

  it('fails a text and value cell that is malformed, and passes the old cells as before', () => {
    expect(checkGrid({ columns: columns('a') }, { rows: [[{ text: 5, value: '2026-09-15' } as unknown as GridValue]] })).toContain('neither a link nor a text and value cell');
    expect(checkGrid({ columns: columns('a') }, { rows: [[{ text: '15 Sep 2026', value: true } as unknown as GridValue]] })).toContain('neither a link nor a text and value cell');
    expect(checkGrid({ columns: columns('a') }, { rows: [[{ text: '15 Sep 2026' } as unknown as GridValue]] })).toContain('neither a link nor a text and value cell');
    expect(checkGrid({ columns: columns('a') }, { rows: [[{ text: 'x', value: 'y', note: 'z' } as unknown as GridValue]] })).toContain('neither a link nor a text and value cell');
    expect(checkGrid({ columns: columns('a') }, { rows: [[{ text: '15 Sep 2026', value: '2026-09-15' }]] })).toBeNull();
    expect(checkGrid({ columns: columns('a', 'b', 'c', 'd') }, { rows: [['plain', 3, null, { text: 'l', href: '/x' }]] })).toBeNull();
  });

  it('refuses a text and value cell in a progress column and in a sparkline column, through the kind checks', () => {
    expect(checkGrid({ columns: [{ key: 'p', kind: 'progress' }] }, { rows: [[{ text: 'x', value: 0.5 }]] })).toContain('progress');
    expect(checkGrid({ columns: [{ key: 's', kind: 'sparkline' }] }, { rows: [[{ text: 'x', value: 0.5 }]] })).toContain('not a list');
  });
});

describe('grid helpers', () => {
  it('extends a frozen count that cuts a group to the end of the group', () => {
    const render: GridRender = { columns: columns('a', 'b', 'c', 'd'), frozen_columns: 2, column_groups: [{ title: 'G', members: ['b', 'c'] }] };
    expect(pinnedCount(render)).toBe(3);
    expect(pinnedCount({ ...render, frozen_columns: 9 })).toBe(4);
    expect(pinnedCount({ ...render, frozen_columns: undefined })).toBe(0);
  });
});
