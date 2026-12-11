import { describe, expect, it } from 'vitest';

import { sliceLabelPoint } from './sliceLabels';

describe('sliceLabelPoint', () => {
  it('places a label that fits at the middle of a full pie slice, on the slice mid angle', () => {
    const point = sliceLabelPoint('25%', 100, 100, 45, 0.25, 0, 80);
    expect(point?.x).toBeCloseTo(100 + 48 * Math.cos((-45 * Math.PI) / 180), 6);
    expect(point?.y).toBeCloseTo(100 + 48 * Math.sin((-45 * Math.PI) / 180), 6);
  });

  it('places the label at the middle of a donut ring', () => {
    const point = sliceLabelPoint('25%', 100, 100, 45, 0.25, 40, 80);
    expect(point?.x).toBeCloseTo(100 + 60 * Math.cos((-45 * Math.PI) / 180), 6);
    expect(point?.y).toBeCloseTo(100 + 60 * Math.sin((-45 * Math.PI) / 180), 6);
  });

  it('refuses a text wider than the chord of its slice at that radius', () => {
    // A ninety degree slice of a pie of radius 80 is about 68 px wide at the label radius: the text fits.
    expect(sliceLabelPoint('25%', 100, 100, 45, 0.25, 0, 80)).not.toBeNull();
    // A one percent slice is about 3 px wide there: the text does not.
    expect(sliceLabelPoint('25%', 100, 100, 45, 0.01, 0, 80)).toBeNull();
    // A slice wider than a half turn is judged at its widest, the full diameter.
    expect(sliceLabelPoint('60%', 100, 100, 0, 0.6, 0, 80)).not.toBeNull();
  });

  it('refuses a text taller than the ring of a donut', () => {
    expect(sliceLabelPoint('25%', 100, 100, 45, 0.25, 70, 80)).toBeNull();
    expect(sliceLabelPoint('25%', 100, 100, 45, 0.25, 60, 80)).not.toBeNull();
  });

  it('refuses an empty text and a slice with no room at all', () => {
    expect(sliceLabelPoint('', 100, 100, 45, 0.5, 0, 80)).toBeNull();
    expect(sliceLabelPoint('25%', 100, 100, 45, 0, 0, 80)).toBeNull();
    expect(sliceLabelPoint('25%', 100, 100, 45, 0.5, 80, 80)).toBeNull();
  });
});
