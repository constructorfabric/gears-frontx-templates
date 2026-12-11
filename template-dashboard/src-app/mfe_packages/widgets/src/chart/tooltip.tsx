import type { ComponentProps } from 'react';
import { ChartTooltip } from '@gears-frontx/ui-kit';
import { useChartWidth, usePlotArea } from 'recharts';

/**
 * The chart's tooltip, never wider than the room the chart gives it. The kit's tooltip content has a width floor and
 * no ceiling, so a tooltip that names a long category runs past the chart's edge, where the card cuts it and the cell
 * body scrolls while the tooltip shows. The tooltip's wrapper takes the width of the plot the chart lays out, or the
 * chart's own drawing width where the chart draws no plot, and its text wraps inside that width. The kit content
 * keeps its own minimum width of 8rem, which this limit does not override: on a plot narrower than that minimum the
 * tooltip keeps the minimum width and runs past the plot by no more than it.
 */
export function PlotTooltip({ wrapperStyle, ...props }: ComponentProps<typeof ChartTooltip>) {
  const plot = usePlotArea();
  const width = useChartWidth();
  return (
    <ChartTooltip
      {...props}
      wrapperStyle={{
        ...wrapperStyle,
        // The plot is the room between the axes; a chart without axes takes its whole drawing width.
        maxWidth: plot ? plot.width : width || undefined,
        whiteSpace: 'normal',
        overflowWrap: 'anywhere',
      }}
    />
  );
}
