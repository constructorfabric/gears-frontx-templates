/*
 * The medium modal's height contract is a pure CSS grid statement, and jsdom
 * runs no layout and no cascade, so no DOM assertion can pin it: the file
 * reads the CSS module from disk, the way `screenSlotPadding.test.ts` does
 * for the slot padding (Vitest hands CSS imports back empty, which would let
 * every check below pass on nothing).
 *
 * The defect this pins: `.modalMedium` is a grid whose single row is sized by
 * its content, so `.modalPanelMedium`'s `max-height: 100%` resolved against an
 * indefinite row and did nothing - a modal with content taller than the
 * window ran below it, and nothing scrolled. The row must be definite
 * (`minmax(0, 1fr)`: the layer's inner height, centring preserved by
 * `place-items`), and the panel must be allowed to shrink into it
 * (`min-height: 0`), so the panel stops at the layer's inner height and the
 * slot inside it is the part that scrolls (`min-height: 0`, `overflow: auto`).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const moduleCss = readFileSync(
  createRequire(import.meta.url).resolve('./MfeScreenContainer.module.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const blockBody = (css: string, selector: string): string => {
  const block = css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  if (!block) throw new Error(`MfeScreenContainer.module.css declares no ${selector} block`);
  return block[1];
};

describe('the medium modal height contract', () => {
  it('sizes the layer grid row definitely, so the panel can stop at the inner height', () => {
    const body = blockBody(moduleCss, '.modalMedium');

    expect(body).toMatch(/grid-template-rows\s*:\s*minmax\(0,\s*1fr\)/);
    // Centring moves to the grid alignment: the row fills the layer's inner
    // height and the panel is centred inside it.
    expect(body).toMatch(/place-items\s*:\s*center/);
  });

  it('lets the panel shrink into that row instead of growing past it', () => {
    const body = blockBody(moduleCss, '.modalPanelMedium');

    expect(body).toMatch(/max-height\s*:\s*100%/);
    expect(body).toMatch(/min-height\s*:\s*0/);
  });

  it('keeps the scrolling in the slot inside the panel', () => {
    const body = blockBody(moduleCss, '.modalSlot');

    expect(body).toMatch(/min-height\s*:\s*0/);
    expect(body).toMatch(/overflow\s*:\s*auto/);
  });
});
