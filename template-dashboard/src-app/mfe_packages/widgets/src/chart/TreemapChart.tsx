import type { CSSProperties, KeyboardEvent } from 'react';
import { useState } from 'react';
import { Text, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@gears-frontx/ui-kit';
import type { RenderWidgetPayload } from '@gears-frontx/frontx-dashboard-root/contract';

import { formatValue, nonFiniteProblemOf, percentInRange, textOf } from '../format';
import { accessibleNameOf, DEFAULT_WIDGET_TEXTS, ValuesText, WidgetCannotBeShown, WidgetEmpty, type WidgetTexts } from '../states';
import type { TreemapData, TreemapRender } from '../types';
import { ChartShell } from './ChartShell';
import type { ValuesTable } from './DataView';
import { seriesColor } from './palette';
import { isLaidOut, useElementSize } from './size';
import { estimateWidth } from '../textFit';
import styles from '../widgets.module.css';

/*
 * The `treemap_chart` widget: squarified tiles of its measured box, drawn with no chart library, like the funnel
 * and the heatmap. Recharts' treemap draws SVG text and takes no rule a tile's text follows (a label cut to its
 * tile, a group header over nested tiles, kit tokens on every colour), so the layout of Bruls,
 * Huizing and van Wijk is laid out here over plain HTML instead, and this bundle carries no chart library.
 */

/** One laid-out rectangle: where a tile stands in its box and how large it is, in px. */
interface TileBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

// The font size the width estimate (`estimateWidth`) counts with: the label, the value and the share are all 12 px,
// as the funnel judges its row.
const TEXT_PX = 12;
// One text line's height, and the gap between a tile's label line and its value line (`--treemap-gap`, which the box
// sets for `.treemapText`).
const LINE = 16;
const LINE_GAP = 2;
// The room a tile keeps around its text and a group header beside its name (`--treemap-pad`, which the box sets for
// `.treemapText` and `.treemapGroupHead`): the tile itself keeps exactly its slot, so a tile too small for any text
// draws at its slot's size.
const PAD = 8;
// A group's header band is one text line plus its gap, and it takes that room only while its group's tiles keep
// at least the least tile height (8 px, the funnel bar's floor) under it.
const HEADER = LINE + LINE_GAP;
const LEAST_TILE = 8;
// A label too long for its tile is cut with an ellipsis: it shows while its tile fits its first three characters and
// the ellipsis, or the whole label when it is that short.
const LEAST_LABEL_CHARS = 4;
const widthOf = (text: string) => estimateWidth(text, TEXT_PX);
// The text room the fit above counts with, handed to the styles, so the two cannot drift apart.
const TEXT_ROOM = { '--treemap-pad': `${PAD}px`, '--treemap-gap': `${LINE_GAP}px` } as CSSProperties;
// What a group header writes between the group name and its total, and what the fit of the total counts.
const GROUP_SEPARATOR = ', ';

/**
 * The squarified layout of Bruls, Huizing and van Wijk: the values laid out largest first, each a rectangle of the
 * box's area its value has over their total, a row of rectangles across the shorter side of the room that is left
 * filled greedily while the worst aspect ratio of the row improves. The rows are laid out over a copy of the values
 * sorted by size, largest first, equal values keeping their delivered order, and each box is handed back to the
 * position of the value it was laid out for, so the delivered order of the tiles does not move. The values are
 * scaled over their largest first, so a total beyond the largest number (two 1.5e308 items) divides by finite
 * numbers only. A box without room, or no value, lays every tile out at 0 by 0 at the box's corner, and so does a
 * value whose area scales to 0 (a positive value too small beside the largest, 5e-324 beside 1e308), never a NaN
 * one, and so does a value left with no room by the rows before it.
 */
function squarified(values: number[], box: TileBox): TileBox[] {
  const empty = () => ({ x: box.x, y: box.y, width: 0, height: 0 });
  if (values.length === 0 || !(box.width > 0) || !(box.height > 0)) return values.map(empty);
  // The layout assumes the values descending: the copy sorted so is what is laid out, and the boxes go back to the
  // positions of the values they were laid out for.
  const order = values.map((value, at) => ({ value, at })).sort((one, other) => other.value - one.value);
  const most = order[0].value;
  if (!(most > 0)) return values.map(empty);
  const unitTotal = order.reduce((sum, { value }) => sum + value / most, 0);
  const scaled = order.map(({ value }) => ((value / most) / unitTotal) * box.width * box.height);
  const tiles: TileBox[] = values.map(empty);
  // Only the areas above 0 are laid out: a 0 would make a row's worst aspect ratio infinite and its tile NaN wide.
  const laid = scaled.flatMap((area, at) => (area > 0 ? [at] : []));
  const rest = { ...box };
  let index = 0;
  // The room left after a row can round to 0 or a hair below while items remain (1e-20 beside 1): those items keep
  // the 0 by 0 tile they start with, never an infinite or negative one.
  while (index < laid.length && rest.width > 0 && rest.height > 0) {
    // A row lies along the shorter side of the room that is left: side by side in a strip across the top of a
    // taller (or square) room, stacked in a strip against the left of a wider one.
    const horizontal = rest.width <= rest.height;
    const along = horizontal ? rest.width : rest.height;
    const worstOf = (row: number[]) => {
      const sum = row.reduce((total, value) => total + value, 0);
      const largest = Math.max(...row);
      const smallest = Math.min(...row);
      return Math.max((along * along * largest) / (sum * sum), (sum * sum) / (along * along * smallest));
    };
    const row = [scaled[laid[index]]];
    let best = worstOf(row);
    let next = index + 1;
    while (next < laid.length) {
      const worst = worstOf([...row, scaled[laid[next]]]);
      if (worst > best) break;
      row.push(scaled[laid[next]]);
      best = worst;
      next += 1;
    }
    const thickness = row.reduce((total, value) => total + value, 0) / along;
    let offset = horizontal ? rest.x : rest.y;
    for (const area of row) {
      const extent = area / thickness;
      tiles[order[laid[index]].at] = horizontal ? { x: offset, y: rest.y, width: extent, height: thickness } : { x: rest.x, y: offset, width: thickness, height: extent };
      offset += extent;
      index += 1;
    }
    if (horizontal) {
      rest.y += thickness;
      rest.height -= thickness;
    } else {
      rest.x += thickness;
      rest.width -= thickness;
    }
  }
  return tiles;
}

// Two move costs this close are one cost: the tile edges are sums of fractions.
const TIE = 1e-6;

/**
 * The tile a key moves the roving index to, from the tile it holds. Left and Right step to the previous and the next
 * tile of the roving set, the order the tiles are drawn and read in (delivered order, or group by group), and hold
 * at its first and last tile. Up and Down move to the nearest tile whose centre lies above or below the focused
 * tile's centre by more than rounding (a tile beside it in the same row lies neither), judged by how far the move
 * runs along the vertical axis plus how far it runs across it, so a tile beside the focused one wins over one far
 * past it; of two tiles as near, the one less far across wins, then the one less far along. Home and End take the
 * first and the last tile.
 *
 * Left and Right do not move spatially, because a nearest-tile rule cannot promise that every tile is reached: in a
 * squarified layout a tile can be the nearest one in no direction from any other tile, without a tie (the
 * values 2, 1, 3, 3, 6, 2 in a 419 by 414 box leave the fifth tile so). Stepping through the roving set reaches
 * every tile from every tile by construction, in the same order a screen reader reads them, while Up and Down keep
 * the spatial move where the layout has rows above and below. The tile is held when no tile lies in the direction.
 */
export function tileTowards(boxes: TileBox[], from: number, key: string): number {
  if (boxes.length === 0) return from;
  if (key === 'Home') return 0;
  if (key === 'End') return boxes.length - 1;
  if (key === 'ArrowLeft') return Math.max(0, from - 1);
  if (key === 'ArrowRight') return Math.min(boxes.length - 1, from + 1);
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return from;
  const forward = key === 'ArrowDown';
  const here = boxes[Math.min(from, boxes.length - 1)];
  const centreX = here.x + here.width / 2;
  const centreY = here.y + here.height / 2;
  let best = from;
  let bestCost = Infinity;
  let bestAside = Infinity;
  let bestAlong = Infinity;
  boxes.forEach((box, at) => {
    if (at === from) return;
    const run = box.y + box.height / 2 - centreY;
    // A tile beside the focused one in the same row has the same centre height up to rounding: not above or below.
    if (forward ? run <= TIE : run >= -TIE) return;
    const along = Math.abs(run);
    const aside = Math.abs(box.x + box.width / 2 - centreX);
    const cost = along + aside;
    const better =
      Math.abs(cost - bestCost) >= TIE ? cost < bestCost : Math.abs(aside - bestAside) >= TIE ? aside < bestAside : along < bestAlong - TIE;
    if (better) {
      bestCost = cost;
      bestAside = aside;
      bestAlong = along;
      best = at;
    }
  });
  return best;
}

/** One drawn tile: its item, its place in its box, its colour, and the delivered row it shows. */
interface Tile {
  index: number;
  label: string;
  value: number;
  box: TileBox;
  colour: string;
  /** The name of the group the tile is nested under, when the items come in groups. */
  group?: string;
  /** The total of that group as written, or null when it passes the largest number. */
  groupTotal?: string | null;
}

/** One nested group of tiles: its face in the box, its header band when the box fits it, and the tiles' total. */
interface Group {
  /** The group the items name, or null for the items without one: a group literally named "Other" stays its own. */
  key: string | null;
  name: string;
  colour: string;
  /** The tiles' raw sum, which may pass the largest number (two 1.5e308 items): it is written only while finite. */
  total: number;
  /** The tiles' sum in units of the largest value: the group's area and share, finite whatever the raw sum. */
  units: number;
  face: TileBox;
  head: TileBox | null;
  /** The tiles' sum as written, or null when it passes the largest number. */
  totalText: string | null;
  /** Whether the header writes the total (and with show_share the share) after the name. */
  withTotal: boolean;
  tiles: Tile[];
}

/**
 * The `treemap_chart` widget: one tile per item with a positive value, in delivered order, each as large as its
 * value over the total, squarified into the cell. When any item names a group, the tiles are nested one level by
 * group in first-seen order, a null group under the "Other" of the texts, every tile in its group's colour and
 * without groups in its own; a group names itself over its tiles while its box fits the name. A tile shows its
 * label and, by `value_labels` with the share of `show_share`, its value, where they fit its tile, and it names
 * both in its tooltip whatever it shows. With drill_down a tile is a button that opens the data view with its row
 * picked.
 */
export function TreemapChart({
  payload,
  locale = 'en',
  texts = DEFAULT_WIDGET_TEXTS,
  label: labelProp,
  container,
  pickMark,
}: {
  payload: RenderWidgetPayload<TreemapRender, TreemapData>;
  locale?: string;
  texts?: WidgetTexts;
  label?: string;
  container?: HTMLElement | ShadowRoot | null;
  /** The host's pick function, when the widget's context carries one (`drill_down: "host"`). */
  pickMark?: (pick: { row: number; series?: number; values: unknown[] }) => void;
}) {
  const { render, data, value_format } = payload;
  const label = accessibleNameOf(labelProp, payload.title, texts.chart);
  // The cell the tiles fill, as it is laid out: no tiles into a box taken out of the page, which measures 0 by 0.
  const [measure, size] = useElementSize();
  // The tiles share the box's own measure, which leaves out the data view button of a chart with drill-down.
  const [measureBox, box] = useElementSize<HTMLDivElement>();
  // The tile the roving tabindex holds: the treemap is one Tab stop, and the arrows move the hold from tile to
  // tile, so a treemap of up to 60 tiles does not lengthen the dashboard's tab order. The hold names the tile by its
  // `index`, its item's place in `items`, so the Tab stop follows that place through new data. The index is also the
  // key of the tile's element within its group, so the element, and the focus on it, stays only while the item at that
  // place is drawn in the same group, if any. `at`, the position the tile last had in the set of tiles with room,
  // stands in while no tile of the set has that index.
  const [hold, setHold] = useState<{ index: number | null; at: number }>({ index: null, at: 0 });
  if (!data) return <WidgetCannotBeShown texts={texts} problem="treemap_chart: no data" />;
  const nonFinite = nonFiniteProblemOf('treemap_chart', payload);
  if (nonFinite) return <WidgetCannotBeShown texts={texts} problem={nonFinite} />;

  const { items } = data;
  const valueOf = (value: number | null) => formatValue(value, value_format, locale);
  // The items below 0 draw no tile, as a 0 and a null do not, and the widget notes them under the treemap.
  const belowZero = items.filter((item) => item.value !== null && item.value < 0).length;
  const countText = formatValue(belowZero, undefined, locale);
  // A host whose texts object predates the note callbacks has neither, so the default object's own English note stands in.
  const noteText =
    belowZero === 0
      ? null
      : belowZero === 1
        ? (texts.treemap.belowZeroOne ?? DEFAULT_WIDGET_TEXTS.treemap.belowZeroOne)(countText)
        : (texts.treemap.belowZeroMany ?? DEFAULT_WIDGET_TEXTS.treemap.belowZeroMany)(countText);
  const note = noteText !== null ? (
    <Text typography="meta" tone="muted" render={<p />}>
      {noteText}
    </Text>
  ) : null;
  // The shares and the areas go over the largest value, so a total beyond the largest number (two 1.5e308 items)
  // divides by finite numbers only. Both go over the items above 0 only: a negative item draws no tile and holds no
  // share of the box.
  const most = items.reduce((largest, item) => Math.max(largest, item.value ?? 0), 0);
  // No item above 0: the treemap itself keeps its empty visual state, while the data view and the text alternative
  // keep the delivered values with their signs, as every delivered value stays in them.
  const noPositive = !(most > 0);
  const unitTotal = items.reduce((sum, item) => ((item.value ?? 0) > 0 ? sum + (item.value as number) / most : sum), 0);
  // A share stands on a positive total; with none, no item holds a share of one (the share of an item above 0 is the
  // only share worked out, and there is no such item then), so the guard keeps the division off that path.
  const shareOf = (value: number) => (unitTotal > 0 ? value / most / unitTotal : 0);
  const percentOf = (share: number | null) => formatValue(share, { value_type: 'percent' }, locale);
  const shareTextOf = (value: number) => percentOf(shareOf(value));
  // A tile is drawn for a value whose share of the box stays above 0 once scaled: a positive value too small beside
  // the largest (5e-324 beside 1e308) draws no tile, like a 0, and stays in the data view.
  const drawn = (value: number | null): value is number => value !== null && value / most > 0;

  const showShare = render.show_share === true;
  const valueLabels = render.value_labels ?? 'auto';
  // A group writes its raw sum while it is finite, and with show_share its share, which its units give.
  const groupShareOf = (group: { units: number }) => percentOf(group.units / unitTotal);
  const grouped = items.some((item) => item.group !== null);
  const whole: TileBox = { x: 0, y: 0, width: box.width, height: box.height };

  // The tiles, laid out in the measured box: flat by item, or one level deep by group. A value of 0 or null draws
  // no tile and stays in the data view; a group with none left draws nothing either.
  const flat: Tile[] = [];
  const groups: Group[] = [];
  if (grouped) {
    const nested: Pick<Group, 'key' | 'name' | 'colour' | 'total' | 'units' | 'tiles'>[] = [];
    for (const [index, item] of items.entries()) {
      const { value } = item;
      if (!drawn(value)) continue;
      const name = item.group ?? texts.treemap.other;
      let group = nested.find((candidate) => candidate.key === item.group);
      if (!group) {
        group = { key: item.group, name, colour: seriesColor(nested.length), total: 0, units: 0, tiles: [] };
        nested.push(group);
      }
      group.total += value;
      group.units += value / most;
      group.tiles.push({ index, label: item.label, value, box: { x: 0, y: 0, width: 0, height: 0 }, colour: group.colour, group: name });
    }
    const faces = squarified(
      nested.map((group) => group.units),
      whole,
    );
    for (const [position, group] of nested.entries()) {
      const face = faces[position];
      // The header band takes its room only while the tiles keep the least tile under it, and the name fits; it
      // writes the group's total (and share) after the name while they fit too.
      const head = face.height >= HEADER + LEAST_TILE && widthOf(group.name) + 2 * PAD <= face.width ? { x: face.x, y: face.y, width: face.width, height: HEADER } : null;
      const totalText = Number.isFinite(group.total) ? valueOf(group.total) : null;
      const headText = [totalText, ...(showShare ? [groupShareOf(group)] : [])].filter((part) => part !== null).join(' ');
      const withTotal = head !== null && headText !== '' && widthOf(`${group.name}${GROUP_SEPARATOR}${headText}`) + 2 * PAD <= face.width;
      const area = head ? { x: face.x, y: face.y + HEADER, width: face.width, height: face.height - HEADER } : face;
      const boxes = squarified(
        group.tiles.map((tile) => tile.value),
        area,
      );
      for (const [at, tile] of group.tiles.entries()) Object.assign(tile, { box: boxes[at], groupTotal: totalText });
      groups.push({ ...group, face, head, totalText, withTotal });
    }
  } else {
    const positive = items.flatMap((item, index) => (drawn(item.value) ? [{ index, label: item.label, value: item.value }] : []));
    const boxes = squarified(
      positive.map(({ value }) => value),
      whole,
    );
    for (const [position, { index, label: itemLabel, value }] of positive.entries()) {
      flat.push({ index, label: itemLabel, value, box: boxes[position], colour: seriesColor(position) });
    }
  }

  // The name of a tile, in its tooltip and to assistive technology: its label, its value, its group and its share,
  // whatever the tile shows of them.
  const nameOf = (tile: Tile) =>
    [`${tile.label}: ${valueOf(tile.value)}`, ...(tile.group ? [tile.group] : []), ...(showShare ? [`${shareTextOf(tile.value)} ${texts.treemap.ofTotal}`] : [])].join(', ');
  const valueTextOf = (tile: Tile) => (showShare ? `${valueOf(tile.value)} ${shareTextOf(tile.value)}` : valueOf(tile.value));

  // The text a tile shows (`auto`): the label, cut where the tile is narrower than it, and the value under it where the
  // tile fits the value; `always` writes both whatever the tile fits (the tile clips), `never` writes neither.
  const textOfTile = (tile: Tile) => {
    if (valueLabels === 'never') return { label: null as string | null, value: null as string | null };
    if (valueLabels === 'always') return { label: tile.label, value: valueTextOf(tile) };
    const leastLabel = widthOf(tile.label.slice(0, LEAST_LABEL_CHARS));
    if (!(leastLabel + 2 * PAD <= tile.box.width) || tile.box.height < LINE + 2 * PAD) return { label: null, value: null };
    const valueText = valueTextOf(tile);
    const valueFits = widthOf(valueText) + 2 * PAD <= tile.box.width && tile.box.height >= 2 * LINE + LINE_GAP + 2 * PAD;
    return { label: tile.label, value: valueFits ? valueText : null };
  };

  // The text alternative and the data view: label, group (with groups), value, and with show_share the share.
  const columns = [texts.columns.label, ...(grouped ? [texts.treemap.group] : []), texts.columns.value, ...(showShare ? [texts.treemap.share] : [])];
  const table: ValuesTable = {
    columns,
    rows: items.map((item) => {
      // A value at or below 0 draws no tile and holds no share of the sum of the values above 0, so its share cell is
      // empty, as the pie writes no share on a slice at or below 0; the share is worked out only when the column shows.
      const share = showShare && item.value !== null && item.value > 0 ? shareOf(item.value) : null;
      return [item.label, ...(grouped ? [item.group] : []), item.value, ...(showShare ? [share] : [])];
    }),
  };
  const valueColumn = grouped ? 2 : 1;
  const shareColumn = showShare ? valueColumn + 1 : -1;
  const format = (value: string | number | null, column: number) => {
    const number = typeof value === 'number' ? value : null;
    if (column === valueColumn) return valueOf(number);
    if (column === shareColumn) return percentOf(number);
    return textOf(value, undefined, locale);
  };

  const place = (tileBox: TileBox) => ({ left: tileBox.x, top: tileBox.y, width: tileBox.width, height: tileBox.height }) as CSSProperties;
  // Nothing is drawn into a box without room (a group the rows before it left none, or an item those rows left none
  // for): no tile, no group face and no group header.
  const hasRoom = (tileBox: TileBox) => tileBox.width > 0 && tileBox.height > 0;
  // The name of a group, in its header's title and to assistive technology: its name, its total and its share.
  const groupNameOf = (group: Group) =>
    [group.totalText === null ? group.name : `${group.name}: ${group.totalText}`, ...(showShare ? [`${groupShareOf(group)} ${texts.treemap.ofTotal}`] : [])].join(', ');

  // The tiles in the order they are drawn, which the roving set follows: flat in delivered order, or group by
  // group. Only the tiles with room are drawn, so only they are in the set; the group faces and headers stay out
  // of it, as they take no focus.
  const roving = (grouped ? groups.flatMap((group) => group.tiles) : flat).filter((tile) => hasRoom(tile.box));
  // Left and Right move the hold to the previous and the next tile of the set, Up and Down to the nearest tile
  // above and below, Home and End to the first and the last, and the focus follows the hold, which opens the
  // tile's tooltip. With Alt, Ctrl or Meta held the key is a shortcut of the browser (Alt+Left goes back) and stays with it.
  const onTileKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'Home' && key !== 'End') return;
    const at = Number((event.target as HTMLElement).getAttribute('data-tile'));
    if (!Number.isInteger(at) || at < 0 || at >= roving.length) return;
    const next = tileTowards(
      roving.map((tile) => tile.box),
      at,
      key,
    );
    if (next === at) return;
    event.preventDefault();
    setHold({ index: roving[next].index, at: next });
    event.currentTarget.querySelector<HTMLElement>(`[data-tile="${next}"]`)?.focus();
  };

  /**
   * One tile: an image named by its item and value, or with drill-down a button that picks its row. Hover and
   * keyboard focus show its tooltip, which names the group, the label and the value whatever the tile writes.
   * The tiles share one Tab stop: the held tile takes it, the others sit out of the tab order at `tabIndex` -1, and
   * a focus puts the tile in the hold. When the held tile is no longer in the set of tiles with room, the tile at the
   * position it last had in that set takes the Tab stop, or the last tile when the set is shorter.
   */
  const rovingAt = new Map(roving.map((tile, at) => [tile, at] as const));
  const heldAt = roving.findIndex((tile) => tile.index === hold.index);
  // New data can move the held tile, so its position follows it while it is in the set, also while the data view covers
  // the chart. The next pass finds the same position and sets nothing.
  if (heldAt >= 0 && heldAt !== hold.at) setHold({ index: hold.index, at: heldAt });
  const held = heldAt >= 0 ? heldAt : Math.min(hold.at, Math.max(0, roving.length - 1));
  const tileOf = (tile: Tile, onPick: ((row: number) => void) | undefined) => {
    if (!hasRoom(tile.box)) return null;
    const at = rovingAt.get(tile);
    if (at === undefined) return null;
    const text = textOfTile(tile);
    const name = nameOf(tile);
    const style = { ...place(tile.box), '--tile': tile.colour } as CSSProperties;
    const tooltip = (
      <TooltipContent container={container ?? undefined} positionMethod="fixed" className={styles.treemapTooltip}>
        {tile.group ? (
          <span className={styles.treemapTooltipGroup}>
            <span data-part="group">{tile.group}</span>
            {tile.groupTotal ? (
              <>
                {GROUP_SEPARATOR}
                <span data-part="group-total" className={styles.tooltipValue}>
                  {tile.groupTotal}
                </span>
              </>
            ) : null}
          </span>
        ) : null}
        <span className={styles.tooltipRow}>
          <span data-part="label">{tile.label}</span>
          <span data-part="value" className={styles.tooltipValue}>
            {valueTextOf(tile)}
          </span>
        </span>
      </TooltipContent>
    );
    const content =
      text.label === null && text.value === null ? null : (
        <span className={styles.treemapText}>
          {text.label !== null ? (
            <Text typography="label" render={<span />} className={styles.treemapLabel}>
              {text.label}
            </Text>
          ) : null}
          {text.value !== null ? (
            <Text typography="meta" render={<span />} className={styles.treemapValue}>
              {valueOf(tile.value)}
              {showShare ? ' ' : null}
              {showShare ? <span className={styles.treemapShare}>{shareTextOf(tile.value)}</span> : null}
            </Text>
          ) : null}
        </span>
      );
    const share = percentInRange(shareOf(tile.value));
    const face = onPick ? (
      <button
        type="button"
        className={`${styles.treemapTile} ${styles.treemapButton}`}
        style={style}
        aria-label={name}
        data-share={share}
        data-tile={at}
        tabIndex={at === held ? 0 : -1}
        onFocus={() => setHold({ index: tile.index, at })}
        onClick={() => onPick(tile.index)}
      />
    ) : (
      <span
        role="img"
        tabIndex={at === held ? 0 : -1}
        className={styles.treemapTile}
        style={style}
        aria-label={name}
        data-share={share}
        data-tile={at}
        onFocus={() => setHold({ index: tile.index, at })}
      />
    );
    return (
      <Tooltip key={tile.index}>
        <TooltipTrigger render={face}>{content}</TooltipTrigger>
        {tooltip}
      </Tooltip>
    );
  };

  return (
    <div ref={measure} className={styles.fill} role="figure" aria-label={label}>
      <ChartShell
        drillDown={render.drill_down ?? false}
        laidOut={isLaidOut(size)}
        table={table}
        label={texts.dataOf(label)}
        texts={texts}
        format={format}
        locale={locale}
        container={container}
        pickMark={pickMark}
        draw={(onPick) =>
          noPositive ? (
            // The empty visual state of a treemap with no tile, inside the shell the data view switches away from.
            <WidgetEmpty texts={texts} text={payload.empty_text} />
          ) : (
            <div ref={measureBox} className={styles.treemapBox} style={TEXT_ROOM} onKeyDown={onTileKeyDown}>
              {/* The provider opens a tile's tooltip at once, as a chart tooltip opens. */}
              <TooltipProvider>
              {grouped
              ? groups.map((group) => (
                  // Each group holds its tiles under its name, so a screen reader names the group even where its header
                  // does not fit; the holder takes no box of its own.
                  <div key={group.key === null ? 'null' : `group:${group.key}`} role="group" aria-label={groupNameOf(group)} className={styles.treemapGroup}>
                    {hasRoom(group.face) ? <span aria-hidden="true" className={styles.treemapGroupFace} style={{ ...place(group.face), '--tile': group.colour } as CSSProperties} /> : null}
                    {group.head !== null && hasRoom(group.head) ? (
                      <Text
                        typography="label"
                        render={<span />}
                        className={styles.treemapGroupHead}
                        style={{ ...place(group.head), '--tile': group.colour } as CSSProperties}
                        title={groupNameOf(group)}
                      >
                        {/* One inline run: the header is a flex box, which drops the spaces at the edges of its text runs. */}
                        <span>
                          {group.name}
                          {group.withTotal ? (
                            <>
                              {GROUP_SEPARATOR}
                              {group.totalText !== null ? <span className={styles.treemapValue}>{group.totalText}</span> : null}
                              {showShare && group.totalText !== null ? ' ' : null}
                              {showShare ? <span className={styles.treemapShare}>{groupShareOf(group)}</span> : null}
                            </>
                          ) : null}
                        </span>
                      </Text>
                    ) : null}
                    {group.tiles.map((tile) => tileOf(tile, onPick))}
                  </div>
                ))
              : flat.map((tile) => tileOf(tile, onPick))}
              </TooltipProvider>
            </div>
          )
        }
      />
      {/* The note on the items below 0, under the treemap. */}
      {note}
      {/* A text alternative of the delivered values, in delivered order, with the note on the items below 0. */}
      <ValuesText note={noteText ?? undefined} caption={label} columns={table.columns} rows={table.rows.map((row) => row.map((value, column) => format(value, column)))} />
    </div>
  );
}
