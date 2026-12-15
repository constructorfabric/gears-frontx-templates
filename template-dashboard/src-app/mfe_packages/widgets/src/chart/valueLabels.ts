/*
 * The bar value labels of the cartesian chart: the room one label takes and keeps from its neighbours, the step
 * of rows the `auto` mode thins them by, and the check that keeps a stacked segment's label off the fill another
 * member of its stack draws over that place. Pure helpers, their inputs as parameters, so the chart calls them
 * with what it has measured.
 */

import { LABEL_CHAR_WIDTH, VALUE_LABEL_GAP, VALUE_LABEL_HEIGHT } from './labelBox';

/** One row of the chart's data: its x place, a series' delivered value under `v<i>`, the value it is drawn at under `s<i>`. */
export type ChartRow = Record<string, string | number | null>;

/** The pixel room one bar value label takes and keeps from the next: a label's line beside a horizontal bar, a value's width over an upright one. */
export const valueRoomOf = (horizontal: boolean, longestValue: number) => (horizontal ? VALUE_LABEL_HEIGHT : longestValue * LABEL_CHAR_WIDTH) + VALUE_LABEL_GAP;

export interface ValueStepInputs {
  /** The x place of each row of the chart data, in row order. */
  xs: (string | number | null)[];
  /** The rows that draw a bar, in row order: the first of them anchors the thinning. */
  barRows: number[];
  /** Whether the x axis is a category one: its bars stand evenly in their slots, so the slot judges the step. */
  categories: boolean;
  /** How many slots the bars share; bars of more than one slot keep every label, so no step is searched. */
  barSlots: number;
  /** The width of one category slot. */
  slot: number;
  /** The width of the plot the bars stand in. */
  plotWidth: number;
  /** The room two written value labels keep apart, from `valueRoomOf`. */
  valueRoom: number;
  /** The extent the axis draws, when it is a value or time one that takes explicit second ticks standing past the data. */
  drawn?: { from: number; to: number };
}

/**
 * The step of rows `auto` writes bar value labels by: 1 when every written label fits, or the least step whose
 * written bars keep one label's room apart. Only `auto` runs it: `always` writes every label and never writes
 * none, so neither runs the search.
 */
export function valueStepOf({ xs, barRows, categories, barSlots, slot, plotWidth, valueRoom, drawn }: ValueStepInputs): number {
  if (barSlots > 1) return 1;
  if (categories) return slot > 0 ? Math.max(1, Math.ceil(valueRoom / slot)) : Infinity;
  if (plotWidth <= 0 || barRows.length === 0) return Infinity;
  let from = Infinity;
  let to = -Infinity;
  for (const x of xs) {
    const at = Number(x);
    if (at < from) from = at;
    if (at > to) to = at;
  }
  if (drawn) {
    from = drawn.from;
    to = drawn.to;
  }
  if (!(to > from)) return Infinity;
  const pixelOf = (x: number) => ((x - from) / (to - from)) * plotWidth;
  // A candidate step writes the first drawn bar row and every step-th row of the chart past it, so the search
  // visits only those rows of its own, about n/1 + n/2 + ... of them over all steps, instead of walking every
  // bar row once per step.
  const drawnRows = new Set(barRows);
  const lastBarRow = barRows[barRows.length - 1] ?? -1;
  const firstBarRow = barRows[0];
  for (let step = 1; step <= xs.length; step += 1) {
    let previous: number | null = null;
    let apart = true;
    for (let at = firstBarRow; at <= lastBarRow; at += step) {
      if (!drawnRows.has(at)) continue;
      const x = pixelOf(Number(xs[at]));
      if (previous !== null && x - previous < valueRoom) {
        apart = false;
        break;
      }
      previous = x;
    }
    if (apart) return step;
  }
  return Infinity;
}

export interface LabelOverFillInputs {
  /** The chart's `value_labels`: `always` writes every label and judges no fill. */
  mode: 'always' | 'auto' | 'never';
  /** The stack group of a series, by its index, or undefined when the series stacks with none. */
  stackOf: (index: number) => string | undefined;
  /** How many series the chart draws. */
  seriesCount: number;
  /** The row of the chart data the label's bar is drawn from. */
  row: ChartRow | undefined;
  /** The index of the series the label belongs to. */
  index: number;
}

/**
 * Whether a stacked segment's value label would stand on the fill another member of its stack draws over that
 * place: under `auto` the chart writes no label there, where the dark label text reads against the other
 * series' fill and no paired text colour holds in both themes. A label past the outer end of its stack, where
 * the top segment writes, stands clear of every fill and stays.
 */
export function labelOverFill({ mode, stackOf, seriesCount, row, index }: LabelOverFillInputs): boolean {
  if (mode === 'always') return false;
  const stack = stackOf(index);
  const value = row?.[`s${index}`];
  if (stack === undefined || typeof value !== 'number' || value === 0) return false;
  // The band each member of the stack draws in this row, from the running total before it to the one after, the way
  // Recharts stacks the bars of one group; a member with no value draws nothing and shifts no total.
  const bands: { index: number; low: number; high: number }[] = [];
  let total = 0;
  for (let at = 0; at < seriesCount; at += 1) {
    if (stackOf(at) !== stack) continue;
    const member = row?.[`s${at}`];
    if (typeof member !== 'number' || member === 0) continue;
    const end = total + member;
    bands.push({ index: at, low: Math.min(total, end), high: Math.max(total, end) });
    total = end;
  }
  const own = bands.find((band) => band.index === index);
  if (!own) return false;
  return bands.some((band) =>
    band.index !== index && (value > 0 ? band.low <= own.high && band.high > own.high : band.high >= own.low && band.low < own.low),
  );
}
