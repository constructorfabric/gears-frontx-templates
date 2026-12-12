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

  it('refuses a text whose positioned rectangle leaves the ring of a donut', () => {
    // Four equal slices of 123456789: the text is 11 characters, 66 px wide, and the chord of a quarter slice at the
    // middle of a 60 to 80 px ring is about 99 px, so the chord alone accepts it. At the mid angle of 45 degrees the
    // horizontal text reaches radii of about 47 to 99 px, while the ring covers only 60 to 80 px.
    expect(sliceLabelPoint('123,456,789', 100, 100, 45, 0.25, 60, 80)).toBeNull();
    // A short label still fits a thicker ring: its rectangle stays inside the 60 to 80 px ring.
    expect(sliceLabelPoint('25%', 100, 100, 45, 0.25, 60, 80)).not.toBeNull();
    // The same long text fits a full pie of the same outer radius, whose label radius is well inside it.
    expect(sliceLabelPoint('123,456,789', 100, 100, 45, 0.25, 0, 300)).not.toBeNull();
  });

  it('refuses a text whose rectangle reaches past the start or the end angle of its slice', () => {
    // A slice of 3.4 percent spans about 12.2 degrees, half 6.1, and its chord at the label radius is about 10.2 px,
    // which the one character text and its room just fit. But a corner of the text stands about 8.0 degrees off the
    // mid angle, past the slice's own edge, while its radius stays inside the ring.
    expect(sliceLabelPoint('1', 0, 0, 35, 0.034, 0, 80)).toBeNull();
  });

  it('refuses an empty text and a slice with no room at all', () => {
    expect(sliceLabelPoint('', 100, 100, 45, 0.5, 0, 80)).toBeNull();
    expect(sliceLabelPoint('25%', 100, 100, 45, 0, 0, 80)).toBeNull();
    expect(sliceLabelPoint('25%', 100, 100, 45, 0.5, 80, 80)).toBeNull();
  });
});
