import type { CSSProperties } from 'react';

import type { TextWidth } from './textWidth';

// The kit chart container stretched over its cell, with no aspect ratio of its own: the cartesian, pie, radar and
// waterfall charts fill the box the cell gives them.
export const FILL = { '--chart-aspect-ratio': 'auto', blockSize: '100%', inlineSize: '100%' } as CSSProperties;

// Tick text in the chart's chrome colour: Recharts paints it #666, which fails contrast on a dark card.
export const TICK = { fill: 'var(--muted-foreground)' };

// The height of a tick line with a gap: the room a turned label or a horizontal chart's label needs along the axis.
export const TICK_TEXT_HEIGHT = 15;

// The part of a tick's text that stands above the tick's point: the chart library draws the baseline 0.71 em under the
// point, so about 3.1 px of the 12 px text stand above it, rounded up to 4 px. A label turned by an angle reaches
// left by this height times the sine of the angle, beside the length of its line times the cosine.
export const TICK_TEXT_ASCENT = 4;

/**
 * The row a click on a chart picks: the index of the hovered band, axis or point, or null for a click outside any,
 * which carries no index and must not pick row 0.
 */
export function pickIndexOf(state: { activeTooltipIndex?: number | string | null }): number | null {
  if (state.activeTooltipIndex === null || state.activeTooltipIndex === undefined) return null;
  const index = Number(state.activeTooltipIndex);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

/**
 * The characters a cut category label keeps before its ellipsis at least, so a labelled tick has room for this many
 * plus one: the cartesian chart labels only every n-th category (the axis thins) when a slot cannot hold that.
 */
export const MIN_LABEL_CHARS = 4;

/**
 * The width of one glyph of tick text at the kit chart's tick size, the measured advances of the kit font at 12 px:
 * Inter variable (the fontsource file inter-latin-wght-normal.woff2) at weight 400, read with canvas measureText in
 * headless Chromium on 2026-12-02. The digits, the dot and comma of fractions, the hyphen-minus the value ticks write
 * for a negative number, the percent sign, the space of a two-part duration, and the unit letters of durations and
 * compact suffixes. The entries at the space's 3.38 px are the separators Intl.NumberFormat writes: the group
 * separators U+00A0 (ru, sv, fi, nb) and U+202F (fr) and the thin space U+2009. None of the three was measured on
 * its own; each is given the measured width of the plain space, and since U+202F and U+2009 are narrower in the
 * font, the space width can only measure them a little too wide, never too narrow. In node 25.1.0 (ICU 77.1) ru, sv,
 * fi and nb separate the groups of 1000000 with U+00A0 and fr with U+202F, and for -5 ru and fr write the
 * hyphen-minus while sv, fi and nb write the minus sign U+2212, whose measured 7.94 px the table keeps. A glyph the
 * ticks do not otherwise use takes the default, as wide as the widest measured glyph rounded up, so an unknown glyph
 * is never measured too narrow.
 */
const TICK_GLYPH_WIDTH: Record<string, number> = {
  '0': 7.57,
  '1': 4.88,
  '2': 7.32,
  '3': 7.41,
  '4': 7.75,
  '5': 7.12,
  '6': 7.44,
  '7': 6.79,
  '8': 7.42,
  '9': 7.44,
  '.': 3.46,
  ',': 3.46,
  ' ': 3.38,
  '\u00a0': 3.38,
  '\u2009': 3.38,
  '\u202f': 3.38,
  '-': 5.52,
  '\u2212': 7.94,
  '%': 11.78,
  d: 7.35,
  h: 7.1,
  m: 10.51,
  s: 6.33,
  K: 8.06,
  M: 10.84,
  B: 7.85,
};

/** The estimated width of `text` in pixels at the kit chart's tick size, from its glyphs. */
export const tickTextWidth = (text: string) =>
  Array.from(text).reduce((width, glyph) => width + (TICK_GLYPH_WIDTH[glyph] ?? 12), 0);

/** One grapheme segmenter for every label, made on first use. */
let graphemes: Intl.Segmenter | undefined;

/** The user-perceived characters of `text`: a letter with its combining marks, or an emoji sequence, is one. */
const charactersOf = (text: string): string[] => {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text);
  graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return Array.from(graphemes.segment(text), ({ segment }) => segment);
};

/**
 * `text` cut to at most `max` characters, the last of them an ellipsis; a text that fits stays whole. A character is
 * a grapheme cluster, so a combining mark or an emoji sequence is never split. With `max` 1 it is the ellipsis alone,
 * with `max` 0 or less the empty string.
 */
export function cutLabel(text: string, max: number): string {
  // A UTF-16 length is never below the count of characters, so a text this short fits with no segmenting.
  if (text.length <= max) return text;
  const chars = charactersOf(text);
  if (chars.length <= max) return text;
  if (max < 2) return max === 1 ? '…' : '';
  return `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

/**
 * `text` cut to `room` pixels, measured by `widthOf`: the whole text when it fits, otherwise the longest start of it
 * in whole grapheme clusters, with trailing spaces trimmed, that fits together with its ellipsis. When only the
 * ellipsis fits it is the ellipsis alone, and when not even that fits, the empty string.
 */
export function cutToWidth(text: string, room: number, widthOf: TextWidth): string {
  if (widthOf(text) <= room) return text;
  if (widthOf('…') > room) return '';
  const chars = charactersOf(text);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = `${chars.slice(0, middle).join('').trimEnd()}…`;
    if (widthOf(candidate) <= room) low = middle;
    else high = middle - 1;
  }
  return `${chars.slice(0, low).join('').trimEnd()}…`;
}
