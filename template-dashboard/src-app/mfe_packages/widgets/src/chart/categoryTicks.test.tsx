import { Profiler } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CartesianData, CartesianRender } from '../types';
import { CartesianChart } from './CartesianChart';
import { MIN_LABEL_CHARS, TICK_TEXT_HEIGHT } from './chrome';

// The test canvas measures a text at 6.5 px per UTF-16 unit (src-app/test-setup.ts).
const TICK_CHAR_WIDTH = 6.5;
// The part of a 12 px tick text that stands above its tick: the 0.71 em baseline, rounded up to 4 px.
const TICK_TEXT_ASCENT = 4;

/*
 * The tick labels of a category axis with long names. The tests' charts are 640 by 320 pixels (src-app/test-setup.ts).
 * jsdom lays out no text, so the chart library would measure every label as 0 px wide and skip none: here a text is as
 * wide as the chart's own estimate, TICK_CHAR_WIDTH per character, so `auto` skips the labels that collide, as a
 * browser does.
 */
beforeEach(() => {
  const measure = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.id !== 'recharts_measurement_span') return measure.call(this);
    const width = (this.textContent ?? '').length * TICK_CHAR_WIDTH;
    return { width, height: TICK_TEXT_HEIGHT, x: 0, y: 0, top: 0, left: 0, right: width, bottom: TICK_TEXT_HEIGHT, toJSON: () => ({}) };
  });
  return () => vi.restoreAllMocks();
});

// Capitals are 9 px wide and CJK letters 12 px wide, so a label's width is not its count of characters.
const letterWidth = (text: string) => Array.from(text).reduce((width, char) => width + (/[A-Z]/.test(char) ? 9 : /[\u3000-\u9fff]/.test(char) ? 12 : 6.5), 0);
// Recharts measures a tick's text at the page's font size, 16 px, and the kit draws it at 12 px.
const PAGE_FONT = 16 / 12;
/** A chart box and its legend of the sizes asked for, with the text measured by its letters; returns the undo. */
const stubBoxes = (box: { width: number; height: number; legendWidth: number; legendHeight: number }) => {
  class FixedObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(target: Element) {
      const rect = { width: box.width, height: box.height, top: 0, left: 0, right: box.width, bottom: box.height, x: 0, y: 0 };
      this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', FixedObserver);
  const real = Element.prototype.getBoundingClientRect;
  const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('recharts-legend-wrapper')) {
      const width = box.legendWidth;
      const height = box.legendHeight;
      return { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) };
    }
    if (this.id === 'recharts_measurement_span') {
      const width = PAGE_FONT * letterWidth(this.textContent ?? '');
      return { width, height: TICK_TEXT_HEIGHT, x: 0, y: 0, top: 0, left: 0, right: width, bottom: TICK_TEXT_HEIGHT, toJSON: () => ({}) };
    }
    return real.call(this);
  });
  const context = document.createElement('canvas').getContext('2d')!;
  const canvasSpy = vi.spyOn(context, 'measureText').mockImplementation((text: string) => ({ width: letterWidth(text) }) as TextMetrics);
  return () => {
    canvasSpy.mockRestore();
    rectSpy.mockRestore();
    vi.unstubAllGlobals();
  };
};

const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliett', 'kilo', 'lima'];
// 12 names of 34 to 38 characters that differ from their first character.
const LONG = WORDS.map((word) => `${word}-service-integration-test-suite`);
// 10 names of 80 characters that differ only in their last 2 characters.
const SHARED = Array.from({ length: 10 }, (_, index) => `${'Example shared prefix for a very long category name'.padEnd(72, '.')} item ${String(index + 1).padStart(2, '0')}`);

const dataOf = (names: string[]): CartesianData => ({ series: [{ name: 'Runs', points: names.map((x, index) => ({ x, y: index + 1 })) }] });
const ticksOf = (container: HTMLElement, axis: 'x' | 'y') => [...container.querySelectorAll(`.recharts-${axis}Axis-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => tick.textContent ?? '');
/** The x column of the chart's text alternative. */
const namesOf = (label: string) =>
  within(within(screen.getByRole('figure', { name: label })).getByRole('table', { hidden: true }))
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) => within(row).getAllByRole('cell', { hidden: true })[0].textContent);
/** The names a tick label can stand for: a whole name, or each name a cut label (its text before the ellipsis) begins. */
const namesTickedBy = (tick: string, names: string[]) => names.filter((name) => name === tick || (tick.endsWith('…') && name.startsWith(tick.slice(0, -1))));

describe('cartesian_chart long category names', () => {
  it.each<[string, CartesianRender['x_axis']]>([
    ['auto', undefined],
    ['every', { tick_labels: 'every' }],
  ])('cuts the long names of a vertical bar chart with an ellipsis, so tick_labels %s labels at least half of the bars', (_mode, x_axis) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} label="Runs" />);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThanOrEqual(LONG.length / 2);
    for (const tick of ticks) {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      expect(namesTickedBy(tick, LONG), `should stand for one name: ${tick}`).toHaveLength(1);
    }
    expect(namesOf('Runs')).toEqual(LONG);
  });

  it('cuts the long names of a horizontal bar chart to its category column, a third of the chart wide', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} label="Runs" />);
    const ticks = ticksOf(container, 'y');
    expect(ticks).toHaveLength(LONG.length);
    ticks.forEach((tick, index) => {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      expect(tick.length * TICK_CHAR_WIDTH, `should fit the column: ${tick}`).toBeLessThanOrEqual(640 / 3);
      expect(namesTickedBy(tick, LONG), `should stand for its own name: ${tick}`).toEqual([LONG[index]]);
    });
    expect(namesOf('Runs')).toEqual(LONG);
  });

  // What draws as before: names that fit their room, names of 10 characters or fewer, turned ticks, and value and time axes.
  it.each<[string, CartesianRender, string[]]>([
    ['names that fit their bands', {}, ['alpha-service-test-suite', 'bravo-service-test-suite', 'charlie-service-test-suite']],
    ['names that fit the column of a horizontal chart', { orientation: 'horizontal' }, ['alpha-service-test-suite', 'bravo-service-test-suite']],
  ])('writes %s whole', (_case, chart, names) => {
    const axis = chart.orientation === 'horizontal' ? 'y' : 'x';
    const { container } = render(<CartesianChart payload={{ render: { ...chart, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    const ticks = ticksOf(container, axis);
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) expect(names, `should be a whole name: ${tick}`).toContain(tick);
  });

  it.each<[string, CartesianRender['x_axis'], number]>([
    ['-90', { tick_angle: -90 }, 1],
    ['-45', { tick_angle: -45 }, Math.SQRT1_2],
    ['auto', { tick_labels: 'every', tick_angle: 'auto' }, Math.SQRT1_2],
  ])('cuts long names on ticks turned %s, so the x axis takes a third of the chart height at most', (_angle, x_axis, sine) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} label="Runs" />);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      expect(tick.length * TICK_CHAR_WIDTH * sine + 16, `should fit a third of the height: ${tick}`).toBeLessThanOrEqual(320 / 3);
      expect(namesTickedBy(tick, LONG), `should stand for one name: ${tick}`).toHaveLength(1);
    }
    expect(namesOf('Runs')).toEqual(LONG);
  });

  it.each<[string, CartesianRender['x_axis'], number]>([
    ['-90', { tick_angle: -90 }, 1],
    ['-45', { tick_angle: -45 }, Math.SQRT1_2],
    ['auto', { tick_labels: 'every', tick_angle: 'auto' }, Math.SQRT1_2],
  ])('draws the bars of names with a long common beginning on ticks turned %s, the names cut to a third of the chart height', (_angle, x_axis, sine) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(SHARED) }} label="Runs" />);
    expect(container.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(SHARED.length);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) expect(tick.length * TICK_CHAR_WIDTH * sine + 16, `should fit a third of the height: ${tick}`).toBeLessThanOrEqual(320 / 3);
    expect(namesOf('Runs')).toEqual(SHARED);
  });

  it('cuts names with a long common beginning to the category column of a horizontal chart, a third of the chart wide', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(SHARED) }} label="Runs" />);
    expect(container.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(SHARED.length);
    const ticks = ticksOf(container, 'y');
    expect(ticks).toHaveLength(SHARED.length);
    for (const tick of ticks) expect(tick.length * TICK_CHAR_WIDTH, `should fit the column: ${tick}`).toBeLessThanOrEqual(640 / 3);
    expect(namesOf('Runs')).toEqual(SHARED);
  });

  it.each<[string, CartesianData]>([
    ['value', { series: [{ name: 'Runs', points: Array.from({ length: 60 }, (_, index) => ({ x: 1_000_000_000 + index * 123_456_789, y: index })) }] }],
    ['time', { series: [{ name: 'Runs', points: Array.from({ length: 60 }, (_, index) => ({ x: `2026-10-01T${String(index % 24).padStart(2, '0')}:${String(index).padStart(2, '0')}:07Z`, y: index })) }] }],
  ])('cuts no tick of a %s axis', (type, data) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: type as 'value' | 'time' }, series: [{ name: 'Runs', type: 'line' }] }, data }} />);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) expect(tick, `should be whole: ${tick}`).not.toContain('…');
  });
});

describe('cartesian_chart tick_angle auto', () => {
  const anglesOf = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => /rotate\((-?\d+)/.exec(tick.getAttribute('transform') ?? '')?.[1] ?? '0');
  const every: CartesianRender['x_axis'] = { tick_labels: 'every', tick_angle: 'auto' };
  // 32 names of 7 characters: a band of the 640 px chart is narrower than a label turned 45° needs, and as wide as one turned 90° needs.
  const MANY = Array.from({ length: 32 }, (_, index) => `name-${String(index + 1).padStart(2, '0')}`);

  it.each<[string, string[], string]>([
    ['level, when every whole name fits its band', ['alpha-service-test-suite', 'bravo-service-test-suite', 'charlie-service-test-suite'], '0'],
    ['at -45, when a name does not fit its band level', WORDS.map((word) => `${word}-service-test`.slice(0, 16)), '-45'],
    ['at -90, when a band is narrower than a label turned 45° needs', MANY, '-90'],
  ])('labels each bar with its whole name %s', (_case, names, angle) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(ticksOf(container, 'x')).toEqual(names);
    expect(new Set(anglesOf(container))).toEqual(new Set([angle]));
  });

  // A band of 51 names is 11.5 px wide: a label needs two bands at 45° and at 90°. A band of 60 names needs three at 45° and two at 90°.
  it.each<[number, string]>([
    [51, '-45'],
    [60, '-90'],
  ])('labels every other one of %i bars that no turn fits, at %s', (count, angle) => {
    const names = Array.from({ length: count }, (_, index) => `name-${String(index + 1).padStart(2, '0')}`);
    const { container } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set([angle]));
    expect(ticksOf(container, 'x')).toEqual(names.filter((_, index) => index % 2 === 0));
  });

  // Once a level label is cut, level can still keep more of it than a turn does: a turned label is capped at a third
  // of the chart's height, about 19 characters at 320 px, so the old rule, which turned as soon as a level label was
  // cut, showed less of every name.
  it.each<[string, number, number]>([
    ['one name of 120 characters', 1, 120],
    ['three names of 60 characters', 3, 60],
    ['four names of 25 characters', 4, 25],
  ])('keeps the ticks level when level keeps more of the label than a turn does: %s', (_case, count, chars) => {
    const names = Array.from({ length: count }, (_, index) => `category-${String(index + 1).padStart(2, '0')}-`.padEnd(chars, 'x'));
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set(['0']));
    const level = ticksOf(container, 'x');
    unmount();
    const turned = render(<CartesianChart payload={{ render: { x_axis: { ...every, tick_angle: -45 }, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    const turnedLabels = ticksOf(turned.container, 'x');
    turned.unmount();
    expect(turnedLabels.length, 'a turned axis draws labels').toBeGreaterThan(0);
    // Each label keeps more than the turned cut keeps of the same names, whatever that cut is at this height.
    const turnedCap = Math.max(...turnedLabels.map((tick) => tick.length));
    for (const tick of level) expect(tick.length, `should keep more than a turned label: ${tick}`).toBeGreaterThan(turnedCap);
  });

  it('turns to -45 when a turn keeps more of the labels than level does, and labels each bar with its cut length', () => {
    // 22 names of 40 characters: level cuts each label to 7 characters on every other band, a -45 label keeps 18
    // characters and its ellipsis on all of them, with the first one's cut length for the room left of it.
    const names = Array.from({ length: 22 }, (_, index) => `integration-test-category-${String(index + 1).padStart(2, '0')}-xxxxxxxxxxx`);
    expect(names.every((name) => name.length === 40)).toBe(true);
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set(['-45']));
    const ticks = ticksOf(container, 'x');
    expect(ticks, 'every bar is labelled').toHaveLength(names.length);
    for (const tick of ticks) {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      // The equality with the explicit -45 render below shares this cut path, so a regression that shortens the
      // turned cut passes both renders. The floor holds whatever that equality compares: a label keeps more than
      // the ellipsis alone, and at least the characters the code itself calls the minimum a viewer reads.
      expect(tick.length, `more than the ellipsis alone: ${tick}`).toBeGreaterThan(1);
      expect(tick.slice(0, -1).length, `keeps the minimum a viewer reads: ${tick}`).toBeGreaterThanOrEqual(MIN_LABEL_CHARS);
    }
    unmount();
    // The labels the auto turn draws are the ones an explicit -45 with the same tick_labels draws for these names.
    const turned = render(<CartesianChart payload={{ render: { x_axis: { ...every, tick_angle: -45 }, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(ticksOf(turned.container, 'x')).toEqual(ticks);
    turned.unmount();
  });

  it('labels each bar at -45 when a long first name takes only the room it needs and leaves each band wide enough', () => {
    // 26 bands of about 21.5 px: a label turned 45° needs 21.2 px.
    const names = ['synthetic-suite-01', ...Array.from({ length: 25 }, (_, index) => `name-${String(index + 2).padStart(2, '0')}`)];
    const { container } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(ticksOf(container, 'x')).toEqual(names);
    expect(new Set(anglesOf(container))).toEqual(new Set(['-45']));
  });

  it('writes the categories of a horizontal chart level', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} />);
    expect(container.querySelector('.recharts-yAxis-tick-labels [transform*="rotate(-"]')).toBeNull();
  });

  it('keeps the ticks of a value axis level', () => {
    const data: CartesianData = { series: [{ name: 'Runs', points: Array.from({ length: 60 }, (_, index) => ({ x: 1_000_000_000 + index * 123_456_789, y: index })) }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', tick_angle: 'auto' }, series: [{ name: 'Runs', type: 'line' }] }, data }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set(['0']));
  });
});

describe('cartesian_chart room left of a turned first label', () => {
  // 10 names of `chars` characters each.
  const namesOf = (chars: number) => Array.from({ length: 10 }, (_, index) => `team-${String(index + 1).padStart(2, '0')}-`.padEnd(chars, 'x'));
  const drawn = (names: string[], tick_angle: -45 | 0, type: 'bar' | 'line' = 'bar') => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { tick_angle }, series: [{ name: 'Runs', type }] }, data: dataOf(names) }} />);
    const first = container.querySelector('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')!;
    const plotLeft = Number(container.querySelector('.recharts-cartesian-grid-horizontal line')?.getAttribute('x1'));
    // A label turned 45° ends at its tick and runs left by its estimated width times cos 45°, and the part of its
    // line above the tick reaches left by that height times sin 45°.
    const labelLeft = Number(first.getAttribute('x')) - (first.textContent ?? '').length * TICK_CHAR_WIDTH * Math.SQRT1_2 - TICK_TEXT_ASCENT * Math.SQRT1_2;
    unmount();
    return { plotLeft, labelLeft };
  };

  it('adds no room when the first label fits within the y axis and half a band', () => {
    // A 14-character label turned 45° runs about 64 px left: past the 44 px y axis, within the y axis and half of a 59 px band.
    const turned = drawn(namesOf(14), -45);
    expect(turned.plotLeft).toBe(drawn(namesOf(14), 0).plotLeft);
    expect(turned.labelLeft).toBeGreaterThanOrEqual(0);
  });

  // A bar chart's first tick stands in the middle of its band, a line chart's on the plot's left edge.
  it.each(['bar', 'line'] as const)('adds only the room that a longer first label of a %s chart needs, so it ends at the left edge of the chart', (type) => {
    const { labelLeft } = drawn(namesOf(19), -45, type);
    expect(labelLeft).toBeGreaterThanOrEqual(0);
    expect(labelLeft).toBeLessThan(2);
  });
});

describe('cartesian_chart labels at the edges of a category axis', () => {
  const MONTHS = ['Aug 1', 'Sep 1', 'Oct 1'];
  // 3 names of 20 characters: wider than twice the 44 px y axis when level.
  const TEAMS = ['Synthetic team alpha', 'Synthetic team bravo', 'Synthetic team gamma'];
  const drawn = (names: string[], type: 'line' | 'area' | 'bar', x_axis: CartesianRender['x_axis']) => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type }] }, data: dataOf(names) }} />);
    const chartWidth = Number(container.querySelector('svg.recharts-surface')?.getAttribute('width'));
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')];
    const xOf = (tick: Element) => Number(tick.getAttribute('x'));
    const widthOf = (tick: Element) => (tick.textContent ?? '').length * TICK_CHAR_WIDTH;
    const plotRight = Number(container.querySelector('.recharts-cartesian-grid-horizontal line')?.getAttribute('x2'));
    const edges = { chartWidth, plotRight, first: ticks[0], last: ticks.at(-1)!, xOf, widthOf };
    unmount();
    return edges;
  };

  it.each([
    ['line', MONTHS],
    ['area', MONTHS],
    ['line', TEAMS],
  ] as const)('keeps each level label of a %s chart with tick_labels every inside the chart: %j', (type, names) => {
    const { chartWidth, first, last, xOf, widthOf } = drawn([...names], type, { tick_labels: 'every', tick_angle: 'auto' });
    // A level label is centred on its tick.
    expect(xOf(first) - widthOf(first) / 2, `should not pass the left edge: ${first.textContent}`).toBeGreaterThanOrEqual(0);
    expect(xOf(last) + widthOf(last) / 2, `should not pass the right edge: ${last.textContent}`).toBeLessThanOrEqual(chartWidth);
  });

  it.each([
    [-45, Math.SQRT1_2],
    [-90, 1],
  ] as const)('keeps room right of the last label of a line chart turned %i, whose line stands right of its tick', (tick_angle, sine) => {
    const { chartWidth, last, xOf } = drawn(MONTHS, 'line', { tick_labels: 'every', tick_angle });
    expect(xOf(last) + TICK_TEXT_HEIGHT * sine, `should not pass the right edge: ${last.textContent}`).toBeLessThanOrEqual(chartWidth);
  });

  it('keeps the last level label of a narrow chart inside the room the edge reservation makes for it', () => {
    // A narrow chart: 174 px less the 44 px y axis and the 8 px right margin leaves a level plot of 122 px, a slot of
    // about 40.7 px over 3 rows of 6 characters. The reservation judges the labels on that plot and keeps 17 px for
    // the half of the last one; the room it keeps raises the drawn step to 2, and the step's own room would let the
    // whole 6-character label show, which needs 19.5 px and would run past the chart's edge.
    class NarrowObserver {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        const rect = { width: 174, height: 320, top: 0, left: 0, right: 174, bottom: 320, x: 0, y: 0 };
        this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', NarrowObserver);
    try {
      const { chartWidth, last, xOf, widthOf } = drawn(['alpha', 'bravo', 'charlie'], 'line', {});
      expect(last.textContent, 'the last label is drawn').toBe('charlie');
      expect(xOf(last) + widthOf(last) / 2, `should not pass the right edge: ${last.textContent}`).toBeLessThanOrEqual(chartWidth);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the plot of a bar chart as wide whatever its last label, which stands in the middle of its band', () => {
    const plotRightOf = (names: string[]) => drawn(names, 'bar', { tick_labels: 'every' }).plotRight;
    expect(plotRightOf(MONTHS)).toBe(plotRightOf(['A', 'B', 'C']));
    expect(plotRightOf(TEAMS)).toBe(plotRightOf(['A', 'B', 'C']));
  });

  it('keeps room right of the last label the drawn step names, which the edge step alone misses', () => {
    // A narrow chart: the level plot is 112 - 44 - 8 = 60 px, a slot of 15 px over 4 rows, so the edge step labels
    // every 2nd category and the last row (index 3) is none of them. The drawn step is read off the plot the left
    // overhang of the first label leaves, a slot of 8.75 px over the 21.2 px a turned label line needs, so it names
    // every 3rd category and the axis draws the last one: its label still needs its line of room at the right edge.
    class NarrowObserver {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        const rect = { width: 112, height: 320, top: 0, left: 0, right: 112, bottom: 320, x: 0, y: 0 };
        this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', NarrowObserver);
    try {
      const { chartWidth, last, xOf } = drawn(['012345678901234', 'one', 'two', 'three'], 'line', { tick_labels: 'every', tick_angle: -45 });
      expect(xOf(last) + TICK_TEXT_HEIGHT * Math.SQRT1_2, `should not pass the right edge: ${last.textContent}`).toBeLessThanOrEqual(chartWidth);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('cartesian_chart room a legend leaves a horizontal chart', () => {
  // jsdom lays nothing out: the legend is given the height a browser measures, 40 px here. The tests' charts are
  // 640 by 320 pixels, the primary value axis 30 px tall, so 18 categories label every one with no legend
  // (a slot of 282 px / 18 over the 15 px of a label line) and every second one once the legend is counted.
  const CATEGORIES = Array.from({ length: 18 }, (_, index) => `category-${String(index + 1).padStart(2, '0')}`);
  const ticksOfY = (container: HTMLElement) => [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');

  // jsdom lays nothing out: test-setup's ResizeObserver gives every observed box 640 by 320, so the box around an
  // action row and its chart is 320 px high. A browser lays the chart library's own container 40 px shorter, 280 px,
  // when the action row stands above it. Here ResizeObserver is stubbed to measure the chart library's container at
  // 280 px while the action row is drawn, and every other box at 640 by 320 as test-setup does.
  class ActionRowObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(target: Element) {
      const chart = target.classList.contains('recharts-responsive-container');
      const height = chart && target.closest('[role="figure"]')?.querySelector('button') != null ? 280 : 320;
      const rect = { width: 640, height, top: 0, left: 0, right: 640, bottom: height, x: 0, y: 0 };
      this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  }

  it('thins the category labels of a horizontal chart by the height left under its action row, and not without the row', () => {
    vi.stubGlobal('ResizeObserver', ActionRowObserver);
    try {
      const { container, unmount } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', drill_down: true, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(CATEGORIES) }} label="Runs" />);
      const withRow = ticksOfY(container);
      unmount();
      const plain = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(CATEGORIES) }} label="Runs" />);
      const withoutRow = ticksOfY(plain.container);
      plain.unmount();
      expect(withoutRow, 'every category is labelled with no action row').toHaveLength(CATEGORIES.length);
      expect(withRow, 'the action row takes room from the plot, so the axis labels every second category').toHaveLength(CATEGORIES.length / 2);
      expect(withRow).toEqual(CATEGORIES.filter((_, index) => index % 2 === 0));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // 30 categories: the action row alone (a 242 px plot) or the 40 px legend alone labels every second category, and
  // both together (a 202 px plot) label every third, so both heights are subtracted.
  const THIRTY = Array.from({ length: 30 }, (_, index) => `category-${String(index + 1).padStart(2, '0')}`);

  it('thins the category labels of a horizontal chart by the height left under its action row and a bottom legend', () => {
    const real = Element.prototype.getBoundingClientRect;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('recharts-legend-wrapper')) {
        const width = 640;
        const height = 40;
        return { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) };
      }
      if (this.id === 'recharts_measurement_span') {
        const width = (this.textContent ?? '').length * TICK_CHAR_WIDTH;
        return { width, height: TICK_TEXT_HEIGHT, x: 0, y: 0, top: 0, left: 0, right: width, bottom: TICK_TEXT_HEIGHT, toJSON: () => ({}) };
      }
      return real.call(this);
    });
    vi.stubGlobal('ResizeObserver', ActionRowObserver);
    try {
      const ticksFor = (chart: CartesianRender) => {
        const { container, unmount } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }], ...chart }, data: dataOf(THIRTY) }} label="Runs" />);
        const ticks = ticksOfY(container);
        unmount();
        return ticks;
      };
      const withRow = ticksFor({ drill_down: true, legend_position: 'none' });
      const withLegend = ticksFor({});
      const withBoth = ticksFor({ drill_down: true });
      expect(withRow, 'the action row alone labels every second category').toHaveLength(THIRTY.length / 2);
      expect(withLegend, 'the legend alone labels every second category').toHaveLength(THIRTY.length / 2);
      expect(withBoth, 'both take their room, so the axis labels every third category').toHaveLength(THIRTY.length / 3);
      expect(withBoth).toEqual(THIRTY.filter((_, index) => index % 3 === 0));
    } finally {
      rectSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('thins the category labels of a horizontal chart with a legend by the height the legend takes, and not without one', () => {
    // A spy of its own, on top of the file's beforeEach and untouched by it: recharts measures every text in one
    // hidden span, so the span gets the chart's own estimate, the legend wrapper the 40 px height a browser measures
    // here, and everything else its real box.
    const real = Element.prototype.getBoundingClientRect;
    const spanSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('recharts-legend-wrapper')) {
        const width = 640;
        const height = 40;
        return { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) };
      }
      if (this.id === 'recharts_measurement_span') {
        const width = (this.textContent ?? '').length * TICK_CHAR_WIDTH;
        return { width, height: TICK_TEXT_HEIGHT, x: 0, y: 0, top: 0, left: 0, right: width, bottom: TICK_TEXT_HEIGHT, toJSON: () => ({}) };
      }
      return real.call(this);
    });
    try {
      const { container, unmount } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(CATEGORIES) }} label="Runs" />);
      const withLegend = ticksOfY(container);
      unmount();
      const plain = render(<CartesianChart payload={{ render: { orientation: 'horizontal', legend_position: 'none', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(CATEGORIES) }} label="Runs" />);
      const withoutLegend = ticksOfY(plain.container);
      plain.unmount();
      expect(withoutLegend, 'every category is labelled with no legend').toHaveLength(CATEGORIES.length);
      expect(withLegend, 'the legend takes room from the plot, so the axis labels every second category').toHaveLength(CATEGORIES.length / 2);
      expect(withLegend).toEqual(CATEGORIES.filter((_, index) => index % 2 === 0));
    } finally {
      spanSpy.mockRestore();
    }
  });
});

describe('cartesian_chart category labels measured by their letters', () => {
  const CAPITALS = ['NORTH AMERICA WEST', 'SOUTH AMERICA EAST', 'EUROPE CENTRAL'];
  const CJK = ['北アメリカ西部', '南アメリカ東部', 'ヨーロッパ中央'];

  beforeEach(() => {
    const context = document.createElement('canvas').getContext('2d')!;
    vi.spyOn(context, 'measureText').mockImplementation((text: string) => ({ width: letterWidth(text) }) as TextMetrics);
  });

  const edgeLabelOf = (type: 'line' | 'area', names: string[]) => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { tick_labels: 'every', tick_angle: 'auto' }, series: [{ name: 'Runs', type }] }, data: dataOf(names) }} />);
    const chartWidth = Number(container.querySelector('svg.recharts-surface')?.getAttribute('width'));
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')];
    const last = ticks.at(-1)!;
    const edges = { chartWidth, lastX: Number(last.getAttribute('x')), lastText: last.textContent ?? '' };
    unmount();
    return edges;
  };

  it.each([
    ['line', CAPITALS],
    ['area', CAPITALS],
    ['line', CJK],
    ['area', CJK],
  ] as const)('keeps the half width of the last level label of a %s chart inside the chart: %j', (type, names) => {
    const { chartWidth, lastX, lastText } = edgeLabelOf(type, names);
    expect(lastText).not.toBe('');
    expect(letterWidth(lastText) / 2, `should not pass the right edge: ${lastText}`).toBeLessThanOrEqual(chartWidth - lastX);
  });

  const barTicksOf = (names: string[]) => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    const grid = container.querySelector('.recharts-cartesian-grid-horizontal line');
    const plotWidth = Number(grid?.getAttribute('x2')) - Number(grid?.getAttribute('x1'));
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({ x: Number(tick.getAttribute('x')), text: tick.textContent ?? '' }));
    unmount();
    return { plotWidth, ticks };
  };

  const BARS_CAPS = ['NORTH AMERICA', 'SOUTH AMERICA', 'WEST EUROPE', 'MIDDLE EAST', 'NORTH AFRICA', 'EAST ASIA'];
  const BARS_CJK = ['北アメリカ西部', '南アメリカ東部', 'ヨーロッパ中央', 'アジア太平洋', 'アフリカ北部', 'オセアニア地域'].map((name) => name.padEnd(10, '名'));

  it.each([
    ['capitals', BARS_CAPS],
    ['CJK', BARS_CJK],
  ] as const)('fits the labels of neighbours on an upright bar chart into their slots: %s', (_case, names) => {
    const { plotWidth, ticks } = barTicksOf(names);
    const slot = plotWidth / names.length;
    expect(ticks).toHaveLength(names.length);
    for (const tick of ticks) expect(letterWidth(tick.text), `should fit its slot: ${tick.text}`).toBeLessThanOrEqual(slot);
    for (let index = 1; index < ticks.length; index += 1) {
      expect((letterWidth(ticks[index - 1].text) + letterWidth(ticks[index].text)) / 2, 'neighbours should not overlap').toBeLessThanOrEqual(ticks[index].x - ticks[index - 1].x);
    }
  });

  it('keeps both ends of the drawn level labels inside a 320 px chart with 13 categories', () => {
    // 13 capitals on a 320 px chart: the plot is 320 - 44 - 8 = 268 px wide, a slot of about 20.6 px, so the axis
    // labels every 3rd category. The last drawn label stands about 18.3 px from the right edge, while the room of its
    // step would let it be about 53.8 px wide, past the chart. Its own band leaves 36.6 px, which keeps it inside.
    const CAPITALS = ['WASHINGTON', 'LONDON', 'PARIS', 'BERLIN', 'MADRID', 'ROME', 'VIENNA', 'PRAGUE', 'OSLO', 'LISBON', 'DUBLIN', 'WARSAW', 'ATHENS'];
    class SmallObserver {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        const rect = { width: 320, height: 320, top: 0, left: 0, right: 320, bottom: 320, x: 0, y: 0 };
        this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', SmallObserver);
    try {
      const { container, unmount } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(CAPITALS) }} />);
      const chartWidth = Number(container.querySelector('svg.recharts-surface')?.getAttribute('width'));
      const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-label')].map((label) => ({
        x: Number(label.querySelector('.recharts-cartesian-axis-tick-value')?.getAttribute('x')),
        shown: label.querySelector('.recharts-cartesian-axis-tick-value')?.textContent ?? '',
        full: label.querySelector('title')?.textContent ?? null,
      }));
      unmount();
      expect(chartWidth).toBe(320);
      // Every third category from the first is named: 0, 3, 6, 9 and 12.
      expect(ticks.map((tick) => tick.full ?? tick.shown)).toEqual(CAPITALS.filter((_, index) => index % 3 === 0));
      for (const tick of ticks) {
        const half = letterWidth(tick.shown) / 2;
        expect(tick.x - half, `should not pass the left edge: ${tick.shown}`).toBeGreaterThanOrEqual(0);
        expect(tick.x + half, `should not pass the right edge: ${tick.shown}`).toBeLessThanOrEqual(chartWidth);
      }
      // The inner labels keep the room their step gives them, five capitals and the ellipsis.
      expect(ticks.slice(1, -1).map((tick) => tick.shown)).toEqual(['BERLI…', 'VIENN…', 'LISBO…']);
      expect(ticks.at(-1)?.shown).toBe('ATH…');
      expect(ticks.at(-1)?.full).toBe('ATHENS');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('thins the labels of an upright bar chart by the width the least room of a label takes', () => {
    // 12 slots of 49 px: each label keeps four CJK letters and its ellipsis, 54.5 px, so the least room is 62.5 px and
    // the axis labels every second category.
    const names = Array.from({ length: 12 }, (_, index) => `カテゴリ${String(index + 1).padStart(2, '0')}`.padEnd(10, '名'));
    const { container, unmount } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    const ticks = ticksOf(container, 'x');
    unmount();
    expect(ticks).toHaveLength(names.length / 2);
    for (const tick of ticks) expect(tick.length, `keeps the minimum a viewer reads: ${tick}`).toBeGreaterThanOrEqual(MIN_LABEL_CHARS + 1);
  });

  const HORIZONTAL_CAPS = Array.from({ length: 4 }, (_, index) => `NORTH AMERICA WEST REGION ${index + 1}`);
  const HORIZONTAL_CJK = Array.from({ length: 4 }, (_, index) => `${'北アメリカ西部地域のカテゴリ名'.repeat(2)}${index + 1}名`);
  const horizontalLabelsOf = (names: string[]) => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({ x: Number(tick.getAttribute('x')), text: tick.textContent ?? '' }));
    unmount();
    return ticks;
  };

  it.each([
    ['capitals', HORIZONTAL_CAPS],
    ['CJK', HORIZONTAL_CJK],
  ] as const)('fits a horizontal chart label into its axis: %s', (_case, names) => {
    const ticks = horizontalLabelsOf(names);
    expect(ticks).toHaveLength(names.length);
    for (const tick of ticks) expect(letterWidth(tick.text), `should fit the axis: ${tick.text}`).toBeLessThanOrEqual(tick.x);
  });

  const drawSized = (width: number, height: number, payload: Parameters<typeof CartesianChart>[0]['payload']) => {
    class SizedObserver {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        const rect = { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 };
        this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', SizedObserver);
    const { container, unmount } = render(<CartesianChart payload={payload} />);
    const chartWidth = Number(container.querySelector('svg.recharts-surface')?.getAttribute('width'));
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-label')].map((label) => {
      const value = label.querySelector('.recharts-cartesian-axis-tick-value');
      return { x: Number(value?.getAttribute('x')), shown: value?.textContent ?? '' };
    });
    unmount();
    return { chartWidth, ticks };
  };

  it.each([
    ['360 px wide with 56 dates', 360, Array.from({ length: 56 }, (_, index) => new Date(Date.UTC(2026, 1, 24 + index)).toISOString().slice(0, 10)), { y_axis: { label: 'Runs' } }, { value_type: 'number' as const, decimals: 0 }, (index: number) => (index + 1) * 1_000_000],
    ['320 px wide with 30 region names', 320, Array.from({ length: 30 }, (_, index) => `NORTH AMERICA WEST ${index + 1}`), { y_axis: { label: 'Runs' } }, undefined, (index: number) => index + 1],
  ] as const)('keeps every drawn level label of a line chart inside a %s', (_case, width, names, axes, value_format, yOf) => {
    const data: CartesianData = { series: [{ name: 'Runs', points: names.map((x, index) => ({ x, y: yOf(index) })) }] };
    try {
      const { chartWidth, ticks } = drawSized(width, 320, { render: { ...axes, series: [{ name: 'Runs', type: 'line' }] }, data, ...(value_format ? { value_format } : {}) });
      expect(chartWidth).toBe(width);
      expect(ticks.length).toBeGreaterThan(0);
      for (const tick of ticks) {
        const half = letterWidth(tick.shown) / 2;
        expect(tick.x - half, `should not pass the left edge: ${tick.shown}`).toBeGreaterThanOrEqual(0);
        expect(tick.x + half, `should not pass the right edge: ${tick.shown}`).toBeLessThanOrEqual(chartWidth);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('turns the labels when the widest label is not the longest', () => {
    // Nine categories in 640 px leave a slot of 65.3 px. The five CJK letters measure 60 px and do not fit with the
    // 8 px gap; the eight lowercase letters are the longest by count and measure 52 px, which would fit.
    const names = ['北アメリカ', 'abcdefgh', ...Array.from({ length: 7 }, (_, index) => `n${index}`)];
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { tick_labels: 'every', tick_angle: 'auto' }, series: [{ name: 'Runs', type: 'line' }] }, data: dataOf(names) }} />);
    const angles = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => /rotate\((-?\d+)/.exec(tick.getAttribute('transform') ?? '')?.[1] ?? '0');
    unmount();
    expect(angles.length).toBeGreaterThan(0);
    expect(new Set(angles)).not.toEqual(new Set(['0']));
  });

  it('keeps the first turned label inside the chart when the widest label is not the longest', () => {
    // The first label is five CJK letters, 60 px wide, and the second is seven lowercase letters, 45.5 px wide.
    const names = ['北アメリカ', 'abcdefg', ...Array.from({ length: 8 }, (_, index) => `team-${index}`)];
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { tick_angle: -45 }, series: [{ name: 'Runs', type: 'line' }] }, data: dataOf(names) }} />);
    const first = container.querySelector('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')!;
    const text = first.textContent ?? '';
    const labelLeft = Number(first.getAttribute('x')) - letterWidth(text) * Math.SQRT1_2 - TICK_TEXT_ASCENT * Math.SQRT1_2;
    unmount();
    expect(text).toBe('北アメリカ');
    expect(labelLeft, `first label ${text}`).toBeGreaterThanOrEqual(0);
    expect(labelLeft).toBeLessThan(2);
  });

  it('keeps the first and the last level label of a line chart at the width their edge room gives them', () => {
    const WIDE = 'A'.repeat(40);
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { tick_labels: 'every' }, series: [{ name: 'Runs', type: 'line' }] }, data: dataOf([WIDE, 'b', WIDE]) }} />);
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-label')].map((label) => ({
      shown: label.querySelector('.recharts-cartesian-axis-tick-value')?.textContent ?? '',
      full: label.querySelector('title')?.textContent ?? null,
    }));
    unmount();
    expect(ticks[0]).toEqual({ shown: `${'A'.repeat(16)}…`, full: WIDE });
    expect(ticks.at(-1)).toEqual({ shown: `${'A'.repeat(16)}…`, full: WIDE });
  });
});

describe('cartesian_chart category labels beside a legend', () => {
  type Kind = 'bar' | 'line' | 'area' | 'combined';
  type LegendAt = 'left' | 'right' | 'top' | 'bottom' | 'none';
  const LABELS = (count: number) => Array.from({ length: count }, (_, index) => `Northern region ${index + 1}`);
  const payloadOf = (kind: Kind, count: number, legend: LegendAt, names = LABELS(count)): { render: CartesianRender; data: CartesianData } => {
    const points = names.map((x, index) => ({ x, y: index + 1 }));
    const series =
      kind === 'combined'
        ? [{ name: 'Runs', points }, { name: 'Trend', points: points.map((point) => ({ ...point, y: point.y + 2 })) }]
        : [{ name: 'Runs', points }];
    return {
      render: {
        legend_position: legend,
        series: kind === 'combined' ? [{ name: 'Runs', type: 'bar' }, { name: 'Trend', type: 'line' }] : [{ name: 'Runs', type: kind }],
      },
      data: { series },
    };
  };
  const drawChart = (kind: Kind, count: number, legend: LegendAt, width: number, legendWidth = 170, legendHeight = 40, names = LABELS(count)) => {
    const restore = stubBoxes({ width, height: 320, legendWidth: legend === 'none' ? 0 : legendWidth, legendHeight: legend === 'none' ? 0 : legendHeight });
    try {
      const { container, unmount } = render(<CartesianChart payload={payloadOf(kind, count, legend, names)} label="Runs" />);
      const chartWidth = Number(container.querySelector('svg.recharts-surface')?.getAttribute('width'));
      const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({
        x: Number(tick.getAttribute('x')),
        shown: tick.textContent ?? '',
        lines: tick.querySelectorAll('tspan').length,
      }));
      unmount();
      return { chartWidth, ticks };
    } finally {
      restore();
    }
  };

  const KINDS: Kind[] = ['bar', 'line', 'area', 'combined'];
  const SIDES = ['left', 'right'] as const;
  const WIDTHS = [320, 480, 640] as const;
  const COUNTS = [3, 6, 13] as const;
  const sideCharts = KINDS.flatMap((kind) => SIDES.flatMap((legend) => WIDTHS.flatMap((width) => COUNTS.map((count) => [kind, legend, width, count] as const))));

  it.each(sideCharts)('keeps the labels of a %s chart with a legend on the %s inside their room at %i px with %i labels', (kind, legend, width, count) => {
    const { chartWidth, ticks } = drawChart(kind, count, legend, width);
    expect(chartWidth).toBe(width);
    expect(ticks.length).toBeGreaterThan(0);
    const left = legend === 'left' ? 170 : 0;
    const right = width - (legend === 'right' ? 170 : 0);
    const sorted = [...ticks].sort((a, b) => a.x - b.x);
    for (let index = 0; index < sorted.length; index += 1) {
      const tick = sorted[index];
      const half = letterWidth(tick.shown) / 2;
      expect(tick.shown.replace('…', ''), 'a drawn label has text').not.toBe('');
      expect(tick.x - half, `should not run into the legend: ${tick.shown}`).toBeGreaterThanOrEqual(left);
      expect(tick.x + half, `should not run into the legend: ${tick.shown}`).toBeLessThanOrEqual(right);
      if (index > 0) {
        const previous = sorted[index - 1];
        expect((letterWidth(previous.shown) + letterWidth(tick.shown)) / 2, `should not overlap the previous label: ${previous.shown} ${tick.shown}`).toBeLessThanOrEqual(tick.x - previous.x);
      }
    }
  });

  it.each([
    ['line', 'right'],
    ['area', 'right'],
    ['line', 'left'],
    ['area', 'left'],
  ] as const)('stands the legend of a %s chart at the %s edge of the chart and keeps the edge label clear of it', (kind, legend) => {
    const restore = stubBoxes({ width: 640, height: 320, legendWidth: 170, legendHeight: 40 });
    try {
      const { container, unmount } = render(<CartesianChart payload={payloadOf(kind, 3, legend)} label="Runs" />);
      const wrapper = container.querySelector('.recharts-legend-wrapper') as HTMLElement;
      const style = { left: wrapper.style.left, right: wrapper.style.right };
      const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({
        x: Number(tick.getAttribute('x')),
        shown: tick.textContent ?? '',
      }));
      unmount();
      expect(ticks.length).toBeGreaterThan(0);
      const sorted = [...ticks].sort((a, b) => a.x - b.x);
      const edge = legend === 'right' ? sorted.at(-1)! : sorted[0];
      const half = letterWidth(edge.shown) / 2;
      if (legend === 'right') {
        expect(style.right, 'the legend stands at the right edge of the chart').toBe('0px');
        expect(edge.x + half, `the last label should end on the plot side of the legend: ${edge.shown}`).toBeLessThanOrEqual(640 - 170);
      } else {
        expect(style.left, 'the legend stands at the left edge of the chart').toBe('0px');
        expect(edge.x - half, `the first label should start on the plot side of the legend: ${edge.shown}`).toBeGreaterThanOrEqual(170);
      }
    } finally {
      restore();
    }
  });

  it('keeps a cut label with a space on one line where the axis names every second category', () => {
    // Two slots of 34 px beside a legend 200 px wide: one label is drawn, cut to the room of both slots. At the page's
    // font size it is wider than the axis, where Recharts would break it at the space.
    const { ticks } = drawChart('bar', 2, 'left', 320, 200, 40, ['New York office', 'New Delhi office']);
    expect(ticks.map(({ shown, lines }) => ({ shown, lines }))).toEqual([{ shown: 'New Yor…', lines: 1 }]);
  });

  // The labels of the same charts with the legend above, below and absent.
  const TOP_BOTTOM_NONE: Record<string, string[]> = {
    'bar|320|3': ['Northern re…', 'Northern re…', 'Northern re…'],
    'bar|320|6': ['Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…'],
    'bar|320|13': ['Northe…', 'Northe…', 'Northe…', 'Northe…', 'Nort…'],
    'bar|480|3': ['Northern region 1', 'Northern region 2', 'Northern region 3'],
    'bar|480|6': ['Northern…', 'Northern…', 'Northern…', 'Northern…', 'Northern…', 'Northern…'],
    'bar|480|13': ['Norther…', 'Norther…', 'Norther…', 'Norther…', 'Norther…', 'Norther…', 'Northe…'],
    'bar|640|3': ['Northern region 1', 'Northern region 2', 'Northern region 3'],
    'bar|640|6': ['Northern reg…', 'Northern reg…', 'Northern reg…', 'Northern reg…', 'Northern reg…', 'Northern reg…'],
    'bar|640|13': ['Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…'],
    'line|320|3': ['Northern…', 'Northern…', 'Northern…'],
    'line|320|6': ['Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…'],
    'line|320|13': ['Northe…', 'Northe…', 'Northe…', 'Northe…', 'Northe…'],
    'line|480|3': ['Northern region 1', 'Northern region 2', 'Northern region 3'],
    'line|480|6': ['Norther…', 'Norther…', 'Norther…', 'Norther…', 'Norther…', 'Norther…'],
    'line|480|13': ['Norther…', 'Norther…', 'Norther…', 'Norther…', 'Norther…', 'Norther…', 'Norther…'],
    'line|640|3': ['Northern region 1', 'Northern region 2', 'Northern region 3'],
    'line|640|6': ['Northern re…', 'Northern re…', 'Northern re…', 'Northern re…', 'Northern re…', 'Northern re…'],
    'line|640|13': ['Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…'],
  };

  const topBottomNoneCases = (['bar', 'line'] as const).flatMap((kind) => WIDTHS.flatMap((width) => COUNTS.map((count) => [kind, width, count] as const)));

  it.each(topBottomNoneCases)('keeps the labels of a %s chart unchanged at %i px with %i labels for a legend top, bottom and none', (kind, width, count) => {
    const expected = TOP_BOTTOM_NONE[`${kind}|${width}|${count}`];
    for (const legend of ['top', 'bottom', 'none'] as const) {
      const { chartWidth, ticks } = drawChart(kind, count, legend, width);
      expect(chartWidth).toBe(width);
      expect(ticks.map((tick) => tick.shown), `legend ${legend} of ${kind} at ${width} px with ${count} labels`).toEqual(expected);
    }
  });

  it.each(['left', 'right', 'top', 'bottom', 'none'] as const)('draws no overlapping labels on a horizontal chart with a legend on the %s', (legend) => {
    const box = { width: 640, height: 320, legendWidth: legend === 'left' || legend === 'right' ? 170 : 640, legendHeight: legend === 'top' || legend === 'bottom' ? 40 : 0 };
    const restore = stubBoxes(box);
    try {
      const { container, unmount } = render(
        <CartesianChart
          payload={{
            render: { orientation: 'horizontal', legend_position: legend, series: [{ name: 'Runs', type: 'bar' }] },
            data: payloadOf('bar', 18, legend).data,
          }}
          label="Runs"
        />,
      );
      const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({
        y: Number(tick.getAttribute('y')),
        shown: tick.textContent ?? '',
      }));
      unmount();
      expect(ticks.length).toBeGreaterThan(0);
      const sorted = [...ticks].sort((a, b) => a.y - b.y);
      for (let index = 1; index < sorted.length; index += 1) {
        expect(sorted[index].y - sorted[index - 1].y, `should not overlap: ${sorted[index - 1].shown} ${sorted[index].shown}`).toBeGreaterThanOrEqual(TICK_TEXT_HEIGHT);
      }
    } finally {
      restore();
    }
  });

  // The chart variants the comparisons cover: the axes each sets and whether its second series stands on a secondary axis.
  const VARIANTS = {
    plain: { axes: {}, secondary: false },
    titles: { axes: { y_axis: { label: 'Count' }, x_axis: { label: 'Region' } }, secondary: false },
    secondary: { axes: {}, secondary: true },
    'secondary titles': { axes: { y_axis: { label: 'Count' }, y_axis_secondary: { label: 'Share' } }, secondary: true },
    'turned 45': { axes: { x_axis: { tick_angle: -45 } }, secondary: false },
    auto: { axes: { x_axis: { tick_labels: 'every', tick_angle: 'auto' } }, secondary: false },
  } as const;
  type Variant = keyof typeof VARIANTS;
  const variantOf = (variant: Variant, type: 'bar' | 'line', count: number, legend: LegendAt, orientation?: 'horizontal'): { render: CartesianRender; data: CartesianData } => {
    const points = LABELS(count).map((x, index) => ({ x, y: index + 1 }));
    const { axes, secondary } = VARIANTS[variant];
    return {
      render: {
        ...axes,
        ...(orientation ? { orientation } : {}),
        legend_position: legend,
        series: [{ name: 'Runs', type }, { name: 'Trend', type: orientation ? 'bar' : 'line', ...(secondary ? { y_axis: 'secondary' } : {}) }],
      },
      data: { series: [{ name: 'Runs', points }, { name: 'Trend', points }] },
    };
  };
  // Each drawn label by its place, less `shift` px of a legend before it, its text and its full name.
  const drawnLabels = (chart: { render: CartesianRender; data: CartesianData }, width: number, height: number, legendWidth: number, legendHeight: number, axis: 'x' | 'y' = 'x', shift = 0) => {
    const restore = stubBoxes({ width, height, legendWidth, legendHeight });
    try {
      const { container, unmount } = render(<CartesianChart payload={chart} label="Runs" />);
      const labels = [...container.querySelectorAll(`.recharts-${axis}Axis-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => {
        const shown = tick.textContent ?? '';
        return { at: Math.round(Number(tick.getAttribute(axis)) - shift), shown, full: tick.parentElement?.querySelector('title')?.textContent ?? shown };
      });
      unmount();
      return labels;
    } finally {
      restore();
    }
  };

  const UPRIGHT_VARIANTS = ['plain', 'titles', 'secondary', 'secondary titles'] as const;
  const uprightComparisons = UPRIGHT_VARIANTS.flatMap((variant) => (['bar', 'line'] as const).flatMap((type) => SIDES.flatMap((legend) => [6, 13].map((count) => [variant, type, legend, count] as const))));
  it.each(uprightComparisons)('draws the same labels of a %s %s chart with a legend on the %s (%i labels) as the same chart 170 px narrower with no legend', (variant, type, legend, count) => {
    const expected = drawnLabels(variantOf(variant, type, count, 'none'), 470, 320, 0, 0);
    expect(expected.length).toBeGreaterThan(0);
    expect(drawnLabels(variantOf(variant, type, count, legend), 640, 320, 170, 40, 'x', legend === 'left' ? 170 : 0)).toEqual(expected);
  });

  const horizontalComparisons = UPRIGHT_VARIANTS.flatMap((variant) => (['top', 'bottom'] as const).flatMap((legend) => [14, 18, 24, 30].map((count) => [variant, legend, count] as const)));
  it.each(horizontalComparisons)('draws the same labels of a horizontal chart (%s, legend %s, %i categories) with a legend 40 px high as the same chart 40 px shorter with no legend', (variant, legend, count) => {
    const expected = drawnLabels(variantOf(variant, 'bar', count, 'none', 'horizontal'), 640, 280, 0, 0, 'y');
    expect(expected.length).toBeGreaterThan(0);
    expect(drawnLabels(variantOf(variant, 'bar', count, legend, 'horizontal'), 640, 320, 640, 40, 'y', legend === 'top' ? 40 : 0)).toEqual(expected);
  });

  const TURNED_VARIANTS = ['turned 45', 'auto'] as const;
  const turnedComparisons = TURNED_VARIANTS.flatMap((variant) => (['bar', 'line'] as const).flatMap((type) => SIDES.flatMap((legend) => [22, 28, 36].map((count) => [variant, type, legend, count] as const))));
  it.each(turnedComparisons)('draws the same labels of a %s %s chart with a legend on the %s (%i labels) as the same chart 170 px narrower with no legend', (variant, type, legend, count) => {
    const expected = drawnLabels(variantOf(variant, type, count, 'none'), 470, 320, 0, 0);
    expect(expected.length).toBeGreaterThan(0);
    expect(drawnLabels(variantOf(variant, type, count, legend), 640, 320, 170, 40, 'x', legend === 'left' ? 170 : 0)).toEqual(expected);
  });

  const valueLabelTexts = (legend: LegendAt, width: number, count: number, legendWidth: number) => {
    const restore = stubBoxes({ width, height: 320, legendWidth, legendHeight: legend === 'none' ? 0 : 40 });
    try {
      const points = LABELS(count).map((x, index) => ({ x, y: 100000 + index }));
      const { container, unmount } = render(
        <CartesianChart payload={{ render: { legend_position: legend, value_labels: 'auto', series: [{ name: 'Runs', type: 'bar' }] }, data: { series: [{ name: 'Runs', points }] } }} label="Runs" />,
      );
      const texts = [...container.querySelectorAll('.recharts-label-list text')].map((node) => node.textContent ?? '');
      unmount();
      return texts;
    } finally {
      restore();
    }
  };
  const valueLabelCases = SIDES.flatMap((legend) => [14, 18, 24, 30].map((count) => [legend, count] as const));
  it.each(valueLabelCases)('writes the same value labels of a bar chart with a legend on the %s (%i bars) as the same chart 170 px narrower with no legend', (legend, count) => {
    const expected = valueLabelTexts('none', 470, count, 0);
    expect(expected.length).toBeGreaterThan(0);
    expect(valueLabelTexts(legend, 640, count, 170)).toEqual(expected);
  });

  it('keeps the labels of a bar chart whose labels are all of one length at the same places', () => {
    const names = Array.from({ length: 8 }, (_, index) => `team-${String(index + 1).padStart(2, '0')}-identifier`);
    const { container, unmount } = render(
      <CartesianChart payload={{ render: { x_axis: { tick_angle: -45 }, legend_position: 'none', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} label="Runs" />,
    );
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({ x: Number(tick.getAttribute('x')), shown: tick.textContent ?? '' }));
    unmount();
    expect(ticks).toEqual([
      { x: 86.375, shown: 'team-01-identifier' },
      { x: 159.125, shown: 'team-02-identifier' },
      { x: 231.875, shown: 'team-03-identifier' },
      { x: 304.625, shown: 'team-04-identifier' },
      { x: 377.375, shown: 'team-05-identifier' },
      { x: 450.125, shown: 'team-06-identifier' },
      { x: 522.875, shown: 'team-07-identifier' },
      { x: 595.625, shown: 'team-08-identifier' },
    ]);
  });

  it('settles without a render loop and follows the box width and a narrower legend', () => {
    const observers = new Set<{ callback: ResizeObserverCallback; targets: Set<Element> }>();
    const box = { width: 640, height: 320 };
    const legend = { width: 170, height: 40 };
    class DynamicObserver {
      private readonly entry: { callback: ResizeObserverCallback; targets: Set<Element> };
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: new Set() };
        observers.add(this.entry);
      }
      observe(target: Element) {
        this.entry.targets.add(target);
        const rect = { width: box.width, height: box.height, top: 0, left: 0, right: box.width, bottom: box.height, x: 0, y: 0 };
        this.entry.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve(target: Element) {
        this.entry.targets.delete(target);
      }
      disconnect() {
        observers.delete(this.entry);
      }
    }
    vi.stubGlobal('ResizeObserver', DynamicObserver);
    const real = Element.prototype.getBoundingClientRect;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('recharts-legend-wrapper')) {
        return { width: legend.width, height: legend.height, x: 0, y: 0, top: 0, left: 0, right: legend.width, bottom: legend.height, toJSON: () => ({}) };
      }
      if (this.id === 'recharts_measurement_span') {
        const width = PAGE_FONT * letterWidth(this.textContent ?? '');
        return { width, height: TICK_TEXT_HEIGHT, x: 0, y: 0, top: 0, left: 0, right: width, bottom: TICK_TEXT_HEIGHT, toJSON: () => ({}) };
      }
      return real.call(this);
    });
    const context = document.createElement('canvas').getContext('2d')!;
    const canvasSpy = vi.spyOn(context, 'measureText').mockImplementation((text: string) => ({ width: letterWidth(text) }) as TextMetrics);
    const resizeAll = () =>
      act(() => {
        for (const { callback, targets } of observers)
          for (const target of targets) {
            const rect = { width: box.width, height: box.height, top: 0, left: 0, right: box.width, bottom: box.height, x: 0, y: 0 };
            callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], {} as ResizeObserver);
          }
      });
    let commits = 0;
    const bump = () => {
      commits += 1;
    };
    const mounted = (payload: { render: CartesianRender; data: CartesianData }) => (
      <Profiler id="chart" onRender={bump}>
        <CartesianChart payload={payload} label="Runs" />
      </Profiler>
    );
    const payloadTwo = payloadOf('combined', 6, 'left');
    const payloadOne: { render: CartesianRender; data: CartesianData } = {
      render: { legend_position: 'left', series: [{ name: 'Runs', type: 'bar' }] },
      data: { series: [{ name: 'Runs', points: LABELS(6).map((x, index) => ({ x, y: index + 1 })) }] },
    };
    const texts = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');
    let settledAt = 0;
    const settled = () => {
      expect(commits - settledAt, 'one change of the layout settles within a few commits').toBeLessThanOrEqual(10);
      settledAt = commits;
      act(() => {});
      expect(commits, 'no commit follows a settled layout').toBe(settledAt);
    };
    try {
      const chart = render(mounted(payloadTwo));
      settled();
      resizeAll();
      settled();
      box.width = 480;
      resizeAll();
      settled();
      expect(texts(chart.container), 'the labels follow the narrower box').toEqual(['Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…', 'Nort…']);
      legend.width = 90;
      chart.rerender(mounted(payloadOne));
      settled();
      expect(texts(chart.container), 'the labels follow a narrower legend').toEqual(['Northe…', 'Northe…', 'Northe…', 'Northe…', 'Northe…', 'Northe…']);
    } finally {
      canvasSpy.mockRestore();
      rectSpy.mockRestore();
      vi.unstubAllGlobals();
      observers.clear();
    }
  });
});

describe('cartesian_chart every turned label keeps inside the chart', () => {
  const namesOf = (count: number) => Array.from({ length: count }, (_, index) => (index === 0 ? 'A' : `Northern region of the whole country ${index}`));

  const draw = (kind: 'bar' | 'line', count: number, width: number, tickAngle: -45 | 'auto', legend: 'none' | 'left') => {
    const restore = stubBoxes({ width, height: 480, legendWidth: legend === 'left' ? 170 : 0, legendHeight: legend === 'left' ? 40 : 0 });
    try {
      const { container, unmount } = render(
        <CartesianChart
          payload={{
            render: { x_axis: { tick_angle: tickAngle }, legend_position: legend, series: [{ name: 'Runs', type: kind }] },
            data: dataOf(namesOf(count)),
          }}
          label="Runs"
        />,
      );
      const chartWidth = Number(container.querySelector('svg.recharts-surface')?.getAttribute('width'));
      const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({
        x: Number(tick.getAttribute('x')),
        shown: tick.textContent ?? '',
        angle: Number(/rotate\((-?\d+)/.exec(tick.getAttribute('transform') ?? '')?.[1] ?? '0'),
      }));
      unmount();
      return { chartWidth, ticks };
    } finally {
      restore();
    }
  };

  const CASES = (['line', 'bar'] as const).flatMap((kind) =>
    [6, 13, 30].flatMap((count) => [320, 640].flatMap((width) => ([-45, 'auto'] as const).flatMap((tickAngle) => (['none', 'left'] as const).map((legend) => [kind, count, width, tickAngle, legend] as const)))),
  );
  it.each(CASES)('keeps every label of a %s chart with %i categories at %i px, tick angle %s and %s legend inside the area', (kind, count, width, tickAngle, legend) => {
    const { chartWidth, ticks } = draw(kind, count, width, tickAngle, legend);
    expect(chartWidth).toBe(width);
    expect(ticks[0]?.shown).toBe('A');
    for (const tick of ticks.slice(1)) expect(tick.shown).toMatch(/^Nor/);
    const left = legend === 'left' ? 170 : 0;
    for (const tick of ticks) {
      const angle = (Math.abs(tick.angle) * Math.PI) / 180;
      const labelLeft =
        tick.angle === 0 ? tick.x - letterWidth(tick.shown) / 2 : tick.x - letterWidth(tick.shown) * Math.cos(angle) - TICK_TEXT_ASCENT * Math.sin(angle);
      expect(labelLeft, `should not start left of the area: ${tick.shown}`).toBeGreaterThanOrEqual(left - 1);
    }
  });
});
