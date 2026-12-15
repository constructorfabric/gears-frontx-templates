import { intlLocaleOf, type ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';

const UNIT: Record<string, Intl.NumberFormatOptions['unit']> = { ms: 'millisecond', s: 'second', min: 'minute', h: 'hour', d: 'day' };

const UNIT_MS = { ms: 1, s: 1_000, min: 60_000, h: 3_600_000, d: 86_400_000 } as const;

export type DurationUnit = keyof typeof UNIT_MS;

type DurationPart = readonly [amount: number, unit: DurationUnit];

/**
 * The unit of a value format that writes a compound duration, null when it does not: a compound duration rounds every
 * part to a whole unit, so a value axis that shows it draws whole ticks of this unit, as `max_decimals` 0 draws them.
 * The unit is the one `compound_from` names when the format sets it, else the value's own unit.
 */
export function compoundDurationUnitOf(format: ValueFormat | undefined): DurationUnit | null {
  if (format?.value_type !== 'duration' || format.compound !== true || !Object.hasOwn(UNIT_MS, format.unit)) return null;
  const from = compoundFromOf(format);
  return from ?? format.unit;
}

/** The unit a compound duration names its largest part by, null when the format does not set one. */
function compoundFromOf(format: ValueFormat): DurationUnit | null {
  const from = (format as { compound_from?: unknown }).compound_from;
  return typeof from === 'string' && Object.hasOwn(UNIT_MS, from) ? (from as DurationUnit) : null;
}

/**
 * The step a value axis draws a compound duration's whole ticks by, in the format's own unit, null when the format
 * is not a compound duration: the unit its labels land on, which two whole ticks of it keep apart. With
 * `compound_from` the labels carry the part after the named one (a value below the named unit shows in it alone),
 * and on a millisecond axis without one they land on whole seconds from one second up, so the axis steps seconds
 * rather than milliseconds. On an axis of the step's own unit the plain whole ticks already keep the labels apart.
 */
export function compoundTickSizeOf(format: ValueFormat | undefined): number | null {
  if (format?.value_type !== 'duration' || compoundDurationUnitOf(format) === null) return null;
  const from = compoundFromOf(format);
  const step = from ? (NEXT_UNIT[from] ?? from) : format.unit === 'ms' ? 's' : format.unit;
  return UNIT_MS[step] / UNIT_MS[format.unit];
}

// The unit one step smaller than a part, and the precision the part rounds at, the precision of the part after it:
// the two orders the compound parts follow, `compound_from` included, whose next smaller unit is not in PARTS below.
const NEXT_UNIT: Record<DurationUnit, DurationUnit | null> = { d: 'h', h: 'min', min: 's', s: 'ms', ms: null };
const REACH: Record<DurationUnit, DurationUnit> = { d: 'min', h: 's', min: 's', s: 'ms', ms: 'ms' };

// A part shows at the precision of the part after it, so a compound duration has at most two parts. A part is used
// only when the value reaches it at `reach`, the precision of the smaller parts that would show it otherwise.
const PARTS: readonly (readonly [part: DurationUnit, next: DurationUnit | null, reach: DurationUnit])[] = [
  ['d', 'h', 'min'],
  ['h', 'min', 's'],
  ['min', 's', 's'],
  ['s', null, 'ms'],
];

/**
 * A duration in `unit` as its two largest whole parts, the first one signed: 52 h is 2 d and 4 h, and 59.6 s carries
 * to 1 min, while 23.5 h, short of a day in minutes, is 23 h and 30 min. Below one second it is whole milliseconds,
 * and a value that rounds to no millisecond is 0 in its own unit. `from` names the largest part (compound_from): the
 * value shows in that unit and the next smaller one, and a value below the named unit shows in the next smaller unit
 * only (0.5 h with from h is 30m). Null when the value in milliseconds is beyond the largest number.
 */
function durationPartsOf(value: number, unit: DurationUnit, from: DurationUnit | null = null): DurationPart[] | null {
  const ms = Math.abs(value) * UNIT_MS[unit];
  if (!Number.isFinite(ms)) return null;
  // A value that shows as zero carries no sign, and with a named unit (compound_from) it keeps that unit's zero
  // form, the one form a zero reads by on the axis: a tiny negative value would otherwise read -0m beside 0h.
  if (Math.round(ms) === 0) return [[0, from ?? unit]];
  const sign = Math.sign(value);
  if (from) {
    const next = NEXT_UNIT[from];
    // Below the named unit, at the precision the next smaller part would show it: that unit alone, whole.
    if (next && Math.round(ms / UNIT_MS[REACH[next]]) * UNIT_MS[REACH[next]] < UNIT_MS[from]) {
      const amount = Math.round(ms / UNIT_MS[next]);
      return amount === 0 ? [[0, from]] : [[sign * amount, next]];
    }
    if (!next) return [[sign * Math.round(ms), 'ms']];
    const step = UNIT_MS[next];
    const rounded = Math.round(ms / step) * step;
    const whole = Math.floor(rounded / UNIT_MS[from]);
    const rest = Math.round((rounded - whole * UNIT_MS[from]) / step);
    return rest > 0 ? [[sign * whole, from], [rest, next]] : [[sign * whole, from]];
  }
  for (const [part, next, reach] of PARTS) {
    const size = UNIT_MS[part];
    if (Math.round(ms / UNIT_MS[reach]) * UNIT_MS[reach] < size) continue;

    const step = UNIT_MS[next ?? part];
    const rounded = Math.round(ms / step) * step;

    const whole = Math.floor(rounded / size);
    const rest = Math.round((rounded - whole * size) / step);
    return rest > 0 && next ? [[sign * whole, part], [rest, next]] : [[sign * whole, part]];
  }
  return [[sign * Math.round(ms), 'ms']];
}

/** Duration parts as the host language lists units in their narrow form, such as 2d 4h in English. The first part
 * keeps its group separators when the format names the largest part (compound_from); the parts after it do not. */
function formatDurationParts(parts: DurationPart[], locale: string, grouped = false): string {
  const texts = parts.map(([amount, unit], index) => new Intl.NumberFormat(locale, { style: 'unit', unit: UNIT[unit], unitDisplay: 'narrow', useGrouping: grouped && index === 0 }).format(amount));
  return new Intl.ListFormat(locale, { type: 'unit', style: 'narrow' }).format(texts);
}

/**
 * The Intl options of a value format; `decimals` fixes the fraction digits of every value type, and `max_decimals`
 * caps them with a least of none, so each value shows only the digits it needs.
 */
function optionsOf(format: ValueFormat | undefined): Intl.NumberFormatOptions {
  const most = format?.decimals ?? format?.max_decimals;
  const digits = most === undefined ? {} : { minimumFractionDigits: format?.decimals ?? 0, maximumFractionDigits: most };
  if (format?.value_type === 'percent') return { style: 'percent', maximumFractionDigits: 2, ...digits };
  if (format?.value_type === 'duration' && Object.hasOwn(UNIT, format.unit)) return { style: 'unit', unit: UNIT[format.unit], ...digits };
  if (format?.value_type === 'currency') return { style: 'currency', currency: format.currency, ...digits };
  return digits;
}

/**
 * A share (a part over its whole, 1 is all of it) as a percent, snapped to 12 significant digits. The arithmetic that
 * made the share carries binary error (29 / 100 * 100 is 28.999999999999996), so a rounding rule applied to the raw
 * number can land one step off (29 of 100 rounded down to 28%). Every place that shows or announces a share as a
 * percent goes through here; the caller keeps its own rounding rule (down, nearest, a number of decimals) and applies
 * it to the snapped percent. A share whose percent is beyond the largest number gives an infinity.
 */
export function percentOfShare(share: number): number {
  return Number((share * 100).toPrecision(12));
}

/** A share's percent rounded to the nearest hundredth, before any clamp: the one number a mark stands at and the outside test judges. */
const percentInHundredths = (share: number): number => Math.round(percentOfShare(share * 100)) / 100;

/**
 * A share as a percent of a drawn range, 0 to 100: the snapped percent rounded to the nearest hundredth, never beyond
 * either end, and 100 for one that overflows. The one rule for where a bar, a ring or a goal mark stands.
 */
export function percentInRange(share: number): number {
  return Math.max(0, Math.min(100, percentInHundredths(share)));
}

// The most a bar or a ring below its target fills and announces: one rounding step short of full.
const BELOW_TARGET_MAX = 99.99;

/**
 * A share of a target (current over target) as a bar or a ring draws it: `reached` when the share snapped to 15
 * significant digits is at least 1, `over` when it is above 1 by the same snap, and `filled`, the percent in range,
 * at most 99.99 below reached, so the drawing, `aria-valuenow` and the text agree. The snap is finer than the
 * 12-digit display snap on purpose: a binary error of an exact share (0.3 of 0.1 + 0.2) lies far below 15 digits and
 * counts as reached, while a share a hair below the target (2999999999999 of 3000000000000) stays below.
 */
export function progressOf(share: number): { reached: boolean; over: boolean; filled: number } {
  const snapped = Number(share.toPrecision(15));
  const reached = snapped >= 1;
  const filled = percentInRange(share);
  return { reached, over: snapped > 1, filled: reached ? filled : Math.min(filled, BELOW_TARGET_MAX) };
}

/**
 * Whether a goal's share of its target lies outside the drawn range: its percent rounded to hundredths, before the
 * clamp, is below 0 or above 100. That is the number its tick or mark stands at, so a goal drawn on an end is inside.
 */
export function isOutsideRange(share: number): boolean {
  const percent = percentInHundredths(share);
  return percent < 0 || percent > 100;
}

/**
 * A share as a percent formatter writes it, rounded by the formatter's own rule on the snapped percent. The formatter
 * gets that percent shifted back two places as a decimal string, which Intl reads exactly: a number would carry the
 * binary error again (1.005% is no double, so it would round to 1%). An engine without string input reads it as a number.
 */
export function formatShare(formatter: Intl.NumberFormat, share: number): string {
  const percent = percentOfShare(share);
  if (!Number.isFinite(percent)) return formatter.format(share);
  const [digits, exponent = '0'] = String(percent).split('e');
  // Intl takes a decimal string since ES2023; the project's lib (ES2022) types only numbers.
  return formatter.format(`${digits}e${Number(exponent) - 2}` as unknown as number);
}

/**
 * A number as the widget shows it: by `value_format`, for the host language. Null is an empty value, and so is a
 * number that is not finite (a derived one can overflow): the text never shows `∞` or `NaN`, and a caller leaves
 * the empty part out. A percent value is a share, written through the shared share-to-percent helper. A shown zero
 * never carries a sign: a value that only rounds to zero (-2.78e-17, -0.004 at 2 decimals) reads 0, not -0. Intl's
 * `signDisplay: 'negative'` does that, but the project's lib (ES2022) does not type it and an engine without it
 * throws, so a text equal to the formatter's own negative zero is replaced by its zero. A compound duration writes its
 * two largest whole parts and ignores `notation`.
 */
export function formatValue(value: number | null | undefined, format: ValueFormat | undefined, locale: string, notation?: 'standard' | 'compact'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  const compoundUnit = compoundDurationUnitOf(format);
  if (compoundUnit && format?.value_type === 'duration') {
    const from = compoundFromOf(format);
    const parts = durationPartsOf(value, format.unit, from);
    if (parts) return formatDurationParts(parts, intlLocaleOf(locale), from !== null);
  }
  const formatter = new Intl.NumberFormat(intlLocaleOf(locale), { ...optionsOf(format), notation });
  const shown = format?.value_type === 'percent' ? formatShare(formatter, value) : formatter.format(value);
  const text = shown === formatter.format(-0) ? formatter.format(0) : shown;
  // A no-break space keeps the unit word on the number's line.
  return format?.value_type === 'number' && format.unit_label ? `${text} ${format.unit_label}` : text;
}

/**
 * A change of a percent value in percentage points, as a number for the host language with no unit: `share` is the
 * difference of two shares (-0.032 is -3.2 points), snapped like every share. The fraction digits are those of the
 * value's own percent format, built from the same options: `decimals` fixes them, `max_decimals` caps them with a least
 * of none, and without either a change shows up to 2, so the points round exactly as the headline beside them (12.8%
 * against 16% is -3.2; with `decimals` or `max_decimals` 0, -3). A text that shows as zero carries no sign, as in
 * `formatValue`. Empty for a change that is not finite.
 */
export function formatPoints(share: number, format: ValueFormat | undefined, locale: string): string {
  const points = percentOfShare(share);
  if (!Number.isFinite(points)) return '';
  const { style: _percent, ...digits } = optionsOf({ ...format, value_type: 'percent' } as ValueFormat);
  const formatter = new Intl.NumberFormat(intlLocaleOf(locale), digits);
  // A decimal string, which Intl reads exactly (see formatShare); the project's lib (ES2022) types only numbers.
  const shown = formatter.format(String(points) as unknown as number);
  return shown === formatter.format(-0) ? formatter.format(0) : shown;
}

/**
 * The relative change of `value` from `base` (`(value - base) / |base|`), computed from halves when the difference
 * itself overflows (1.5e308 against -1.5e308 is a change of -200%). Not finite when the true change is beyond the
 * largest number (1 against 1e-320); the caller leaves that part out. `base` is not 0.
 */
export function relativeChangeOf(value: number, base: number): number {
  const difference = value - base;
  return Number.isFinite(difference) ? difference / Math.abs(base) : ((value / 2 - base / 2) / Math.abs(base)) * 2;
}

/** Any delivered value as text: numbers by `value_format`, the rest as given. */
export function textOf(value: string | number | null | undefined, format: ValueFormat | undefined, locale: string): string {
  return typeof value === 'number' ? formatValue(value, format, locale) : (value ?? '');
}

/**
 * The widget's own check that every number it was given is finite: the first NaN, Infinity or -Infinity in the
 * render, the data or the value format (a transform can compute one, and the data type accepts it), named by its
 * field path and positions, such as `data.rows[3].value`; never by its value, which is delivered data. Null when none.
 */
export function nonFiniteProblemOf(widget: string, payload: { render?: unknown; data?: unknown; value_format?: unknown }): string | null {
  const pathOf = (value: unknown, path: string): string | null => {
    if (typeof value === 'number') return Number.isFinite(value) ? null : path;
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index++) {
        const found = pathOf(value[index], `${path}[${index}]`);
        if (found) return found;
      }
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) {
        const found = pathOf(item, `${path}.${key}`);
        if (found) return found;
      }
    }
    return null;
  };
  const found = pathOf(payload.render, 'render') ?? pathOf(payload.data, 'data') ?? pathOf(payload.value_format, 'value_format');
  return found && `${widget}: ${found} is not a finite number`;
}
