/**
 * The scaling check of linear-time.mjs on functions whose growth is known: a quadratic one that runs in well under a
 * millisecond at its small size fails it, a linear one of the same speed passes.
 */
import { describe, expect, it } from 'vitest';
import { expectLinear } from './linear-time.mjs';

// Work proportional to n * n, and to n: a loop the engine cannot drop, since its sum is kept, each in a sink of its own.
let keptQuadratic = 0;
let keptLinear = 0;
const quadratic = (n) => { let x = 0; for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) x += i ^ j; keptQuadratic += x; };
const linear = (n) => { let x = 0; for (let i = 0; i < 64 * n; i += 1) x += i ^ (i >> 3); keptLinear += x; };

describe('the linear-time bound', () => {
  it('fails quadratic work whose small size takes well under a millisecond', () => {
    // About 0.1 to 0.2 ms at 300 and 64 times that at 2400, the shape of a row that passed 24 x small + 40 ms.
    expect(() => expectLinear(quadratic, 300, 'a quadratic loop')).toThrow(/a quadratic loop: fastest/);
    // Measured twice before it fails, each time with the large size repeated: seconds, not milliseconds.
  }, 120_000);

  it('passes linear work of the same speed', () => {
    expect(() => expectLinear(linear, 300, 'a linear loop')).not.toThrow();
    expect(keptLinear).not.toBe(0);
  });
});
