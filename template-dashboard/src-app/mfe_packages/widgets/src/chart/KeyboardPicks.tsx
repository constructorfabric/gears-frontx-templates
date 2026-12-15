import { useLayoutEffect, useRef } from 'react';
import { useActiveTooltipDataPoints } from 'recharts';

import type { KeyboardPicks } from './ChartShell';

/**
 * The keyboard bridge of a chart drawn with the chart library, drawn only for
 * `drill_down: "host"`: the chart's accessibility layer keeps one Tab stop on
 * the chart, the arrows move its active mark, and the chart's own Enter works
 * on its tooltip. This bridge answers the chart box's keydown with the pick of
 * the active mark: the row of the values table the active point stands in, and
 * the series when `rowOf` names one. It draws nothing and needs the chart's
 * own state, so it stands among the chart's children.
 */
export function KeyboardPicks({
  keyboard,
  onPick,
  rowOf,
}: {
  keyboard: KeyboardPicks;
  onPick: ((row: number, series?: number) => void) | undefined;
  /** The values-table row of one active point of the chart, or undefined when the point names no row of the table. */
  rowOf: (point: unknown) => { row: number; series?: number } | undefined;
}) {
  const points = useActiveTooltipDataPoints();
  const props = useRef({ onPick, rowOf });
  props.current = { onPick, rowOf };
  useLayoutEffect(() => {
    keyboard.current = () => {
      const point = points?.[0];
      const found = point === undefined ? undefined : props.current.rowOf(point);
      if (!found || !props.current.onPick) return false;
      props.current.onPick(found.row, found.series);
      return true;
    };
    return () => {
      keyboard.current = undefined;
    };
  });
  return null;
}
