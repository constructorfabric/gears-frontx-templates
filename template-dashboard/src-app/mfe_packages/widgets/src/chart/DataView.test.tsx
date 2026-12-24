import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_WIDGET_TEXTS } from '../states';
import { DataView } from './DataView';

const TABLE = { columns: ['day', 'Orders', 'Target'], rows: [['Mon', 12, 10], ['Tue', 7, 10], ['Wed', null, 10]] };
const format = (value: string | number | null) => (value === null ? '' : String(value));

describe('DataView', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('lists every delivered value and opens the picked row to show its fields, marked as current', async () => {
    const { rerender } = render(<DataView table={TABLE} picked={1} label="Data of Orders" format={format} locale="en" />);
    const region = await screen.findByRole('region', { name: 'Data of Orders' });
    const rows = () => within(region).queryAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 0).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
    // The opened Tue row lists its fields under it: their names and Tue's values.
    await vi.waitFor(() => expect(rows()).toEqual([['Mon', '12', '10'], ['Tue', '7', '10'], ['day', 'Tue', ''], ['Orders', '7', ''], ['Target', '10', ''], ['Wed', '', '10']]));
    expect(within(region).getByText('Tue', { selector: '[aria-current="true"]' })).toBeTruthy();
    // A new language renames the fields of the open row along with the headings.
    rerender(<DataView table={{ ...TABLE, columns: ['Tag', 'Bestellungen', 'Ziel'] }} picked={1} label="Data of Orders" format={format} locale="de" />);
    await vi.waitFor(() => expect(rows().slice(2, 5)).toEqual([['Tag', 'Tue', ''], ['Bestellungen', '7', ''], ['Ziel', '10', '']]));
  });

  it('scrolls the picked row just under the header once its fields show', async () => {
    const rowsAtScroll: number[] = [];
    Element.prototype.scrollIntoView = vi.fn(function scroll(this: Element) {
      rowsAtScroll.push(this.querySelector('[aria-current="true"]') ? screen.getAllByRole('row').length : -1);
    });
    // jsdom has no layout: the header is 30px tall, the picked cell sits 300px below the top of everything else.
    const rect = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => null }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function measure(this: Element) {
      if (this.tagName === 'THEAD') return rect(100, 30);
      if (this.tagName === 'TD' && this.querySelector('[aria-current="true"]')) return rect(400, 40);
      return rect(100, 200);
    });
    const scrolledTo = vi.spyOn(Element.prototype, 'scrollTop', 'set');
    render(
      <div style={{ overflowY: 'auto' }} data-testid="scroller">
        <DataView table={TABLE} picked={1} label="Data of Orders" format={format} locale="en" />
      </div>,
    );
    // The header row, the three data rows and the three field rows of the picked one.
    await vi.waitFor(() => expect(rowsAtScroll).toEqual([7]));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    // The nearest ancestor of the table that scrolls is scrolled. jsdom does not apply the kit CSS, so this wrapper
    // stands in for the kit's table container, the table's scroll area in a browser; that is checked in the dev preview.
    expect(scrolledTo).toHaveBeenCalledTimes(1);
    expect(scrolledTo).toHaveBeenCalledWith(400 - 100 - 30);
    expect(scrolledTo.mock.contexts[0]).toBe(screen.getByTestId('scroller'));
  });

  it('sets the kit table floor variable to a floor per column plus the open button', async () => {
    // A pin on the kit's documented table floor variable; the layout it gives is checked in the dev preview.
    const { container } = render(<DataView table={TABLE} label="Data of Orders" format={format} locale="en" />);
    await screen.findByText('Mon');
    const root = container.querySelector<HTMLElement>('[style*="--data-grid-table-min-inline-size"]');
    expect(root?.style.getPropertyValue('--data-grid-table-min-inline-size')).toBe(`${3 * 112 + 32}px`);
  });

  it('shows new values when its table changes', async () => {
    const { rerender } = render(<DataView table={{ columns: ['k', 'v'], rows: [['a', 1]] }} label="Live" format={format} locale="en" />);
    await screen.findByText('a');
    rerender(<DataView table={{ columns: ['k', 'v'], rows: [['b', 2]] }} label="Live" format={format} locale="en" />);
    expect(await screen.findByText('b')).toBeTruthy();
    expect(screen.queryByText('a')).toBeNull();
  });

  it('shows a new language in its values and headings and keeps the viewer\'s sort', async () => {
    const user = userEvent.setup();
    const table = { columns: ['k', 'v'], rows: [['a', 1234.5], ['b', 2345.5]] };
    const formatIn = (locale: string) => (value: string | number | null) => (typeof value === 'number' ? value.toLocaleString(locale) : String(value ?? ''));
    const { rerender } = render(<DataView table={table} label="Live" format={formatIn('en')} locale="en" />);
    const region = await screen.findByRole('region', { name: 'Live' });
    await within(region).findByText('1,234.5');
    await user.click(within(region).getAllByRole('button', { name: /sorting of 'v'/ })[0]);
    const values = () => within(region).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[1].textContent);
    await vi.waitFor(() => expect(values()).toEqual(['2,345.5', '1,234.5']));
    // No version is passed, so the data view keys the grid by the rows itself: renamed headings keep it.
    rerender(<DataView table={{ ...table, columns: ['k', 'W'] }} label="Live" format={formatIn('de')} locale="de" />);
    await vi.waitFor(() => expect(values()).toEqual(['2.345,5', '1.234,5']));
    await vi.waitFor(() => expect(within(region).getByRole('columnheader', { name: /W/ }).getAttribute('aria-sort')).toBe('descending'));
  });

  it('marks the sorted one of two headers with the same label', async () => {
    const user = userEvent.setup();
    render(<DataView table={{ columns: ['Orders', 'Orders'], rows: [['a', 1], ['b', 2]] }} label="Same" format={format} locale="en" />);
    const region = await screen.findByRole('region', { name: 'Same' });
    await within(region).findByText('a');
    await user.click(within(region).getAllByRole('button', { name: /sorting of 'Orders'/ })[1]);
    await vi.waitFor(() => expect(within(region).getAllByRole('columnheader').map((header) => header.getAttribute('aria-sort'))).toEqual(['none', 'descending']));
  });

  it.each([
    ['one sentence for every column', () => 'Sortierung ändern', 'Sortierung ändern'],
    ['one sentence per case of the heading', (column: string) => `Sortierung ändern: ${column.toLowerCase()}`, 'Sortierung ändern: total'],
  ] as const)('counts the earlier columns by the sentence, when changeSorting gives %s', async (_name, changeSorting, sentence) => {
    // A product's `changeSorting` may name two different headings with one sentence: the header is found by the
    // sentence, so the earlier columns count by the sentence they get, not by the heading.
    const texts = { ...DEFAULT_WIDGET_TEXTS, grid: { ...DEFAULT_WIDGET_TEXTS.grid, changeSorting } };
    const { container } = render(
      <DataView table={{ columns: ['Total', 'TOTAL'], rows: [[11, 21], [13, 22]] }} label="Data of Orders" format={format} locale="en" texts={texts} />,
    );
    await within(container).findByText('11');
    const buttons = within(container).getAllByRole('button', { name: sentence });
    expect(buttons).toHaveLength(2);
    await userEvent.setup().click(buttons[1]);
    await vi.waitFor(() =>
      expect(within(container).getAllByRole('columnheader').map((header) => header.getAttribute('aria-sort'))).toEqual(['none', 'descending']),
    );
  });

  it('names each sort button by the sentence it gives the grid and marks the sorted header', async () => {
    const user = userEvent.setup();
    render(<DataView table={{ columns: ['day', 'v'], rows: [['Mon', 2], ['Tue', 1]] }} label="Data of Orders" format={format} locale="en" />);
    const region = await screen.findByRole('region', { name: 'Data of Orders' });
    await within(region).findByText('Mon');
    // The button's name is the sentence in the texts, the one the grid receives as its messages.
    const button = within(region).getByRole('button', { name: DEFAULT_WIDGET_TEXTS.grid.changeSorting('day') });
    expect(button.getAttribute('aria-label')).toBe(DEFAULT_WIDGET_TEXTS.grid.changeSorting('day'));
    await user.click(button);
    const header = button.closest('th');
    expect(header).toBeTruthy();
    await vi.waitFor(() => expect(header!.getAttribute('aria-sort')).toBe('descending'));
    expect(within(region).getAllByRole('columnheader').map((cell) => cell.getAttribute('aria-sort'))).toEqual(['descending', 'none']);
  });

  it('marks the sorted header with aria-sort', async () => {
    const user = userEvent.setup();
    render(<DataView table={TABLE} label="Data of Orders" format={format} locale="en" />);
    const region = await screen.findByRole('region', { name: 'Data of Orders' });
    await within(region).findByText('Mon');
    await user.click(within(region).getAllByRole('button', { name: /sorting of 'Orders'/ })[0]);
    await vi.waitFor(() => expect(within(region).getByRole('columnheader', { name: /Orders/ }).getAttribute('aria-sort')).toBe('descending'));
    // Descending by Orders: 12, 7, then the null value last.
    expect(within(region).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)).toEqual(['Mon', 'Tue', 'Wed']);
    expect(within(region).getByRole('columnheader', { name: /day/ }).getAttribute('aria-sort')).toBe('none');
  });
});
