import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CartesianData } from '../types';
import { CartesianChart } from './CartesianChart';
import { tickTextWidth } from './chrome';
import { RadarChart } from './RadarChart';
import { WaterfallChart } from './WaterfallChart';

const canvasContext = () => document.createElement('canvas').getContext('2d')!;
const yTicks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');

const fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');

afterEach(() => {
  vi.restoreAllMocks();
  if (fontsDescriptor) Object.defineProperty(document, 'fonts', fontsDescriptor);
  else delete (document as { fonts?: unknown }).fonts;
});

const inheritedFont = () => {
  const real = window.getComputedStyle;
  const style = { fontStyle: 'normal', fontWeight: '400', fontSize: '12px', fontFamily: 'Narrow, sans-serif' };
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element, pseudoElt?: string | null) => {
    if (element instanceof HTMLElement && element.hasAttribute('data-chart')) return { ...style } as CSSStyleDeclaration;
    return real.call(window, element, pseudoElt);
  });
  return {
    change(next: Partial<typeof style>) {
      Object.assign(style, next);
    },
  };
};

const measureByFont = () => {
  const seen: string[] = [];
  vi.spyOn(canvasContext(), 'measureText').mockImplementation((text: string) => {
    const font = canvasContext().font;
    seen.push(font);
    return { width: Array.from(text).length * (font.includes('Wide') ? 24 : 6.5) } as TextMetrics;
  });
  return { seen };
};

describe('useTextWidth through the charts', () => {
  const MANY: CartesianData = { series: [{ name: 'Runs', points: Array.from({ length: 200 }, (_, index) => ({ x: `category-${index}`, y: index + 1 })) }] };
  const manyChart = () => <CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data: MANY }} label="Runs" />;

  it('measures the same text once over several renders of a chart with 200 categories', () => {
    const measure = vi.spyOn(canvasContext(), 'measureText');
    const { rerender } = render(manyChart());
    const calls = measure.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    rerender(manyChart());
    rerender(manyChart());
    expect(measure.mock.calls.length).toBe(calls);
  });

  it('measures the widths again after a loadingdone event and draws by the new ones', () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    let letter = 10;
    const measure = vi.spyOn(canvasContext(), 'measureText').mockImplementation((text: string) => ({ width: Array.from(text).length * letter }) as TextMetrics);
    const names = ['AAAAAAAAAA', 'BBBBBBBBBB'];
    const data: CartesianData = { series: [{ name: 'Runs', points: names.map((x, index) => ({ x, y: index + 1 })) }] };
    const chart = () => <CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data }} label="Runs" />;
    const { container } = render(chart());
    const before = yTicks(container);
    expect(before).toHaveLength(names.length);
    expect(before.every((tick) => !tick.endsWith('…'))).toBe(true);
    const calls = measure.mock.calls.length;
    letter = 30;
    act(() => {
      fonts.dispatchEvent(new Event('loadingdone'));
    });
    const after = yTicks(container);
    expect(measure.mock.calls.length).toBeGreaterThan(calls);
    expect(after.some((tick) => tick.endsWith('…'))).toBe(true);
  });

  it('removes its loadingdone listener on unmount', () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    const add = vi.spyOn(fonts, 'addEventListener');
    const remove = vi.spyOn(fonts, 'removeEventListener');
    const measure = vi.spyOn(canvasContext(), 'measureText');
    const data: CartesianData = { series: [{ name: 'Runs', points: [{ x: 'Mon', y: 1 }] }] };
    const { unmount } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data }} label="Runs" />);
    expect(add).toHaveBeenCalledWith('loadingdone', expect.any(Function));
    const listener = add.mock.calls.find((call) => call[0] === 'loadingdone')?.[1];
    const calls = measure.mock.calls.length;
    unmount();
    expect(remove).toHaveBeenCalledWith('loadingdone', listener);
    act(() => {
      fonts.dispatchEvent(new Event('loadingdone'));
    });
    expect(measure.mock.calls.length).toBe(calls);
  });

  it('asks the context for the font of the element the tick text inherits from', () => {
    const real = window.getComputedStyle;
    const styleOf = vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element, pseudoElt?: string | null) => {
      if (element instanceof HTMLElement && element.hasAttribute('data-chart')) {
        return { fontStyle: 'italic', fontWeight: '700', fontSize: '12px', fontFamily: 'Inter, sans-serif' } as CSSStyleDeclaration;
      }
      if (element instanceof HTMLElement && element.getAttribute('role') === 'figure') {
        return { fontStyle: 'normal', fontWeight: '400', fontSize: '16px', fontFamily: 'Body, sans-serif' } as CSSStyleDeclaration;
      }
      return real.call(window, element, pseudoElt);
    });
    const context = canvasContext();
    const data: CartesianData = { series: [{ name: 'Runs', points: [{ x: 'Mon', y: 1 }] }] };
    render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data }} label="Runs" />);
    expect(context.font).toBe('italic 700 12px Inter, sans-serif');
    expect(styleOf.mock.calls.some(([element]) => element instanceof HTMLElement && element.hasAttribute('data-chart'))).toBe(true);
    expect(styleOf.mock.calls.some(([element]) => element instanceof HTMLElement && element.getAttribute('role') === 'figure')).toBe(false);
  });

  it('gives the canvas the font of the scatter chart container', () => {
    expectFont(
      <CartesianChart
        payload={{
          render: { x_axis: { type: 'value', tick_angle: -45 }, series: [{ name: 'a', type: 'scatter' }] },
          data: { series: [{ name: 'a', points: [{ x: 1, y: 2 }, { x: 5, y: 3 }] }] },
        }}
      />,
    );
  });

  it('gives the canvas the font of the radar chart container', () => {
    expectFont(
      <RadarChart
        payload={{
          render: {},
          data: {
            points: [
              { axis: 'Mon', series: null, value: 1 },
              { axis: 'Tue', series: null, value: 2 },
              { axis: 'Wed', series: null, value: 3 },
            ],
          },
        }}
      />,
    );
  });

  it('gives the canvas the font of the waterfall chart container', () => {
    expectFont(
      <WaterfallChart
        payload={{
          render: {},
          data: { steps: [{ label: 'First', value: 1 }, { label: 'Second', value: 2 }] },
        }}
      />,
    );
  });

  it('reads the font again when the radar chart comes back from its data view', async () => {
    const font = inheritedFont();
    const { seen } = measureByFont();
    let commits = 0;
    const { container } = render(
      <Profiler id="radar" onRender={() => { commits += 1; }}>
        <RadarChart
          payload={{
            render: { drill_down: true },
            data: {
              points: [
                { axis: 'Mon', series: null, value: 1 },
                { axis: 'Wednesdays', series: null, value: 2 },
                { axis: 'Fri', series: null, value: 3 },
              ],
            },
          }}
        />
      </Profiler>,
    );
    const angleTicks = () => container.querySelectorAll('.recharts-polar-angle-axis-tick-value');
    expect(angleTicks()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Show data' }));
    await screen.findByRole('region', { name: 'Data of Chart' });
    const openedAt = commits;
    font.change({ fontSize: '24px', fontFamily: 'Wide, sans-serif' });
    act(() => {});
    expect(commits, 'the owner does not render from outside while the data view is open').toBe(openedAt);
    fireEvent.click(screen.getByRole('button', { name: 'Show chart' }));
    await waitFor(() => expect(angleTicks()).toHaveLength(0));
    expect(seen).toContain('normal 400 24px Wide, sans-serif');
    expect(container.textContent).toContain('Wednesdays');
  });

  it('reads the font again when the waterfall chart comes back from its data view', async () => {
    const font = inheritedFont();
    const { seen } = measureByFont();
    let commits = 0;
    const long = 'Waiting to deploy';
    const { container } = render(
      <Profiler id="waterfall" onRender={() => { commits += 1; }}>
        <WaterfallChart payload={{ render: { drill_down: true }, data: { steps: [{ label: long, value: 4.1 }, { label: long, value: 17 }, { label: long, value: 3.2 }] } }} />
      </Profiler>,
    );
    const xTicks = () => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');
    expect(xTicks()).toEqual([long, long, long]);
    fireEvent.click(screen.getByRole('button', { name: 'Show data' }));
    await screen.findByRole('region', { name: 'Data of Chart' });
    const openedAt = commits;
    font.change({ fontSize: '24px', fontFamily: 'Wide, sans-serif' });
    act(() => {});
    expect(commits, 'the owner does not render from outside while the data view is open').toBe(openedAt);
    fireEvent.click(screen.getByRole('button', { name: 'Show chart' }));
    await waitFor(() => expect(xTicks().some((tick) => tick.endsWith('…'))).toBe(true));
    expect([...container.querySelectorAll('.recharts-xAxis-tick-labels title')].map((title) => title.textContent)).toContain(long);
    expect(seen).toContain('normal 400 24px Wide, sans-serif');
  });

  it('keeps the commit count of a first mount and of going back with an unchanged font', async () => {
    inheritedFont();
    const charts = [
      {
        name: 'radar',
        mount: 6,
        back: 4,
        chart: (
          <RadarChart
            payload={{
              render: { drill_down: true },
              data: {
                points: [
                  { axis: 'Mon', series: null, value: 1 },
                  { axis: 'Tue', series: null, value: 2 },
                  { axis: 'Wed', series: null, value: 3 },
                ],
              },
            }}
          />
        ),
      },
      {
        name: 'waterfall',
        mount: 6,
        back: 4,
        chart: (
          <WaterfallChart
            payload={{
              render: { drill_down: true },
              data: { steps: [{ label: 'First', value: 1 }, { label: 'Second', value: 2 }] },
            }}
          />
        ),
      },
      {
        name: 'cartesian',
        mount: 7,
        back: 5,
        chart: (
          <CartesianChart
            payload={{
              render: { orientation: 'horizontal', drill_down: true, series: [{ name: 'Runs', type: 'bar' }] },
              data: { series: [{ name: 'Runs', points: [{ x: 'AAAAAAAAAA', y: 1 }, { x: 'BBBBBBBBBB', y: 2 }] }] },
            }}
            label="Runs"
          />
        ),
      },
    ];
    for (const { name, mount, back, chart } of charts) {
      let commits = 0;
      const { unmount } = render(<Profiler id={name} onRender={() => { commits += 1; }}>{chart}</Profiler>);
      expect(commits, `a first mount of the ${name} chart takes no more commits`).toBeLessThanOrEqual(mount);
      await act(async () => {});
      fireEvent.click(screen.getByRole('button', { name: 'Show data' }));
      await screen.findByRole('region', { name: /^Data of / });
      await act(async () => {});
      const beforeBack = commits;
      fireEvent.click(screen.getByRole('button', { name: 'Show chart' }));
      await screen.findByRole('button', { name: 'Show data' });
      await act(async () => {});
      expect(commits - beforeBack, `going back to the ${name} chart with an unchanged font takes no more commits`).toBeLessThanOrEqual(back);
      unmount();
    }
  });

  const expectFont = (chart: ReactElement) => {
    const context = canvasContext();
    context.font = '';
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element, pseudoElt?: string | null) => {
      if (element instanceof HTMLElement && element.hasAttribute('data-chart')) {
        const ancestor = element.closest<HTMLElement>('[data-chart-font]');
        if (ancestor) {
          return { fontStyle: ancestor.style.fontStyle, fontWeight: ancestor.style.fontWeight, fontSize: ancestor.style.fontSize, fontFamily: ancestor.style.fontFamily } as CSSStyleDeclaration;
        }
      }
      return real.call(window, element, pseudoElt);
    });
    render(<div data-chart-font style={{ fontStyle: 'italic', fontWeight: '700', fontSize: '12px', fontFamily: 'Inter, sans-serif' }}>{chart}</div>);
    expect(context.font).toBe('italic 700 12px Inter, sans-serif');
  };

  it('measures by tickTextWidth when the canvas context is null', async () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.resetModules();
    try {
      const { useTextWidth } = await import('./textWidth');
      function Probe() {
        const [widthOf, chartRef] = useTextWidth<HTMLDivElement>();
        return (
          <div ref={chartRef} data-testid="probe">
            {String(widthOf('NORTH AMERICA WEST'))}
          </div>
        );
      }
      const { getByTestId } = render(<Probe />);
      expect(getByTestId('probe').textContent).toBe(String(tickTextWidth('NORTH AMERICA WEST')));
    } finally {
      getContext.mockRestore();
    }
  });
});
