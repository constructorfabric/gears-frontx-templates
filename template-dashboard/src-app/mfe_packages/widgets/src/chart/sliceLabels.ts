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
 * about how far the rectangle the text covers reaches along its radius: the positioned rectangle is judged against
 * the ring's inner and outer radius too, with the room around the text as the slack of the per-character estimates.
 * A rectangle that stays inside the ring stays inside its slice: the chord it is judged by lies inside the slice's
 * own arc. One pure helper, so `slice_labels` judges every slice by it.
 */
export function sliceLabelPoint(text: string, cx: number, cy: number, midAngle: number, percent: number, innerRadius: number, outerRadius: number): { x: number; y: number } | null {
  if (text === '' || !(outerRadius > innerRadius) || !(outerRadius > 0)) return null;
  if (outerRadius - innerRadius < VALUE_LABEL_HEIGHT + SLICE_PAD) return null;
  const radius = innerRadius > 0 ? (innerRadius + outerRadius) / 2 : outerRadius * FULL_PIE_LABEL_RADIUS;
  // A slice wider than a half turn holds the full diameter at any radius of its middle.
  const chord = 2 * radius * Math.sin(Math.min(Math.abs(percent) * 2 * Math.PI, Math.PI) / 2);
  if (text.length * LABEL_CHAR_WIDTH + SLICE_PAD > chord) return null;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);
  // The rectangle the text covers, centred on its point: its nearest and farthest points from the centre of the pie
  // must stay inside the ring, loosened by the room around the text.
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
  return { x, y };
}
