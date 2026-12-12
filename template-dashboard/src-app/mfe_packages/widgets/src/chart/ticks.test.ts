import { describe, expect, it } from 'vitest';

import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';

import { compactTick, durationZeroTick } from './ticks';

describe('durationZeroTick', () => {
  it('writes the 0 of a duration axis as a bare 0, in every unit and compound part a format can ask', () => {
    const formats = [
      { value_type: 'duration', unit: 'h' },
      { value_type: 'duration', unit: 'min' },
      { value_type: 'duration', unit: 'ms', compound: true },
    ] as const satisfies ValueFormat[];
    for (const value_format of formats) {
      expect(durationZeroTick(0, value_format, 'en'), JSON.stringify(value_format)).toBe('0');
    }
  });

  it('leaves every other value of a duration axis, and the 0 of any other format or of none, to the number format', () => {
    expect(durationZeroTick(0.5, { value_type: 'duration', unit: 'h' }, 'en')).toBeNull();
    expect(durationZeroTick(-0, { value_type: 'duration', unit: 'h' }, 'en')).toBe('0');
    expect(durationZeroTick(0, { value_type: 'percent' }, 'en')).toBeNull();
    expect(durationZeroTick(0, undefined, 'en')).toBeNull();
  });
});

describe('compactTick', () => {
  it('writes the 0 of a duration axis bare and its other ticks with their unit, and a plain number compact with no unit word', () => {
    const tick = compactTick({ value_type: 'duration', unit: 'h' }, 'en');
    expect(tick(0)).toBe('0');
    expect(tick(20)).toBe('20 hr');
    expect(tick(2_000_000)).toBe('2M hr');
    expect(compactTick(undefined, 'en')(2024)).toBe('2K');
  });
});
