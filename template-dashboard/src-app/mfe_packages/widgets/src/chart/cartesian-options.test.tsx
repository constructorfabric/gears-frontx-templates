import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CartesianData, CartesianRender, CartesianSeriesOption } from '../types';
import { DEFAULT_WIDGET_TEXTS } from '../states';
import { CartesianChart, checkCartesian } from './CartesianChart';
import { LABEL_CHAR_WIDTH, VALUE_LABEL_HEIGHT, VALUE_LABEL_OFFSET, pointLabelBox, valueLabelBox } from './labelBox';
import { seriesColor } from './legend';

/*
 * The cartesian chart's orientation, percent stack, extreme marks, reference lines, bubble sizes and point labels.
 * The tests' charts are 640 by 320 pixels (src-app/test-setup.ts).
 */

const TEAMS: CartesianData = {
  series: [
    { name: 'Open', points: [{ x: 'Web', y: 12 }, { x: 'Data', y: 30 }, { x: 'Infra', y: 6 }] },
    { name: 'Closed', points: [{ x: 'Web', y: 4 }, { x: 'Data', y: 10 }, { x: 'Infra', y: 0 }] },
  ],
};

const alternative = (name: string) => within(screen.getByRole('figure', { name })).getByRole('table', { hidden: true });
/** The plot box: the clip rectangle Recharts draws the series in. */
const plotOf = (container: HTMLElement) => {
  const rect = container.querySelector('clipPath rect')!;
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => Number(rect.getAttribute(name)));
  return { left: x, top: y, right: x + width, bottom: y + height };
};
/** A bar's box from its path: Recharts draws a plain bar as "M x,y h w v h h -w Z". */
const boxOf = (path: Element) => {
  const numbers = (path.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
  const xs = numbers.filter((_, index) => index % 2 === 0);
  const ys = numbers.filter((_, index) => index % 2 === 1);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
};
const bars = (container: HTMLElement) =>
  [...container.querySelectorAll('.recharts-bar')].map((bar) => [...bar.querySelectorAll('.recharts-rectangle')].map((rect) => ({ ...rectOf(rect) })));
const rectOf = (rect: Element) => {
  const attribute = (name: string) => Number(rect.getAttribute(name));
  if (rect.hasAttribute('width')) return { x: attribute('x'), y: attribute('y'), width: attribute('width'), height: attribute('height') };
  const box = boxOf(rect);
  return { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top };
};
const failsWith = (payload: { render: CartesianRender; data: CartesianData }, problem: string) => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<CartesianChart payload={payload} />);
  expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
  expect(errors.mock.calls.map((call) => String(call[0]))).toEqual([expect.stringContaining(problem)]);
  errors.mockRestore();
};

describe('cartesian_chart orientation', () => {
  afterEach(() => vi.restoreAllMocks());

  it('draws horizontal bars: the categories down the vertical axis, the values along the horizontal one', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Open', type: 'bar' }] }, data: { series: [TEAMS.series[0]] } }} />);
    expect([...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent)).toEqual(['Web', 'Data', 'Infra']);
    // The x axis carries the numbers.
    expect([...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].every((tick) => /^\d+$/.test(tick.textContent ?? ''))).toBe(true);
    const [open] = bars(container);
    // Each bar starts at the same left edge, its length follows its value, and the bars stand one under the other.
    expect(new Set(open.map((bar) => Math.round(bar.x))).size).toBe(1);
    expect(open[1].width).toBeGreaterThan(open[0].width);
    expect(open[0].width).toBeGreaterThan(open[2].width);
    expect(open[0].width / open[1].width).toBeCloseTo(12 / 30, 1);
    expect(open[0].y).toBeLessThan(open[1].y);
    expect(open[1].y).toBeLessThan(open[2].y);
  });

  it('draws every series type horizontally, down the categories', () => {
    const data: CartesianData = { series: ['a', 'b', 'c'].map((name, index) => ({ name, points: [{ x: 'Web', y: 2 + index }, { x: 'Data', y: 5 + index }] })) };
    const { container } = render(
      <CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'a', type: 'line' }, { name: 'b', type: 'area' }, { name: 'c', type: 'scatter' }] }, data }} />,
    );
    // The line runs from the first category down to the second: its y grows, as its x moves to the larger value.
    const line = (container.querySelector('.recharts-line-curve')?.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(line[3]).toBeGreaterThan(line[1]);
    expect(line[2]).toBeGreaterThan(line[0]);
    expect(container.querySelector('.recharts-area-curve')).not.toBeNull();
    const points = [...container.querySelectorAll('.recharts-scatter-symbol')].map((symbol) => symbol.querySelector('path')?.getAttribute('transform'));
    expect(points).toHaveLength(2);
    const [first, second] = points.map((transform) => (transform ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number));
    expect(second[1]).toBeGreaterThan(first[1]);
    expect(second[0]).toBeGreaterThan(first[0]);
  });

  it.each([
    // Real plot height 320 - 30 - 46 - 8 = 236: 14 bars are 13.5px thick, 13 bars 14.5px; a guess of two 30px axes would make them 14.4px and 15.5px.
    ['on the secondary axis', 14, { y_axis_secondary: { label: 'Rate' } }],
    // Real plot height 236 again: 13 bars are 14.5px thick.
    ['on the primary axis', 13, { y_axis: { label: 'Open' } }],
  ] as const)('sizes the bars by each value axis with its own title, with a title only %s', (_name, count, axes) => {
    const categories = Array.from({ length: count }, (_, index) => `c${index}`);
    const data: CartesianData = {
      series: [
        { name: 'Open', points: categories.map((x, index) => ({ x, y: 10 + index })) },
        { name: 'Rate', points: categories.map((x) => ({ x, y: 0.5 })) },
      ],
    };
    const { container } = render(
      <CartesianChart payload={{ render: { ...axes, orientation: 'horizontal', value_labels: 'auto', legend_position: 'none', series: [{ name: 'Open', type: 'bar' }, { name: 'Rate', type: 'line', y_axis: 'secondary' }] }, data }} />,
    );
    const thickness = bars(container)[0][0].height;
    // The bars take 80% of the plot the real axes leave, the title of one axis included.
    expect(thickness).toBeCloseTo(236 * 0.8 / count, 0);
  });

  it('fails its own check for a horizontal chart whose x axis is not a category axis', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 1, y: 2 }] }] };
    expect(checkCartesian({ orientation: 'horizontal', x_axis: { type: 'value' } }, data)).toBe('cartesian_chart: orientation horizontal needs a category x axis, and the x axis is value');
    expect(checkCartesian({ orientation: 'horizontal', x_axis: { type: 'time' } }, { series: [{ name: 'a', points: [{ x: '2026-11-09T10:00:00Z', y: 2 }] }] })).toContain('the x axis is time');
    expect(checkCartesian({ orientation: 'horizontal' }, TEAMS)).toBeNull();
    expect(checkCartesian({ orientation: 'vertical', x_axis: { type: 'value' } }, data)).toBeNull();
    failsWith({ render: { orientation: 'horizontal', x_axis: { type: 'value' } }, data }, 'orientation horizontal needs a category x axis');
  });
});

describe('cartesian_chart percent stack', () => {
  afterEach(() => vi.restoreAllMocks());

  const STACKED: CartesianRender = { stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'bar', stack_group: 'all' }] };

  it('draws each stack as shares that fill the plot to 100% at every x, with percents on the axis', () => {
    const { container } = render(<CartesianChart payload={{ render: STACKED, data: TEAMS }} />);
    const [open, closed] = bars(container);
    const plot = plotOf(container);
    // Every category's two segments together reach from the bottom of the plot to its top.
    for (const at of [0, 1, 2]) {
      const segments = [open[at], closed[at]].filter((bar) => bar !== undefined && bar.height > 0);
      const top = Math.min(...segments.map((bar) => bar.y));
      const bottom = Math.max(...segments.map((bar) => bar.y + bar.height));
      expect(top).toBeCloseTo(plot.top, 0);
      expect(bottom).toBeCloseTo(plot.bottom, 0);
    }
    // Web: 12 of 16 open, 75%.
    expect(open[0].height / (plot.bottom - plot.top)).toBeCloseTo(0.75, 2);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    expect(ticks[0]).toBe('0%');
    expect(ticks.at(-1)).toBe('100%');
  });

  it('draws 0% for every member at an x whose group sums to 0, and shows the values and 0% in the tooltip', async () => {
    const data: CartesianData = {
      series: [
        { name: 'Open', points: [{ x: 'Web', y: 3 }, { x: 'Data', y: 0 }] },
        { name: 'Closed', points: [{ x: 'Web', y: 1 }, { x: 'Data', y: 0 }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: STACKED, data }} />);
    const [open, closed] = bars(container);
    expect([open[1]?.height ?? 0, closed[1]?.height ?? 0]).toEqual([0, 0]);
    // The plot is about 580px wide: Data, the second category, is at about 480px.
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 480, clientY: 100, pageX: 480, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('DataOpen0 (0%)Closed0 (0%)'));
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 200, clientY: 100, pageX: 200, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('WebOpen3 (75%)Closed1 (25%)'));
  });

  it('shows the exact share of ordinary values in the tooltip: 1 of 80 is 1.25%, rounded to 1.3%', async () => {
    const data: CartesianData = { series: [{ name: 'Open', points: [{ x: 'Web', y: 1 }] }, { name: 'Closed', points: [{ x: 'Web', y: 79 }] }] };
    const { container } = render(<CartesianChart payload={{ render: STACKED, data }} />);
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 300, clientY: 100, pageX: 300, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('WebOpen1 (1.3%)Closed79 (98.8%)'));
  });

  it('stacks lines as shares too, the top line at 100%', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 1 }, { x: 'Tue', y: 3 }] }, { name: 'b', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 1 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { stack_mode: 'percent', series: [{ name: 'a', type: 'line', stack_group: 'g' }, { name: 'b', type: 'line', stack_group: 'g' }] }, data }} />);
    const top = (container.querySelectorAll('.recharts-line-curve')[1]?.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    // Both points of the upper line stand on the plot's top edge.
    expect(top[1]).toBeCloseTo(plotOf(container).top, 0);
    expect(top[3]).toBeCloseTo(plotOf(container).top, 0);
  });

  it('fails its own check for a negative value in a percent stack', () => {
    const data: CartesianData = { series: [TEAMS.series[0], { name: 'Closed', points: [{ x: 'Web', y: 4 }, { x: 'Data', y: -1 }] }] };
    expect(checkCartesian(STACKED, data)).toBe('cartesian_chart: series 1 point 1 is negative, and a percent stack takes no negative value');
    // In an absolute stack a negative value draws below the axis as before.
    expect(checkCartesian({ ...STACKED, stack_mode: 'absolute' }, data)).toBeNull();
    failsWith({ render: STACKED, data }, 'series 1 point 1 is negative');
  });

  it('fails its own check for a series without a stack group on a percent stacked axis', () => {
    const render: CartesianRender = { stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'line' }] };
    expect(checkCartesian(render, TEAMS)).toBe('cartesian_chart: series 1 is on a percent stacked axis without a stack group');
    // On the other axis it keeps its own values.
    expect(checkCartesian({ ...render, series: [render.series![0], { name: 'Closed', type: 'line', y_axis: 'secondary' }] }, TEAMS)).toBeNull();
  });
});

describe('cartesian_chart extreme marks', () => {
  afterEach(() => vi.restoreAllMocks());

  // Mon and Thu tie for the highest value, Tue and Fri for the lowest; Wed is null.
  const WEEK: CartesianData = { series: [{ name: 'Load', points: [{ x: 'Mon', y: 9 }, { x: 'Tue', y: 2 }, { x: 'Wed', y: null }, { x: 'Thu', y: 9 }, { x: 'Fri', y: 2 }] }] };
  const marks = (container: HTMLElement) =>
    [...container.querySelectorAll('[data-extreme-mark]')].map((mark) => [mark.getAttribute('data-extreme-mark'), mark.querySelector('text')?.textContent, Math.round(Number(mark.querySelector('circle')?.getAttribute('cx')))]);
  const xOf = (container: HTMLElement, category: string) => {
    const tick = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].find((text) => text.textContent === category)!;
    return Math.round(Number(tick.getAttribute('x')));
  };

  it.each([
    ['min', ['min']],
    ['max', ['max']],
    ['both', ['max', 'min']],
  ] as const)('marks the %s of a line on the first such point in axis order, with the value', (asked, kinds) => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'line', mark_extremes: asked }] }, data: WEEK }} />);
    const expected = kinds.map((kind) => (kind === 'max' ? ['max', '9', xOf(container, 'Mon')] : ['min', '2', xOf(container, 'Tue')]));
    expect(marks(container).sort()).toEqual(expected.sort());
  });

  it('marks the extremes of an area, the highest label above its point and the lowest below', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'area', mark_extremes: 'both' }] }, data: WEEK }} />);
    const at = (kind: string) => {
      const mark = container.querySelector(`[data-extreme-mark="${kind}"]`)!;
      return { dot: Number(mark.querySelector('circle')!.getAttribute('cy')), text: Number(mark.querySelector('text')!.getAttribute('y')) };
    };
    expect(at('max').text).toBeLessThan(at('max').dot);
    expect(at('min').text).toBeGreaterThan(at('min').dot);
  });

  it('moves the highest label under its point when above it would leave the plot', () => {
    // 0 to 100 gives a domain of exactly 0 to 100: the highest point stands on the plot's top edge.
    const data: CartesianData = { series: [{ name: 'Load', points: [{ x: 'Mon', y: 0 }, { x: 'Tue', y: 100 }, { x: 'Wed', y: 40 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'line', mark_extremes: 'both' }] }, data }} />);
    const mark = (kind: string) => {
      const group = container.querySelector(`[data-extreme-mark="${kind}"]`)!;
      return { dot: Number(group.querySelector('circle')!.getAttribute('cy')), text: Number(group.querySelector('text')!.getAttribute('y')) };
    };
    const plot = plotOf(container);
    expect(mark('max').dot).toBeCloseTo(plot.top, 0);
    // Below the point, inside the plot; the lowest, on the bottom edge, goes above its point the same way.
    expect(mark('max').text).toBeGreaterThan(mark('max').dot);
    expect(mark('min').dot).toBeCloseTo(plot.bottom, 0);
    expect(mark('min').text).toBeLessThan(mark('min').dot);
  });

  it('writes the extreme labels beside their points on a horizontal chart: the highest right of it, the lowest left of it', () => {
    // The highest, 45, stands well inside a 0 to 60 axis, so its label has room on its own side.
    const data: CartesianData = { series: [{ name: 'Load', points: [{ x: 'Web', y: 20 }, { x: 'Data', y: 45 }, { x: 'Infra', y: 35 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Load', type: 'line', mark_extremes: 'both' }] }, data }} />);
    const mark = (kind: string) => {
      const group = container.querySelector(`[data-extreme-mark="${kind}"]`)!;
      const text = group.querySelector('text')!;
      return { cx: Number(group.querySelector('circle')!.getAttribute('cx')), cy: Number(group.querySelector('circle')!.getAttribute('cy')), x: Number(text.getAttribute('x')), y: Number(text.getAttribute('y')), anchor: text.getAttribute('text-anchor') };
    };
    expect(mark('max')).toMatchObject({ anchor: 'start' });
    expect(mark('max').x).toBeGreaterThan(mark('max').cx);
    expect(mark('min')).toMatchObject({ anchor: 'end' });
    expect(mark('min').x).toBeLessThan(mark('min').cx);
    // Level with the point, not above or below it.
    expect(Math.abs(mark('max').y - mark('max').cy)).toBeLessThanOrEqual(4);
  });

  it('draws no mark for a series of nulls', () => {
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'line', mark_extremes: 'both' }, { name: 'Empty', type: 'line', mark_extremes: 'both' }] }, data: { series: [...WEEK.series, { name: 'Empty', points: [{ x: 'Mon', y: null }] }] } }} />,
    );
    expect(container.querySelectorAll('[data-extreme-mark]')).toHaveLength(2);
  });

  it('fails its own check for mark_extremes on a bar or scatter series', () => {
    // Delivered JSON can leave out a type the TypeScript option requires.
    const UNTYPED = { name: 'Load', mark_extremes: 'max' } as CartesianSeriesOption;
    expect(checkCartesian({ series: [{ name: 'Load', type: 'bar', mark_extremes: 'max' }] }, WEEK)).toBe('cartesian_chart: series option 0 is a bar, and mark_extremes applies to a line or area');
    expect(checkCartesian({ series: [{ name: 'Load', type: 'scatter', mark_extremes: 'min' }] }, WEEK)).toContain('series option 0 is a scatter');
    // An option without a type draws as bars, and the reason says so.
    expect(checkCartesian({ series: [UNTYPED] }, WEEK)).toBe('cartesian_chart: series option 0 is a bar, and mark_extremes applies to a line or area');
    failsWith({ render: { series: [UNTYPED] }, data: WEEK }, 'series option 0 is a bar, and mark_extremes');
    cleanup();
    failsWith({ render: { series: [{ name: 'Load', type: 'bar', mark_extremes: 'both' }] }, data: WEEK }, 'mark_extremes applies to a line or area');
  });
});

describe('cartesian_chart end label on a horizontal chart', () => {
  it('writes the series name right of its last point, level with it', () => {
    const data: CartesianData = { series: [{ name: 'Target', points: [{ x: 'Web', y: 20 }, { x: 'Data', y: 60 }, { x: 'Infra', y: 35 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Target', type: 'line', label: 'Goal' }] }, data }} />);
    const label = [...container.querySelectorAll('.lineLabel')].find((text) => text.textContent === 'Goal')!;
    // The line's last point is its lowest category, Infra: the last pair of numbers of its path.
    const path = (container.querySelector('.recharts-line-curve')?.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    const [x, y] = path.slice(-2);
    expect(label.getAttribute('text-anchor')).toBe('start');
    expect(Number(label.getAttribute('x'))).toBeGreaterThan(x);
    expect(Math.abs(Number(label.getAttribute('y')) - y)).toBeLessThanOrEqual(4);
  });
});

describe('cartesian_chart reference lines', () => {
  afterEach(() => vi.restoreAllMocks());

  const lineOf = (container: HTMLElement, index = 0) => container.querySelectorAll('.recharts-reference-line')[index];

  it('extends the value axis to a line above the data, and draws it inside the plot', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Open', type: 'bar' }], reference_lines: [{ value: 50, label: 'Goal' }] }, data: { series: [TEAMS.series[0]] } }} />);
    const line = lineOf(container).querySelector('line')!;
    const y = Number(line.getAttribute('y1'));
    const plot = plotOf(container);
    // 50 is above the highest value, 30: without the extension Recharts would leave the line out.
    expect(y).toBeGreaterThanOrEqual(plot.top);
    expect(y).toBeLessThanOrEqual(plot.bottom);
    // It runs across the plot, in the muted tone, dashed by default, with its label at its end.
    expect(Number(line.getAttribute('x1'))).toBeCloseTo(plot.left, 0);
    expect(Number(line.getAttribute('x2'))).toBeCloseTo(plot.right, 0);
    expect(line.getAttribute('stroke')).toBe('var(--muted-foreground)');
    expect(line.getAttribute('stroke-dasharray')).toBe('4 4');
    // Recharts draws reference labels in a layer of their own.
    const label = [...container.querySelectorAll('.referenceLabel')].find((text) => text.textContent === 'Goal')!;
    expect(label).toBeDefined();
    expect(Number(label.getAttribute('x'))).toBeGreaterThan((plot.left + plot.right) / 2);
    // It stands above the line: its baseline at or over the line's y.
    expect(Number(label.getAttribute('y'))).toBeLessThanOrEqual(y);
  });

  it('draws a solid line, and an upright line at a category of the x axis', () => {
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Open', type: 'bar' }], reference_lines: [{ value: 10, line_style: 'solid' }, { axis: 'x', value: 'Data', label: 'Release' }] }, data: { series: [TEAMS.series[0]] } }} />,
    );
    expect(lineOf(container, 0).querySelector('line')!.hasAttribute('stroke-dasharray')).toBe(false);
    const upright = lineOf(container, 1).querySelector('line')!;
    expect(upright.getAttribute('x1')).toBe(upright.getAttribute('x2'));
    const label = container.querySelector('.referenceLabel')!;
    expect(label.textContent).toBe('Release');
    // The label of an upright line stands at its top, right of it.
    expect(Number(label.getAttribute('x'))).toBeGreaterThan(Number(upright.getAttribute('x1')));
    expect(Number(label.getAttribute('y'))).toBeLessThan((plotOf(container).top + plotOf(container).bottom) / 2);
  });

  it('draws a line on the secondary axis and on a horizontal chart', () => {
    const data: CartesianData = { series: [TEAMS.series[0], { name: 'Rate', points: [{ x: 'Web', y: 0.2 }, { x: 'Data', y: 0.4 }, { x: 'Infra', y: 0.1 }] }] };
    const { container, unmount } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Open', type: 'bar' }, { name: 'Rate', type: 'line', y_axis: 'secondary' }], reference_lines: [{ axis: 'y_secondary', value: 0.3 }] }, data }} />,
    );
    // The line stands where 0.3 is on the secondary axis, read from two of its ticks, far from 0.3 on the primary one.
    // The secondary axis is the one right of the plot: its ticks have the larger x.
    const tickX = (axis: Element) => Number(axis.querySelector('.recharts-cartesian-axis-tick-value')?.getAttribute('x'));
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels')].sort((a, b) => tickX(b) - tickX(a))[0].querySelectorAll('.recharts-cartesian-axis-tick-value');
    const [low, high] = [ticks[0], ticks[ticks.length - 1]].map((tick) => ({ value: Number(tick.textContent), y: Number(tick.getAttribute('y')) }));
    const expected = low.y + ((0.3 - low.value) / (high.value - low.value)) * (high.y - low.y);
    expect(Number(lineOf(container).querySelector('line')!.getAttribute('y1'))).toBeCloseTo(expected, 0);
    unmount();
    const { container: across } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Open', type: 'bar' }], reference_lines: [{ value: 40 }] }, data: { series: [TEAMS.series[0]] } }} />);
    // On a horizontal chart a value line stands upright, inside the plot, past the longest bar.
    const line = lineOf(across).querySelector('line')!;
    const plot = plotOf(across);
    expect(line.getAttribute('x1')).toBe(line.getAttribute('x2'));
    expect(Number(line.getAttribute('x1'))).toBeLessThanOrEqual(plot.right);
    expect(Number(line.getAttribute('x1'))).toBeGreaterThan(Math.max(...bars(across)[0].map((bar) => bar.x + bar.width)));
  });

  it('fails its own check for a line on the secondary axis when no series uses it', () => {
    expect(checkCartesian({ reference_lines: [{ axis: 'y_secondary', value: 1 }] }, TEAMS)).toBe('cartesian_chart: reference line 0 is on y_secondary, and no series uses the secondary axis');
    failsWith({ render: { reference_lines: [{ value: 1 }, { axis: 'y_secondary', value: 1 }] }, data: TEAMS }, 'reference line 1 is on y_secondary');
  });

  it('fails its own check for a category value on a y axis or on a value x axis', () => {
    expect(checkCartesian({ reference_lines: [{ value: 'Web' }] }, TEAMS)).toBe('cartesian_chart: reference line 0 has a category value, and its axis is not a category x axis');
    const values: CartesianData = { series: [{ name: 'a', points: [{ x: 1, y: 2 }] }] };
    expect(checkCartesian({ x_axis: { type: 'value' }, reference_lines: [{ axis: 'x', value: 'one' }] }, values)).toContain('reference line 0 has a category value');
    expect(checkCartesian({ x_axis: { type: 'value' }, reference_lines: [{ axis: 'x', value: 1 }] }, values)).toBeNull();
    failsWith({ render: { reference_lines: [{ value: 'Web' }] }, data: TEAMS }, 'reference line 0 has a category value');
  });

  // Three days of a time axis, as points of a line and of a scatter, and as scatter points alone.
  const DAYS: CartesianData = {
    series: [
      { name: 'Load', points: [{ x: '2026-11-01T00:00:00Z', y: 4 }, { x: '2026-11-02T00:00:00Z', y: 9 }, { x: '2026-11-03T00:00:00Z', y: 6 }] },
      { name: 'Peaks', points: [{ x: '2026-11-01T00:00:00Z', y: 5 }, { x: '2026-11-02T00:00:00Z', y: 8 }, { x: '2026-11-03T00:00:00Z', y: 7 }] },
    ],
  };
  const symbolX = (container: HTMLElement, index: number) => Number((container.querySelectorAll('.recharts-scatter-symbol path')[index].getAttribute('transform') ?? '').match(/-?\d+(\.\d+)?/)![0]);

  it.each([
    ['beside a line', [{ name: 'Load', type: 'line' }, { name: 'Peaks', type: 'scatter' }]],
    ['among scatter points alone', [{ name: 'Load', type: 'scatter' }, { name: 'Peaks', type: 'scatter' }]],
  ] as const)('draws an ISO date-time line on a time x axis where a point with that x stands, %s', (_name, series) => {
    const { container } = render(
      <CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [...series], reference_lines: [{ axis: 'x', value: '2026-11-02T00:00:00Z' }, { axis: 'x', value: Date.parse('2026-11-03T00:00:00Z') }] }, data: DAYS }} />,
    );
    const xs = [0, 1].map((index) => Number(lineOf(container, index).querySelector('line')!.getAttribute('x1')));
    const points = [...container.querySelectorAll('.recharts-scatter-symbol path')].length;
    // The scatter's second and third points: the 2nd and the 3rd of November.
    expect(xs[0]).toBeCloseTo(symbolX(container, points - 2), 0);
    expect(xs[1]).toBeCloseTo(symbolX(container, points - 1), 0);
  });

  it('fails its own check for a line on a time x axis that is no date-time, or past the times a date holds', () => {
    const time: CartesianRender = { x_axis: { type: 'time' }, series: [{ name: 'Load', type: 'line' }] };
    const reason = 'cartesian_chart: reference line 0 needs an ISO 8601 date-time, a YYYY-MM-DD date or epoch milliseconds on the time x axis';
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: 'next week' }] }, DAYS)).toBe(reason);
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: 1e20 }] }, DAYS)).toBe(reason);
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: '2026-11-02T00:00:00Z' }] }, DAYS)).toBeNull();
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: 8.64e15 }] }, DAYS)).toBeNull();
    failsWith({ render: { ...time, reference_lines: [{ axis: 'x', value: 'next week' }] }, data: DAYS }, 'reference line 0 needs an ISO 8601 date-time');
    cleanup();
    failsWith({ render: { ...time, reference_lines: [{ axis: 'x', value: 1e20 }] }, data: DAYS }, 'reference line 0 needs an ISO 8601 date-time');
  });

  it('takes a bare date on a time x axis as its UTC midnight, and fails a date the calendar does not have', () => {
    const time: CartesianRender = { x_axis: { type: 'time' }, series: [{ name: 'Load', type: 'line' }] };
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: '2026-11-02' }] }, DAYS)).toBeNull();
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: '2026-02-30' }] }, DAYS)).toBe(
      'cartesian_chart: reference line 0 needs an ISO 8601 date-time, a YYYY-MM-DD date or epoch milliseconds on the time x axis',
    );
    // The line on a bare date stands where the line on that date's UTC midnight stands.
    const lineX = (value: string) => {
      const { container, unmount } = render(<CartesianChart payload={{ render: { ...time, reference_lines: [{ axis: 'x', value }] }, data: DAYS }} label="Days" />);
      const x = Number(container.querySelector('.recharts-reference-line line')?.getAttribute('x1'));
      unmount();
      return x;
    };
    expect(lineX('2026-11-02')).toBeCloseTo(lineX('2026-11-02T00:00:00Z'), 3);
  });

  it.each([
    ['y', { y_axis: { type: 'log' as const } }],
    ['y_secondary', { y_axis_secondary: { type: 'log' as const } }],
  ] as const)('fails its own check for a line at or below zero on a log %s axis', (on, axes) => {
    const options: CartesianRender = { ...axes, series: [{ name: 'Open', type: 'bar' }, { name: 'Closed', type: 'line', y_axis: 'secondary' }] };
    const data: CartesianData = { series: [{ name: 'Open', points: [{ x: 'Web', y: 12 }] }, { name: 'Closed', points: [{ x: 'Web', y: 4 }] }] };
    const reason = 'cartesian_chart: reference line 0 needs a value above zero on its log axis';
    expect(checkCartesian({ ...options, reference_lines: [{ axis: on, value: 0 }] }, data)).toBe(reason);
    expect(checkCartesian({ ...options, reference_lines: [{ axis: on, value: -3 }] }, data)).toBe(reason);
    expect(checkCartesian({ ...options, reference_lines: [{ axis: on, value: 2 }] }, data)).toBeNull();
    failsWith({ render: { ...options, reference_lines: [{ axis: on, value: 0 }] }, data }, 'needs a value above zero on its log axis');
  });

  it('fails its own check for a line off a percent axis, a share from 0 to 1', () => {
    const options: CartesianRender = { stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'bar', stack_group: 'all' }] };
    const reason = 'cartesian_chart: reference line 0 is off its axis: on a percent axis a value is a share from 0 to 1';
    expect(checkCartesian({ ...options, reference_lines: [{ value: 50 }] }, TEAMS)).toBe(reason);
    expect(checkCartesian({ ...options, reference_lines: [{ value: 0.5 }] }, TEAMS)).toBeNull();
    // An axis with no stack group keeps its own values.
    expect(checkCartesian({ stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'line', y_axis: 'secondary' }], reference_lines: [{ axis: 'y_secondary', value: 50 }] }, TEAMS)).toBeNull();
    failsWith({ render: { ...options, reference_lines: [{ value: 50 }] }, data: TEAMS }, 'on a percent axis a value is a share from 0 to 1');
    vi.restoreAllMocks();
    const { container } = render(<CartesianChart payload={{ render: { ...options, reference_lines: [{ value: 0.5 }] }, data: TEAMS }} />);
    // A share of 0.5 stands halfway up the plot.
    const plot = plotOf(container);
    expect(Number(lineOf(container).querySelector('line')!.getAttribute('y1'))).toBeCloseTo((plot.top + plot.bottom) / 2, 0);
  });

  it('fails its own check for a number value on a category x axis', () => {
    expect(checkCartesian({ reference_lines: [{ axis: 'x', value: 2 }] }, TEAMS)).toBe('cartesian_chart: reference line 0 has a number value on a category x axis, which takes a category');
    expect(checkCartesian({ reference_lines: [{ axis: 'x', value: 'Web' }] }, TEAMS)).toBeNull();
    failsWith({ render: { reference_lines: [{ axis: 'x', value: 2 }] }, data: TEAMS }, 'number value on a category x axis');
  });
});

describe('cartesian_chart bubble sizes', () => {
  afterEach(() => vi.restoreAllMocks());

  const BUBBLES: CartesianData = {
    series: [{ name: 'Repos', points: [{ x: 1, y: 10, size: 400 }, { x: 2, y: 20, size: 100 }, { x: 3, y: 15, size: 25 }, { x: 4, y: 12, size: null }] }],
  };
  const RENDER: CartesianRender = { x_axis: { type: 'value' }, series: [{ name: 'Repos', type: 'scatter' }], size_label: 'Contributors', drill_down: true };
  /** A circle symbol's radius from its path, which Recharts starts at its leftmost point: "M-r,0A...". */
  const radii = (container: HTMLElement) => [...container.querySelectorAll('.recharts-scatter-symbol path')].map((path) => Math.abs(Number((path.getAttribute('d') ?? '').match(/^M(-?\d+(\.\d+)?)/)?.[1])));

  it('gives each point an area in proportion to its size, a missing size the smallest bubble', () => {
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: BUBBLES }} />);
    const [large, medium, small, none] = radii(container);
    expect(large).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(small);
    expect(small).toBeGreaterThanOrEqual(none);
    // Areas in proportion: 400 against 100 is four times the area, twice the radius.
    expect(large / medium).toBeCloseTo(2, 1);
    expect(large).toBeCloseTo(18, 0);
  });

  it('keeps every bubble, the ones at the edges of the data too, inside the plot', () => {
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: BUBBLES }} />);
    const plot = plotOf(container);
    const discs = [...container.querySelectorAll('.recharts-scatter-symbol path')].map((path) => {
      const [cx, cy] = (path.getAttribute('transform') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
      const r = Math.abs(Number((path.getAttribute('d') ?? '').match(/^M(-?\d+(\.\d+)?)/)?.[1]));
      return { left: cx - r, right: cx + r, top: cy - r, bottom: cy + r };
    });
    expect(discs).toHaveLength(4);
    for (const disc of discs) {
      expect(disc.left).toBeGreaterThanOrEqual(plot.left - 0.5);
      expect(disc.right).toBeLessThanOrEqual(plot.right + 0.5);
      expect(disc.top).toBeGreaterThanOrEqual(plot.top - 0.5);
      expect(disc.bottom).toBeLessThanOrEqual(plot.bottom + 0.5);
    }
  });

  it('names the size in the tooltip and the data view by size_label', async () => {
    const user = userEvent.setup();
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: BUBBLES }} label="Repos" />);
    fireEvent.mouseEnter(container.querySelectorAll('.recharts-scatter-symbol')[0]);
    fireEvent.mouseMove(container.querySelectorAll('.recharts-scatter-symbol')[0]);
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent).toContain('Contributors400'));
    expect(within(alternative('Repos')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Series', 'x', 'y', 'Contributors']);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Repos' });
    expect(await within(region).findByRole('columnheader', { name: /Contributors/ })).toBeTruthy();
  });

  it('sizes scatter points over categories, and lists the sizes in their own column', () => {
    const data: CartesianData = { series: [{ name: 'Repos', points: [{ x: 'Web', y: 10, size: 9 }, { x: 'Data', y: 20, size: 1 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Repos', type: 'scatter' }] }, data }} label="Over categories" />);
    const [large, small] = radii(container);
    expect(large / small).toBeCloseTo(3, 1);
    expect(within(alternative('Over categories')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['x', 'Repos', 'Repos: Size']);
  });

  it('takes the size name from the texts when the render gives no size_label', () => {
    const data: CartesianData = { series: [{ name: 'Repos', points: [{ x: 'Web', y: 10, size: 9 }] }] };
    const texts = { ...DEFAULT_WIDGET_TEXTS, columns: { ...DEFAULT_WIDGET_TEXTS.columns, size: 'Groesse' } };
    render(<CartesianChart payload={{ render: { series: [{ name: 'Repos', type: 'scatter' }] }, data }} label="Sized" texts={texts} />);
    expect(within(alternative('Sized')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['x', 'Repos', 'Repos: Groesse']);
  });

  it('sizes scatter points on a time axis next to a line, and lists their sizes', () => {
    const data: CartesianData = {
      series: [
        { name: 'Load', points: [{ x: '2026-11-01T00:00:00Z', y: 4 }, { x: '2026-11-02T00:00:00Z', y: 9 }, { x: '2026-11-03T00:00:00Z', y: 6 }] },
        { name: 'Repos', points: [{ x: '2026-11-01T00:00:00Z', y: 5, size: 100 }, { x: '2026-11-02T00:00:00Z', y: 8, size: 25 }, { x: '2026-11-03T00:00:00Z', y: 7, size: 400 }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'Load', type: 'line' }, { name: 'Repos', type: 'scatter' }] }, data }} label="Over time" />);
    const [medium, small, large] = radii(container);
    expect(large).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(small);
    expect(large / medium).toBeCloseTo(2, 1);
    const rows = within(alternative('Over time')).getAllByRole('row', { hidden: true }).slice(1);
    expect(rows.map((row) => [...row.querySelectorAll('td')].at(-1)?.textContent)).toEqual(['100', '25', '400']);
  });

  it('fails its own check for a size on a point of a series that is not a scatter', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Web', y: 1 }, { x: 'Data', y: 2, size: 3 }] }] };
    expect(checkCartesian({ series: [{ name: 'a', type: 'bar' }] }, data)).toBe('cartesian_chart: series 0 point 1 has a size, and only a scatter series takes one');
    // A series without an option draws as bars, so it takes no size either.
    expect(checkCartesian({}, data)).toContain('series 0 point 1 has a size');
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }] }, data)).toBeNull();
    expect(checkCartesian({}, { series: [{ name: 'a', points: [{ x: 'Web', y: 1, size: null }] }] })).toBeNull();
    failsWith({ render: { series: [{ name: 'a', type: 'line' }] }, data }, 'only a scatter series takes one');
  });
});

describe('cartesian_chart long form and series_default', () => {
  afterEach(() => vi.restoreAllMocks());

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu'];
  /** Eight rows of a CI API, `{day, outcome, count}`: two outcomes over four days, as a transform maps them to points. */
  const ROWS = DAYS.flatMap((day, index) => [
    { day, outcome: 'ok', count: 10 + index },
    { day, outcome: 'failed', count: 1 + index },
  ]);
  const POINTS = ROWS.map((row) => ({ x: row.day, y: row.count, series: row.outcome }));
  const legendItems = (container: HTMLElement) => [...container.querySelectorAll('.recharts-legend-wrapper [class*="legendItem"]')].map((item) => item.textContent);
  /** The colour of each series, in series order, from the chart's light-theme style. */
  const colours = (container: HTMLElement) => {
    const text = [...container.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n').split('[data-theme=')[0];
    return [...text.matchAll(/--color-s(\d+): ([^;]+);/g)].sort((a, b) => Number(a[1]) - Number(b[1])).map((match) => match[2]);
  };
  const ticks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);

  it('stacks eight rows of two outcomes over four days into four bars, with two legend entries', () => {
    const { container } = render(<CartesianChart payload={{ render: { series_default: { type: 'bar', stack_group: 'runs' }, legend_position: 'bottom' }, data: { points: POINTS } }} label="Runs" />);
    expect(ticks(container)).toEqual(DAYS);
    const [ok, failed] = bars(container);
    expect(bars(container)).toHaveLength(2);
    expect(ok).toHaveLength(4);
    expect(failed).toHaveLength(4);
    // One bar per day: the failed part sits on top of the ok part, in the same slot.
    for (const at of [0, 1, 2, 3]) {
      expect(failed[at].x).toBeCloseTo(ok[at].x, 5);
      expect(failed[at].width).toBeCloseTo(ok[at].width, 5);
      expect(failed[at].y + failed[at].height).toBeCloseTo(ok[at].y, 5);
    }
    expect(legendItems(container)).toEqual(['ok', 'failed']);
    expect(colours(container)).toEqual([seriesColor(0), seriesColor(1)]);
  });

  it('orders the series with an entry of their own first, in the order of those entries, then the others as they first appear', () => {
    const points = ['c', 'a', 'b', 'd', 'a', 'c'].map((series, index) => ({ x: `x${index % 2}`, y: index + 1, series }));
    const payload = {
      render: { series: [{ name: 'b', type: 'bar' as const, stack_group: 's' }, { name: 'missing', type: 'line' as const }, { name: 'a', type: 'bar' as const, stack_group: 's' }], series_default: { stack_group: 's' }, legend_position: 'bottom' as const },
      data: { points },
    };
    const { container } = render(<CartesianChart payload={payload} label="Order" />);
    // An entry naming no series of the data takes no place.
    expect(legendItems(container)).toEqual(['b', 'a', 'c', 'd']);
    expect(colours(container)).toEqual([0, 1, 2, 3].map((index) => seriesColor(index)));
    // Stack order follows: b at the bottom of the x0 stack, then a, then c.
    const [b, a, c] = bars(container);
    expect(a[0].y + a[0].height).toBeCloseTo(b[0].y, 5);
    expect(c[0].y + c[0].height).toBeCloseTo(a[0].y, 5);
  });

  it('keeps the points of a null series name as one unnamed series in its first-seen place, apart from a series named "null"', () => {
    const points = ['a', null, 'b', null, 'null', 'a'].map((series, index) => ({ x: `x${index % 2}`, y: index + 1, series }));
    const payload = { render: { series: [{ name: 'b', type: 'bar' as const }], series_default: { type: 'bar' as const }, legend_position: 'bottom' as const }, data: { points } };
    const { container } = render(<CartesianChart payload={payload} label="Unnamed" />);
    // b has an entry of its own and comes first; then a, the unnamed series and "null" as they first appear.
    expect(legendItems(container)).toEqual(['b', 'a', '', 'null']);
    expect(colours(container)).toEqual([0, 1, 2, 3].map((index) => seriesColor(index)));
  });

  it('keeps the series form in delivered order, whatever the order of the render entries', () => {
    const payload = {
      render: { series: [{ name: 'B', type: 'bar' as const }, { name: 'A', type: 'bar' as const }], legend_position: 'bottom' as const },
      data: { series: [{ name: 'A', points: [{ x: 'q', y: 1 }] }, { name: 'B', points: [{ x: 'q', y: 2 }] }] },
    };
    const { container } = render(<CartesianChart payload={payload} label="Delivered" />);
    expect(legendItems(container)).toEqual(['A', 'B']);
  });

  it('fails its own check for data with both series and points, or with neither', () => {
    expect(checkCartesian({}, { series: [], points: [] } as unknown as CartesianData)).toBe('cartesian_chart: the data has both series and points, and takes exactly one of them');
    expect(checkCartesian({}, {} as CartesianData)).toBe('cartesian_chart: the data has neither series nor points, and takes exactly one of them');
    failsWith({ render: {}, data: { series: [], points: POINTS } as unknown as CartesianData }, 'cartesian_chart: the data has both series and points');
  });

  it('names the point by its index in the long form when a check fails on it', () => {
    const points = [...POINTS.slice(0, 5), { x: 'Fri', y: 3, series: 'ok' }, ...POINTS.slice(5)];
    expect(checkCartesian({ x_axis: { type: 'value' } }, { points: points.map((point, index) => ({ ...point, x: index === 5 ? 'Fri' : index })) })).toBe('cartesian_chart: point 5 needs a number x');
    expect(checkCartesian({ stack_mode: 'percent', series_default: { stack_group: 'runs' } }, { points: points.map((point, index) => (index === 6 ? { ...point, y: -1 } : point)) })).toBe('cartesian_chart: point 6 is negative, and a percent stack takes no negative value');
    // The failed series first appears at point 1.
    expect(checkCartesian({ stack_mode: 'percent', series: [{ name: 'ok', type: 'bar', stack_group: 'runs' }] }, { points: POINTS })).toBe('cartesian_chart: the series of point 1 is on a percent stacked axis without a stack group');
  });

  it('draws the series form by series_default for every series without an entry of its own', () => {
    const payload = {
      render: { series: [{ name: 'Total', type: 'bar' as const }], series_default: { type: 'line' as const } },
      data: { series: ['Total', 'Web', 'Data'].map((name, index) => ({ name, points: [{ x: 'Q1', y: index + 1 }, { x: 'Q2', y: index + 2 }] })) },
    };
    const { container } = render(<CartesianChart payload={payload} label="Defaults" />);
    expect(container.querySelectorAll('.recharts-bar')).toHaveLength(1);
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(2);
    // Without series_default, a series without an entry draws as bars, as before.
    cleanup();
    const plain = render(<CartesianChart payload={{ ...payload, render: { series: payload.render.series } }} label="Plain" />);
    expect(plain.container.querySelectorAll('.recharts-bar')).toHaveLength(3);
    expect(plain.container.querySelectorAll('.recharts-line')).toHaveLength(0);
  });

  it('draws a percent stack of the long form: each day fills the plot to 100%', () => {
    const { container } = render(<CartesianChart payload={{ render: { stack_mode: 'percent', series_default: { type: 'bar', stack_group: 'runs' } }, data: { points: POINTS } }} label="Shares" />);
    const [ok, failed] = bars(container);
    const plot = plotOf(container);
    for (const at of [0, 1, 2, 3]) {
      expect(failed[at].y).toBeCloseTo(plot.top, 0);
      expect(ok[at].y + ok[at].height).toBeCloseTo(plot.bottom, 0);
    }
    // Mon: 10 of 11 ok.
    expect(ok[0].height / (plot.bottom - plot.top)).toBeCloseTo(10 / 11, 2);
  });

  it('gives each of twelve outcomes of the long form a colour of its own', () => {
    const outcomes = Array.from({ length: 12 }, (_, index) => `outcome ${index}`);
    const points = DAYS.flatMap((day) => outcomes.map((series, index) => ({ x: day, y: index + 1, series })));
    const { container } = render(<CartesianChart payload={{ render: { series_default: { stack_group: 'runs' }, legend_position: 'bottom' }, data: { points } }} label="Outcomes" />);
    expect(legendItems(container)).toEqual(outcomes);
    const drawn = colours(container);
    expect(drawn).toHaveLength(12);
    expect(new Set(drawn).size).toBe(12);
    expect(drawn).toEqual(outcomes.map((_, index) => seriesColor(index)));
  });
});

describe('cartesian_chart point labels', () => {
  afterEach(() => vi.restoreAllMocks());

  // One point per repository: x commits, y reviews, size contributors. The last point has no label.
  const REPOS: CartesianData = {
    series: [{ name: 'Repos', points: [{ x: '2026-11-01', y: 10, size: 400, label: 'web' }, { x: '2026-11-02', y: 20, size: 100, label: 'api' }, { x: '2026-11-03', y: 15, size: 25, label: null }] }],
  };
  const RENDER: CartesianRender = { x_axis: { type: 'time' }, series: [{ name: 'Repos', type: 'scatter' }], size_label: 'Contributors', drill_down: true };
  const cells = (table: HTMLElement) => within(table).getAllByRole('row', { hidden: true }).map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
  const tooltipAt = async (container: HTMLElement, symbol: number) => {
    fireEvent.mouseEnter(container.querySelectorAll('.recharts-scatter-symbol')[symbol]);
    fireEvent.mouseMove(container.querySelectorAll('.recharts-scatter-symbol')[symbol]);
    return waitFor(() => {
      const text = container.querySelector('.recharts-tooltip-wrapper')?.textContent;
      expect(text).toContain('Contributors');
      return text;
    });
  };

  it('lists the labels in their own column after the series, in the text alternative and the data view', async () => {
    const user = userEvent.setup();
    render(<CartesianChart payload={{ render: RENDER, data: REPOS }} label="Repos" />);
    const expected = [
      ['Series', 'Label', 'x', 'y', 'Contributors'],
      ['Repos', 'web', 'Nov 1, 2026', '10', '400'],
      ['Repos', 'api', 'Nov 2, 2026', '20', '100'],
      ['Repos', '', 'Nov 3, 2026', '15', '25'],
    ];
    expect(cells(alternative('Repos'))).toEqual(expected);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Repos' });
    expect(within(region).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(expected[0]);
    expect(within(region).getAllByRole('row').map((row) => row.textContent)).toEqual(expect.arrayContaining(['ReposwebNov 1, 202610400']));
  });

  it('names a labelled point over its values in the tooltip, and gives a point without a label no name', async () => {
    const { container, unmount } = render(<CartesianChart payload={{ render: RENDER, data: REPOS }} />);
    expect(await tooltipAt(container, 0)).toMatch(/^webx/);
    unmount();
    const again = render(<CartesianChart payload={{ render: RENDER, data: REPOS }} />);
    expect(await tooltipAt(again.container, 2)).toMatch(/^xNov 3, 2026/);
    // No empty heading either: the tooltip holds only its value rows.
    expect(again.container.querySelector('.recharts-tooltip-wrapper > div')?.children).toHaveLength(1);
  });

  it('gives an empty point label no label column and no tooltip header', async () => {
    // An empty string is no label, as a blank name is no name: it adds neither a Label column nor a tooltip header.
    const data: CartesianData = {
      series: [{ name: 'Repos', points: [{ x: '2026-11-01', y: 10, size: 400, label: '' }, { x: '2026-11-02', y: 20, size: 100, label: '' }] }],
    };
    const { container } = render(<CartesianChart payload={{ render: RENDER, data }} label="Repos" />);
    expect(within(alternative('Repos')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Series', 'x', 'y', 'Contributors']);
    expect(await tooltipAt(container, 0)).toMatch(/^x/);
    expect(container.querySelector('.recharts-tooltip-wrapper > div')?.children).toHaveLength(1);
  });

  it('lists the labels of long-form points as those of the series form', () => {
    const points = REPOS.series![0].points.map((point) => ({ ...point, series: 'Repos' }));
    render(<CartesianChart payload={{ render: RENDER, data: { points } }} label="Long form" />);
    expect(cells(alternative('Long form'))).toEqual([
      ['Series', 'Label', 'x', 'y', 'Contributors'],
      ['Repos', 'web', 'Nov 1, 2026', '10', '400'],
      ['Repos', 'api', 'Nov 2, 2026', '20', '100'],
      ['Repos', '', 'Nov 3, 2026', '15', '25'],
    ]);
  });

  it('lists the label of a scatter series over categories as <series>: Label', () => {
    const data: CartesianData = {
      series: [
        { name: 'Load', points: [{ x: 'Mon', y: 4 }, { x: 'Tue', y: 9 }] },
        { name: 'Repos', points: [{ x: 'Mon', y: 5, label: 'web' }, { x: 'Tue', y: 8, label: 'api' }] },
      ],
    };
    render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'bar' }, { name: 'Repos', type: 'scatter' }] }, data }} label="Over categories" />);
    expect(cells(alternative('Over categories'))).toEqual([
      ['x', 'Load', 'Repos', 'Repos: Label'],
      ['Mon', '4', '5', 'web'],
      ['Tue', '9', '8', 'api'],
    ]);
  });

  it('fails its own check for a label on a point of a series that is not a scatter', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Web', y: 1 }, { x: 'Data', y: 2, label: 'web' }] }] };
    expect(checkCartesian({ series: [{ name: 'a', type: 'line' }] }, data)).toBe('cartesian_chart: series 0 point 1 has a label, and only a scatter series takes one');
    // A series without an option draws as bars, so it takes no label either.
    expect(checkCartesian({}, data)).toContain('series 0 point 1 has a label');
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }] }, data)).toBeNull();
    expect(checkCartesian({}, { series: [{ name: 'a', points: [{ x: 'Web', y: 1, label: null }] }] })).toBeNull();
    failsWith({ render: { series: [{ name: 'a', type: 'bar' }] }, data }, 'only a scatter series takes one');
  });
});

describe('cartesian_chart stack totals', () => {
  afterEach(() => vi.restoreAllMocks());

  const RUNS: CartesianData = {
    series: [
      { name: 'passed', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 9 }, { x: 'Wed', y: 7 }] },
      { name: 'failed', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 2 }, { x: 'Wed', y: 0 }] },
      { name: 'cancelled', points: [{ x: 'Mon', y: 2 }, { x: 'Tue', y: null }, { x: 'Wed', y: null }] },
    ],
  };
  const stacked = (extra: Partial<CartesianSeriesOption> = {}): CartesianSeriesOption[] => RUNS.series.map((series) => ({ name: series.name!, type: 'bar', stack_group: 'runs', ...extra }));
  const labelsOf = (container: HTMLElement) =>
    [...container.querySelectorAll('text.valueLabel')].filter((text) => text.textContent).map((text) => ({ text: text.textContent, x: Number(text.getAttribute('x')), y: Number(text.getAttribute('y')) }));
  /** Each category's stack as the box around its drawn segments, in category order. */
  const stacksOf = (container: HTMLElement) => {
    const segments = bars(container).flat().filter((box) => box.width > 0 && box.height > 0);
    const at = new Map<number, typeof segments>();
    for (const box of segments) at.set(Math.round(box.x), [...(at.get(Math.round(box.x)) ?? []), box]);
    return [...at.values()].map((boxes) => ({ left: boxes[0].x, right: boxes[0].x + boxes[0].width, top: Math.min(...boxes.map((box) => box.y)), bottom: Math.max(...boxes.map((box) => box.y + box.height)) }));
  };

  it('writes one label per stack with stack_labels total, the sum of its segments, over the top of the stack, also where its last segment is 0 or null', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'always', stack_labels: 'total' }, data: RUNS }} />);
    const labels = labelsOf(container).sort((a, b) => a.x - b.x);
    expect(labels.map((label) => label.text)).toEqual(['17', '11', '7']);
    stacksOf(container).forEach((stack, index) => {
      expect(labels[index].x, `centred on stack ${index}`).toBeGreaterThan(stack.left);
      expect(labels[index].x, `centred on stack ${index}`).toBeLessThan(stack.right);
      expect(labels[index].y, `over stack ${index}`).toBeLessThanOrEqual(stack.top);
    });
  });

  // The options of a two-bar stack, whichever way its bars point.
  const pairStacked = (): CartesianSeriesOption[] => [
    { name: 'a', type: 'bar', stack_group: 'runs' },
    { name: 'b', type: 'bar', stack_group: 'runs' },
  ];

  it('writes the total at the drawn end of a stack whose last bar points the other way', () => {
    // a draws 0 to 5 and b runs from 5 down to 2: the stack's drawn end is 5, and the total stands there, not at b's
    // own end of 2, inside a's bar.
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 5 }] }, { name: 'b', points: [{ x: 'Mon', y: -3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data }} />);
    const [label] = labelsOf(container);
    expect(label.text).toBe('2');
    const stack = stacksOf(container)[0];
    expect(label.x, 'centred on the stack').toBeGreaterThan(stack.left);
    expect(label.x, 'centred on the stack').toBeLessThan(stack.right);
    expect(label.y, `at the drawn end of the stack (${stack.top})`).toBeLessThanOrEqual(stack.top);
  });

  it('writes the total right of the drawn end of such a stack on a horizontal chart', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 5 }] }, { name: 'b', points: [{ x: 'Mon', y: -3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data }} />);
    const [label] = labelsOf(container);
    expect(label.text).toBe('2');
    // A horizontal stack is one box per bar segment, so its right edge is the largest over every segment, as in the
    // test of the stacks below: the first segment's own right edge is not the stack's drawn end.
    const ends = [...container.querySelectorAll('.recharts-bar-rectangle')].map((rect) => rectOf(rect.querySelector('.recharts-rectangle') ?? rect)).filter((box) => box.width > 0);
    const right = Math.max(...ends.map((box) => box.x + box.width));
    expect(label.x, `at the drawn end of the stack (${right})`).toBeGreaterThanOrEqual(right);
  });

  it('keeps the total at the drawn end when the stack ends in the direction of its sum', () => {
    // a draws -3 to 0 and b runs up to 2: the drawn end is 2, b's own end. a draws 0 to 5 and b runs down to -3: the
    // drawn end is -3, b's own end.
    const rising: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: -3 }] }, { name: 'b', points: [{ x: 'Mon', y: 5 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data: rising }} />);
    const [up] = labelsOf(container);
    expect(up.text).toBe('2');
    expect(up.y, `at the drawn end of the stack (${stacksOf(container)[0].top})`).toBeLessThanOrEqual(stacksOf(container)[0].top);
    cleanup();
    const falling: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 5 }] }, { name: 'b', points: [{ x: 'Mon', y: -8 }] }] };
    const { container: down } = render(<CartesianChart payload={{ render: { series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data: falling }} />);
    const [below] = labelsOf(down);
    expect(below.text).toBe('-3');
    expect(below.y, `at the drawn end of the stack (${stacksOf(down)[0].bottom})`).toBeGreaterThanOrEqual(stacksOf(down)[0].bottom);
  });

  it('writes the totals right of the stacks on a horizontal chart', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: stacked(), value_labels: 'always', stack_labels: 'total' }, data: RUNS }} />);
    const labels = labelsOf(container).sort((a, b) => a.y - b.y);
    expect(labels.map((label) => label.text)).toEqual(['17', '11', '7']);
    const ends = [...container.querySelectorAll('.recharts-bar-rectangle')].map((rect) => rectOf(rect.querySelector('.recharts-rectangle') ?? rect)).filter((box) => box.width > 0);
    const right = Math.max(...ends.map((box) => box.x + box.width));
    expect(labels[0].x).toBeGreaterThanOrEqual(right);
  });

  it('writes the delivered total of a percent stack, and the value of each bar outside any stack', () => {
    const data: CartesianData = {
      series: [...RUNS.series, { name: 'Target', points: [{ x: 'Mon', y: 20 }, { x: 'Tue', y: 20 }, { x: 'Wed', y: 20 }] }, { name: 'Budget', points: [{ x: 'Mon', y: 25 }, { x: 'Tue', y: 25 }, { x: 'Wed', y: 25 }] }],
    };
    const series = [...stacked(), { name: 'Target', type: 'bar' as const }, { name: 'Budget', type: 'bar' as const }];
    const { container: percent } = render(<CartesianChart payload={{ render: { series: stacked(), stack_mode: 'percent', value_labels: 'always', stack_labels: 'total' }, data: RUNS }} />);
    expect(labelsOf(percent).map((label) => label.text).sort()).toEqual(['11', '17', '7']);
    cleanup();
    const { container } = render(<CartesianChart payload={{ render: { series, value_labels: 'always', stack_labels: 'total' }, data }} />);
    expect(labelsOf(container).map((label) => label.text).sort()).toEqual(['11', '17', '20', '20', '20', '25', '25', '25', '7']);
  });

  it('formats a total by the value_format, as the segments are', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'always', stack_labels: 'total' }, data: RUNS, value_format: { value_type: 'duration', unit: 'h' } }} />);
    expect(labelsOf(container).map((label) => label.text).sort()).toEqual(['11 hr', '17 hr', '7 hr']);
  });

  it.each<[string, CartesianRender['stack_labels']]>([
    ['no stack_labels', undefined],
    ['stack_labels segments', 'segments'],
  ])('writes each segment its own value with %s, as before', (_case, stack_labels) => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'always', ...(stack_labels ? { stack_labels } : {}) }, data: RUNS }} />);
    expect(labelsOf(container).map((label) => label.text).sort()).toEqual(['12', '2', '2', '3', '7', '9']);
  });

  it('writes no total under value_labels never', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'never', stack_labels: 'total' }, data: RUNS }} />);
    expect(labelsOf(container)).toEqual([]);
  });

  // About the width of one character of a value label, at the micro text size.
  const CHARACTER = 6;

  it('thins the totals of 45 narrow stacks under auto to every 2nd, 3rd... stack, so no two labels touch', () => {
    const days = Array.from({ length: 45 }, (_, index) => `d${index}`);
    const data: CartesianData = {
      series: [
        { name: 'passed', points: days.map((x, index) => ({ x, y: 1000 + index * 20 })) },
        { name: 'failed', points: days.map((x) => ({ x, y: 800 })) },
      ],
    };
    const series = data.series.map((one) => ({ name: one.name!, type: 'bar' as const, stack_group: 'runs' }));
    const { container } = render(<CartesianChart payload={{ render: { series, value_labels: 'auto', stack_labels: 'total', max_bar_width: 40 }, data }} />);
    const labels = labelsOf(container).sort((a, b) => a.x - b.x);
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(45);
    // The first stack keeps its label, as the first tick does, and the labels stand at one regular step.
    expect(labels[0].text).toBe('1,800');
    const steps = labels.slice(1).map((label, index) => label.x - labels[index].x);
    for (const step of steps) expect(step).toBeCloseTo(steps[0], 0);
    for (const [index, step] of steps.entries()) {
      const room = ((labels[index].text?.length ?? 0) + (labels[index + 1].text?.length ?? 0)) * (CHARACTER / 2);
      expect(step, `labels ${index} and ${index + 1} touch`).toBeGreaterThan(room);
    }
  });

  it('writes the total of every stack under always, even where two touch', () => {
    const days = Array.from({ length: 45 }, (_, index) => `d${index}`);
    const data: CartesianData = {
      series: [
        { name: 'passed', points: days.map((x, index) => ({ x, y: 1000 + index * 20 })) },
        { name: 'failed', points: days.map((x) => ({ x, y: 800 })) },
      ],
    };
    const series = data.series.map((one) => ({ name: one.name!, type: 'bar' as const, stack_group: 'runs' }));
    const { container } = render(<CartesianChart payload={{ render: { series, value_labels: 'always', stack_labels: 'total', max_bar_width: 40 }, data }} />);
    const labels = labelsOf(container).sort((a, b) => a.x - b.x);
    expect(labels).toHaveLength(45);
    expect(labels[0].text).toBe('1,800');
    expect(labels[44].text).toBe('2,680');
  });
});

describe('cartesian_chart value labels over a stacked segment', () => {
  afterEach(() => vi.restoreAllMocks());

  const IO: CartesianData = {
    series: [
      { name: 'Read', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 9 }, { x: 'Wed', y: 7 }] },
      { name: 'Write', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 2 }, { x: 'Wed', y: 0 }] },
    ],
  };
  const pair = (): CartesianSeriesOption[] => [
    { name: 'Read', type: 'bar', stack_group: 'io' },
    { name: 'Write', type: 'bar', stack_group: 'io' },
  ];
  const textsOf = (container: HTMLElement) => [...container.querySelectorAll('text.valueLabel')].filter((text) => text.textContent).map((text) => text.textContent);

  it('writes no segment label under auto where the stack draws the segment of another series over its place, and keeps the top one', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: pair(), value_labels: 'auto' }, data: IO }} />);
    // Read's label at Mon and Tue stands inside Write's segment drawn above it, so auto writes none there; Write's
    // own labels stand over the top of the stack and stay, and Read keeps Wed, where Write draws nothing above it.
    expect(textsOf(container).sort()).toEqual(['2', '3', '7']);
  });

  it('judges a segment of a row whose other members draw no bar by that row, not by the ordinal of the drawn bars', () => {
    // Mon draws no bar at all (0, 0), so Recharts drops its rectangles before the labels and Read's Tue bar is the
    // first drawn one: judged by that ordinal the check reads Mon, finds no cover and lets the label through,
    // although Write's segment of Tue is drawn over its place.
    const data: CartesianData = {
      series: [
        { name: 'Read', points: [{ x: 'Mon', y: 0 }, { x: 'Tue', y: 10 }] },
        { name: 'Write', points: [{ x: 'Mon', y: 0 }, { x: 'Tue', y: 20 }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: { series: pair(), value_labels: 'auto' }, data }} />);
    expect(textsOf(container)).toEqual(['20']);
  });

  it('writes every segment label under always, Read included, as before', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: pair(), value_labels: 'always' }, data: IO }} />);
    expect(textsOf(container).sort()).toEqual(['12', '2', '3', '7', '9']);
  });
});

describe('cartesian_chart max_bar_width', () => {
  afterEach(() => vi.restoreAllMocks());

  const AUTHORS: CartesianData = { series: [{ name: 'Merged', points: [{ x: 'Avery', y: 176 }, { x: 'Devon', y: 104 }, { x: 'Gray', y: 76 }, { x: 'Jordan', y: 58 }] }] };
  const BAR = [{ name: 'Merged', type: 'bar' as const }];
  const widths = (container: HTMLElement, side: 'width' | 'height') => bars(container).flat().map((box) => box[side]);

  it.each<[string, CartesianRender, 'width' | 'height']>([
    ['vertical', {}, 'width'],
    ['horizontal', { orientation: 'horizontal' }, 'height'],
  ])('keeps each bar of a %s chart at most max_bar_width thick, centred in its band', (_case, chart, side) => {
    const { container } = render(<CartesianChart payload={{ render: { ...chart, series: BAR, max_bar_width: 24 }, data: AUTHORS }} />);
    const sizes = widths(container, side);
    expect(sizes).toHaveLength(4);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(24);
    for (const size of sizes) expect(size).toBeGreaterThan(20);
    const boxes = bars(container).flat();
    const centres = boxes.map((box) => (side === 'width' ? box.x + box.width / 2 : box.y + box.height / 2));
    const band = (centres[3] - centres[0]) / 3;
    centres.forEach((centre, index) => expect(Math.abs(centre - (centres[0] + index * band)), `bar ${index} centred`).toBeLessThan(1));
  });

  it('keeps the bars of a group side by side at the largest width, and draws wider bars without max_bar_width, as before', () => {
    const two: CartesianData = { series: [AUTHORS.series[0], { name: 'Reviewed', points: AUTHORS.series[0].points.map((point) => ({ ...point, y: (point.y ?? 0) / 2 })) }] };
    const { container, unmount } = render(<CartesianChart payload={{ render: { series: [...BAR, { name: 'Reviewed', type: 'bar' }], max_bar_width: 16 }, data: two }} />);
    expect(widths(container, 'width')).toHaveLength(8);
    for (const size of widths(container, 'width')) expect(size).toBeLessThanOrEqual(16);
    unmount();
    const { container: free } = render(<CartesianChart payload={{ render: { series: BAR }, data: AUTHORS }} />);
    for (const size of widths(free, 'width')) expect(size).toBeGreaterThan(80);
  });

  it('writes the values of bars capped below the room a value needs while the categories part the labels, and all of a wide chart, under auto', () => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { series: BAR, value_labels: 'auto', max_bar_width: 20 }, data: AUTHORS }} />);
    expect([...container.querySelectorAll('text.valueLabel')].map((text) => text.textContent)).toEqual(['176', '104', '76', '58']);
    unmount();
    const { container: wide } = render(<CartesianChart payload={{ render: { series: BAR, value_labels: 'auto', max_bar_width: 40 }, data: AUTHORS }} />);
    expect([...wide.querySelectorAll('text.valueLabel')].map((text) => text.textContent)).toEqual(['176', '104', '76', '58']);
  });
});

describe('cartesian_chart value x axis', () => {
  afterEach(() => vi.restoreAllMocks());

  const xTicksOf = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
  const SIZES: CartesianData = { series: [{ name: 'Review', points: [20, 140, 270, 410, 520, 690, 770, 893].map((x, index) => ({ x, y: index + 1 })) }] };
  const SCATTER: CartesianRender = { x_axis: { type: 'value', label: 'Lines changed' }, series: [{ name: 'Review', type: 'scatter' }] };

  // Plain numbers without a value format, as the schema says; compact notation repeated nothing here but rounded
  // every tick of a wide axis (years 2020 to 2026 all read 2K).
  it('ticks a scatter x axis at round values around its data, as plain numbers', () => {
    const { container } = render(<CartesianChart payload={{ render: SCATTER, data: SIZES }} />);
    expect(xTicksOf(container)).toEqual(['0', '250', '500', '750', '1,000']);
  });

  it.each<[string, CartesianRender['x_axis'], number[], string[], string]>([
    ['a percent', { type: 'value', label: 'Coverage', value_format: { value_type: 'percent' } }, [0.05, 0.21, 0.38, 0.62], ['0%', '20%', '40%', '60%', '80%'], '21%'],
    ['a duration', { type: 'value', label: 'Wait', value_format: { value_type: 'duration', unit: 'h' } }, [2, 9, 17, 31], ['0', '8 hr', '16 hr', '24 hr', '32 hr'], '9 hr'],
  ])('writes %s x by x_axis.value_format in the ticks, the tooltip, the data view and the text alternative', async (_case, x_axis, xs, ticks, second) => {
    const user = userEvent.setup();
    const data: CartesianData = { series: [{ name: 'Review', points: xs.map((x, index) => ({ x, y: index + 1 })) }] };
    const { container } = render(<CartesianChart payload={{ render: { ...SCATTER, x_axis, drill_down: true }, data }} label="Spread" />);
    expect(xTicksOf(container)).toEqual(ticks);
    const rows = within(alternative('Spread')).getAllByRole('row', { hidden: true });
    expect(within(rows[2]).getAllByRole('cell', { hidden: true })[1].textContent).toBe(second);
    fireEvent.mouseEnter(container.querySelectorAll('.recharts-scatter-symbol')[1]);
    fireEvent.mouseMove(container.querySelectorAll('.recharts-scatter-symbol')[1]);
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent).toContain(`${x_axis?.label}${second}`));
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Spread' });
    expect(within(region).getAllByRole('row').map((row) => row.textContent)).toEqual(expect.arrayContaining([`Review${second}2`]));
  });

  it('writes the x of a line on a value axis by x_axis.value_format too', () => {
    const data: CartesianData = { series: [{ name: 'Load', points: [{ x: 0.1, y: 3 }, { x: 0.5, y: 7 }, { x: 0.9, y: 4 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', value_format: { value_type: 'percent' } }, series: [{ name: 'Load', type: 'line' }] }, data }} label="Load" />);
    expect(xTicksOf(container).every((tick) => tick?.endsWith('%'))).toBe(true);
    expect(within(alternative('Load')).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.textContent)).toEqual(['10%3', '50%7', '90%4']);
  });

  it.each<[string, CartesianData, CartesianRender]>([
    ['a category', { series: [{ name: 'Runs', points: [{ x: 2024, y: 3 }, { x: 2025, y: 5 }] }] }, { x_axis: { type: 'category' }, series: [{ name: 'Runs', type: 'bar' }] }],
    ['a time', { series: [{ name: 'Runs', points: [{ x: '2026-10-01', y: 3 }, { x: '2026-10-09', y: 5 }] }] }, { x_axis: { type: 'time' }, series: [{ name: 'Runs', type: 'scatter' }] }],
  ])('leaves the x of %s axis as before with x_axis.value_format, in the ticks and the text alternative', (_case, data, chart) => {
    const xsOf = (label: string) => within(alternative(label)).getAllByRole('row', { hidden: true }).map((row) => within(row).queryAllByRole('cell', { hidden: true })[0]?.textContent);
    const { container, unmount } = render(<CartesianChart payload={{ render: chart, data }} label="Plain" />);
    const before = { ticks: xTicksOf(container), xs: xsOf('Plain') };
    unmount();
    const { container: formatted } = render(<CartesianChart payload={{ render: { ...chart, x_axis: { ...chart.x_axis, value_format: { value_type: 'percent' } } }, data }} label="Formatted" />);
    expect({ ticks: xTicksOf(formatted), xs: xsOf('Formatted') }).toEqual(before);
  });
});

describe('duration axes', () => {
  afterEach(cleanup);
  const yTicks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
  const xTicks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);

  // A zero has no unit: written in the axis unit it adds nothing, and a smaller part of a compound duration (0m on an
  // hours axis) would read as the unit of the axis. The helper behind it has its own unit test in ticks.test.ts; the
  // render-level proof here carries the y axis wiring.
  it('writes the zero tick of a duration y axis as a bare 0, and the other ticks with their unit', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'time', type: 'bar' }] }, value_format: { value_type: 'duration', unit: 'h' }, data: { series: [{ name: 'time', points: [{ x: 'Mon', y: 20 }, { x: 'Tue', y: 40 }] }] } }} />);
    const ticks = yTicks(container);
    expect(ticks).toEqual(['0', '10 hr', '20 hr', '30 hr', '40 hr']);
  });

  it('writes the zero tick of a duration x axis of a scatter chart as a bare 0, and keeps the unit in a tooltip for a zero value', async () => {
    const payload = {
      render: { x_axis: { type: 'value' as const, value_format: { value_type: 'duration', unit: 'ms', compound: true } as const }, series: [{ name: 'p', type: 'scatter' as const }] },
      data: { series: [{ name: 'p', points: [{ x: 0, y: 1 }, { x: 900, y: 2 }] }] },
    };
    const { container } = render(<CartesianChart payload={payload} />);
    expect(xTicks(container)[0]).toBe('0');
    fireEvent.mouseEnter(container.querySelectorAll('.recharts-scatter-symbol')[0]);
    fireEvent.mouseMove(container.querySelectorAll('.recharts-scatter-symbol')[0]);
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent).toContain('0ms'));
  });
});

describe('cartesian_chart series tones', () => {
  afterEach(cleanup);
  /** The colour the chart gives a series key, which its bars, lines, points, legend mark and tooltip mark read. */
  const colourOf = (container: HTMLElement, key: string) => new RegExp(`--color-${key}: ([^;]+);`).exec([...container.querySelectorAll('style')].map((element) => element.textContent).join(''))?.[1];

  it('draws a toned series in its tone colour, and each other series keeps the palette colour of its position', () => {
    const { container } = render(<CartesianChart payload={{ render: { series_tones: { Closed: 'danger' } }, data: TEAMS }} label="Tickets" />);
    expect([colourOf(container, 's0'), colourOf(container, 's1')]).toEqual([seriesColor(0), 'var(--danger)']);
  });

  it('gives each of the five tones its kit colour, to a listed and to an unlisted series', () => {
    const tones = ['neutral', 'success', 'warning', 'danger', 'info'] as const;
    const data: CartesianData = { series: tones.map((tone) => ({ name: tone, points: [{ x: 'Web', y: 1 }] })) };
    const series: CartesianSeriesOption[] = [{ name: 'neutral', type: 'line' }];
    const { container } = render(<CartesianChart payload={{ render: { series, series_tones: Object.fromEntries(tones.map((tone) => [tone, tone])) }, data }} label="Tones" />);
    expect(tones.map((_, index) => colourOf(container, `s${index}`))).toEqual(['var(--muted-foreground)', 'var(--success)', 'var(--warning)', 'var(--danger)', 'var(--info)']);
  });

  it('keeps the palette colour of a series named like an object property, and of an unnamed series', () => {
    const data: CartesianData = { series: ['toString', 'constructor', null].map((name) => ({ name, points: [{ x: 'Web', y: 1 }] })) };
    const { container } = render(<CartesianChart payload={{ render: { series_tones: { other: 'danger' } }, data }} label="Names" />);
    expect([0, 1, 2].map((index) => colourOf(container, `s${index}`))).toEqual([seriesColor(0), seriesColor(1), seriesColor(2)]);
  });
});

describe('cartesian_chart point_labels', () => {
  afterEach(cleanup);
  /** The written point labels, in the order they are drawn, with where each stands. */
  const labelsOf = (container: HTMLElement) =>
    [...container.querySelectorAll('text.valueLabel')].map((text) => ({ text: text.textContent ?? '', x: Number(text.getAttribute('x')), y: Number(text.getAttribute('y')) }));
  /** The pixel a value stands at on the value axis, by the two end ticks the axis writes. */
  const valueYOf = (container: HTMLElement) => {
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => ({ value: Number(tick.textContent), y: Number(tick.getAttribute('y')) }));
    const first = ticks[0]!;
    const last = ticks.at(-1)!;
    return (value: number) => first.y + ((last.y - first.y) * (value - first.value)) / (last.value - first.value);
  };

  it.each(['line', 'area'] as const)('writes one label per point of a %s under always', (type) => {
    const data: CartesianData = { series: [{ name: 'deploys', points: ['Mon', 'Tue', 'Wed', 'Thu'].map((x, index) => ({ x, y: 100 + index * 10 })) }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'deploys', type }], point_labels: 'always' }, data }} />);
    expect(labelsOf(container).map((label) => label.text)).toEqual(['100', '110', '120', '130']);
    // Each label stands over its own point, so a later point's label is not left of an earlier one's.
    const xs = labelsOf(container).map((label) => label.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  it('writes no point label under none, without point_labels, or on a bar series, which keeps value_labels', () => {
    const data: CartesianData = { series: [{ name: 'deploys', points: [{ x: 'Mon', y: 100 }, { x: 'Tue', y: 110 }] }] };
    for (const asked of [
      { series: [{ name: 'deploys', type: 'line' as const }] },
      { series: [{ name: 'deploys', type: 'line' as const }], point_labels: 'none' as const },
      { series: [{ name: 'deploys', type: 'bar' as const }], point_labels: 'always' as const },
    ]) {
      const { container, unmount } = render(<CartesianChart payload={{ render: asked, data }} />);
      expect(labelsOf(container)).toEqual([]);
      unmount();
    }
  });

  it('auto skips the labels of a second series that would cross the ones the first series wrote', () => {
    const points = [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 20 }, { x: 'Wed', y: 30 }];
    const data: CartesianData = { series: [{ name: 'a', points }, { name: 'b', points }] };
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'a', type: 'line' }, { name: 'b', type: 'line' }], point_labels: 'auto' }, data }} />,
    );
    // The first and the last point stand on the plot's edges, where a label would cross it, so only the middle
    // point of the first series writes one, and the second series' label there crosses it and is skipped.
    expect(labelsOf(container).map((label) => label.text)).toEqual(['20']);
  });

  it('auto writes the labels of two series whose points stand far apart, series by series', () => {
    const data: CartesianData = {
      series: [
        { name: 'a', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 20 }, { x: 'Wed', y: 30 }] },
        { name: 'b', points: [{ x: 'Mon', y: 1_000 }, { x: 'Tue', y: 2_000 }, { x: 'Wed', y: 3_000 }] },
      ],
    };
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'a', type: 'line' }, { name: 'b', type: 'line' }], point_labels: 'auto' }, data }} />,
    );
    expect(labelsOf(container).map((label) => label.text)).toEqual(['20', '2,000']);
  });

  it('auto writes the first and the last label of a line whose points have a band of room, as beside bars', () => {
    const data: CartesianData = {
      series: [
        { name: 'orders', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 7 }] },
        { name: 'target', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 10 }] },
      ],
    };
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'orders', type: 'bar' }, { name: 'target', type: 'line' }], point_labels: 'auto' }, data }} />,
    );
    expect(labelsOf(container).map((label) => label.text)).toEqual(['10', '10']);
  });

  it('auto skips labels that would leave the plot or cross a written one on a dense line', () => {
    const data: CartesianData = { series: [{ name: 'deploys', points: Array.from({ length: 30 }, (_, index) => ({ x: `d${index}`, y: 1_000 + index })) }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'deploys', type: 'line' }], point_labels: 'auto' }, data }} />);
    const labels = labelsOf(container);
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(30);
    // The first point stands on the plot's left edge, where its label would cross it: the first written one is the second point's.
    expect(labels[0].text).toBe('1,001');
    // No written label crosses the next one: each starts right of the room the one before it covers.
    for (const [index, label] of labels.slice(1).entries()) {
      const before = labels[index];
      const beforeEnd = before.x + (before.text.length * 6) / 2;
      expect(label.x - label.text.length * 3, `labels ${index} and ${index + 1} cross`).toBeGreaterThanOrEqual(beforeEnd);
    }
  });

  it('always writes every label of a dense line, even where they overlap', () => {
    const data: CartesianData = { series: [{ name: 'deploys', points: Array.from({ length: 30 }, (_, index) => ({ x: `d${index}`, y: 1_000 + index })) }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'deploys', type: 'line' }], point_labels: 'always' }, data }} />);
    expect(labelsOf(container).map((label) => label.text)).toEqual(Array.from({ length: 30 }, (_, index) => (1_000 + index).toLocaleString('en')));
  });

  it('leaves the point of an end label and of a max or min mark without a point label, so neither is pushed out', () => {
    const data: CartesianData = { series: [{ name: 'goal', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 50 }, { x: 'Wed', y: 20 }, { x: 'Thu', y: 30 }] }] };
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'goal', type: 'line', label: 'Goal', mark_extremes: 'max' }], point_labels: 'always' }, data }} />,
    );
    // The end label is at the last point and the max mark at the highest one: the other two points write theirs.
    expect(labelsOf(container).map((label) => label.text)).toEqual(['10', '20']);
    expect(container.querySelector('text[data-extreme="max"]')?.textContent).toBe('50');
    expect([...container.querySelectorAll('text')].some((text) => text.textContent === 'Goal')).toBe(true);
  });

  it('writes the point labels of a mixed chart and leaves the bar values to value_labels', () => {
    const data: CartesianData = {
      series: [
        { name: 'orders', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 7 }] },
        { name: 'target', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 10 }] },
      ],
    };
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'orders', type: 'bar' }, { name: 'target', type: 'line' }], value_labels: 'always', point_labels: 'always' }, data }} />,
    );
    // The point labels draw in a layer of their own over the series, so the line's come before the bar's.
    expect(labelsOf(container).map((label) => label.text)).toEqual(['10', '10', '12', '7']);
  });

  it('auto skips a point label that would cross a bar value label the chart writes', () => {
    const data: CartesianData = {
      series: [
        { name: 'orders', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 30 }] },
        { name: 'target', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 20 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{ render: { series: [{ name: 'orders', type: 'bar' }, { name: 'target', type: 'line' }], value_labels: 'always', point_labels: 'auto' }, data }}
      />,
    );
    // The bar's value label and the line's point at Mon stand at the same place, so the point label there is
    // skipped; the point at Tue stands clear of the bar's label there and writes.
    expect(labelsOf(container).map((label) => label.text)).toEqual(['20', '12', '30']);
  });

  it('auto judges a point label by the side of the bar end a negative bar writes its value label on', () => {
    const data: CartesianData = {
      series: [
        { name: 'delta', points: [{ x: 'Mon', y: -20 }, { x: 'Tue', y: -30 }, { x: 'Wed', y: -30 }] },
        { name: 'use', points: [{ x: 'Mon', y: -22 }, { x: 'Tue', y: -12 }, { x: 'Wed', y: -30 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{ render: { series: [{ name: 'delta', type: 'bar' }, { name: 'use', type: 'line' }], value_labels: 'always', point_labels: 'auto' }, data }}
      />,
    );
    // A negative bar writes its value label under its end (Recharts turns the top position over for it, as the
    // end label does). The point at Mon stands a little under that label: its own label goes over the point and
    // crosses the bar's, so auto skips it. The point at Wed stands at the bar end, whose label is under it, so
    // the point label over it is clear and writes.
    const labels = labelsOf(container).sort((one, other) => one.y - other.y);
    expect(labels.map((label) => label.text)).toEqual(['-12', '-20', '-30', '-30', '-30']);
  });

  it('auto keeps a point label clear of the value label a negative bar of a horizontal chart writes left of its end', () => {
    const data: CartesianData = {
      series: [
        { name: 'delta', points: [{ x: 'Mon', y: -20 }, { x: 'Tue', y: -40 }] },
        { name: 'use', points: [{ x: 'Mon', y: -19 }, { x: 'Tue', y: 0 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: { orientation: 'horizontal', series: [{ name: 'delta', type: 'bar' }, { name: 'use', type: 'line' }], value_labels: 'always', point_labels: 'auto' },
          data,
        }}
      />,
    );
    // Recharts writes the right label of a negative horizontal bar left of the bar end. The point at Mon, just right
    // of that end, writes its label right of the point, clear of the bar's, so auto keeps it. The point at 0 stands
    // on the plot's right edge, where its label would cross it.
    const labels = labelsOf(container);
    expect(labels.map((label) => label.text)).toEqual(['-19', '-20', '-40']);
    expect(labels[1].x, 'the bar label is left of the point label').toBeLessThan(labels[0].x);
  });

  it('judges a point label against the box of the value label a negative horizontal bar writes, which ends where its text ends', () => {
    // Measured in Chromium on Recharts 3.10.1: a `position="right"` label with offset 4 on a bar that grows left
    // ends its text 4 px left of the bar end (text-anchor end). The bar ends at x 200, so its label covers up to 196.
    const plot = { x: 100, y: 50, width: 400, height: 200 };
    const barLabel = valueLabelBox('-40', 200, 150, true, true);
    expect(barLabel).toEqual({ left: 174, right: 196, top: 142, bottom: 158 });
    // A point label starts two offsets right of its point: from 196 on it is clear of the bar label, and kept.
    expect(pointLabelBox('1', 188, 150, true, plot, [barLabel])).not.toBeNull();
    // A pixel further left it runs into the bar label, and is dropped.
    expect(pointLabelBox('1', 187, 150, true, plot, [barLabel])).toBeNull();
  });

  it('auto skips a point label that would cross a reference-line label', () => {
    const data: CartesianData = {
      series: [
        { name: 'base', points: [{ x: 'Mon', y: 55 }, { x: 'Tue', y: 55 }, { x: 'Wed', y: 55 }] },
        { name: 'use', points: [{ x: 'Mon', y: 46 }, { x: 'Tue', y: 46 }, { x: 'Wed', y: 46 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: {
            series: [{ name: 'base', type: 'bar' }, { name: 'use', type: 'line' }],
            point_labels: 'auto',
            reference_lines: [{ value: 50, label: 'Budget ceiling for the quarter' }],
          },
          data,
        }}
      />,
    );
    // The reference line's label stands just over the line at the plot's right end: the last point stands under
    // the line, but its label reaches up beside the reference label's place, so it is skipped, and the other two
    // write.
    expect(labelsOf(container).map((label) => label.text)).toEqual(['46', '46']);
  });

  it('auto skips a point label that would cross a reference-line label drawn over the line', () => {
    const data: CartesianData = {
      series: [
        { name: 'base', points: [{ x: 'Mon', y: 55 }, { x: 'Tue', y: 55 }, { x: 'Wed', y: 55 }] },
        { name: 'use', points: [{ x: 'Mon', y: 50.5 }, { x: 'Tue', y: 50.5 }, { x: 'Wed', y: 50.5 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: {
            series: [{ name: 'base', type: 'bar' }, { name: 'use', type: 'line' }],
            point_labels: 'auto',
            reference_lines: [{ value: 50, label: 'Budget ceiling for the quarter' }],
          },
          data,
        }}
      />,
    );
    // Recharts writes the label of a line across the plot just over the line (its insideBottomRight label ends
    // at the line): the point just over the line at the plot's right end writes its label into the reference
    // label's place and is skipped, and the points further left write.
    expect(labelsOf(container).map((label) => label.text)).toEqual(['50.5', '50.5']);
  });

  it('auto judges a point label against a reference-line label at the middle of its band', () => {
    const data: CartesianData = {
      series: [
        { name: 'base', points: [{ x: 'Mon', y: 55 }, { x: 'Tue', y: 5 }, { x: 'Wed', y: 5 }] },
        { name: 'use', points: [{ x: 'Mon', y: 5 }, { x: 'Tue', y: 5 }, { x: 'Wed', y: 54 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: {
            series: [{ name: 'base', type: 'bar' }, { name: 'use', type: 'line' }],
            point_labels: 'auto',
            reference_lines: [{ axis: 'x', value: 'Tue', label: 'Budget ceiling for the quarter ahead' }],
          },
          data,
        }}
      />,
    );
    // The label of a line along the plot hangs from the plot's top beside the line, and the line stands at the
    // middle of the Tue band, as ReferenceLine draws it. The point at Wed stands just under the plot's top, so
    // its label reaches left into the reference label's place and is skipped; the two low points write.
    expect(labelsOf(container).map((label) => label.text)).toEqual(['5', '5']);
  });

  it('writes the labels of a horizontal chart right of their points', () => {
    const data: CartesianData = { series: [{ name: 'deploys', points: [{ x: 'Mon', y: 100 }, { x: 'Tue', y: 200 }] }] };
    const { container } = render(
      <CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'deploys', type: 'line' }], point_labels: 'always' }, data }} />,
    );
    const labels = labelsOf(container);
    expect(labels.map((label) => label.text)).toEqual(['100', '200']);
    // A larger value stands further right, and the first category is the top row.
    expect(labels[0].x).toBeLessThan(labels[1].x);
    expect(labels[0].y).toBeLessThan(labels[1].y);
  });

  it('labels a stacked area at its drawn edge, the running total of its group, not at its own value', () => {
    const data: CartesianData = {
      series: [
        { name: 'a', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 10 }] },
        { name: 'b', points: [{ x: 'Mon', y: 5 }, { x: 'Tue', y: 5 }] },
        { name: 'edge', points: [{ x: 'Mon', y: 15 }, { x: 'Tue', y: 15 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: {
            series: [{ name: 'a', type: 'area', stack_group: 'all' }, { name: 'b', type: 'area', stack_group: 'all' }, { name: 'edge', type: 'line' }],
            point_labels: 'always',
          },
          data,
        }}
      />,
    );
    // Area b draws from 10 up to 15, so its label stands where a plain line of 15 stands, not at its own 5.
    const at = (text: string) => labelsOf(container).filter((label) => label.text === text).map((label) => label.y);
    expect(at('5')).toEqual(at('15'));
  });

  it('auto judges a point label against a stacked bar value label at the running total an area under it starts', () => {
    const rows = ['Mon', 'Tue', 'Wed'];
    const data: CartesianData = {
      series: [
        { name: 'base', points: rows.map((x) => ({ x, y: 10 })) },
        { name: 'extra', points: rows.map((x) => ({ x, y: 5 })) },
        { name: 'use', points: rows.map((x) => ({ x, y: 5.5 })) },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: {
            series: [{ name: 'base', type: 'area', stack_group: 'all' }, { name: 'extra', type: 'bar', stack_group: 'all' }, { name: 'use', type: 'line' }],
            value_labels: 'always',
            point_labels: 'auto',
          },
          data,
        }}
      />,
    );
    // The bar stacks on the area, so it ends at 15 and writes its value there. The line's points at 5.5 stand far
    // under that label, clear of it, so auto writes their labels.
    const yOf = valueYOf(container);
    expect(labelsOf(container).filter((label) => label.text === '5').map((label) => label.y), 'the bar writes its own 5 over its stacked end at 15').toEqual(
      rows.map(() => yOf(15) - VALUE_LABEL_OFFSET),
    );
    expect(labelsOf(container).filter((label) => label.text === '5.5')).toHaveLength(3);
  });

  /** The rows the composed chart draws from, which Recharts keeps out of the DOM: read from the React tree. */
  type FiberLike = { memoizedProps?: { data?: unknown }; return?: FiberLike };
  const chartRowsOf = (container: HTMLElement): Record<string, unknown>[] => {
    const node = container.querySelector('.recharts-wrapper')!;
    const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'));
    let fiber: FiberLike | undefined = key ? (node as unknown as Record<string, FiberLike>)[key] : undefined;
    while (fiber && !(Array.isArray(fiber.memoizedProps?.data) && (fiber.memoizedProps?.data as unknown[]).every((row) => typeof row === 'object' && row !== null && 'x' in row && !('payload' in row)))) {
      fiber = fiber.return;
    }
    if (!fiber) throw new Error('the rows of the chart data are not in the React tree');
    return fiber.memoizedProps!.data as Record<string, unknown>[];
  };

  it('keeps the rows of the chart data free of the drawn edges the point labels read', () => {
    const data: CartesianData = {
      series: [
        { name: 'a', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 10 }] },
        { name: 'b', points: [{ x: 'Mon', y: 5 }, { x: 'Tue', y: 5 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{ render: { series: [{ name: 'a', type: 'area', stack_group: 'all' }, { name: 'b', type: 'area', stack_group: 'all' }], point_labels: 'always' }, data }}
      />,
    );
    // The labels of the stacked areas still stand at the group's drawn edge, the running total, and the rows the
    // chart draws from keep only the delivered and drawn values of the series: no edge key of the point labels
    // leaks into them, where the tooltip payloads and every other reader of the rows would see it.
    expect(container.querySelectorAll('text.valueLabel')).toHaveLength(4);
    const rows = chartRowsOf(container);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(Object.keys(row).some((key) => /^e\d+$/.test(key)), `an edge key in ${JSON.stringify(row)}`).toBe(false);
    }
  });

  it('labels a stacked area above a bar of its group at the stack edge, not at its own value', () => {
    const data: CartesianData = {
      series: [
        { name: 'bar', points: [{ x: 'Mon', y: 100 }, { x: 'Tue', y: 100 }] },
        { name: 'area', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 10 }] },
        { name: 'edge', points: [{ x: 'Mon', y: 110 }, { x: 'Tue', y: 110 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: {
            series: [{ name: 'bar', type: 'bar', stack_group: 'g' }, { name: 'area', type: 'area', stack_group: 'g' }, { name: 'edge', type: 'line' }],
            point_labels: 'always',
          },
          data,
        }}
      />,
    );
    // Recharts stacks the bar and the area of one group together: the area draws from 100 up to 110, so its label
    // stands where a plain line of 110 stands, not at its own 10 inside the bar.
    const at = (text: string) => labelsOf(container).filter((label) => label.text === text).map((label) => label.y);
    expect(at('10')).toEqual(at('110'));
  });

  it('labels every stacked area of a group at its own running total, not at the group total', () => {
    const data: CartesianData = {
      series: [
        { name: 'a', points: [{ x: 'Mon', y: 1 }, { x: 'Tue', y: 1 }] },
        { name: 'b', points: [{ x: 'Mon', y: 2 }, { x: 'Tue', y: 2 }] },
        { name: 'c', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 3 }] },
        { name: 'one', points: [{ x: 'Mon', y: 1 }, { x: 'Tue', y: 1 }] },
        { name: 'three', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 3 }] },
        { name: 'six', points: [{ x: 'Mon', y: 6 }, { x: 'Tue', y: 6 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: {
            series: [
              { name: 'a', type: 'area', stack_group: 'all' },
              { name: 'b', type: 'area', stack_group: 'all' },
              { name: 'c', type: 'area', stack_group: 'all' },
              { name: 'one', type: 'line' },
              { name: 'three', type: 'line' },
              { name: 'six', type: 'line' },
            ],
            point_labels: 'always',
          },
          data,
        }}
      />,
    );
    // Area a draws from 0 to 1, area b from 1 to 3 and area c from 3 to 6: each label stands where the plain line of
    // its own running total stands, not where the group's total of 6 puts every one of them.
    const at = (text: string) => labelsOf(container).filter((label) => label.text === text).map((label) => label.y).sort((x, y) => x - y);
    const yOf = valueYOf(container);
    expect(at('1')).toEqual([yOf(1) - VALUE_LABEL_OFFSET, yOf(1) - VALUE_LABEL_OFFSET, yOf(1) - VALUE_LABEL_OFFSET, yOf(1) - VALUE_LABEL_OFFSET]);
    expect(at('2')).toEqual([yOf(3) - VALUE_LABEL_OFFSET, yOf(3) - VALUE_LABEL_OFFSET]);
    expect(at('3')).toEqual([yOf(6) - VALUE_LABEL_OFFSET, yOf(6) - VALUE_LABEL_OFFSET, yOf(3) - VALUE_LABEL_OFFSET, yOf(3) - VALUE_LABEL_OFFSET]);
  });

  it('writes the point labels of a line whose category x repeats, at the rows its points draw at', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 10 }, { x: 'Mon', y: 20 }, { x: 'Tue', y: 30 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'a', type: 'line' }], point_labels: 'always' }, data }} />);
    // A repeated category x switches the axis to row indexes, so the two Mon points draw on their own rows: each
    // label stands at the x of its own point, not at the one place the axis maps the x value to, and 4px over the
    // pixel its value maps to on the value axis, like every point label.
    const labels = labelsOf(container);
    expect(labels.map((label) => label.text)).toEqual(['10', '20', '30']);
    expect(labels[1]!.x, 'the two Mon points draw on their own rows').not.toBe(labels[0]!.x);
    expect(labels[2]!.x, 'the rows run left to right').toBeGreaterThan(labels[1]!.x);
    const yOf = valueYOf(container);
    labels.forEach((label, index) => {
      expect(label.y, `label ${index} stands over its own point`).toBeCloseTo(yOf(10 + 10 * index) - VALUE_LABEL_OFFSET, 6);
    });
  });

  it('writes the point labels of a line whose numeric category x repeats, each over its own drawn point', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 1, y: 10 }, { x: 2, y: 20 }, { x: 2, y: 30 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'a', type: 'line' }], point_labels: 'always' }, data }} />);
    // A repeated numeric category x switches the axis to row indexes as well: the two points of x 2 draw on their own
    // rows, so their labels stand apart, not both at the place the axis maps the value 2 to, and 4px over the pixel
    // each value maps to, like every point label.
    const labels = labelsOf(container);
    expect(labels.map((label) => label.text)).toEqual(['10', '20', '30']);
    expect(labels[2]!.x, 'the two points of x 2 draw on their own rows').not.toBe(labels[1]!.x);
    expect(labels[1]!.x, 'the rows run left to right').toBeGreaterThan(labels[0]!.x);
    const yOf = valueYOf(container);
    labels.forEach((label, index) => {
      expect(label.y, `label ${index} stands over its own point`).toBeCloseTo(yOf(10 + 10 * index) - VALUE_LABEL_OFFSET, 6);
    });
  });

  it('keeps room over the plot for the point labels of an upright chart', () => {
    const data: CartesianData = { series: [{ name: 'deploys', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 5 }] }] };
    const without = render(<CartesianChart payload={{ render: { series: [{ name: 'deploys', type: 'line' }] }, data }} />);
    const base = plotOf(without.container).top;
    without.unmount();
    // The margin over the plot grows from 8 to the 20 that holds a point label over the highest point.
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'deploys', type: 'line' }], point_labels: 'always' }, data }} />);
    expect(plotOf(container).top).toBe(base + 12);
    // The label at the top of the domain stands inside the chart, no longer cut by the old margin.
    expect(Math.min(...labelsOf(container).map((label) => label.y))).toBeGreaterThanOrEqual(12);
  });

  it('keeps room right of the plot for the point labels of a horizontal chart', () => {
    const data: CartesianData = { series: [{ name: 'deploys', points: [{ x: 'Mon', y: 100 }, { x: 'Tue', y: 200 }] }] };
    const without = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'deploys', type: 'line' }] }, data }} />);
    const base = plotOf(without.container).right;
    without.unmount();
    // The margin right of the plot grows from 16 to the 48 that holds a point label right of the largest value.
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'deploys', type: 'line' }], point_labels: 'always' }, data }} />);
    expect(plotOf(container).right).toBe(base - 32);
  });
});

describe('cartesian_chart value labels on a value or time x axis', () => {
  afterEach(() => vi.restoreAllMocks());

  // One bar series at x 0, 1, 1000, values 100 each: the average slot of the 640 px chart is wide, but the first two
  // bars stand about half a pixel apart on the axis, so a step that trusted the slot would write lying labels. The
  // step is the smallest one whose written bars keep a value's room apart on the axis as it is drawn.
  const RUNS: CartesianData = { series: [{ name: 'Runs', points: [{ x: 0, y: 100 }, { x: 1, y: 100 }, { x: 1000, y: 100 }] }] };
  const TIMES: CartesianData = {
    series: [{ name: 'Runs', points: [{ x: '2026-01-01T00:00:00Z', y: 100 }, { x: '2026-01-01T00:01:00Z', y: 100 }, { x: '2027-01-01T00:00:00Z', y: 100 }] }],
  };

  const labelsOf = (container: HTMLElement) =>
    [...container.querySelectorAll('text.valueLabel')].map((text) => ({ at: Number(text.getAttribute('x')), text: text.textContent ?? '' }));

  it.each<[string, 'value' | 'time', CartesianData]>([
    ['a value axis', 'value', RUNS],
    ['a time axis', 'time', TIMES],
  ])('thins the bar values of %s to the smallest step whose written labels keep apart', (_case, type, data) => {
    const { container } = render(
      <CartesianChart payload={{ render: { x_axis: { type }, series: [{ name: 'Runs', type: 'bar' }], value_labels: 'auto', max_bar_width: 20 }, data }} />,
    );
    const labels = labelsOf(container);
    expect(labels.length, 'some labels are written').toBeGreaterThan(0);
    const sorted = [...labels].sort((left, right) => left.at - right.at);
    for (let at = 1; at < sorted.length; at += 1) {
      const room = ((sorted[at - 1].text.length + sorted[at].text.length) / 2) * LABEL_CHAR_WIDTH;
      expect(sorted[at].at - sorted[at - 1].at, `labels ${sorted[at - 1].text} and ${sorted[at].text} keep apart`).toBeGreaterThanOrEqual(room);
    }
  });

  it('keeps the thinning of a category axis by its slots, as before', () => {
    // 30 categories of a 640 px chart: a slot of 19.6 px cannot hold the 22 px a value label needs beside its
    // neighbour's, so every second bar writes.
    const data: CartesianData = { series: [{ name: 'Runs', points: Array.from({ length: 30 }, (_, index) => ({ x: `c${String(index + 1).padStart(2, '0')}`, y: 100 })) }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }], value_labels: 'auto' }, data }} />);
    expect(labelsOf(container).map((label) => label.text)).toEqual(Array.from({ length: 15 }, () => '100'));
  });

  // One bar series at x 0, 4 and 100, and a line with points between the two close bars: the rows of the line stand
  // between the bars and write no label of their own, so the step must count the bars, not the rows.
  const MIXED: CartesianData = {
    series: [
      { name: 'Runs', points: [{ x: 0, y: 1000 }, { x: 4, y: 1000 }, { x: 100, y: 1000 }] },
      { name: 'Trend', points: [{ x: 1, y: 1000 }, { x: 2, y: 1000 }, { x: 3, y: 1000 }, { x: 50, y: 1000 }] },
    ],
  };

  it('thins the bar values of a mixed chart so its written labels keep apart, the line rows between the bars included', () => {
    // The narrowest gap between the drawn bars is 4 of the 100 the axis spans, about 23 px of the plot, which
    // cannot hold the 34 px two "1,000" labels need, and the line rows between the two close bars are no room of
    // their own: the smallest step whose written bars keep apart skips the second bar and writes the first and the
    // third, which stand a value's room apart on the axis as it is drawn.
    const { container } = render(
      <CartesianChart
        payload={{
          render: { x_axis: { type: 'value' }, series: [{ name: 'Runs', type: 'bar' }, { name: 'Trend', type: 'line' }], value_labels: 'auto', max_bar_width: 20 },
          data: MIXED,
        }}
      />,
    );
    const labels = labelsOf(container);
    expect(labels.length, 'some labels are written').toBeGreaterThan(0);
    const sorted = [...labels].sort((left, right) => left.at - right.at);
    for (let at = 1; at < sorted.length; at += 1) {
      const room = ((sorted[at - 1].text.length + sorted[at].text.length) / 2) * LABEL_CHAR_WIDTH;
      expect(sorted[at].at - sorted[at - 1].at, `labels ${sorted[at - 1].text} and ${sorted[at].text} keep apart`).toBeGreaterThanOrEqual(room);
    }
  });

  it('thins the bar values by the room the axis really spans, which line points stretch past the bars', () => {
    // Two bars at x 0 and 100, and a line whose points at -1000 and 1100 stretch the axis over 21 times the bars'
    // own span: the bars stand about 28 px apart on the plot, so both labels would lie on each other.
    const data: CartesianData = {
      series: [
        { name: 'Runs', points: [{ x: 0, y: 1000 }, { x: 100, y: 1000 }] },
        { name: 'Trend', points: [{ x: -1000, y: 1000 }, { x: 1100, y: 1000 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: { x_axis: { type: 'value' }, series: [{ name: 'Runs', type: 'bar' }, { name: 'Trend', type: 'line' }], value_labels: 'auto', max_bar_width: 20 },
          data,
        }}
      />,
    );
    const labels = labelsOf(container);
    expect(labels.length, 'some labels are written').toBeGreaterThan(0);
    const sorted = [...labels].sort((left, right) => left.at - right.at);
    for (let at = 1; at < sorted.length; at += 1) {
      const room = ((sorted[at - 1].text.length + sorted[at].text.length) / 2) * LABEL_CHAR_WIDTH;
      expect(sorted[at].at - sorted[at - 1].at, `labels ${sorted[at - 1].text} and ${sorted[at].text} keep apart`).toBeGreaterThanOrEqual(room);
    }
  });

  it('writes the first bar value where bars share one x position and the step has no room', () => {
    // Two bars at the same x leave no gap between the drawn bars, so the step has no room and only the first bar
    // writes; the row before them holds only a line point, so the one label cannot stand there either.
    const data: CartesianData = {
      series: [
        { name: 'Runs', points: [{ x: 5, y: 1000 }, { x: 5, y: 1000 }] },
        { name: 'Trend', points: [{ x: 0, y: 1000 }, { x: 5, y: 1000 }] },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: { x_axis: { type: 'value' }, series: [{ name: 'Runs', type: 'bar' }, { name: 'Trend', type: 'line' }], value_labels: 'auto', max_bar_width: 20 },
          data,
        }}
      />,
    );
    const labels = labelsOf(container);
    expect(labels.length, 'the first bar writes its value').toBe(1);
    expect(labels[0].text.length, 'the label carries a value').toBeGreaterThan(0);
  });

  it('writes at most one of the values of bars that share one x position, at whichever row the step lands', () => {
    // Five bars at x 0, 1, 2, 3, 3: the smallest step whose written bars keep apart is 2, which writes rows 0, 2
    // and 4, so the SECOND bar at x 3 writes and the first does not. The shared place still carries one value,
    // which is the most the step can land on it, since two of them would stand a gap of no pixels apart.
    const data: CartesianData = {
      series: [{ name: 'Runs', points: [{ x: 0, y: 10 }, { x: 1, y: 10 }, { x: 2, y: 10 }, { x: 3, y: 7 }, { x: 3, y: 9 }] }],
    };
    const { container } = render(
      <CartesianChart payload={{ render: { x_axis: { type: 'value' }, series: [{ name: 'Runs', type: 'bar' }], value_labels: 'auto', max_bar_width: 20 }, data }} />,
    );
    const labels = labelsOf(container);
    // The step lands on the second bar's row: the value written at the shared place is 9, not the first bar's 7.
    expect(labels.map((label) => label.text)).toEqual(['10', '10', '9']);
    const shared = labels[labels.length - 1]!.at;
    expect(labels.filter((label) => label.at === shared), 'one label at the place both x 3 bars stand on').toHaveLength(1);
  });

  // Eight bars at x 1 and one at x 2: every step short of 8 writes two bars that stand on the same place of the
  // axis, so the smallest valid step is 8 and rows 0 and 8 write, one at each end of the axis.
  const CROWD: CartesianData = {
    series: [{ name: 'Runs', points: [...Array.from({ length: 8 }, () => ({ x: 1, y: 1_000 })), { x: 2, y: 1_000 }] }],
  };

  it('thins bars that share their x to the smallest step, one label at each end of the axis', () => {
    const { container } = render(
      <CartesianChart payload={{ render: { x_axis: { type: 'value' }, series: [{ name: 'Runs', type: 'bar' }], value_labels: 'auto', max_bar_width: 20 }, data: CROWD }} />,
    );
    const labels = [...labelsOf(container)].sort((left, right) => left.at - right.at);
    expect(labels, 'rows 0 and 8 write, no other row').toHaveLength(2);
    expect(labels[0]!.text).toBe('1,000');
    expect(labels[1]!.text).toBe('1,000');
    expect(labels[1]!.at, 'the second label stands at x 2, past the crowd at x 1').toBeGreaterThan(labels[0]!.at);
  });
});

describe('cartesian_chart bar value thinning and end labels', () => {
  afterEach(() => vi.restoreAllMocks());

  // Twelve categories of a 640 px chart leave a slot of about 48 px, and a nine-character value needs about 58 px,
  // so under auto only every second row of the chart writes its value.
  const MONTHS = Array.from({ length: 12 }, (_, index) => `m${index + 1}`);

  it('keeps the end label clear of the bar value written at its row', () => {
    // The bar misses one row in the middle, so the drawn bars and the rows of the chart count apart: the bar of the
    // last row is the eleventh drawn one, which the even ordinals write, while its row is the twelfth, which they
    // do not. The end label of the line stands at that row, at the height of the bar's end.
    const data: CartesianData = {
      series: [
        { name: 'runs', points: MONTHS.map((x, index) => ({ x, y: index === 5 ? null : index === 10 ? 2_000_000 : 1_000_000 })) },
        { name: 'goal', points: MONTHS.map((x) => ({ x, y: 1_000_000 })) },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{ render: { series: [{ name: 'runs', type: 'bar' }, { name: 'goal', type: 'line', label: 'Goal' }], value_labels: 'auto' }, data }}
      />,
    );
    const end = [...container.querySelectorAll('text.lineLabel')].find((text) => text.textContent === 'Goal')!;
    const endX = Number(end.getAttribute('x'));
    const endY = Number(end.getAttribute('y'));
    const endLeft = endX - (end.textContent?.length ?? 0) * LABEL_CHAR_WIDTH;
    for (const label of [...container.querySelectorAll('text.valueLabel')].filter((text) => text.textContent)) {
      const x = Number(label.getAttribute('x'));
      const half = ((label.textContent?.length ?? 0) * LABEL_CHAR_WIDTH) / 2;
      if (x + half <= endLeft || x - half >= endX) continue;
      expect(Math.abs(Number(label.getAttribute('y')) - endY), `the end label crosses the value ${label.textContent}`).toBeGreaterThanOrEqual(VALUE_LABEL_HEIGHT);
    }
  });

  it('thins a stack on the same rows for both of its series, where their gaps fall on different rows', () => {
    // One series draws every row, the other only every second one: counted by the drawn bars of their own, the top
    // segment writes on rows 0, 4 and 8, and the stacks between write nothing though their top segment has the room.
    const data: CartesianData = {
      series: [
        { name: 'first', points: MONTHS.map((x) => ({ x, y: 1_000_000 })) },
        { name: 'second', points: MONTHS.map((x, index) => ({ x, y: index % 2 === 0 ? 1_000_000 : null })) },
      ],
    };
    const { container } = render(
      <CartesianChart
        payload={{
          render: { series: [{ name: 'first', type: 'bar', stack_group: 'runs' }, { name: 'second', type: 'bar', stack_group: 'runs' }], value_labels: 'auto' },
          data,
        }}
      />,
    );
    const labels = [...container.querySelectorAll('text.valueLabel')]
      .filter((text) => text.textContent)
      .map((text) => Number(text.getAttribute('x')))
      .sort((left, right) => left - right);
    // Every second stack of the twelve writes its top segment's value, the first one included, at one regular step.
    expect(labels, 'every second stack writes').toHaveLength(6);
    const steps = labels.slice(1).map((x, index) => x - labels[index]);
    for (const step of steps) expect(step).toBeCloseTo(steps[0], 0);
  });
});
