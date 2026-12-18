import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';

/*
 * The render options and data shapes of the catalog widget types this package
 * draws, as the widget catalog FEATURE declares them. The widget type and data
 * type schemas there are normative; these types mirror them.
 */

export interface CartesianSeriesOption {
  name: string;
  type: 'bar' | 'line' | 'area' | 'scatter';
  y_axis?: 'primary' | 'secondary';
  stack_group?: string;
  /** A line or area only: a name written at the end of the series, such as a target. */
  label?: string;
  /** A line or area only. */
  line_style?: 'solid' | 'dashed';
  /** A line or area only: a mark with its value on the lowest and/or highest delivered point; on ties, the first point in axis order. */
  mark_extremes?: 'min' | 'max' | 'both';
}

/** A line across the plot at a value: on a value axis a number, on a category x axis a category. */
export interface ReferenceLineOption {
  axis?: 'y' | 'y_secondary' | 'x';
  value: number | string;
  label?: string;
  line_style?: 'dashed' | 'solid';
}

export type LegendPosition = 'top' | 'right' | 'bottom' | 'left' | 'none';

/** How every data series without an entry of its own in `series` is drawn; each field left out takes its own default. */
export interface CartesianSeriesDefault {
  type?: CartesianSeriesOption['type'];
  y_axis?: CartesianSeriesOption['y_axis'];
  stack_group?: string;
}

export interface CartesianRender {
  series?: CartesianSeriesOption[];
  series_default?: CartesianSeriesDefault;
  /** The tone of each data series by its name, drawn in place of its palette colour; a series with no tone keeps its palette colour. */
  series_tones?: Tones;
  x_axis?: {
    type?: 'category' | 'value' | 'time';
    label?: string;
    /** A value axis only: the format of its numbers, in its ticks, the tooltip, the data view and the text alternative. */
    value_format?: ValueFormat;
    /** `auto` skips labels that would collide; `every` labels every category, thinning out only when they cannot fit. */
    tick_labels?: 'auto' | 'every';
    /** `auto` keeps the angle that shows the most of each category label: 0, then -45, then -90, each judged by the characters of the labels it keeps over the bands it names; on a tie the lower axis stays. */
    tick_angle?: 0 | -45 | -90 | 'auto';
  };
  y_axis?: { type?: 'value' | 'log'; label?: string };
  y_axis_secondary?: { type?: 'value' | 'log'; label?: string; unit?: string };
  legend_position?: LegendPosition;
  /** Values written at the bars' ends (below a bar that grows down): `auto` writes every one where a single stack or a single bar series fills the room its row stands in, and thins them from the first drawn bar to every 2nd, 3rd and so on row of the chart where a label would touch the next one, the room being the category band on a category axis and, on a value or time axis, the smallest step of rows whose written bars keep a value's room apart on the axis as it is drawn, where the bars stand at their x values and bars that share one x position leave no gap, so at most one of them writes its value; with bars side by side it writes a value only while it fits its bar; under `auto` a segment of a stack writes no label where the stack draws another segment over its label's place. */
  value_labels?: 'auto' | 'always' | 'never';
  /** What a value label of a stacked bar shows: `segments` (the default) each segment's value, `total` one sum per stack at its end. */
  stack_labels?: 'segments' | 'total';
  /** Values written over the points of the line and area series: `always` every one, even where labels overlap; `auto` only the ones that keep clear of the labels written before them, of any series, and of the plot's edge; `none` the default. A point where the series writes an end label or a max or min mark writes none. */
  point_labels?: 'none' | 'always' | 'auto';
  /** The largest thickness of a bar in pixels: its width on a vertical chart, its height on a horizontal one. */
  max_bar_width?: number;
  /** Marks open the data view with the picked row expanded, and a button opens the whole data view; `"host"` instead sends each mark pick to the host (`pick_mark`) and draws no data view. */
  drill_down?: boolean | 'host';
  /** `horizontal` puts the categories on the vertical axis and the values on the horizontal one; a category x axis only. */
  orientation?: 'vertical' | 'horizontal';
  /** `percent` draws each stack group as shares of 100% at each x. */
  stack_mode?: 'absolute' | 'percent';
  /** The name of a scatter point's size, in the tooltip and the data view. */
  size_label?: string;
  reference_lines?: ReferenceLineOption[];
}

export interface CartesianPoint {
  x: string | number | null;
  y: number | null;
  /** A scatter point only: its size; the point's area grows in proportion to it. */
  size?: number | null;
  /** A scatter point only: what the point is, such as a repository name, shown in the tooltip, the data view and the text alternative. */
  label?: string | null;
}

/** A point of the long form: it names the series it belongs to. */
export interface CartesianLongPoint extends CartesianPoint {
  series: string | null;
}

/** The series form: named series, each with its points. */
export interface CartesianSeriesData {
  series: { name: string | null; points: CartesianPoint[] }[];
}

/**
 * The data of a cartesian chart: the series form, or the long form, whose points each name their series. Exactly one
 * of the two. The widget builds the series of the long form before its checks: the series with an entry of their own
 * in `render.series` first, in the order of those entries, then the others in the order their names first appear.
 */
export type CartesianData = (CartesianSeriesData & { points?: never }) | { points: CartesianLongPoint[]; series?: never };

export interface PieRender {
  /** Outer radius, or inner and outer radius, each `<n>%` or `<n>px`. Two items make a donut. */
  radius?: string[];
  legend_position?: LegendPosition;
  /** Slices open the data view with the picked row expanded, and a button opens the whole data view; `"host"` instead sends each mark pick to the host (`pick_mark`) and draws no data view. */
  drill_down?: boolean | 'host';
  /** `total` writes the sum of the slice values in the middle of a donut; a donut only. */
  center?: 'none' | 'total';
  /** A short caption under the total; with `center: total` only. */
  center_label?: string;
  /** What a slice writes on itself: `value` its delivered value, `share` its percent of the sum of the slices above 0, `none` the default; a slice whose text does not fit inside it, judged by its chord and the rectangle the text covers against the ring, writes nothing. */
  slice_labels?: 'none' | 'value' | 'share';
}

export interface PieData {
  /** One slice per segment, in delivered order: a value below 0 draws no sector, as a 0 does not, and stays with its sign in the legend, the tooltip, the data view and the text alternative. */
  slices: { label: string | number | null; value: number | null }[];
}

export interface GridColumn {
  key: string;
  title?: string;
  /** Width in pixels; the table is at least the sum of the widths (a floor for a column without one) and scrolls sideways in a narrower cell. With `column_widths: content`, the column's least width. */
  width?: number;
  format?: { notation?: 'standard' | 'compact' };
  /**
   * The value format of this column's numbers (a text or badge cell's number, a sparkline's text alternative); without
   * it, the widget's `value_format`. A progress column shows a percent and takes none.
   */
  value_format?: ValueFormat;
  align?: 'start' | 'end' | 'center';
  sortable?: boolean;
  /** `truncate` keeps one line per cell; the full text stays in the cell's title. */
  overflow?: 'wrap' | 'truncate';
  /**
   * How a cell draws its value: `text` (the default) as text; `badge` a string as a badge toned by `tones`; `progress`
   * a number from 0 to 1 as a bar with its percent; `sparkline` a list of numbers or nulls as a small line.
   */
  kind?: 'text' | 'badge' | 'progress' | 'sparkline';
  /** A badge column only: the tone of each value; a value with no tone draws neutral. */
  tones?: Tones;
}

export interface GridRender {
  columns: GridColumn[];
  page_sizes?: number[];
  frozen_columns?: number;
  column_groups?: { title: string; members: string[] }[];
  row_color?: string;
  /** A search box above the grid that keeps the rows whose shown text contains the query, in any column. */
  search?: boolean;
  /** `shared` (the default): the columns share the grid's width and a long value wraps; `content`: each column is as wide as its widest value, on one line. */
  column_widths?: 'shared' | 'content';
}

/** A grid value drawn as a link through the shared link rule of the widgets. */
export interface GridLink {
  text: string;
  href: string;
}

/** A grid cell that shows one text and sorts by another value: the cell and the search use the text, a sort orders by the value with the grid's usual rule. */
export interface GridCell {
  text: string;
  value: string | number | null;
}

/** A grid value: text, a number, a link, a text and value cell, or, in a sparkline column only, a list of at most 60 numbers or nulls. */
export type GridValue = string | number | null | GridLink | GridCell | (number | null)[];

export interface GridData {
  rows: GridValue[][];
  /** The row count of the full result when `rows` holds only its first rows; a whole number not below the number of rows. */
  total_rows?: number | null;
}

/** A link a card draws: its text, and its target, which the shared link helper checks before it links. */
export interface WidgetLink {
  text: string;
  href: string;
}

/** The tone a status value is drawn in. */
export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

/** The tones type: a status value to its tone; a status with no tone draws neutral. */
export type Tones = Record<string, Tone>;

/** The `metric_card` render: an optional caption of the headline value; without it, no caption shows. */
export interface MetricCardRender {
  value_label?: string;
  /** The direction of an improvement, for the trend's colour: `higher` when absent; `neutral` paints no change as better or worse. */
  better?: 'higher' | 'lower' | 'neutral';
  /** What `reference_value` is, such as last week; required with `reference_display` `change`. */
  reference_label?: string;
  /**
   * How the comparison with `reference_value` reads: `values` (when absent) its name, its value and the difference;
   * `change` the direction and the change alone (percentage points for a percent value, the relative percent
   * otherwise), followed by `reference_label`.
   */
  reference_display?: 'values' | 'change';
  /** A link at the card's foot. */
  link?: WidgetLink;
  /**
   * How a null `value` shows: `empty` (when absent) is the empty state; `dash` draws a hyphen as the headline, named by
   * the empty text for assistive technology, with the caption, the sparkline and the link, and no trend or comparison.
   */
  null_value?: 'empty' | 'dash';
}

export interface MetricCardData {
  /** The headline. Null is the data type's empty condition. */
  value: number | null;
  /**
   * The value the trend compares with. Absent or null shows no trend; 0 shows
   * the direction icon alone, without a change.
   */
  previous_value?: number | null;
  /** One point per step; a null point is a gap. */
  sparkline?: (number | null)[];
  /** A value to compare with, shown under the headline with the difference. Absent or null shows none. */
  reference_value?: number | null;
}

/** The `summary_card` render: the type closes an empty render, so it carries nothing. */
export type SummaryCardRender = Record<string, never>;

/** The `summary_card` data: one row per line, in delivered order. */
export interface SummaryCardData {
  rows: { label: string | null; value: number | null }[];
}

/** The `ranked_list_card` render: optional headings of the two value columns; the defaults stand in where they are absent. */
export interface RankedListCardRender {
  value_label?: string;
  secondary_label?: string;
  /** The tone of each row status. */
  status_tones?: Tones;
}

export interface RankedListCardData {
  /** Rows in the delivered order: the rank is the position, and the widget never re-ranks or re-orders them. */
  rows: {
    label: string | number | null;
    value: number | null;
    /** Omitted when the data has no secondary value; a null one shows as an empty value. */
    secondary?: number | null;
    /** A status badge on the row, toned by `status_tones`. */
    status?: string | null;
    /** The row's label becomes a link to it. */
    href?: string | null;
  }[];
}

/** The `heatmap` render: the axis titles, the ends of the colour scale, and whether the cells show their values. */
export interface HeatmapRender {
  x_axis_label?: string;
  y_axis_label?: string;
  /** The lower end of the colour scale; null or absent takes the lowest value in the rows. */
  min_value?: number | null;
  /** The upper end of the colour scale; null or absent takes the highest value in the rows. */
  max_value?: number | null;
  /** Whether to show each cell's value inside the cell. */
  show_cell_values?: boolean;
  /** `matrix` (the default) draws x by y categories; `calendar` draws one tile per day, weeks by weekdays. */
  mode?: 'matrix' | 'calendar';
  /** Calendar mode only: the weekday each week column starts on; Monday when absent. */
  week_start?: 'monday' | 'sunday';
  /** Tiles open the data view with the picked row expanded, and a button opens the whole data view; `"host"` instead sends each mark pick to the host (`pick_mark`) and draws no data view. */
  drill_down?: boolean | 'host';
}

export interface HeatmapData {
  /**
   * One row per cell value, in delivered order; the x and y categories keep the order of their first appearance.
   * In calendar mode x is a `YYYY-MM-DD` date and y is omitted or null; in matrix mode an omitted y counts as null.
   */
  rows: { x: string | number | null; y?: string | number | null; value: number | null }[];
}

/** The `markdown_card` render: the CommonMark body to show, with embedded HTML as text. It carries no data. */
export interface MarkdownCardRender {
  body: string;
  /** `section` draws each heading of the body as a small uppercase section heading; `default` (when absent) as a title. */
  heading_style?: 'default' | 'section';
  /** `reading` keeps each paragraph, list and quote to 65 characters wide; `full` (when absent) runs it the cell's width. */
  text_width?: 'full' | 'reading';
  /** One of the shared tones: a soft surface and an icon in that tone, and its name read first; neutral when absent. */
  tone?: Tone;
}

/** The `progress_list_card` render. */
export interface ProgressListCardRender {
  /** The name of a row goal in the text alternative and the tooltip. */
  goal_label?: string;
}

export interface ProgressListCardData {
  /** Rows in the delivered order: the bar fills by `current` over `target`. */
  rows: {
    label: string | number | null;
    current: number | null;
    target: number | null;
    /** A goal mark on the bar. */
    goal?: number | null;
  }[];
}

/** The `radial_progress` render. */
export interface RadialProgressRender {
  /** What the centre shows: the percent of the target, the current value, or both. Without it, `percent`. */
  display?: 'percent' | 'value' | 'both';
  /** A short caption under the centre number. */
  center_label?: string;
  /** The name of the goal in the text alternative and the tooltip. */
  goal_label?: string;
}

export interface RadialProgressData {
  /** The ring fills by `current` over `target`. */
  current: number | null;
  target: number | null;
  /** A goal tick on the ring. */
  goal?: number | null;
}

/** The `funnel_chart` render. */
export interface FunnelRender {
  /** Each stage after the first shows its share of the previous stage as a percent. Without it, true. */
  show_conversion?: boolean;
  /** `auto` shows a stage's value when it fits the stage's width with its label and conversion, never in a low cell. */
  value_labels?: 'auto' | 'always' | 'never';
  /** Stages open the data view with the picked row expanded, and a button opens the whole data view; `"host"` instead sends each mark pick to the host (`pick_mark`) and draws no data view. */
  drill_down?: boolean | 'host';
}

export interface FunnelData {
  /** One to twelve stages in the delivered order; a null value draws an empty stage. */
  stages: { label: string; value: number | null }[];
}

/** The `radar_chart` render. */
export interface RadarRender {
  /** The top of the value axis at least: a larger value extends it to that value. Without it, the largest value rounded up by the axis tick rule. */
  scale_max?: number;
  /** The series draw their area at a low opacity in their tone. Without it, true. */
  fill?: boolean;
  legend_position?: LegendPosition;
  /** Spokes open the data view with the picked row expanded, and a button opens the whole data view; `"host"` instead sends each mark pick to the host (`pick_mark`) and draws no data view. */
  drill_down?: boolean | 'host';
}

export interface RadarData {
  /**
   * The values of the spokes in the long format of the cartesian chart: one point per series value, 3 to 120 of
   * them. The axes keep their first-seen order (3 to 12 of them), and so do the series (1 to 5); a null series is
   * the one unnamed series, and a null value is a gap on that axis.
   */
  points: { axis: string; series: string | null; value: number | null }[];
}

/** The `treemap_chart` render. */
export interface TreemapRender {
  /**
   * Where a tile writes its value: `auto` when the label and it fit the tile, estimated from their lengths,
   * the label alone when only it fits, nothing below that; `always` whatever the tile fits; `never` nowhere.
   * Without it, auto.
   */
  value_labels?: 'auto' | 'always' | 'never';
  /** The value as a share of the total beside its value in the tile, in its tooltip, the text alternative and the data view. Without it, false. */
  show_share?: boolean;
  /** Tiles open the data view with the picked row expanded, and a button opens the whole data view; `"host"` instead sends each mark pick to the host (`pick_mark`) and draws no data view. */
  drill_down?: boolean | 'host';
}

export interface TreemapData {
  /**
   * One to 60 items in the delivered order. When any item names a group, the items are nested one level by group
   * in first-seen order, and a null group goes under the widget's "Other" group. A null or 0 value draws no tile
   * and stays in the data view, and a value below 0 draws no tile and stays in the data view too, with the count
   * of those items noted under the treemap.
   */
  items: { label: string; value: number | null; group: string | null }[];
}

/** The `waterfall_chart` render. */
export interface WaterfallRender {
  /** A thin line from one bar's end to the next bar's start. Without it, true. */
  connectors?: boolean;
  /**
   * Where a bar writes its change over its top edge, a delta's signed and a total's bare: `auto` when it fits the
   * band the bar stands in, estimated from its length, and never in a low cell; `always` whatever the band fits;
   * `never` nowhere. Without it, auto.
   */
  value_labels?: 'auto' | 'always' | 'never';
  /** Bars open the data view with the picked row expanded, and a button opens the whole data view; `"host"` instead sends each mark pick to the host (`pick_mark`) and draws no data view. */
  drill_down?: boolean | 'host';
}

export interface WaterfallData {
  /**
   * Two to 24 steps in the delivered order, of the running sum the chart starts at 0, unless the first step is
   * a total: that total is the start of the sum, the value it begins at. A delta moves the running sum
   * by its value (a negative one down); a null delta draws nothing and leaves the sum unchanged. A total draws the
   * running sum from 0, its own value staying null or the running sum itself (the widget cross-checks the two).
   * A running sum that leaves the finite range fails the cell, naming the step that moved it.
   */
  steps: { label: string; value: number | null; kind?: 'delta' | 'total' }[];
}

export interface ActivityFeedRender {
  /**
   * How an item writes its time: `relative` from the host clock (its locale's relative wording, such as "3 days
   * ago"), `absolute` as the host locale writes the date (and, for a date-time, its time of day). Without it, relative.
   */
  time_style?: 'relative' | 'absolute';
  /**
   * How many items the feed shows before its Show more button: 3 to 50. Without it, 10.
   */
  page_size?: number;
  /** Whether an item of a tone carries its mark beside the title. Without it, true. */
  show_tone?: boolean;
}

export interface ActivityFeedData {
  /**
   * 0 to 200 items in the delivered order, which the feed keeps. Each item needs a time (an ISO 8601 date-time or a
   * bare `YYYY-MM-DD` date, the one date rule) and a title of 1 to 120 characters, and may carry a text of up to 400
   * characters, a tone of the shared tones, and a link target (the shared link rule). A time that is no such date
   * fails the cell, naming the item by its position.
   */
  items: { time: string; title: string; text?: string; tone?: Tone; href?: string }[];
}
