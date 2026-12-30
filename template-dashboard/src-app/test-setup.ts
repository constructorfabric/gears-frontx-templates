import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// jsdom has no layout: the kit Chart (Recharts) and Grid observe sizes, so the tests give them a fixed one.
class FixedSizeObserver {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element) {
    const rect = { width: 640, height: 320, top: 0, left: 0, right: 640, bottom: 320, x: 0, y: 0 };
    this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = FixedSizeObserver as unknown as typeof ResizeObserver;

// jsdom has no canvas: one shared context answers 6.5 px per UTF-16 unit, so a test text has that width. The
// letters themselves are measured in a browser.
const canvasContext = {
  font: '',
  measureText: (text: string) => ({ width: text.length * 6.5 }),
} as unknown as CanvasRenderingContext2D;
if (typeof HTMLCanvasElement !== 'undefined') HTMLCanvasElement.prototype.getContext = (() => canvasContext) as unknown as typeof HTMLCanvasElement.prototype.getContext;

// Nor does it load fonts: no `loadingdone` comes unless a test sends one.
if (typeof document !== 'undefined') Object.defineProperty(document, 'fonts', { value: new EventTarget(), configurable: true });

afterEach(() => cleanup());
