import { useEffect } from 'react';
import { Empty, EmptyHeader, EmptyTitle, Text, VisuallyHidden } from '@gears-frontx/ui-kit';

import type { WidgetTexts } from '@gears-frontx/frontx-dashboard-root/contract';

import { hasVisibleText } from './links';
import styles from './widgets.module.css';

/*
 * The words a widget draws or speaks are typed by `WidgetTexts` in the dashboard package's contract: the root
 * needs the type for its option, and this package already depends on the contract, not the reverse. This
 * package keeps the built-in English words and re-exports the types its consumers name.
 */
export type { WidgetTexts, WidgetTextsPart, WidgetTextsByLanguage } from '@gears-frontx/frontx-dashboard-root/contract';

export const DEFAULT_WIDGET_TEXTS: WidgetTexts = {
  empty: 'No data to show',
  cannotBeShown: 'This widget cannot be shown',
  showData: 'Show data',
  showChart: 'Show chart',
  dataOf: (title) => `Data of ${title}`,
  rowMeaning: { success: 'Success', warning: 'Warning', error: 'Error', info: 'Info' },
  chart: 'Chart',
  table: 'Table',
  columns: { series: 'Series', x: 'x', y: 'y', label: 'Label', value: 'Value', size: 'Size' },
  trend: { up: 'Up', down: 'Down', flat: 'No change' },
  ranked: { value: 'Value', secondary: 'Secondary' },
  progress: { reached: (current, target) => `${current} of ${target}`, goal: 'Goal', goalOutside: 'outside the bar' },
  radial: { name: 'Progress', reached: (current, target) => `${current} of ${target}`, goal: 'Goal', overTarget: 'over the target', goalOutside: 'outside the ring' },
  metric: {
    reference: 'Reference',
    difference: (reference) => `Difference from ${reference}`,
    points: (points) => `${points} pp`,
    pointsSpoken: (points) => `${points} percentage points`,
  },
  pie: { total: 'Total' },
  funnel: { conversion: 'Conversion', ofPrevious: (share) => `${share} of the previous stage` },
  radar: { axis: 'Axis' },
  treemap: {
    group: 'Group',
    share: 'Share',
    other: 'Other',
    ofTotal: (share) => `${share} of the total`,
    belowZero: (count, shown) => (count === 1 ? `${shown} item below 0 is not shown` : `${shown} items below 0 are not shown`),
  },
  waterfall: { change: 'Change', running: 'Running total', increase: 'Increase', decrease: 'Decrease', total: 'Total' },
  feed: { name: 'Activity', showMore: 'Show more', tone: { neutral: 'Neutral', success: 'Success', warning: 'Warning', danger: 'Error', info: 'Info' } },
  link: { newTab: 'opens in a new tab' },
  grid: {
    search: 'Search the table',
    searchPartial: 'Search only the loaded rows',
    noMatch: 'No rows match the search',
    partial: ({ shown, total }) => `Loaded ${shown} of ${total} rows`,
    sparkline: ({ first, last, min, max }) => `First ${first}, last ${last}, lowest ${min}, highest ${max}`,
    changeSorting: (column) => `Change sorting of '${column}' column`,
    expandRow: 'Expand row',
    collapseRow: 'Collapse row',
    loadError: 'Something went wrong',
    loadErrorBody: 'An error occurred while loading',
  },
  pager: {
    name: 'Pagination',
    nameFor: (grid) => `${grid} pagination`,
    pageSize: 'Items per page',
    goTo: (page) => `Go to page ${page}`,
    // The kit's own line says "1 items" for one row; the word takes its plural form by the raw count here.
    position: (page, pages, rows) => `Page ${page} of ${pages} (${rows} ${rows === 1 ? 'item' : 'items'})`,
    positionShort: (page, pages) => `Page ${page} of ${pages}`,
  },
};

/**
 * The name a widget gives itself for assistive technology: the first of `names` with a character once its ends are
 * trimmed, in the order given (the label its renderer passes, the title of its payload, its own text), so a blank or
 * whitespace-only title falls back to the next one.
 */
export function accessibleNameOf(...names: (string | undefined)[]): string {
  for (const name of names) {
    const trimmed = name?.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/**
 * The text of a widget's empty state: the host's `empty_text` from the payload as written, or the widget's own
 * `texts.empty` when there is none or it holds nothing visible (only spaces or invisible characters).
 */
export function emptyTextOf(text: string | undefined, texts: WidgetTexts): string {
  return text !== undefined && hasVisibleText(text) ? text : texts.empty;
}

/**
 * The empty state every widget owns: valid data that meets its data type's empty condition. `text` is the payload's
 * `empty_text`, shown in place of the widget's own text.
 */
export function WidgetEmpty({ texts, text }: { texts: WidgetTexts; text?: string }) {
  return (
    // WORKAROUND: The kit caps an Empty at a max-width of 32rem. The empty state fills its cell as every widget does, so no short box stands at the cell's left.
    <Empty className={styles.fill} style={{ maxWidth: 'none' }}>
      <EmptyHeader>
        <EmptyTitle>{emptyTextOf(text, texts)}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
}

/** The widget's own cannot-be-shown state: static, with no error text. The problem goes to the console only. */
export function WidgetCannotBeShown({ texts, problem }: { texts: WidgetTexts; problem: string }) {
  useEffect(() => console.error(`[widget] ${problem}`), [problem]);
  return (
    <Text tone="muted" render={<p />} className={styles.cannot}>
      {texts.cannotBeShown}
    </Text>
  );
}

/** A text alternative of the values a widget shows only as graphics, for assistive technology. `note` adds a word of
 * its own above the table, as a treemap names the items it draws no tile for. */
export function ValuesText({ caption, columns, rows, note }: { caption: string; columns: string[]; rows: string[][]; note?: string }) {
  return (
    <VisuallyHidden>
      {note ? <p>{note}</p> : null}
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={index} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((value, index) => (
                <td key={index}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </VisuallyHidden>
  );
}
