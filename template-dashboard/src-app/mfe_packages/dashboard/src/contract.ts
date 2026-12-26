import type { GridHeightClass, GridSizeClass } from '@gears-frontx/ui-kit';

/** The role a widget instance plays in its cell: the cell's own widget, or its larger view. */
export type Role = 'cell' | 'larger_view';

/*
 * The dashboard and widget contract as TypeScript types. The bundle schemas in
 * ./gts are the normative definition; these types mirror them for the code of
 * the dashboard root and the widgets.
 */

// @cpt-dod:cpt-frontx-dashboard-dod-widget-contract-request:p1
/** A request the dashboard root sends to the product's API. */
export interface DashboardRequest {
  method: 'GET' | 'POST';
  /** An absolute same-origin path; the query string is part of it. */
  path: string;
  /** JSON body, only with POST. */
  body?: unknown;
  /** Query key (GET) or top-level body field (POST) to the name of the variable whose host value goes there. */
  variables?: Record<string, string>;
}

type DurationUnit = 'ms' | 's' | 'min' | 'h' | 'd';

/**
 * How a widget formats the numbers it shows. percent 0.25 means 25%. `decimals` is the exact number of fraction
 * digits, `max_decimals` the largest, so a whole value shows none; a format sets one of them at most. `unit_label` is
 * a unit word after a number; `currency` is an ISO 4217 code. A `compound` duration shows its two largest whole parts
 * (52 h is 2d 4h), so it takes neither `decimals` nor `max_decimals`; `compound_from` names that largest part
 * (`h` keeps 1234.5 h in hours: 1,234h 30m).
 */
export type ValueFormat =
  | (({ decimals?: number; max_decimals?: never } | { decimals?: never; max_decimals?: number }) & (
      | { value_type: 'number'; unit_label?: string }
      | { value_type: 'percent' }
      | { value_type: 'duration'; unit: DurationUnit; compound?: false }
      | { value_type: 'currency'; currency: string }
    ))
  | { value_type: 'duration'; unit: DurationUnit; compound: true; compound_from?: DurationUnit; decimals?: never; max_decimals?: never };

// @cpt-dod:cpt-frontx-dashboard-dod-widget-contract-base:p1
/** A widget instance as embedded in a cell: the widget base fields. A concrete widget type closes `render`, through its own render type or inline. */
export interface WidgetInstance {
  /** Combined anonymous id: the widget type chain followed by a lowercase UUID. */
  id: string;
  title?: string;
  /** A short text the frame shows under the title or in a badge, as the layout's `description_display` says; without it the header shows the title alone. */
  description?: string;
  render: Record<string, unknown>;
  /** Data widgets only. */
  value_format?: ValueFormat;
  /** Data widgets only: the text of the widget's empty state, in place of its own; 1 to 160 characters, shown as given. */
  empty_text?: string;
  /** Data widgets only: the binding (ADR-0011). */
  data?: unknown;
}

// @cpt-dod:cpt-frontx-dashboard-dod-dashboard-model-type:p1
/** One cell of the layout: a size class and a height class of the ui-kit Grid, and the widget it renders. */
export interface DashboardCell {
  size: GridSizeClass;
  /** `low` when absent. */
  height?: GridHeightClass;
  /** `true` when absent; `false` draws the widget with no card, header or larger-view button. */
  frame?: boolean;
  widget: WidgetInstance;
  larger_view?: WidgetInstance;
}

/** How the frame draws a widget's description: a line under the title, or a badge beside the cell's actions. */
export type DescriptionDisplay = 'line' | 'badge';

/**
 * The kit Card size of every framed cell: `sm` draws the title at the body text size with the small card's spacing,
 * `default` at the kit's card title size (heading 2) with the default spacing.
 */
export type CardSize = 'sm' | 'default';

export interface DashboardLayout {
  /** In reading and keyboard order. */
  cells: DashboardCell[];
  /** Lets spans move inside each size class's range to fill rows. `true` when absent. */
  flexible?: boolean;
  /** How the frame draws a widget's description: a line under the title, or a badge beside the cell's actions. `line` when absent. */
  description_display?: DescriptionDisplay;
  /** The kit Card size of every framed cell: `sm` titles at body size, `default` at the card title size. `sm` when absent. */
  card_size?: CardSize;
}

export interface Dashboard {
  id: string;
  title: string;
  description?: string;
  requests?: Record<string, DashboardRequest>;
  layout: DashboardLayout;
}

/** The payload of the `render_widget` action: everything a widget gets. */
export interface RenderWidgetPayload<TRender = Record<string, unknown>, TData = unknown> {
  render: TRender;
  /** The widget instance's title: the widget's accessible name, in place of its own English default. */
  title?: string;
  /** The role the widget plays in its cell, which a `pick_mark` the widget sends names back to the root. */
  role?: Role;
  value_format?: ValueFormat;
  /** Data widgets only: the widget instance's `empty_text`, shown in the empty state; one with nothing visible shows the widget's own. */
  empty_text?: string;
  data?: TData;
}

/**
 * What `<Dashboard>` hands the host's `onMarkPick` when a widget sends the `pick_mark` action: one mark of one widget
 * whose render carries `drill_down: "host"`. `row` is the row of the widget's values table the mark stands for;
 * `series` is optional: the index of the data series the mark belongs to, when the widget sends one (its own comment
 * says when the widgets the template ships do); `values` is that row of the values table, calculated columns included
 * (its own comment lists them). `dashboardId`, `widgetId` and `role` name the cell, as the root read them out of the
 * generated extension the action names.
 */
export interface MarkPick {
  dashboardId: string;
  widgetId: string;
  role: Role;
  row: number;
  /**
   * Optional: the index of the data series the mark belongs to, when the widget sends one. In the widgets the template
   * ships, `series` comes with a pointer click on a bar of a `cartesian_chart`, and from the keyboard when the chart's
   * only series is a bar series; every other mark gives only the row, with no `series`: a line, an area or a place
   * beside a bar in a `cartesian_chart`, a pie slice, a radar spoke, a waterfall bar, a funnel stage, a treemap tile
   * and a heatmap tile.
   */
  series?: number;
  /**
   * The picked row of the widget's values table, one entry per column in the table's order. A row can hold calculated
   * columns beside the delivered ones, so not every entry is source data. In the widgets the template ships these are
   * calculated or rewritten: the conversion of a `funnel_chart` (a fraction of the previous stage, unless
   * `show_conversion` is `false`), the share of a `treemap_chart` (a fraction of the values above 0, with `show_share`
   * `true`), the running total of a `waterfall_chart` and the change of its total steps (the running sum), and the x of
   * a `cartesian_chart` with `x_axis.type` `time` (an ISO text becomes epoch milliseconds). A `cartesian_chart` and a
   * `radar_chart` hold `null` for a series with no point in the row, a matrix `heatmap` for a y the row leaves out; a
   * `pie_chart` sends its delivered values alone. A product's own widget sends a row of its own making.
   */
  values: unknown;
}

/**
 * The step a cell or larger view failed at. `definition`: the served file is wrong for the widget (its own
 * registration, its traits, data type or render type, or its render). `mount`: the generated extension is rejected,
 * or the widget does not mount within its timeout (a bundle that does not load included). `request`: a data request
 * left the root and failed (the host rejected it, or it timed out); only this kind offers a retry. `request_refused`:
 * the root refused to build or send the request (a variable missing, unreadable or of another kind, a body that is not
 * an object when a variable adds a key to it, a key a variable would set that is already set, a method other than GET
 * or POST, a path that is not same-origin, an unknown shared source). `transform`: the transform does
 * not parse or check, or its evaluation fails. `data`: the result is not an object, carries a GTS identity field or
 * fails the data type. `render_widget`: the widget did not take its payload. `unknown`: anything else, a defect of the
 * root.
 */
export type CellFailureKind = 'definition' | 'mount' | 'request' | 'request_refused' | 'transform' | 'data' | 'render_widget' | 'unknown';

/**
 * The step a dashboard load failed at. `start`: the registry rejected the `widgets` domain. `file`: the served file
 * cannot be loaded or registered. `dashboard`: the file has no dashboard of that id, it fails registration, or the
 * loaded dashboard fails a layout check. `unknown`: the load itself failed, a defect of the root.
 */
export type DashboardFailureKind = 'start' | 'file' | 'dashboard' | 'unknown';

/**
 * What `<Dashboard>` hands the host's `onFailure` each time a cell or an open larger view turns cannot-be-shown, and
 * each time a dashboard load fails or the loaded dashboard fails a layout check. Every field but `message` carries no
 * data of an answer: ids and names from the served file as it is, not escaped, and the kind. `message` is the
 * diagnostic as the console line writes it after `[dashboard] `, escaped, on one line; it may quote the host's own
 * error text, transform error text, the type store's validation text and a widget bundle's own error text, any of
 * which can carry answer data, so it is for the host's own logs, or to scrub before it goes to a third party.
 * Its wording is not stable.
 */
export type FailureReport =
  | {
      scope: 'cell';
      kind: CellFailureKind;
      dashboardId: string;
      widgetId: string;
      /** The widget id without its UUID: the widget type chain. */
      widgetType: string;
      role: 'cell' | 'larger_view';
      /** The shared request the binding reads, when it has one (a name from the served file). */
      source?: string;
      /** True when the frame offers a retry (kind `request` only). */
      retryable: boolean;
      /** The diagnostic, one line, escaped. May quote host error text and parts of an answer. Wording is not stable. */
      message: string;
    }
  | {
      scope: 'dashboard';
      kind: DashboardFailureKind;
      dashboardId: string;
      /** The diagnostic, one line, escaped. May quote host error text. Wording is not stable. */
      message: string;
    };

export const DASHBOARD_TYPE_ID = 'gts.frontx.dashboard.dashboard.dashboard.v1~';
export const WIDGET_BASE_TYPE_ID = 'gts.frontx.dashboard.widget.widget.v1~';
export const REQUEST_TYPE_ID = 'gts.frontx.dashboard.widget.request.v1~';
export const DATA_WIDGET_TYPE_ID = 'gts.frontx.dashboard.widget.widget.v1~frontx.dashboard.widget.data_widget.v1~';
export const WIDGET_DATA_BASE_ID = 'gts.frontx.dashboard.widget_data.widget_data.v1~';
export const RENDER_WIDGET_ACTION_ID = 'gts.frontx.mfes.comm.action.v1~frontx.dashboard.mfe.render_widget.v1~';
/**
 * The widget-to-host `pick_mark` action: a widget whose render carries `drill_down: "host"` sends it when one of its
 * marks is activated. The payload names the sending extension, which the root checks against the cells it mounted.
 */
export const PICK_MARK_ACTION_ID = 'gts.frontx.mfes.comm.action.v1~frontx.dashboard.mfe.pick_mark.v1~';
export const WIDGET_EXT_TYPE_ID = 'gts.frontx.mfes.ext.extension.v1~frontx.dashboard.mfe.widget_ext.v1~';
export const WIDGETS_DOMAIN_ID = 'gts.frontx.mfes.ext.domain.v1~frontx.dashboard.mfe.widgets.v1';
export const ENTRY_MF_TYPE_ID = 'gts.frontx.mfes.mfe.entry.v1~frontx.mfes.mfe.entry_mf.v1~';
/** The FrontX theme and language shared properties the `widgets` domain shares; every widget entry requires both. */
export const THEME_PROPERTY_ID = 'gts.frontx.mfes.comm.shared_property.v1~frontx.mfes.comm.theme.v1~';
export const LANGUAGE_PROPERTY_ID = 'gts.frontx.mfes.comm.shared_property.v1~frontx.mfes.comm.language.v1~';
/**
 * The element a host names for overlays (the `overlayContainer` of `<Dashboard>`), or null for none. The `widgets`
 * domain shares it like the theme and the language; a widget opens its overlays (menus, popovers, dialogs) there, and
 * inside its own shadow root without one. The property is common to the root: with several views it holds the element
 * published last among the views still shown, also for the widgets of a view that passes none, and null only when no
 * view passes one. No widget entry requires it.
 *
 * The value is an {@link OverlayContainerValue} that holds the element, or null for none; never the element itself.
 * The type store reads every value it is given: it walks the own enumerable fields of each nested object for
 * references, copies them and compares the copy with the value before, which stops at 64 levels; an element a page
 * framework rendered carries such fields that lead into the framework's whole tree (a React element does). The holder
 * keeps the element in a private field, which the store neither walks nor copies; the domain hands each widget the
 * holder the root published.
 *
 * The value schema is open (a page element is not JSON), so nothing in the type store checks what a widget receives.
 * A widget reads the value's `element` and uses it only when it is an `HTMLElement` of its own document, and treats
 * anything else (a bare element, an object whose `element` throws or holds something else) as no container. A
 * product's own widget bundle gets the value as `unknown` and reads that shape: the holder's class is the root's own,
 * so `instanceof` of it does not hold across bundles.
 */
export const OVERLAY_CONTAINER_PROPERTY_ID = 'gts.frontx.mfes.comm.shared_property.v1~frontx.dashboard.mfe.overlay_container.v1~';

/** The value of the overlay container property other than null: a holder of the host's element (see above). */
export interface OverlayContainerValue {
  readonly element: HTMLElement;
}

/**
 * The product's words for the widgets, by language tag, shared on the `widgets` domain like the theme and the
 * language: the `widgetTexts` option and `publishWidgetTexts()` of {@link DashboardRoot} publish it, and every
 * widget resolves its words from the table it carries. The property is common to the root, so the widgets of
 * every view of the root read the same table. No widget entry requires it: an entry that does not know the
 * property mounts as before, on the built-in English.
 *
 * The value is a {@link WidgetTextsValue} that holds the table, never the table itself. The type store reads
 * every value it is given: it walks the own enumerable fields of each nested object for references, copies them
 * and compares the copy with the value before (see the overlay container above); a table of words carries the
 * product's functions, which a walk would reach and a copy would break. The holder keeps the table in a private
 * field, which the store neither walks nor copies; the domain hands each widget the holder the root published.
 *
 * The value schema is open (a table of words is not JSON), so nothing in the type store checks what a widget
 * receives. A widget reads the value's `table` and treats anything else (a bare table, an object whose `table`
 * throws or holds something else) as no words. A product's own widget bundle gets the value as `unknown` and
 * reads that shape: the holder's class is the root's own, so `instanceof` of it does not hold across bundles.
 */
export const WIDGET_TEXTS_PROPERTY_ID = 'gts.frontx.mfes.comm.shared_property.v1~frontx.dashboard.mfe.widget_texts.v1~';

/** The value of the widget texts property: a holder of the product's table (see above). */
export interface WidgetTextsValue {
  readonly table: WidgetTextsByLanguage;
}

/** Host theme ids whose palette is dark; any other id maps to the kit's light scope. */
export const DARK_THEMES = new Set(['dark', 'dracula', 'dracula-large']);

/** The kit theme scope a host theme id draws in: the dashboard root and every widget share it. */
export const kitScopeOf = (theme: string | undefined): 'light' | 'dark' => (theme && DARK_THEMES.has(theme) ? 'dark' : 'light');

/**
 * The host language as every Intl constructor and the `lang` attribute take it: the dashboard frame and every widget
 * share it. The language property is a free string, so the host can deliver one that is not a BCP-47 tag ("pt_BR",
 * ""); Intl rejects it with a RangeError, so it falls back to `en`.
 */
export function intlLocaleOf(locale: string | undefined): string {
  return languageTagOf(locale ?? 'en') ?? 'en';
}

/**
 * A language tag as Intl reads it, or undefined for anything else (`pt_BR`, an empty string, a key of a words
 * table that is no tag): the resolver and the root read the keys of a words table through it, so a key answers
 * the language it is asked for by, or it is skipped; the language itself goes through `intlLocaleOf`, which
 * falls back to `en`.
 */
export function languageTagOf(key: string): string | undefined {
  try {
    return Intl.getCanonicalLocales(key)[0];
  } catch {
    return undefined;
  }
}

/**
 * The words a widget draws or speaks, in the language the widget's `locale` names. The words land in
 * `WidgetContext.texts`: the resolver takes them from the product's table for the nearest language tag it has
 * (`de-CH`, then its script form, then `de`), then from the product's own `en` words, then from this built-in
 * English, one key at a time, so a table with one word changes one word.
 */
export interface WidgetTexts {
  empty: string;
  cannotBeShown: string;
  showData: string;
  showChart: string;
  dataOf: (title: string) => string;
  /** The accessible names of the grid's row colour meanings. */
  rowMeaning: Record<'success' | 'warning' | 'error' | 'info', string>;
  /** The accessible name of a chart or a grid when the cell gives none. */
  chart: string;
  table: string;
  /**
   * The column headings of a chart's text alternative and data view where the configuration names none: the series
   * of a scatter point, the x and y of a point when the axis has no label, and the label and value of a pie slice.
   */
  columns: Record<'series' | 'x' | 'y' | 'label' | 'value' | 'size', string>;
  /** The accessible names of the metric_card trend icon: an increase, a decrease, no change. */
  trend: Record<'up' | 'down' | 'flat', string>;
  /** The default headings of a ranked_list_card's two value columns, when the render names neither. */
  ranked: { value: string; secondary: string };
  /**
   * A progress_list_card bar: the phrase between its current and target value, built from both as written (a
   * language may put the word anywhere between them, or inflect it), the name of a goal when the render gives
   * none, and the note on a goal outside the bar, whose mark stands at the bar's nearer end.
   */
  progress: { reached: (current: string, target: string) => string; goal: string; goalOutside: string };
  /**
   * A radial_progress ring: its accessible name, the phrase between its current and target value, built from both
   * as written, the name of a goal when the render gives none, the note on a current value above the target, and
   * the note on a goal outside the ring, whose tick stands at the ring's nearer end.
   */
  radial: { name: string; reached: (current: string, target: string) => string; goal: string; overTarget: string; goalOutside: string };
  /**
   * A metric_card reference: its name when the render gives none, and the accessible name of its difference. With
   * `reference_display` `change`, a change of a percent value in percentage points: `points` as shown (the number
   * comes formatted and signed), and `pointsSpoken` as a screen reader says it. A table that gives `points` and no
   * `pointsSpoken` gives its `points` for both, so the two never mix languages.
   */
  metric: {
    reference: string;
    difference: (reference: string) => string;
    points: (points: string) => string;
    pointsSpoken: (points: string) => string;
  };
  /** The pie_chart total, in the text alternative when the render gives no centre caption. */
  pie: { total: string };
  /**
   * A funnel_chart: the heading of the conversion column in its text alternative and data view, and the phrase
   * after a stage's conversion in its tooltip, built from the conversion as written.
   */
  funnel: { conversion: string; ofPrevious: (share: string) => string };
  /** A radar_chart: the heading of the axis column in its text alternative and data view. */
  radar: { axis: string };
  /**
   * A treemap_chart: the headings of the group column and (with show_share) the share column in its text alternative
   * and data view, the name of the group the items without one go under, the phrase after a tile's share in its
   * tooltip, built from the share as written, and the note on the items below 0 the treemap draws no tile for. The
   * note takes the raw count and the count as written, so the wording picks its plural form by the raw count.
   */
  treemap: { group: string; share: string; other: string; ofTotal: (share: string) => string; belowZero: (count: number, shown: string) => string };
  /**
   * A waterfall_chart: the headings of the change and running total columns in its text alternative and data view,
   * and the names of its three bar tones in its legend, an increase, a decrease and a total.
   */
  waterfall: { change: string; running: string; increase: string; decrease: string; total: string };
  /**
   * An activity_feed: the accessible name of its list when the cell gives none, the Show more button that reveals the
   * next page of items, and the name of each shared tone an item's mark stands for, which the row writes in text so the
   * tone never rides on colour alone. A toned markdown_card reads the same tone names before its body.
   */
  feed: { name: string; showMore: string; tone: Record<'neutral' | 'success' | 'warning' | 'danger' | 'info', string> };
  /** The accessible note of a link that opens in a new tab. */
  link: { newTab: string };
  /**
   * The grid: the name of its search box, and its name when the rows are only part of the full result; the text
   * shown when a search keeps no row; the note that the rows are only part of the full result, with the row count
   * shown and the full one as written and both again as raw numbers, so the wording picks its plural form by the
   * raw ones; and the text alternative of a sparkline cell, which names its first, last, lowest and highest values.
   * Every formatted number comes already written in the widget's language. The last five keys are the words of the
   * kit's DataGrid the two grids hand over as their `messages`: the name of every sortable header button, the two
   * names of the row toggle of a data view, and the two lines of a failed load.
   */
  grid: {
    search: string;
    searchPartial: string;
    noMatch: string;
    partial: (rows: { shown: string; total: string; shownCount: number; totalCount: number }) => string;
    sparkline: (values: { first: string; last: string; min: string; max: string }) => string;
    changeSorting: (column: string) => string;
    expandRow: string;
    collapseRow: string;
    loadError: string;
    loadErrorBody: string;
  };
  /**
   * The words of the kit's pager: its accessible name alone and with the grid's name, the name of the page size
   * picker, the spoken name of a page button, and the position line with and without the row count, which take the
   * raw numbers so the wording picks its plural form. There are no keys for the previous and next buttons: the
   * visible "Previous" and "Next" of the kit's pager cannot be replaced, and their spoken names must hold the
   * visible ones, so both stay the kit's English. The kit's spinner says "Loading" while a grid or a data view
   * loads, and the kit's `messages` have no key for it, so that word stays the kit's English too.
   */
  pager: {
    name: string;
    nameFor: (grid: string) => string;
    pageSize: string;
    goTo: (page: number) => string;
    position: (page: number, pages: number, rows: number) => string;
    positionShort: (page: number, pages: number) => string;
  };
}

type KindOf<T> = T extends string ? 'string' : T extends (...args: never[]) => string ? 'function' : { [K in keyof T]: KindOf<T[K]> };

/**
 * The kind of every word of {@link WidgetTexts}, key by key and at every depth: `string` where a string is
 * wanted, `function` where a function is wanted, and a group of the same where the key holds a group. The root
 * checks a publication of widget texts against it, one console line per wrong key; the dashboard package does not
 * import the widgets package, so the kinds stand here, beside the interface they mirror. The literal is checked
 * against the interface both ways: a key added to or taken from `WidgetTexts` alone fails the type check.
 */
export const WIDGET_TEXT_KINDS = {
  empty: 'string',
  cannotBeShown: 'string',
  showData: 'string',
  showChart: 'string',
  dataOf: 'function',
  rowMeaning: { success: 'string', warning: 'string', error: 'string', info: 'string' },
  chart: 'string',
  table: 'string',
  columns: { series: 'string', x: 'string', y: 'string', label: 'string', value: 'string', size: 'string' },
  trend: { up: 'string', down: 'string', flat: 'string' },
  ranked: { value: 'string', secondary: 'string' },
  progress: { reached: 'function', goal: 'string', goalOutside: 'string' },
  radial: { name: 'string', reached: 'function', goal: 'string', overTarget: 'string', goalOutside: 'string' },
  metric: { reference: 'string', difference: 'function', points: 'function', pointsSpoken: 'function' },
  pie: { total: 'string' },
  funnel: { conversion: 'string', ofPrevious: 'function' },
  radar: { axis: 'string' },
  treemap: { group: 'string', share: 'string', other: 'string', ofTotal: 'function', belowZero: 'function' },
  waterfall: { change: 'string', running: 'string', increase: 'string', decrease: 'string', total: 'string' },
  feed: { name: 'string', showMore: 'string', tone: { neutral: 'string', success: 'string', warning: 'string', danger: 'string', info: 'string' } },
  link: { newTab: 'string' },
  grid: {
    search: 'string',
    searchPartial: 'string',
    noMatch: 'string',
    partial: 'function',
    sparkline: 'function',
    changeSorting: 'function',
    expandRow: 'string',
    collapseRow: 'string',
    loadError: 'string',
    loadErrorBody: 'string',
  },
  pager: { name: 'string', nameFor: 'function', pageSize: 'string', goTo: 'function', position: 'function', positionShort: 'function' },
} as const satisfies KindOf<WidgetTexts>;

/**
 * The part of one key a product may give: a word or a function whole, a group key by key, at every depth. The
 * resolver reads a custom widget's own words by it too, so a table's entry and a part of the catalog's words are
 * typed the same way in both packages.
 */
export type PartOf<T> = T extends string | ((...args: never[]) => string) ? T : { [K in keyof T]?: PartOf<T[K]> };

/** What a product gives: any part of it, at every depth (one tone of `feed.tone` alone, for one). A word left out falls through to the next table, key by key. */
export type WidgetTextsPart = { [K in keyof WidgetTexts]?: PartOf<WidgetTexts[K]> };

/** The product's words by language tag. The keys are read as the language is, so `pt-br` and `pt-BR` are one tag. */
export type WidgetTextsByLanguage = Readonly<Record<string, WidgetTextsPart>>;

/** The served GTS file: the types and the instances (manifests, entries, dashboards) the root registers at runtime. */
export interface ServedFile {
  types: Record<string, unknown>[];
  instances: Record<string, unknown>[];
}

/** What a host answers to the dashboard request: one served file, or the file in parts, the base file first, then one part per widget bundle. */
export type ServedAnswer = ServedFile | ServedFile[];
