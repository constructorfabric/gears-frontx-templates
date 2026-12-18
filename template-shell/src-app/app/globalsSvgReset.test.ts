/*
 * The shell's base reset turns replaced elements and svg into blocks at
 * specificity (0,0,1). The UI kit keeps a link's trailing icon inline with a
 * zero-specificity rule (`:where(._link > svg)`: display: inline-block,
 * vertical-align: -.125em), which loses the cascade to any shell declaration
 * that matches the same element: the reset turned that icon into a block and
 * dropped it under its link's text, in the document and in every screen's
 * shadow root the shell's sheet is adopted into. The reset therefore has to
 * keep its hands off the one svg that is a direct child of an anchor - the
 * kit's own inline treatment then reaches it, vertical-align included - while
 * every other svg keeps the block treatment. jsdom runs no cascade, so this
 * file reads the stylesheet from disk the way `themes.test.ts` reads the
 * kit's sheet; a DOM assertion could not pin a specificity relation.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const globalsCss = readFileSync(
  createRequire(import.meta.url).resolve('./globals.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the rule that block-levels the replaced elements and svg. */
const resetBlock = (css: string): string => {
  const block = css.match(
    /(?:^|})([^{}]*\bsvg\b[^{}]*)\{([^}]*display\s*:\s*block[^}]*)\}/,
  );
  if (!block) throw new Error('globals.css declares no svg block-level reset');
  return `${block[1]}{${block[2]}}`;
};

describe('the base reset and the kit link icons', () => {
  it('keeps an svg that is a direct child of an anchor out of the block-level reset', () => {
    const selectorList = resetBlock(globalsCss);

    // The svg leg of the reset excludes an anchor's own svg, at the reset's
    // own specificity (`:where` contributes none): the kit's zero-specificity
    // inline rule is then the only declaration left for that icon.
    expect(selectorList).toMatch(/svg:not\(:where\(a > svg\)\)/);
  });

  it('still block-levels every other svg and replaced element', () => {
    const selectorList = resetBlock(globalsCss);

    // The svg leg of the reset is the narrowed one and the only svg leg: a
    // bare `svg` leg here would block-level the kit's inline link icon again.
    expect(selectorList).toContain('svg:not(:where(a > svg))');
    expect(selectorList).not.toMatch(/(^|[,\s])svg\s*[,{]/);
    for (const element of ['audio', 'canvas', 'embed', 'iframe', 'img', 'object', 'video']) {
      expect(selectorList, element).toMatch(new RegExp(`\\b${element}\\b`));
    }
    expect(selectorList).toMatch(/display\s*:\s*block/);
    expect(selectorList).toMatch(/vertical-align\s*:\s*middle/);
  });
});
