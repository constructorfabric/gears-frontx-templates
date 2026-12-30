/*
 * The room the edges of an upright category chart keep for the category labels that run past them, and the cap
 * those labels are cut to: the two size each other, so they settle together here. Pure helpers, their inputs as
 * parameters, so the chart calls them with what it has measured.
 */

import { cutToWidth, TICK_TEXT_HEIGHT } from './chrome';
import type { TextWidth } from './textWidth';

/**
 * The half of a level edge label that runs past its tick, cut to the room it is judged by.
 */
const halfLabelOf = (text: string, room: number, widthOf: TextWidth) => Math.ceil(widthOf(cutToWidth(text, room, widthOf)) / 2);

/** Where a label stands across its room, and the room's edges. */
export interface RoomAroundInputs {
  /** The label's place in pixels: the middle of its band or the point of its row. */
  at: number;
  /** The left edge of the room in pixels. */
  left: number;
  /** The right edge of the room in pixels. */
  right: number;
}

/**
 * The room of a label at its place: twice the distance from that place to the nearer edge of the room, so a label
 * cut to it never runs past either edge.
 */
export function roomAround({ at, left, right }: RoomAroundInputs): number {
  return Math.max(0, 2 * Math.min(at - left, right - at));
}

export interface EdgeCapInputs {
  /** The x text of each row of the chart data, in row order: the labels the edges keep room for. */
  xTexts: string[];
  /** Whether a horizontal chart draws it: its categories stand beside the plot, and its edges keep no room. */
  horizontal: boolean;
  /** Without bars the first and the last category tick stand on the plot's edges, and their labels run past them. */
  edgeTicks: boolean;
  /** Level labels: not turned, on an upright chart. */
  level: boolean;
  /** The plot's width with no edge margins kept. */
  levelPlotWidth: number;
  /** The room along the axis one category label needs at the tick angle. */
  needed: number;
  /** The room a turned label is cut to: a third of the chart's height along its own line, in pixels. */
  turnedRoom: number;
  /** The tick angle, and the width of the first label in pixels, which the turned overhang is judged by. */
  angle: 0 | -45 | -90;
  firstLabelWidth: number;
  /** The sine of the tick angle, for the room a turned last label runs past the plot. */
  sine: number;
  /** Whether a secondary value axis stands at the right edge, which takes the room kept there first. */
  secondary: boolean;
  secondaryWidth: number;
  /** The left margin a first label that runs `run` px past the axis keeps, over the axis and half of the first band. */
  leftMarginOf: (run: number) => number;
  /** The margin a turned first label keeps, judged at its angle. */
  overhangOf: (angle: 0 | -45 | -90, firstLabelWidth: number) => number;
  /** The width of a label in pixels in the font the tick text is drawn in. */
  widthOf: TextWidth;
}

/**
 * The cap the level labels are cut to and the room the edges keep for them, settled together: the room narrows
 * the plot, which can raise the step and with it the cap, and a label wider than the room kept for it runs past
 * the chart. The cap is raised until the room made for it keeps it, over at most four passes, and the labels are
 * cut to the settled cap, so a drawn edge label is never wider than the room its edge keeps.
 */
export function edgeCapOf({
  xTexts,
  horizontal,
  edgeTicks,
  level,
  levelPlotWidth,
  needed,
  turnedRoom,
  angle,
  firstLabelWidth,
  sine,
  secondary,
  secondaryWidth,
  leftMarginOf,
  overhangOf,
  widthOf,
}: EdgeCapInputs): { room: number; left: number; right: number } {
  const count = xTexts.length;
  // The room one category slot holds with no edge margins kept: the margins only narrow the plot, and a narrower
  // plot never draws a longer label, so the room kept at an edge is never short.
  const edgeSlot = count > 0 ? levelPlotWidth / count : 0;
  const edgeStep = edgeSlot > 0 ? Math.max(1, Math.ceil(needed / edgeSlot)) : 1;
  let room = level ? Math.max(0, edgeStep * edgeSlot - 8) : turnedRoom;
  // The room the edges keep, judged for labels cut to `room`: the left overhang for the first label, the right one
  // for the last label the drawn step names.
  const reservedOf = (cut: number) => {
    const left = horizontal ? 0 : edgeTicks && level ? leftMarginOf(halfLabelOf(xTexts[0] ?? '', cut, widthOf)) : overhangOf(angle, firstLabelWidth);
    // The step the axis names its ticks by, judged before the room at the right edge is known. That room is kept for
    // the last label only when the axis draws it, and the drawn step is read off the plot the room leaves, so the two
    // depend on each other; judged without the room, the step never runs behind the drawn one: keeping the room
    // narrows the plot and can only raise the step, and without the room the two are the same step.
    const openSlot = !horizontal && count > 0 ? (levelPlotWidth - left) / count : 0;
    const openStep = openSlot > 0 ? Math.max(1, Math.ceil(needed / openSlot)) : 1;
    // The axis names every edgeStep-th or openStep-th category from the first, so the last edge label is drawn when
    // the last row is one of them, whatever step the axis ends up drawing by.
    const lastLabelled = edgeTicks && count > 0 && ((count - 1) % edgeStep === 0 || (count - 1) % openStep === 0);
    const right = !lastLabelled
      ? 0
      : Math.max(0, (level ? halfLabelOf(xTexts[count - 1] ?? '', cut, widthOf) : Math.ceil(TICK_TEXT_HEIGHT * sine)) - (secondary ? secondaryWidth : 8));
    return { left, right };
  };
  let reserved = reservedOf(room);
  for (let pass = 0; pass < 4; pass += 1) {
    const slot = count > 0 ? (levelPlotWidth - reserved.left - reserved.right) / count : 0;
    const step = slot > 0 ? Math.max(1, Math.ceil(needed / slot)) : 1;
    const next = level ? Math.max(0, step * slot - 8) : turnedRoom;
    if (next === room) return { room, ...reserved };
    room = next;
    reserved = reservedOf(room);
  }
  return { room, ...reserved };
}
