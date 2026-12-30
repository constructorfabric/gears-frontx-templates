import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CartesianData } from '../types';
import { CartesianChart } from './CartesianChart';
import { tickTextWidth } from './chrome';

const canvasContext = () => document.createElement('canvas').getContext('2d')!;
const yTicks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent ?? '');

const fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');

afterEach(() => {
  vi.restoreAllMocks();
  if (fontsDescriptor) Object.defineProperty(document, 'fonts', fontsDescriptor);
  else delete (document as { fonts?: unknown }).fonts;
});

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

  it('measures by tickTextWidth when the canvas context is null', async () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.resetModules();
    try {
      const { useTextWidth } = await import('./textWidth');
      function Probe() {
        const ref = useRef<HTMLDivElement>(null);
        const widthOf = useTextWidth(ref);
        return (
          <div ref={ref} data-testid="probe">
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
