import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChartLineIcon, Table2Icon } from 'lucide-react';
import { Button } from '@gears-frontx/ui-kit';

import type { WidgetTexts } from '../states';
import styles from '../widgets.module.css';
import { useDataVersion } from '../grid/useDataVersion';
import { DataView, type ValuesTable } from './DataView';

/** The keyboard bridge of the chart: `current` tries to pick the chart's active mark, and answers whether it did. */
export interface KeyboardPicks {
  current: (() => boolean) | undefined;
}

/** What a chart draws given the pick handler: a click on a mark picks the row of the values table it stands for, and the series of the mark when the chart knows one. */
export type DrawChart = (onPick: ((row: number, series?: number) => void) | undefined, keyboard: KeyboardPicks) => ReactNode;

/**
 * Holds a chart and, when `drill_down` is on, its data view: a button switches
 * between them, and a click on a mark opens the data view with that mark's row
 * picked. With drill-down off the chart draws no clickable marks. With
 * `drill_down: "host"` the marks hand their picks to the host through
 * `pickMark`, and the widget draws no data view of its own; without a pick
 * function in its context (a direct mount outside the runtime) the chart draws
 * as with drill-down off, so no dead mark keeps a Tab stop.
 */
export function ChartShell({
  drillDown: asked,
  laidOut = true,
  table,
  draw,
  label,
  texts,
  format,
  locale,
  container,
  pickMark,
}: {
  drillDown: boolean | 'host';
  /**
   * Whether the chart's measured box is laid out (`isLaidOut`); the chart is drawn only then. A chart drawn with the
   * chart library passes it; one drawn without it (the funnel, the heatmap) leaves it out.
   */
  laidOut?: boolean;
  table: ValuesTable;
  draw: DrawChart;
  label: string;
  texts: WidgetTexts;
  format: (value: string | number | null, column: number, row: number) => string;
  locale: string;
  container?: HTMLElement | ShadowRoot | null;
  /** The host's pick function, when the widget's context carries one (`drill_down: "host"`); without it a pick does nothing. */
  pickMark?: (pick: { row: number; series?: number; values: unknown[] }) => void;
}) {
  // The drill_down the chart draws by: "host" takes a host pick function, and one mounting the widget outside the
  // runtime (WidgetContext.pickMark absent) draws as with drill-down off, so no mark keeps a Tab stop that picks
  // nothing.
  const drillDown = asked === 'host' && pickMark === undefined ? false : asked;
  const [view, setView] = useState<{ data: boolean; picked: number | null; version: number }>({ data: false, picked: null, version: 0 });
  // A pick names a row of the values the chart had then; new values drop it, so no other point is opened in its place.
  // The content key is built only with the data view on: without it nothing is picked, and a chart redraws on every resize.
  // It covers the rows only: a new language renames the headings and keeps the pick.
  const version = useDataVersion(drillDown === true ? JSON.stringify(table.rows) : null);
  const picked = view.version === version ? view.picked : null;
  // The one-event latch of the host picks: one activation of a mark may reach the chart twice (a bar and its chart
  // both see the same click), and the host gets one pick for it. The latch lives for the rest of the event's task.
  const latched = useRef(false);
  // The keyboard bridge the drawn chart fills (KeyboardPicks), read by the keydown of the chart's box below.
  const keyboard = useRef<KeyboardPicks['current']>(undefined);
  const send = (row: number, series?: number) => {
    if (latched.current) return;
    latched.current = true;
    queueMicrotask(() => {
      latched.current = false;
    });
    pickMark?.({ row, ...(series === undefined ? {} : { series }), values: table.rows[row] ?? [] });
  };
  if (drillDown === 'host') {
    return (
      <div
        className={styles.chart}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          // The chart keeps its own Tab stop, arrows and tooltip; here only a pick of the active mark takes Enter or
          // Space, and only then is the default held, so Space still scrolls the page wherever nothing is picked. With
          // Alt, Ctrl or Meta held the key is a shortcut of the browser and picks nothing.
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          if ((event.key === 'Enter' || event.key === ' ') && keyboard.current?.()) event.preventDefault();
        }}
      >
        {laidOut ? draw(send, keyboard) : null}
      </div>
    );
  }
  if (!drillDown) return <div className={styles.chart}>{laidOut ? draw(undefined, keyboard) : null}</div>;
  return (
    <div className={styles.chartShell}>
      <div className={styles.chartActions}>
        {/* The label names the view the button opens, so the button carries no pressed state, which would contradict it. */}
        <Button variant="ghost" size="sm" icon={view.data ? <ChartLineIcon /> : <Table2Icon />} onClick={() => setView({ data: !view.data, picked: null, version })}>
          {view.data ? texts.showChart : texts.showData}
        </Button>
      </div>
      {view.data ? (
        <DataView key={picked ?? 'all'} table={table} version={version} picked={picked} label={label} format={format} locale={locale} texts={texts} container={container} />
      ) : (
        <div className={`${styles.chart} ${styles.clickable}`}>{laidOut ? draw((row) => setView({ data: true, picked: row, version }), keyboard) : null}</div>
      )}
    </div>
  );
}
