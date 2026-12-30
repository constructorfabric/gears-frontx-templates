import { Text, type TextProps } from 'recharts';

/**
 * A category tick: its label cut to the room the tick has, and, when cut, the full text in an SVG title, which the
 * browser shows on hover. Recharts measures the cut text, so it never drops a label for being long.
 */
export function CategoryTick({ full, shown, ...props }: TextProps & { full: string; shown: string }) {
  return (
    <g>
      {shown === full ? null : <title>{full}</title>}
      <Text {...props}>{shown}</Text>
    </g>
  );
}
