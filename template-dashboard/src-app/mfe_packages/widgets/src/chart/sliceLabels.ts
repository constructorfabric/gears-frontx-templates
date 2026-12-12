import { LABEL_CHAR_WIDTH, VALUE_LABEL_HEIGHT } from './labelBox';

// The room a slice label keeps around its text, and the share of a full pie's radius where a slice is judged: there
// a slice is wide enough for more text than at its edge.
const SLICE_PAD = 4;
const FULL_PIE_LABEL_RADIUS = 0.6;
const RADIAN = Math.PI / 180;

/**
 * Where a slice writes its label, or null when the slice cannot fit it: the text is estimated as its characters by
 * the value labels' width and the value labels' height, with the room around it, against the chord of its slice at
 * the middle of its ring (a full pie at its widest share of the radius, a slice wider than a half turn at the full
 * diameter) and against the ring's width. The chord is a line across the slice at one radius, so it says nothing
 * about how far the rectangle the text covers reaches along its radius or around it: the positioned rectangle is
 * judged against the ring's inner and outer radius, and its corners against the slice's start and end angles, with
 * the room around the text as the slack of the per-character estimates. One pure helper, so `slice_labels` judges
 * every slice by it.
 */
export function sliceLabelPoint(text: string, cx: number, cy: number, midAngle: number, percent: number, innerRadius: number, outerRadius: number): { x: number; y: number } | null {
  if (text === '' || !(outerRadius > innerRadius) || !(outerRadius > 0)) return null;
  if (outerRadius - innerRadius < VALUE_LABEL_HEIGHT + SLICE_PAD) return null;
  const radius = innerRadius > 0 ? (innerRadius + outerRadius) / 2 : outerRadius * FULL_PIE_LABEL_RADIUS;
  // A slice wider than a half turn holds the full diameter at any radius of its middle.
  const halfTurn = Math.min(Math.abs(percent) * 2 * Math.PI, Math.PI);
  const chord = 2 * radius * Math.sin(halfTurn / 2);
  if (text.length * LABEL_CHAR_WIDTH + SLICE_PAD > chord) return null;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);
  // The rectangle the text covers, centred on its point: its nearest and farthest points from the centre of the pie
  // must stay inside the ring, and every corner of it between the slice's start and end angles, with no slack: the
  // room around the text is already the slack of the estimates. The chart angle of a corner is read the way the
  // point above is placed, from its screen vector.
  const halfWidth = (text.length * LABEL_CHAR_WIDTH) / 2;
  const halfHeight = VALUE_LABEL_HEIGHT / 2;
  const left = x - cx - halfWidth;
  const right = x - cx + halfWidth;
  const top = y - cy - halfHeight;
  const bottom = y - cy + halfHeight;
  const nearestX = left > 0 ? left : right < 0 ? right : 0;
  const nearestY = top > 0 ? top : bottom < 0 ? bottom : 0;
  if (Math.hypot(nearestX, nearestY) < innerRadius - SLICE_PAD) return null;
  const farthest = Math.max(Math.hypot(left, top), Math.hypot(right, top), Math.hypot(left, bottom), Math.hypot(right, bottom));
  if (farthest > outerRadius + SLICE_PAD) return null;
  const halfAngle = halfTurn / 2;
  for (const [cornerX, cornerY] of [[left, top], [right, top], [left, bottom], [right, bottom]]) {
    const off = Math.atan2(-cornerY, cornerX) - midAngle * RADIAN;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > halfAngle) return null;
  }
  return { x, y };
}
