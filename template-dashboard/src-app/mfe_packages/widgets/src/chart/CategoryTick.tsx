import { Text, type TextProps } from 'recharts';

/**
 * A category tick: its label cut to the room the tick has, and, when cut, the full text in an SVG title, which the
 * browser shows on hover. Recharts measures the cut text, so it never drops a label for being long. The label is
 * given no width, so it stays on one line: Recharts would wrap it at the axis width, measured at the page's font size.
 */
export function CategoryTick({ full, shown, ...props }: TextProps & { full: string; shown: string }) {
  return (
    <g>
      {shown === full ? null : <title>{full}</title>}
      <Text {...props} width={undefined}>{shown}</Text>
    </g>
  );
}
