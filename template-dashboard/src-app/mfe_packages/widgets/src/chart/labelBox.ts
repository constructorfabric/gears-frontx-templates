/*
 * The box maths of the micro value labels the charts write, shared by the cartesian point labels and the pie slice
 * labels: one estimate of a label's size, and the check that keeps a label clear of the labels written before it
 * and of the plot's edge.
 */

// About the width of one micro text character, for the room a label takes, and the heights of a value label, at
// the micro text size, with the value label's offset over its point or bar end.
export const LABEL_CHAR_WIDTH = 6;
export const VALUE_LABEL_HEIGHT = 12;
// The least room between two value labels side by side, so neither touches the other.
export const VALUE_LABEL_GAP = 4;
export const VALUE_LABEL_OFFSET = 4;

/** A label box as its ends: left, right, top and bottom, in the pixels of the chart. */
export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The plot box a label is judged against, as the chart's plot area reports it. */
export interface PlotBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The box a micro label covers, without judging it: the text is estimated as its characters by LABEL_CHAR_WIDTH wide
 * and VALUE_LABEL_HEIGHT high, plus VALUE_LABEL_GAP of room, standing over its anchor on an upright chart, its foot
 * VALUE_LABEL_OFFSET over the anchor, and right of it on a horizontal one. `below` turns the box to the side a bar
 * that grows the other way writes its value label on: under its anchor on an upright chart, and left of it on a
 * horizontal one, ending VALUE_LABEL_OFFSET left of the anchor where Recharts ends the text. The shape a point label
 * and a bar value label share, so the chart seeds the labels written before its point labels with the same boxes.
 */
export function valueLabelBox(text: string, x: number, y: number, horizontal: boolean, below = false): LabelBox {
  const width = text.length * LABEL_CHAR_WIDTH + VALUE_LABEL_GAP;
  const height = VALUE_LABEL_HEIGHT + VALUE_LABEL_GAP;
  // The end label of a horizontal chart stands this far right of its point, and so does a point label. A negative
  // bar's right label is turned over by Recharts: its text ends one offset left of the bar end (text-anchor end,
  // measured in Chromium on Recharts 3.10.1), so the box ends there and reaches the text's width to the left.
  if (horizontal) {
    return below
      ? { left: x - VALUE_LABEL_OFFSET - width, right: x - VALUE_LABEL_OFFSET, top: y - height / 2, bottom: y + height / 2 }
      : { left: x + 2 * VALUE_LABEL_OFFSET, right: x + 2 * VALUE_LABEL_OFFSET + width, top: y - height / 2, bottom: y + height / 2 };
  }
  return below
    ? { left: x - width / 2, right: x + width / 2, top: y + VALUE_LABEL_OFFSET, bottom: y + VALUE_LABEL_OFFSET + height }
    : { left: x - width / 2, right: x + width / 2, top: y - VALUE_LABEL_OFFSET - height, bottom: y - VALUE_LABEL_OFFSET };
}

/**
 * The box a point label covers, or null when it does not fit: the box `valueLabelBox` builds for it. A box that
 * would cross a label already written, of any series, or an edge of the plot does not fit. One pure helper, so
 * `point_labels: auto` judges every candidate label by it, in the order the labels are written.
 */
export function pointLabelBox(text: string, x: number, y: number, horizontal: boolean, plot: PlotBox, written: LabelBox[]): LabelBox | null {
  const box = valueLabelBox(text, x, y, horizontal);
  if (box.left < plot.x || box.right > plot.x + plot.width || box.top < plot.y || box.bottom > plot.y + plot.height) return null;
  return written.some((one) => box.left < one.right && box.right > one.left && box.top < one.bottom && box.bottom > one.top) ? null : box;
}
