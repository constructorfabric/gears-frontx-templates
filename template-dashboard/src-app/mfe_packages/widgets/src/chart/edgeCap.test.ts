import { describe, expect, it } from 'vitest';

import { roomAround } from './edgeCap';

describe('the room around a label place', () => {
  // A label at 100, 200 or 300 px of a chart 400 px wide.
  const chart = { left: 0, right: 400 };

  it('gives a label near the left edge twice its distance to that edge', () => {
    expect(roomAround({ ...chart, at: 100 })).toBe(200);
  });

  it('gives the middle of the chart the whole chart around it', () => {
    expect(roomAround({ ...chart, at: 200 })).toBe(400);
  });

  it('gives a label near the right edge twice its distance to that edge', () => {
    expect(roomAround({ ...chart, at: 300 })).toBe(200);
  });

  it('gives no room to a place outside the chart', () => {
    expect(roomAround({ ...chart, at: 0 })).toBe(0);
    expect(roomAround({ ...chart, at: 450 })).toBe(0);
  });

  it('measures a place against the edges of an inset room', () => {
    const room = { left: 100, right: 300 };
    expect(roomAround({ ...room, at: 150 })).toBe(100);
    expect(roomAround({ ...room, at: 250 })).toBe(100);
    expect(roomAround({ ...room, at: 100 })).toBe(0);
    expect(roomAround({ ...room, at: 50 })).toBe(0);
  });
});
