import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefCallback } from 'react';

import { tickTextWidth } from './chrome';

/** The width of a tick label in pixels, measured from its letters in the label font. */
export type TextWidth = (text: string) => number;

/** The widths one chart keeps at most: enough for its labels and their cuts, and a bound for labels that change with every delivery. */
const WIDTHS_KEPT = 20_000;

/** One canvas context for the whole module, kept once it exists; null when the browser gives none. */
let sharedContext: CanvasRenderingContext2D | null | undefined;
const contextOf = () => {
  if (sharedContext === undefined) sharedContext = document.createElement('canvas').getContext('2d');
  return sharedContext;
};

/**
 * A `TextWidth` measured by the canvas `measureText` in the font the tick text inherits from the returned ref, the
 * kit's chart container. The font is read when the ref attaches and after every render, and the widths are measured
 * again when a font finishes loading or the font changes; the same text in the same font is measured once.
 */
export function useTextWidth<T extends HTMLElement>(): [TextWidth, RefCallback<T>] {
  const [font, setFont] = useState('');
  const [fontLoads, setFontLoads] = useState(0);
  const element = useRef<T | null>(null);
  const readFont = useCallback((node: T | null) => {
    if (!node) return;
    const style = getComputedStyle(node);
    const next = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`.trim();
    setFont((current) => (current === next ? current : next));
  }, []);
  const chartRef = useCallback(
    (node: T | null) => {
      element.current = node;
      readFont(node);
    },
    [readFont],
  );
  useLayoutEffect(() => {
    readFont(element.current);
  });
  useEffect(() => {
    const fonts = document.fonts;
    const onLoadingDone = () => setFontLoads((loads) => loads + 1);
    fonts.addEventListener('loadingdone', onLoadingDone);
    return () => fonts.removeEventListener('loadingdone', onLoadingDone);
  }, []);
  const widthOf = useMemo(() => {
    const widths = new Map<string, number>();
    return (text: string) => {
      const known = widths.get(text);
      if (known !== undefined) return known;
      const context = contextOf();
      let width: number;
      if (context === null) {
        width = tickTextWidth(text);
      } else {
        context.font = font;
        width = context.measureText(text).width;
      }
      if (widths.size >= WIDTHS_KEPT) widths.clear();
      widths.set(text, width);
      return width;
    };
  }, [font, fontLoads]);
  return [widthOf, chartRef];
}
