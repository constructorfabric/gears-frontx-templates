/*
 * The drawn edge of every stacked area point of the cartesian chart: where a point of an area that shares a
 * stack group with bars or areas really stands, which is the group's running total, not the point's own value.
 * Pure, its inputs as parameters, so the chart calls it with the rows it has drawn.
 */

import type { ChartRow } from './valueLabels';

export interface AreaEdgesInputs {
  /** The rows of the chart data, in row order, with each series' drawn value under `s<i>`. */
  rows: readonly ChartRow[];
  /** How many series the chart draws. */
  seriesCount: number;
  /** The kind a series draws as, by its index. */
  kindOf: (index: number) => 'bar' | 'area' | 'line' | 'scatter';
  /** The stack group a series belongs to, named by its axis, or undefined when it stacks with none. */
  groupOf: (index: number) => string | undefined;
}

/**
 * The drawn edge of every stacked area point, per series index and row: the running total of the bar and area
 * members of the series' stack group before it, in series order within the row, as Recharts stacks the bars and
 * areas of one stackId together. A line stack already holds its running total in `s<i>`, and under a percent
 * stack `s<i>` holds the drawn share the chart computes for the whole group, which the running total adds up the
 * same way, so a point label of a stacked area stands at its drawn edge, not at its own value. Each series keeps
 * the snapshot of its own edges, taken while the pass adds it: a later member of the group goes on top of it and
 * must not move it.
 */
export function areaEdgesOf({ rows, seriesCount, kindOf, groupOf }: AreaEdgesInputs): Map<number, number[]> {
  const areaEdges = new Map<number, number[]>();
  const stackSums = new Map<string, number[]>();
  for (let index = 0; index < seriesCount; index += 1) {
    const kind = kindOf(index);
    const group = groupOf(index);
    if ((kind !== 'area' && kind !== 'bar') || group === undefined) continue;
    const sums = stackSums.get(group) ?? rows.map(() => 0);
    stackSums.set(group, sums);
    rows.forEach((row, at) => {
      const value = row[`s${index}`];
      if (typeof value !== 'number') return;
      sums[at] += value;
    });
    if (kind === 'area') areaEdges.set(index, [...sums]);
  }
  return areaEdges;
}
