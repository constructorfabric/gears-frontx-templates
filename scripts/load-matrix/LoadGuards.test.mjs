import { describe, expect, it } from 'vitest';
import { LoadGuards } from './LoadGuards.mjs';

const cell = { profile: 'fast-4g', protocol: 'h2', compression: 'gzip' };

describe('LoadGuards — every guard judges head against the merge base at the noise margin', () => {
  const g = new LoadGuards({ noiseMargin: 0.15 });

  it('judgeBoot: head within the noise margin of the base passes, at the edge included', () => {
    const r = g.judgeBoot({ headMs: 2300, baseMs: 2000, ...cell });
    expect(r.pass).toBe(true);
    expect(r.allowed).toBe(2300);
    expect(r.baseMs).toBe(2000);
    expect(r.ratio).toBeCloseTo(1.15);
  });

  it('judgeBoot: head faster than the base passes', () => {
    expect(g.judgeBoot({ headMs: 1500, baseMs: 2000, ...cell }).pass).toBe(true);
  });

  it('judgeBoot fails when head exceeds the base by more than the noise margin', () => {
    const r = g.judgeBoot({ headMs: 2301, baseMs: 2000, ...cell });
    expect(r.pass).toBe(false);
    expect(r.finding).toMatch(/shell boot/);
    expect(r.finding).toMatch(/merge base 2000ms/);
    expect(r.finding).toMatch(/allowed 2300ms/);
  });

  it('judgeStartupExtensions: own guard, same margin', () => {
    expect(g.judgeStartupExtensions({ headMs: 3450, baseMs: 3000, ...cell }).pass).toBe(true);
    const r = g.judgeStartupExtensions({ headMs: 3451, baseMs: 3000, ...cell });
    expect(r.pass).toBe(false);
    expect(r.finding).toMatch(/shell \+ startup extensions/);
  });

  it('judgeSession: each session kind against its own base', () => {
    expect(g.judgeSession({ headMs: 2875, baseMs: 2500, sessionKind: 'shell+1', ...cell }).pass).toBe(true);
    const r = g.judgeSession({ headMs: 6901, baseMs: 6000, sessionKind: 'shell+5-sequential', ...cell });
    expect(r.pass).toBe(false);
    expect(r.finding).toMatch(/session shell\+5-sequential/);
  });

  it('judgeMfeLoadToMount: within and beyond the noise margin', () => {
    expect(g.judgeMfeLoadToMount({ headMs: 1150, baseMs: 1000, ...cell }).pass).toBe(true);
    const r = g.judgeMfeLoadToMount({ headMs: 1151, baseMs: 1000, ...cell });
    expect(r.pass).toBe(false);
    expect(r.finding).toMatch(/MFE load-to-mount/);
  });

  it('judgeMfeLoadToReveal: own guard, judged like load-to-mount at the same margin', () => {
    const r = g.judgeMfeLoadToReveal({ headMs: 1150, baseMs: 1000, ...cell });
    expect(r.pass).toBe(true);
    expect(r.allowed).toBe(1150);
    expect(g.judgeMfeLoadToReveal({ headMs: 1151, baseMs: 1000, ...cell }).pass).toBe(false);
    const beyond = g.judgeMfeLoadToReveal({ headMs: 1151, baseMs: 1000, ...cell });
    expect(beyond.finding).toMatch(/MFE load-to-reveal/);
    expect(beyond.finding).toMatch(/merge base 1000ms/);
  });

  it('judgeSessionReveal: own guard per session kind, same margin', () => {
    expect(
      g.judgeSessionReveal({ headMs: 2875, baseMs: 2500, sessionKind: 'shell+1', ...cell }).pass,
    ).toBe(true);
    const r = g.judgeSessionReveal({ headMs: 6901, baseMs: 6000, sessionKind: 'shell+5-sequential', ...cell });
    expect(r.pass).toBe(false);
    expect(r.finding).toMatch(/session reveal shell\+5-sequential/);
  });

  it('judgeHttp1Boot: office-LAN and Fast 4G, within and beyond the margin', () => {
    const lan = g.judgeHttp1Boot({ profile: 'office-lan', headMs: 170, baseMs: 181 });
    expect(lan.pass).toBe(true);
    expect(lan.allowed).toBe(209);
    expect(g.judgeHttp1Boot({ profile: 'fast-4g', headMs: 9187, baseMs: 9187 }).pass).toBe(true);
    const r = g.judgeHttp1Boot({ profile: 'fast-4g', headMs: 10600, baseMs: 9187 });
    expect(r.pass).toBe(false);
    expect(r.finding).toMatch(/HTTP\/1\.1 fast-4g shell boot/);
  });

  it.each([undefined, null, 0, -1, Number.NaN, '2000'])('fails closed on a base measurement that is %s', (baseMs) => {
    expect(() => g.judgeBoot({ headMs: 1, baseMs, ...cell })).toThrow(/base measurement/);
    expect(() => g.judgeHttp1Boot({ profile: 'fast-4g', headMs: 1, baseMs })).toThrow(/base measurement/);
    expect(() => g.judgeMfeLoadToMount({ headMs: 1, baseMs, ...cell })).toThrow(/fails closed/);
    expect(() => g.judgeMfeLoadToReveal({ headMs: 1, baseMs, ...cell })).toThrow(/fails closed/);
    expect(() => g.judgeSessionReveal({ headMs: 1, baseMs, sessionKind: 'shell+1', ...cell })).toThrow(/fails closed/);
  });

  it.each([undefined, null, 0, Number.NaN])('fails closed on a head measurement that is %s', (headMs) => {
    expect(() => g.judgeBoot({ headMs, baseMs: 1000, ...cell })).toThrow(/head measurement/);
    expect(() => g.judgeMfeLoadToReveal({ headMs, baseMs: 1000, ...cell })).toThrow(/head measurement/);
    expect(() => g.judgeSessionReveal({ headMs, baseMs: 1000, sessionKind: 'shell+1', ...cell })).toThrow(/head measurement/);
  });

  it('records the gate cell context in every verdict', () => {
    const r = g.judgeBoot({ headMs: 3000, baseMs: 2000, ...cell });
    expect(r.cell).toEqual({ protocol: 'h2', profile: 'fast-4g', compression: 'gzip', cacheState: 'cold' });
  });
});
