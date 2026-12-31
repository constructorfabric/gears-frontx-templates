import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Polygon, Radar, RadarChart as RechartsRadarChart, useChartHeight, useChartWidth, usePlotArea, type Coordinate } from 'recharts';
import { ChartContainer, ChartTooltipContent, type ChartConfig } from '@gears-frontx/ui-kit';
import type { RenderWidgetPayload } from '@gears-frontx/frontx-dashboard-root/contract';

import { formatValue, nonFiniteProblemOf, textOf } from '../format';
import { accessibleNameOf, DEFAULT_WIDGET_TEXTS, ValuesText, WidgetCannotBeShown, WidgetEmpty, type WidgetTexts } from '../states';
import type { RadarData, RadarRender } from '../types';
import { legendOf, seriesColor } from './legend';
import { ChartShell } from './ChartShell';
import { KeyboardPicks } from './KeyboardPicks';
import { PlotTooltip } from './tooltip';
import { FILL, pickIndexOf, TICK, TICK_TEXT_HEIGHT } from './chrome';
import type { ValuesTable } from './DataView';
import { isLaidOut, useElementSize } from './size';
import { compactTick } from './ticks';
import { useTextWidth } from './textWidth';
import styles from '../widgets.module.css';

/** The bounds the widget checks itself, as the data type cannot count the distinct axes and series of the long format. */
const MIN_AXES = 3;
const MAX_AXES = 12;
// Five series at most: polygons overlap by design, so more would hide each other.
const MAX_SERIES = 5;

// The area of a series, over its stroke of the same tone, when `fill` keeps it.
const AREA_OPACITY = 0.25;

// Recharts sizes the circle from the plot area (the chart inside its 5 px margins, less a legend above, under or beside
// it), at 80% of the half of its shorter side (its own default outer radius), and centres it in the whole chart, not
// in the plot area, so a legend under the chart leaves more room above the circle than under it. Px here, measured in
// the browser, because the fit of the axis labels is judged from the chart's pixel size as it lays it out.
const OUTER_SHARE = 0.8;
const CHART_MARGIN = 5;
// A label's point stands its tick size (8 px) out of the circle, the library's tick line length.
const TICK_SIZE = 8;
// A label above or under the circle has its line box start 3 px inside its point and end TICK_TEXT_HEIGHT - 3 px
// outside it; beside the circle its line box is centred on the point and TICK_TEXT_HEIGHT tall.
const LABEL_BACKSET = 3;
// The part of TICK_TEXT_HEIGHT that is a gap and no text: two labels one over the other may share it.
const LINE_GAP = 1;
// The legend padding the kit applies on the side that faces the plot; the top and bottom limits for the labels sit
// past that padding. It is not a spacing the kit promises: re-check it on a kit change.
// Beside the circle it is not applied, on purpose: the side legend is counted from the chart centre to the plot edge
// with no padding.
const LEGEND_PADDING = 12;
// The room a label keeps clear of an edge or a legend.
const FIT_MARGIN = 2;

// The chart library's own expressions, so that a label at exactly 45 degrees falls into the sector it is drawn in.
const EPS = 1e-5;
const degreeToRadian = (angle: number) => (angle * Math.PI) / 180;
const COS_45 = Math.cos(degreeToRadian(45));

/**
 * Whether every axis label fits at its own place on the circle. The first axis points straight up and the others
 * follow clockwise at equal angles, each label's point a tick size out of the circle: its box starts at the point on
 * the right half, ends at it on the left half, and is centred on it straight up or down; in the top and bottom sectors
 * the box runs from LABEL_BACKSET inside the point to TICK_TEXT_HEIGHT - LABEL_BACKSET outside it, and in the side
 * sectors it is centred on the point. Every box keeps FIT_MARGIN from the edge of the chart or its legend on each
 * side, and no box shares more than LINE_GAP of its height with another. One label that does not fit hides them all. A low or narrow
 * cell, or a legend under the plot, leaves little of these rooms.
 */
function labelsFit(chart: { width: number; height: number }, plot: { x: number; y: number; width: number; height: number }, widths: number[]): boolean {
  const radius = (OUTER_SHARE * Math.min(plot.width, plot.height)) / 2;
  const legendAt = (offset: number, padding: number) => (offset > CHART_MARGIN ? Math.max(0, offset - padding) : 0);
  const centreX = chart.width / 2;
  const centreY = chart.height / 2;
  const leftEdge = legendAt(plot.x, 0);
  const rightEdge = chart.width - legendAt(chart.width - plot.x - plot.width, 0);
  const topEdge = legendAt(plot.y, LEGEND_PADDING);
  const bottomEdge = chart.height - legendAt(chart.height - plot.y - plot.height, LEGEND_PADDING);
  const boxes: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const [index, width] of widths.entries()) {
    // An axis with an empty name draws nothing.
    if (width === 0) continue;
    const angle = degreeToRadian((360 * index) / widths.length - 90);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pointX = centreX + cos * (radius + TICK_SIZE);
    const pointY = centreY + sin * (radius + TICK_SIZE);
    const left = cos > EPS ? pointX : cos < -EPS ? pointX - width : pointX - width / 2;
    const right = cos > EPS ? pointX + width : cos < -EPS ? pointX : pointX + width / 2;
    let top = pointY - TICK_TEXT_HEIGHT / 2;
    if (Math.abs(cos) <= COS_45) top = sin > 0 ? pointY - LABEL_BACKSET : pointY + LABEL_BACKSET - TICK_TEXT_HEIGHT;
    const bottom = top + TICK_TEXT_HEIGHT;
    if (left < leftEdge + FIT_MARGIN || right > rightEdge - FIT_MARGIN || top < topEdge + FIT_MARGIN || bottom > bottomEdge - FIT_MARGIN) return false;
    if (boxes.some((box) => left < box.right && box.left < right && top < box.bottom - LINE_GAP && box.top < bottom - LINE_GAP)) return false;
    boxes.push({ left, right, top, bottom });
  }
  return true;
}

/**
 * The axis of the spokes. A cell of any height hides all the axis labels when any one of them cannot fit at its own
 * place between the circle and the edge of the chart or its legend, or would cover another label, and keeps them in
 * the tooltip and the text alternative; before the chart is laid out the labels are kept.
 */
function AngleAxis({ widths }: { widths: number[] }) {
  const plot = usePlotArea();
  const width = useChartWidth();
  const height = useChartHeight();
  const showLabels = !plot || !width || !height || labelsFit({ width, height }, plot, widths);
  return <PolarAngleAxis dataKey="axis" tick={showLabels ? TICK : false} tickLine={false} />;
}

/** A row of the drawn table: one axis of the radar, with the value of each series that delivered a point on it. */
type Row = { axis: string; [key: string]: string | number | null | undefined };

// @cpt-algo:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2
/**
 * The radar's own check of its data: the first negative value, the first point that would add an axis or a series
 * beyond what a radar takes, and the first point that repeats the axis and the series of an earlier one, which would
 * hide that earlier value, each named by its position and never by its value, then fewer than 3 distinct axes, which
 * draw a dot or a line and no polygon (the data type counts the points, not the axes), or null.
 */
export function checkRadar(data: RadarData): string | null {
  const axes: string[] = [];
  const series: (string | null)[] = [];
  const pairs = new Set<string>();
  // @cpt-begin:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-for-point
  for (const [index, point] of data.points.entries()) {
    // @cpt-begin:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-negative
    if (point.value !== null && point.value < 0) return `radar_chart: data.points[${index}].value is below 0`;
    // @cpt-end:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-negative
    // @cpt-begin:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-axes
    if (!axes.includes(point.axis)) {
      if (axes.length === MAX_AXES) return `radar_chart: data.points[${index}].axis would be a ${MAX_AXES + 1}th axis, and a radar takes at most ${MAX_AXES}`;
      axes.push(point.axis);
    }
    // @cpt-end:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-axes
    // @cpt-begin:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-series
    if (!series.some((name) => name === point.series)) {
      if (series.length === MAX_SERIES) return `radar_chart: data.points[${index}].series would be a ${MAX_SERIES + 1}th series, and a radar takes at most ${MAX_SERIES}`;
      series.push(point.series);
    }
    // @cpt-end:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-series
    // @cpt-begin:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-repeat
    // JSON keeps the unnamed series (null) apart from a series named "null".
    const pair = JSON.stringify([point.axis, point.series]);
    if (pairs.has(pair)) return `radar_chart: data.points[${index}] repeats the axis and the series of an earlier point`;
    pairs.add(pair);
    // @cpt-end:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-repeat
  }
  // @cpt-end:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-for-point
  // @cpt-begin:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-min-axes
  if (axes.length < MIN_AXES) return `radar_chart: data.points has ${axes.length} distinct ${axes.length === 1 ? 'axis' : 'axes'}, and a radar takes at least ${MIN_AXES}`;
  // @cpt-end:cpt-frontx-dashboard-algo-widget-catalog-card-checks:p2:inst-wc-card-radar-min-axes
  return null;
}

/** The scale's value labels sit over the polygons: a halo in the card colour keeps them readable there. */
const RADIUS_TICK = { ...TICK, fontSize: 11, stroke: 'var(--card)', strokeWidth: 3, paintOrder: 'stroke' };

/**
 * The drawn polygon of a series: its own vertices, but none at an axis where the series has no value, which would
 * collapse to the centre of the circle. A gap leaves the boundary between the neighbouring axes.
 */
function gaplessPolygon({ baseLinePoints: _baseLinePoints, points, ...polygon }: { baseLinePoints?: unknown; points?: Array<(Coordinate & { value?: unknown }) | null> }) {
  const kept = (point: (Coordinate & { value?: unknown }) | null): point is Coordinate => point !== null && point.value !== '' && point.value !== null && point.value !== undefined;
  return <Polygon {...polygon} points={(points ?? []).filter(kept)} />;
}

/** The `radar_chart` widget: the kit chart with one Recharts radar, one spoke per axis, one polygon per series. */
export function RadarChart({
  payload,
  locale = 'en',
  texts = DEFAULT_WIDGET_TEXTS,
  label: labelProp,
  container,
  pickMark,
}: {
  payload: RenderWidgetPayload<RadarRender, RadarData>;
  locale?: string;
  texts?: WidgetTexts;
  label?: string;
  container?: HTMLElement | ShadowRoot | null;
  /** The host's pick function, when the widget's context carries one (`drill_down: "host"`). */
  pickMark?: (pick: { row: number; series?: number; values: unknown[] }) => void;
}) {
  const { render, data, value_format } = payload;
  const label = accessibleNameOf(labelProp, payload.title, texts.chart);
  const [measure, { width, height }] = useElementSize();
  const [widthOf, chartRef] = useTextWidth<HTMLDivElement>();
  if (!data) return <WidgetCannotBeShown texts={texts} problem="radar_chart: no data" />;
  const nonFinite = nonFiniteProblemOf('radar_chart', payload);
  if (nonFinite) return <WidgetCannotBeShown texts={texts} problem={nonFinite} />;
  const problem = checkRadar(data);
  if (problem) return <WidgetCannotBeShown texts={texts} problem={problem} />;
  // Every value null or 0 draws every vertex at the centre, which shows nothing: the empty state.
  if (data.points.every((point) => !point.value)) return <WidgetEmpty texts={texts} text={payload.empty_text} />;

  const format = (value: string | number | null) => (typeof value === 'number' ? formatValue(value, value_format, locale) : (value ?? ''));
  // The axes in first-seen order, and the series in first-seen order; a null series is the one unnamed series.
  const axes = [...new Set(data.points.map((point) => point.axis))];
  const names: (string | null)[] = [];
  for (const point of data.points) if (!names.some((name) => name === point.series)) names.push(point.series);
  // One row per axis, one value per series on it: the check lets no axis and series pair repeat.
  const rows: Row[] = axes.map((axis) => ({ axis }));
  const byAxis = new Map(rows.map((row) => [row.axis, row]));
  for (const point of data.points) byAxis.get(point.axis)![`s${names.findIndex((name) => name === point.series)}`] = point.value;

  const config: ChartConfig = Object.fromEntries(names.map((name, index) => [`s${index}`, { label: name ?? texts.columns.series, color: seriesColor(index) }]));
  const table: ValuesTable = {
    columns: [texts.radar.axis, ...names.map((name) => name ?? texts.columns.series)],
    rows: rows.map(({ axis, ...values }) => [axis, ...names.map((_, index) => values[`s${index}`] ?? null)]),
  };
  // A legend for two series at least: with one it only repeats the cell's title.
  const legend = names.length > 1 ? render.legend_position ?? 'bottom' : 'none';
  const widths = axes.map((axis) => widthOf(axis));
  // The outer circle is at least scale_max, and a larger delivered value extends it to that value; without a
  // scale_max the chart library's ticks round the largest value up.
  const largest = Math.max(...data.points.map((point) => point.value ?? 0));
  const radiusTop = render.scale_max === undefined ? 'auto' : Math.max(render.scale_max, largest);

  return (
    <div ref={measure} className={styles.fill} role="figure" aria-label={label}>
      <ChartShell
        drillDown={render.drill_down ?? false}
        laidOut={isLaidOut({ width, height })}
        table={table}
        label={texts.dataOf(label)}
        texts={texts}
        format={(value, column) => (column === 0 ? textOf(value, undefined, locale) : format(value))}
        locale={locale}
        container={container}
        pickMark={pickMark}
        draw={(onPick, keyboard) => (
          <ChartContainer ref={chartRef} config={config} style={FILL}>
            <RechartsRadarChart
              data={rows}
              onClick={
                onPick
                  ? (state) => {
                      const index = pickIndexOf(state);
                      if (index !== null) onPick(index);
                    }
                  : undefined
              }
            >
              {/* The pick of the active spoke from the keyboard, under drill_down "host" only: the chart keeps its own Tab stop and tooltip. */}
              {render.drill_down === 'host' ? (
                <KeyboardPicks
                  keyboard={keyboard}
                  onPick={onPick}
                  rowOf={(point) => {
                    const row = rows.indexOf(point as Row);
                    return row < 0 ? undefined : { row };
                  }}
                />
              ) : null}
              <PolarGrid />
              <AngleAxis widths={widths} />
              {/* Along the first axis, which the chart draws straight up, so the value labels read level beside it. */}
              <PolarRadiusAxis
                angle={90}
                tick={RADIUS_TICK}
                tickLine={false}
                axisLine={false}
                tickFormatter={compactTick(value_format, locale)}
                domain={[0, radiusTop]}
              />
              <PlotTooltip
                content={(props) => (
                  <ChartTooltipContent
                    {...props}
                    // Only the series with a value at the hovered axis: a gap, a null value or no point there, has no entry.
                    // The chart library leaves a gap out as well; the filter holds the rule whatever the library does.
                    // An entry's name is its series key (`s<i>`), the name its Radar carries.
                    payload={props.payload?.filter((item) => {
                      const value = (item.payload as Row | undefined)?.[String(item.name)];
                      return value !== null && value !== undefined;
                    })}
                    // The delivered value, not the drawn one, which the scale only shapes.
                    formatter={(value, key) => (
                      <span className={styles.tooltipRow}>
                        <span>{String(config[String(key)]?.label ?? '')}</span>
                        <span className={styles.tooltipValue}>{format(typeof value === 'number' ? value : null)}</span>
                      </span>
                    )}
                  />
                )}
              />
              {legendOf(legend)}
              {names.map((_, index) => (
                <Radar
                  key={`s${index}`}
                  name={`s${index}`}
                  dataKey={`s${index}`}
                  stroke={`var(--color-s${index})`}
                  strokeWidth={2}
                  fill={`var(--color-s${index})`}
                  fillOpacity={render.fill === false ? 0 : AREA_OPACITY}
                  shape={gaplessPolygon}
                  isAnimationActive={false}
                />
              ))}
            </RechartsRadarChart>
          </ChartContainer>
        )}
      />
      <ValuesText caption={label} columns={table.columns} rows={table.rows.map((row) => row.map((value, column) => (column === 0 ? textOf(value, undefined, locale) : format(value))))} />
    </div>
  );
}
