import { describe, expect, it } from 'vitest';

import { LABEL_CHAR_WIDTH, VALUE_LABEL_GAP, VALUE_LABEL_HEIGHT, VALUE_LABEL_OFFSET, pointLabelBox } from './labelBox';

const PLOT = { x: 100, y: 50, width: 400, height: 200 };

describe('pointLabelBox', () => {
  it('builds the box of a label standing over its point: the text plus the gap, its foot over the point', () => {
    // Literal pixels, from the constants the subject sets (a character 6 wide, a label 12 high, a gap of 4 and an
    // offset of 4): a change of a constant is then a deliberate edit of this test, not one the test follows.
    expect(pointLabelBox('1234', 200, 150, false, PLOT, [])).toEqual({ left: 186, right: 214, top: 130, bottom: 146 });
  });

  it('builds the box of a label standing right of its point on a horizontal chart, centred on it', () => {
    // Literal pixels again: the box starts two offsets right of the point and stands centred on it.
    expect(pointLabelBox('12', 200, 150, true, PLOT, [])).toEqual({ left: 208, right: 224, top: 142, bottom: 158 });
  });

  it('refuses a box that crosses an edge of the plot', () => {
    expect(pointLabelBox('1234', PLOT.x + 10, 150, false, PLOT, [])).toBeNull();
    expect(pointLabelBox('1234', PLOT.x + PLOT.width - 10, 150, false, PLOT, [])).toBeNull();
    expect(pointLabelBox('1234', 300, PLOT.y + 12, false, PLOT, [])).toBeNull();
    expect(pointLabelBox('1234', 300, PLOT.y + PLOT.height + 5, false, PLOT, [])).toBeNull();
    expect(pointLabelBox('1234', PLOT.x - 10, 150, true, PLOT, [])).toBeNull();
    expect(pointLabelBox('1234', 300, PLOT.y + 4, true, PLOT, [])).toBeNull();
  });

  it('keeps a box that ends at an edge of the plot', () => {
    const width = '1234'.length * LABEL_CHAR_WIDTH + VALUE_LABEL_GAP;
    expect(pointLabelBox('1234', PLOT.x + width / 2, 150, false, PLOT, [])).not.toBeNull();
    expect(pointLabelBox('1234', 300, PLOT.y + PLOT.height + VALUE_LABEL_OFFSET, false, PLOT, [])).not.toBeNull();
  });

  it('refuses a box that crosses a label already written, and keeps one clear of it', () => {
    const written = pointLabelBox('1234', 200, 150, false, PLOT, [])!;
    expect(written).not.toBeNull();
    // The same spot crosses.
    expect(pointLabelBox('1234', 200, 150, false, PLOT, [written])).toBeNull();
    // A step of two characters still touches it.
    expect(pointLabelBox('1234', 200 + 2 * LABEL_CHAR_WIDTH, 150, false, PLOT, [written])).toBeNull();
    // One that runs into the written box by all but a pixel is refused too.
    expect(pointLabelBox('1', 200 + (written.right - written.left) / 2 + VALUE_LABEL_GAP - 1, 150, false, PLOT, [written])).toBeNull();
    // Past its right end, with the gap between the two texts, clear.
    expect(pointLabelBox('1', 200 + (written.right - written.left) / 2 + VALUE_LABEL_GAP + 2, 150, false, PLOT, [written])).not.toBeNull();
  });

  it('judges a label at another height against a written one, so two series at one x compare by their y', () => {
    const written = pointLabelBox('1234', 200, 150, false, PLOT, [])!;
    // A whole label height lower, the boxes touch and are kept: the gap of each is on its own side.
    expect(pointLabelBox('1234', 200, 150 + VALUE_LABEL_HEIGHT + VALUE_LABEL_GAP, false, PLOT, [written])).not.toBeNull();
    // Half a label height lower, they cross.
    expect(pointLabelBox('1234', 200, 150 + (VALUE_LABEL_HEIGHT + VALUE_LABEL_GAP) / 2, false, PLOT, [written])).toBeNull();
    // At another x and another y, clear.
    expect(pointLabelBox('1234', 320, 90, false, PLOT, [written])).not.toBeNull();
  });
});
