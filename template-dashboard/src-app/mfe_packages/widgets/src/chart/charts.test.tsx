import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { PolarAngleAxis, PolarRadiusAxis, Radar, RadarChart as RechartsRadarChart, PieChart as RechartsPieChart, Pie } from 'recharts';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CartesianData, CartesianRender, CartesianSeriesData, FunnelData, FunnelRender, RadarData, RadarRender, TreemapData, TreemapRender, WaterfallData, WaterfallRender } from '../types';
import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';
import { DEFAULT_WIDGET_TEXTS, type WidgetTexts } from '../states';
import { CartesianChart, checkCartesian } from './CartesianChart';
import { PieChart, checkPie } from './PieChart';
import { FunnelChart, checkFunnel } from './FunnelChart';
import { RadarChart, checkRadar } from './RadarChart';
import { TreemapChart, tileTowards } from './TreemapChart';
import { WaterfallChart, checkWaterfall } from './WaterfallChart';
import { PlotTooltip } from './tooltip';
import { seriesColor } from './palette';

// The test canvas measures a text at 6.5 px per UTF-16 unit (src-app/test-setup.ts).
const TICK_CHAR_WIDTH = 6.5;
// The part of a 12 px tick text that stands above its tick: the 0.71 em baseline, rounded up to 4 px.
const TICK_TEXT_ASCENT = 4;

const DATA: CartesianData = {
  series: [
    { name: 'Orders', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 7 }, { x: 'Wed', y: null }] },
    { name: 'Target', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 10 }, { x: 'Wed', y: 10 }] },
  ],
};

const RENDER: CartesianRender = {
  series: [
    { name: 'Orders', type: 'bar' },
    { name: 'Target', type: 'line', line_style: 'dashed', label: 'Goal' },
  ],
  value_labels: 'always',
};

const alternative = (name: string) => within(screen.getByRole('figure', { name })).getByRole('table', { hidden: true });

describe('cartesian_chart', () => {
  afterEach(() => vi.restoreAllMocks());

  // drill_down "host" picks a row of the values table, which the points of a scatter over a value or time x axis do
  // not name: the document refuses the pair, in a series option and in series_default alike.
  it('refuses a scatter with drill_down "host", and takes a plain chart with host', () => {
    const data = { series: [{ name: 'a', points: [{ x: 'Mon', y: 2 }] }] };
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }], drill_down: 'host' }, data)).toContain('drill_down "host"');
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }], drill_down: 'host' }, data)).toContain('scatter');
    expect(
      checkCartesian(
        { series: [{ name: 'a', type: 'bar' }, { name: 'b', type: 'scatter' }], drill_down: 'host' },
        { series: [{ name: 'a', points: [{ x: 'Mon', y: 2 }] }, { name: 'b', points: [{ x: 'Mon', y: 3 }] }] },
      ),
    ).toContain('drill_down "host"');
    expect(checkCartesian({ series_default: { type: 'scatter' }, drill_down: 'host' }, data)).toContain('series_default');
    // The refusal follows drill_down "host" alone: a scatter with drill_down true, and one without drill_down, pass.
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }], drill_down: true }, data)).toBeNull();
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }] }, data)).toBeNull();
    expect(checkCartesian({ ...RENDER, drill_down: 'host' }, DATA)).toBeNull();
  });

  it('checks x values against the x axis type', () => {
    expect(checkCartesian({ x_axis: { type: 'value' } }, { series: [{ name: 'a', points: [{ x: 'Mon', y: 1 }] }] })).toContain('point 0 needs a number x');
    expect(checkCartesian({ x_axis: { type: 'time' } }, { series: [{ name: 'a', points: [{ x: 'yesterday', y: 1 }] }] })).toContain('ISO 8601');
    // A number no date can hold: drawing it would throw a RangeError.
    expect(checkCartesian({ x_axis: { type: 'time' } }, { series: [{ name: 'a', points: [{ x: 1e20, y: 1 }] }] })).toContain('point 0 needs an ISO 8601');
    expect(checkCartesian({ x_axis: { type: 'time' } }, { series: [{ name: 'a', points: [{ x: '2026-11-09T10:00:00Z', y: 1 }, { x: 1_700_000_000_000, y: 2 }, { x: null, y: 3 }] }] })).toBeNull();
    expect(checkCartesian({}, DATA)).toBeNull();
  });

  it('fails a y not above zero on a log axis, on that axis only', () => {
    const series: CartesianData['series'] = [{ name: 'a', points: [{ x: 'Mon', y: 2 }, { x: 'Tue', y: 0 }] }, { name: 'b', points: [{ x: 'Mon', y: -1 }, { x: 'Tue', y: null }] }];
    expect(checkCartesian({ y_axis: { type: 'log' } }, { series })).toContain('series 0 point 1 needs a y above zero');
    const onSecondary = { y_axis_secondary: { type: 'log' as const }, series: [{ name: 'b', type: 'line' as const, y_axis: 'secondary' as const }] };
    expect(checkCartesian(onSecondary, { series })).toContain('series 1 point 0 needs a y above zero');
    expect(checkCartesian(onSecondary, { series: [series[0]] })).toBeNull();
    expect(checkCartesian({ y_axis: { type: 'log' } }, { series: [{ name: 'a', points: [{ x: 'Mon', y: 2 }, { x: 'Tue', y: null }] }] })).toBeNull();
    // On a value axis a point with a null x is not drawn, so its y does not count; on a category axis it is drawn.
    expect(checkCartesian({ x_axis: { type: 'value' }, y_axis: { type: 'log' } }, { series: [{ name: 'a', points: [{ x: 1, y: 2 }, { x: null, y: 0 }] }] })).toBeNull();
    expect(checkCartesian({ y_axis: { type: 'log' } }, { series: [{ name: 'a', points: [{ x: null, y: 0 }] }] })).toContain('needs a y above zero');
  });

  it('rotates the x tick labels of a chart of scatter series only, and makes room for them', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 1, y: 2 }, { x: 5, y: 3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', tick_angle: -90 }, series: [{ name: 'a', type: 'scatter' }] }, data }} />);
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')];
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) expect(tick.getAttribute('transform')).toContain('rotate(-90');
    // The axis grows for the rotated labels, so the plot above it ends higher than with level labels.
    const lowestYTick = (tick_angle: 0 | -90) => {
      const { container: chart, unmount } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', tick_angle }, series: [{ name: 'a', type: 'scatter' }] }, data: { series: [{ name: 'a', points: [{ x: 1_000_000, y: 2 }, { x: 5_000_000, y: 3 }] }] } }} />);
      const y = Math.max(...[...chart.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => Number(tick.getAttribute('y'))));
      unmount();
      return y;
    };
    expect(lowestYTick(-90)).toBeLessThan(lowestYTick(0));
  });

  it('leaves a null-x point out of a scatter chart on a log axis, and picks the right row past it', async () => {
    const user = userEvent.setup();
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: null, y: 0 }, { x: 1, y: 2 }, { x: 5, y: 3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value' }, y_axis: { type: 'log' }, series: [{ name: 'a', type: 'scatter' }], drill_down: true }, data }} label="Spread" />);
    const marks = container.querySelectorAll('.recharts-scatter-symbol');
    expect(marks.length).toBe(2);
    expect(container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value').length).toBeGreaterThan(0);
    await user.click(marks[1]);
    const region = await screen.findByRole('region', { name: 'Data of Spread' });
    // The values table keeps the null-x point as its first row; the picked mark is the third row, x 5.
    const current = await within(region).findByText('a', { selector: '[aria-current="true"]' });
    expect(within(current.closest('tr')!).getAllByRole('cell')[1].textContent).toBe('5');
  });

  it('keeps room left of a scatter chart for its first rotated x label', () => {
    // A localized date and time is longer than the y axis is wide, so at 45 degrees its label runs past it.
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: '2026-11-09T10:00:00Z', y: 2 }, { x: '2026-11-12T10:00:00Z', y: 3 }] }] };
    const firstTickX = (tick_angle: 0 | -45) => {
      const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time', tick_angle }, series: [{ name: 'a', type: 'scatter' }] }, data }} />);
      const x = Number(container.querySelector('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')?.getAttribute('x'));
      unmount();
      return x;
    };
    expect(firstTickX(-45)).toBeGreaterThan(firstTickX(0));
  });

  // The value x axis ticks at round values around the data, which run past it (1 to 9 draws 0 to 12), so the room
  // under the plot and left of it is measured by the ticks the axis draws, not by the delivered x values.
  const roomOf = (chart: CartesianRender, data: CartesianData) => {
    const { container, unmount } = render(<CartesianChart payload={{ render: chart, data }} />);
    // The lowest line of the grid stands at the plot's bottom, so the axis room is what is left of the chart's 320 px.
    const gridBottom = Math.max(...[...container.querySelectorAll('.recharts-cartesian-grid-horizontal line')].map((line) => Number(line.getAttribute('y1'))));
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')];
    const angle = Number(/rotate\((-?\d+)/.exec(ticks[0]?.getAttribute('transform') ?? '')?.[1] ?? 0);
    const longest = Math.max(...ticks.map((tick) => (tick.textContent ?? '').length));
    unmount();
    return { room: 320 - gridBottom, longest, sine: Math.abs(Math.sin((angle * Math.PI) / 180)) };
  };
  it.each<[string, CartesianRender, CartesianData]>([
    [
      'x 1 to 9 at -90',
      { x_axis: { type: 'value', tick_angle: -90 }, series: [{ name: 'a', type: 'scatter' }] },
      { series: [{ name: 'a', points: [1, 3, 5, 7, 9].map((x) => ({ x, y: 2 })) }] },
    ],
    [
      'x 1 to 9 at -45',
      { x_axis: { type: 'value', tick_angle: -45 }, series: [{ name: 'a', type: 'scatter' }] },
      { series: [{ name: 'a', points: [1, 3, 5, 7, 9].map((x) => ({ x, y: 2 })) }] },
    ],
    [
      'percents of 0.01 to 0.09 at -90',
      { x_axis: { type: 'value', tick_angle: -90, value_format: { value_type: 'percent' } }, series: [{ name: 'a', type: 'scatter' }] },
      { series: [{ name: 'a', points: [0.01, 0.03, 0.05, 0.07, 0.09].map((x) => ({ x, y: 2 })) }] },
    ],
    [
      'compound hours of 1 to 9 at -90',
      { x_axis: { type: 'value', tick_angle: -90, value_format: { value_type: 'duration', unit: 'h', compound: true } }, series: [{ name: 'a', type: 'scatter' }] },
      { series: [{ name: 'a', points: [1, 3, 5, 7, 9].map((x) => ({ x, y: 2 })) }] },
    ],
  ])('leaves the x axis room for its longest drawn tick, %s', (_case, options, data) => {
    const { room, longest, sine } = roomOf(options, data);
    expect(room, `longest drawn tick ${longest} characters`).toBeGreaterThanOrEqual(Math.ceil(longest * TICK_CHAR_WIDTH * sine) + 16);
  });

  it('leaves room left of a value x axis for the first tick it draws, which runs past the smallest x', () => {
    // The axis draws -100,000,000 at its left edge, past the smallest delivered x of -95,000,000.
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: -95_000_000, y: 2 }, { x: -5_000_000, y: 3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', tick_angle: -45 }, series: [{ name: 'a', type: 'scatter' }] }, data }} />);
    const first = container.querySelector('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')!;
    expect(first.textContent).toBe('-100,000,000');
    // A label turned 45° ends at its tick and runs left by its estimated width times cos 45°, and the part of its
    // line above the tick reaches left by that height times sin 45°.
    const labelLeft = Number(first.getAttribute('x')) - (first.textContent ?? '').length * TICK_CHAR_WIDTH * Math.SQRT1_2 - TICK_TEXT_ASCENT * Math.SQRT1_2;
    expect(labelLeft, `first tick label ${first.textContent}`).toBeGreaterThanOrEqual(0);
  });

  it('leaves room left of a time-axis scatter for the label of its leftmost point, not the first delivered one', () => {
    // The points arrive newest-first, and the older date's text is the longer one.
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: '2027-01-01T10:00:00Z', y: 3 }, { x: '2026-12-31T10:00:00Z', y: 2 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time', tick_angle: -45 }, series: [{ name: 'a', type: 'scatter' }] }, data }} />);
    const first = container.querySelector('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')!;
    // A label turned 45° ends at its tick and runs left by its estimated width times cos 45°, and the part of its
    // line above the tick reaches left by that height times sin 45°.
    const labelLeft = Number(first.getAttribute('x')) - (first.textContent ?? '').length * TICK_CHAR_WIDTH * Math.SQRT1_2 - TICK_TEXT_ASCENT * Math.SQRT1_2;
    expect(labelLeft, `first tick label ${first.textContent}`).toBeGreaterThanOrEqual(0);
  });

  it('measures no x label of every row for a level scatter chart on a time axis', () => {
    const points = Array.from({ length: 56 }, (_, index) => ({ x: new Date(Date.UTC(2026, 1, 24 + index)).toISOString().slice(0, 10), y: index + 1 }));
    const context = document.createElement('canvas').getContext('2d')!;
    const measure = vi.spyOn(context, 'measureText');
    const { unmount } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'a', type: 'scatter' }] }, data: { series: [{ name: 'a', points }] } }} />);
    unmount();
    expect(measure).not.toHaveBeenCalled();
  });

  it('formats no x text of every row for a level scatter chart on a time axis', () => {
    const points = Array.from({ length: 56 }, (_, index) => ({ x: new Date(Date.UTC(2026, 1, 24 + index)).toISOString().slice(0, 10), y: index + 1 }));
    const real = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')!;
    let formats = 0;
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
      configurable: true,
      get(this: Intl.DateTimeFormat) {
        const format = real.get!.call(this) as (value?: number | Date) => string;
        return (value?: number | Date) => {
          formats += 1;
          return format(value);
        };
      },
    });
    try {
      const { unmount } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'a', type: 'scatter' }] }, data: { series: [{ name: 'a', points }] } }} />);
      unmount();
      expect(formats, 'the table formats the rows, the axis only its own ticks').toBeLessThan(points.length * 5);
    } finally {
      Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', real);
    }
  });

  it('counts no null-x point as the leftmost one when keeping room left of a turned first label', () => {
    // Number(null) is 0, below any epoch after 1970, so a point with a null x would win the reduce and its empty
    // text would measure no room, running the leftmost date off the chart's left edge.
    const points = (withNull: boolean): CartesianData => ({
      series: [
        {
          name: 'a',
          points: [
            { x: '2026-11-09T10:00:00Z', y: 2 },
            { x: '2026-11-12T10:00:00Z', y: 3 },
            { x: '2026-11-15T10:00:00Z', y: 4 },
            ...(withNull ? [{ x: null, y: 4 }] : []),
          ],
        },
      ],
    });
    const plotLeft = (withNull: boolean) => {
      const { container, unmount } = render(
        <CartesianChart payload={{ render: { x_axis: { type: 'time', tick_angle: -45 }, series: [{ name: 'a', type: 'scatter' }] }, data: points(withNull) }} />,
      );
      const left = Number(container.querySelector('clipPath rect')?.getAttribute('x'));
      unmount();
      return left;
    };
    expect(plotLeft(true)).toBe(plotLeft(false));
  });

  it('draws the series in the kit chart and offers a named text alternative of the values', () => {
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: DATA }} label="Orders per day" />);
    expect(container.querySelector('[data-chart]')).not.toBeNull();
    expect(container.querySelectorAll('.recharts-bar-rectangle').length).toBeGreaterThan(0);
    expect(container.querySelector('.recharts-label-list')).not.toBeNull();
    expect(container.querySelector('.recharts-line-curve[stroke-dasharray="4 4"]')).not.toBeNull();
    const table = alternative('Orders per day');
    expect(within(table).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['x', 'Orders', 'Target']);
    expect(within(table).getAllByRole('row', { hidden: true })[1].textContent).toBe('Mon1210');
    expect(within(table).getAllByRole('row', { hidden: true })[3].textContent).toBe('Wed10');
  });

  it('formats each series by its axis and dates with times on a time axis, leaving out points with no x', () => {
    const data: CartesianData = {
      series: [
        { name: 'Share', points: [{ x: '2026-10-01T12:00:00Z', y: 0.25 }, { x: null, y: 0.5 }] },
        { name: 'Load', points: [{ x: '2026-10-01T12:00:00Z', y: 40 }] },
      ],
    };
    render(
      <CartesianChart
        payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'Share', type: 'line' }, { name: 'Load', type: 'line', y_axis: 'secondary' }], y_axis_secondary: { unit: ' rps' } }, value_format: { value_type: 'percent' }, data }}
        label="Share and load"
      />,
    );
    const rows = within(alternative('Share and load')).getAllByRole('row', { hidden: true });
    expect(rows.map((row) => row.textContent?.replace(/\s/g, ' '))).toEqual(['xShareLoad', 'Oct 1, 2026, 12:00 PM25%40 rps']);
  });

  it('names a line at its own last point when it ends before the other series', () => {
    const data: CartesianData = {
      series: [
        { name: 'Orders', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 7 }, { x: 'Wed', y: 9 }] },
        { name: 'Target', points: [{ x: 'Mon', y: 10 }, { x: 'Tue', y: 10 }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: RENDER, data }} />);
    const goal = [...container.querySelectorAll('text')].find((text) => text.textContent === 'Goal');
    expect(goal).toBeDefined();
    expect(Number(goal?.getAttribute('y'))).toBeGreaterThan(0);
  });

  it('lifts a line name above the value label it would cover at the same point', () => {
    const data: CartesianData = { series: [{ name: 'Orders', points: [{ x: 'Mon', y: 10 }] }, { name: 'Target', points: [{ x: 'Mon', y: 10 }] }] };
    const { container } = render(<CartesianChart payload={{ render: RENDER, data }} />);
    const goal = [...container.querySelectorAll('text')].find((text) => text.textContent === 'Goal');
    const value = [...container.querySelectorAll('.recharts-label-list text')].find((text) => text.textContent === '10');
    expect(goal).toBeDefined();
    expect(value).toBeDefined();
    // The value label's text runs about 12px up from its baseline: the name's baseline sits above that.
    expect(Number(goal?.getAttribute('y'))).toBeLessThan(Number(value?.getAttribute('y')) - 12);
  });

  it('lifts a line name clear of the value label Recharts writes below a negative bar', () => {
    // The line ends a little below the bar's end, where the bar's value label hangs.
    const data: CartesianData = {
      series: [
        { name: 'Orders', points: [{ x: 'Mon', y: 5 }, { x: 'Tue', y: -10 }] },
        { name: 'Target', points: [{ x: 'Mon', y: 0 }, { x: 'Tue', y: -12 }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: RENDER, data }} />);
    const goal = Number([...container.querySelectorAll('text')].find((text) => text.textContent === 'Goal')?.getAttribute('y'));
    const value = Number([...container.querySelectorAll('.recharts-label-list text')].find((text) => text.textContent === '-10')?.getAttribute('y'));
    expect(Number.isFinite(goal) && Number.isFinite(value)).toBe(true);
    // The value label runs about 12px down from its top; the name runs about 12px up from its baseline.
    const overlaps = goal > value && goal - 12 < value + 12;
    expect(overlaps).toBe(false);
  });

  it('writes tick labels in the chart chrome colour, not the Recharts grey', () => {
    const { container } = render(<CartesianChart payload={{ render: { ...RENDER, x_axis: { tick_angle: -90 }, series: [...RENDER.series!, { name: 'Target', type: 'line', y_axis: 'secondary' }] }, data: DATA }} />);
    const ticks = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value')];
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.map((tick) => tick.getAttribute('fill'))).toEqual(ticks.map(() => 'var(--muted-foreground)'));
  });

  it('marks a line point with no delivered point beside it, which has no segment to show it', () => {
    const ys = [1, null, 2, null, 3, 4];
    const data: CartesianData = { series: [{ name: 'Cost', points: ys.map((y, day) => ({ x: `Nov ${day + 1}`, y })) }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'category' }, series: [{ name: 'Cost', type: 'line' }] }, data }} label="Cost per day" />);

    expect(container.querySelectorAll('.recharts-line-dots circle')).toHaveLength(2);
  });

  it('draws lines and areas on a time axis through their own points when the series are sampled at different times', () => {
    const data: CartesianData = {
      series: [
        { name: 'Requests', points: [{ x: '2026-11-09T10:00:00Z', y: 5 }, { x: '2026-11-09T10:05:00Z', y: 7 }, { x: '2026-11-09T10:10:00Z', y: 6 }] },
        { name: 'Errors', points: [{ x: '2026-11-09T10:02:00Z', y: 1 }, { x: '2026-11-09T10:07:00Z', y: 2 }] },
      ],
    };
    for (const type of ['line', 'area'] as const) {
      const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'Requests', type }, { name: 'Errors', type }] }, data }} label={`Sampled ${type}`} />);
      const curves = [...container.querySelectorAll(type === 'line' ? '.recharts-line-curve' : '.recharts-area-curve')];
      // One path segment per step between the five times either series has, over the times each series spans:
      // Requests from 10:00 to 10:10 (4 steps), Errors from 10:02 to 10:07 (2 steps). A line broken at every other time draws none.
      expect(curves.map((curve) => (curve.getAttribute('d') ?? '').split(/[LC]/).length - 1)).toEqual([4, 2]);
      // The values a line is drawn through between its own points are never shown: at 10:05 only Requests has a value.
      const rows = within(alternative(`Sampled ${type}`)).getAllByRole('row', { hidden: true });
      expect(rows.map((row) => row.textContent?.replace(/\s/g, ' '))).toEqual(['xRequestsErrors', 'Nov 9, 2026, 10:00 AM5', 'Nov 9, 2026, 10:02 AM1', 'Nov 9, 2026, 10:05 AM7', 'Nov 9, 2026, 10:07 AM2', 'Nov 9, 2026, 10:10 AM6']);
      unmount();
    }
  });

  it('shows in the tooltip only the series delivered at the hovered time, with its own value', async () => {
    const data: CartesianData = {
      series: [
        { name: 'Requests', points: [{ x: '2026-11-09T10:00:00Z', y: 5 }, { x: '2026-11-09T10:05:00Z', y: 7 }, { x: '2026-11-09T10:10:00Z', y: 6 }] },
        { name: 'Errors', points: [{ x: '2026-11-09T10:02:00Z', y: 1 }, { x: '2026-11-09T10:07:00Z', y: 2 }] },
      ],
    };
    // Stacked, Errors is drawn at Requests plus its own value; the tooltip still shows its own value.
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'Requests', type: 'line', stack_group: 'g' }, { name: 'Errors', type: 'line', stack_group: 'g' }] }, data }} />);
    // Recharts handles the pointer on a later frame, so each hover waits for the expected tooltip.
    const hover = (x: number, expected: { tooltip: string; dots: number }) => {
      fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: x, clientY: 100, pageX: x, pageY: 100 });
      return waitFor(() =>
        expect({ tooltip: container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' '), dots: container.querySelectorAll('.recharts-active-dot circle').length }).toEqual(expected),
      );
    };
    // The chart is 640px wide in the tests: 200px is nearest 10:02, 340px nearest 10:05.
    await hover(200, { tooltip: 'Nov 9, 2026, 10:02 AMErrors1', dots: 1 });
    await hover(340, { tooltip: 'Nov 9, 2026, 10:05 AMRequests7', dots: 1 });
  });

  it('shows a scatter series in the tooltip of a composed chart on a category axis, a labelled point named before its value', async () => {
    // A bar series beside a scatter one: the composed tooltip, not the scatter chart's own.
    const data: CartesianData = {
      series: [
        { name: 'Orders', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 7 }, { x: 'Wed', y: 9 }] },
        { name: 'Repos', points: [{ x: 'Mon', y: 3, label: 'Repository A' }, { x: 'Tue', y: 5 }, { x: 'Wed', y: 8, label: '   ' }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'category' }, series: [{ name: 'Orders', type: 'bar' }, { name: 'Repos', type: 'scatter' }] }, data }} label="Orders" />);
    const rows = () => [...container.querySelectorAll('.recharts-tooltip-wrapper [class*="tooltipRow"]')].map((row) => row.textContent);
    // Recharts handles the pointer on a later frame, so each hover waits for the category it aims at.
    const hover = (x: number, header: string) => {
      fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: x, clientY: 100, pageX: x, pageY: 100 });
      return waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent ?? '').toContain(header));
    };
    // The chart is 640px wide in the tests: the three bands of its 624px plot sit near 112, 320 and 528.
    await hover(112, 'Mon');
    // The labelled point names itself in its series' entry, under the category header.
    expect(rows()).toEqual(['Orders12', 'ReposRepository A 3']);
    await hover(320, 'Tue');
    // An unlabelled point shows its value alone.
    expect(rows()).toEqual(['Orders7', 'Repos5']);
    await hover(528, 'Wed');
    // A blank label is no label, as in the Label column.
    expect(rows()).toEqual(['Orders9', 'Repos8']);
  });

  it('stacks line series that share a stack group', () => {
    const data: CartesianData = { series: [{ name: 'A', points: [{ x: 'Mon', y: 1 }, { x: 'Tue', y: 1 }] }, { name: 'B', points: [{ x: 'Mon', y: 1 }, { x: 'Tue', y: 1 }] }] };
    const lines = (stack_group?: string) => {
      const { container, unmount } = render(<CartesianChart payload={{ render: { series: [{ name: 'A', type: 'line', stack_group }, { name: 'B', type: 'line', stack_group }] }, data }} />);
      const paths = [...container.querySelectorAll('.recharts-line-curve')].map((curve) => curve.getAttribute('d'));
      unmount();
      return paths;
    };
    // Stacked, B (1 + 1) is drawn where an unstacked B of 2 would be.
    const stacked = lines('total');
    data.series[1].points = [{ x: 'Mon', y: 2 }, { x: 'Tue', y: 2 }];
    expect(stacked).toEqual(lines());
  });

  it('writes the axis labels on their axes', () => {
    const data: CartesianData = { series: [{ name: 'Requests', points: [{ x: 1, y: 5 }, { x: 2, y: 6 }] }, { name: 'CPU', points: [{ x: 1, y: 40 }, { x: 2, y: 50 }] }] };
    const { container } = render(
      <CartesianChart
        payload={{ render: { x_axis: { type: 'value', label: 'Elapsed seconds' }, y_axis: { label: 'Requests per second' }, y_axis_secondary: { label: 'CPU load' }, series: [{ name: 'Requests', type: 'line' }, { name: 'CPU', type: 'line', y_axis: 'secondary' }] }, data }}
      />,
    );
    const at = (text: string) => {
      const title = [...container.querySelectorAll('svg text')].find((node) => node.textContent === text);
      return { x: Number(title?.getAttribute('x')), y: Number(title?.getAttribute('y')) };
    };
    const ticks = (axis: string) => [...container.querySelectorAll(`.recharts-${axis}-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => ({ x: Number(tick.getAttribute('x')), y: Number(tick.getAttribute('y')) }));
    // The x title sits under the x ticks; the primary title left of the left ticks, the secondary title right of the right ticks.
    expect(at('Elapsed seconds').y).toBeGreaterThan(Math.max(...ticks('xAxis').map((tick) => tick.y)));
    const yTicks = ticks('yAxis').map((tick) => tick.x);
    expect(at('Requests per second').x).toBeLessThan(Math.min(...yTicks));
    expect(at('CPU load').x).toBeGreaterThan(Math.max(...yTicks));
  });

  it('tells apart times within one day in the ticks and the text alternative', () => {
    const data: CartesianData = { series: [{ name: 'Requests', points: [{ x: '2026-11-09T10:00:00Z', y: 5 }, { x: '2026-11-09T11:00:00Z', y: 7 }, { x: '2026-11-09T12:00:00Z', y: 6 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'Requests', type: 'line' }] }, data }} label="Hourly" />);
    const rows = within(alternative('Hourly')).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.textContent?.replace(/\s/g, ' '));
    expect(rows).toEqual(['Nov 9, 2026, 10:00 AM5', 'Nov 9, 2026, 11:00 AM7', 'Nov 9, 2026, 12:00 PM6']);
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent?.replace(/\s/g, ' ') ?? '');
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.every((tick) => /^\d{1,2}:\d{2} [AP]M$/.test(tick))).toBe(true);
  });

  it('shows dates alone for points at midnight, seconds when a point has them, and date ticks over a longer span', () => {
    const chart = (label: string, xs: string[]) => {
      const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'A', type: 'line' }] }, data: { series: [{ name: 'A', points: xs.map((x) => ({ x, y: 1 })) }] } }} label={label} />);
      const rows = within(alternative(label)).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.textContent?.replace(/\s/g, ' '));
      const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent?.replace(/\s/g, ' ') ?? '');
      return { rows, ticks };
    };
    expect(chart('Midnights', ['2026-11-09T00:00:00Z', '2026-11-10T00:00:00Z']).rows).toEqual(['Nov 9, 20261', 'Nov 10, 20261']);
    expect(chart('Seconds', ['2026-11-09T10:00:00Z', '2026-11-09T10:00:30Z']).rows).toEqual(['Nov 9, 2026, 10:00:00 AM1', 'Nov 9, 2026, 10:00:30 AM1']);
    const days = chart('Days', ['2026-11-09T10:00:00Z', '2026-11-12T10:00:00Z']).ticks;
    expect(days.length).toBeGreaterThan(0);
    expect(days.every((tick) => /^Nov \d{1,2}, 2026$/.test(tick))).toBe(true);
  });

  it('takes bare dates as points on a time axis, at their UTC midnight, and fails a date the calendar does not have', () => {
    const payload = (xs: string[]) => ({ render: { x_axis: { type: 'time' as const }, series: [{ name: 'A', type: 'line' as const }] }, data: { series: [{ name: 'A', points: xs.map((x) => ({ x, y: 1 })) }] } });
    const days = payload(['2026-11-09', '2026-11-10']);
    expect(checkCartesian(days.render, days.data)).toBeNull();
    const feb30 = payload(['2026-02-30']);
    expect(checkCartesian(feb30.render, feb30.data)).toBe('cartesian_chart: series 0 point 0 needs an ISO 8601 date-time, a YYYY-MM-DD date or epoch milliseconds');
    render(<CartesianChart payload={payload(['2026-11-09', '2026-11-10T00:00:00Z'])} label="Bare" />);
    expect(within(alternative('Bare')).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.textContent?.replace(/\s/g, ' '))).toEqual(['Nov 9, 20261', 'Nov 10, 20261']);
  });

  it('takes date-times and bare dates of the years 0000 to 0099 on a time axis as the years they name', () => {
    const payload = (xs: string[]) => ({ render: { x_axis: { type: 'time' as const }, series: [{ name: 'A', type: 'line' as const }] }, data: { series: [{ name: 'A', points: xs.map((x) => ({ x, y: 1 })) }] } });
    const early = ['0099-12-30', '0099-12-31T10:00:00Z'];
    expect(checkCartesian(payload(early).render, payload(early).data)).toBeNull();
    render(<CartesianChart payload={payload(early)} label="Early" />);
    const rows = within(alternative('Early')).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.children[0]?.textContent?.replace(/\s/g, ' '));
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row?.includes(', 99'))).toBe(true);
    expect(rows.join(' ')).not.toMatch(/19\d\d/);
    const others = ['0000-01-01', '0001-01-01', '0045-06-01'];
    expect(checkCartesian(payload(others).render, payload(others).data)).toBeNull();
    render(<CartesianChart payload={payload(others)} label="Earliest" />);
    const otherDates = within(alternative('Earliest')).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.children[0]?.textContent?.replace(/\s/g, ' '));
    // The year 0 writes its era, 1 BC, so it does not read as the year 1 beside it.
    expect(otherDates).toEqual(['Jan 1, 1 BC', 'Jan 1, 1', 'Jun 1, 45']);
  });

  it('fails a date-time on a time axis whose day the calendar does not have, naming the series and the point', () => {
    const payload = (xs: string[]) => ({ render: { x_axis: { type: 'time' as const }, series: [{ name: 'A', type: 'line' as const }, { name: 'B', type: 'line' as const }] }, data: { series: [{ name: 'A', points: [{ x: '2026-11-09T10:00:00Z', y: 1 }] }, { name: 'B', points: xs.map((x) => ({ x, y: 1 })) }] } });
    const baseline = payload(['2026-02-28T10:00:00Z']);
    expect(checkCartesian(baseline.render, baseline.data)).toBeNull();
    const withFeb30 = payload(['2026-02-28T10:00:00Z', '2026-02-30T10:00:00Z']);
    expect(checkCartesian(withFeb30.render, withFeb30.data)).toBe(
      'cartesian_chart: series 1 point 1 needs an ISO 8601 date-time, a YYYY-MM-DD date or epoch milliseconds',
    );
  });

  it('names the day on time ticks that cross a midnight within two days', () => {
    const data: CartesianData = { series: [{ name: 'A', points: [{ x: '2026-11-09T22:00:00Z', y: 1 }, { x: '2026-11-10T02:00:00Z', y: 2 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'A', type: 'line' }] }, data }} />);
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent?.replace(/\s/g, ' ') ?? '');
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.every((tick) => /^Nov \d{1,2}, \d{1,2}:\d{2} [AP]M$/.test(tick))).toBe(true);
  });

  it('shows days delivered as UTC or as local midnights by their date in zones behind and ahead of UTC', () => {
    vi.stubEnv('TZ', 'America/New_York');
    try {
      const days = (label: string, xs: string[]) => {
        const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'A', type: 'line' }] }, data: { series: [{ name: 'A', points: xs.map((x, i) => ({ x, y: i + 1 })) }] } }} label={label} />);
        const rows = within(alternative(label)).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.textContent);
        const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');
        return { rows, ticks };
      };
      const utc = days('UTC days', ['2026-10-01T00:00:00Z', '2026-10-02T00:00:00Z']);
      expect(utc.rows).toEqual(['Oct 1, 20261', 'Oct 2, 20262']);
      expect(utc.ticks.length).toBeGreaterThan(0);
      expect(utc.ticks.every((tick) => /^Oct [12], 2026$/.test(tick))).toBe(true);
      // 04:00Z is a New York midnight in October.
      expect(days('Local days', ['2026-10-01T04:00:00Z', '2026-10-02T04:00:00Z']).rows).toEqual(['Oct 1, 20261', 'Oct 2, 20262']);
      // Ahead of UTC a local midnight falls on the UTC day before, so local days must be read in the local zone.
      vi.stubEnv('TZ', 'Asia/Tokyo');
      const tokyo = days('Tokyo days', ['2026-09-30T15:00:00Z', '2026-10-01T15:00:00Z']);
      expect(tokyo.rows).toEqual(['Oct 1, 20261', 'Oct 2, 20262']);
      expect(tokyo.ticks.length).toBeGreaterThan(0);
      expect(tokyo.ticks.every((tick) => /^Oct [12], 2026$/.test(tick))).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('draws a line on a log axis straight on that scale where it passes another series\' x, on either y axis', () => {
    const data: CartesianData = { series: [{ name: 'A', points: [{ x: 0, y: 10 }, { x: 2, y: 1000 }] }, { name: 'B', points: [{ x: 1, y: 50 }] }] };
    const renders: CartesianRender[] = [
      { x_axis: { type: 'value' }, y_axis: { type: 'log' }, series: [{ name: 'A', type: 'line' }, { name: 'B', type: 'line' }] },
      { x_axis: { type: 'value' }, y_axis_secondary: { type: 'log' }, series: [{ name: 'A', type: 'line', y_axis: 'secondary' }, { name: 'B', type: 'line' }] },
    ];
    for (const render_ of renders) {
      const { container, unmount } = render(<CartesianChart payload={{ render: render_, data }} />);
      // The points of A's curve: its start, then the end of each segment.
      const d = container.querySelector('.recharts-line-curve')?.getAttribute('d') ?? '';
      const points = [d.slice(1).split(/[LC]/)[0], ...d.split(/[LC]/).slice(1).map((segment) => segment.trim().split(/[ ,]+/).slice(-2).join(','))].map((pair) => pair.split(',').map(Number));
      expect(points).toHaveLength(3);
      // 100 at the middle x sits halfway between 10 and 1000 on a log scale.
      expect(points[1][1]).toBeCloseTo((points[0][1] + points[2][1]) / 2, 0);
      unmount();
    }
  });

  it('keeps a line on a log axis drawn between values whose ratio is beyond the largest number', () => {
    const data: CartesianData = { series: [{ name: 'A', points: [{ x: 0, y: 1e-200 }, { x: 2, y: 1e200 }] }, { name: 'B', points: [{ x: 1, y: 1 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value' }, y_axis: { type: 'log' }, series: [{ name: 'A', type: 'line' }, { name: 'B', type: 'line' }] }, data }} />);
    const d = container.querySelector('.recharts-line-curve')?.getAttribute('d') ?? '';
    expect(d.split(/[LC]/).length - 1).toBe(2);
    expect(d).not.toMatch(/NaN|Infinity/);
  });

  it('shows ISO times of a scatter chart as localized dates and times in its text alternative', () => {
    render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'A', type: 'scatter' }] }, data: { series: [{ name: 'A', points: [{ x: '2026-11-09T12:00:00Z', y: 1 }] }] } }} label="Times" />);
    const rows = within(alternative('Times')).getAllByRole('row', { hidden: true });
    expect(rows[1].textContent?.replace(/\s/g, ' ')).toBe('ANov 9, 2026, 12:00 PM1');
  });

  it('keeps every point of a series that repeats an x', () => {
    render(<CartesianChart payload={{ render: {}, data: { series: [{ name: 'A', points: [{ x: 'Mon', y: 1 }, { x: 'Mon', y: 2 }] }] } }} label="Repeats" />);
    const rows = within(alternative('Repeats')).getAllByRole('row', { hidden: true });
    expect(rows.map((row) => row.textContent)).toEqual(['xA', 'Mon1', 'Mon2']);
  });

  it('formats a scatter series on the secondary axis by that axis', () => {
    const data: CartesianData = { series: [{ name: 'Share', points: [{ x: 1, y: 0.5 }] }, { name: 'Load', points: [{ x: 2, y: 40 }] }] };
    render(
      <CartesianChart
        payload={{ render: { x_axis: { type: 'value' }, series: [{ name: 'Share', type: 'scatter' }, { name: 'Load', type: 'scatter', y_axis: 'secondary' }], y_axis_secondary: { unit: ' rps' } }, value_format: { value_type: 'percent' }, data }}
        label="Spread"
      />,
    );
    const rows = within(alternative('Spread')).getAllByRole('row', { hidden: true });
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(['Share150%', 'Load240 rps']);
  });

  it('writes at most max_decimals fraction digits in the value ticks and the text alternative, a whole number with none', () => {
    const data: CartesianData = { series: [{ name: 'Hours', points: [{ x: 'Mon', y: 47.25 }, { x: 'Tue', y: 1234 }] }] };
    render(<CartesianChart payload={{ render: { series: [{ name: 'Hours', type: 'bar' }] }, value_format: { value_type: 'number', max_decimals: 1 }, data }} label="Hours" />);
    const rows = within(alternative('Hours')).getAllByRole('row', { hidden: true });
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(['Mon47.3', 'Tue1,234']);
    cleanup();
    const small: CartesianData = { series: [{ name: 'Hours', points: [{ x: 'Mon', y: 0.4 }, { x: 'Tue', y: 1.25 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Hours', type: 'bar' }] }, value_format: { value_type: 'number', max_decimals: 1 }, data: small }} label="Hours" />);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    // The ticks stand at 0, 0.35, 0.7, 1.05 and 1.4; each label is the tick rounded to the cap.
    expect(ticks).toEqual(['0', '0.4', '0.7', '1.1', '1.4']);
    const smallRows = within(alternative('Hours')).getAllByRole('row', { hidden: true });
    expect(smallRows.slice(1).map((row) => row.textContent)).toEqual(['Mon0.4', 'Tue1.3']);
  });

  it.each([
    ['bar', 'vertical'],
    ['line', 'vertical'],
    ['area', 'vertical'],
    ['bar', 'horizontal'],
    ['line', 'horizontal'],
    ['area', 'horizontal'],
    ['scatter', 'vertical'],
    ['scatter on a value x axis', 'vertical'],
  ] as const)('draws only whole value ticks for max_decimals 0 on a small range, %s %s', (type, orientation) => {
    const onValues = type === 'scatter on a value x axis';
    const data: CartesianData = { series: [{ name: 'Runs', points: [{ x: onValues ? 1 : 'Mon', y: 0.4 }, { x: onValues ? 2 : 'Tue', y: 1.6 }] }] };
    const options: CartesianRender = type === 'scatter on a value x axis' ? { x_axis: { type: 'value' }, series: [{ name: 'Runs', type: 'scatter' }] } : { orientation, series: [{ name: 'Runs', type }] };
    const { container } = render(<CartesianChart payload={{ render: options, value_format: { value_type: 'number', max_decimals: 0 }, data }} label="Runs" />);
    const axis = orientation === 'vertical' ? 'yAxis' : 'xAxis';
    const ticks = [...container.querySelectorAll(`.recharts-${axis}-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => tick.textContent);
    expect(ticks.length).toBeGreaterThan(1);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
  });

  // Without `x_axis.value_format` the value x axis writes plain numbers, as the schema says; with a format its ticks
  // are compact, as the y ticks are. Compact notation turned years 2020 to 2026 into five ticks that all read 2K.
  it('writes plain x ticks on a value axis without a value format, and compact ones with it', () => {
    const data: CartesianData = { series: [{ name: 'Years', points: [2020, 2022, 2024, 2026].map((x) => ({ x, y: 1 })) }] };
    const ticksOf = (value_format?: NonNullable<CartesianRender['x_axis']>['value_format']) => {
      const { container, unmount } = render(
        <CartesianChart payload={{ render: { x_axis: { type: 'value', ...(value_format ? { value_format } : {}) }, series: [{ name: 'Years', type: 'scatter' }] }, data }} />,
      );
      const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');
      unmount();
      return ticks;
    };
    const plain = ticksOf();
    expect(plain.length).toBeGreaterThan(1);
    expect(new Set(plain).size, plain.join(' ')).toBe(plain.length);
    for (const tick of plain) expect(tick, `plain number: ${tick}`).toMatch(/^-?[\d,]+$/);
    const compact = ticksOf({ value_type: 'number' });
    expect(compact.length).toBeGreaterThan(1);
    // Compact as the y ticks are: it rounds, so close years may share a label, and none is a plain number.
    expect(compact.join(' '), `compact ticks: ${compact.join(' ')}`).toMatch(/K|M|B/);
  });

  const seriesOf = (name: string, ys: number[], x: (at: number) => string | number = (at) => `d${at}`): CartesianSeriesData['series'][number] => ({ name, points: ys.map((y, at) => ({ x: x(at), y })) });
  it.each<[string, CartesianRender, CartesianSeriesData['series'], 'xAxis' | 'yAxis', string[]]>([
    ['bars below 1', { series: [{ name: 'A', type: 'bar' }] }, [seriesOf('A', [0.2, 0.6])], 'yAxis', ['0', '1']],
    ['horizontal bars below 1', { orientation: 'horizontal', series: [{ name: 'A', type: 'bar' }] }, [seriesOf('A', [0.2, 0.6])], 'xAxis', ['0', '1']],
    ['negative bars above -1', { series: [{ name: 'A', type: 'bar' }] }, [seriesOf('A', [-0.2, -0.6])], 'yAxis', ['-1', '0']],
    ['scatter below 1 on a value x axis', { x_axis: { type: 'value' }, series: [{ name: 'A', type: 'scatter' }] }, [seriesOf('A', [0.2, 0.6], (at) => at)], 'yAxis', ['0', '1']],
    ['a bar stack that sums to 1.3', { series: [{ name: 'A', type: 'bar', stack_group: 'g' }, { name: 'B', type: 'bar', stack_group: 'g' }] }, [seriesOf('A', [0.6, 0.1]), seriesOf('B', [0.7, 0.1])], 'yAxis', ['0', '1', '2']],
    ['bars up to 7', { series: [{ name: 'A', type: 'bar' }] }, [seriesOf('A', [3, 7])], 'yAxis', ['0', '2', '4', '6', '8']],
  ])('keeps the whole value ticks of max_decimals 0 to the span of the values, %s', (_, options, series, axis, expected) => {
    const { container } = render(<CartesianChart payload={{ render: options, value_format: { value_type: 'number', max_decimals: 0 }, data: { series } }} label="Runs" />);
    const ticks = [...container.querySelectorAll(`.recharts-${axis}-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => tick.textContent);
    expect(ticks).toEqual(expected);
  });

  // `decimals` 0 is a cap of no fraction digits like `max_decimals` 0, and gets its whole ticks: without them the
  // compact ticks of 0 to 2000 read 0 500 1K 2K 2K, 1,500 and 2,000 rounded onto one label.
  it('keeps the whole value ticks of decimals 0 distinct, as max_decimals 0 does', () => {
    const data: CartesianData = { series: [{ name: 'Runs', points: [{ x: 'Mon', y: 0 }, { x: 'Tue', y: 2000 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, value_format: { value_type: 'number', decimals: 0 }, data }} label="Runs" />);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    expect(ticks.length).toBeGreaterThan(1);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
    for (const tick of ticks) expect(tick, `${tick} names a whole number`).toMatch(/^-?[\d,]+$/);
  });

  // 0 to 2000 and 0 to 3000 take five whole ticks that compact notation rounds to the same thousand (2K twice), which
  // the whole-tick promise of `max_decimals` 0 rules out: no two labels round to one number.
  it.each<[string, CartesianRender, CartesianSeriesData]>([
    ['bars', { series: [{ name: 'Runs', type: 'bar' }] }, { series: [seriesOf('Runs', [0, 2000])] }],
    ['a line', { series: [{ name: 'Runs', type: 'line' }] }, { series: [seriesOf('Runs', [0, 3000])] }],
    ['scatter', { x_axis: { type: 'value' }, series: [{ name: 'Runs', type: 'scatter' }] }, { series: [{ name: 'Runs', points: [{ x: 0, y: 0 }, { x: 1, y: 2000 }] }] }],
  ])('keeps the compact value ticks of max_decimals 0 distinct in the thousands, %s on the primary axis', (_, options, data) => {
    const { container } = render(<CartesianChart payload={{ render: options, value_format: { value_type: 'number', max_decimals: 0 }, data }} label="Runs" />);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    expect(ticks.length).toBeGreaterThan(1);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
  });

  it('writes a compound duration as its two largest parts in the value ticks and the text alternative', () => {
    const data: CartesianData = { series: [{ name: 'Lead time', points: [{ x: 'Mon', y: 52 }, { x: 'Tue', y: 3.5 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Lead time', type: 'bar' }] }, value_format: { value_type: 'duration', unit: 'h', compound: true }, data }} label="Lead time" />);
    const rows = within(alternative('Lead time')).getAllByRole('row', { hidden: true });
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(['Mon2d 4h', 'Tue3h 30m']);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    expect(ticks).toEqual(['0', '15h', '1d 6h', '1d 21h', '2d 12h']);
  });

  // A compound duration rounds every part to a whole unit, so a fractional tick repeats a neighbour's label
  // (1.5 s and 2 s both read 2s) or names a value no tick stands at (1s at 1.3 s). The axis draws whole ticks
  // of its unit instead, which name a whole unit and read in the two largest parts, as a wide span's ticks
  // do: a tick at 25000 s reads 6h 57m, not the exact value its tick stands at. Labels stay apart while the
  // span is wide against the smallest part shown; a narrow span far from zero can repeat (86400 to 86402 s
  // all read 1d).
  const secondsOf = (label: string) =>
    // The zero tick of a duration axis is a bare 0 (a zero has no unit), which names a whole second.
    label === '0' ? 0 : label
      .split(' ')
      .reduce((seconds, part) => seconds + Number(part.slice(0, -1)) * ({ d: 86_400, h: 3_600, m: 60, s: 1 })[part.slice(-1) as 'd' | 'h' | 'm' | 's'], 0);
  /** A compound duration label in its milliseconds: below a second the formatter writes whole milliseconds. */
  const msOf = (label: string) => (label.endsWith('ms') ? Number(label.slice(0, -2)) : secondsOf(label) * 1000);
  it.each<[string, 'xAxis' | 'yAxis', CartesianRender, CartesianData]>([
    ['bars over 0 to 2 s', 'yAxis', { series: [{ name: 'Latency', type: 'bar' }] }, { series: [{ name: 'Latency', points: [{ x: 'Mon', y: 2 }] }] }],
    ['bars over 0 to 2.6 s', 'yAxis', { series: [{ name: 'Latency', type: 'bar' }] }, { series: [{ name: 'Latency', points: [{ x: 'Mon', y: 2.6 }] }] }],
    ['horizontal bars over 0 to 2 s', 'xAxis', { orientation: 'horizontal', series: [{ name: 'Latency', type: 'bar' }] }, { series: [{ name: 'Latency', points: [{ x: 'Mon', y: 2 }] }] }],
    ['scatter on a value x axis over 0.3 to 2.6 s', 'yAxis', { x_axis: { type: 'value' }, series: [{ name: 'Latency', type: 'scatter' }] }, { series: [{ name: 'Latency', points: [{ x: 1, y: 0.3 }, { x: 2, y: 2.6 }] }] }],
  ])('draws whole ticks of its unit on a compound duration axis for %s', (_, axisName, options, data) => {
    const { container } = render(<CartesianChart payload={{ render: options, value_format: { value_type: 'duration', unit: 's', compound: true }, data }} label="Latency" />);
    const ticks = [...container.querySelectorAll(`.recharts-${axisName}-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => tick.textContent ?? '');
    expect(ticks.length).toBeGreaterThan(1);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
    for (const tick of ticks) expect(Number.isInteger(secondsOf(tick)), `${tick} names a whole second`).toBe(true);
  });

  it('draws whole millisecond ticks on a compound duration axis over 0 to 3 ms', () => {
    const data: CartesianData = { series: [{ name: 'Latency', points: [{ x: 'Mon', y: 3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Latency', type: 'bar' }] }, value_format: { value_type: 'duration', unit: 'ms', compound: true }, data }} label="Latency" />);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');
    expect(ticks.length).toBeGreaterThan(1);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
  });

  // A whole-second tick can stand past the data: getNiceTickValues over 0..2400 ms in seconds takes 0, 1 s, 2 s and
  // 3 s, and 3 s is past the highest value, as over the neighbouring spans of 2000 and 3000 ms. Every axis that
  // takes the whole-second ticks takes their extent as its domain (on the primary axis of a composed chart Recharts
  // 3.10.1 takes a number axis's explicit ticks as its domain when no domain is set, and the value x axis and the
  // scatter's axes are given it), so the ticks cover the
  // values and none is drawn past the plot's edge. The place of a label along its axis is the one coordinate the
  // axis positions it by, so the guard here is that no drawn label leaves the plot, no two labels share a text, and
  // each label stands where its value puts it.
  const plotOf = (container: HTMLElement) => {
    const rect = container.querySelector('clipPath rect');
    const left = Number(rect?.getAttribute('x'));
    const top = Number(rect?.getAttribute('y'));
    return { left, top, right: left + Number(rect?.getAttribute('width')), bottom: top + Number(rect?.getAttribute('height')) };
  };
  /** The tick labels of an axis, each checked to lie in the plot and to stand at the place its value puts it. */
  const tickPlacesOf = (container: HTMLElement, axisName: 'xAxis' | 'yAxis') => {
    const plot = plotOf(container);
    const places = [...container.querySelectorAll(`.recharts-${axisName}-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => ({
      text: tick.textContent ?? '',
      along: axisName === 'yAxis' ? Number(tick.getAttribute('y')) : Number(tick.getAttribute('x')),
    }));
    expect(places.length, places.map((place) => place.text).join(' ')).toBeGreaterThan(1);
    expect(new Set(places.map((place) => place.text)).size, places.map((place) => place.text).join(' ')).toBe(places.length);
    const low = axisName === 'yAxis' ? plot.top : plot.left;
    const high = axisName === 'yAxis' ? plot.bottom : plot.right;
    for (const place of places) {
      expect(place.along, `${place.text} at ${place.along} is inside ${low} to ${high}`).toBeGreaterThanOrEqual(low);
      expect(place.along, `${place.text} at ${place.along} is inside ${low} to ${high}`).toBeLessThanOrEqual(high);
    }
    // The places grow with the values at one rate, so a label drawn at another's place (a 3 s pulled back to where
    // 2.4 s is) fails: it breaks the rate of the labels between the first and the last.
    const first = places[0];
    const last = places[places.length - 1];
    for (const place of places) {
      const expected = first.along + ((msOf(place.text) - msOf(first.text)) / (msOf(last.text) - msOf(first.text))) * (last.along - first.along);
      expect(place.along, `${place.text} at ${place.along}, its value puts it at ${expected}`).toBeGreaterThanOrEqual(expected - 1);
      expect(place.along, `${place.text} at ${place.along}, its value puts it at ${expected}`).toBeLessThanOrEqual(expected + 1);
    }
    return places;
  };
  /** Each axis the whole-second ticks are drawn on, with the data that spans the table's span in ms from 0 on it. */
  const wholeSecondCases: [string, 'xAxis' | 'yAxis', CartesianRender, (span: number) => CartesianData][] = [
    ['the primary y axis with bars', 'yAxis', { series: [{ name: 'Latency', type: 'bar' }] }, (span) => ({ series: [{ name: 'Latency', points: [{ x: 'Mon', y: span }] }] })],
    ['the y axis of a scatter', 'yAxis', { x_axis: { type: 'value' }, series: [{ name: 'Latency', type: 'scatter' }] }, (span) => ({ series: [{ name: 'Latency', points: [{ x: 1, y: 0 }, { x: 2, y: span }] }] })],
    ['the value x axis of a scatter', 'xAxis', { x_axis: { type: 'value', value_format: { value_type: 'duration', unit: 'ms', compound: true } }, series: [{ name: 'Runs', type: 'scatter' }] }, (span) => ({ series: [{ name: 'Runs', points: [{ x: 0, y: 1 }, { x: span, y: 2 }] }] })],
    ['the value x axis of a composed chart', 'xAxis', { x_axis: { type: 'value', value_format: { value_type: 'duration', unit: 'ms', compound: true } }, series: [{ name: 'Runs', type: 'line' }] }, (span) => ({ series: [{ name: 'Runs', points: [{ x: 0, y: 1 }, { x: span, y: 2 }] }] })],
  ];
  type WholeSecondCase = [number, string, 'xAxis' | 'yAxis', CartesianRender, (span: number) => CartesianData];
  it.each(
    [2000, 2400, 3000].flatMap((span): WholeSecondCase[] => wholeSecondCases.map(([name, axisName, options, dataOf]): WholeSecondCase => [span, name, axisName, options, dataOf])),
  )('keeps every whole-second tick of 0 to %i ms inside the plot, each at its place, on %s', (span, _case, axisName, options, dataOf) => {
    const { container } = render(
      <CartesianChart
        payload={{ render: options, ...(axisName === 'yAxis' ? { value_format: { value_type: 'duration', unit: 'ms', compound: true } as ValueFormat } : {}), data: dataOf(span) }} label="Latency"
      />,
    );
    const places = tickPlacesOf(container, axisName);
    // A compound duration in ms writes anything from 1 s up in whole seconds, the coarsest part it shows: whole
    // milliseconds step two ticks onto one label (0..2000 ms read 0ms 500ms 1s 2s 2s). Below a second the ticks stay
    // whole milliseconds, so this holds on every span here, and each of them reaches a second. The zero tick is a
    // bare 0, as on every duration axis.
    for (const place of places) expect(place.text === '0' || /^[0-9]+s$/.test(place.text), `${place.text} names a whole second`).toBe(true);
  });

  // compound_from moves the unit the labels land on off the axis's own one: with compound_from min the labels of a
  // millisecond axis land on whole seconds, so whole-millisecond ticks put two of them on one label (0..2400 ms
  // read 0 1s 1s 2s 2s). The axis steps the unit the labels land on instead.
  it('draws whole ticks of the unit the labels land on for compound_from min', () => {
    const data: CartesianData = { series: [{ name: 'Latency', points: [{ x: 'Mon', y: 2400 }] }] };
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Latency', type: 'bar' }] }, value_format: { value_type: 'duration', unit: 'ms', compound: true, compound_from: 'min' }, data }} label="Latency" />,
    );
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');
    expect(ticks.length, ticks.join(' ')).toBeGreaterThan(1);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
  });

  // A span a little over a second that sits on no whole second, such as 1200 to 2300 ms, holds one whole-second tick
  // (2s) alone: an axis that kept only the ticks the span holds would draw the single label 2s and measure its room
  // by it. Every axis that takes the whole-second ticks takes their extent as its domain instead, so all of them are
  // drawn, none lands outside the plot, and each label stands where its value puts it.
  it.each<[string, 'xAxis' | 'yAxis', CartesianRender, CartesianData]>([
    ['the value x axis of a scatter', 'xAxis', { x_axis: { type: 'value', value_format: { value_type: 'duration', unit: 'ms', compound: true } }, series: [{ name: 'Runs', type: 'scatter' }] }, { series: [{ name: 'Runs', points: [{ x: 1200, y: 1 }, { x: 2300, y: 2 }] }] }],
    ['the value x axis of a composed chart', 'xAxis', { x_axis: { type: 'value', value_format: { value_type: 'duration', unit: 'ms', compound: true } }, series: [{ name: 'Runs', type: 'line' }] }, { series: [{ name: 'Runs', points: [{ x: 1200, y: 1 }, { x: 2300, y: 2 }] }] }],
    ['the y axis of a scatter', 'yAxis', { x_axis: { type: 'value' }, series: [{ name: 'Latency', type: 'scatter' }] }, { series: [{ name: 'Latency', points: [{ x: 1, y: 1200 }, { x: 2, y: 2300 }] }] }],
    // The primary y axis with bars is not here: its explicit ticks were its domain before this fix too, so the case cannot fail without the fix.
  ])('draws every whole-second tick of 1200 to 2300 ms on %s, not the one the span holds', (_, axisName, options, data) => {
    const { container } = render(
      <CartesianChart
        payload={{ render: options, ...(axisName === 'yAxis' ? { value_format: { value_type: 'duration', unit: 'ms', compound: true } as ValueFormat } : {}), data }} label="Latency"
      />,
    );
    tickPlacesOf(container, axisName);
  });

  // A fractional x tick rounds onto a neighbour's label under a format that shows whole values only: x 7 to 9 drew
  // 7, 8, 8, 9, 9. The value x axis takes the whole-tick path of the y axis for such a format.
  it.each<[string, NonNullable<CartesianRender['x_axis']>['value_format'], number[]]>([
    ['max_decimals 0', { value_type: 'number', max_decimals: 0 }, [7, 9]],
    ['decimals 0', { value_type: 'number', decimals: 0 }, [7, 9]],
    ['a compound duration', { value_type: 'duration', unit: 's', compound: true }, [0, 2]],
  ])('draws whole x ticks on a value axis for a format of %s', (_case, value_format, [low, high]) => {
    const data: CartesianData = { series: [{ name: 'Runs', points: [low, high].map((x) => ({ x, y: 1 })) }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', value_format }, series: [{ name: 'Runs', type: 'scatter' }] }, data }} />);
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');
    expect(ticks.length).toBeGreaterThan(1);
    expect(new Set(ticks).size, ticks.join(' ')).toBe(ticks.length);
    if (value_format?.value_type === 'duration') for (const tick of ticks) expect(Number.isInteger(secondsOf(tick)), `${tick} names a whole second`).toBe(true);
    else for (const tick of ticks) expect(tick, `${tick} names a whole number`).toMatch(/^-?\d+$/);
  });

  it('shows the empty state and its own cannot-be-shown state', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<CartesianChart payload={{ render: {}, data: { series: [] } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
    unmount();
    const { unmount: unmountValue } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value' } }, data: DATA }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    unmountValue();
    // The two checks the log axis and the time range add reach the same state and the console.
    const errors = vi.mocked(console.error);
    errors.mockClear();
    const { unmount: unmountLog } = render(<CartesianChart payload={{ render: { y_axis: { type: 'log' }, series: [{ name: 'a', type: 'line' }] }, data: { series: [{ name: 'a', points: [{ x: 'Mon', y: 0 }] }] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    unmountLog();
    render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'a', type: 'line' }] }, data: { series: [{ name: 'a', points: [{ x: 1e20, y: 1 }] }] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(errors.mock.calls.map((call) => String(call[0]))).toEqual([expect.stringContaining('needs a y above zero'), expect.stringContaining('needs an ISO 8601')]);
  });

  it('switches to the data view and back with drill-down on', async () => {
    const user = userEvent.setup();
    render(<CartesianChart payload={{ render: { ...RENDER, drill_down: true }, data: DATA }} label="Orders per day" />);
    // The label names the view the button opens, so the button carries no pressed state.
    expect(screen.getByRole('button', { name: 'Show data' }).hasAttribute('aria-pressed')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    expect(await screen.findByRole('region', { name: 'Data of Orders per day' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show chart' }).hasAttribute('aria-pressed')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Show chart' }));
    expect(screen.queryByRole('region', { name: 'Data of Orders per day' })).toBeNull();
  });

  it('opens the data view with the clicked point\'s row picked, counting the points of earlier series', async () => {
    const user = userEvent.setup();
    const scatter: CartesianData = { series: [{ name: 'A', points: [{ x: 1, y: 2 }, { x: 2, y: 3 }] }, { name: 'B', points: [{ x: 5, y: 8 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value' }, series: [{ name: 'A', type: 'scatter' }, { name: 'B', type: 'scatter' }], drill_down: true }, data: scatter }} label="Spread" />);
    const marks = container.querySelectorAll('.recharts-scatter-symbol');
    expect(marks).toHaveLength(3);
    await user.click(marks[2]);
    const region = await screen.findByRole('region', { name: 'Data of Spread' });
    expect(await within(region).findByText('B', { selector: '[aria-current="true"]' })).toBeTruthy();
  });

  it('opens the data view with the clicked bar\'s row picked', async () => {
    const user = userEvent.setup();
    const { container } = render(<CartesianChart payload={{ render: { ...RENDER, drill_down: true }, data: DATA }} label="Orders per day" />);
    const bars = container.querySelectorAll('.recharts-bar-rectangle');
    await user.click(bars[1].querySelector('path') ?? bars[1]);
    const region = await screen.findByRole('region', { name: 'Data of Orders per day' });
    expect(await within(region).findByText('Tue', { selector: '[aria-current="true"]' })).toBeTruthy();
  });

  it('drops a pick when new values arrive, so no other point is opened in its place', async () => {
    const user = userEvent.setup();
    const scatter = (y: number): CartesianData => ({ series: [{ name: 'A', points: [{ x: 1, y }, { x: 2, y: 3 }] }] });
    const props = (y: number) => ({ render: { x_axis: { type: 'value' as const }, series: [{ name: 'A', type: 'scatter' as const }], drill_down: true }, data: scatter(y) });
    const { container, rerender } = render(<CartesianChart payload={props(2)} label="Live" />);
    await user.click(container.querySelectorAll('.recharts-scatter-symbol')[1]);
    const region = await screen.findByRole('region', { name: 'Data of Live' });
    // The picked row (x 2) is marked in its first cell, which holds the series name.
    expect(await within(region).findByText('A', { selector: '[aria-current="true"]' })).toBeTruthy();
    rerender(<CartesianChart payload={props(5)} label="Live" />);
    await within(await screen.findByRole('region', { name: 'Data of Live' })).findByText('5');
    expect(document.querySelector('[aria-current="true"]')).toBeNull();
  });

  it('keeps the data view and its sort when a new language renames its headings', async () => {
    const user = userEvent.setup();
    const payload = { render: { x_axis: { type: 'value' as const }, series: [{ name: 'A', type: 'scatter' as const }], drill_down: true }, data: { series: [{ name: 'A', points: [{ x: 1, y: 2 }, { x: 2, y: 3 }] }] } };
    const german: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, columns: { ...DEFAULT_WIDGET_TEXTS.columns, series: 'Reihe', y: 'Wert' } };
    const { rerender } = render(<CartesianChart payload={payload} label="Live" />);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Live' });
    await user.click(within(region).getAllByRole('button', { name: /sorting of 'y'/ })[0]);
    const ys = () => within(region).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[2].textContent);
    await vi.waitFor(() => expect(ys()).toEqual(['3', '2']));
    rerender(<CartesianChart payload={payload} label="Live" locale="de" texts={german} />);
    await vi.waitFor(() => expect(within(region).getByRole('columnheader', { name: /Wert/ }).getAttribute('aria-sort')).toBe('descending'));
    expect(ys()).toEqual(['3', '2']);
  });

  it('labels the ticks of a value axis with many points, where tick_labels every has no categories to thin', () => {
    // 100 points on a 640px chart: a category step would keep only every 11th of the axis's few number ticks.
    const many: CartesianData = { series: [{ name: 'A', points: Array.from({ length: 100 }, (_, index) => ({ x: index, y: index % 7 })) }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', tick_labels: 'every' }, series: [{ name: 'A', type: 'line' }] }, data: many }} />);
    expect(container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value').length).toBeGreaterThan(2);
  });

  describe('long category names', () => {
    const LONG = [
      'Customer onboarding service', 'Payments reconciliation worker', 'Identity and access gateway', 'Search indexing pipeline',
      'Mobile push notification relay', 'Storage lifecycle manager', 'Messaging fan-out broker', 'Reports export scheduler',
      'Support ticket triage bot', 'Platform configuration store', 'Data warehouse loader', 'Security audit collector',
    ];
    /** The category ticks of a bar chart of `labels`: the text each shows and the full name its title carries, if any. */
    const ticksOf = (labels: string[], extra: Partial<CartesianRender> = {}, axis = extra.orientation === 'horizontal' ? 'yAxis' : 'xAxis') => {
      const data: CartesianData = { series: [{ name: 'A', points: labels.map((x, index) => ({ x, y: index + 1 })) }] };
      const { container, unmount } = render(<CartesianChart payload={{ render: { series: [{ name: 'A', type: 'bar' }], ...extra }, data }} />);
      const ticks = [...container.querySelectorAll(`.recharts-${axis}-tick-labels .recharts-cartesian-axis-tick-label`)].map((tick) => ({
        shown: tick.querySelector('.recharts-cartesian-axis-tick-value')?.textContent ?? '',
        full: tick.querySelector('title')?.textContent ?? null,
      }));
      unmount();
      return ticks;
    };

    it.each([['auto', {}], ['every', { x_axis: { tick_labels: 'every' as const } }]])(
      'labels each of 12 long names on an upright chart (tick_labels %s), cut to its slot, with the full name on hover',
      (_mode, extra) => {
        const ticks = ticksOf(LONG, extra);
        expect(ticks).toHaveLength(12);
        // The 640px test chart gives each of 12 categories about 49px: 6 characters, the last an ellipsis.
        expect(ticks.map((tick) => tick.shown)).toEqual(LONG.map((name) => `${Array.from(name).slice(0, 5).join('').trimEnd()}\u2026`));
        expect(ticks.map((tick) => tick.full)).toEqual(LONG);
      },
    );

    it('keeps a name that fits its slot whole, with no title', () => {
      expect(ticksOf(['Web', 'Data', 'Infra'])).toEqual([
        { shown: 'Web', full: null },
        { shown: 'Data', full: null },
        { shown: 'Infra', full: null },
      ]);
    });

    it('labels every 2nd of 24 names when a slot cannot hold a short label, each cut to the room of two slots', () => {
      const long = Array.from({ length: 24 }, (_, index) => `Category number ${String(index).padStart(3, '0')}`);
      const ticks = ticksOf(long, { x_axis: { tick_labels: 'every' } });
      expect(ticks.map((tick) => tick.full)).toEqual(long.filter((_, index) => index % 2 === 0));
      expect(ticks.every((tick) => tick.shown.endsWith('\u2026') && Array.from(tick.shown).length >= 5)).toBe(true);
    });

    it('cuts a name longer than a third of a horizontal chart beside the plot, on one line, with the full name on hover', () => {
      const name = 'A very long category name that takes far more room than a third of the chart';
      const ticks = ticksOf([name, 'Short'], { orientation: 'horizontal', x_axis: { type: 'category' } });
      expect(ticks).toHaveLength(2);
      expect(ticks[0].full).toBe(name);
      expect(ticks[0].shown.endsWith('\u2026')).toBe(true);
      // A third of the 640px chart, less the gap: about 30 characters.
      expect(Array.from(ticks[0].shown).length).toBeLessThanOrEqual(31);
      expect(ticks[1]).toEqual({ shown: 'Short', full: null });
    });

    it('cuts a turned name to a third of the chart height, with the full name on hover', () => {
      const name = 'A very long category name that would make the turned axis taller than the plot itself';
      const [tick] = ticksOf([name], { x_axis: { tick_angle: -45 } });
      expect(tick.full).toBe(name);
      expect(tick.shown.endsWith('\u2026')).toBe(true);
      // 320 / 3 less the axis gap, along a 45 degree line: about 20 characters.
      expect(Array.from(tick.shown).length).toBeLessThan(25);
    });
  });

  // A guard on cost: it counts JSON.stringify calls on the values table, the content key the shell and the data view use.
  it('builds the values key only with drill-down on, and once per render with the data view open', async () => {
    const user = userEvent.setup();
    const stringify = vi.spyOn(JSON, 'stringify');
    // Counted by shape: the values key stringifies the rows, an array of rows; the data view's own headings key is an array of strings and is not counted.
    const tableCalls = () => stringify.mock.calls.filter(([value]) => Array.isArray(value) && value.length > 0 && value.every(Array.isArray)).length;
    const { rerender } = render(<CartesianChart payload={{ render: RENDER, data: DATA }} label="Orders per day" />);
    rerender(<CartesianChart payload={{ render: RENDER, data: DATA }} label="Orders per day" />);
    expect(tableCalls()).toBe(0);
    rerender(<CartesianChart payload={{ render: { ...RENDER, drill_down: true }, data: DATA }} label="Orders per day" />);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    await screen.findByRole('region', { name: 'Data of Orders per day' });
    stringify.mockClear();
    rerender(<CartesianChart payload={{ render: { ...RENDER, drill_down: true }, data: DATA }} label="Orders per day" />);
    // The shell keys the values once; the open data view takes that key as its version and builds only the small headings key.
    expect(tableCalls()).toBe(1);
  });

  it('names the chart and the columns of its values from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, chart: 'Diagramm', columns: { series: 'Reihe', x: 'X-Wert', y: 'Y-Wert', label: 'Name', value: 'Wert', size: 'Groesse' } };
    const { unmount } = render(<CartesianChart payload={{ render: RENDER, data: DATA }} texts={texts} />);
    expect(within(alternative('Diagramm')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['X-Wert', 'Orders', 'Target']);
    unmount();
    const scatter: CartesianData = { series: [{ name: 'A', points: [{ x: 1, y: 2 }] }] };
    const { unmount: unmountScatter } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value' }, series: [{ name: 'A', type: 'scatter' }] }, data: scatter }} texts={texts} />);
    expect(within(alternative('Diagramm')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Reihe', 'X-Wert', 'Y-Wert']);
    unmountScatter();
    render(<PieChart payload={{ render: {}, data: { slices: [{ label: 'North', value: 3 }] } }} texts={texts} />);
    expect(within(alternative('Diagramm')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Name', 'Wert']);
  });

  it('draws no data view button and no clickable chart with drill-down off', () => {
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: DATA }} />);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(container.querySelector('.clickable')).toBeNull();
  });

  // The drill-down document contract, pinned before "host" joined the field: a document with true keeps the whole
  // Show data path, and one with false keeps none of it, whatever the field's type grows into.
  it('keeps the drill-down contract of the document: true shows the Show data path and opens the data view on a pick, false shows none', async () => {
    const user = userEvent.setup();
    const on = render(<CartesianChart payload={{ render: { ...RENDER, drill_down: true }, data: DATA }} label="Orders per day" />);
    expect(screen.getByRole('button', { name: 'Show data' })).toBeTruthy();
    const bars = on.container.querySelectorAll('.recharts-bar-rectangle');
    await user.click(bars[1].querySelector('path') ?? bars[1]);
    const region = await screen.findByRole('region', { name: 'Data of Orders per day' });
    expect(await within(region).findByText('Tue', { selector: '[aria-current="true"]' })).toBeTruthy();
    on.unmount();
    cleanup();
    const off = render(<CartesianChart payload={{ render: { ...RENDER, drill_down: false }, data: DATA }} label="Orders per day" />);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(off.container.querySelector('.clickable')).toBeNull();
    expect(off.container.querySelectorAll('.recharts-bar-rectangle path[tabindex="0"]')).toHaveLength(0);
    expect(screen.queryByRole('region', { name: 'Data of Orders per day' })).toBeNull();
  });

  // drill_down "host" (widget contract FEATURE, "Host pick of a mark"): the marks hand their picks to the host
  // through `pickMark`, and the widget draws no data view of its own.
  describe('drill_down "host"', () => {
    it('sends one pick of the clicked bar, though the bar and the chart both see the click, and draws no data view of its own', async () => {
      const user = userEvent.setup();
      const picks = vi.fn();
      const { container } = render(<CartesianChart payload={{ render: { ...RENDER, drill_down: 'host' }, data: DATA }} label="Orders per day" pickMark={picks} />);
      expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
      const bars = container.querySelectorAll('.recharts-bar-rectangle');
      await user.click(bars[1].querySelector('path') ?? bars[1]);
      await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
      expect(picks).toHaveBeenCalledWith({ row: 1, series: 0, values: ['Tue', 7, 10] });
      expect(screen.queryByRole('region', { name: 'Data of Orders per day' })).toBeNull();
    });

    it('picks the active mark with Enter and with Space from the keyboard, and holds the scroll of Space only when it picks', async () => {
      const user = userEvent.setup();
      const picks = vi.fn();
      render(<CartesianChart payload={{ render: { ...RENDER, drill_down: 'host' }, data: DATA }} label="Orders per day" pickMark={picks} />);
      const svg = screen.getByRole('figure', { name: 'Orders per day' }).querySelector<SVGElement>('svg.recharts-surface')!;
      svg.focus();
      await user.keyboard('{ArrowRight}');
      const scrollHeld = await pressAndHold(user, ' ');
      await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
      expect(picks).toHaveBeenCalledWith({ row: 1, values: ['Tue', 7, 10] });
      expect(scrollHeld).toBe(true);
      picks.mockClear();
      // Enter picks the active mark too, and takes its default while it does. The mark's activation does not survive
      // the press (the chart's own Enter ends the tooltip with it), so the pick is asserted on its own press.
      const enterHeld = await pressAndHold(user, 'Enter');
      await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
      expect(picks).toHaveBeenCalledWith({ row: 1, values: ['Tue', 7, 10] });
      expect(enterHeld).toBe(true);
    });

    /** Draws the chart under drill_down "host", moves to its second category and answers the picks of Space and of Enter there. */
    const keyboardPicksOf = async (options: CartesianRender, data: CartesianData) => {
      const user = userEvent.setup();
      const picks = vi.fn();
      const { container } = render(<CartesianChart payload={{ render: { ...options, drill_down: 'host' }, data }} label="Orders per day" pickMark={picks} />);
      container.querySelector<SVGElement>('svg.recharts-surface')!.focus();
      // The chart library moves to the next category of a horizontal chart, whose categories run down, with the left arrow.
      await user.keyboard(options.orientation === 'horizontal' ? '{ArrowLeft}' : '{ArrowRight}');
      // Space first: the chart's own Enter ends the activation of the mark.
      await user.keyboard(' ');
      await user.keyboard('{Enter}');
      expect(picks).toHaveBeenCalledTimes(2);
      return { user, picks, container, sent: picks.mock.calls.map(([pick]) => pick as unknown) };
    };

    it.each(['vertical', 'horizontal'] as const)('sends from the keyboard the same message as a click on the same bar when the only series is a bar series, in the %s orientation', async (orientation) => {
      const data: CartesianData = { series: [{ name: 'Orders', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 7 }, { x: 'Wed', y: 9 }] }] };
      const { user, picks, container, sent } = await keyboardPicksOf({ series: [{ name: 'Orders', type: 'bar' }], orientation }, data);
      picks.mockClear();
      const bars = container.querySelectorAll('.recharts-bar-rectangle');
      await user.click(bars[1].querySelector('path') ?? bars[1]);
      expect(picks).toHaveBeenCalledTimes(1);
      const clicked = picks.mock.calls[0][0] as unknown;
      expect(clicked).toStrictEqual({ row: 1, series: 0, values: ['Tue', 7] });
      expect(sent).toStrictEqual([clicked, clicked]);
    });

    it.each([
      ['a bar series beside a line', ['bar', 'line']],
      ['a bar series beside an area', ['bar', 'area']],
      ['two bar series', ['bar', 'bar']],
      ['a line alone', ['line']],
      ['an area alone', ['area']],
    ] as const)('sends only the row and its values from the keyboard, with no series key, for %s', async (_name, types) => {
      const names = ['Orders', 'Target'];
      const data: CartesianData = { series: types.map((_, index) => ({ name: names[index], points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 7 + index }] })) };
      const { sent } = await keyboardPicksOf({ series: types.map((type, index) => ({ name: names[index], type })) }, data);
      const row = { row: 1, values: ['Tue', ...types.map((_, index) => 7 + index)] };
      expect(sent).toStrictEqual([row, row]);
    });

    it.each(['altKey', 'ctrlKey', 'metaKey'] as const)('leaves Enter and Space with %s held to the browser: no pick, the default kept', async (modifier) => {
      const picks = vi.fn();
      render(<CartesianChart payload={{ render: { ...RENDER, drill_down: 'host' }, data: DATA }} label="Orders per day" pickMark={picks} />);
      const svg = screen.getByRole('figure', { name: 'Orders per day' }).querySelector<SVGElement>('svg.recharts-surface')!;
      act(() => svg.focus());
      // With Shift alone the active mark is picked, so a mark is there to pick in the presses below.
      await waitFor(() => expect(fireEvent.keyDown(svg, { key: ' ', shiftKey: true })).toBe(false));
      expect(picks).toHaveBeenCalledTimes(1);
      picks.mockClear();
      // Space first: the chart's own Enter ends the activation of the mark.
      for (const key of [' ', 'Enter']) {
        expect(fireEvent.keyDown(svg, { key, [modifier]: true })).toBe(true);
        await Promise.resolve();
      }
      expect(picks).not.toHaveBeenCalled();
    });

    // A widget mounted outside the runtime has no host to pick for (its context carries no pick function), so under
    // "host" it draws as with drill-down off: no clickable marks, no data view of its own, and no keyboard bridge,
    // so Enter and Space keep their defaults, as they do wherever nothing is picked.
    it('draws as with drill-down off under drill_down "host" when the context carries no pick function', async () => {
      const user = userEvent.setup();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { container } = render(<CartesianChart payload={{ render: { ...RENDER, drill_down: 'host' }, data: DATA }} label="Orders per day" />);
      expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
      // With the picks on the bar paths carry Tab stops; without a pick function the chart draws with drill-down off,
      // and the bars take no stops and no clicks.
      expect(container.querySelectorAll('.recharts-bar-rectangle path[tabindex="0"]')).toHaveLength(0);
      expect(container.querySelectorAll('button')).toHaveLength(0);
      expect(screen.queryByRole('region', { name: 'Data of Orders per day' })).toBeNull();
      // The chart library's own surface keeps the one stop it keeps with drill-down off (the arrows still walk the
      // tooltip there); the bridge that picked the active mark with Enter and Space is gone with the pick function,
      // so Space keeps its scroll.
      const surface = container.querySelector<SVGElement>('svg.recharts-surface');
      expect(surface).toBeTruthy();
      expect(surface!.getAttribute('tabindex')).toBe('0');
      surface!.focus();
      await user.keyboard('{ArrowRight}');
      const spaceHeld = await pressAndHold(user, ' ');
      expect(spaceHeld, 'Space keeps its default without a pick function').toBe(false);
    });

  });
});

/** The four charts the chart library draws, which share the keyboard of the host picks. */
const KEYBOARD_CHARTS = ['cartesian', 'pie', 'radar', 'waterfall'] as const;
type KeyboardChart = (typeof KEYBOARD_CHARTS)[number];
/** The label each keyboard chart of the pin is drawn with. */
const KEYBOARD_LABELS: Record<KeyboardChart, string> = { cartesian: 'Orders per day', pie: 'Share', radar: 'Commits', waterfall: 'Lead time' };
/** Draws one of the four charts with the given drill_down and the host's pick function. */
const keyboardChartOf = (chart: KeyboardChart, drill_down: boolean, picks: (pick: { row: number; series?: number; values: unknown[] }) => void): ReactElement => {
  switch (chart) {
    case 'cartesian':
      return <CartesianChart payload={{ render: { ...RENDER, drill_down }, data: DATA }} label={KEYBOARD_LABELS[chart]} pickMark={picks} />;
    case 'pie':
      return <PieChart payload={{ render: { drill_down }, data: { slices: [{ label: 'North', value: 3 }, { label: 'South', value: 1 }] } }} label={KEYBOARD_LABELS[chart]} pickMark={picks} />;
    case 'radar':
      return (
        <RadarChart
          payload={{ render: { drill_down }, data: { points: [{ axis: 'Mon', series: 'Web', value: 12 }, { axis: 'Tue', series: 'Web', value: 7 }, { axis: 'Wed', series: 'Web', value: 0 }] } }}
          label={KEYBOARD_LABELS[chart]}
          pickMark={picks}
        />
      );
    case 'waterfall':
      return (
        <WaterfallChart
          payload={{ render: { drill_down }, data: { steps: [{ label: 'Coding', value: 4.1 }, { label: 'Review', value: 17 }, { label: 'Lead time', value: 21.1, kind: 'total' }] } }}
          label={KEYBOARD_LABELS[chart]}
          pickMark={picks}
        />
      );
  }
};

// The keyboard under drill_down true and false, pinned over the four charts the chart library draws (widget catalog
// FEATURE, "Host pick of a mark"): the chart's own keyboard is what main had, whatever the field's type grows into.
// Enter shows and hides the chart's own tooltip, Space does nothing, no keydown default is held, and no pick reaches
// the host.
it.each(KEYBOARD_CHARTS.flatMap((chart) => [{ chart, drill_down: true as boolean }, { chart, drill_down: false as boolean }]))(
  'keeps the keyboard of the $chart with drill_down $drill_down: Enter shows and hides the tooltip, Space does nothing and picks nothing',
  async ({ chart, drill_down }: { chart: KeyboardChart; drill_down: boolean }) => {
    const user = userEvent.setup();
    const picks = vi.fn();
    const { container } = render(keyboardChartOf(chart, drill_down, picks));
    const tooltip = () => container.querySelector<HTMLElement>('.recharts-tooltip-wrapper')!;
    screen.getByRole('figure', { name: KEYBOARD_LABELS[chart] }).querySelector<SVGElement>('svg.recharts-surface')!.focus();
    // Focus activates the first mark, whose tooltip shows.
    await waitFor(() => expect(tooltip().style.visibility).toBe('visible'));
    // Enter hides the tooltip, and Enter again shows it, with the default never held.
    const enterHeld = await pressAndHold(user, 'Enter');
    await waitFor(() => expect(tooltip().style.visibility).toBe('hidden'));
    expect(enterHeld, 'Enter keeps its default').toBe(false);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(tooltip().style.visibility).toBe('visible'));
    // Space does nothing: no pick, the default not held, the tooltip as it was.
    const spaceHeld = await pressAndHold(user, ' ');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(picks).not.toHaveBeenCalled();
    expect(spaceHeld, 'Space keeps its default').toBe(false);
    expect(tooltip().style.visibility).toBe('visible');
  },
);

/** Presses `key` and answers whether its keydown ended with the default held (`preventDefault`). The listener and
 * its removal carry the same options, so the helper leaves nothing on the window: a bubble listener here reads
 * `defaultPrevented` after the widget's handlers ran, which capture would not. */
const pressAndHold = async (user: ReturnType<typeof userEvent.setup>, key: string) => {
  let held = false;
  const watch = (event: KeyboardEvent) => {
    if (event.key === key) held = event.defaultPrevented;
  };
  window.addEventListener('keydown', watch);
  try {
    await user.keyboard(key === ' ' ? ' ' : `{${key}}`);
  } finally {
    window.removeEventListener('keydown', watch);
  }
  return held;
};

describe('pie_chart', () => {
  it('lists every slice with its value in the text alternative, formatted by value_format', () => {
    render(
      <PieChart
        payload={{ render: { radius: ['50%', '70%'] }, value_format: { value_type: 'percent' }, data: { slices: [{ label: 'North', value: 0.25 }, { label: 'South', value: 0 }, { label: null, value: null }] } }}
        label="Share by region"
      />,
    );
    const rows = within(alternative('Share by region')).getAllByRole('row', { hidden: true });
    expect(rows.map((row) => row.textContent)).toEqual(['LabelValue', 'North25%', 'South0%', '']);
  });

  it('opens the data view with the clicked segment\'s row picked', async () => {
    const user = userEvent.setup();
    const { container } = render(<PieChart payload={{ render: { drill_down: true }, data: { slices: [{ label: 'North', value: 3 }, { label: 'South', value: 1 }] } }} label="Share" />);
    const sectors = container.querySelectorAll('.recharts-pie-sector');
    expect(sectors).toHaveLength(2);
    await user.click(sectors[1].querySelector('path') ?? sectors[1]);
    const region = await screen.findByRole('region', { name: 'Data of Share' });
    expect(await within(region).findByText('South', { selector: '[aria-current="true"]' })).toBeTruthy();
  });

  it('gives the data view the words of the texts, when the data button is pressed', async () => {
    const user = userEvent.setup();
    const german: WidgetTexts = {
      ...DEFAULT_WIDGET_TEXTS,
      showData: 'Daten zeigen',
      dataOf: (title) => `Daten von ${title}`,
      columns: { ...DEFAULT_WIDGET_TEXTS.columns, label: 'Name', value: 'Wert' },
      grid: { ...DEFAULT_WIDGET_TEXTS.grid, changeSorting: (column) => `Sortierung von '${column}' aendern` },
    };
    render(<PieChart payload={{ render: { drill_down: true }, data: { slices: [{ label: 'Offen', value: 3 }, { label: 'Bestanden', value: 1 }] } }} locale="de" texts={german} label="Verteilung" />);
    await user.click(screen.getByRole('button', { name: 'Daten zeigen' }));
    const region = await screen.findByRole('region', { name: 'Daten von Verteilung' });
    // The sort buttons carry the sentence the texts give, in the German words: the data view is drawn with the same texts.
    expect(within(region).getByRole('button', { name: "Sortierung von 'Wert' aendern" })).toBeTruthy();
    expect(within(region).getByRole('button', { name: "Sortierung von 'Name' aendern" })).toBeTruthy();
  });

  // drill_down "host" (widget contract FEATURE, "Host pick of a mark"): the slice hands its pick to the host.
  it('sends one pick of the clicked slice to the host, and draws no data view of its own', async () => {
    const user = userEvent.setup();
    const picks = vi.fn();
    const { container } = render(<PieChart payload={{ render: { drill_down: 'host' }, data: { slices: [{ label: 'North', value: 3 }, { label: 'South', value: 1 }] } }} label="Share" pickMark={picks} />);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    const sectors = container.querySelectorAll('.recharts-pie-sector');
    await user.click(sectors[1].querySelector('path') ?? sectors[1]);
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
    expect(picks).toHaveBeenCalledWith({ row: 1, values: ['South', 1] });
    expect(screen.queryByRole('region', { name: 'Data of Share' })).toBeNull();
  });

  it('picks the active slice with Enter and with Space from the keyboard, and holds the scroll of Space only when it picks', async () => {
    const user = userEvent.setup();
    const picks = vi.fn();
    render(<PieChart payload={{ render: { drill_down: 'host' }, data: { slices: [{ label: 'North', value: 3 }, { label: 'South', value: 1 }] } }} label="Share" pickMark={picks} />);
    screen.getByRole('figure', { name: 'Share' }).querySelector<SVGElement>('svg.recharts-surface')!.focus();
    // The arrow moves the active slice off the first one, so neither pick is of the first row.
    await user.keyboard('{ArrowRight}');
    const scrollHeld = await pressAndHold(user, ' ');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
    expect(picks).toHaveBeenCalledWith({ row: 1, values: ['South', 1] });
    expect(scrollHeld).toBe(true);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(2));
    expect(picks).toHaveBeenLastCalledWith({ row: 1, values: ['South', 1] });
  });

  it('shows the empty state for no slices', () => {
    render(<PieChart payload={{ render: {}, data: { slices: [] } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });
  it('writes the total of the slices in the hole of a donut, with its caption, and names it in the text alternative', () => {
    const { container } = render(
      <PieChart
        payload={{ render: { radius: ['60%', '80%'], center: 'total', center_label: 'tickets' }, data: { slices: [{ label: 'Open', value: 12 }, { label: 'Closed', value: 30 }, { label: 'Lost', value: null }] } }}
        label="Tickets"
      />,
    );
    expect(container.querySelector('[class*="pieTotal"]')?.textContent).toBe('42');
    expect(container.querySelector('[class*="pieCaption"]')?.textContent).toBe('tickets');
    const rows = within(alternative('Tickets')).getAllByRole('row', { hidden: true });
    expect(rows.map((row) => row.textContent)).toEqual(['LabelValue', 'Open12', 'Closed30', 'Lost', 'tickets42']);
  });

  it('formats the total by value_format and names it from the texts without a caption', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, pie: { total: 'Summe' } };
    const { container } = render(
      <PieChart payload={{ render: { radius: ['60%', '80%'], center: 'total' }, value_format: { value_type: 'percent' }, data: { slices: [{ label: 'A', value: 0.25 }, { label: 'B', value: 0.5 }] } }} label="Share" texts={texts} />,
    );
    expect(container.querySelector('[class*="pieTotal"]')?.textContent).toBe('75%');
    expect(container.querySelector('[class*="pieCaption"]')).toBeNull();
    expect(within(alternative('Share')).getAllByRole('row', { hidden: true }).at(-1)?.textContent).toBe('Summe75%');
  });

  it('draws no centre without center total, as before', () => {
    const { container } = render(<PieChart payload={{ render: { radius: ['60%', '80%'] }, data: { slices: [{ label: 'A', value: 1 }] } }} label="Share" />);
    expect(container.querySelector('[class*="pieCenter"]')).toBeNull();
  });

  it('writes no slice label without slice_labels, as before', () => {
    for (const asked of [{}, { slice_labels: 'none' as const }]) {
      const { container, unmount } = render(<PieChart payload={{ render: asked, data: { slices: [{ label: 'North', value: 70 }, { label: 'South', value: 30 }] } }} label="Share" />);
      expect(container.querySelectorAll('text[class*="pieSliceLabel"]')).toHaveLength(0);
      unmount();
    }
  });

  it.each([
    ['value', ['70', '25']],
    ['share', ['70%', '25%']],
  ] as const)('writes the %s of each slice on the slice, and none on a slice too small for it', (slice_labels, expected) => {
    const slices = [{ label: 'North', value: 70 }, { label: 'South', value: 25 }, { label: 'East', value: 4.5 }, { label: 'West', value: 0.5 }];
    const { container } = render(<PieChart payload={{ render: { slice_labels }, data: { slices } }} label="Share" />);
    expect([...container.querySelectorAll('text[class*="pieSliceLabel"]')].map((text) => text.textContent)).toEqual(expected);
  });

  it('computes a share over the sum of the slices above 0, and writes none on a slice at or below it', () => {
    const slices = [{ label: 'North', value: 60 }, { label: 'South', value: 30 }, { label: 'Lost', value: -10 }];
    const { container } = render(<PieChart payload={{ render: { slice_labels: 'share' }, data: { slices } }} label="Share" />);
    // Of 60 and 30 over the positive sum of 90, not over the sum of 80: 66.67% and 33.33%, and the negative slice writes none.
    expect([...container.querySelectorAll('text[class*="pieSliceLabel"]')].map((text) => text.textContent)).toEqual(['66.67%', '33.33%']);
  });

  it('draws a value below 0 as 0, so the sectors agree with the shares of the slices above 0', () => {
    const slices = [{ label: 'North', value: 60 }, { label: 'South', value: 30 }, { label: 'Lost', value: -10 }];
    const { container } = render(<PieChart payload={{ render: {}, data: { slices } }} label="Share" />);
    // A sector path runs from its start on the outer arc to its end and back to the centre: its two arc points and
    // the centre give the turn it covers.
    const spanOf = (d: string) => {
      const numbers = (d.match(/-?[\d.]+/g) ?? []).map(Number);
      const [x0, y0, , , , , sweep, x1, y1, cx, cy] = numbers;
      const angleOf = (x: number, y: number) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
      const delta = angleOf(x1, y1) - angleOf(x0, y0);
      return Math.abs(sweep === 0 ? (delta > 0 ? delta - 360 : delta) : delta < 0 ? delta + 360 : delta);
    };
    const spans = [...container.querySelectorAll('.recharts-pie-sector path')].map((path) => spanOf(path.getAttribute('d') ?? ''));
    // Of the drawn values 60 and 30 over 90, not of 60 over the signed sum of 80: 240 and 120 degrees, and the
    // sector below 0 draws nothing.
    expect(spans[0]).toBeCloseTo(240, 4);
    expect(spans[1]).toBeCloseTo(120, 4);
    // The delivered values keep their signs everywhere else: the text alternative still lists -10.
    const rows = within(alternative('Share')).getAllByRole('row', { hidden: true });
    expect(rows.map((row) => row.textContent)).toEqual(['LabelValue', 'North60', 'South30', 'Lost-10']);
  });

  it('keeps the shares of a total past the largest number: they stay half and half, not 0', () => {
    // Two slices of 1e308 sum to Infinity, so the shares are judged over the largest value, as the treemap does.
    const slices = [{ label: 'North', value: 1e308 }, { label: 'South', value: 1e308 }];
    const { container } = render(<PieChart payload={{ render: { slice_labels: 'share' }, data: { slices } }} label="Share" />);
    expect([...container.querySelectorAll('text[class*="pieSliceLabel"]')].map((text) => text.textContent)).toEqual(['50%', '50%']);
  });

  it('checks that a total stands in a donut, and that a centre caption comes with a total', () => {
    expect(checkPie({ radius: ['60%', '80%'], center: 'total', center_label: 'x' })).toBeNull();
    expect(checkPie({ center: 'none' })).toBeNull();
    expect(checkPie({ center: 'total' })).toBe('pie_chart: center total needs a donut, a radius of two items');
    expect(checkPie({ radius: ['80%'], center: 'total' })).toBe('pie_chart: center total needs a donut, a radius of two items');
    // An inner radius of 0 draws a full pie: no hole, so no total.
    expect(checkPie({ radius: ['0%', '80%'], center: 'total' })).toBe('pie_chart: center total needs a donut, a radius of two items');
    expect(checkPie({ radius: ['0px', '80%'], center: 'total' })).toBe('pie_chart: center total needs a donut, a radius of two items');
    expect(checkPie({ radius: ['40px', '80px'], center: 'total' })).toBeNull();
    expect(checkPie({ radius: ['60%', '80%'], center_label: 'x' })).toBe('pie_chart: center_label needs center total');
    expect(checkPie({ radius: ['60%', '80%'], center: 'none', center_label: 'x' })).toBe('pie_chart: center_label needs center total');
  });

  it('shows its cannot-be-shown state when a check fails, with the problem in the console', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<PieChart payload={{ render: { center: 'total' }, data: { slices: [{ label: 'A', value: 1 }] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] pie_chart: center total needs a donut, a radius of two items');
    error.mockRestore();
  });
});

/** The payload fields a test passes beside the render and the data. */
type Extra = { value_format?: ValueFormat };

/**
 * The widget's body as the ResizeObserver reports it, for the describe block that calls this: each test starts at 600
 * by 300 px, `sized` sets another size (and, for a list, a size of its own apart from the widget's), and after each
 * test the observer comes back and the mocks are restored.
 */
const stubSizedObserver = () => {
  const original = globalThis.ResizeObserver;
  const sized = (width: number, height: number, list?: { width: number; height: number }) => {
    globalThis.ResizeObserver = class {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        const contentRect = list && target.tagName === 'OL' ? list : { width, height };
        this.callback([{ target, contentRect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  };
  beforeEach(() => sized(600, 300));
  afterEach(() => {
    globalThis.ResizeObserver = original;
    vi.restoreAllMocks();
  });
  return sized;
};

describe('funnel_chart', () => {
  const STAGES: FunnelData['stages'] = [
    { label: 'Opened', value: 200 },
    { label: 'Reviewed', value: 150 },
    { label: 'Approved', value: 120 },
    { label: 'Merged', value: 96 },
  ];
  const draw = (stages: FunnelData['stages'], options: FunnelRender = {}, extra: Extra = {}) =>
    render(<FunnelChart payload={{ render: options, data: { stages }, ...extra }} label="Pull requests" />);
  const parts = (container: HTMLElement, part: string) => [...container.querySelectorAll('[data-stage]')].map((stage) => stage.querySelector(`[data-part="${part}"]`)?.textContent ?? null);
  const shares = (container: HTMLElement) => [...container.querySelectorAll('[data-stage]')].map((stage) => stage.querySelector('[data-share]')?.getAttribute('data-share') ?? null);
  const rowsOf = () => within(alternative('Pull requests')).getAllByRole('row', { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent));

  // The widget's body as the ResizeObserver reports it; a list size apart from the widget's, as the drill-down button
  // takes height from the list but not from the widget. The observer of the page, for a test before any measurement.
  const original = globalThis.ResizeObserver;
  const sized = stubSizedObserver();

  it('draws one bar per stage, as wide as its value over the largest, with its label, value and conversion', () => {
    const { container } = draw(STAGES);
    expect(container.querySelectorAll('ol li')).toHaveLength(4);
    expect(shares(container)).toEqual(['100', '75', '60', '48']);
    expect([...container.querySelectorAll('[data-stage] [class*="funnelLabel"]')].map((label) => label.textContent)).toEqual(['Opened', 'Reviewed', 'Approved', 'Merged']);
    expect(parts(container, 'value')).toEqual(['200', '150', '120', '96']);
    expect(parts(container, 'conversion')).toEqual([null, '75%', '80%', '80%']);
    // One fill colour from the theme for every stage.
    expect(new Set([...container.querySelectorAll<HTMLElement>('[data-share]')].map((bar) => bar.style.background))).toEqual(new Set(['var(--chart-5)']));
  });

  it('formats the values with value_format', () => {
    const { container } = draw([{ label: 'Visits', value: 1234.5 }, { label: 'Sign-ups', value: 0.5 }], {}, { value_format: { value_type: 'number', decimals: 1, unit_label: 'k' } });
    expect(parts(container, 'value')).toEqual(['1,234.5\u00a0k', '0.5\u00a0k']);
    expect(rowsOf()[1]).toEqual(['Visits', '1,234.5\u00a0k', '']);
  });

  it('fails the cell on a negative value, naming the stage by its position and never by its value', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    draw([{ label: 'a', value: 3 }, { label: 'b', value: 1 }, { label: 'c', value: -7 }]);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] funnel_chart: data.stages[2].value is below 0');
    expect(String(error.mock.calls[0][0])).not.toContain('7');
    expect(checkFunnel({ stages: [{ label: 'a', value: 0 }, { label: 'b', value: null }] })).toBeNull();
  });

  it.each([
    ['all zero', [{ label: 'a', value: 0 }, { label: 'b', value: 0 }]],
    ['all null', [{ label: 'a', value: null }, { label: 'b', value: null }]],
    ['zero and null', [{ label: 'a', value: 0 }, { label: 'b', value: null }]],
  ])('shows the empty state when the stages are %s', (_name, stages) => {
    draw(stages);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('draws a null stage empty with a hyphen, and no conversion for it or the next stage', () => {
    const { container } = draw([{ label: 'a', value: 100 }, { label: 'b', value: null }, { label: 'c', value: 40 }, { label: 'd', value: 20 }]);
    expect(shares(container)).toEqual(['100', null, '40', '20']);
    expect(parts(container, 'empty')).toEqual([null, '-', null, null]);
    expect(parts(container, 'value')).toEqual(['100', null, '40', '20']);
    expect(parts(container, 'conversion')).toEqual([null, '-', '-', '50%']);
    expect(rowsOf().slice(1)).toEqual([['a', '100', ''], ['b', '-', '-'], ['c', '40', '-'], ['d', '20', '50%']]);
    // The tooltip of a stage without a conversion names the stage and its value only.
    expect([...container.querySelectorAll('[data-stage]')].map((stage) => stage.getAttribute('title'))).toEqual(['a: 100', 'b: -', 'c: 40', 'd: 20, 50% of the previous stage']);
  });

  it('keeps a visible bar for a positive stage too small for a rounded share, and none for a stage of 0', () => {
    const { container } = draw([{ label: 'a', value: 1_000_000 }, { label: 'b', value: 1 }, { label: 'c', value: 0 }]);
    expect(shares(container)).toEqual(['100', '0', '0']);
    expect([...container.querySelectorAll<HTMLElement>('[data-share]')].map((bar) => bar.style.minInlineSize)).toEqual(['2px', '2px', '0']);
  });

  it('draws a stage larger than the one before wider, its conversion above 100%', () => {
    const { container } = draw([{ label: 'a', value: 80 }, { label: 'b', value: 100 }, { label: 'c', value: 50 }]);
    expect(shares(container)).toEqual(['80', '100', '50']);
    expect(parts(container, 'conversion')).toEqual([null, '125%', '50%']);
  });

  it('shows a hyphen for a conversion from a stage of 0, in the drawing and the text alternative alike', () => {
    const { container } = draw([{ label: 'a', value: 10 }, { label: 'b', value: 0 }, { label: 'c', value: 5 }]);
    expect(parts(container, 'conversion')).toEqual([null, '0%', '-']);
    expect(rowsOf().slice(1).map((row) => row[2])).toEqual(['', '0%', '-']);
    expect(shares(container)).toEqual(['100', '0', '50']);
    expect(container.innerHTML).not.toMatch(/∞|NaN|Infinity/);
    expect(container.querySelector('[data-stage="2"]')?.getAttribute('title')).toBe('c: 5');
  });

  it('shows no conversion with show_conversion false, in the drawing and the text alternative', () => {
    const { container } = draw(STAGES, { show_conversion: false });
    expect(parts(container, 'conversion')).toEqual([null, null, null, null]);
    expect(rowsOf()[0]).toEqual(['Label', 'Value']);
  });

  it('writes the values by value_labels: auto where they fit, always, never', () => {
    const long = [{ label: 'Pull requests opened by everyone', value: 1200 }, { label: 'Reviewed', value: 900 }];
    // 600 px wide: every line fits. 200 px wide: the long label alone takes an estimated 238 px, so its value is left out.
    expect(parts(draw(long).container, 'value')).toEqual(['1,200', '900']);
    cleanup();
    sized(200, 300);
    expect(parts(draw(long).container, 'value')).toEqual([null, '900']);
    cleanup();
    expect(parts(draw(long, { value_labels: 'always' }).container, 'value')).toEqual(['1,200', '900']);
    cleanup();
    sized(600, 300);
    expect(parts(draw(long, { value_labels: 'never' }).container, 'value')).toEqual([null, null]);
    // The text alternative keeps every value.
    expect(rowsOf().slice(1).map((row) => row[1])).toEqual(['1,200', '900']);
  });

  it('leaves the conversion out of a line too narrow for it beside a readable label, before the label, in either layout', () => {
    const labels = (container: HTMLElement) => [...container.querySelectorAll('[data-stage] [class*="funnelLabel"]')].map((label) => label.textContent);
    // 120 px: "Reviewed" keeps its least 3 em (44 px with the gap) beside "75%" (30 px), so the conversion shows.
    sized(120, 300);
    expect(parts(draw(STAGES).container, 'conversion')).toEqual([null, '75%', '80%', '80%']);
    cleanup();
    // 60 px: 44 + 30 - 8 = 66 px is more than the line, so every conversion is left out and every label stays.
    sized(60, 300);
    const { container } = draw(STAGES);
    expect(parts(container, 'conversion')).toEqual([null, null, null, null]);
    expect(labels(container)).toEqual(['Opened', 'Reviewed', 'Approved', 'Merged']);
    // The tooltip and the text alternative keep it.
    expect(container.querySelector('[data-stage="1"]')?.getAttribute('title')).toBe('Reviewed: 150, 75% of the previous stage');
    expect(rowsOf().slice(1).map((row) => row[2])).toEqual(['', '75%', '80%', '80%']);
    cleanup();
    // 120 px: a long label keeps only its least 3 em (44 px), not its whole estimated 246 px, beside "75%", so the
    // conversion shows while the label ends with an ellipsis.
    sized(120, 300);
    expect(parts(draw([{ label: 'Opened', value: 200 }, { label: 'Pull requests opened by everyone', value: 150 }]).container, 'conversion')).toEqual([null, '75%']);
    cleanup();
    // 60 px: a label shorter than 3 em keeps only its own width (15 px), so "75%" fits beside it.
    sized(60, 300);
    expect(parts(draw([{ label: 'a', value: 200 }, { label: 'b', value: 150 }]).container, 'conversion')).toEqual([null, '75%']);
    cleanup();
    sized(60, 300);
    // value_labels always keeps its value, and the conversion yields to the label beside it too.
    const always = draw(STAGES, { value_labels: 'always' }).container;
    expect(parts(always, 'value')).toEqual(['200', '150', '120', '96']);
    expect(parts(always, 'conversion')).toEqual([null, null, null, null]);
    cleanup();
    // Beside the bar the line has 40% of the width: 150 px leaves it 60 px, so the conversions go there too.
    const twelve = Array.from({ length: 12 }, (_, index) => ({ label: `Stage ${index + 1}`, value: 120 - index * 10 }));
    sized(150, 300);
    const beside = draw(twelve).container;
    expect(beside.querySelectorAll('[class*="funnelBeside"]')).toHaveLength(12);
    expect(parts(beside, 'conversion').filter(Boolean)).toHaveLength(0);
    expect(labels(beside)).toHaveLength(12);
    cleanup();
    sized(600, 300);
    expect(parts(draw(twelve).container, 'conversion').filter(Boolean)).toHaveLength(11);
  });

  it('leaves the auto values out in a low cell, and every text line where a stage is too low for one', () => {
    sized(600, 150);
    const { container } = draw(STAGES);
    expect(parts(container, 'value')).toEqual([null, null, null, null]);
    expect(parts(container, 'conversion')).toEqual([null, '75%', '80%', '80%']);
    expect(parts(draw(STAGES, { value_labels: 'always' }).container, 'value').filter(Boolean)).toHaveLength(4);
    cleanup();
    // 12 stages in 150 px: 8.8 px a stage, under the 16 px of a text line. The bars stay.
    const twelve = Array.from({ length: 12 }, (_, index) => ({ label: `Stage ${index + 1}`, value: 120 - index * 10 }));
    const low = draw(twelve).container;
    expect(low.querySelectorAll('[class*="funnelLine"]')).toHaveLength(0);
    expect(shares(low).filter(Boolean)).toHaveLength(12);
    expect(rowsOf()).toHaveLength(13);
  });

  it('writes the text line beside the bar of a stage too low to hold it over the bar', () => {
    // 12 stages in 300 px: 21.3 px a stage, under the 26 px of a line over a floor-high bar and above the 16 px of a line.
    sized(600, 300);
    const twelve = Array.from({ length: 12 }, (_, index) => ({ label: `Stage ${index + 1}`, value: 120 - index * 10 }));
    const { container } = draw(twelve);
    expect(container.querySelectorAll('[class*="funnelBeside"]')).toHaveLength(12);
    expect(container.querySelectorAll('[class*="funnelLabel"]')).toHaveLength(12);
    cleanup();
    sized(600, 400);
    expect(draw(twelve).container.querySelectorAll('[class*="funnelBeside"]')).toHaveLength(0);
  });

  it('shares the height of its list, not of the widget, among the stages', () => {
    // A 300 px widget whose list keeps 60 px: 12 px a stage, too low for a text line.
    sized(600, 300, { width: 600, height: 60 });
    const { container } = draw(STAGES);
    expect(container.querySelectorAll('[class*="funnelLine"]')).toHaveLength(0);
    expect(shares(container)).toEqual(['100', '75', '60', '48']);
  });

  const bars = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-stage] [class*="funnelTrack"]')].map((track) => track.style.blockSize);

  it('caps the bar height in a high cell, so the stages stack from the top at their own height', () => {
    // 4 stages in 300 px: 72 px a stage, 54 px under the text line, capped at 32.
    const { container } = draw(STAGES);
    expect(bars(container)).toEqual(['32px', '32px', '32px', '32px']);
    cleanup();
    // Before any measurement the bars take the ceiling too.
    globalThis.ResizeObserver = original;
    expect(bars(draw(STAGES).container)).toEqual(['32px', '32px', '32px', '32px']);
  });

  it('keeps the bar height at its floor in a low cell, dropping the text first', () => {
    // 12 stages in a 60 px list: 1.3 px a stage. No text line, every bar 8 px high (the list scrolls).
    const twelve = Array.from({ length: 12 }, (_, index) => ({ label: `Stage ${index + 1}`, value: 120 - index * 10 }));
    sized(600, 300, { width: 600, height: 60 });
    const { container } = draw(twelve);
    expect(container.querySelectorAll('[class*="funnelLine"]')).toHaveLength(0);
    expect(bars(container)).toEqual(Array(12).fill('8px'));
  });

  it.each([
    // list height, where the text goes, bar height: 4 stages, each (height - 12) / 4 px high.
    [116, 'over', '8px'],
    [115, 'beside', '25.75px'],
    [76, 'beside', '16px'],
    [75, null, '15.75px'],
  ] as const)('lays 4 stages in a %i px list out with the text %s and %s bars', (height, textAt, bar) => {
    sized(600, 300, { width: 600, height });
    const { container } = draw(STAGES);
    expect(container.querySelectorAll('[class*="funnelLine"]')).toHaveLength(textAt === null ? 0 : 4);
    expect(container.querySelectorAll('[class*="funnelBeside"]')).toHaveLength(textAt === 'beside' ? 4 : 0);
    expect(bars(container)).toEqual(Array(4).fill(bar));
  });

  it('is a figure named by its label, with a text alternative of every stage, its value and its conversion', () => {
    draw(STAGES);
    expect(screen.getByRole('figure', { name: 'Pull requests' })).toBeTruthy();
    expect(rowsOf()).toEqual([
      ['Label', 'Value', 'Conversion'],
      ['Opened', '200', ''],
      ['Reviewed', '150', '75%'],
      ['Approved', '120', '80%'],
      ['Merged', '96', '80%'],
    ]);
  });

  it('takes its conversion heading and tooltip words from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, chart: 'Diagramm', columns: { ...DEFAULT_WIDGET_TEXTS.columns, label: 'Stufe', value: 'Wert' }, funnel: { conversion: 'Umwandlung', ofPrevious: (share) => `${share} der vorigen Stufe` } };
    const { container } = render(<FunnelChart payload={{ render: {}, data: { stages: STAGES } }} texts={texts} />);
    expect(within(alternative('Diagramm')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Stufe', 'Wert', 'Umwandlung']);
    expect(container.querySelector('[data-stage="1"]')?.getAttribute('title')).toBe('Reviewed: 150, 75% der vorigen Stufe');
  });

  it('opens the data view from the button and from a stage with drill_down', async () => {
    const user = userEvent.setup();
    const { container } = draw(STAGES, { drill_down: true });
    await user.click(container.querySelector('[data-stage="2"]')!);
    const region = await screen.findByRole('region', { name: 'Data of Pull requests' });
    expect(await within(region).findByText('Approved', { selector: '[aria-current="true"]' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Show chart' }));
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    expect(await screen.findByRole('region', { name: 'Data of Pull requests' })).toBeTruthy();
  });

  it('draws no data view button and no clickable stage with drill-down off', () => {
    const { container } = draw(STAGES);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(container.querySelector('[class*="funnelPick"]')).toBeNull();
  });

  // A stage with drill-down on, or one that picks for the host, is a real button of its own: named by the tooltip it
  // showed before, worked by Enter and Space like any button, with the decorative line and bar hidden from assistive
  // technology instead of the whole list.
  it('makes every stage a button named by its tooltip with drill_down on, and hides the decorative parts instead of the list', () => {
    const { container } = draw(STAGES, { drill_down: true });
    const stages = [...container.querySelectorAll('button[data-stage]')];
    expect(stages).toHaveLength(4);
    expect(stages.map((stage) => stage.getAttribute('aria-label'))).toEqual([
      'Opened: 200',
      'Reviewed: 150, 75% of the previous stage',
      'Approved: 120, 80% of the previous stage',
      'Merged: 96, 80% of the previous stage',
    ]);
    expect(stages.every((stage) => stage.getAttribute('type') === 'button')).toBe(true);
    expect(container.querySelector('ol')?.hasAttribute('aria-hidden')).toBe(false);
    const lines = container.querySelectorAll('[class*="funnelLine"]');
    const tracks = container.querySelectorAll('[class*="funnelTrack"]');
    expect([...lines, ...tracks]).toHaveLength(8);
    expect([...lines, ...tracks].every((part) => part.getAttribute('aria-hidden') === 'true')).toBe(true);
    // A button holds phrasing content only, so the stage's line and track inside it are not divs: the document
    // would have to repair the nesting on its way in.
    expect(stages.every((stage) => stage.querySelector('div') === null), 'a div inside a stage button').toBe(true);
  });

  // jsdom lays nothing out, so the test reads widgets.module.css as text: a stage that is a button must carry the
  // stage class whose rule gives it the li's block flex box, beside the pick class. A button left to its own defaults
  // is inline-block, shrinks to its content and sets its own font, so the stage line would bunch up at the left and
  // the bars would be a fraction of a narrow box. The browser keeps a button at its content width even as a flex
  // box, so the stage rule must also give the button the li's full inline size, as the li has it as a list item.
  it('keeps the stage box of the li on the stage button with drill_down true and host', async () => {
    const here = import.meta.url;
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    const css = fs.readFileSync(new URL('../widgets.module.css', here), 'utf8');
    const boxOf = (container: HTMLElement) => [...container.querySelectorAll('button[data-stage]')].map((stage) => stage.className);
    // The host branch draws stage buttons only with a pick function: without one it draws the plain items, and an
    // empty list of classes would pass every class check.
    const host = render(<FunnelChart payload={{ render: { drill_down: 'host' }, data: { stages: STAGES } }} label="Pull requests" pickMark={() => {}} />);
    expect(boxOf(host.container)).toHaveLength(STAGES.length);
    expect(boxOf(host.container).every((className) => /funnelStage/.test(className) && /funnelPick/.test(className))).toBe(true);
    host.unmount();
    const drill = draw(STAGES, { drill_down: true });
    expect(boxOf(drill.container)).toHaveLength(STAGES.length);
    expect(boxOf(drill.container).every((className) => /funnelStage/.test(className) && /funnelPick/.test(className))).toBe(true);
    drill.unmount();
    const stageRule = /\.funnelStage\s*\{([^}]*)\}/.exec(css)?.[1];
    expect(stageRule, 'the stage rule is the block flex box the li had').toContain('display: flex');
    expect(stageRule, 'the stage box takes the li full inline size, so the line and the bar span the cell as without a button').toContain('inline-size: 100%');
    const pickRule = /\.funnelPick\s*\{([^}]*)\}/.exec(css)?.[1];
    expect(pickRule, 'the pick rule leaves the inherited text and no margins on the button').toContain('font: inherit');
    expect(pickRule, 'the pick rule leaves no button margin').toContain('margin: 0');
  });

  // The host branch of the chart shell holds the chart in the same box the false branch does: the branch adds the
  // keydown of the picks and nothing else, so a chart fills its cell alike with drill-down off and with "host".
  it('draws the chart of drill_down host in the same wrapper element and class as with drill-down off', () => {
    const wrapperOf = (container: HTMLElement) => container.querySelector('[role="figure"] > :first-child')!;
    const plain = draw(STAGES);
    const plainBox = { tag: wrapperOf(plain.container).tagName, className: wrapperOf(plain.container).className };
    expect(wrapperOf(plain.container).querySelectorAll('button[data-stage]')).toHaveLength(0);
    plain.unmount();
    // With a pick function the host branch is the interactive one: its wrapper holds a stage button per stage.
    const host = render(<FunnelChart payload={{ render: { drill_down: 'host' }, data: { stages: STAGES } }} label="Pull requests" pickMark={() => {}} />);
    expect(wrapperOf(host.container).querySelectorAll('button[data-stage]')).toHaveLength(STAGES.length);
    const hostBox = { tag: wrapperOf(host.container).tagName, className: wrapperOf(host.container).className };
    host.unmount();
    expect(hostBox).toEqual(plainBox);
  });

  it('opens the data view with Enter and with Space on a stage button, reached by Tab', async () => {
    const user = userEvent.setup();
    const { container } = draw(STAGES, { drill_down: true });
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show data' }));
    await user.tab();
    expect(document.activeElement).toBe(container.querySelector('button[data-stage="0"]'));
    await user.keyboard('{Enter}');
    const region = await screen.findByRole('region', { name: 'Data of Pull requests' });
    expect(await within(region).findByText('Opened', { selector: '[aria-current="true"]' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Show chart' }));
    await user.tab();
    expect(document.activeElement).toBe(container.querySelector('button[data-stage="0"]'));
    const scrollHeld = await pressAndHold(user, ' ');
    expect(await screen.findByRole('region', { name: 'Data of Pull requests' })).toBeTruthy();
    expect(scrollHeld).toBe(false);
  });

  it('hands the picked stage to the host from a click and from the keyboard, and draws no data view of its own', async () => {
    const user = userEvent.setup();
    const picks = vi.fn();
    const { container } = render(<FunnelChart payload={{ render: { drill_down: 'host' }, data: { stages: STAGES } }} label="Pull requests" pickMark={picks} />);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(container.querySelectorAll('button[data-stage]')).toHaveLength(4);
    await user.click(container.querySelector('button[data-stage="2"]')!);
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
    expect(picks).toHaveBeenCalledWith({ row: 2, values: ['Approved', 120, 0.8] });
    expect(screen.queryByRole('region', { name: 'Data of Pull requests' })).toBeNull();
    // The focus stayed on the clicked stage, and Tab takes the next one; Enter picks the stage in focus.
    await user.tab();
    expect(document.activeElement).toBe(container.querySelector('button[data-stage="3"]'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(2));
    expect(picks).toHaveBeenLastCalledWith({ row: 3, values: ['Merged', 96, 0.8] });
  });

  it('hands the host null for a conversion beyond the largest number, which it draws as a hyphen', () => {
    const picks = vi.fn();
    const stages = [{ label: 'Opened', value: 1e-10 }, { label: 'Merged', value: 1e308 }];
    const { container } = render(<FunnelChart payload={{ render: { drill_down: 'host' }, data: { stages } }} label="Pull requests" pickMark={picks} />);
    expect(parts(container, 'conversion')).toEqual([null, '-']);
    fireEvent.click(container.querySelector('button[data-stage="1"]')!);
    expect(picks).toHaveBeenCalledWith({ row: 1, values: ['Merged', 1e308, null] });
  });

  it('draws no stage button with drill-down off, the list staying hidden from assistive technology', () => {
    const { container } = draw(STAGES);
    expect(container.querySelectorAll('button[data-stage]')).toHaveLength(0);
    expect(container.querySelector('ol')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-stage="1"]')?.getAttribute('title')).toBe('Reviewed: 150, 75% of the previous stage');
  });

  // A widget mounted outside the runtime has no host to pick for (its context carries no pick function), so under
  // "host" it draws as with drill-down off: no stage is a button, so no stage keeps a Tab stop that picks nothing,
  // and the list stays hidden from assistive technology as with drill-down off.
  it('draws no stage buttons under drill_down "host" when the context carries no pick function', () => {
    const { container } = draw(STAGES, { drill_down: 'host' });
    expect(container.querySelectorAll('button[data-stage]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-stage]')).toHaveLength(4);
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(0);
    expect(container.querySelector('ol')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Data of Pull requests' })).toBeNull();
    expect(container.querySelector('[data-stage="1"]')?.getAttribute('title')).toBe('Reviewed: 150, 75% of the previous stage');
  });
});

describe('radar_chart', () => {
  const POINTS: RadarData['points'] = [
    { axis: 'Mon', series: 'Web', value: 12 },
    { axis: 'Mon', series: 'API', value: 8 },
    { axis: 'Tue', series: 'Web', value: 7 },
    { axis: 'Tue', series: 'API', value: null },
    { axis: 'Wed', series: 'Web', value: 0 },
    { axis: 'Wed', series: 'API', value: 5 },
  ];
  const draw = (points: RadarData['points'], options: RadarRender = {}, extra: Extra = {}) =>
    render(<RadarChart payload={{ render: options, data: { points }, ...extra }} label="Commits" />);
  const axisTicks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-polar-angle-axis-tick-value')].map((tick) => tick.textContent);
  const axisTickElements = (container: HTMLElement) => [...container.querySelectorAll('.recharts-polar-angle-axis-tick-value')];
  const capitalWidth = (text: string) => Array.from(text).reduce((width, char) => width + (/[A-Z]/.test(char) ? 9 : /[\u3000-\u9fff]/.test(char) ? 12 : 6.5), 0);
  const stubCapitalWidths = () => {
    const context = document.createElement('canvas').getContext('2d')!;
    vi.spyOn(context, 'measureText').mockImplementation((text: string) => ({ width: capitalWidth(text) }) as TextMetrics);
  };
  const singleSeries = (axes: string[]) => axes.map((axis, index) => ({ axis, series: null, value: index + 1 }));
  const drawnBoxOf = (tick: Element, width: number) => {
    const x = Number(tick.getAttribute('x'));
    const y = Number(tick.getAttribute('y'));
    const anchor = tick.getAttribute('text-anchor');
    // The first tspan's dy marks the sector: 0 at the top, 0.355em beside the circle, 0.71em at the bottom.
    const dy = Number.parseFloat(tick.querySelector('tspan')?.getAttribute('dy') ?? '0');
    const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
    const right = anchor === 'start' ? x + width : anchor === 'end' ? x : x + width / 2;
    const [top, bottom] = dy > 0.5 ? [y - 3, y + 12] : dy > 0 ? [y - 7.5, y + 7.5] : [y - 12, y + 3];
    return { left, right, top, bottom };
  };
  const polygons = (container: HTMLElement) => [...container.querySelectorAll('.recharts-radar-polygon path')];
  const rowsOf = () => within(alternative('Commits')).getAllByRole('row', { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent));
  const radiusTicks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-polar-radius-axis-tick-value')].map((tick) => tick.textContent);

  const sized = stubSizedObserver();

  it('draws one polygon per series in first-seen axis order, each in its series colour', () => {
    const { container } = draw(POINTS);
    expect(axisTicks(container)).toEqual(['Mon', 'Tue', 'Wed']);
    expect(polygons(container)).toHaveLength(2);
    expect(polygons(container).map((polygon) => polygon.getAttribute('fill'))).toEqual(['var(--color-s0)', 'var(--color-s1)']);
    // A gap of a null value draws no vertex: the API series, with no value on Tuesday, keeps three of four.
    const vertices = (polygon: Element) => (polygon.getAttribute('d') ?? '').match(/[ML]/g)?.length ?? 0;
    expect(polygons(container).map(vertices)).toEqual([4, 3]);
    // A zero value draws one at the centre: both stay inside the plot.
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('draws the area at a low opacity by fill, and none with fill off, the stroke staying', () => {
    const filled = draw(POINTS);
    expect(polygons(filled.container).map((polygon) => polygon.getAttribute('fill-opacity'))).toEqual(['0.25', '0.25']);
    filled.unmount();
    const bare = draw(POINTS, { fill: false });
    expect(polygons(bare.container).map((polygon) => polygon.getAttribute('fill-opacity'))).toEqual(['0', '0']);
    expect(polygons(bare.container).map((polygon) => polygon.getAttribute('stroke'))).toEqual(['var(--color-s0)', 'var(--color-s1)']);
    bare.unmount();
  });

  it('names the series in a legend at the bottom or beside the plot; a single series draws none, and none hides it', () => {
    const named = draw(POINTS);
    expect(named.container.querySelector('.recharts-legend-wrapper')).not.toBeNull();
    named.unmount();
    const side = draw(POINTS, { legend_position: 'right' });
    expect(side.container.querySelector('.recharts-legend-wrapper')).not.toBeNull();
    expect(side.container.querySelector('[class*="legendSide"]')).not.toBeNull();
    side.unmount();
    const hidden = draw(POINTS, { legend_position: 'none' });
    expect(hidden.container.querySelector('.recharts-legend-wrapper')).toBeNull();
    hidden.unmount();
    const single = draw([{ axis: 'Mon', series: null, value: 3 }, { axis: 'Tue', series: null, value: 2 }, { axis: 'Wed', series: null, value: 1 }]);
    expect(single.container.querySelector('.recharts-legend-wrapper')).toBeNull();
    single.unmount();
  });

  it('names the unnamed series beside a named one by the texts, in the legend as in the data view', () => {
    const mixed = POINTS.map((point) => (point.series === 'API' ? { ...point, series: null } : point));
    const { container } = draw(mixed);
    expect([...container.querySelectorAll('.recharts-legend-wrapper [class*="legendItem"]')].map((item) => item.textContent)).toEqual(['Web', 'Series']);
    expect(rowsOf()[0]).toEqual(['Axis', 'Web', 'Series']);
  });

  it('writes the scale as bare numbers, the unit staying in the text alternative', () => {
    const { container } = draw(
      [{ axis: 'Mon', series: null, value: 80 }, { axis: 'Tue', series: null, value: 41 }, { axis: 'Wed', series: null, value: 8 }],
      {},
      { value_format: { value_type: 'number', unit_label: 'commits' } },
    );
    const ticks = radiusTicks(container);
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.filter((tick) => tick?.includes('commits'))).toEqual([]);
    // The text alternative, which the data view shares its cells with, writes each delivered value with its unit.
    expect(rowsOf().slice(1).map((row) => row[1])).toEqual(['80\u00a0commits', '41\u00a0commits', '8\u00a0commits']);
  });

  it('writes the zero tick of a duration radius as a bare 0, the other ticks with their unit', () => {
    const { container } = draw(
      [{ axis: 'Mon', series: null, value: 80 }, { axis: 'Tue', series: null, value: 41 }, { axis: 'Wed', series: null, value: 8 }],
      {},
      { value_format: { value_type: 'duration', unit: 'h' } },
    );
    const ticks = radiusTicks(container);
    expect(ticks[0]).toBe('0');
    expect(ticks.slice(1).every((tick) => tick !== '0' && /\D$/.test(tick ?? ''))).toBe(true);
  });

  it('takes scale_max as the top of the value axis, a larger value extending it, and rounds the largest value up without it', () => {
    const pinned = draw([{ axis: 'Mon', series: null, value: 93 }, { axis: 'Tue', series: null, value: 41 }, { axis: 'Wed', series: null, value: 8 }], { scale_max: 100 });
    expect(radiusTicks(pinned.container).at(-1)).toBe('100');
    pinned.unmount();
    // A value above scale_max extends the circle to that value: the outer circle is at least scale_max.
    const exceeded = draw([{ axis: 'Mon', series: null, value: 93 }, { axis: 'Tue', series: null, value: 41 }, { axis: 'Wed', series: null, value: 8 }], { scale_max: 50 });
    expect(radiusTicks(exceeded.container).at(-1)).toBe('93');
    exceeded.unmount();
    // Without it the axis takes the chart library's nice ticks over 0 to 9.3: five ticks 3 apart, the top one 12.
    const free = draw([{ axis: 'Mon', series: null, value: 9.3 }, { axis: 'Tue', series: null, value: 4.1 }, { axis: 'Wed', series: null, value: 8 }]);
    expect(radiusTicks(free.container)).toEqual(['0', '3', '6', '9', '12']);
    free.unmount();
    // A value already on a tick stays the top of the axis.
    const whole = draw([{ axis: 'Mon', series: null, value: 12 }, { axis: 'Tue', series: null, value: 4 }, { axis: 'Wed', series: null, value: 7 }]);
    expect(radiusTicks(whole.container).at(-1)).toBe('12');
    whole.unmount();
  });

  it('hides the axis labels of a cell of any height that cannot fit them, and keeps them in the text alternative', () => {
    const wide = [{ axis: 'Mon', series: null, value: 3 }, { axis: 'Wednesdays', series: null, value: 2 }, { axis: 'Fri', series: null, value: 1 }];
    // 300 by 195 px is compact and fits "Wednesdays" beside the circle: the labels stay.
    sized(300, 195);
    const fitted = draw(wide).container;
    expect(fitted.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(3);
    cleanup();
    // A label that would not fit hides every label, in the drawing only.
    const longest = [{ axis: 'Mon', series: null, value: 3 }, { axis: 'Wednesday overflow', series: null, value: 2 }, { axis: 'Fri', series: null, value: 1 }];
    const hidden = draw(longest).container;
    expect(hidden.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(0);
    expect(within(alternative('Commits')).getAllByRole('row', { hidden: true }).map((row) => row.children[0]?.textContent)).toEqual(['Axis', 'Mon', 'Wednesday overflow', 'Fri']);
    cleanup();
    // A high cell is judged the same way: in 300 by 300 px the circle takes most of the width, which leaves room
    // beside it for short labels and not for the 18 characters of "Wednesday overflow", which hide every label.
    sized(300, 300);
    const short = [{ axis: 'Mon', series: null, value: 3 }, { axis: 'Wed', series: null, value: 2 }, { axis: 'Fri', series: null, value: 1 }];
    expect(draw(short).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(3);
    cleanup();
    expect(draw(longest).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(0);
    expect(within(alternative('Commits')).getAllByRole('row', { hidden: true }).map((row) => row.children[0]?.textContent)).toEqual(['Axis', 'Mon', 'Wednesday overflow', 'Fri']);
  });

  it('judges the fit of the axis labels by the width of their letters', () => {
    // Capitals are 9 px wide: WEDNESDAYS measures 90 px, and beside the circle its box ends at 311 px, past the chart's 300 px edge.
    const context = document.createElement('canvas').getContext('2d')!;
    vi.spyOn(context, 'measureText').mockImplementation((text: string) => ({ width: Array.from(text).reduce((width, char) => width + (/[A-Z]/.test(char) ? 9 : /[\u3000-\u9fff]/.test(char) ? 12 : 6.5), 0) }) as TextMetrics);
    sized(300, 195);
    const wide = [{ axis: 'MON', series: null, value: 3 }, { axis: 'WEDNESDAYS', series: null, value: 2 }, { axis: 'FRI', series: null, value: 1 }];
    expect(draw(wide).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(0);
  });

  it('keeps the axis labels of the demo radar on a phone, a chart 316 by 214 px over a bottom legend 28 px high', () => {
    // Seven weekdays and three series: the circle, radius 70.4 px, sits in the middle of the chart, so the labels have
    // 36.6 px above it, and by this geometry the lowest ones end at about 189.6 px, 3.4 px clear of the legend's entries
    // at 193 px, inside the 191 px limit after the margin (a browser measure of the drawn chart gave about 4 px).
    const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].flatMap((axis) => ['payments-api', 'web-console', 'mobile-app'].map((series, index) => ({ axis, series, value: index + 1 })));
    const rect = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.classList.contains('recharts-legend-wrapper') ? ({ width: 306, height: 28, top: 0, left: 0, right: 306, bottom: 28, x: 0, y: 0 } as DOMRect) : rect.call(this);
    });
    sized(316, 214);
    expect(draw(week).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(7);
  });

  it('judges the fit of the axis labels from the plot area the legend leaves, around the circle centred in the whole chart', () => {
    // A 300 by 195 px chart with a legend 40 px high leaves a plot area 290 by 145 px: a circle of radius 58 centred at
    // 97.5 px from the top of the whole chart. A label above or under the circle needs 80 px above or under the centre
    // (58 + 8 + 12 + 2); for three axes the lower labels stand beside it, their boxes ending 40.5 px under the centre.
    const twoSeries = (axes: string[]) => axes.flatMap((axis) => [{ axis, series: 'Web', value: 3 }, { axis, series: 'API', value: 2 }]);
    const wide = twoSeries(['Mon', 'Wednesdays', 'Fri', 'Sun']);
    const rect = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.classList.contains('recharts-legend-wrapper') ? ({ width: 290, height: 40, top: 0, left: 0, right: 290, bottom: 40, x: 0, y: 0 } as DOMRect) : rect.call(this);
    });
    sized(300, 195);
    expect(draw(wide, { legend_position: 'none' }).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(4);
    cleanup();
    // A bottom legend leaves 64.5 px under the centre, down to its top padding, short of the 80 px the axis pointing
    // down needs; the 97.5 px above and the 150 px beside (133 px needed for "Wednesdays") would hold the labels.
    expect(draw(wide, { legend_position: 'bottom' }).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(0);
    cleanup();
    // Three axes over the same bottom legend: the 97.5 px above the circle's centre hold the 80 px the label pointing up
    // needs. Centred in the plot area instead, the circle would leave only 77.5 px above it, and hide the labels.
    expect(draw(twoSeries(['Mon', 'Wed', 'Fri']), { legend_position: 'bottom' }).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(3);
    cleanup();
    // A top legend leaves 64.5 px above the centre, down from its bottom padding, short of the 80 px the label pointing
    // up needs, while the 97.5 px under the centre and the 150 px beside (87.5 px needed) would hold the labels.
    expect(draw(twoSeries(['Mon', 'Wed', 'Fri', 'Sun']), { legend_position: 'top' }).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(0);
  });

  it('never counts a legend lower than its own padding as room for the axis labels', () => {
    // A 300 by 150 px chart with a top legend 3 px high leaves a plot area 290 by 137 px: a circle of radius 54.8 centred
    // at 75 px from the top. The label pointing up needs 76.8 px above the centre, short of the 75 px there; the legend's
    // 12 px padding is taller than the legend itself and adds no room, so the labels hide.
    const twoSeries = (axes: string[]) => axes.flatMap((axis) => [{ axis, series: 'Web', value: 3 }, { axis, series: 'API', value: 2 }]);
    const rect = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.classList.contains('recharts-legend-wrapper') ? ({ width: 290, height: 3, top: 0, left: 0, right: 290, bottom: 3, x: 0, y: 0 } as DOMRect) : rect.call(this);
    });
    sized(300, 150);
    expect(draw(twoSeries(['Mon', 'Wed', 'Fri']), { legend_position: 'top' }).container.querySelectorAll('.recharts-polar-angle-axis-tick-value')).toHaveLength(0);
  });

  it('keeps every axis label when the longest one stands where the circle leaves room for it', () => {
    stubCapitalWidths();
    sized(460, 280);
    const names = ['DEPLOY', 'BUILD', 'TEST', 'RELEASE', 'MONITOR', 'OBSERVABILITY'];
    expect(axisTicks(draw(singleSeries(names)).container)).toEqual(names);
  });

  it('hides every axis label when the longest one crosses the chart edge on the horizontal', () => {
    stubCapitalWidths();
    sized(460, 280);
    const long = 'OBSERVABILITY';
    const up = draw(singleSeries([long, 'BUILD', 'TEST', 'DEPLOY'])).container;
    expect(axisTicks(up)).toEqual([long, 'BUILD', 'TEST', 'DEPLOY']);
    cleanup();
    const across = draw(singleSeries(['BUILD', long, 'TEST', 'DEPLOY'])).container;
    expect(axisTicks(across)).toEqual([]);
  });

  it('hides every axis label when two of them would cover each other', () => {
    stubCapitalWidths();
    sized(460, 200);
    const names = ['CONFIGURATION', ...Array.from({ length: 11 }, (_, index) => String.fromCharCode(65 + (index % 26)) + String.fromCharCode(65 + ((index + 1) % 26)))];
    expect(axisTicks(draw(singleSeries(names)).container)).toEqual([]);
  });

  it('keeps the axis labels of ten axes in a low chart, where a label ends as high as the next one starts', () => {
    // The circle has a radius of 68 px: the first label and its neighbours stand 14.5 px apart, one line of 14 px.
    stubCapitalWidths();
    sized(460, 180);
    const names = ['DEPLOYMENTS', ...Array.from({ length: 9 }, (_, index) => String.fromCharCode(65 + index).repeat(3))];
    expect(axisTicks(draw(singleSeries(names)).container)).toEqual(names);
  });

  it('judges a label beside the circle against the legend on its own side only', () => {
    // A 500 by 260 px chart with a legend 100 px wide: the 108 px label beside the circle fits on the side without it.
    stubCapitalWidths();
    const rect = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.classList.contains('recharts-legend-wrapper') ? ({ width: 100, height: 60, top: 0, left: 0, right: 100, bottom: 60, x: 0, y: 0 } as DOMRect) : rect.call(this);
    });
    sized(500, 260);
    const long = 'M'.repeat(12);
    const drawn = (names: string[], legend_position: 'left' | 'right') => {
      cleanup();
      return axisTicks(draw(names.flatMap((axis) => ['Web', 'API'].map((series) => ({ axis, series, value: 2 }))), { legend_position }).container).length;
    };
    const onTheRight = ['A', long, 'B', 'C'];
    const onTheLeft = ['A', 'B', 'C', long];
    expect([drawn(onTheRight, 'right'), drawn(onTheLeft, 'right')]).toEqual([0, 4]);
    expect([drawn(onTheRight, 'left'), drawn(onTheLeft, 'left')]).toEqual([4, 0]);
  });

  it('hides the axis labels of a chart too low for any plot', () => {
    sized(300, 10);
    expect(axisTicks(draw(singleSeries(['Mon', 'Tue', 'Wed'])).container)).toEqual([]);
  });

  it('leaves an axis with an empty name out of the fit of the others', () => {
    stubCapitalWidths();
    sized(400, 100);
    expect(axisTicks(draw(singleSeries(['', 'BB', 'CC'])).container).filter(Boolean)).toEqual(['BB', 'CC']);
  });

  it('judges the axis labels at the drawn tick places, and hides the first width past the limit', () => {
    stubCapitalWidths();
    sized(600, 400);
    for (let count = 3; count <= 12; count++) {
      cleanup();
      const names = Array.from({ length: count }, (_, index) => String.fromCharCode(65 + index).repeat(1 + (index % 4)));
      const boxes = axisTickElements(draw(singleSeries(names)).container).map((tick) => drawnBoxOf(tick, capitalWidth(tick.textContent ?? '')));
      expect(boxes).toHaveLength(count);
      for (const [index, box] of boxes.entries()) {
        expect(box.left).toBeGreaterThanOrEqual(2);
        expect(box.right).toBeLessThanOrEqual(600 - 2);
        expect(box.top).toBeGreaterThanOrEqual(2);
        expect(box.bottom).toBeLessThanOrEqual(400 - 2);
        for (const other of boxes.slice(index + 1)) expect(box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom).toBe(false);
      }
    }
    sized(460, 280);
    for (const [count, right, left] of [
      [5, 1, 4],
      [6, 1, 5],
    ] as const) {
      for (const [index, side] of [
        [right, 'right'],
        [left, 'left'],
      ] as const) {
        let widest = 0;
        let drawn: Element | null = null;
        for (let length = 1; length <= 40; length++) {
          cleanup();
          const names = Array.from({ length: count }, (_, at) => (at === index ? 'M'.repeat(length) : String.fromCharCode(65 + at)));
          const ticks = axisTickElements(draw(singleSeries(names)).container);
          if (ticks.length !== count) break;
          widest = length;
          drawn = ticks[index];
        }
        expect(widest).toBeGreaterThan(0);
        expect(drawn).not.toBeNull();
        const next = drawnBoxOf(drawn!, capitalWidth('M'.repeat(widest + 1)));
        if (side === 'right') {
          expect(next.right).toBeGreaterThan(460 - 2);
          expect(next.right - (460 - 2)).toBeLessThanOrEqual(9);
        } else {
          expect(next.left).toBeLessThan(2);
          expect(2 - next.left).toBeLessThanOrEqual(9);
        }
      }
    }
  });

  it('fails the cell on a negative value, naming its position and never its value', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    draw([{ axis: 'Mon', series: 'Web', value: 3 }, { axis: 'Tue', series: 'Web', value: -1 }, { axis: 'Wed', series: 'Web', value: 2 }]);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] radar_chart: data.points[1].value is below 0');
    expect(String(error.mock.calls[0][0])).not.toContain('1 is');
    expect(checkRadar({ points: [{ axis: 'Mon', series: null, value: 0 }, { axis: 'Tue', series: null, value: null }, { axis: 'Wed', series: null, value: 1 }] })).toBeNull();
  });

  // A radar takes five series at most, as more overlapping polygons stop being readable; the distinct colours
  // themselves are covered by 'draws one polygon per series in first-seen axis order'.
  it('fails the cell on more than 12 axes or 5 series, naming the point that crosses the bound', () => {
    const axes = Array.from({ length: 13 }, (_, index) => ({ axis: `a${index}`, series: null, value: 1 }));
    expect(checkRadar({ points: axes })).toBe('radar_chart: data.points[12].axis would be a 13th axis, and a radar takes at most 12');
    const fives = Array.from({ length: 5 }, (_, index) => ({ axis: ['Mon', 'Tue', 'Wed'][index % 3], series: `s${index}`, value: 1 }));
    expect(checkRadar({ points: [...fives] })).toBeNull();
    expect(checkRadar({ points: [...fives, { axis: 'Mon', series: 's5', value: 1 }] })).toBe('radar_chart: data.points[5].series would be a 6th series, and a radar takes at most 5');
  });

  it('fails the cell on a point that repeats the axis and the series of an earlier one, naming its position and never its value', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    draw([...POINTS, { axis: 'Tue', series: 'Web', value: 99 }]);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] radar_chart: data.points[6] repeats the axis and the series of an earlier point');
    expect(String(error.mock.calls[0][0])).not.toContain('99');
    // The unnamed series is one series: two of its points on one axis repeat as well.
    expect(checkRadar({ points: [{ axis: 'Mon', series: null, value: 1 }, { axis: 'Tue', series: null, value: 2 }, { axis: 'Wed', series: null, value: 3 }, { axis: 'Mon', series: null, value: 4 }] })).toBe(
      'radar_chart: data.points[3] repeats the axis and the series of an earlier point',
    );
    // The unnamed series and a series named "null" are two series: one point of each on one axis repeats nothing.
    expect(checkRadar({ points: [{ axis: 'Mon', series: null, value: 1 }, { axis: 'Mon', series: 'null', value: 2 }, { axis: 'Tue', series: null, value: 3 }, { axis: 'Wed', series: null, value: 3 }] })).toBeNull();
    // One axis with two series, or one series on two axes, repeats nothing.
    expect(checkRadar({ points: [{ axis: 'Mon', series: null, value: 1 }, { axis: 'Mon', series: 'Web', value: 2 }, { axis: 'Tue', series: null, value: 3 }, { axis: 'Wed', series: null, value: 3 }] })).toBeNull();
  });

  it('fails the cell on fewer than 3 distinct axes, which draw a dot or a line and no polygon', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Three points on two axes: the schema counts the points, the widget counts the axes.
    draw([{ axis: 'Mon', series: 'Web', value: 3 }, { axis: 'Tue', series: 'Web', value: 2 }, { axis: 'Mon', series: 'API', value: 1 }]);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] radar_chart: data.points has 2 distinct axes, and a radar takes at least 3');
    expect(checkRadar({ points: [{ axis: 'Mon', series: null, value: 1 }, { axis: 'Mon', series: 'API', value: 2 }, { axis: 'Mon', series: 'Web', value: 3 }] })).toBe('radar_chart: data.points has 1 distinct axis, and a radar takes at least 3');
    expect(checkRadar({ points: [{ axis: 'Mon', series: null, value: 1 }, { axis: 'Tue', series: null, value: 2 }, { axis: 'Wed', series: null, value: 3 }] })).toBeNull();
  });

  it.each([
    ['all zero', [{ axis: 'Mon', series: null, value: 0 }, { axis: 'Tue', series: null, value: 0 }, { axis: 'Wed', series: null, value: 0 }]],
    ['all null', [{ axis: 'Mon', series: null, value: null }, { axis: 'Tue', series: null, value: null }, { axis: 'Wed', series: null, value: null }]],
    ['zero and null', [{ axis: 'Mon', series: null, value: 0 }, { axis: 'Tue', series: null, value: null }, { axis: 'Wed', series: null, value: null }]],
  ])('shows the empty state when the values are %s', (_name, points) => {
    draw(points);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('is a figure named by its label, with a text alternative of every axis and series, formatted by value_format', () => {
    draw(POINTS, {}, { value_format: { value_type: 'number', decimals: 0 } });
    expect(screen.getByRole('figure', { name: 'Commits' })).toBeTruthy();
    expect(rowsOf()).toEqual([
      ['Axis', 'Web', 'API'],
      ['Mon', '12', '8'],
      ['Tue', '7', ''],
      ['Wed', '0', '5'],
    ]);
  });

  it('takes its axis heading and the headings of unnamed series from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, chart: 'Diagramm', columns: { ...DEFAULT_WIDGET_TEXTS.columns, series: 'Reihe' }, radar: { axis: 'Achse' } };
    render(<RadarChart payload={{ render: {}, data: { points: [{ axis: 'Mon', series: null, value: 3 }, { axis: 'Tue', series: null, value: 2 }, { axis: 'Wed', series: null, value: 1 }] } }} texts={texts} />);
    expect(within(alternative('Diagramm')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Achse', 'Reihe']);
  });

  it('opens the data view from the button, with every delivered value, and from a click on a point with drill_down', async () => {
    const user = userEvent.setup();
    const { unmount } = draw(POINTS, { drill_down: true });
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Commits' });
    expect(within(region).getAllByRole('row', { hidden: true }).length).toBeGreaterThan(3);
    unmount();
    cleanup();
    // A click near the first axis' vertex opens its row. The vertex stands above the centre of a 600 by 300 px plot.
    const picked = draw(POINTS, { drill_down: true });
    const wrapper = picked.container.querySelector('.recharts-wrapper')!;
    fireEvent.mouseMove(wrapper, { clientX: 300, clientY: 92, pageX: 300, pageY: 92 });
    // Recharts settles its tooltip state after the move, and the click reads it: wait until the tooltip shows a row.
    await waitFor(() => expect(picked.container.querySelector('.recharts-tooltip-wrapper [class*="tooltipRow"]')).not.toBeNull());
    fireEvent.click(wrapper, { clientX: 300, clientY: 92, pageX: 300, pageY: 92 });
    const opened = await screen.findByRole('region', { name: 'Data of Commits' });
    expect(await within(opened).findByText('Mon', { selector: '[aria-current="true"]' })).toBeTruthy();
  });

  it('leaves out of the tooltip the entry of a series with a gap at the hovered axis', async () => {
    // Tuesday's spoke points down and to the right of the centre of a 600 by 300 px plot; the API series has a null
    // value there, and with its Tuesday point left out no point at all.
    for (const points of [POINTS, POINTS.filter((point) => !(point.axis === 'Tue' && point.series === 'API'))]) {
      cleanup();
      const { container } = draw(points);
      fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 343, clientY: 175, pageX: 343, pageY: 175 });
      const entries = () => [...container.querySelectorAll('.recharts-tooltip-wrapper [class*="tooltipRow"]')].map((row) => row.textContent);
      await waitFor(() => expect(entries()).not.toEqual([]));
      expect(entries()).toEqual(['Web7']);
    }
  });

  it('draws no data view button and no clickable chart with drill-down off', () => {
    const { container } = draw(POINTS);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(container.querySelector('[class*="clickable"]')).toBeNull();
  });

  // drill_down "host" (widget contract FEATURE, "Host pick of a mark"): the spoke hands its pick to the host.
  it('picks the active spoke with Enter and with Space from the keyboard when drill_down is "host", and draws no data view of its own', async () => {
    const user = userEvent.setup();
    const picks = vi.fn();
    render(<RadarChart payload={{ render: { drill_down: 'host' }, data: { points: POINTS } }} label="Commits" pickMark={picks} />);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    screen.getByRole('figure', { name: 'Commits' }).querySelector<SVGElement>('svg.recharts-surface')!.focus();
    // The arrow moves the active spoke off the first one, so neither pick is of the first row.
    await user.keyboard('{ArrowRight}');
    const scrollHeld = await pressAndHold(user, ' ');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
    expect(picks).toHaveBeenCalledWith({ row: 1, values: ['Tue', 7, null] });
    expect(scrollHeld).toBe(true);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(2));
    expect(picks).toHaveBeenLastCalledWith({ row: 1, values: ['Tue', 7, null] });
    expect(screen.queryByRole('region', { name: 'Data of Commits' })).toBeNull();
  });
});

describe('treemap_chart', () => {
  const ITEMS: TreemapData['items'] = [
    { label: 'payments-api', value: 420, group: null },
    { label: 'web-console', value: 260, group: null },
    { label: 'mobile-app', value: 140, group: null },
  ];
  const draw = (items: TreemapData['items'], options: TreemapRender = {}, extra: Extra = {}) =>
    render(<TreemapChart payload={{ render: options, data: { items }, ...extra }} label="Commits" />);
  const rowsOf = () => within(alternative('Commits')).getAllByRole('row', { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent));
  const tiles = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[class*="treemapTile"]')];
  const heads = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[class*="treemapGroupHead"]')];
  const faces = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[class*="treemapGroupFace"]')];
  const boxOf = (element: HTMLElement) => ['left', 'top', 'width', 'height'].map((side) => Number.parseFloat(element.style[side as 'left']));
  const ratioOf = ([, , width, height]: number[]) => Math.max(width / height, height / width);
  // Every rendered tile lies inside its box of width by height, and no two overlap.
  const expectTiled = (boxes: number[][], width: number, height: number) => {
    for (const [left, top, w, h] of boxes) {
      expect(left).toBeGreaterThanOrEqual(-1e-6);
      expect(top).toBeGreaterThanOrEqual(-1e-6);
      expect(left + w).toBeLessThanOrEqual(width + 1e-6);
      expect(top + h).toBeLessThanOrEqual(height + 1e-6);
    }
    for (const [a, b] of boxes.flatMap((first, index) => boxes.slice(index + 1).map((second) => [first, second] as const))) {
      const across = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
      const down = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
      expect(across <= 1e-6 || down <= 1e-6).toBe(true);
    }
  };
  const expectBoxes = (got: number[][], want: number[][]) => {
    expect(got).toHaveLength(want.length);
    for (const [index, box] of got.entries()) for (const [side, value] of box.entries()) expect(value).toBeCloseTo(want[index][side], 6);
  };

  const sized = stubSizedObserver();

  it('lays the values out squarified: the whole box for one, squares for four equals, no tile in a box without room', () => {
    sized(100, 50);
    expectBoxes(tiles(draw([{ label: 'a', value: 7, group: null }]).container).map(boxOf), [[0, 0, 100, 50]]);
    cleanup();
    sized(100, 100);
    const four = draw([1, 2, 3, 4].map((at) => ({ label: `v${at}`, value: 1, group: null })));
    expectBoxes(tiles(four.container).map(boxOf), [
      [0, 0, 50, 50],
      [50, 0, 50, 50],
      [0, 50, 50, 50],
      [50, 50, 50, 50],
    ]);
    cleanup();
    // A box without room draws no tile, like a value of 0, and keeps every item in the text alternative.
    sized(0, 100);
    expect(tiles(draw(ITEMS).container)).toHaveLength(0);
  });

  it('gives every tile the area of its value over the total, and covers the box with no overlap', () => {
    sized(320, 200);
    const values = [12, 7, 5, 3, 2, 1, 1];
    const boxes = tiles(draw(values.map((value, at) => ({ label: `v${at}`, value, group: null }))).container).map(boxOf);
    const total = values.reduce((sum, value) => sum + value, 0);
    for (const [index, [, , width, height]] of boxes.entries()) expect(width * height).toBeCloseTo((values[index] * 320 * 200) / total, 6);
    expect(boxes.reduce((sum, [, , width, height]) => sum + width * height, 0)).toBeCloseTo(320 * 200, 6);
    expectTiled(boxes, 320, 200);
  });

  it('lays each row across the shorter side, as Bruls, Huizing and van Wijk do: the textbook case keeps its worst aspect ratio under 3', () => {
    // The paper's values 6, 6, 4, 3, 2, 2, 1 in a 6 by 4 box (here 600 by 400): rows across the shorter side give a
    // worst aspect ratio of 2.78; rows across the longer side would leave a 36:1 sliver.
    sized(600, 400);
    const boxes = tiles(draw([6, 6, 4, 3, 2, 2, 1].map((value, at) => ({ label: `v${at}`, value, group: null }))).container).map(boxOf);
    expect(boxes).toHaveLength(7);
    expect(Math.max(...boxes.map(ratioOf))).toBeCloseTo(25 / 9, 6);
    expectBoxes(boxes.slice(0, 2), [
      [0, 0, 300, 200],
      [0, 200, 300, 200],
    ]);
  });

  it('keeps the aspect ratios low over random sorted sets, as the rendered tiles show', () => {
    // A fixed generator (the Park and Miller minimal standard), so the sets are the same on every run.
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    sized(578, 222);
    const ratios: number[] = [];
    for (let set = 0; set < 40; set += 1) {
      const values = Array.from({ length: 12 }, () => 1 + Math.floor(next() * 100)).sort((a, b) => b - a);
      const boxes = tiles(draw(values.map((value, at) => ({ label: `v${at}`, value, group: null }))).container).map(boxOf);
      expect(boxes).toHaveLength(12);
      expectTiled(boxes, 578, 222);
      ratios.push(...boxes.map(ratioOf));
      cleanup();
    }
    expect(ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length).toBeLessThan(2);
    expect(Math.max(...ratios)).toBeLessThan(25);
  }, 60_000);

  it('lays the same tiles out whatever order the items are delivered in, and keeps the delivered order for colours and views', async () => {
    const user = userEvent.setup();
    sized(600, 400);
    const items: TreemapData['items'] = [
      { label: 'p', value: 3, group: null },
      { label: 'q', value: 6, group: null },
      { label: 'r', value: 1, group: null },
      { label: 's', value: 4, group: null },
      { label: 't', value: 2, group: null },
    ];
    // Squarified assumes the values descending: the same items delivered unsorted lay out the same tile for each
    // of them as the same items delivered largest first.
    const boxesOf = (entries: TreemapData['items']) => {
      const { container, unmount } = draw(entries);
      const boxes = new Map(tiles(container).map((tile) => [tile.getAttribute('aria-label')!.split(':')[0]!, boxOf(tile)]));
      unmount();
      cleanup();
      return boxes;
    };
    const unsorted = boxesOf(items);
    const sorted = boxesOf([...items].sort((one, other) => (other.value ?? 0) - (one.value ?? 0)));
    expect([...unsorted.keys()]).toEqual(['p', 'q', 'r', 's', 't']);
    for (const [name, box] of unsorted) for (const [side, value] of box.entries()) expect(value).toBeCloseTo(sorted.get(name)![side], 6);
    // The delivered order stays for the colours, the text alternative and the data view, whatever the sizes are.
    const { container } = draw(items, { drill_down: true });
    expect(tiles(container).map((tile) => tile.style.getPropertyValue('--tile'))).toEqual([seriesColor(0), seriesColor(1), seriesColor(2), seriesColor(3), seriesColor(4)]);
    expect(rowsOf().slice(1).map((row) => row[0])).toEqual(['p', 'q', 'r', 's', 't']);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Commits' });
    expect(within(region).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.children[0]?.textContent)).toEqual(['p', 'q', 'r', 's', 't']);
  });

  it('draws one tile per positive item, as large as its value over the total, in the delivered order and palette colour', () => {
    sized(200, 100);
    const { container } = draw([
      { label: 'a', value: 3, group: null },
      { label: 'b', value: 1, group: null },
    ]);
    expect(tiles(container)).toHaveLength(2);
    expectBoxes(
      tiles(container).map(boxOf),
      [
        [0, 0, 150, 100],
        [150, 0, 50, 100],
      ],
    );
    expect(tiles(container).map((tile) => tile.getAttribute('data-share'))).toEqual(['75', '25']);
    // The delivered order of a treemap of many: the tiles come in the items' order, the first item's tile first in
    // the layout, at the box's corner.
    cleanup();
    const many = tiles(draw(ITEMS).container);
    expect(many.map((tile) => tile.getAttribute('aria-label'))).toEqual(['payments-api: 420', 'web-console: 260', 'mobile-app: 140']);
    expect(boxOf(many[0]).slice(0, 2)).toEqual([0, 0]);
  });

  it('keeps every tile at its slot: a tile too small for text draws no text box, and nothing leaves the box', () => {
    sized(200, 100);
    const { container } = draw([
      { label: 'large', value: 100, group: null },
      { label: 'tiny', value: 1, group: null },
    ]);
    const [large, tiny] = tiles(container);
    // A sliver of under 2 px: it writes nothing, so its box is all it has (no text with padding inside it).
    expect(boxOf(tiny)[2]).toBeCloseTo((200 * 1) / 101, 6);
    expect(tiny.children).toHaveLength(0);
    expect(large.querySelector('[class*="treemapText"]')).not.toBeNull();
    expectTiled(tiles(container).map(boxOf), 200, 100);
    cleanup();
    // 60 small items in a small box: every tile still inside its slot and no two overlapping.
    sized(240, 120);
    const crowd = tiles(draw(Array.from({ length: 60 }, (_, at) => ({ label: `item ${at}`, value: 60 - at, group: null }))).container).map(boxOf);
    expect(crowd).toHaveLength(60);
    expectTiled(crowd, 240, 120);
  });

  it('draws no tile for a positive value whose area scales to 0, and keeps it in the data view', () => {
    const { container } = draw([
      { label: 'huge', value: 1e308, group: null },
      { label: 'tiny', value: 5e-324, group: null },
    ]);
    expect(tiles(container)).toHaveLength(1);
    expect(boxOf(tiles(container)[0]).every(Number.isFinite)).toBe(true);
    expect(rowsOf().slice(1).map((row) => row[0])).toEqual(['huge', 'tiny']);
  });

  it('draws no tile for the item the rows before it leave no room for, in a wide box and a tall one', () => {
    // 1e-20 beside 1 keeps an area above 0, but the first row takes the whole box once rounded, so no room is left.
    const items: TreemapData['items'] = [
      { label: 'huge', value: 1, group: null },
      { label: 'tiny', value: 1e-20, group: null },
    ];
    sized(600, 300);
    expect(tiles(draw(items).container).map(boxOf)).toEqual([[0, 0, 600, 300]]);
    cleanup();
    sized(300, 600);
    expect(tiles(draw(items).container).map(boxOf)).toEqual([[0, 0, 300, 600]]);
    // A group the rows before it leave no room for draws no face either, and its item stays in the text alternative.
    cleanup();
    sized(600, 300);
    const grouped = draw([
      { label: 'huge', value: 1, group: 'Big' },
      { label: 'tiny', value: 1e-20, group: 'Small' },
    ]);
    expect(faces(grouped.container)).toHaveLength(1);
    expect(tiles(grouped.container)).toHaveLength(1);
  });

  it('draws no tile at all for the item the rows before it leave no room for, and keeps it in the text alternative', () => {
    // The same 1e-20 beside 1: with drill_down the tile would be a button, and an item with no room must leave
    // neither a button nor an image behind, while the text alternative still lists it.
    sized(600, 300);
    const { container } = draw(
      [
        { label: 'huge', value: 1, group: null },
        { label: 'tiny', value: 1e-20, group: null },
      ],
      { drill_down: true },
    );
    expect(within(container).queryByRole('img', { name: /^tiny:/ })).toBeNull();
    expect(within(container).queryByRole('button', { name: /^tiny:/ })).toBeNull();
    expect(within(container).getByRole('button', { name: /^huge:/ })).toBeTruthy();
    expect(rowsOf().slice(1).map((row) => row[0])).toEqual(['huge', 'tiny']);
  });

  it('names every tile and its value whatever the tile shows, and colours it by its palette place', () => {
    const { container } = draw(ITEMS);
    expect(tiles(container).map((tile) => tile.getAttribute('aria-label'))).toEqual(['payments-api: 420', 'web-console: 260', 'mobile-app: 140']);
    expect(tiles(container).map((tile) => tile.style.getPropertyValue('--tile'))).toEqual([seriesColor(0), seriesColor(1), seriesColor(2)]);
  });

  it('names a tile in a tooltip on hover and on keyboard focus: its group with its total, its label and its value, in that order', async () => {
    const user = userEvent.setup();
    const { container } = draw(
      [
        { label: 'payments-api', value: 990, group: 'Web' },
        { label: 'tiny-tool', value: 10, group: 'Data' },
      ],
      {},
      { value_format: { value_type: 'number', unit_label: 'commits' } },
    );
    const small = tiles(container).find((tile) => tile.getAttribute('aria-label')?.startsWith('tiny-tool'))!;
    // The tile is too small for its label, so only the tooltip names it; no browser title shows a second one.
    expect(small.textContent).toBe('');
    expect(small.hasAttribute('title')).toBe(false);
    const tooltip = () => document.body.querySelector<HTMLElement>('[class*="treemapTooltip"]');
    const partsOf = (element: HTMLElement) => [...element.querySelectorAll('[data-part]')].map((part) => [part.getAttribute('data-part'), part.textContent]);

    await user.hover(small);
    await waitFor(() => expect(tooltip()).not.toBeNull());
    expect(partsOf(tooltip()!)).toEqual([['group', 'Data'], ['group-total', '10\u00a0commits'], ['label', 'tiny-tool'], ['value', '10\u00a0commits']]);
    await user.unhover(small);
    await waitFor(() => expect(tooltip()).toBeNull());

    // The treemap is one Tab stop: the first Tab takes the tile the roving index holds, and the arrows move both
    // to the next tile, whose tooltip opens on the focus.
    await user.tab();
    expect(document.activeElement).toBe(tiles(container)[0]);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(small);
    await waitFor(() => expect(partsOf(tooltip()!)).toEqual([['group', 'Data'], ['group-total', '10\u00a0commits'], ['label', 'tiny-tool'], ['value', '10\u00a0commits']]));
  });

  it('is one Tab stop of tiles: one tile takes it and the roving index and the focus move with the arrows', async () => {
    const user = userEvent.setup();
    sized(100, 100);
    const { container } = draw([1, 2, 3, 4].map((at) => ({ label: `v${at}`, value: 1, group: null })));
    const list = tiles(container);
    // Only one tile of the four holds the Tab stop, and every tile carries an explicit place in the roving set.
    expect(list.map((tile) => tile.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);
    await user.tab();
    expect(document.activeElement).toBe(list[0]);
    // The four equal tiles sit in a square: Down takes the one under, Right the one beside it.
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(list[2]);
    expect(list.map((tile) => tile.getAttribute('tabindex'))).toEqual(['-1', '-1', '0', '-1']);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(list[3]);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(list[2]);
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(list[0]);
    // Home and End take the first and the last tile of the treemap.
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(list[3]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(list[0]);
  });

  // Alt+Left and Alt+Right (Cmd with the arrows on macOS) are the browser's own back and forward.
  it.each(['altKey', 'ctrlKey', 'metaKey', 'shiftKey', null] as const)('takes the arrows, Home and End with %s held only when it is Shift or nothing', (modifier) => {
    const taken = modifier === null || modifier === 'shiftKey';
    sized(100, 100);
    const { container } = draw([1, 2, 3, 4].map((at) => ({ label: `v${at}`, value: 1, group: null })));
    const list = tiles(container);
    // Four equal tiles in a square: each key starts on a tile it can leave.
    const moves = [
      { key: 'ArrowRight', from: 0, to: 1 },
      { key: 'ArrowDown', from: 0, to: 2 },
      { key: 'End', from: 0, to: 3 },
      { key: 'ArrowLeft', from: 3, to: 2 },
      { key: 'ArrowUp', from: 3, to: 1 },
      { key: 'Home', from: 3, to: 0 },
    ];
    for (const { key, from, to } of moves) {
      act(() => list[from]!.focus());
      // fireEvent answers whether the browser default survived.
      const kept = fireEvent.keyDown(list[from]!, { key, ...(modifier === null ? {} : { [modifier]: true }) });
      expect(kept, `${key} keeps its default`).toBe(!taken);
      expect(list.indexOf(document.activeElement as HTMLElement), `the focus after ${key}`).toBe(taken ? to : from);
      expect(list.findIndex((tile) => tile.getAttribute('tabindex') === '0'), `the Tab stop after ${key}`).toBe(taken ? to : from);
    }
  });

  it('keeps the group headers out of the roving set, and the roving set in the drawn order of the tiles', async () => {
    sized(600, 300);
    const { container } = draw([
      { label: 'a', value: 4, group: 'Web' },
      { label: 'b', value: 3, group: null },
      { label: 'c', value: 2, group: 'Web' },
      { label: 'd', value: 1, group: 'Data' },
    ]);
    expect(heads(container).every((head) => head.getAttribute('tabindex') === null)).toBe(true);
    expect(heads(container).every((head) => head.getAttribute('tabindex') !== '0')).toBe(true);
    // The tiles of a group come with their group, in delivered order: a Web tile, a lone one, a Data one.
    const named = tiles(container).map((tile) => tile.getAttribute('aria-label')?.slice(0, 1));
    expect(named).toEqual(['a', 'c', 'b', 'd']);
    expect(tiles(container).map((tile) => tile.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);
  });

  describe('the Tab stop after new data', () => {
    type Item = TreemapData['items'][number];
    const item = (label: string, value: number, group: string | null = null): Item => ({ label, value, group });
    // The pick function lets `drill_down: 'host'` draw its buttons; without drill-down it changes nothing.
    const chart = (items: Item[], options: TreemapRender = {}) => <TreemapChart payload={{ render: options, data: { items } }} label="Commits" pickMark={() => {}} />;
    const labelOf = (tile: Element | null) => tile?.getAttribute('aria-label')?.split(':')[0];
    const stopsOf = (container: HTMLElement) => tiles(container).filter((tile) => tile.tabIndex === 0).map(labelOf);
    /** Draws `before`, focuses the tile `focused`, and draws `after` in its place. */
    const redraw = (before: Item[], focused: string, after: Item[], options: TreemapRender = {}) => {
      sized(400, 300);
      const { container, rerender } = render(chart(before, options));
      const tile = tiles(container).find((candidate) => labelOf(candidate) === focused)!;
      act(() => tile.focus());
      expect(stopsOf(container)).toEqual([focused]);
      rerender(chart(after, options));
      return { container, tile, rerender };
    };

    it.each([
      ['a tile before it is no longer drawn', [item('A', 3), item('B', 2), item('C', 1)], [item('A', 0), item('B', 2), item('C', 1)]],
      ['a tile before it is drawn for the first time', [item('A', 0), item('B', 2), item('C', 1)], [item('A', 3), item('B', 2), item('C', 1)]],
      [
        'a group before it is no longer drawn',
        [item('A', 3, 'Web'), item('B', 2, 'Data'), item('C', 1, 'Data')],
        [item('A', 0, 'Web'), item('B', 2, 'Data'), item('C', 1, 'Data')],
      ],
      [
        'a tile joins a group before it',
        [item('A', 3, 'Web'), item('B', 2, 'Data'), item('C', 1, 'Data'), item('D', 0, 'Web')],
        [item('A', 3, 'Web'), item('B', 2, 'Data'), item('C', 1, 'Data'), item('D', 4, 'Web')],
      ],
    ])('stays with the focus when %s', (_change, before, after) => {
      for (const options of [{}, { drill_down: 'host' }] as TreemapRender[]) {
        const { container, tile } = redraw(before, 'B', after, options);
        expect(tile.tagName).toBe(options.drill_down ? 'BUTTON' : 'SPAN');
        expect(document.activeElement).toBe(tile);
        expect(labelOf(tile)).toBe('B');
        expect(stopsOf(container)).toEqual(['B']);
        cleanup();
      }
    });

    // The element of a tile is the one of its row, so with a row gone the focused element shows the next row's item.
    it('stays with the focused element when a row before it leaves the data', () => {
      const { container, tile } = redraw([item('A', 0), item('B', 4), item('C', 3), item('D', 2)], 'C', [item('B', 4), item('C', 3), item('D', 2)]);
      expect(document.activeElement).toBe(tile);
      expect(labelOf(tile)).toBe('D');
      expect(stopsOf(container)).toEqual(['D']);
    });

    it('starts the arrows from the focused tile and takes the Tab stop along', () => {
      const { container, tile } = redraw([item('A', 4), item('B', 3), item('C', 2), item('D', 1)], 'C', [item('A', 0), item('B', 3), item('C', 2), item('D', 1)]);
      expect(stopsOf(container)).toEqual(['C']);
      fireEvent.keyDown(tile, { key: 'ArrowRight' });
      expect(labelOf(document.activeElement)).toBe('D');
      expect(stopsOf(container)).toEqual(['D']);
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(tile);
      expect(stopsOf(container)).toEqual(['C']);
    });

    it('goes to the tile at the same position, or to the last one, when the held tile is no longer drawn', () => {
      const all = [item('A', 4), item('B', 3), item('C', 2), item('D', 1)];
      const { container, rerender } = redraw(all, 'B', [item('A', 4), item('B', 0), item('C', 2), item('D', 1)]);
      expect(stopsOf(container)).toEqual(['C']);
      rerender(chart([item('A', 4)]));
      expect(stopsOf(container)).toEqual(['A']);
    });

    it('goes to the tile at the position the held tile was last drawn at, after new data moved it', () => {
      const without = (gone: string) => [...'ABCDEF'].map((label) => item(label, gone.includes(label) ? 0 : 5));
      const { container, rerender } = redraw(without(''), 'D', without('A'));
      expect(stopsOf(container)).toEqual(['D']);
      rerender(chart(without('AD')));
      expect(tiles(container).map(labelOf)).toEqual(['B', 'C', 'E', 'F']);
      expect(stopsOf(container)).toEqual(['E']);
    });
  });

  // Only the tile the roving index holds takes the Tab stop, so a tile the arrow keys never reach is out of the
  // keyboard's reach. From every tile, the arrows alone must reach every other tile, whatever the layout: a
  // nearest-tile rule can leave a tile no key leads to without any tie, so these layouts left one out before.
  const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  const unreachedOf = (container: HTMLElement) => {
    const list = tiles(container);
    const next = list.map((tile) =>
      ARROWS.map((key) => {
        tile.focus();
        fireEvent.keyDown(tile, { key });
        return list.indexOf(document.activeElement as HTMLElement);
      }),
    );
    const unreached: string[] = [];
    for (const start of list.keys()) {
      const reached = new Set([start]);
      const queue = [start];
      while (queue.length > 0) for (const to of next[queue.shift()!]) if (to >= 0 && !reached.has(to)) reached.add(to) && queue.push(to);
      for (const at of list.keys()) if (!reached.has(at)) unreached.push(`${at} from ${start}`);
    }
    return unreached;
  };

  it('reaches every tile from every tile by the arrows, in the layouts a nearest-tile rule left a tile out of', () => {
    for (const [values, width, height] of [
      [[6, 2, 5, 7, 7, 1], 350, 400],
      [[2, 1, 3, 3, 6, 2], 419, 414],
      [[6, 1, 1, 7, 1, 3, 4, 2, 6, 1, 1], 362, 593],
      [[7, 2, 2, 2, 9, 9, 1, 1, 2], 390, 372],
      [[2, 2, 7, 1, 2, 2, 8, 7, 4, 2], 224, 222],
      [[1, 7, 7, 6, 1, 3, 3, 1, 3], 395, 249],
      [[8, 1, 1, 2, 7, 7, 3, 4, 2, 2], 222, 220],
      [[3, 1, 2, 9, 1, 6, 9, 2, 1, 2, 6, 7], 577, 368],
    ] as [number[], number, number][]) {
      sized(width, height);
      const { container, unmount } = draw(values.map((value, at) => ({ label: `v${at}`, value, group: null })));
      expect(tiles(container)).toHaveLength(values.length);
      expect(unreachedOf(container), `${values.join(', ')} in ${width} by ${height}`).toEqual([]);
      unmount();
    }
  }, 60_000);

  it('takes no tile beside the focused one in the same row for Up or Down, whose centre differs from it only by rounding', () => {
    // The values 2, 1, 3, 3, 6, 2 in 419 by 414 draw the second and the sixth tile side by side along the bottom
    // edge, as high as each other: their centres differ only in the last bits of the sums that place them. Neither
    // lies below or above the other. Down from either goes to the third tile, whose centre lies lower, and Up from
    // either to the first, the nearest tile above.
    sized(419, 414);
    const { container } = draw([2, 1, 3, 3, 6, 2].map((value, at) => ({ label: `v${at}`, value, group: null })));
    const list = tiles(container);
    const press = (from: number, key: string) => {
      list[from].focus();
      fireEvent.keyDown(list[from], { key });
      return list.indexOf(document.activeElement as HTMLElement);
    };
    expect(press(1, 'ArrowDown'), 'Down from the second tile').toBe(2);
    expect(press(5, 'ArrowDown'), 'Down from the sixth tile').toBe(2);
    expect(press(1, 'ArrowUp'), 'Up from the second tile').toBe(0);
    expect(press(5, 'ArrowUp'), 'Up from the sixth tile').toBe(0);
  });

  // The sweep draws each layout once and walks the arrow keys over the drawn tile boxes with the key rule the
  // treemap's own key handler runs, so a few thousand layouts stay quick; the layouts above walk the keys in the DOM.
  // Right and Left are also held to the tiles as the DOM draws them, the order a screen reader reads: from each
  // drawn tile, Right names the next drawn tile and Left the one before, held at the two ends.
  it('reaches every tile from every tile by the arrows over a seeded sweep of flat and grouped layouts, Right and Left in drawn order', () => {
    let seed = 20261216;
    const random = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), seed | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
    const failures: string[] = [];
    for (let layout = 0; layout < 3000; layout += 1) {
      const count = 2 + Math.floor(random() * 11);
      const grouped = layout % 3 === 2;
      const items = Array.from({ length: count }, (_, at) => ({ label: `v${at}`, value: 1 + Math.floor(random() * 9), group: grouped ? ['Web', 'Data', null][Math.floor(random() * 3)] : null }));
      const width = 200 + Math.floor(random() * 400);
      const height = 200 + Math.floor(random() * 400);
      sized(width, height);
      const { container, unmount } = draw(items);
      const drawn = tiles(container);
      const boxes = [...drawn]
        .sort((one, other) => Number(one.getAttribute('data-tile')) - Number(other.getAttribute('data-tile')))
        .map((tile) => {
          const [x, y, w, h] = boxOf(tile);
          return { x, y, width: w, height: h };
        });
      // The key handler reads the focused tile's data-tile and focuses the tile that carries the index it gets back.
      const drawnAt = drawn.map((tile) => Number(tile.getAttribute('data-tile')));
      unmount();
      if (boxes.length !== count) failures.push(`${count} items drew ${boxes.length} tiles`);
      const name = () => `${items.map((item) => `${item.value}${item.group ? `:${item.group}` : ''}`).join(', ')} in ${width} by ${height}`;
      for (const [place, at] of drawnAt.entries()) {
        const right = drawnAt.indexOf(tileTowards(boxes, at, 'ArrowRight'));
        const left = drawnAt.indexOf(tileTowards(boxes, at, 'ArrowLeft'));
        if (right !== Math.min(place + 1, drawnAt.length - 1)) failures.push(`${name()}: Right from drawn tile ${place} goes to drawn tile ${right}`);
        if (left !== Math.max(place - 1, 0)) failures.push(`${name()}: Left from drawn tile ${place} goes to drawn tile ${left}`);
      }
      for (const start of boxes.keys()) {
        const reached = new Set([start]);
        const queue = [start];
        while (queue.length > 0) {
          const from = queue.shift()!;
          for (const key of ARROWS) {
            const to = tileTowards(boxes, from, key);
            if (!reached.has(to)) reached.add(to) && queue.push(to);
          }
        }
        if (reached.size < boxes.length) failures.push(`${name()}: ${reached.size} of ${boxes.length} from ${start}`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('keeps the drill-down tiles one Tab stop of buttons that the arrows move between', async () => {
    const user = userEvent.setup();
    sized(100, 100);
    const { container } = draw([1, 2, 3, 4].map((at) => ({ label: `v${at}`, value: 1, group: null })), { drill_down: true });
    const list = tiles(container);
    expect(list.map((tile) => tile.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON']);
    expect(list.map((tile) => tile.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);
    // The Show data button of the drill-down takes its own Tab stop before the tiles; the next one takes the tile
    // the roving set holds.
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show data' }));
    await user.tab();
    expect(document.activeElement).toBe(list[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(list[2]);
    expect(list.map((tile) => tile.getAttribute('tabindex'))).toEqual(['-1', '-1', '0', '-1']);
  });

  it('formats the values with value_format, in the tiles and the text alternative', () => {
    const { container } = draw(ITEMS, {}, { value_format: { value_type: 'number', unit_label: 'commits' } });
    expect(tiles(container).map((tile) => tile.querySelector('[class*="treemapValue"]')?.textContent)).toEqual([
      '420\u00a0commits',
      '260\u00a0commits',
      '140\u00a0commits',
    ]);
    expect(rowsOf()).toEqual([
      ['Label', 'Value'],
      ['payments-api', '420\u00a0commits'],
      ['web-console', '260\u00a0commits'],
      ['mobile-app', '140\u00a0commits'],
    ]);
  });

  it('draws no tile for a negative item, notes it under the treemap, and keeps it in the data view and the text alternative', () => {
    const items: TreemapData['items'] = [
      { label: 'api', value: 16, group: null },
      { label: 'web', value: 14, group: null },
      { label: 'db', value: 12, group: null },
      { label: 'cron', value: 10, group: null },
      { label: 'auth', value: 9, group: null },
      { label: 'docs', value: 8, group: null },
      { label: 'ml', value: 7, group: null },
      { label: 'queue', value: 6, group: null },
      { label: 'cache', value: 5, group: null },
      { label: 'credit', value: -5, group: null },
    ];
    const { container } = draw(items);
    expect(tiles(container)).toHaveLength(9);
    // The note shows under the treemap and stands in the hidden text alternative, beside its table.
    expect(screen.getAllByText('1 item below 0 is not shown')).toHaveLength(2);
    expect(rowsOf().slice(1)).toContainEqual(['credit', '-5']);
  });

  it('keeps the data view and the text alternative with the signed values when no item is above 0', async () => {
    const user = userEvent.setup();
    // One item below 0: the treemap itself shows its empty state, but the delivered value stays inspectable, so the
    // Show data action of drill_down and the text alternative keep it.
    const { container } = draw([{ label: 'credit', value: -5, group: null }], { drill_down: true });
    expect(screen.getByText('No data to show')).toBeTruthy();
    expect(tiles(container)).toHaveLength(0);
    expect(screen.getAllByText('1 item below 0 is not shown')).toHaveLength(2);
    expect(rowsOf().slice(1)).toContainEqual(['credit', '-5']);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Commits' });
    expect(await within(region).findByText('credit')).toBeTruthy();
    expect(within(region).getByText('-5')).toBeTruthy();
  });

  it('notes several negative items in the plural, and shares the total of the positive items only', () => {
    const items: TreemapData['items'] = [
      { label: 'a', value: 3, group: null },
      { label: 'b', value: 1, group: null },
      { label: 'c', value: -2, group: null },
      { label: 'd', value: -4, group: null },
      { label: 'e', value: -6, group: null },
    ];
    const { container } = draw(items, { show_share: true });
    expect(tiles(container)).toHaveLength(2);
    // The shares go over the sum of the values above 0, so a 3 beside a 1 is 75% and 25%, not shares of 3 of -8.
    expect(tiles(container).map((tile) => tile.getAttribute('data-share'))).toEqual(['75', '25']);
    expect(screen.getAllByText('3 items below 0 are not shown')).toHaveLength(2);
  });

  it('writes a share on the items above 0 only, and leaves the share cell of an item at or below 0 empty', () => {
    draw(
      [
        { label: 'a', value: 3, group: null },
        { label: 'b', value: 1, group: null },
        { label: 'c', value: -2, group: null },
        { label: 'd', value: 0, group: null },
      ],
      { show_share: true },
    );
    // An item below 0 holds no share of the positive sum, as a 0 holds none: its cell is empty, not a negative share.
    expect(rowsOf().slice(1)).toEqual([
      ['a', '3', '75%'],
      ['b', '1', '25%'],
      ['c', '-2', ''],
      ['d', '0', ''],
    ]);
  });

  it('shows the empty state with its note when no item is above 0', () => {
    draw([
      { label: 'a', value: -1, group: null },
      { label: 'b', value: -2, group: null },
    ]);
    expect(screen.getByText('No data to show')).toBeTruthy();
    // The note stands under the treemap and in the hidden text alternative, whose table keeps the signed values.
    expect(screen.getAllByText('2 items below 0 are not shown')).toHaveLength(2);
    expect(rowsOf().slice(1)).toEqual([['a', '-1'], ['b', '-2']]);
  });

  it.each([
    ['all zero', [{ label: 'a', value: 0, group: null }, { label: 'b', value: 0, group: null }]],
    ['all null', [{ label: 'a', value: null, group: null }, { label: 'b', value: null, group: null }]],
    ['zero and null', [{ label: 'a', value: 0, group: null }, { label: 'b', value: null, group: null }]],
  ])('shows the empty state when the values are %s', (_name, items) => {
    draw(items);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('draws no tile for a value of 0 or null, and keeps the item in the data view', () => {
    const { container } = draw([
      { label: 'a', value: 3, group: null },
      { label: 'b', value: 0, group: null },
      { label: 'c', value: null, group: null },
      { label: 'd', value: 1, group: null },
    ]);
    expect(tiles(container)).toHaveLength(2);
    expect(rowsOf()).toHaveLength(5);
    expect(rowsOf().slice(1).map((row) => row[0])).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps a group literally named "Other" apart from the items without a group', () => {
    const { container } = draw([
      { label: 'a', value: 2, group: 'Other' },
      { label: 'b', value: 1, group: null },
    ]);
    expect(faces(container)).toHaveLength(2);
    expect(faces(container).map((face) => face.style.getPropertyValue('--tile'))).toEqual([seriesColor(0), seriesColor(1)]);
    expect(tiles(container).map((tile) => tile.style.getPropertyValue('--tile'))).toEqual([seriesColor(0), seriesColor(1)]);
    expect(tiles(container).map((tile) => tile.getAttribute('data-share'))).toEqual(['66.67', '33.33']);
  });

  it('nests the items one level by group in first-seen order, a null group under the widget text "Other"', () => {
    sized(400, 200);
    const { container } = draw([
      { label: 'a', value: 4, group: 'Web' },
      { label: 'b', value: 3, group: null },
      { label: 'c', value: 2, group: 'Web' },
      { label: 'd', value: 1, group: 'Data' },
    ]);
    // The groups keep their first-seen order, each header writing its name and total.
    expect(heads(container).map((head) => head.textContent)).toEqual(['Web, 6', 'Other, 3', 'Data, 1']);
    expect(heads(container).map((head) => head.getAttribute('title'))).toEqual(['Web: 6', 'Other: 3', 'Data: 1']);
    expect(faces(container)).toHaveLength(3);
    expect(faces(container).map((face) => face.style.getPropertyValue('--tile'))).toEqual([seriesColor(0), seriesColor(1), seriesColor(2)]);
    // Every tile sits inside its group's face, in that group's colour.
    for (const face of faces(container)) {
      const [left, top, width, height] = boxOf(face);
      const inside = tiles(container).filter((tile) => {
        const [x, y] = boxOf(tile);
        return x >= left && y >= top && x < left + width && y < top + height;
      });
      expect(inside.length).toBeGreaterThan(0);
      expect(new Set(inside.map((tile) => tile.style.getPropertyValue('--tile')))).toEqual(new Set([face.style.getPropertyValue('--tile')]));
    }
    expect(tiles(container).map((tile) => tile.getAttribute('aria-label'))).toEqual(['a: 4, Web', 'c: 2, Web', 'b: 3, Other', 'd: 1, Data']);
    expect(tiles(container).map((tile) => tile.getAttribute('data-share'))).toEqual(['40', '20', '30', '10']);
  });

  it('hides a group header that does not fit its group box, keeping the group in the tile tooltips', () => {
    sized(120, 100);
    const { container } = draw([
      { label: 'a', value: 1, group: 'A group with a long name' },
      { label: 'b', value: 1, group: 'Web' },
    ]);
    expect(heads(container).map((head) => head.textContent)).toEqual(['Web']);
    expect(faces(container)).toHaveLength(2);
    expect(tiles(container).at(0)?.getAttribute('aria-label')).toBe('a: 1, A group with a long name');
  });

  it('names a group too small for its header by its name and total, in its tiles tooltips and to a screen reader', async () => {
    sized(300, 120);
    const user = userEvent.setup();
    const { container } = draw([
      { label: 'web-console', value: 120, group: 'Web' },
      { label: 'payments', value: 90, group: 'Web' },
      { label: 'mobile', value: 60, group: 'Web' },
      { label: 'warehouse', value: 110, group: 'Data' },
      { label: 'etl', value: 70, group: 'Data' },
      { label: 'reports', value: 50, group: 'Data' },
      { label: 'api', value: 16, group: 'Platform' },
      { label: 'cron', value: 6, group: 'Platform' },
      { label: 'docs', value: 9, group: 'Platform' },
      { label: 'ml', value: 12, group: 'Platform' },
    ]);
    // The small group draws no header, so no visible text names it.
    expect(heads(container).map((head) => head.textContent)).toEqual(['Web, 270', 'Data, 230']);
    // A screen reader meets its tiles inside a group named by the group's name and total, as every group is.
    const platform = screen.getByRole('group', { name: 'Platform: 43' });
    expect(within(platform).getAllByRole('img').map((tile) => tile.getAttribute('aria-label'))).toEqual(['api: 16, Platform', 'cron: 6, Platform', 'docs: 9, Platform', 'ml: 12, Platform']);
    expect(screen.getByRole('group', { name: 'Web: 270' })).toBeTruthy();
    // A tile's tooltip starts with its group's name and total.
    const tooltip = () => document.body.querySelector<HTMLElement>('[class*="treemapTooltip"]');
    await user.hover(within(platform).getAllByRole('img')[0]);
    await waitFor(() => expect(tooltip()).not.toBeNull());
    expect([...tooltip()!.querySelectorAll('[data-part]')].slice(0, 2).map((part) => [part.getAttribute('data-part'), part.textContent])).toEqual([['group', 'Platform'], ['group-total', '43']]);
    expect(tooltip()!.firstElementChild?.textContent).toBe('Platform, 43');
  });

  it('writes the label and value of a tile where they fit by value_labels, and hides what does not', () => {
    sized(120, 160);
    const items: TreemapData['items'] = [
      { label: 'Long label here', value: 3, group: null },
      { label: 'x', value: 1, group: null },
    ];
    const { container } = draw(items);
    // The first tile of 120 by 120 is narrower than its label (an estimated 128 px with its padding): the label is
    // written for the styles to cut, and the value fits under it. The second of 120 by 40 fits the label's line and
    // padding (32 px) but not the value's second line (50 px).
    expect(tiles(container).map((tile) => tile.querySelector('[class*="treemapLabel"]')?.textContent ?? null)).toEqual(['Long label here', 'x']);
    expect(tiles(container).map((tile) => tile.querySelector('[class*="treemapValue"]')?.textContent ?? null)).toEqual(['3', null]);
    // The tooltip and the text alternative keep both anyway.
    expect(tiles(container).at(0)?.getAttribute('aria-label')).toBe('Long label here: 3');
    expect(rowsOf().slice(1)).toEqual([
      ['Long label here', '3'],
      ['x', '1'],
    ]);
    cleanup();
    // A second tile of 120 by 30 is too low for even the label's line with its padding.
    sized(120, 120);
    expect(tiles(draw(items).container).map((tile) => tile.querySelector('[class*="treemapLabel"]')?.textContent ?? null)).toEqual(['Long label here', null]);
    cleanup();
    sized(600, 300);
    const wide = draw(items).container;
    expect(tiles(wide).map((tile) => tile.querySelector('[class*="treemapLabel"]')?.textContent)).toEqual(['Long label here', 'x']);
    expect(tiles(wide).map((tile) => tile.querySelector('[class*="treemapValue"]')?.textContent)).toEqual(['3', '1']);
    cleanup();
    // `always` writes both whatever the tile fits, `never` neither; the text alternative keeps every value.
    const always = draw(items, { value_labels: 'always' }).container;
    expect(tiles(always).map((tile) => tile.querySelector('[class*="treemapLabel"]')?.textContent)).toEqual(['Long label here', 'x']);
    expect(tiles(always).map((tile) => tile.querySelector('[class*="treemapValue"]')?.textContent)).toEqual(['3', '1']);
    cleanup();
    const never = draw(items, { value_labels: 'never' }).container;
    expect(never.querySelectorAll('[class*="treemapLabel"], [class*="treemapValue"]')).toHaveLength(0);
    expect(rowsOf().slice(1)).toEqual([
      ['Long label here', '3'],
      ['x', '1'],
    ]);
  });

  it('sets the room the fit arithmetic counts around the text on the box, for the styles to draw: 8 px of padding and a 2 px line gap', () => {
    sized(120, 160);
    const box = tiles(draw(ITEMS).container)[0].parentElement!;
    expect(box.style.getPropertyValue('--treemap-pad')).toBe('8px');
    expect(box.style.getPropertyValue('--treemap-gap')).toBe('2px');
  });

  it('writes the share of the total beside the value and in the tooltip with show_share, like other percents', () => {
    const { container } = draw(
      [
        { label: 'a', value: 3, group: null },
        { label: 'b', value: 1, group: null },
      ],
      { show_share: true },
    );
    expect(tiles(container).map((tile) => tile.querySelector('[class*="treemapShare"]')?.textContent)).toEqual(['75%', '25%']);
    expect(tiles(container).map((tile) => tile.getAttribute('aria-label'))).toEqual(['a: 3, 75% of the total', 'b: 1, 25% of the total']);
    cleanup();
    // Without show_share no share is written anywhere, and the text alternative has no share column.
    expect(draw([{ label: 'a', value: 3, group: null }, { label: 'b', value: 1, group: null }]).container.querySelectorAll('[class*="treemapShare"]')).toHaveLength(0);
    expect(rowsOf()[0]).toEqual(['Label', 'Value']);
  });

  it('adds a share column to the text alternative and the data view with show_share, a null value without a share', async () => {
    const user = userEvent.setup();
    const items: TreemapData['items'] = [
      { label: 'a', value: 3, group: null },
      { label: 'b', value: null, group: null },
      { label: 'c', value: 1, group: null },
    ];
    const { unmount } = draw(items, { show_share: true, drill_down: true });
    // A null value and its share render as empty cells.
    expect(rowsOf()).toEqual([
      ['Label', 'Value', 'Share'],
      ['a', '3', '75%'],
      ['b', '', ''],
      ['c', '1', '25%'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Commits' });
    expect(within(region).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Label', 'Value', 'Share']);
    expect(within(region).getByText('75%')).toBeTruthy();
    unmount();
  });

  it('writes a group header with its total, and its share with show_share, while they fit; the name alone where only it fits', () => {
    sized(600, 300);
    const items: TreemapData['items'] = [
      { label: 'a', value: 4, group: 'Web' },
      { label: 'b', value: 2, group: 'Web' },
      { label: 'c', value: 3, group: 'Data' },
      { label: 'd', value: 1, group: 'Data' },
    ];
    const { container } = draw(items, { show_share: true });
    expect(heads(container).map((head) => head.textContent)).toEqual(['Web, 6 60%', 'Data, 4 40%']);
    expect(heads(container).map((head) => head.querySelector('[class*="treemapShare"]')?.textContent)).toEqual(['60%', '40%']);
    // The header is a flex box, which drops the spaces at the edges of its text runs: the text stands in one inline
    // run, so the spaces around the separator stay.
    expect(heads(container).map((head) => [head.childNodes.length, head.firstElementChild?.textContent])).toEqual([
      [1, 'Web, 6 60%'],
      [1, 'Data, 4 40%'],
    ]);
    cleanup();
    expect(heads(draw(items).container).map((head) => head.textContent)).toEqual(['Web, 6', 'Data, 4']);
    cleanup();
    // A box whose group faces fit the names but not the totals: the names alone.
    sized(50, 300);
    expect(heads(draw(items).container).map((head) => head.textContent)).toEqual(['Web', 'Data']);
  });

  it('writes only the share in a group header whose total is past the largest number, in its text and its title', () => {
    sized(600, 300);
    // Two finite values whose sum is not finite: the header and its title leave the total out, not an empty one.
    const { container } = draw(
      [
        { label: 'a', value: 1.5e308, group: 'Web' },
        { label: 'b', value: 1.5e308, group: 'Web' },
      ],
      { show_share: true },
    );
    expect(heads(container).map((head) => head.textContent)).toEqual(['Web, 100%']);
    expect(heads(container).map((head) => head.getAttribute('title'))).toEqual(['Web, 100% of the total']);
  });

  it('cuts a label longer than its tile and still writes the value under it, and keeps the whole label in the tooltip and the text alternative', () => {
    sized(240, 90);
    const items: TreemapData['items'] = [
      { label: 'A long repository name here', value: 3, group: null },
      { label: 'b', value: 1, group: null },
    ];
    const { container } = draw(items);
    // Tiles of 180 by 90 and 60 by 90: the long label (an estimated 233 px) is wider than its tile and is written for
    // the styles to cut; both values fit under their labels.
    expect(tiles(container).map((tile) => tile.querySelector('[class*="treemapLabel"]')?.textContent ?? null)).toEqual(['A long repository name here', 'b']);
    expect(tiles(container).map((tile) => tile.querySelector('[class*="treemapValue"]')?.textContent ?? null)).toEqual(['3', '1']);
    expect(tiles(container).at(0)?.getAttribute('aria-label')).toBe('A long repository name here: 3');
    expect(rowsOf().slice(1).map((row) => row[0])).toEqual(['A long repository name here', 'b']);
  });

  it('writes no text in a tile narrower than the first three characters of its label and the ellipsis', () => {
    // Tiles of 160 by 100 and 40 by 100: the second fits a short label whole (an estimated 7 px and its 16 px of
    // padding) but not the start of a long one (four characters, an estimated 30 px, and its padding).
    sized(200, 100);
    const label = (items: TreemapData['items']) => tiles(draw(items).container).map((tile) => tile.querySelector('[class*="treemapLabel"]')?.textContent ?? null);
    expect(label([{ label: 'a', value: 4, group: null }, { label: 'b', value: 1, group: null }])).toEqual(['a', 'b']);
    cleanup();
    expect(label([{ label: 'a', value: 4, group: null }, { label: 'billing', value: 1, group: null }])).toEqual(['a', null]);
    expect(tiles(document.body).at(1)?.querySelector('[class*="treemapValue"]')).toBeNull();
    expect(tiles(document.body).at(1)?.getAttribute('aria-label')).toBe('billing: 1');
  });

  it('is a figure named by its label, with a text alternative of every item, formatted by value_format', () => {
    draw(ITEMS, {}, { value_format: { value_type: 'number', decimals: 0 } });
    expect(screen.getByRole('figure', { name: 'Commits' })).toBeTruthy();
    expect(rowsOf()).toEqual([
      ['Label', 'Value'],
      ['payments-api', '420'],
      ['web-console', '260'],
      ['mobile-app', '140'],
    ]);
  });

  it('takes the group heading, the Other group and the share words from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, chart: 'Diagramm', treemap: { group: 'Gruppe', share: 'Anteil', other: 'Rest', ofTotal: (share) => `${share} von der Gesamtzeit`, belowZero: (count, shown) => (count === 1 ? `${shown} Wert unter 0 wird nicht gezeigt` : `${shown} Werte unter 0 werden nicht gezeigt`) } };
    const { container } = render(
      <TreemapChart
        payload={{
          render: { show_share: true },
          data: { items: [{ label: 'a', value: 3, group: null }, { label: 'b', value: 1, group: 'Web' }] },
        }}
        texts={texts}
      />,
    );
    expect(within(alternative('Diagramm')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Label', 'Gruppe', 'Value', 'Anteil']);
    expect(heads(container).map((head) => head.textContent)).toEqual(['Rest, 3 75%', 'Web, 1 25%']);
    expect(tiles(container).at(0)?.getAttribute('aria-label')).toBe('a: 3, Rest, 75% von der Gesamtzeit');
  });

  it('opens the data view from the button and from a tile with drill_down', async () => {
    const user = userEvent.setup();
    const { container, unmount } = draw(ITEMS, { drill_down: true });
    await user.click(tiles(container)[0]);
    const region = await screen.findByRole('region', { name: 'Data of Commits' });
    expect(await within(region).findByText('payments-api', { selector: '[aria-current="true"]' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Show chart' }));
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    expect(await screen.findByRole('region', { name: 'Data of Commits' })).toBeTruthy();
    unmount();
  });

  it('draws no data view button and no clickable tile with drill-down off', () => {
    const { container } = draw(ITEMS);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(container.querySelector('button[class*="treemapTile"]')).toBeNull();
  });

  // drill_down "host" (widget contract FEATURE, "Host pick of a mark"): a tile hands its pick to the host, from a
  // click and from the keyboard, and the widget draws no data view of its own.
  it('hands the picked tile to the host from a click and from the keyboard when drill_down is "host"', async () => {
    const user = userEvent.setup();
    const picks = vi.fn();
    const { container } = render(<TreemapChart payload={{ render: { drill_down: 'host' }, data: { items: ITEMS } }} label="Commits" pickMark={picks} />);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    await user.click(tiles(container)[1]);
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
    expect(picks).toHaveBeenCalledWith({ row: 1, values: ['web-console', 260] });
    expect(screen.queryByRole('region', { name: 'Data of Commits' })).toBeNull();
    // The focus stayed on the clicked tile; the arrows move the hold (the treemap is one Tab stop), and Enter picks
    // the tile in the hold. The third tile lies under the second in a 600 by 300 px box.
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(tiles(container)[2]);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(2));
    expect(picks).toHaveBeenLastCalledWith({ row: 2, values: ['mobile-app', 140] });
  });

  it('gives a tile that is not a button a focus ring of its own', async () => {
    // jsdom applies no stylesheet, so the test reads widgets.module.css as text: a non-drill-down tile takes a Tab
    // stop and shows its tooltip on keyboard focus, so the focus itself needs a visible ring, as a tile button has.
    const here = import.meta.url;
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    const css = fs.readFileSync(new URL('../widgets.module.css', here), 'utf8');
    const rules = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .map((block) => {
        const at = block.indexOf('{');
        return at < 0 ? null : { selector: block.slice(0, at).trim(), body: block.slice(at + 1) };
      })
      .filter((rule): rule is { selector: string; body: string } => rule !== null && rule.selector !== '');
    const ring = rules.filter((rule) => rule.selector.split(',').map((part) => part.trim()).includes('.treemapTile:focus-visible'));
    expect(ring, 'a focus-visible rule for the tile alone').toHaveLength(1);
    expect(ring[0]!.body).toContain('var(--ring)');
  });

  it('keeps the tile absolutely placed in its shared rule and the group holder a rule of its own', async () => {
    // jsdom applies no stylesheet, so the test reads widgets.module.css as text: a rule for the group once went
    // into the middle of the tile's selector list, which left the tiles without `position: absolute`, and in a
    // grouped treemap they stacked at the top left and most were not drawn. A file URL from a variable: Vite
    // rewrites `new URL(path, import.meta.url)` written in place into a URL of its server.
    const here = import.meta.url;
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    const css = fs.readFileSync(new URL('../widgets.module.css', here), 'utf8');
    const rules = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .map((block) => {
        const at = block.indexOf('{');
        return at < 0 ? null : { selector: block.slice(0, at).trim(), body: block.slice(at + 1) };
      })
      .filter((rule): rule is { selector: string; body: string } => rule !== null && rule.selector !== '');
    const tileRules = rules.filter((rule) => rule.selector.includes('.treemapTile'));
    const placed = tileRules.filter((rule) => rule.body.includes('position: absolute'));
    expect(placed, 'one rule places the tile').toHaveLength(1);
    expect(placed[0]!.selector, `the tile keeps its place beside the group's face and header: ${placed[0]?.selector}`).toContain('.treemapGroupFace');
    for (const rule of tileRules) expect(rule.body, rule.selector).not.toContain('display: contents');
    const group = rules.find((rule) => rule.selector === '.treemapGroup');
    expect(group, '.treemapGroup is a rule of its own').toBeTruthy();
    expect(group!.body).toContain('display: contents');
  });
});

describe('waterfall_chart', () => {
  // Coding 4.1, review 17, CI 3.2, waiting 2.1: the lead time of 26.4 the demo cell shows.
  const STEPS: WaterfallData['steps'] = [
    { label: 'Coding', value: 4.1 },
    { label: 'Review', value: 17 },
    { label: 'CI', value: 3.2 },
    { label: 'Waiting to deploy', value: 2.1 },
    { label: 'Lead time', value: 26.4, kind: 'total' },
  ];
  const draw = (steps: WaterfallData['steps'], options: WaterfallRender = {}, extra: Extra = {}) =>
    render(<WaterfallChart payload={{ render: options, data: { steps }, ...extra }} label="Lead time" />);
  const rowsOf = () => within(alternative('Lead time')).getAllByRole('row', { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent));
  // A drawn bar: the transparent base of the stack renders its own shapes, and is not a bar of the chart.
  const bars = (container: HTMLElement) => [...container.querySelectorAll('.recharts-bar-rectangle path')].filter((path) => path.getAttribute('fill') !== 'transparent');
  const connectors = (container: HTMLElement) => [...container.querySelectorAll('[class*="waterfallConnector"]')] as SVGLineElement[];
  const labels = (container: HTMLElement) => [...container.querySelectorAll('text[class*="valueLabel"]')].map((text) => text.textContent);
  const xTicks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
  const xTickLabels = (container: HTMLElement) =>
    [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-label')].map((label) => ({
      shown: label.querySelector('.recharts-cartesian-axis-tick-value')?.textContent ?? '',
      full: label.querySelector('title')?.textContent ?? null,
    }));
  // The drawn bars left to right, each by its edges: the top and the bottom on the screen, the plot's y growing down.
  const edgesOf = (container: HTMLElement) =>
    bars(container)
      .map((bar) => {
        const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => Number(bar.getAttribute(name)));
        return { left: x!, right: x! + width!, top: Math.min(y!, y! + height!), bottom: Math.max(y!, y! + height!) };
      })
      .sort((one, other) => one.left - other.left);
  const levelsOf = (container: HTMLElement) => connectors(container).map((line) => Number(line.getAttribute('y1')));
  const labelYs = (container: HTMLElement) => [...container.querySelectorAll('text[class*="valueLabel"]')].map((text) => Number(text.getAttribute('y')));
  const legendOf = (container: HTMLElement) => [...container.querySelectorAll('.recharts-legend-wrapper [class*="legendItem"]')].map((item) => item.textContent);
  // Hovers the first band of a 600 px chart, and reads the entries of the tooltip it opens.
  const hoverFirstBand = (container: HTMLElement) => fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 150, clientY: 100, pageX: 150, pageY: 100 });
  const tooltipRows = (container: HTMLElement) => [...container.querySelectorAll('.recharts-tooltip-wrapper [class*="tooltipRow"]')].map((row) => row.textContent);

  const sized = stubSizedObserver();

  it('writes the zero tick of a duration axis as a bare 0, the other ticks with their unit', () => {
    const { container } = draw(STEPS, {}, { value_format: { value_type: 'duration', unit: 'h' } });
    // The total bar draws from zero, so the axis holds a 0 tick, which keeps no unit on any duration axis.
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    expect(ticks[0]).toBe('0');
    expect(ticks.slice(1).every((tick) => tick !== '0' && /\D$/.test(tick ?? ''))).toBe(true);
  });

  it('draws one bar per step that draws, the deltas stacked from the running sum and the total from zero', () => {
    const { container } = draw(STEPS);
    // Four deltas and the total of the whole sum: five bars, every step named on the x axis.
    expect(bars(container)).toHaveLength(5);
    expect(xTicks(container)).toEqual(['Coding', 'Review', 'CI', 'Waiting to deploy', 'Lead time']);
    // The total bar reaches the running sum the deltas moved to; its own top is the highest of the chart.
    const tops = bars(container).map((bar) => Number(bar.getAttribute('y')));
    expect(tops[4]).toBeLessThan(tops[0]);
    expect(tops[4]).toBeLessThan(tops[1]);
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('cuts a long first step label to the room between its middle and the left edge, with its full text in a title', () => {
    const LONG_STEP = 'The first step label runs past the left edge of the chart';
    const steps: WaterfallData['steps'] = [{ label: LONG_STEP, value: 4.1 }, ...STEPS.slice(1)];
    const { container } = draw(steps);
    const first = xTickLabels(container)[0]!;
    expect(first.full).toBe(LONG_STEP);
    expect(first.shown.endsWith('…'), `should be cut: ${first.shown}`).toBe(true);
    // The test canvas measures 6.5 px per UTF-16 unit. The 600 px chart's plot starts after the 48 px value axis and
    // ends 8 px before the right edge, so the first band's middle is 48 + 544 / 10 = 102.4 px in, and its label gets
    // twice that distance to the left edge.
    const middle = 48 + (600 - 48 - 8) / 10;
    expect((first.shown.length * TICK_CHAR_WIDTH) / 2, `should not pass the left edge: ${first.shown}`).toBeLessThanOrEqual(middle);
  });

  it('keeps a short first step label whole, with no title', () => {
    const first = xTickLabels(draw(STEPS).container)[0]!;
    expect(first).toEqual({ shown: 'Coding', full: null });
  });

  it('draws a long last step label cut, with its full text in its title', () => {
    const LONG_STEP = 'Waiting for the production deploy window';
    const steps: WaterfallData['steps'] = [
      { label: 'A', value: 1 },
      { label: 'B', value: 1 },
      { label: 'C', value: 1 },
      { label: 'D', value: 1 },
      { label: LONG_STEP, value: 1 },
    ];
    const real = HTMLElement.prototype.getBoundingClientRect;
    const span = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id !== 'recharts_measurement_span') return real.call(this);
      const width = (this.textContent ?? '').length * TICK_CHAR_WIDTH;
      return { width, height: 15, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 15, toJSON: () => ({}) };
    });
    try {
      const { container } = draw(steps);
      const labels = xTickLabels(container);
      const last = labels.find((label) => label.full === LONG_STEP);
      expect(last, `the last step is drawn: ${JSON.stringify(labels)}`).toBeDefined();
      expect(last!.shown.endsWith('…'), `should be cut: ${last!.shown}`).toBe(true);
      expect(last!.shown).not.toBe(LONG_STEP);
      expect(labels[0]?.shown, 'a short label stays whole').toBe('A');
    } finally {
      span.mockRestore();
    }
  });

  it('cuts the first and the last step label to the room around their own bands', () => {
    const LONG_FIRST = 'The first step label runs past the left edge of the chart';
    const LONG_LAST = 'The last step label runs past the right edge of the chart';
    const steps: WaterfallData['steps'] = [
      { label: LONG_FIRST, value: 4.1 },
      { label: 'Review', value: 17 },
      { label: 'CI', value: 3.2 },
      { label: 'Waiting to deploy', value: 2.1 },
      { label: LONG_LAST, value: 26.4, kind: 'total' },
    ];
    const labels = xTickLabels(draw(steps).container);
    // The 600 px chart's plot starts after the 48 px value axis and ends 8 px before the right edge, so each band is
    // 544 / 5 = 108.8 px wide and its middle stands 48 + 108.8 * (index + 0.5) px in from the left.
    const roomAt = (index: number) => {
      const middle = 48 + (544 * (index + 0.5)) / 5;
      return 2 * Math.min(middle, 600 - middle);
    };
    const cut = (text: string, room: number) => {
      if (text.length * TICK_CHAR_WIDTH <= room) return text;
      const keep = Math.floor(room / TICK_CHAR_WIDTH) - 1;
      return `${text.slice(0, keep).trimEnd()}…`;
    };
    expect(labels).toHaveLength(5);
    expect(labels[0]!.shown).toBe(cut(LONG_FIRST, roomAt(0)));
    expect(labels[4]!.shown).toBe(cut(LONG_LAST, roomAt(4)));
    expect(labels[0]!.full).toBe(LONG_FIRST);
    expect(labels[4]!.full).toBe(LONG_LAST);
  });

  it('paints an increase, a decrease and a total in their tones, named in a legend at the bottom', () => {
    const steps: WaterfallData['steps'] = [
      { label: 'Start', value: 10, kind: 'total' },
      { label: 'Up', value: 4 },
      { label: 'Down', value: -3 },
      { label: 'End', value: 11, kind: 'total' },
    ];
    const { container } = draw(steps);
    // The library draws one series per tone, so the bars stand in the tree per series; the tones as a multiset
    // say the increase, the decrease and the two totals take their own tone.
    const fills = bars(container).map((bar) => bar.getAttribute('fill')).sort();
    expect(fills).toEqual(['var(--color-decrease)', 'var(--color-increase)', 'var(--color-total)', 'var(--color-total)']);
    expect(legendOf(container)).toEqual(['Increase', 'Decrease', 'Total']);
  });

  it('draws the first total from zero up to the sum it sets, and the delta after it from that sum', () => {
    // The steps Start 10 (a total), Up +4, Down -3 and End 11 (a total): the first bar spans zero to 10, the sum the
    // deltas move from, so the increase starts at its top and the last total stands on the same zero.
    const { container } = draw([
      { label: 'Start', value: 10, kind: 'total' },
      { label: 'Up', value: 4 },
      { label: 'Down', value: -3 },
      { label: 'End', value: 11, kind: 'total' },
    ]);
    const [start, up, down, end] = edgesOf(container);
    expect(start!.bottom).toBeCloseTo(end!.bottom, 6);
    expect(up!.bottom).toBeCloseTo(start!.top, 6);
    expect(down!.top).toBeCloseTo(up!.top, 6);
    expect(down!.bottom).toBeCloseTo(end!.top, 6);
  });

  it('names in its legend only the tones its steps take, in the order increase, decrease, total', () => {
    // Four increases and a total: no decrease to name.
    expect(legendOf(draw(STEPS).container)).toEqual(['Increase', 'Total']);
    cleanup();
    expect(legendOf(draw([{ label: 'Down', value: -3 }, { label: 'Up', value: 4 }]).container)).toEqual(['Increase', 'Decrease']);
  });

  it('stands each bar at the running sum across zero, and each connector at the end of the bar before it', () => {
    // 10, then -15 down through zero to -5, then +12 back up to 7, and the total 7 drawn from zero.
    const { container } = draw([
      { label: 'Start', value: 10 },
      { label: 'Down', value: -15 },
      { label: 'Up', value: 12 },
      { label: 'End', value: 7, kind: 'total' },
    ]);
    const [start, down, up, end] = edgesOf(container);
    // The first delta and the total stand on zero; the decrease spans 10 to -5, the increase -5 to 7.
    expect(end!.bottom).toBeCloseTo(start!.bottom, 6);
    expect(down!.top).toBeCloseTo(start!.top, 6);
    expect(down!.bottom).toBeGreaterThan(start!.bottom);
    expect(up!.bottom).toBeCloseTo(down!.bottom, 6);
    expect(up!.top).toBeCloseTo(end!.top, 6);
    expect(end!.top).toBeGreaterThan(start!.top);
    // A connector leaves at the sum the bar before it ends at: 10 (its top), -5 (its bottom), 7 (its top).
    expect(levelsOf(container)).toHaveLength(3);
    expect(levelsOf(container)[0]).toBeCloseTo(start!.top, 6);
    expect(levelsOf(container)[1]).toBeCloseTo(down!.bottom, 6);
    expect(levelsOf(container)[2]).toBeCloseTo(up!.top, 6);
  });

  it('draws a negative total down from zero, and writes its label and the label of a decrease above the bar', () => {
    // 5, then -8 down to -3, and the total -3 drawn from zero down.
    const { container } = draw(
      [
        { label: 'Start', value: 5 },
        { label: 'Down', value: -8 },
        { label: 'End', value: -3, kind: 'total' },
      ],
      { value_labels: 'always' },
    );
    const [start, down, end] = edgesOf(container);
    expect(end!.top).toBeCloseTo(start!.bottom, 6);
    expect(end!.bottom).toBeCloseTo(down!.bottom, 6);
    expect(down!.top).toBeCloseTo(start!.top, 6);
    // Each label stands over its bar's top edge, never inside it: the total's over zero, the decrease's over 5.
    expect(labels(container)).toEqual(['+5', '-8', '-3']);
    const [, downLabel, endLabel] = labelYs(container);
    expect(endLabel).toBeLessThan(end!.top);
    expect(downLabel).toBeLessThan(down!.top);
  });

  it('moves the running sum by each delta, a null delta drawing nothing and leaving the sum unchanged', () => {
    const steps: WaterfallData['steps'] = [
      { label: 'First', value: 5 },
      { label: 'Gap', value: null },
      { label: 'Down', value: -2 },
      { label: 'End', value: 3, kind: 'total' },
    ];
    const { container } = draw(steps);
    // Three bars: the null delta draws none, and the total after it is still the sum of 5 and -2.
    expect(bars(container)).toHaveLength(3);
    expect(xTicks(container)).toEqual(['First', 'Gap', 'Down', 'End']);
    expect(rowsOf()).toEqual([
      ['Label', 'Change', 'Running total'],
      ['First', '+5', '5'],
      ['Gap', '', '5'],
      ['Down', '-2', '3'],
      ['End', '3', '3'],
    ]);
  });

  it('writes the change with a sign on a delta and without one on a total, in the labels and the text alternative', () => {
    const { container } = draw(STEPS, { value_labels: 'always' }, { value_format: { value_type: 'duration', unit: 'h', decimals: 1 } });
    expect(labels(container)).toEqual(['+4.1 hr', '+17.0 hr', '+3.2 hr', '+2.1 hr', '26.4 hr']);
    expect(rowsOf()).toEqual([
      ['Label', 'Change', 'Running total'],
      ['Coding', '+4.1 hr', '4.1 hr'],
      ['Review', '+17.0 hr', '21.1 hr'],
      ['CI', '+3.2 hr', '24.3 hr'],
      ['Waiting to deploy', '+2.1 hr', '26.4 hr'],
      ['Lead time', '26.4 hr', '26.4 hr'],
    ]);
  });

  it('lays a thin connector from the end of one bar to the start of the next, level, and none after the last or with connectors off', () => {
    const connected = draw(STEPS).container;
    // Four connectors between the five bars: none before the first or after the last.
    expect(connectors(connected)).toHaveLength(4);
    for (const line of connectors(connected)) expect(line.getAttribute('y1')).toBe(line.getAttribute('y2'));
    cleanup();
    const bare = draw(STEPS, { connectors: false }).container;
    expect(connectors(bare)).toHaveLength(0);
  });

  it('joins the bars across a null delta with one connector, at the unchanged level', () => {
    const steps: WaterfallData['steps'] = [
      { label: 'First', value: 5 },
      { label: 'Gap', value: null },
      { label: 'Down', value: -2 },
      { label: 'End', value: 3, kind: 'total' },
    ];
    // The visible bars are First, Down and End: two connectors join the three, across the empty gap.
    expect(connectors(draw(steps).container)).toHaveLength(2);
  });

  it('touches the end of one bar and the start of the next with its connector, as the bars are laid out', () => {
    const { container } = draw(STEPS);
    // The bars stand in the tree per tone series, not left to right: sorted by x they line up with the connectors.
    const rects = bars(container)
      .map((bar) => ({ x: Number(bar.getAttribute('x')), width: Number(bar.getAttribute('width')) }))
      .sort((one, other) => one.x - other.x);
    const lines = connectors(container);
    // The connector out of a bar leaves its right edge and arrives at the next bar's left edge.
    expect(Number(lines[0]!.getAttribute('x1'))).toBeCloseTo(rects[0]!.x + rects[0]!.width, 6);
    expect(Number(lines[0]!.getAttribute('x2'))).toBeCloseTo(rects[1]!.x, 6);
    expect(Number(lines[3]!.getAttribute('x1'))).toBeCloseTo(rects[3]!.x + rects[3]!.width, 6);
    expect(Number(lines[3]!.getAttribute('x2'))).toBeCloseTo(rects[4]!.x, 6);
  });

  it('touches the bars with its connectors in a cell so narrow the chart thins its bars below their width', () => {
    // A 64 px cell leaves a plot of about 8 px: a band under 2 px, where the library draws each bar 0.9 of its band.
    sized(64, 300);
    const { container } = draw(STEPS);
    const edges = edgesOf(container);
    const lines = connectors(container);
    expect(edges).toHaveLength(5);
    expect(lines).toHaveLength(4);
    for (const [index, line] of lines.entries()) {
      expect(Number(line.getAttribute('x1'))).toBeCloseTo(edges[index]!.right, 6);
      expect(Number(line.getAttribute('x2'))).toBeCloseTo(edges[index + 1]!.left, 6);
    }
  });

  it('writes a value label above its bar when it fits the band the bar stands in, and keeps it in the text alternative below that', () => {
    // The bands of a five-step 600 px chart are wide enough for every label: auto writes them.
    expect(labels(draw(STEPS).container)).toEqual(['+4.1', '+17', '+3.2', '+2.1', '26.4']);
    cleanup();
    // A label the unit lengthens still shows: "+17.0 hr" (an estimated 50 px at the labels' 10 px) fits the 108.8 px
    // band its 56 px bar stands in. A label wider than its bar but not its band is the "+1,234.56" case below.
    expect(labels(draw(STEPS, {}, { value_format: { value_type: 'duration', unit: 'h', decimals: 1 } }).container)).toContain('+17.0 hr');
    cleanup();
    // A three-step 240 px chart has bands of about 61 px and bars of 35: "+1,234.56" (about 56 px) is wider than its
    // bar and fits its band, and a value wider than its band stays out of the drawing only.
    sized(240, 300);
    const wide = draw(
      [
        { label: 'a', value: 1234.56 },
        { label: 'b', value: 1234567.89 },
        { label: 'End', value: 1235802.45, kind: 'total' },
      ],
      {},
      { value_format: { value_type: 'number', decimals: 2 } },
    ).container;
    expect(labels(wide)).toEqual(['+1,234.56']);
    expect(rowsOf().slice(1).map((row) => row[1])).toEqual(['+1,234.56', '+1,234,567.89', '1,235,802.45']);
  });

  it('writes no value label in a low cell with auto, and still writes one with always; never writes none', () => {
    sized(300, 150);
    expect(labels(draw(STEPS).container)).toEqual([]);
    cleanup();
    const always = draw(STEPS, { value_labels: 'always' }).container;
    expect(labels(always)).toHaveLength(5);
    cleanup();
    expect(labels(draw(STEPS, { value_labels: 'never' }).container)).toEqual([]);
  });

  it('names the hovered step in the tooltip header, and its tone and signed change in the entry', async () => {
    const steps: WaterfallData['steps'] = [
      { label: 'First', value: 5 },
      { label: 'Gap', value: null },
      { label: 'Down', value: -2 },
    ];
    const { container } = draw(steps);
    hoverFirstBand(container);
    const entries = () => tooltipRows(container);
    await waitFor(() => expect(entries()).not.toEqual([]));
    // The hovered bar of the first band names its step in the header, and its signed change in the row.
    expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent).toContain('First');
    expect(entries()[0]).toContain('Increase');
    expect(entries()[0]).toContain('+5');
  });

  it('writes no tooltip entry for a hovered step that draws no bar, a delta of exactly 0', async () => {
    const steps: WaterfallData['steps'] = [
      { label: 'Flat', value: 0 },
      { label: 'Up', value: 3 },
      { label: 'Down', value: -2 },
    ];
    const { container } = draw(steps);
    // The delta of 0 draws no bar: only the two others do.
    expect(bars(container)).toHaveLength(2);
    hoverFirstBand(container);
    // The cursor stands in the first band, left of the first drawn bar, and the tooltip names no tone for it.
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-cursor')).not.toBeNull());
    const cursor = container.querySelector('.recharts-tooltip-cursor')!;
    expect(Number(cursor.getAttribute('x')) + Number(cursor.getAttribute('width'))).toBeLessThanOrEqual(edgesOf(container)[0]!.left);
    expect(tooltipRows(container)).toEqual([]);
  });

  it('fails the cell on a total whose value is not the running sum, naming the step and never its value', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    draw([
      { label: 'First', value: 5 },
      { label: 'Rest', value: 4.1, kind: 'total' },
    ]);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] waterfall_chart: data.steps[1] is a total, and its value is not the running sum of the steps before it');
    expect(String(error.mock.calls[0][0])).not.toContain('4.1');
    // A total within the relative tolerance, or with no value, is the running sum.
    expect(checkWaterfall({ steps: [{ label: 'a', value: 5 }, { label: 'b', value: 5.0000000001, kind: 'total' }] })).toBeNull();
    expect(checkWaterfall({ steps: [{ label: 'a', value: 5 }, { label: 'b', value: null, kind: 'total' }] })).toBeNull();
    expect(checkWaterfall({ steps: [{ label: 'a', value: 5 }, { label: 'b', value: 4, kind: 'total' }] })).toContain('data.steps[1]');
    // The first step may be the total the sum starts at: its value is the sum the deltas move from.
    expect(checkWaterfall({ steps: [{ label: 'a', value: null, kind: 'total' }, { label: 'b', value: 3 }] })).toBeNull();
    expect(checkWaterfall({ steps: [{ label: 'a', value: 10, kind: 'total' }, { label: 'b', value: -3 }, { label: 'c', value: 7, kind: 'total' }] })).toBeNull();
  });

  it('fails the cell on a running sum that leaves the finite range, naming the step that moves it out', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const most = Number.MAX_VALUE;
    draw([
      { label: 'First', value: most },
      { label: 'Second', value: most },
      { label: 'Rest', value: null },
    ]);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] waterfall_chart: data.steps[1] moves the running sum out of the finite range');
    // A sum that comes back into the range over the same step never leaves it.
    expect(checkWaterfall({ steps: [{ label: 'a', value: most }, { label: 'b', value: -most }] })).toBeNull();
  });

  it('fails the cell on a step whose drawn extent leaves the finite range while the running sum stays in it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A start of one and a half units in the last place of the largest number, then a delta of minus the largest
    // number: the sum rounds to a finite value, and the extent from the start to it rounds beyond the largest number.
    const start = 3 * 2 ** 970;
    draw([
      { label: 'First', value: start },
      { label: 'Second', value: -Number.MAX_VALUE },
    ]);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] waterfall_chart: data.steps[1] draws a bar whose extent is beyond the finite range');
    expect(String(error.mock.calls[0][0])).not.toMatch(/\d\.\d|e\+/);
  });

  it('reads a total accepted within the tolerance as the running sum it draws, on its label, its text alternative row and its data view cell', async () => {
    const user = userEvent.setup();
    const { container } = draw(
      [
        { label: 'First', value: 5 },
        { label: 'Sum', value: 5.000000001, kind: 'total' },
      ],
      { value_labels: 'always', drill_down: true },
      { value_format: { value_type: 'number', decimals: 9 } },
    );
    expect(labels(container)).toEqual(['+5.000000000', '5.000000000']);
    expect(rowsOf()[2]).toEqual(['Sum', '5.000000000', '5.000000000']);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Lead time' });
    const rows = within(region).getAllByRole('row', { hidden: true }).map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows.find((row) => row.includes('Sum'))).toEqual(['Sum', '5.000000000', '5.000000000']);
  });

  it('sorts the data view by the change a total shows, the running sum it draws, when its delivered value is null', async () => {
    const user = userEvent.setup();
    draw(
      [
        { label: 'A', value: 1 },
        { label: 'B', value: 2 },
        { label: 'Sum', value: null, kind: 'total' },
        { label: 'C', value: 10 },
      ],
      { drill_down: true },
    );
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Lead time' });
    const labels = () => within(region).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.children[0]?.textContent);
    // One click sorts the Change column descending, a second ascending; the total delivered as null shows the sum 3
    // the steps before it moved to, so it sorts between the +2 and the +10 and not with the empty cells at the end.
    const sorting = within(region).getByRole('button', { name: /sorting of 'Change'/ });
    await user.click(sorting);
    await user.click(sorting);
    await vi.waitFor(() => expect(labels()).toEqual(['A', 'B', 'Sum', 'C']));
  });

  it.each([
    ['all null', [{ label: 'a', value: null }, { label: 'b', value: null }] as WaterfallData['steps']],
    ['a total at the untouched sum', [{ label: 'a', value: 0, kind: 'total' }, { label: 'b', value: null }] as WaterfallData['steps']],
  ])('shows the empty state when no bar is drawn: %s', (_name, steps) => {
    draw(steps);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('is a figure named by its label', () => {
    draw(STEPS);
    expect(screen.getByRole('figure', { name: 'Lead time' })).toBeTruthy();
  });

  it('takes its column headings and its legend names from the texts', () => {
    const texts: WidgetTexts = {
      ...DEFAULT_WIDGET_TEXTS,
      chart: 'Diagramm',
      waterfall: { change: 'Aenderung', running: 'Laufende Summe', increase: 'Mehr', decrease: 'Weniger', total: 'Summe' },
    };
    const steps: WaterfallData['steps'] = [
      { label: 'Start', value: 10, kind: 'total' },
      { label: 'Up', value: 4 },
      { label: 'Down', value: -3 },
      { label: 'End', value: 11, kind: 'total' },
    ];
    render(<WaterfallChart payload={{ render: {}, data: { steps } }} texts={texts} />);
    expect(within(alternative('Diagramm')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Label', 'Aenderung', 'Laufende Summe']);
    expect([...screen.getByRole('figure', { hidden: true }).querySelectorAll('[class*="legendItem"]')].map((item) => item.textContent)).toEqual(['Mehr', 'Weniger', 'Summe']);
  });

  it('opens the data view from the button, with every delivered step, and from a click on a bar with drill_down', async () => {
    const user = userEvent.setup();
    const { unmount } = draw(STEPS, { drill_down: true });
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Lead time' });
    expect(within(region).getAllByRole('row', { hidden: true }).length).toBeGreaterThan(3);
    unmount();
    cleanup();
    // A click on the second bar opens its row. The bar stands in the second band of a 600 px plot.
    const picked = draw(STEPS, { drill_down: true });
    const wrapper = picked.container.querySelector('.recharts-wrapper')!;
    fireEvent.mouseMove(wrapper, { clientX: 210, clientY: 100, pageX: 210, pageY: 100 });
    await waitFor(() => expect(picked.container.querySelector('.recharts-tooltip-wrapper [class*="tooltipRow"]')).not.toBeNull());
    fireEvent.click(wrapper, { clientX: 210, clientY: 100, pageX: 210, pageY: 100 });
    const opened = await screen.findByRole('region', { name: 'Data of Lead time' });
    expect(await within(opened).findByText('Review', { selector: '[aria-current="true"]' })).toBeTruthy();
  });

  it('draws no data view button and no clickable chart with drill-down off', () => {
    const { container } = draw(STEPS);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    expect(container.querySelector('[class*="clickable"]')).toBeNull();
  });

  // drill_down "host" (widget contract FEATURE, "Host pick of a mark"): the step hands its pick to the host.
  // A pick here needs the hover state a move sets first: the chart's own click handler reads it, as it does with drill-down on.
  it('sends one pick of the clicked bar to the host, and draws no data view of its own', async () => {
    const picks = vi.fn();
    const { container } = render(<WaterfallChart payload={{ render: { drill_down: 'host' }, data: { steps: STEPS } }} label="Lead time" pickMark={picks} />);
    expect(screen.queryByRole('button', { name: 'Show data' })).toBeNull();
    const wrapper = container.querySelector('.recharts-wrapper')!;
    fireEvent.mouseMove(wrapper, { clientX: 210, clientY: 100, pageX: 210, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper [class*="tooltipRow"]')).not.toBeNull());
    fireEvent.click(wrapper, { clientX: 210, clientY: 100, pageX: 210, pageY: 100 });
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
    expect(picks).toHaveBeenCalledWith({ row: 1, values: ['Review', 17, 21.1] });
    expect(screen.queryByRole('region', { name: 'Data of Lead time' })).toBeNull();
  });

  it('picks the active step with Enter and with Space from the keyboard', async () => {
    const user = userEvent.setup();
    const picks = vi.fn();
    render(<WaterfallChart payload={{ render: { drill_down: 'host' }, data: { steps: STEPS } }} label="Lead time" pickMark={picks} />);
    screen.getByRole('figure', { name: 'Lead time' }).querySelector<SVGElement>('svg.recharts-surface')!.focus();
    // The arrow moves the active step off the first one, so neither pick is of the first row.
    await user.keyboard('{ArrowRight}');
    const scrollHeld = await pressAndHold(user, ' ');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(1));
    expect(picks).toHaveBeenCalledWith({ row: 1, values: ['Review', 17, 21.1] });
    expect(scrollHeld).toBe(true);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(picks).toHaveBeenCalledTimes(2));
    expect(picks).toHaveBeenLastCalledWith({ row: 1, values: ['Review', 17, 21.1] });
  });
});

describe('series colours past five', () => {
  // The `--color-<key>` values the kit chart style writes for the chart, in key order.
  const configColours = (container: HTMLElement, prefix: string) => {
    const text = [...container.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n');
    const light = text.split('[data-theme=')[0];
    return [...light.matchAll(new RegExp(`--color-${prefix}(\\d+): ([^;]+);`, 'g'))].sort((a, b) => Number(a[1]) - Number(b[1])).map((match) => match[2]);
  };
  // The colours themselves in each theme, read out of `light-dark(<light>, <dark>)`, not the custom property names
  // around them, which differ by position whatever the colour.
  const hexesOf = (colours: string[]) => colours.map((colour) => /light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/.exec(colour)?.slice(1).join(' '));
  const expectOwnColours = (colours: string[], count: number) => {
    expect(colours).toEqual(Array.from({ length: count }, (_, index) => seriesColor(index)));
    const hexes = hexesOf(colours);
    expect(hexes.every(Boolean)).toBe(true);
    // Each theme on its own: two series that share a light or a dark colour look alike in that theme.
    for (const theme of [0, 1]) expect(new Set(hexes.map((pair) => pair!.split(' ')[theme])).size).toBe(count);
  };

  it('gives each of 12 pie slices a colour of its own, the sixth unlike the first', () => {
    const slices = Array.from({ length: 12 }, (_, index) => ({ label: `s${index}`, value: 12 - index }));
    const { container } = render(<PieChart payload={{ render: {}, data: { slices } }} label="Share" />);
    const colours = configColours(container, 'p');
    expectOwnColours(colours, 12);
    expect(hexesOf(colours)[5]).not.toBe(hexesOf(colours)[0]);
  });

  it('gives each of 10 stacked bar series a colour of its own', () => {
    const names = Array.from({ length: 10 }, (_, index) => `team ${index}`);
    const payload = {
      render: { series: names.map((name) => ({ name, type: 'bar' as const, stack_group: 'all' })), x_axis: { type: 'category' as const } },
      data: { series: names.map((name, index) => ({ name, points: [{ x: 'Q1', y: index + 1 }, { x: 'Q2', y: index + 2 }] })) },
    };
    const { container } = render(<CartesianChart payload={payload} label="Stack" />);
    const colours = configColours(container, 's');
    expectOwnColours(colours, 10);
  });

  it('gives each of 12 treemap tiles a colour of its own', () => {
    const items = Array.from({ length: 12 }, (_, index) => ({ label: `t${index}`, value: 12 - index, group: null }));
    const { container } = render(<TreemapChart payload={{ render: {}, data: { items } }} label="Tiles" />);
    const colours = [...container.querySelectorAll<HTMLElement>('[class*="treemapTile"]')].map((tile) => tile.style.getPropertyValue('--tile'));
    expectOwnColours(colours, 12);
  });
});

describe('legend order', () => {
  const legendItems = (container: HTMLElement) => [...container.querySelectorAll('.recharts-legend-wrapper [class*="legendItem"]')].map((item) => item.textContent);
  const NAMES = Array.from({ length: 12 }, (_, index) => `Team ${String.fromCharCode(76 - index)}`);

  it('lists the 12 slices of a pie in slice order, not in the string order of their keys', async () => {
    const slices = NAMES.map((label, index) => ({ label, value: 12 - index }));
    const { container } = render(<PieChart payload={{ render: { legend_position: 'bottom' }, data: { slices } }} label="Share" />);
    // A pie legend item carries the slice's label and its value.
    await waitFor(() => expect(legendItems(container)).toEqual(NAMES.map((name, index) => `${name} ${12 - index}`)));
  });

  it('lists the 12 series of a bar chart in series order', () => {
    const payload = {
      render: { series: NAMES.map((name) => ({ name, type: 'bar' as const, stack_group: 'all' })), x_axis: { type: 'category' as const } },
      data: { series: NAMES.map((name, index) => ({ name, points: [{ x: 'Q1', y: index + 1 }] })) },
    };
    const { container } = render(<CartesianChart payload={payload} label="Stack" />);
    expect(legendItems(container)).toEqual(NAMES);
  });

  it('lists the series of a mixed chart in series order, whatever their types', () => {
    const names = ['Target', 'Actual', 'Forecast'];
    const payload = {
      render: { series: [{ name: 'Target', type: 'line' as const }, { name: 'Actual', type: 'bar' as const }, { name: 'Forecast', type: 'area' as const }], x_axis: { type: 'category' as const } },
      data: { series: names.map((name, index) => ({ name, points: [{ x: 'Q1', y: index + 1 }, { x: 'Q2', y: index + 2 }] })) },
    };
    const { container } = render(<CartesianChart payload={payload} label="Mixed" />);
    expect(legendItems(container)).toEqual(names);
  });
});

// The tooltip of a chart stays inside the chart: the kit's tooltip content has no upper width, so a long category name
// once ran the tooltip past the chart's edge, where the card cut it and the cell body scrolled.
describe('chart tooltips', () => {
  const LONG = 'search returns results for a query with diacritics in the title of the page';
  // The plot spans the chart less its margins and axes: a horizontal grid line runs across it.
  const plotWidthOf = (container: HTMLElement) => {
    const line = container.querySelector('.recharts-cartesian-grid-horizontal line');
    return line ? Number(line.getAttribute('x2')) - Number(line.getAttribute('x1')) : 640;
  };
  // A scatter point takes the pointer itself; a band takes it at a place on the chart: 150 px is in the first band
  // of a 640 px chart.
  const hover = (container: HTMLElement) => {
    const mark = container.querySelector('.recharts-scatter-symbol');
    if (mark) fireEvent.mouseEnter(mark);
    else fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 150, clientY: 100, pageX: 150, pageY: 100 });
  };
  const charts: [string, () => ReturnType<typeof render>][] = [
    ['bar chart', () => render(<CartesianChart payload={{ render: { series: [{ name: 'Failures', type: 'bar' }] }, data: { series: [{ name: 'Failures', points: [{ x: LONG, y: 3 }, { x: 'login', y: 1 }] }] } }} />)],
    ['scatter chart', () => render(<CartesianChart payload={{ render: { x_axis: { type: 'value' }, series: [{ name: LONG, type: 'scatter' }] }, data: { series: [{ name: LONG, points: [{ x: 1, y: 2, label: LONG }] }] } }} />)],
    ['waterfall chart', () => render(<WaterfallChart payload={{ render: {}, data: { steps: [{ label: LONG, value: 4 }, { label: 'Total', value: 4, kind: 'total' }] } }} />)],
  ];

  it.each(charts)('keeps the tooltip of a %s no wider than its plot', async (_name, draw) => {
    const { container } = draw();
    hover(container);
    await waitFor(() => {
      const content = container.querySelector('.recharts-tooltip-wrapper > div');
      expect(content?.textContent).toContain(LONG.slice(0, 20));
    });
    const wrapper = container.querySelector<HTMLElement>('.recharts-tooltip-wrapper');
    expect(wrapper).not.toBeNull();
    const widest = Number.parseFloat(wrapper!.style.maxWidth);
    expect(widest, `the tooltip has no bound: ${wrapper!.getAttribute('style')}`).toBeGreaterThan(0);
    expect(widest).toBeLessThanOrEqual(plotWidthOf(container));
  });

  // A pie and a radar draw no cartesian grid line, so no test can read their plot width off the drawn chart: their
  // bound is the plot width `PlotTooltip` reads, which these charts of a known plot check directly.
  const plot = { top: 20, right: 40, bottom: 30, left: 50 };
  const knownCharts: [string, ReactElement][] = [
    [
      'pie',
      <RechartsPieChart width={640} height={320} margin={plot}>
        <Pie data={[{ name: LONG, value: 3 }, { name: 'login', value: 1 }]} dataKey="value" isAnimationActive={false} />
        <PlotTooltip content={<div>{LONG}</div>} cursor />
      </RechartsPieChart>,
    ],
    [
      'radar',
      <RechartsRadarChart width={640} height={320} margin={plot} data={[{ axis: LONG, value: 3 }]}>
        <PolarAngleAxis dataKey="axis" />
        <PolarRadiusAxis domain={[0, 3]} tick={false} axisLine={false} />
        <Radar dataKey="value" isAnimationActive={false} />
        <PlotTooltip content={<div>{LONG}</div>} cursor />
      </RechartsRadarChart>,
    ],
  ];

  it.each(knownCharts)('keeps the tooltip of a %s no wider than the plot its chart lays out', async (_name, element) => {
    const { container } = render(element);
    const mark = container.querySelector('.recharts-pie-sector path, .recharts-polygon');
    if (mark) fireEvent.mouseEnter(mark);
    else fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 320, clientY: 100, pageX: 320, pageY: 100 });
    await waitFor(() => {
      const content = container.querySelector('.recharts-tooltip-wrapper > div');
      expect(content?.textContent).toContain(LONG.slice(0, 20));
    });
    const wrapper = container.querySelector<HTMLElement>('.recharts-tooltip-wrapper');
    expect(wrapper).not.toBeNull();
    const widest = Number.parseFloat(wrapper!.style.maxWidth);
    expect(widest, `the tooltip has no bound: ${wrapper!.getAttribute('style')}`).toBe(640 - plot.left - plot.right);
  });

  // The real widgets draw no cartesian grid line either, and pass their chart no margin, so the chart library lays
  // their plot out of the 640 px the test setup gives the chart: the bound is checked as a bound here, and the exact
  // plot width equality the known charts above prove, which declare their margins.
  const widgetCharts: [string, () => ReturnType<typeof render>][] = [
    ['pie chart', () => render(<PieChart payload={{ render: {}, data: { slices: [{ label: LONG, value: 3 }, { label: 'login', value: 1 }] } }} label="Share" />)],
    [
      'radar chart',
      () =>
        render(
          <RadarChart
            payload={{ render: {}, data: { points: [{ axis: LONG, series: null, value: 3 }, { axis: 'login', series: null, value: 2 }, { axis: 'signup', series: null, value: 1 }] } }}
            label="Radar"
          />,
        ),
    ],
  ];

  it.each(widgetCharts)('keeps the tooltip of the real %s no wider than its plot', async (_name, draw) => {
    const { container } = draw();
    // The pie's slice takes the pointer itself; the radar's polygon carries no pointer events of its own (the widget
    // draws it as a custom shape), so the radar takes the pointer at a place on its circle, on its first axis.
    const mark = container.querySelector('.recharts-pie-sector path');
    if (mark) fireEvent.mouseEnter(mark);
    else fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 320, clientY: 100, pageX: 320, pageY: 100 });
    await waitFor(() => {
      const content = container.querySelector('.recharts-tooltip-wrapper > div');
      expect(content?.textContent).toContain(LONG.slice(0, 20));
    });
    const wrapper = container.querySelector<HTMLElement>('.recharts-tooltip-wrapper');
    expect(wrapper).not.toBeNull();
    const widest = Number.parseFloat(wrapper!.style.maxWidth);
    expect(widest, `the tooltip has no bound: ${wrapper!.getAttribute('style')}`).toBeGreaterThan(0);
    expect(widest).toBeLessThanOrEqual(640);
  });
});
