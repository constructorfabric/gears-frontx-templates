/**
 * calcValue, the arithmetic parser behind toPx's calc() lengths in survey-app.mjs. It replaced a Function()
 * call on the same filtered body; every expected value below is what that Function() path returned on the
 * same body, so the table is the old behaviour kept.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { expectLinear } from './linear-time.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal/scripts');
const survey = await import(pathToFileURL(path.join(scripts, 'survey-app.mjs')).href);
const { calcValue, CALC_DEPTH_CAP } = survey;

describe('calcValue', () => {
  it('runs no code: survey-app.mjs holds no Function() and no eval()', () => {
    const source = readFileSync(path.join(scripts, 'survey-app.mjs'), 'utf8');
    expect(source).not.toMatch(/\bFunction\s*\(|\beval\s*\(/);
  });

  it.each([
    // the body the existing suite feeds (calc(var(--radius) - 2px) with var() read as 0)
    ['0 - 2', -2], ['10 / 2', 5], ['1+2*3', 7], ['(1+2)*3', 9], ['12 - 4 * 2 / 8', 11], ['0.1+0.2', 0.30000000000000004], ['16*1.5', 24],
    ['-1', -1], ['+1', 1], ['- -1', 1], ['-(-1)', 1], ['+-1', -1], ['1 - -1', 2], ['1+ +2', 3], ['-0', -0], ['0 * -5', -0],
    ['2**3', 8], ['2**3**2', 512], ['(-2)**2', 4], ['2**-2', 0.25], ['(2)**-1', 0.5],
    ['0', 0], ['0.5', 0.5], ['0.', 0], ['.5', 0.5], ['5.', 5], ['(((((1)))))', 1], ['\t1\u00a0+ 2', 3],
    // comments, as the JavaScript text "(body)" read them
    ['1/*2*/+3', 4], ['1+/**/+1', 2], ['1)//', 1], ['1)+(2', 3],
  ])('%j is %d', (body, value) => {
    expect(calcValue(body)).toBe(value);
  });

  it.each([
    '1--1', '--1', '++1', '1++2', '1/**/++1', '-2**2', '+2**2', '2 ** -2 ** 2', '-(2)**2', '***', '2***2',
    '01', '08', '00', '00.5', '08.5', '1.2.3', '1..5', '.', '...1', '1. 5', '1 2', '()', '(1)(2)',
    '1//2', '1/*', '1*/', '/1/', '/1/*2', '1 / / 2', '1 +', '* 1', '1 * * 2', '(1))', '1)',
  ])('%j is null', (body) => {
    expect(calcValue(body)).toBeNull();
  });

  it('a division by zero is null, as before: the result is not finite', () => {
    for (const body of ['1/0', '-1/0', '0/0', '1/-0', '1/(2-2)']) expect(calcValue(body), body).toBeNull();
    expect(calcValue('0/-1')).toBe(-0);
  });

  it(`reads parentheses nested ${CALC_DEPTH_CAP} deep and refuses one more`, () => {
    expect(CALC_DEPTH_CAP).toBe(32);
    const nested = (d) => `${'('.repeat(d)}1+1${')'.repeat(d)}`;
    expect(calcValue(nested(CALC_DEPTH_CAP))).toBe(2);
    expect(calcValue(`1 + ${nested(CALC_DEPTH_CAP)} * 2`)).toBe(5);
    expect(calcValue(nested(CALC_DEPTH_CAP + 1))).toBeNull();
    expect(calcValue(nested(100000))).toBeNull();
  });

  it('refuses an empty body and an unclosed one', () => {
    for (const body of ['', ' ', '\t', '(', '(1', '((1)', '1+(2', '1/*', '(1/*)']) expect(calcValue(body), JSON.stringify(body)).toBeNull();
  });

  it('reads 200 KB of 1+1+... in linear time', () => {
    const sum = (n) => Array(n).fill('1').join('+');
    expect(calcValue(sum(100000))).toBe(100000);
    expectLinear((n) => calcValue(sum(n)), 12500, 'calcValue on 1+1+...');
  });
});
