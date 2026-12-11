import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';

import { formatValue } from '../format';

/**
 * The tick text of a value axis, as the radar and the waterfall charts write it: the number in compact notation,
 * formatted by `value_format` without the unit word a plain number carries (`unit_label`), which the tooltip and the
 * data view write. A percent, a currency and a duration keep their unit, which the number format writes into the
 * number itself (12%, $1.2K, 26 hr). A duration value of 0 is a bare 0, through `durationZeroTick`.
 */
export function compactTick(value_format: ValueFormat | undefined, locale: string) {
  const bare = value_format ? { ...value_format, unit_label: undefined } : undefined;
  return (value: number) => durationZeroTick(value, value_format, locale) ?? formatValue(value, bare, locale, 'compact');
}

/**
 * The tick text of 0 on a duration axis: a bare 0, as a zero has no unit to show, and the unit of a smaller part of a
 * compound duration (0m on an hours axis) would read as the unit of the axis. Null for any other value, which keeps
 * the unit its format writes. Only the axis ticks take it: a tooltip, a value label and the data view keep the unit.
 */
export function durationZeroTick(value: number, value_format: ValueFormat | undefined, locale: string): string | null {
  return value === 0 && value_format?.value_type === 'duration' ? formatValue(0, undefined, locale) : null;
}
