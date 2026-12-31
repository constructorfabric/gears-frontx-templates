import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';

import type { CartesianData, CartesianRender } from '../types';
import { CartesianChart, VALUE_TICK_GAP } from './CartesianChart';
import { TICK_TEXT_HEIGHT, tickTextWidth } from './chrome';

// The test canvas measures a text at 6.5 px per UTF-16 unit (src-app/test-setup.ts).
const TICK_CHAR_WIDTH = 6.5;

// WORKAROUND: jsdom lays out no text. In a browser Recharts measures a tick at the page's 16 px, wider than the 12 px the kit draws, so the measure here is 8 px a character.
const MEASURED_CHAR_WIDTH = 8;
beforeEach(() => {
  const measure = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.id !== 'recharts_measurement_span') return measure.call(this);
    const width = (this.textContent ?? '').length * MEASURED_CHAR_WIDTH;
    return { width, height: TICK_TEXT_HEIGHT, x: 0, y: 0, top: 0, left: 0, right: width, bottom: TICK_TEXT_HEIGHT, toJSON: () => ({}) };
  });
  return () => vi.restoreAllMocks();
});

const COMPOUND: ValueFormat = { value_type: 'duration', unit: 'h', compound: true };
const TEAMS = ['Atlas', 'Borealis', 'Cobalt', 'Delta', 'Ember', 'Fjord'];
const LEAD: CartesianData = { series: [{ name: 'Lead time', points: [14, 24, 33, 43, 53, 63].map((y, index) => ({ x: TEAMS[index], y })) }] };
const SCATTER: CartesianData = { series: [{ name: 'Review', points: Array.from({ length: 12 }, (_, index) => ({ x: 20 + index * 80, y: 2 + ((index * 13.7) % 60) })) }] };

/** Each y tick: its text and the number of lines Recharts broke it into. */
const ticksOf = (container: HTMLElement) =>
  [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({ text: tick.textContent ?? '', lines: tick.querySelectorAll('tspan').length }));
/** The left edge of the plot: the clip rectangle Recharts draws the series in. */
const plotLeftOf = (container: HTMLElement) => Number(container.querySelector('clipPath rect')?.getAttribute('x'));

describe('cartesian_chart y axis width', () => {
  // The measured width of the widest tick of each case, from the 2026-12-02 measurement of the kit font (the Inter
  // variable fontsource file inter-latin-wght-normal.woff2, weight 400, 12 px, canvas measureText in headless
  // Chromium): the axis must leave that plus the 8 px tick gap, so no tick is cut at its first character.
  it.each<[string, CartesianRender, CartesianData, string, number]>([
    ['a bar chart', { series: [{ name: 'Lead time', type: 'bar' }] }, LEAD, '2d 12h', 37.34],
    ['a bar chart with a y axis title', { series: [{ name: 'Lead time', type: 'bar' }], y_axis: { label: 'Lead time' } }, LEAD, '2d 12h', 37.34],
    ['a scatter chart', { x_axis: { type: 'value' }, series: [{ name: 'Review', type: 'scatter' }] }, SCATTER, '2d 12h', 37.34],
    ['a bar chart with a reference line above its data', { series: [{ name: 'Lead time', type: 'bar' }], reference_lines: [{ value: 300, label: 'Limit' }] }, LEAD, '12d 12h', 42.22],
  ])('writes each two-part duration tick of %s on one line, in an axis as wide as its widest tick', (_case, chart, data, widest, measured) => {
    const { container } = render(<CartesianChart payload={{ render: chart, value_format: COMPOUND, data }} />);
    const ticks = ticksOf(container);
    expect(ticks.some((tick) => tick.text.includes(' ')), 'some ticks have two parts').toBe(true);
    for (const tick of ticks) expect(tick.lines, `one line: ${tick.text}`).toBe(1);
    const title = chart.y_axis?.label ? 16 : 0;
    expect(ticks.map((tick) => tick.text), `the widest tick ${widest}`).toContain(widest);
    expect(plotLeftOf(container) - title, `tick ${widest} measured at ${measured} px`).toBeGreaterThanOrEqual(Math.ceil(measured + 8));
  });

  it('sizes the axis by the ticks of a stack, its members summed per x', () => {
    const stack: CartesianData = { series: ['Review', 'Build'].map((name) => ({ name, points: [{ x: 'Mon', y: 100 }, { x: 'Tue', y: 150 }] })) };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Review', type: 'bar', stack_group: 'all' }, { name: 'Build', type: 'bar', stack_group: 'all' }] }, value_format: COMPOUND, data: stack }} />);
    const ticks = ticksOf(container);
    expect(ticks.map((tick) => tick.text)).toContain('12d 12h');
    for (const tick of ticks) expect(tick.lines, `one line: ${tick.text}`).toBe(1);
    // The widest tick 12d 12h measured at 42.22 px (the 2026-12-02 measurement of the kit font, as above) plus the 8 px tick gap.
    expect(plotLeftOf(container)).toBeGreaterThanOrEqual(Math.ceil(42.22 + 8));
  });

  it('sizes the axis by the ticks of a stack that crosses zero, whose parts run as one signed total', () => {
    // The stack of -0.005 and 0.01 draws over -0.005 to 0.005, whose ticks at the quarter steps read -0.25%: sizing it
    // by the negative and positive parts separately would measure the wider -0.005 to 0.01, whose ticks stay shorter.
    const stack: CartesianData = { series: [{ name: 'Fall', points: [{ x: 'Mon', y: -0.005 }] }, { name: 'Rise', points: [{ x: 'Mon', y: 0.01 }] }] };
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Fall', type: 'bar', stack_group: 'all' }, { name: 'Rise', type: 'bar', stack_group: 'all' }] }, value_format: { value_type: 'percent' }, data: stack }} />,
    );
    const ticks = ticksOf(container);
    expect(ticks.map((tick) => tick.text)).toContain('-0.25%');
    const longest = Math.max(...ticks.map((tick) => tick.text.length));
    expect(plotLeftOf(container), `longest tick ${longest} characters`).toBeGreaterThanOrEqual(longest * TICK_CHAR_WIDTH + 8);
  });

  it('leaves room for the measured width of the widest tick texts of the kit font', () => {
    // Reference widths measured 2026-12-02 by canvas measureText in headless Chromium: the Inter variable font
    // (fontsource file inter-latin-wght-normal.woff2) at weight 400 and the tick size of 12 px. The estimate must
    // cover the text plus the 8 px tick gap.
    const zero: CartesianData = { series: [{ name: 'Fall', points: [{ x: 'Mon', y: -0.005 }] }, { name: 'Rise', points: [{ x: 'Mon', y: 0.01 }] }] };
    const stacked: CartesianData = { series: ['Review', 'Build'].map((name) => ({ name, points: [{ x: 'Mon', y: 100 }, { x: 'Tue', y: 150 }] })) };
    const cases: [string, number, ReactElement][] = [
      [
        '-0.25%',
        42.46,
        <CartesianChart payload={{ render: { series: [{ name: 'Fall', type: 'bar', stack_group: 'all' }, { name: 'Rise', type: 'bar', stack_group: 'all' }] }, value_format: { value_type: 'percent' }, data: zero }} />,
      ],
      ['2d 12h', 37.34, <CartesianChart payload={{ render: { series: [{ name: 'Lead time', type: 'bar' }] }, value_format: COMPOUND, data: LEAD }} />],
      [
        '12d 12h',
        42.22,
        <CartesianChart payload={{ render: { series: [{ name: 'Review', type: 'bar', stack_group: 'all' }, { name: 'Build', type: 'bar', stack_group: 'all' }] }, value_format: COMPOUND, data: stacked }} />,
      ],
    ];
    for (const [text, measured, chart] of cases) {
      const { container, unmount } = render(chart);
      expect(ticksOf(container).map((tick) => tick.text), `the chart draws ${text}`).toContain(text);
      expect(plotLeftOf(container), `tick ${text} measured at ${measured} px`).toBeGreaterThanOrEqual(Math.ceil(measured + 8));
      unmount();
    }
  });

  it('leaves room for the measured width of the m of a two-part duration in seconds', () => {
    // Reference widths measured 2026-12-02 by canvas measureText in headless Chromium: the Inter variable font
    // (fontsource file inter-latin-wght-normal.woff2) at weight 400 and the tick size of 12 px. The m of a duration
    // is far wider than one character of the old estimate, so a bar chart in seconds with compound true, whose
    // longest tick is 20h 50m at 50.56 px, needs the text plus the 8 px tick gap of room.
    const runs: CartesianData = { series: [{ name: 'Build', points: [{ x: 'Mon', y: 20000 }, { x: 'Tue', y: 60000 }, { x: 'Wed', y: 100000 }] }] };
    const format: ValueFormat = { value_type: 'duration', unit: 's', compound: true };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Build', type: 'bar' }] }, value_format: format, data: runs }} />);
    expect(ticksOf(container).map((tick) => tick.text), 'the chart draws 20h 50m').toContain('20h 50m');
    expect(plotLeftOf(container), 'tick 20h 50m measured at 50.56 px').toBeGreaterThanOrEqual(Math.ceil(50.56 + 8));
  });

  it('leaves room for the widest drawn tick when the bars stand far above zero', () => {
    // Two bars at 36000 and 36001 s: the whole ticks of the delivered values alone span 1 s and take two, while the
    // axis counts them from the 0 the bars start at and draws five, whose widest label the reserved width must hold.
    const runs: CartesianData = { series: [{ name: 'Build', points: [{ x: 'Mon', y: 36000 }, { x: 'Tue', y: 36001 }] }] };
    const format: ValueFormat = { value_type: 'duration', unit: 's', compound: true };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Build', type: 'bar' }] }, value_format: format, data: runs }} />);
    const ticks = ticksOf(container).map((tick) => tick.text);
    const widest = Math.max(...ticks.map((text) => tickTextWidth(text)));
    const widestText = ticks.reduce((most, text) => (tickTextWidth(text) > tickTextWidth(most) ? text : most), '');
    expect(plotLeftOf(container), `tick ${widestText} measures ${widest} px`).toBeGreaterThanOrEqual(Math.ceil(widest + VALUE_TICK_GAP));
  });

  it('leaves room for the measured width of the run of zeros of 4,000,000', () => {
    // Reference widths measured 2026-12-02 by canvas measureText in headless Chromium: the Inter variable font
    // (fontsource file inter-latin-wght-normal.woff2) at weight 400 and the tick size of 12 px. With max_decimals 0
    // the axis draws every whole tick, so the run of zeros of 4,000,000, measured at 58.77 px, needs the text plus
    // the 8 px tick gap of room.
    const millions: CartesianData = { series: [{ name: 'Views', points: [{ x: 'Mon', y: 1000000 }, { x: 'Tue', y: 4000000 }] }] };
    const format: ValueFormat = { value_type: 'number', max_decimals: 0 };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Views', type: 'bar' }] }, value_format: format, data: millions }} />);
    expect(ticksOf(container).map((tick) => tick.text), 'the chart draws 4,000,000').toContain('4,000,000');
    expect(plotLeftOf(container), 'tick 4,000,000 measured at 58.77 px').toBeGreaterThanOrEqual(Math.ceil(58.77 + 8));
  });

  it('keeps the 44 px axis for ticks that fit it, as before', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data: { series: [{ name: 'Runs', points: [{ x: 'Mon', y: 120 }, { x: 'Tue', y: 80 }] }] } }} />);
    expect(plotLeftOf(container)).toBe(44);
  });

  it('measures the separators Intl writes at their own widths, not the width of an unknown glyph', () => {
    // Intl.NumberFormat writes the group separators U+00A0 (ru, sv) and U+202F (fr) and the thin space U+2009, and
    // some locales its minus sign U+2212 (sv, fi, nb). The separators take the measured width of the plain space, and
    // the minus sign U+2212 its own measured 7.94 px, so an axis of such a locale is not several px too wide.
    expect(tickTextWidth('2\u00a0000')).toBe(tickTextWidth('2 000'));
    expect(tickTextWidth('2\u202f000')).toBe(tickTextWidth('2 000'));
    expect(tickTextWidth('2\u2009000')).toBe(tickTextWidth('2 000'));
    // Relational, not the table's numbers: the minus sign U+2212 measures wider than the hyphen-minus the table
    // holds, and narrower than the default an unknown glyph takes, so it is measured as its own glyph, not as the
    // unknown-glyph default that would make the axis several px too wide.
    expect(tickTextWidth('\u22125')).toBeGreaterThan(tickTextWidth('-5'));
    expect(tickTextWidth('\u22125')).toBeLessThan(tickTextWidth('\u00d75'));
    // A value axis of a locale whose group separator is U+00A0: the same ticks with plain spaces measure the same,
    // so the axis is as wide as those ticks need, no wider.
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Views', type: 'bar' }] }, value_format: { value_type: 'number', max_decimals: 0 }, data: { series: [{ name: 'Views', points: [{ x: 'Mon', y: 1_000_000 }, { x: 'Tue', y: 4_000_000 }] }] } }} locale="ru" />,
    );
    const ticks = ticksOf(container);
    // The separator this runtime's ICU writes for ru, taken from the runtime instead of hard-coded to U+00A0: a
    // small ICU build writes a plain space there, which takes no table entry of its own, so only the width part of
    // this case runs and the separator assertion is skipped.
    const ruGroupSeparator = new Intl.NumberFormat('ru').formatToParts(1_000_000).find((part) => part.type === 'group')?.value;
    if (ruGroupSeparator === undefined || ruGroupSeparator === ' ') {
      // A plain-space separator is the separator of no measured entry, so there is nothing to assert here.
    } else {
      expect(ticks.some((tick) => tick.text.includes(ruGroupSeparator)), ticks.map((tick) => tick.text).join(' ')).toBe(true);
    }
    const widest = Math.max(...ticks.map((tick) => tickTextWidth(tick.text)));
    expect(widest, 'the ticks measure as with plain spaces').toBe(Math.max(...ticks.map((tick) => tickTextWidth(tick.text.replaceAll(ruGroupSeparator ?? '\u00a0', ' ')))));
    expect(plotLeftOf(container), `widest tick measured at ${widest} px`).toBe(Math.ceil(widest + VALUE_TICK_GAP));
  });
});
