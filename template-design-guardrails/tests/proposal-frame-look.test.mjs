/**
 * The palette port, step 2, from the standalone design-choice-page skill:
 * - the survey writes only values the typed look check accepts: a length is a
 *   unit-carrying size or spacing that never goes below zero (h1-track may go
 *   below zero or read normal), a text case is uppercase or none, and a colour
 *   function is one of rgb/rgba/hsl/hsla/oklch/oklab/lab/lch/color/color-mix;
 *   everything else the survey reads becomes unresolved under dropped, with
 *   its own reason;
 * - the survey fills the frame groups from the shared app look, never from a
 *   screen band or a navigation colour;
 * - the frame and the drawing kit of templates/proposal.html and
 *   templates/draw/draw.css carry no colour literal of their own: system
 *   colour defaults, references to the base pair, and the fixed color-mix
 *   recipes;
 * - the generated frame-look block: at most one, right after the frame block,
 *   equal to what survey.json generates (frameLookPlan), by the group table,
 *   every value the computed #rrggbb the record's value resolves to, with
 *   colorScheme and frameFallback cross-checked against the record;
 * - the one colour resolver of the bundle, read through frameLookPlan: hex,
 *   named colours, rgb/rgba, hsl/hsla, oklch, oklab, lab, lch and
 *   color(srgb|srgb-linear|display-p3) to sRGB by the CSS Color 4 formulas,
 *   channels clipped, alpha below 1 to nothing.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os, { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import './replace-or-fail.mjs';
import { FILES, writeProposalApp, writeTopApp } from './proposal-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);
const surveyApp = await import(pathToFileURL(path.join(skill, 'scripts/survey-app.mjs')).href);

const temps = [];
const tempDir = (name) => {
  const dir = mkdtempSync(path.join(tmpdir(), `fx-proposal-framelook-${name}-`));
  temps.push(dir);
  return dir;
};
afterAll(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
// main refuses a symbolic link on the path outside the working folder and its parents, and the temp folder may lie
// under one (macOS /var): these checks run from the temp folder, as a shell working there would (PWD as spelled).
const home = { cwd: process.cwd(), pwd: process.env.PWD };
beforeAll(() => { process.chdir(tmpdir()); process.env.PWD = tmpdir(); });
afterAll(() => { process.chdir(home.cwd); if (home.pwd === undefined) delete process.env.PWD; else process.env.PWD = home.pwd; });

const skeleton = readFileSync(path.join(skill, 'templates/proposal.html'), 'utf8');
const APP_LOOK = '{{APP_LOOK: paste the CSS block that scripts/survey-app.mjs prints}}';
expect(skeleton.includes(APP_LOOK), 'the app-look placeholder of the skeleton').toBe(true);
/** The skeleton with its head placeholders filled minimally; the placeholder stands inside the app-look style block. */
const fillSkeleton = (appLook) => skeleton
  .replaceAll('{{PAGE_TITLE}}', 'Notes')
  .replaceAll('{{PAGE_ID}}', 'notes')
  .replaceAll('{{REVISION}}', 'r1')
  .replace('{{DATE}}', '2026-01-01')
  .replace(APP_LOOK, appLook);
/** The filled skeleton with one frame-look block (or one with extra attributes) after the frame block. */
const withBlock = (css, attrs = '') => fillSkeleton('.d-app {}')
  .replace(/(<style id="frame">[\s\S]*?<\/style>)/, `$1\n<style id="frame-look"${attrs}>\n${css}\n</style>`);
// The frame findings of a page: the frame-look findings, and the frame findings that cover the block set, so
// a page whose block is not welcome is not read as clean through a hole in the filter.
const blockFindings = (page, survey = null) => check.checkPage(page, { survey }).findings.filter((f) => /^\[(?:frame-look|frame)\] /.test(f));

// A look whose every frame-look group is complete and whose every pair reaches 4.5:1 (the ratios are read
// with the same WCAG 2.2 formula the checker uses; each is far over the minimum).
const FULL = { bg: '#ffffff', surface: '#f5f5f5', subtle: '#ededed', text: '#171717', muted: '#595959', line: '#d4d4d4', ok: '#047857', 'ok-soft': '#ecfdf5', warn: '#92400e', 'warn-soft': '#fef3c7', info: '#1d4ed8', 'info-soft': '#eff6ff', danger: '#b91c1c', 'danger-soft': '#fef2f2', accent: '#7c3aed', 'accent-text': '#ffffff' };
const FULL_CSS = ':root {\n  --bg: #ffffff; --text: #171717;\n  --raise: #f5f5f5; --raise-2: #ededed;\n  --muted: #595959; --line: #d4d4d4;\n  --ok: #047857; --ok-soft: #ecfdf5;\n  --warn: #92400e; --warn-soft: #fef3c7;\n  --info: #1d4ed8; --info-soft: #eff6ff;\n  --danger: #b91c1c; --danger-soft: #fef2f2;\n  --accent: #7c3aed; --on-accent: #ffffff;\n}';

describe('the survey writes only values the typed check accepts', () => {
  /** The survey result of a fixture app, optionally with one file edited. */
  const surveyOf = (write, edit = {}) => {
    const root = write(tempDir('app'));
    for (const [rel, change] of Object.entries(edit)) {
      const file = path.join(root, rel);
      writeFileSync(file, typeof change === 'function' ? change(readFileSync(file, 'utf8')) : change);
    }
    return surveyApp.survey(root);
  };
  /** The record findings the check reads from the survey output, written beside a filled skeleton page. */
  const recordFindings = (result) => {
    const dir = tempDir('record');
    const revision = path.join(dir, 'notes/r1');
    mkdirSync(revision, { recursive: true });
    writeFileSync(path.join(revision, 'proposal.html'), fillSkeleton('.d-app {}'));
    writeFileSync(path.join(revision, 'survey.json'), `${JSON.stringify({ ...result, project: '.' }, null, 2)}\n`);
    return check.checkTarget(revision).filter((f) => f.startsWith('survey.json: [record]'));
  };

  it('writes look values the check accepts, on both fixture apps, with nothing dropped', () => {
    for (const write of [writeProposalApp, writeTopApp]) {
      const result = surveyOf(write);
      expect(result.dropped, write.name).toEqual([]);
      expect(Object.keys(result.look).length).toBeGreaterThan(0);
      expect(recordFindings(result), write.name).toEqual([]);
    }
  });

  it('leaves a colour function the check refuses unresolved, with the survey\'s own reason', () => {
    // hwb() fits the survey's colour words no more: the typed check takes rgb, rgba, hsl, hsla, oklch, oklab, lab,
    // lch, color() and color-mix, never hwb, so the survey must never write one.
    const result = surveyOf(writeProposalApp, {
      'node_modules/@gears-frontx/ui-kit/dist/theme.css': (t) => t.replaceOrFail('--background: #f1f5f9;', '--background: hwb(210 20% 90%);'),
    });
    // Never written as a value; as one half of the base pair it stays in the look as unresolved.
    expect(result.look.bg).toBe('unresolved');
    expect(result.unresolved).toContain('look.bg');
    expect(result.dropped).toContainEqual(expect.objectContaining({ key: 'look.bg', why: 'not a colour the drawing can take' }));
  });

  it('leaves a text case the check refuses unresolved, with the survey\'s own reason', () => {
    // The typed check takes uppercase and none: lowercase and capitalize are unresolved, never written.
    const DOCS = 'src-app/mfe_packages/docs-mfe/src/screens/docs/DocsScreen.module.css';
    const result = surveyOf(writeTopApp, { [DOCS]: (t) => `${t}\n.tablehead { text-transform: lowercase; }\n` });
    expect(result.look['th-case']).toBeUndefined();
    expect(result.unresolved).toContain('look.th-case');
    expect(result.dropped).toContainEqual(expect.objectContaining({ key: 'look.th-case', why: 'not a text case the drawing can take' }));
  });

  it('leaves a length the check refuses unresolved, with the survey\'s own reason', () => {
    // A length needs its unit and never goes below zero, and "none" is no length the drawing can take
    // (draw.css reads lengths inside calc() and max()); only h1-track may go below zero or read normal.
    const KIT = 'node_modules/@gears-frontx/ui-kit/dist/theme.css';
    for (const value of ['-5px', 'none', 'normal']) {
      const result = surveyOf(writeProposalApp, { [KIT]: (t) => t.replaceOrFail('--radius: 0.625rem;', `--radius: ${value};`) });
      expect(result.look.radius, value).toBeUndefined();
      expect(result.unresolved, value).toContain('look.radius');
      expect(result.dropped, value).toContainEqual(expect.objectContaining({ key: 'look.radius', why: 'not a length the drawing can take' }));
    }
  });

  it('keeps writing the h1-track lengths the check alone allows', () => {
    // The letter spacing may read normal or go below zero, where every other length may not.
    const KIT = 'node_modules/@gears-frontx/ui-kit/dist/theme.css';
    for (const value of ['normal', '-0.02em']) {
      const result = surveyOf(writeProposalApp, { [KIT]: (t) => t.replaceOrFail('--text-heading-1-tracking: 0px;', `--text-heading-1-tracking: ${value};`) });
      expect(result.dropped, value).toEqual([]);
      expect(result.look['h1-track'], value).toBe(value);
    }
  });

  it('fills the frame groups from the shared app look, never from a screen band or a navigation colour', () => {
    // The group table reads the sixteen shared look keys alone: no nav-*, band-*, tab-active, toplink or
    // mark-color key fills the frame, so a screen band's colour and the menu's colours never reach it.
    const keys = surveyApp.FRAME_LOOK_GROUPS.flatMap((g) => g.keys);
    expect(keys.filter((k) => /^(?:nav-|band-|tab-active|toplink|mark-color)/.test(k))).toEqual([]);
    // And the background the record carries is the page's own: a band painted in its own colour stays in
    // the band keys, and the base pair still reads the page background and text.
    const HOME = 'src-app/mfe_packages/home-mfe/src/screens/home/HomeScreen.module.css';
    const result = surveyOf(writeTopApp, { [HOME]: (t) => t.replaceOrFail('.hero { background-color: var(--primary);', '.hero { background-color: #31135e;') });
    expect(result.look['band-bg']).toBe('#31135e');
    expect(result.look.bg).toBe('#ffffff');
    const plan = surveyApp.frameLookPlan(result);
    expect(plan.included).toContain('base');
    expect(plan.css).toContain('--bg: #ffffff;');
    expect(plan.css).not.toContain('#31135e');
  });
});

describe('the restored page styles', () => {
  const page = skeleton;
  // The frame and draw style blocks and draw.css are the bundle's own templates. Comments are stripped
  // before hashing; the pins moved when the frame's own light palette and the drawing kit's fixed
  // defaults were replaced by system colour fallbacks, and the status colours, the drawing kit's
  // dependents and the active nav mark began to derive from the base pair and the accent pair. The
  // pins hold the bytes; the palette test below parses the declarations themselves, so a changed hash
  // alone does not carry the "no colour of its own" rule.
  const sha256 = (text) => createHash('sha256').update(text).digest('hex');
  const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const styleBlocks = (pageText) => [...pageText.matchAll(/<style id="([\w-]+)">\n([\s\S]*?)\n<\/style>/g)]
    // The app-look block of the skeleton is the {{APP_LOOK}} placeholder, an allowed text line, not CSS.
    .filter(([_, id, css]) => !css.includes('{{'))
    .map(([_, id, css]) => [id, withoutComments(css)]);
  const blockCss = (pageText, id, label) => {
    const css = styleBlocks(pageText).find(([blockId]) => blockId === id)?.[1];
    expect(css, `${label}: no <style id="${id}"> block found`).toBeTruthy();
    return css;
  };
  // The frame pin moved when the frame took the design-choice-page skill's text: the declaration order of
  // .ans-out pre and the place of the surfaces-edge comment (329880166480..., from 0b95251cf148...). It moved again
  // when the line defaults changed: --line the 45% mix of the text into the background, --line-strong the 70% one
  // (02ddebc0cf52..., from 329880166480...). It moved again when the top bar's height became --bar-h, which the bar,
  // the sticky cue and the jump offsets read, summed on a phone from the parts the bar's rules read, the mark's
  // height included (4474d96edf5c..., from 02ddebc0cf52...). It moved again when the room between the bar and a
  // jumped-to target became --jump-gap, which every jump offset and the page script's position cue read
  // (616fbbd898af..., from 4474d96edf5c...). It moved again when the title took the rest of the mark's row on a phone,
  // so a long title ends in an ellipsis instead of wrapping to a row of its own (3b27a14b26ae..., from 616fbbd898af...).
  const FRAME_PIN = '3b27a14b26ae1044ebd6bfab99e6c600e905c1ac50e3b61722f5951f6de94796';
  // The draw pin moved when --d-surface took var(--d-bg) as its default (62c508c175c0..., from 67ff31bb2921...).
  // It moved again when the base pair came whole from the look or whole from the defaults (dfbf07a5efbc..., from 62c508c175c0...).
  // It moved again when the drawing kit took the icon rail of a side menu that keeps a collapsed width on a phone
  // (2f996d30222d..., from dfbf07a5efbc...), again when the phone link row took the overflow fade the frame
  // script marks (bef5f678afd2..., from 2f996d30222d...), and again when the phone header took the shrink rule
  // that holds it to the window, so the row overflows itself and scrolls (7ca0b6ef2b45..., from bef5f678afd2...).
  // It moved again when the rail phone window took its own main width, so a band bleeds inside the content
  // column instead of over the rail (b42a8d462e63..., from 7ca0b6ef2b45...).
  // It moved again when the rail phone window took its own main width (from the pin above).
  const DRAW_CSS_PIN = 'b3356ac435849f9af4aff16a5875eee985f3df4094be03e29a0698980682c55d';

  it('keeps the skeleton\'s frame and draw style blocks and draw.css at their pinned rules (comments aside)', () => {
    // Fail loudly if the regex or the '{{' filter above matched nothing or the wrong blocks,
    // so the pins below cannot pass vacuously.
    expect(styleBlocks(page).map(([id]) => id)).toEqual(['frame', 'draw']);
    expect(sha256(blockCss(page, 'frame', 'the skeleton')), 'the skeleton\'s frame block').toBe(FRAME_PIN);
    expect(sha256(blockCss(page, 'draw', 'the skeleton')), 'the skeleton\'s draw block').toBe(DRAW_CSS_PIN);
    expect(sha256(withoutComments(readFileSync(path.join(skill, 'templates/draw/draw.css'), 'utf8')).trimEnd()), 'templates/draw/draw.css').toBe(DRAW_CSS_PIN);
  });

  // The frame and the drawing kit carry no colour of their own: every colour-bearing
  // declaration resolves to a frame or --d-* variable, a system colour, currentColor,
  // transparent, or one of the fixed color-mix(in srgb, var(--...) N%, ...) recipes (the
  // window shadow and the dialog backdrop mix with transparent; the kept line and the
  // drawing kit's quiet fill and line mix one variable into another). Stripping those
  // allowed forms from every declaration must leave nothing that names a colour: no hex,
  // no rgb(), hsl() or other colour function, no named colour. GrayText is held to disabled
  // controls only; the frame has none, so it must not appear there at all.
  const SYSTEM_COLOURS = ['Canvas', 'CanvasText', 'Highlight', 'HighlightText', 'ButtonFace', 'ButtonText', 'LinkText'];
  const NAMED_COLOURS = ['aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque', 'black', 'blanchedalmond', 'blue', 'blueviolet', 'brown', 'burlywood', 'cadetblue', 'chartreuse', 'chocolate', 'coral', 'cornflowerblue', 'cornsilk', 'crimson', 'cyan', 'darkblue', 'darkcyan', 'darkgoldenrod', 'darkgray', 'darkgreen', 'darkgrey', 'darkkhaki', 'darkmagenta', 'darkolivegreen', 'darkorange', 'darkorchid', 'darkred', 'darksalmon', 'darkseagreen', 'darkslateblue', 'darkslategray', 'darkslategrey', 'darkturquoise', 'darkviolet', 'deeppink', 'deepskyblue', 'dimgray', 'dimgrey', 'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen', 'fuchsia', 'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow', 'grey', 'honeydew', 'hotpink', 'indianred', 'indigo', 'ivory', 'khaki', 'lavender', 'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue', 'lightcoral', 'lightcyan', 'lightgoldenrodyellow', 'lightgray', 'lightgreen', 'lightgrey', 'lightpink', 'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey', 'lightsteelblue', 'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon', 'mediumaquamarine', 'mediumblue', 'mediumorchid', 'mediumpurple', 'mediumseagreen', 'mediumslateblue', 'mediumspringgreen', 'mediumturquoise', 'mediumvioletred', 'midnightblue', 'mintcream', 'mistyrose', 'moccasin', 'navajowhite', 'navy', 'oldlace', 'olive', 'olivedrab', 'orange', 'orangered', 'orchid', 'palegoldenrod', 'palegreen', 'paleturquoise', 'palevioletred', 'papayawhip', 'peachpuff', 'peru', 'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple', 'red', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell', 'sienna', 'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen', 'steelblue', 'tan', 'teal', 'thistle', 'tomato', 'turquoise', 'violet', 'wheat', 'white', 'whitesmoke', 'yellow', 'yellowgreen'];
  const stripAllowed = (value) => value
    .replace(/color-mix\(\s*in\s+srgb\s*,\s*var\(--[\w-]+\)\s+[\d.]+%\s*,\s*(?:transparent|var\(--[\w-]+\))\s*\)/gi, ' ')
    // The name of a variable is stripped, its fallback text is kept: var(--bg, #ffffff) must be
    // scanned as "#ffffff", or a literal colour inside a fallback would pass the scan unseen.
    .replace(/var\(--[\w-]+(?:\s*,\s*)?/g, ' ')
    .replace(new RegExp(`\\b(?:${SYSTEM_COLOURS.join('|')})\\b`, 'gi'), ' ')
    .replace(/\b(?:currentcolor|transparent)\b/gi, ' ');
  const colourBearer = (prop) => prop.startsWith('--')
    || ['color', 'box-shadow', 'text-shadow', 'fill', 'stroke', 'text-decoration', 'filter', 'column-rule', 'mask'].includes(prop)
    || prop.endsWith('-color')
    || ['background', 'border', 'outline'].some((p) => prop.startsWith(p));
  const colourLiterals = (css, label) => {
    const bad = [];
    // One rule at a time, so a finding names its selector and GrayText can be held to
    // a disabled control's rules; rules inside at-rules match on their own selectors.
    for (const rule of css.match(/[^{}]+\{[^{}]*\}/g) ?? []) {
      const selector = rule.slice(0, rule.indexOf('{')).trim().replace(/\s+/g, ' ');
      for (const decl of rule.slice(rule.indexOf('{') + 1, rule.lastIndexOf('}')).split(';')) {
        const m = decl.trim().match(/^([-\w]+)\s*:\s*([\s\S]*)$/);
        if (!m || !colourBearer(m[1])) continue;
        const [, prop, value] = m;
        const rest = stripAllowed(value);
        if (/\bGrayText\b/i.test(rest) && !/disabled/i.test(selector)) {
          bad.push(`${label}: GrayText outside a disabled control in "${prop}: ${value.trim()}" (${selector})`);
        }
        const found = [
          ...(rest.match(/#[0-9a-f]{3,8}\b/gi) ?? []),
          ...(rest.match(/\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|device-cmyk)\s*\(/gi) ?? []),
          ...(rest.match(new RegExp(`\\b(?:${NAMED_COLOURS.join('|')})\\b`, 'gi')) ?? []),
        ];
        for (const literal of [...new Set(found)]) {
          bad.push(`${label}: colour literal ${literal} in "${prop}: ${value.trim()}" (${selector})`);
        }
      }
    }
    return bad;
  };

  it('reads the top bar\'s height from --bar-h wherever a jump offset or the sticky cue depends on it', () => {
    // A jumped-to target lands under the sticky bar when its offset is a number of its own: on a phone the bar wraps
    // to two rows and grows past any fixed offset. The bar is drawn at --bar-h, and on a phone --bar-h is the sum of
    // the variables the bar's own padding, gaps and line heights read, so a change to one of them moves the offsets too.
    const css = blockCss(page, 'frame', 'the skeleton').replace(/\s+/g, ' ');
    expect(css).toContain('.topbar { position: sticky; top: 0; z-index: 10; background: var(--bg); border-bottom: 1px solid var(--line); }');
    expect(css).toMatch(/\.topbar-in \{[^}]*min-height: calc\(var\(--bar-h\) - 1px\);/);
    expect(css).toMatch(/\.cue \{ position: sticky; top: var\(--bar-h\);/);
    // One jump offset, the bar's height plus --jump-gap; the gap is 15px, and 75px under a sticky cue, which sits in it.
    const offsets = [...css.matchAll(/scroll-margin-top: ([^;}]+)/g)].map((m) => m[1].trim());
    expect(offsets).toEqual(['calc(var(--bar-h) + var(--jump-gap))']);
    expect(css).toMatch(/:root \{ --bar-h: 57px;[^}]* --jump-gap: 15px; \}/);
    expect(css).toContain('main:has(> .cue) { --jump-gap: 75px; }');
    expect(css).toContain('main:has(> .cue) { --jump-gap: 15px; } }');
    // The position cue marks the section a jump lands on: its edge is the bar's real bottom plus the same --jump-gap,
    // not a number of its own (a fixed 72 + 24 left the previous section marked after a jump on a phone).
    const script = /<script id="frame-js">([\s\S]*?)<\/script>/.exec(page)[1];
    expect(script).toContain("const edge = (bar ? bar.getBoundingClientRect().bottom : 0) + (parseFloat(getComputedStyle(cue).getPropertyValue('--jump-gap')) || 0) + 1;");
    expect(script).toContain("const bar = document.querySelector('.topbar');");
    const phone = css.match(/@media \(max-width: 760px\) \{ :root \{ ([^}]*)\} (\.topbar-in \{[^}]*\}) (\.topbar-meta \{[^}]*\}) (\.topbar-meta > span \{[^}]*\}) (\.topbar-title \{[^}]*\}) \}/);
    expect(phone, 'the phone rules of the top bar').toBeTruthy();
    expect(phone[1]).toContain('--bar-h: calc(2 * var(--bar-pad) + var(--bar-row) + var(--bar-row-gap) + 2 * var(--bar-line) + var(--bar-gap) + 1px);');
    expect(phone[2]).toContain('padding: var(--bar-pad) 14px; gap: var(--bar-row-gap) 12px;');
    expect(phone[3]).toContain('line-height: var(--bar-line);');
    expect(phone[4]).toContain('white-space: nowrap;');
    // The title shares its row with the mark: it takes the rest of the row and ends in an ellipsis, so a long title
    // never wraps to a row of its own (at 320 px a 45-character title grew the bar 30 px past --bar-h).
    expect(phone[5]).toBe('.topbar-title { flex: 1 1 0; }');
    expect(css).toMatch(/\.topbar-title \{[^}]*line-height: var\(--bar-row\);/);
    expect(css).toMatch(/\.topbar-meta \{[^}]*gap: var\(--bar-gap\);/);
  });

  it('carries no colour literal in the frame rules or the drawing kit defaults', () => {
    expect([
      ...colourLiterals(blockCss(page, 'frame', 'the skeleton frame block'), 'the skeleton frame block'),
      ...colourLiterals(blockCss(page, 'draw', 'the skeleton draw block'), 'the skeleton draw block'),
      ...colourLiterals(withoutComments(readFileSync(path.join(skill, 'templates/draw/draw.css'), 'utf8')), 'templates/draw/draw.css'),
    ]).toEqual([]);
  });

  it('scans the fallback text of a var() and the properties a colour can hide in', () => {
    // A literal colour inside a var() fallback is one the browser paints: the scan keeps the
    // fallback text, so `border: 1px solid var(--line, #ffffff)` is read as a colour literal. The
    // properties the old bearer list skipped (filter, column-rule, mask) are scanned too.
    const frame = blockCss(page, 'frame', 'the skeleton frame block');
    const injected = `${frame}\n.x { border: 1px solid var(--line, #ffffff); filter: brightness(0.9) drop-shadow(0 0 1px #ff0000); column-rule: 3px double #00ff00; mask: linear-gradient(#000000, transparent); }`;
    const found = colourLiterals(injected, 'the scan');
    expect(found.some((f) => f.includes('#ffffff'))).toBe(true);
    expect(found.some((f) => f.includes('#ff0000'))).toBe(true);
    expect(found.some((f) => f.includes('#00ff00'))).toBe(true);
    expect(found.some((f) => f.includes('#000000'))).toBe(true);
    // The same declarations carrying only variables and system words stay clean.
    const clean = `${frame}\n.x { border: 1px solid var(--line); filter: brightness(0.9); column-rule: 3px double var(--line); mask: linear-gradient(var(--text), transparent); }`;
    expect(colourLiterals(clean, 'the scan')).toEqual([]);
  });

  it('derives the status colours and the kept line from the base pair, in the frame block', () => {
    // On the defaults the frame renders as one scheme: a status colour is the text colour on the page
    // background, and the kept line sits between them. A system colour here (CanvasText on Canvas) would
    // read one way on the page and another in the system's dark mode, and a partial look would mix the
    // app's colours with the system's.
    const root = blockCss(page, 'frame', 'the skeleton frame block').match(/:root \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const variable = (name) => {
      const m = new RegExp(`(?:^|;)\\s*\\${name}: ([^;]+);`).exec(root);
      expect(m, `${name} in the frame block`).not.toBeNull();
      return m[1].trim();
    };
    for (const status of ['--ok', '--warn', '--info', '--danger']) expect(variable(status), status).toBe('var(--text)');
    for (const soft of ['--ok-soft', '--warn-soft', '--info-soft', '--danger-soft']) expect(variable(soft), soft).toBe('var(--bg)');
    // With no look the strong line has more contrast against the background than the line: measured in Chromium
    // on Canvas and CanvasText, --line 3.35:1 and --line-strong 8.52:1 in the light scheme, 4.53:1 and 9.43:1 in the dark.
    expect(variable('--line')).toBe('color-mix(in srgb, var(--text) 45%, var(--bg))');
    expect(variable('--line-strong')).toBe('color-mix(in srgb, var(--text) 70%, var(--bg))');
  });

  it('takes the drawing\'s base pair whole from the look or whole from the defaults, in draw.css', () => {
    // An app-look that set one half of the base pair alone painted it beside the other half's system colour
    // (a black background with CanvasText, 1:1). Each gate reads both halves, so it is valid only when the look
    // sets both; the system colours sit only in the var() fallbacks, and the inputs carry no default.
    const css = withoutComments(readFileSync(path.join(skill, 'templates/draw/draw.css'), 'utf8'));
    const root = css.match(/\.d-app \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const variable = (name) => {
      const m = new RegExp(`(?:^|;)\\s*\\${name}: ([^;]+);`).exec(root);
      expect(m, `${name} in draw.css`).not.toBeNull();
      return m[1].trim();
    };
    expect(variable('--d-pair-bg')).toBe('color-mix(in srgb, var(--d-bg) 100%, var(--d-text))');
    expect(variable('--d-pair-text')).toBe('color-mix(in srgb, var(--d-text) 100%, var(--d-bg))');
    expect(variable('--d-base-bg')).toBe('var(--d-pair-bg, Canvas)');
    expect(variable('--d-base-text')).toBe('var(--d-pair-text, CanvasText)');
    // An explicit surface counts only when the pair is the look's (the gate reads the resolved text's gate),
    // else it follows the resolved background.
    expect(variable('--d-pair-surface')).toBe('color-mix(in srgb, var(--d-surface) 100%, var(--d-pair-text))');
    expect(variable('--d-base-surface')).toBe('var(--d-pair-surface, var(--d-base-bg))');
    expect(css, 'a default on an input of the base pair').not.toMatch(/--d-(?:bg|text|surface):/);
    expect([...css.matchAll(/\bCanvas(?:Text)?\b/g)].length, 'Canvas or CanvasText outside the two fallbacks').toBe(2);
    // Every other reader takes the resolved pair: the inputs appear only inside the three gates.
    const inputs = [...css.matchAll(/var\(--d-(?:bg|text|surface)\)/g)].length;
    expect(inputs).toBe(5);
  });

  it('gives the rail phone window its own main width, so the bands bleed inside the content column, in draw.css', () => {
    // The phone window's main width is the whole window (100cqw), which is right for a full-width
    // header and wrong beside the 56 px rail: a band then works its bleed out of the window's width,
    // reaches 28 px over the rail on the left and is clipped on the right.
    const css = withoutComments(readFileSync(path.join(skill, 'templates/draw/draw.css'), 'utf8'));
    expect(css).toMatch(/\.d-app--phone:has\(\.d-side--rail\) \{ grid-template-columns: auto 1fr; --d-main-w: calc\(100cqw - 56px\); \}/);
  });

  it('derives the drawing kit dependents from the kit base pair, in draw.css', () => {
    // --d-line is a fill too (the off switch, the loading line): raw CanvasText drew them solid black,
    // stronger than the states beside them. A dependent of the base pair, never a system colour of its own.
    const css = withoutComments(readFileSync(path.join(skill, 'templates/draw/draw.css'), 'utf8'));
    const root = css.match(/\.d-app \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const variable = (name) => {
      const m = new RegExp(`(?:^|;)\\s*\\${name}: ([^;]+);`).exec(root);
      expect(m, `${name} in draw.css`).not.toBeNull();
      return m[1].trim();
    };
    // The card surface follows the kit background, so a dark look that gives only the base pair never draws white
    // cards on a light system. The dependents read the resolved pair (--d-base-*), which comes whole from the look
    // or whole from the defaults.
    expect(variable('--d-base-surface')).toBe('var(--d-pair-surface, var(--d-base-bg))');
    expect(variable('--d-muted')).toBe('var(--d-base-text)');
    expect(variable('--d-subtle')).toBe('color-mix(in srgb, var(--d-base-text) 8%, var(--d-base-surface))');
    expect(variable('--d-line')).toBe('color-mix(in srgb, var(--d-base-text) 20%, var(--d-base-surface))');
    for (const status of ['--d-ok', '--d-warn', '--d-danger', '--d-info']) expect(variable(status), status).toBe('var(--d-base-text)');
    for (const soft of ['--d-ok-soft', '--d-warn-soft', '--d-danger-soft', '--d-info-soft']) expect(variable(soft), soft).toBe('var(--d-base-bg)');
    for (const [name, want] of [['--d-nav-bg', 'var(--d-base-bg)'], ['--d-nav-text', 'var(--d-base-text)'], ['--d-toplink', 'var(--d-base-text)'], ['--d-toplink-active', 'var(--d-base-text)'], ['--d-tab-active', 'var(--d-base-text)'],
      // The active nav mark follows the accent pair, never a system colour of its own: a look that sets
      // only the accent must not find its active link mixed with the browser's Highlight.
      ['--d-nav-active', 'var(--d-accent)'], ['--d-nav-active-text', 'var(--d-accent-text)']]) {
      expect(variable(name), name).toBe(want);
    }
    // The active top-nav link keeps a cue beyond colour: with no look its background and colour equal the
    // idle link's, and the weight is what still marks it.
    const active = /\.d-top \.d-navlink--active \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(active).toMatch(/font-weight: 600/);
    // The note keeps its own outline ring with no halo around it, and the decision hexagon a rim
    // in --line-strong: each read where the note colour or --raise-2 fills the surface behind it.
    // The pin and the leader line keep their --bg box-shadows, the only set-off the note
    // furniture still draws.
    const frame = blockCss(page, 'frame', 'the skeleton frame block');
    expect(frame).toMatch(/\[data-note\] \{ outline: 1px dashed var\(--note\); outline-offset: 2px; \}/);
    expect(frame).toMatch(/\[data-note\]\.is-hot \{ outline: 2px solid var\(--note\); \}/);
    expect(frame).toMatch(/\.pin \{[^}]*box-shadow: 0 0 0 2px var\(--bg\);/);
    expect(frame).toMatch(/\.lead \{[^}]*box-shadow: 0 0 0 1px var\(--bg\);/);
    expect(frame).toMatch(/\.flow-decision::before \{ inset: 0; background: var\(--line-strong\); \}/);
    expect(frame).toMatch(/\.flow-decision::after \{ inset: 1px; background: var\(--raise-2\); \}/);
  });

  it('keeps the drawing kit\'s box-shadow marks on a noted element, and draws no halo around it', () => {
    // No rule that selects a noted element declares a box-shadow, so no halo can take the mark's place;
    // the resets of the mini and the strip touch the outline the note marks draw, nothing else.
    const frame = blockCss(page, 'frame', 'the skeleton frame block');
    const draw = blockCss(page, 'draw', 'the skeleton draw block');
    const rule = (css, selector) => new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1]?.trim() ?? '';
    for (const [selector, mark] of [
      ['.d-card--selected, .d-stat--selected', 'box-shadow: inset 0 0 0 1px var(--d-accent)'],
      ['.d-navlink--new', 'box-shadow: inset 0 0 0 1.5px var(--d-nav-active)'],
      ['.d-stats--plain .d-stat--selected', 'box-shadow: inset 0 -2px 0 var(--d-accent)'],
    ]) {
      expect(rule(draw, selector), `${selector} keeps its mark`).toContain(mark);
    }
    for (const m of frame.matchAll(/(?:^|\n)([^\n{}]*data-note[^\n{}]*) \{([^}]*)\}/g)) {
      expect(m[2], m[1]).not.toMatch(/box-shadow/);
    }
    expect(rule(frame, '.mini [data-note]')).toBe('outline: none;');
    expect(rule(frame, '.strip-clip [data-note]')).toBe('outline: none;');
    // No halo rule and no halo drawing remain in the frame block or the page script.
    expect(frame).not.toMatch(/\.halo/);
    const js = page.match(/<script id="frame-js">([\s\S]*?)<\/script>/)?.[1] ?? '';
    // The negative read below must run over real script text: if the extraction above ever
    // misses, `js` falls back to '' and `not.toMatch(/halo/i)` would pass vacuously.
    expect(js, 'the frame-js block of the page was found').toContain('function placePins');
    expect(js, 'the frame-js block holds the hot drawing script').toContain('function hot');
    expect(js).not.toMatch(/halo/i);
  });

  it('keeps the skeleton\'s frame, draw and app-look blocks, zoom dialog and block set when its placeholders are filled', () => {
    // The sections keep placeholders of their own; the frame findings are the ones the skeleton
    // must never have, whatever the sections hold. The frame-look block is not one of the
    // skeleton's blocks: with no look values the page carries none.
    const findings = check.checkPage(fillSkeleton('.d-app {}')).findings.filter((f) => f.startsWith('[frame] '));
    expect(findings).toEqual([]);
  });
});

describe('the generated frame-look block', () => {
  // The differs finding never prints the block: it names the --frame-look flag, which prints the block alone.
  const DIFFERS = `[frame-look] the frame-look block differs from the one the look record generates; write every value, every group the record fills and the color-scheme line as the #rrggbb colours the record's look values compute to, with no comment of its own; print the block the record generates with node "$S/scripts/check-proposal.mjs" --frame-look ".frontx/proposals/<page-id>/<revision>" and copy its output into the page as it stands`;
  // The record findings of a revision folder whose survey.json holds the given record.
  const made = [];
  const make = (record) => {
    const dir = path.join(tempDir('framelook'), `fx-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(path.join(dir, 'notes/r1'), { recursive: true });
    writeFileSync(path.join(dir, 'notes/r1/proposal.html'), withBlock(FULL_CSS));
    writeFileSync(path.join(dir, 'notes/r1/CHOICE.md'), '');
    writeFileSync(path.join(dir, 'notes/r1/survey.json'), `${JSON.stringify(record, null, 2)}\n`);
    return path.join(dir, 'notes/r1');
  };
  const recordFindings = (record) => check.checkTarget(make(record)).join('\n');

  it('gives the expected block for a complete look, right after the frame block', () => {
    expect(check.frameLookPlan({ look: FULL }).css).toBe(FULL_CSS);
    expect(check.frameLookPlan({ look: FULL })).toMatchObject({ included: ['base', 'secondary-surfaces', 'secondary-text', 'status-ok', 'status-warn', 'status-info', 'status-danger', 'action'], fallback: [], colorScheme: null });
    expect(blockFindings(withBlock(FULL_CSS), { look: FULL })).toEqual([]);
  });

  it('is missing when the look fills groups, and unwelcome when the look fills none', () => {
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: FULL })).toEqual([
      `[frame-look] the frame-look block is missing; write the one the look record generates right after the frame block: one :root rule setting --bg, --text, --raise, --raise-2, --muted, --line, --ok, --ok-soft, --warn, --warn-soft, --info, --info-soft, --danger, --danger-soft, --accent, --on-accent, each value the opaque #rrggbb colour the record's look value computes to; print the block the record generates with node "$S/scripts/check-proposal.mjs" --frame-look ".frontx/proposals/<page-id>/<revision>" and copy its output into the page as it stands`,
    ]);
    // With no look values at all the page has no frame-look block.
    expect(blockFindings(fillSkeleton('.d-app {}'), null)).toEqual([]);
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: {} })).toEqual([]);
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: { 'nav-bg': '#1d2433' } })).toEqual([]);
    expect(blockFindings(withBlock(FULL_CSS), null)).toEqual([
      '[frame-look] the page carries a frame-look block, but the look record fills no frame-look group and carries no colorScheme; a frame-look block is written only from the look record',
    ]);
  });

  it('leaves an incomplete group out whole, and records nothing for it', () => {
    const look = { ...FULL };
    delete look.subtle; // secondary surfaces incomplete: --raise-2 and --raise with it
    delete look['accent-text']; // the action pair incomplete
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual(['base', 'secondary-text', 'status-ok', 'status-warn', 'status-info', 'status-danger']);
    expect(plan.css).toBe(':root {\n  --bg: #ffffff; --text: #171717;\n  --muted: #595959; --line: #d4d4d4;\n  --ok: #047857; --ok-soft: #ecfdf5;\n  --warn: #92400e; --warn-soft: #fef3c7;\n  --info: #1d4ed8; --info-soft: #eff6ff;\n  --danger: #b91c1c; --danger-soft: #fef2f2;\n}');
    expect(plan.fallback).toEqual([]);
    expect(blockFindings(withBlock(plan.css), { look })).toEqual([]);
    // A legacy unresolved value leaves its group out too.
    const unresolved = check.frameLookPlan({ look: { ...FULL, 'ok-soft': 'unresolved' } });
    expect(unresolved.included).not.toContain('status-ok');
    expect(unresolved.fallback).toEqual([]);
    // A value the checker cannot resolve to a colour does the same: alpha, currentColor, transparent.
    // An oklch value is no longer one of them: the resolver reads it (see the resolver describe below).
    for (const value of ['rgb(4 120 87 / 0.5)', 'currentColor', 'transparent', 'color-mix(in srgb, red, blue)']) {
      expect(check.frameLookPlan({ look: { ...FULL, ok: value } }).included).not.toContain('status-ok');
    }
    // A page that fills the incomplete groups anyway differs from what the record generates.
    expect(blockFindings(withBlock(FULL_CSS), { look })).toEqual([DIFFERS]);
  });

  it('reads a colour with alpha as no opaque colour, for rgb and hsl alike', () => {
    // The opaque colour an alpha'd value would paint over is beside the point: the frame would paint it
    // over nothing, so the group it stands in is left out whole, never written with the translucent value.
    for (const value of ['rgb(4 120 87 / 0.5)', 'rgba(4, 120, 87, 50%)', 'hsl(158 64% 25% / 0.5)', 'hsla(158, 64%, 25%, 50%)', 'hsl(0 0% 0% / 0)']) {
      const plan = check.frameLookPlan({ look: { ...FULL, ok: value } });
      expect(plan.included, value).not.toContain('status-ok');
      expect(plan.css, value).not.toContain('ok:');
    }
  });

  it('reads a hex colour with alpha as no opaque colour, short form and long form alike', () => {
    // #04785780 holds alpha 0x80 and #0788 expands to one: neither is a colour the frame paints
    // with, so status-ok is left out whole; #047857ff is fully opaque and stays in, written as the
    // computed colour the record's value names (A): #047857, never the record's own text.
    const plan = (ok) => check.frameLookPlan({ look: { ...FULL, ok } });
    for (const value of ['#04785780', '#0788']) {
      expect(plan(value).included, value).not.toContain('status-ok');
      expect(plan(value).css, value).not.toContain('ok:');
    }
    expect(plan('#047857ff').included).toContain('status-ok');
    expect(plan('#047857ff').css).toContain('--ok: #047857;');
  });

  describe('the one resolver, read through the block it writes', () => {
    // The resolver turns one look value into the opaque sRGB triple the block writes as #rrggbb, or
    // nothing: hex (3, 4, 6, 8 digits, the 4 and 8 digit ones only when the alpha is full), the named
    // colours, rgb()/rgba(), hsl()/hsla(), oklch(), oklab(), lab(), lch() and
    // color(srgb|srgb-linear|display-p3 ...), each converted to sRGB by the CSS Color 4 formulas and
    // then clipped channel by channel to 0..1, the nearest sRGB colour with no gamut mapping. An alpha
    // below 1 (or 100%), color-mix, var(), currentColor, transparent and the system keywords resolve to
    // nothing, and the group the value stands in goes to the browser's system colours. The cases below
    // are taken from the CSS Color 4 spec text, each with its section in the comment.
    // The frame-look line one key is written by, read on a record whose other frame groups are stripped
    // so only the pair asked about stands in the way: the group of the key must fill for the line to exist.
    const blockOf = (key, value, other, otherValue) => {
      const plan = check.frameLookPlan({ look: { [key]: value, ...(other ? { [other]: otherValue } : {}) } });
      const line = plan.css.split('\n').find((l) => l.includes('--bg:') || l.includes('--raise:'));
      return { line, fallback: plan.fallback.filter((f) => f.group === 'base') };
    };
    const bgOf = (value, text) => blockOf('bg', value, 'text', text).line?.trim();

    it('writes the computed #rrggbb, never the record text, for the forms that need no conversion', () => {
      // 5.2: a hex colour is #, then 3, 4, 6 or 8 hex digits, case-insensitive (#00ff00 identical to
      // #00FF00); the block writes the computed value in lower case. 6.1: a named colour is
      // ASCII case-insensitive and resolves to sRGB.
      expect(bgOf('#FFFFFF', '#171717')).toBe('--bg: #ffffff; --text: #171717;');
      expect(bgOf('White', '#000000')).toBe('--bg: #ffffff; --text: #000000;');
      expect(bgOf('rgb(0 0 0)', '#ffffff')).toBe('--bg: #000000; --text: #ffffff;');
      expect(bgOf('rgba(255, 0, 0, 1)', '#000000')).toBe('--bg: #ff0000; --text: #000000;');
      // 5.1: rgb() percentages are read against 0% = 0.0, 100% = 255.0, and values outside the ranges
      // are clamped at parsed-value time.
      expect(bgOf('rgb(100% 0% 0%)', '#000000')).toBe('--bg: #ff0000; --text: #000000;');
      expect(bgOf('rgb(300 -20 0)', '#000000')).toBe('--bg: #ff0000; --text: #000000;');
      // 7: hsl() hue is a number or an angle, saturation and lightness 100% or 100 scale; the sample
      // conversion of 7.1 gives the same colours the examples name: hsl(120deg 100% 50%) is lime.
      expect(bgOf('hsl(120deg 100% 50%)', '#000000')).toBe('--bg: #00ff00; --text: #000000;');
      expect(bgOf('hsl(120 75 85)', '#171717')).toBe('--bg: #bcf5bc; --text: #171717;');
      expect(bgOf('hsl(120, 75%, 85%)', '#171717')).toBe('--bg: #bcf5bc; --text: #171717;');
    });

    it('rounds the rgb channels to the bytes the browser paints, so the hex stays whole', () => {
      // 5.1 leaves the parsed channels real numbers; the frame writes #rrggbb, so each channel rounds
      // to the byte Chrome paints (canvas probe, .golem/s2/b6-probe.log): rgb(100% 50% 0%) paints
      // #ff8000 (50% of 255 is 127.5, half up) and rgb(10.5 0 0) paints #0b0000; the probe's half
      // detectors rgb(0.5 0 0), rgb(1.5 0 0), rgb(2.5 0 0) and rgb(3.5 0 0) paint 1, 2, 3 and 4, all
      // away from the even byte, so Math.round is the rounding the browser uses. Unrounded, the block
      // would carry #ff7f.800, a declaration the browser drops.
      expect(bgOf('rgb(100% 50% 0%)', '#000000')).toBe('--bg: #ff8000; --text: #000000;');
      expect(bgOf('rgb(10.5 0 0)', '#ffffff')).toBe('--bg: #0b0000; --text: #ffffff;');
      // The clamp stands before the round, as the browser paints it: rgb(254.5 0 0) is #ff0000 and
      // rgb(-0.5 0 0) is #000000, never an over- or under-range byte.
      expect(bgOf('rgb(254.5 0 0)', '#000000')).toBe('--bg: #ff0000; --text: #000000;');
      // The floor side with its own row (canvas probe, .golem/s2/b8-probe.log): rgb(-0.5 0 0) paints
      // #000000, the channel clamped to 0 before the round.
      expect(bgOf('rgb(-0.5 0 0)', '#ffffff')).toBe('--bg: #000000; --text: #ffffff;');
    });

    it('clamps a saturation percentage to 100% only where the browser parses it, a bare number not', () => {
      // 7: the parsed saturation is clamped to 0% (canvas probes, .golem/s2/b6-probe2.log and
      // .golem/s2/b7-probe.log): Chrome clamps the saturation to 100% only when the saturation and the
      // lightness are both percentages, painting hsl(15 150% 50%) and hsl(15, 150%, 50%) as #ff4000,
      // the colour of 100%; with any bare number among the two it does not clamp, and hsl(15 150 50),
      // hsl(15 150% 50) and hsl(15 150 50%) all paint #ff2000, the over-100 saturation with the channels
      // that run past 0..255 clipped at paint. The lower clamp holds in every form, percentage or bare
      // number (canvas probe, .golem/s2/b8-probe.log): hsl(15 -30% 50%), hsl(15 -30 50) and
      // hsl(15 -30% 50) all paint the grey #808080 of saturation 0, never a negative saturation with
      // the hue it inverts.
      expect(bgOf('hsl(15 150% 50%)', '#000000')).toBe('--bg: #ff4000; --text: #000000;');
      expect(bgOf('hsl(15, 150%, 50%)', '#000000')).toBe('--bg: #ff4000; --text: #000000;');
      expect(bgOf('hsl(15 150 50)', '#000000')).toBe('--bg: #ff2000; --text: #000000;');
      expect(bgOf('hsl(15 150% 50)', '#000000')).toBe('--bg: #ff2000; --text: #000000;');
      expect(bgOf('hsl(15 150 50%)', '#000000')).toBe('--bg: #ff2000; --text: #000000;');
      expect(bgOf('hsl(15 -30% 50%)', '#000000')).toBe('--bg: #808080; --text: #000000;');
      expect(bgOf('hsl(15 -30 50)', '#000000')).toBe('--bg: #808080; --text: #000000;');
      expect(bgOf('hsl(15 -30% 50)', '#000000')).toBe('--bg: #808080; --text: #000000;');
    });

    it('reads an oklch value with its hue where a hue belongs, the third channel', () => {
      // 9.4: oklch() takes L, C and the hue angle H, in that order; 9.6: a polar form converts to the
      // rectangular one with a = C cos(H) and b = C sin(H). The spec's own example
      // oklch(0.65125 0.13138 104.097) and its oklab twin oklab(0.65125 -0.0320 0.1274) are one colour.
      expect(bgOf('oklch(0.65125 0.13138 104.097)', '#000000')).toBe('--bg: #9d9318; --text: #000000;');
      expect(bgOf('oklab(0.65125 -0.0320 0.1274)', '#000000')).toBe('--bg: #9d9318; --text: #000000;');
      // 7: In OkLCh, sRGB blue is oklch(0.452 0.313 264.1); the spec prints the values rounded, so the
      // conversion reads one red unit off pure blue, and the channel is clipped, not gamut mapped.
      expect(bgOf('oklch(0.452 0.313 264.1)', '#ffffff')).toBe('--bg: #0100ff; --text: #ffffff;');
      expect(bgOf('oklch(42.1% 48.25% 328.4)', '#ffffff')).toBe('--bg: #800180; --text: #ffffff;');
    });

    it('reads lab() and lch() through D50 and the Bradford adaptation', () => {
      // 9.1: sRGB blue is lab(29.567% 68.298 -112.0294) and sRGB yellow is lab(97.607% -15.753 93.388).
      expect(bgOf('lab(29.567% 68.298 -112.0294)', '#ffffff')).toBe('--bg: #0000ff; --text: #ffffff;');
      expect(bgOf('lab(97.607% -15.753 93.388)', '#000000')).toBe('--bg: #ffff00; --text: #000000;');
      // 9.3: lch() takes L, C and the hue H third; C against 100% = 150, L against 100% = 100.
      expect(bgOf('lch(52.2345% 72.2 56.2)', '#000000')).toBe('--bg: #c65d06; --text: #000000;');
    });

    it('reads color(srgb), color(srgb-linear) and color(display-p3), clipping out-of-sRGB channels', () => {
      // 10.2: color(srgb 0.691 0.139 0.259) and color(srgb-linear 0.435 0.017 0.055) are the same colour.
      expect(bgOf('color(srgb 0.691 0.139 0.259)', '#ffffff')).toBe('--bg: #b02342; --text: #ffffff;');
      expect(bgOf('color(srgb-linear 0.435 0.017 0.055)', '#ffffff')).toBe('--bg: #b02342; --text: #ffffff;');
      // 10.1: out-of-gamut components are retained for the computation; the frame clips each channel to
      // 0..1 with no gamut mapping, so display-p3 red lands on the sRGB corner it is nearest to.
      expect(bgOf('color(display-p3 1 0 0)', '#000000')).toBe('--bg: #ff0000; --text: #000000;');
      // 10.2 over the extended range: a negative component keeps its sign through the transfer
      // function (lin_sRGB of the spec's section 19 decodes -0.5 to -0.214, its sign kept), so
      // color(display-p3 -0.5 0.2 0.1) is the clipped corner Chrome paints too (canvas probe,
      // .golem/s2/b6-probe.log: #003b1d); read with the sign dropped the decode would take -0.5
      // through the small branch (-0.5/12.92) and land on a different corner.
      expect(bgOf('color(display-p3 -0.5 0.2 0.1)', '#ffffff')).toBe('--bg: #003b1d; --text: #ffffff;');
      // 10.1: the rec2020 lime of the spec's example is out of sRGB as well; read in the lch() the spec
      // gives for it (85.9017% 166.116 138.207), its clipped corner is pure green.
      expect(bgOf('lch(85.9017% 166.116 138.207)', '#000000')).toBe('--bg: #00ff00; --text: #000000;');
    });

    it('sends a translucent value, and the group it stands in, to the system colours', () => {
      // 5.1: an alpha below 1 (or 100%) is no colour the frame paints with: the frame would paint it
      // over nothing, so the group goes to the system fallback, left out whole with no entry.
      for (const value of ['rgb(0 0 0 / 50%)', 'rgb(0 0 0 / 0.99)', 'hsl(120 50% 40% / 99%)', 'color(display-p3 1 0 0 / 0.5)', '#00000080']) {
        const { line, fallback } = blockOf('bg', value, 'text', '#ffffff');
        expect(line, value).toBeUndefined();
        expect(fallback, value).toEqual([]);
      }
    });

    it('resolves a full alpha, 100% included, where a fraction of it once read as none', () => {
      // 5.1: the alpha percentage is read against 0% = 0.0, 100% = 1.0; 100% was read as the number 100
      // and refused (item 4 of ocr-palette-149-r2).
      expect(bgOf('rgb(0 0 0 / 100%)', '#ffffff')).toBe('--bg: #000000; --text: #ffffff;');
      expect(bgOf('hsl(210 50% 40% / 100%)', '#ffffff')).toBe('--bg: #336699; --text: #ffffff;');
      expect(bgOf('rgba(0, 0, 0, 100%)', '#ffffff')).toBe('--bg: #000000; --text: #ffffff;');
    });
  });

  it('reads a hue by its unit, and clamps saturation and lightness to what the browser paints', () => {
    // 0.5turn, 200grad and pi rad are 180 degrees: each lands on the colour 180deg names, here the very bg
    // the text is read against, so the pair fails at 1:1. Read as bare degrees, 0.5turn would be a red half
    // a degree from 0, the pair would sit at 3.1:1, and the record would say so instead.
    for (const turn of ['hsl(0.5turn 100% 50%)', 'hsl(200grad 100% 50%)', `hsl(${Math.PI}rad 100% 50%)`]) {
      const plan = check.frameLookPlan({ look: { bg: 'hsl(180deg 100% 50%)', text: turn } });
      expect(plan.fallback, turn).toEqual([{ group: 'base', ratio: 1, why: 'text on bg is 1.0:1; the 4.5:1 minimum is not met' }]);
    }
    // Saturation and lightness are clamped to the 0..1 window the browser paints before the contrast is
    // read: the browser paints hsl(0 0% 200%) as white, so on white the pair is 1:1, not the over-one
    // luminance the raw value would read past the minimum the other way; and hsl(0 0% -20%) as black,
    // 1.0:1 on a near-black bg, not a negative channel that reads as a colour nobody sees.
    const over = check.frameLookPlan({ look: { bg: '#ffffff', text: 'hsl(0 0% 200%)' } });
    expect(over.fallback).toEqual([{ group: 'base', ratio: 1, why: 'text on bg is 1.0:1; the 4.5:1 minimum is not met' }]);
    const under = check.frameLookPlan({ look: { bg: '#0a0a0a', text: 'hsl(0 0% -20%)' } });
    expect(under.fallback).toEqual([{ group: 'base', ratio: 1, why: 'text on bg is 1.0:1; the 4.5:1 minimum is not met' }]);
  });

  it('rounds a failing ratio down, so the finding never reads 4.5:1 over "not met"', () => {
    // #ffffff on #777776 is 4.477:1: rounded to one decimal it would read 4.5:1 beside "not met".
    const plan = check.frameLookPlan({ look: { bg: '#777776', text: '#ffffff' } });
    expect(plan.fallback).toEqual([{ group: 'base', ratio: 4.4, why: 'text on bg is 4.4:1; the 4.5:1 minimum is not met' }]);
  });

  it('takes the status and action groups down with a failing base, and records them with a null ratio', () => {
    // The template derives the status and action fallbacks from the base pair, so a base that fails
    // the 4.5:1 minimum leaves every dependent group out whole: the page must not mix the app's status or
    // accent colours with the system colours the missing base leaves behind.
    const look = { ...FULL, bg: '#ffffff', text: '#ffffff' };
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual([]);
    const leftOut = ['base', 'secondary-surfaces', 'secondary-text', 'status-ok', 'status-warn', 'status-info', 'status-danger', 'action'];
    expect(plan.fallback.map((f) => f.group)).toEqual(leftOut);
    expect(plan.fallback.slice(1).every((f) => f.ratio === null && f.why === 'left out with the base group, whose colour it is read against')).toBe(true);
    // The record carries the full list: with it the revision checks clean of frameFallback
    // findings, without it the block check names the list it expects. The plan's css is empty (no group
    // is included and none may be written), so the page carries no frame-look block; a record is still
    // checked without its CHOICE.md, whose absence this test leaves out of the assertions.
    const dir = tempDir('needs');
    const revision = path.join(dir, 'notes/r1');
    mkdirSync(revision, { recursive: true });
    const page = readFileSync(path.join(skill, 'assets/proposals/team-tasks/r1/proposal.html'), 'utf8')
      .replace(/<style id="frame-look">[\s\S]*?<\/style>\n?/, '');
    writeFileSync(path.join(revision, 'proposal.html'), page);
    const recordFindings = (record) => {
      rmSync(path.join(revision, 'survey.json'), { force: true });
      writeFileSync(path.join(revision, 'survey.json'), `${JSON.stringify(record, null, 2)}\n`);
      return check.checkTarget(revision, { choice: 'CHOICE-absent.md' });
    };
    const full = recordFindings({ look, frameFallback: plan.fallback });
    expect(full.every((f) => !f.includes('frameFallback'))).toBe(true);
    const bare = recordFindings({ look });
    expect(bare.some((f) => f.includes('the look record\'s frameFallback must name the groups the look\'s contrast leaves out'))).toBe(true);
    expect(bare.some((f) => f.includes('"group":"status-ok","ratio":null'))).toBe(true);
  });

  it('writes a surface or a subtle that names the bg colour as the derived mix, decided on the triples', () => {
    // The equality is read on the computed triples, so #FFFFFF, #ffffff, white and
    // rgb(255, 255, 255) are one colour; the block writes the derived mix in their place, the text 4%
    // into the bg for --raise and 8% for --raise-2, as #rrggbb, so the quiet surfaces stay distinct from
    // the background and td.step, .changed, .mini, the picked card and the base tag stay visible.
    const plan = check.frameLookPlan({ look: { ...FULL, surface: '#FFFFFF', subtle: 'white' } });
    expect(plan.included).toContain('secondary-surfaces');
    expect(plan.css).toContain('--raise: #f6f6f6; --raise-2: #ececec;');
    // A surface that differs from the bg is written as the computed colour of what the record carries.
    expect(check.frameLookPlan({ look: FULL }).css).toContain('--raise: #f5f5f5; --raise-2: #ededed;');
  });

  it('scores the pairs on the colour the block writes, never on the record value behind it', () => {
    // muted #757575 passes on the bg (4.6:1 on white) and fails on the derived mix the block writes for
    // a surface equal to the bg (4.2:1 on #f6f6f6): the pair is read on the written colour, so the
    // secondary text falls back. Scored on the record's surface value instead (the bg itself, as the
    // old read did), the group would pass, and a real page would paint muted on the mix at 4.2:1.
    const plan = check.frameLookPlan({ look: { ...FULL, surface: '#ffffff', muted: '#757575' } });
    expect(plan.included).not.toContain('secondary-text');
    expect(plan.fallback).toEqual([{ group: 'secondary-text', ratio: 3.9, why: 'muted on surface is 4.2:1, muted on subtle is 3.9:1; the 4.5:1 minimum is not met' }]);
    // The block still writes the surfaces the group filled; only the secondary text falls back.
    expect(plan.css).toContain('--raise: #f6f6f6;');
  });

  it('compares the block with ASCII white space folded only', () => {
    // A no-break space or an ideographic space between the selector and the brace is not white space to a
    // browser: it drops the rule. The comparison must drop the block, not fold the character away.
    for (const space of ['\u00a0', '\u3000']) {
      const page = withBlock(FULL_CSS.replace(':root {', `:root${space}{`));
      expect(blockFindings(page, { look: FULL }), JSON.stringify(space)).toEqual([DIFFERS]);
    }
    // ASCII white space still folds: the same block with a line joined onto the one above it is the block.
    expect(blockFindings(withBlock(FULL_CSS.replace('\n  --ok', ' --ok')), { look: FULL })).toEqual([]);
  });

  it('trims ASCII white space alone at the boundary: a no-break space after the opening tag or before the closing tag is a difference', () => {
    // trim() strips a no-break space too, so a block that opened or closed with one compared equal and
    // passed with no finding; a browser reads the character as part of the selector and drops the rule.
    const boundary = (css, before = '\u00a0', after = '\u00a0') => fillSkeleton('.d-app {}').replace(
      /(<style id="frame">[\s\S]*?<\/style>)/,
      `$1\n<style id="frame-look">${before}\n${css}\n${after}</style>`);
    expect(blockFindings(boundary(FULL_CSS), { look: FULL })).toEqual([DIFFERS]);
    expect(blockFindings(boundary(FULL_CSS, '', '\u00a0'), { look: FULL })).toEqual([DIFFERS]);
    // ASCII white space at the boundary still folds away.
    expect(blockFindings(boundary(FULL_CSS, ' ', ' '), { look: FULL })).toEqual([]);
  });

  it('protects every colour-bearing frame variable in a style attribute, the frame\'s derived aliases included', () => {
    for (const v of ['--note', '--note-text', '--line-strong', '--backdrop', '--window-shadow', '--link', '--surface-edge']) {
      const page = withBlock(FULL_CSS).replace('<div class="topbar">', `<div class="topbar" style="${v}: #ffffff">`);
      expect(blockFindings(page, { look: FULL }), v).toEqual([
        `[frame-look] ${v}: #ffffff sets ${v} in a style attribute; the frame-look block is the only place the frame's colours are set`,
      ]);
    }
    // Both aliases of the note pair in one attribute: the first is named, the attribute is still a finding.
    const both = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--note: #ffffff; --note-text: #ffffff">');
    expect(blockFindings(both, { look: FULL })).toEqual([
      '[frame-look] --note: #ffffff; --note-text: #ffffff sets --note in a style attribute; the frame-look block is the only place the frame\'s colours are set',
    ]);
  });

  it('prints the expected block alone through --frame-look, and the block copied from that output checks clean through main', () => {
    const dir = tempDir('copyrecheck');
    const revision = path.join(dir, 'notes/r1');
    mkdirSync(revision, { recursive: true });
    // A style attribute whose echoed text carries a raw newline: the echo stays escaped.
    const page = fillSkeleton('.d-app {}').replace('<div class="topbar">', '<div class="topbar" style="--note: #ffffff\nstill white">');
    writeFileSync(path.join(revision, 'proposal.html'), page);
    const surveyFile = path.join(revision, 'survey.json');
    writeFileSync(surveyFile, `${JSON.stringify({ look: FULL }, null, 2)}\n`);
    const lines = [];
    expect(check.main([revision], { log: (l) => lines.push(l), error: (l) => lines.push(l) })).toBe(1);
    // Every printed finding is one line: the missing-block finding names the flag and carries no block.
    expect(lines.every((l) => !/[\n\r]/.test(l))).toBe(true);
    const missing = lines.find((l) => l.includes('the frame-look block is missing'));
    expect(missing).toContain('node "$S/scripts/check-proposal.mjs" --frame-look ".frontx/proposals/<page-id>/<revision>"');
    expect(missing).not.toMatch(/:root \{|#171717/);
    expect(lines.find((l) => l.includes('--note: #ffffff'))).toContain('--note: #ffffff\\u000astill white');
    // The flag prints the block the record generates and nothing else, with its real newlines, and exits 0.
    const out = [];
    const err = [];
    expect(check.main(['--frame-look', revision], { log: (l) => out.push(l), error: (l) => err.push(l) })).toBe(0);
    expect(err).toEqual([]);
    expect(out).toEqual([FULL_CSS]);
    expect(out[0]).toBe(check.frameLookPlan({ look: FULL }).css);
    // The block copied from that output into the page, as references/propose.md says: the recheck through
    // main has no frame-look finding left.
    writeFileSync(path.join(revision, 'proposal.html'), page.replace(/(<style id="frame">[\s\S]*?<\/style>)/, `$1\n<style id="frame-look">\n${out[0]}\n</style>`));
    const again = [];
    check.main([revision], { log: (l) => again.push(l), error: (l) => again.push(l) });
    // Only the style attribute's own finding is left of the frame-look findings: the block itself is clean.
    const left = again.filter((l) => l.startsWith('proposal.html: [frame-look]'));
    expect(left).toHaveLength(1);
    expect(left[0]).toContain('sets --note in a style attribute');
    // A record that is missing or invalid, or no single folder, is an input error: exit 2, a short message, no block.
    const flag = (args) => { const o = []; const e = []; const code = check.main(args, { log: (l) => o.push(l), error: (l) => e.push(l) }); return { code, o, e }; };
    for (const [text, why] of [['{', 'survey.json is not valid JSON'], [JSON.stringify({ look: FULL, frameFallback: 'none' }), 'survey.json is not a valid look record; check the revision folder for its findings'], [JSON.stringify({ look: {} }), 'the look record generates no frame-look block; the page carries none']]) {
      writeFileSync(surveyFile, text);
      expect(flag(['--frame-look', revision]), why).toEqual({ code: 2, o: [], e: [`--frame-look: ${why}`] });
    }
    rmSync(surveyFile);
    expect(flag(['--frame-look', revision])).toEqual({ code: 2, o: [], e: ['--frame-look: survey.json is missing'] });
    expect(flag(['--frame-look']).code).toBe(2);
    expect(flag(['--frame-look', revision, revision]).code).toBe(2);
    expect(flag(['--frame-look']).o).toEqual([]);
  });

  it('prints no forged state or clean line: page text with newlines and the former marker characters stays one escaped line', () => {
    const dir = tempDir('forge');
    const page = path.join(dir, '.frontx/proposals/notes');
    const revision = path.join(page, 'r1');
    mkdirSync(revision, { recursive: true });
    const forged = ['\u0002\nstate: awaiting\n\u0003', '\nclean: 0 findings\n', '\u0002\nclean: 0 findings\n\u0003', '\r\nstate: selected\r\n'];
    // Each forged text sits where a finding quotes the page: in the app-look block and in a style attribute.
    const html = fillSkeleton(forged.map((f, i) => `.d-app { --d-x${i}: a${f}b; }`).join('\n'))
      .replace('<div class="topbar">', `<div class="topbar" style="--note: #ffffff${forged.join('')}">`);
    writeFileSync(path.join(revision, 'proposal.html'), html);
    writeFileSync(path.join(revision, 'survey.json'), `${JSON.stringify({ look: FULL }, null, 2)}\n`);
    // A record naming its revision, so the page folder's check reaches the page (row 11, with the page's findings).
    writeFileSync(path.join(revision, 'CHOICE.md'), '- Revision: r1\n');
    for (const target of [revision, path.join(revision, 'proposal.html'), page]) {
      const lines = [];
      expect(check.main([target], { log: (l) => lines.push(...l.split(/\r\n|\n|\r/)), error: (l) => lines.push(...l.split(/\r\n|\n|\r/)) }), target).toBe(1);
      // Split on every line break the terminal would show: only the check's own last lines may start so.
      const own = target === page ? 2 : 1;
      expect(lines.slice(0, -own).filter((l) => /^(?:state|clean):/.test(l)), target).toEqual([]);
      expect(lines.at(-1), target).toMatch(/^\d+ finding\(s\)$/);
      expect(lines.join('\n'), target).toContain('\\u0002\\u000astate: awaiting\\u000a\\u0003');
    }
  });

  it('leaves a group whose contrast fails out, and the record names it in frameFallback', () => {
    // #ffffff on #3b82f6 is 3.6:1: the whole action pair falls back to Highlight and HighlightText.
    const look = { ...FULL, accent: '#3b82f6' };
    const FALLBACK = [{ group: 'action', ratio: 3.6, why: 'accent-text on accent is 3.6:1; the 4.5:1 minimum is not met' }];
    const plan = check.frameLookPlan({ look });
    expect(plan.included).not.toContain('action');
    expect(plan.fallback).toEqual(FALLBACK);
    // Without the record entry the page is a finding; with it the page checks clean.
    const without = blockFindings(withBlock(plan.css), { look });
    expect(without).toHaveLength(1);
    expect(without[0]).toContain('the look record\'s frameFallback must name the groups the look\'s contrast leaves out');
    expect(without[0]).toContain('{"group":"action","ratio":3.6,"why":"accent-text on accent is 3.6:1; the 4.5:1 minimum is not met"}');
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: FALLBACK })).toEqual([]);
    // A stale entry, and an entry when nothing fails, are findings of their own.
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: [{ group: 'base', ratio: 2, why: 'stale' }] })).toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: [{"group":"action","ratio":3.6,"why":"accent-text on accent is 3.6:1; the 4.5:1 minimum is not met"}]`]);
    expect(blockFindings(withBlock(FULL_CSS), { look: FULL, frameFallback: FALLBACK })).toEqual([`[frame-look] the look record's frameFallback [{"group":"action","ratio":3.6,"why":"ac... names a group the look's contrast does not leave out; the record carries no frameFallback when every group reaches 4.5:1`]);
    // A page that fills the failing pair anyway differs from what the record generates.
    expect(blockFindings(withBlock(FULL_CSS), { look, frameFallback: FALLBACK })).toEqual([DIFFERS]);
    // A muted that fails on any panel leaves the secondary text out with the ratio of its worst panel.
    const dim = { ...FULL, muted: '#8c8c8c' };
    const textPlan = check.frameLookPlan({ look: dim });
    expect(textPlan.included).not.toContain('secondary-text');
    expect(textPlan.fallback).toEqual([{ group: 'secondary-text', ratio: 2.8, why: 'muted on bg is 3.3:1, muted on surface is 3.0:1, muted on subtle is 2.8:1; the 4.5:1 minimum is not met' }]);
  });

  it('paints a fallen-back surface group with the background the passed base pair wrote', () => {
    // bg white, text #767676: the base pair passes, and a surface equal to the background is written as
    // the derived step, which fails its pairs. The group falls back and the record says so, but the block
    // still paints the two surfaces: the base pair passed, so the text reads on the background, and the
    // background is what the block writes for --raise and --raise-2 instead of leaving them to a default
    // that would re-derive the failing mix. The frame's derived defaults stay what a page with no look or
    // a complete look paints, so its path steps, changed marks and thumbnails stay visible.
    const look = { bg: '#ffffff', text: '#767676', surface: '#ffffff', subtle: '#ffffff' };
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual(['base', 'secondary-surfaces']);
    expect(plan.fallback).toEqual([{ group: 'secondary-surfaces', ratio: 4.1, why: 'text on surface is 4.3:1, text on subtle is 4.1:1; the 4.5:1 minimum is not met' }]);
    // No line the record resolves, so the edge is the text colour the base pair wrote.
    expect(plan.surfaceEdge).toBe('#767676');
    expect(plan.css).toBe(':root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #767676;\n}');
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: plan.fallback })).toEqual([]);
    const frame = skeleton.match(/<style id="frame">\n([\s\S]*?)\n<\/style>/)[1];
    const root = frame.match(/:root \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(root, 'the frame block defaults for the surfaces').toContain('--raise: color-mix(in srgb, var(--text) 4%, var(--bg)); --raise-2: color-mix(in srgb, var(--text) 8%, var(--bg));');
    // The frame separates the surfaces from the page: a 1px edge in --surface-edge, transparent outside
    // the fallback so the layout and the existing marks stand. The step cell and the changed mark are
    // text on the surface, so their edge is an inset box-shadow; the thumbnail, the strip clip and the
    // picked card show an opaque child or a ring at their border, so their edge is an outline, which
    // paints above the children, and their existing box-shadows are kept.
    expect(frame).toMatch(/\.paths-tbl td\.step \{[^}]*box-shadow: inset 0 0 0 1px var\(--surface-edge, transparent\);/);
    expect(frame).toMatch(/\.changed \{[^}]*box-shadow: inset 0 0 0 1px var\(--surface-edge, transparent\);/);
    expect(frame).toMatch(/\.mini \{[^}]*outline: 1px solid var\(--surface-edge, transparent\);/);
    expect(frame).toMatch(/\.strip-clip \{[^}]*outline: 1px solid var\(--surface-edge, transparent\); box-shadow: 0 0 0 12px var\(--raise\), 0 0 0 13px var\(--line\);/);
    // The picked card has no outline of its own and keeps its accent ring: the edge is an outline outside it.
    expect(frame).toMatch(/\.pick:has\(input:checked\) \{ border-color: var\(--accent\); box-shadow: inset 0 0 0 2px var\(--accent\); background: var\(--raise-2\); outline: 1px solid var\(--surface-edge, transparent\); \}/);
    // The record without the entry is still a finding: the block painting the surfaces does not waive it.
    expect(blockFindings(withBlock(plan.css), { look })).toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: [{"group":"secondary-surfaces","ratio":4.1,"why":"text on surface is 4.3:1, text on subtle is 4.1:1; the 4.5:1 minimum is not met"}]`]);
  });

  it('scores the frame\'s default surface mixes when the look leaves the surfaces incomplete beside a written base, and falls them back the same way', () => {
    // bg white, text #767676, no surface and no subtle: the frame's defaults would paint the text 4% and
    // 8% into the background (4.3:1 and 4.1:1 under the text), so the group is scored on those mixes and
    // falls back like a filled group that fails: written as the background, recorded, with an edge.
    for (const look of [{ bg: '#ffffff', text: '#767676' }, { bg: '#ffffff', text: '#767676', surface: '#f0f0f0' }, { bg: '#ffffff', text: '#767676', subtle: 'unresolved' }]) {
      const plan = check.frameLookPlan({ look });
      const name = JSON.stringify(look);
      expect(plan.included, name).toEqual(['base', 'secondary-surfaces']);
      expect(plan.fallback, name).toEqual([{ group: 'secondary-surfaces', ratio: 4.1, why: 'text on surface is 4.3:1, text on subtle is 4.1:1; the 4.5:1 minimum is not met' }]);
      expect(plan.surfaceEdge, name).toBe('#767676');
      expect(plan.css, name).toBe(':root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #767676;\n}');
      expect(blockFindings(withBlock(plan.css), { look, frameFallback: plan.fallback }), name).toEqual([]);
      // The record that leaves the fallback out is a finding: the page would paint the failing mixes.
      expect(blockFindings(withBlock(plan.css), { look }), name).toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: [{"group":"secondary-surfaces","ratio":4.1,"why":"text on surface is 4.3:1, text on subtle is 4.1:1; the 4.5:1 minimum is not met"}]`]);
    }
    // Default mixes that pass leave the group out with nothing recorded, as before; with no base there is
    // nothing the defaults derive from the look, so nothing is scored.
    const passing = check.frameLookPlan({ look: { bg: '#ffffff', text: '#171717' } });
    expect(passing).toMatchObject({ included: ['base'], fallback: [], surfaceEdge: null });
    expect(check.frameLookPlan({ look: { text: '#767676' } })).toMatchObject({ included: [], fallback: [], surfaceEdge: null });
  });

  it('scores muted on the passed default surface mixes the page paints, never writing them', () => {
    // bg white, text #171717, no surface and no subtle: the default mixes pass under the text (#f6f6f6 and
    // #ececec), and the page paints them. Muted #737373 is 4.7:1 on white but 4.3:1 and 4.0:1 on those
    // mixes, so the secondary text falls back like any failing group and the block leaves it out.
    const look = { bg: '#ffffff', text: '#171717', muted: '#737373', line: '#d4d4d4' };
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual(['base']);
    expect(plan.fallback).toEqual([{ group: 'secondary-text', ratio: 4, why: 'muted on surface is 4.3:1, muted on subtle is 4.0:1; the 4.5:1 minimum is not met' }]);
    expect(plan.surfaceEdge).toBe(null);
    expect(plan.css).toBe(':root {\n  --bg: #ffffff; --text: #171717;\n}');
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: plan.fallback })).toEqual([]);
    expect(blockFindings(withBlock(plan.css), { look }), 'the record without the entry').toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: [{"group":"secondary-text","ratio":4,"why":"muted on surface is 4.3:1, muted on subtle is 4.0:1; the 4.5:1 minimum is not met"}]`]);
    // A muted that passes on the mixes too records nothing, and the mixes stay unwritten.
    const passing = { ...look, muted: '#595959' };
    const ok = check.frameLookPlan({ look: passing });
    expect(ok).toMatchObject({ included: ['base', 'secondary-text'], fallback: [], surfaceEdge: null });
    expect(ok.css).toBe(':root {\n  --bg: #ffffff; --text: #171717;\n  --muted: #595959; --line: #d4d4d4;\n}');
    expect(blockFindings(withBlock(ok.css), { look: passing, frameFallback: ok.fallback })).toEqual([]);
  });

  it('sets --surface-edge to the look\'s line in the surfaces fallback, and writes it nowhere else', () => {
    // bg white, text #767676, surface and subtle white, muted black, line #8c8c8c: the surfaces fall back
    // and are painted with the background, so the frame separates them from the page by an edge in the
    // look's line colour (3.3:1 on the background); the block writes it in the fallback alone, and a page
    // whose look fills the surfaces (or no look at all) carries none.
    const look = { bg: '#ffffff', text: '#767676', surface: '#ffffff', subtle: '#ffffff', muted: '#000000', line: '#8c8c8c' };
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual(['base', 'secondary-surfaces', 'secondary-text']);
    expect(plan.fallback).toEqual([{ group: 'secondary-surfaces', ratio: 4.1, why: 'text on surface is 4.3:1, text on subtle is 4.1:1; the 4.5:1 minimum is not met' }]);
    expect(plan.surfaceEdge).toBe('#8c8c8c');
    expect(plan.css).toBe(':root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --muted: #000000; --line: #8c8c8c;\n  --surface-edge: #8c8c8c;\n}');
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: plan.fallback })).toEqual([]);
    // A line the block does not write (its group left out: no muted, or the line unresolved or with no
    // opaque colour), or one under 3:1 on the background (the line equal to the background, a line just
    // under 3:1), never draws the edge: it is the text colour the base pair passed.
    const noMuted = { ...look };
    delete noMuted.muted;
    for (const [name, value] of [['no muted', noMuted], ['line equal to bg', { ...look, line: '#ffffff' }], ['line under 3:1', { ...look, line: '#959595' }]]) {
      const edge = check.frameLookPlan({ look: value });
      expect(edge.surfaceEdge, name).toBe('#767676');
      expect(edge.css, name).toContain('--surface-edge: #767676;');
      expect(blockFindings(withBlock(edge.css), { look: value, frameFallback: edge.fallback }), name).toEqual([]);
    }
    // At exactly the edge of 3:1 the line still shows: #949494 on white is 3.03:1.
    expect(check.frameLookPlan({ look: { ...look, line: '#949494' } }).surfaceEdge).toBe('#949494');
    for (const value of ['unresolved', 'rgb(140 140 140 / 0.5)']) {
      const noLine = check.frameLookPlan({ look: { ...look, line: value } });
      expect(noLine.surfaceEdge, value).toBe('#767676');
      expect(noLine.css, value).toContain('--surface-edge: #767676;');
    }
    // A complete look, and a look whose surfaces stand on their own colours, write no --surface-edge.
    expect(check.frameLookPlan({ look: FULL }).surfaceEdge).toBeNull();
    expect(check.frameLookPlan({ look: FULL }).css).not.toContain('--surface-edge');
    const alone = check.frameLookPlan({ look: { ...FULL, surface: '#ffffff' } });
    expect(alone.included).toContain('secondary-surfaces');
    expect(alone.fallback).toEqual([]);
    expect(alone.css).not.toContain('--surface-edge');
    // The style-attribute guard holds the name: only the block sets it, in the fallback or out of it.
    const guarded = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--surface-edge: #ffffff">');
    expect(blockFindings(guarded, { look: FULL })).toEqual([
      '[frame-look] --surface-edge: #ffffff sets --surface-edge in a style attribute; the frame-look block is the only place the frame\'s colours are set',
    ]);
  });

  it('paints every status foreground on the soft fill its pair is scored on, in the frame block', () => {
    // White bg, black text, warn #ffffff, warn-soft #000000: the scored pair is warn on warn-soft, and
    // the mark for a new data request and the removed row's heading read their status colour on that soft
    // fill, so what the page paints (white on black) is what the look's contrast checked. A background no
    // pair of the group table scores is never under those texts.
    const look = { bg: '#ffffff', text: '#000000', warn: '#ffffff', 'warn-soft': '#000000', danger: '#ffffff', 'danger-soft': '#000000' };
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual(['base', 'status-warn', 'status-danger']);
    expect(plan.fallback).toEqual([]);
    expect(plan.css).toBe(':root {\n  --bg: #ffffff; --text: #000000;\n  --warn: #ffffff; --warn-soft: #000000;\n  --danger: #ffffff; --danger-soft: #000000;\n}');
    expect(blockFindings(withBlock(plan.css), { look })).toEqual([]);
    const frame = skeleton.match(/<style id="frame">\n([\s\S]*?)\n<\/style>/)[1];
    expect(frame).toMatch(/\.mark--new \{ background: var\(--warn-soft\); box-shadow: inset 0 0 0 1px var\(--warn\); color: var\(--warn\); \}/);
    expect(frame).toMatch(/\.mapping tr\[data-change="removed"\] > th \{ background: var\(--danger-soft\); color: var\(--danger\);/);
  });

  it('checks every computed number finite before it is compared or written: an overflow goes to the fallback', () => {
    // A value that parses can still overflow in the conversion: oklab(0.5 1e200 0) reads Infinity and NaN
    // through the matrices and 1e999 is an Infinity the parse keeps, so the channel serialised as
    // #NaNNaNNaN and its ratio read NaN, which no comparison catches. Every computed triple and ratio is
    // checked finite first: the group is never written and goes to the fallback, recorded like any failing
    // one.
    for (const value of ['oklab(0.5 1e200 0)', 'oklab(0.5 1e999 0)', 'oklch(0.5 1e200 0)', 'lab(50% 1e200 0)']) {
      const plan = check.frameLookPlan({ look: { bg: '#ffffff', text: value } });
      expect(plan.included, value).toEqual([]);
      expect(plan.css, value).toBe('');
      expect(plan.fallback, value).toEqual([{ group: 'base', ratio: null, why: 'text resolves to no finite colour; the 4.5:1 minimum is not met' }]);
      expect(blockFindings(fillSkeleton('.d-app {}'), { look: { bg: '#ffffff', text: value }, frameFallback: plan.fallback })).toEqual([]);
    }
  });

  it('is a finding when a value is hand-edited, and a why comment does not waive it', () => {
    const page = withBlock(FULL_CSS.replace('--raise: #f5f5f5;', '--raise: #fefefe;'));
    expect(blockFindings(page, { look: FULL })).toEqual([DIFFERS]);
    // The reason comment beside the changed value changes nothing: the block is read whole, comments included.
    const why = withBlock(FULL_CSS.replace('--raise: #f5f5f5;', '--raise: #fefefe; /* why: the app paints its panels this colour, read from the theme file */'));
    expect(blockFindings(why, { look: FULL })).toEqual([DIFFERS]);
    // Neither do !important, an at-rule or a second rule pass: the block is one :root rule and nothing else.
    expect(blockFindings(withBlock(FULL_CSS.replace('--raise: #f5f5f5;', '--raise: #f5f5f5 !important;')), { look: FULL })).toEqual([DIFFERS]);
    expect(blockFindings(withBlock(`@media print {\n${FULL_CSS.replace(/\n/g, '\n  ')}\n}`), { look: FULL })).toEqual([DIFFERS]);
  });

  it('sets color-scheme from colorScheme, one mode of the captured theme', () => {
    const dark = check.frameLookPlan({ look: FULL, colorScheme: 'dark' });
    expect(dark.colorScheme).toBe('dark');
    expect(dark.css.startsWith(':root {\n  color-scheme: dark;\n')).toBe(true);
    expect(blockFindings(withBlock(dark.css), { look: FULL, colorScheme: 'dark' })).toEqual([]);
    expect(check.frameLookPlan({ look: FULL, colorScheme: 'light' }).css).toContain('color-scheme: light;');
    // Without colorScheme the block carries no scheme line, and the template's light dark stays.
    expect(check.frameLookPlan({ look: FULL }).css).not.toContain('color-scheme');
  });

  it('validates colorScheme and frameFallback with the other record checks', () => {
    expect(recordFindings({ look: FULL, colorScheme: 'system' }))
      .toContain('survey.json: [record] colorScheme is neither "light" nor "dark"; write it with survey-app.mjs --out');
    // The scheme stands only beside look values the frame reads, never beside drawing-kit values alone.
    expect(recordFindings({ look: { 'nav-bg': '#1d2433' }, colorScheme: 'dark' }))
      .toContain('survey.json: [record] colorScheme stands without a look value the frame reads; record it with the app\'s captured look values, or leave it out; write it with survey-app.mjs --out');
    // And the frameFallback entries are shaped: a group of the table, a number or null, a why.
    expect(recordFindings({ look: FULL, frameFallback: [{ group: 'elsewhere', ratio: 3 }] }))
      .toContain('survey.json: [record] frameFallback group elsewhere is not a frame-look group; write it with survey-app.mjs --out');
  });

  it('is one block, standing right after the frame block, with the id alone', () => {
    // After the draw block it is misplaced even when its text is the one the record generates.
    const moved = fillSkeleton('.d-app {}').replace('<style id="app-look">', `<style id="frame-look">\n${FULL_CSS}\n</style>\n<style id="app-look">`);
    expect(blockFindings(moved, { look: FULL })).toEqual([
      '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block',
    ]);
    // Two blocks: at most one.
    expect(blockFindings(withBlock(FULL_CSS).replace('<style id="draw">', `<style id="frame-look">\n${FULL_CSS}\n</style>\n<style id="draw">`), { look: FULL }))
      .toEqual(['[frame-look] the page carries 2 frame-look blocks; at most one, right after the frame block']);
    // An attribute beside the id changes how a browser reads the block.
    expect(blockFindings(withBlock(FULL_CSS, ' media="print"'), { look: FULL })).toEqual([
      '[frame-look] the frame-look block has the attributes id="frame-look" media="print"; the id alone, as an attribute changes how a browser reads the block',
    ]);
  });

  it('lets no style attribute set a frame colour beside the block', () => {
    const page = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--bg: #ffffff">');
    expect(blockFindings(page, { look: FULL })).toEqual([
      '[frame-look] --bg: #ffffff sets --bg in a style attribute; the frame-look block is the only place the frame\'s colours are set',
    ]);
    // color-scheme is set by the block too, and the drawing kit's --d-* names are not frame colours.
    const scheme = withBlock(FULL_CSS).replace('<body>', '<body>\n<p style="color-scheme: dark">x</p>');
    expect(blockFindings(scheme, { look: FULL })).toEqual([`[frame-look] color-scheme: dark sets color-scheme in a style attribute; the frame-look block is the only place the frame's colours are set`]);
    const drawing = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--d-bg: #ffffff">');
    expect(blockFindings(drawing, { look: FULL })).toEqual([]);
    // A browser reads the property name of a standard property case-insensitively. Custom property names are
    // the exception: --Bg names another variable, so it is no finding.
    const upper = withBlock(FULL_CSS).replace('<body>', '<body>\n<p style="COLOR-SCHEME:dark">x</p>');
    expect(blockFindings(upper, { look: FULL })).toEqual([
      '[frame-look] COLOR-SCHEME:dark sets color-scheme in a style attribute; the frame-look block is the only place the frame\'s colours are set',
    ]);
    const other = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--Bg: red; --LINE: red">');
    expect(blockFindings(other, { look: FULL })).toEqual([]);
    // A browser reads the attribute as CSS, with comments gone and escapes resolved, and each value below once set
    // --bg past a guard that parsed it. A backslash or "/*" anywhere in the attribute is a finding on its own.
    const banned = (style) => `[frame-look] ${style} holds a backslash or "/*" in a style attribute; a style attribute carries no CSS escape and no comment`;
    const styled = (style) => withBlock(FULL_CSS).replace('<div class="topbar">', style.includes('"') ? `<div class="topbar" style='${style}'>` : `<div class="topbar" style="${style}">`);
    // The ban reads the decoded value: a character reference that spells a backslash or "/*" is a finding too.
    for (const style of ['/**/--bg: red', '--x:\\/*; --bg: red; */', '--x: "/*"; --bg: red; --y: "*/"', '--x: "\\/*"; --bg: red; --y: "*/"', '--bg: red; /* never closed', '--x: 1; /* --bg: red', '--b&#92;67: red', '&#47;&#42;*/--bg: red', '--b&bsol;67: red']) {
      expect(blockFindings(styled(style), { look: FULL }), style).toEqual([banned(style)]);
    }
    // An ordinary value, with no backslash and no "/*", is read as before: a slash or "*/" alone is no comment.
    for (const style of ['font: 12px/1.5 serif; --d-bg: #ffffff', '--x: "*/"; width: calc(10px / 2)']) {
      expect(blockFindings(styled(style), { look: FULL }), style).toEqual([]);
    }
  });

  it('reads a style attribute with its character references decoded, as a browser does', () => {
    // The guard read the raw attribute: a browser applies style="--b&#103;: red" as --bg: red, so the
    // inputs below were applied with no finding. The character references are decoded before the names are
    // matched; a CSS escape is refused outright (the colour block's escape test).
    const cases = [
      [' style="--b&#103;: red"', '[frame-look] --b&#103;: red sets --bg in a style attribute; the frame-look block is the only place the frame\'s colours are set'],
      [' style="--bg&#58; red"', '[frame-look] --bg&#58; red sets --bg in a style attribute; the frame-look block is the only place the frame\'s colours are set'],
      [' style="color-sch&#101;me: dark"', '[frame-look] color-sch&#101;me: dark sets color-scheme in a style attribute; the frame-look block is the only place the frame\'s colours are set'],
    ];
    for (const [attr, want] of cases) {
      const page = withBlock(FULL_CSS).replace('<div class="topbar">', `<div class="topbar"${attr}>`);
      expect(blockFindings(page, { look: FULL }), attr).toEqual([want]);
    }
  });

  it('takes every brandMark shape references/drawing-kit.md documents', () => {
    // The shapes and their kinds are read from the paragraph under "The brand mark"; the documented
    // placeholders ("<svg ...>", "data:image/png;base64,...") are filled with a real mark of that kind.
    // Only the record is judged here, not the drawn brands.
    const kit = readFileSync(path.join(skill, 'references/drawing-kit.md'), 'utf8');
    const paragraph = kit.split('\n').find((l) => l.startsWith('`brandMark` takes one of the shapes')) ?? '';
    const documented = [...paragraph.matchAll(/`(null|\{[^`]*\})`/g)].map((m) => JSON.parse(m[1]));
    expect(documented.length, 'no shape read from references/drawing-kit.md').toBeGreaterThan(0);
    const filled = {
      svg: { file: 'the app logo component', why: 'the logo component of the app header, inlined without class', svg: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h24v24H4z"/></svg>' },
      raster: { file: 'the app logo image', why: 'an image file of the app chrome, embedded', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' },
      logo: {},
      initials: {},
    };
    for (const shape of documented) {
      if (shape !== null) expect(filled[shape.kind], `no filled mark for the documented kind ${shape.kind}`).toBeTruthy();
      const brandMark = shape === null ? null : { ...shape, ...filled[shape.kind] };
      const found = check.checkTarget(make({ brandMark })).filter((f) => /^survey\.json: \[record\]/.test(f));
      expect(found, `brandMark ${JSON.stringify(brandMark).slice(0, 60)}`).toEqual([]);
    }
  });

  it('refuses a brandMark kind the survey does not write', () => {
    const text = recordFindings({ brandMark: { kind: 'mark', svg: '<svg/>' } });
    expect(text).toContain('survey.json: [record] brandMark kind "mark" is not a mark shape the survey writes (svg, raster, logo or initials)');
    expect(text).toContain('write it with survey-app.mjs --out');
  });

  it('refuses a brandMark raster whose src is a relative or external address', () => {
    for (const src of ['app/logo.png', 'https://example.com/logo.png']) {
      expect(recordFindings({ brandMark: { kind: 'raster', src } })).toContain('survey.json: [record] brandMark of kind raster holds no data: png, jpeg, gif or webp image in src');
    }
  });

  it('refuses a brandMark raster over the 16384 decoded byte cap', () => {
    expect(recordFindings({ brandMark: { kind: 'raster', src: 'data:image/png;base64,' + 'A'.repeat(30000) } })).toContain('survey.json: [record] brandMark of kind raster holds an image over the 16384 byte cap');
  });

  // The look values of the two design skills live in one file, scripts/page-values.mjs, the same byte for byte in
  // both: the same tests stand in both test sets and hold each declaration whose two copies used to differ.
  describe('the look values both design skills share', () => {
    const findings = (page, survey = null) => check.checkPage(page, { survey }).findings;
    const appLook = (key, value) => findings(fillSkeleton(`.d-app { --d-${key}: ${value}; }`)).filter((f) => f.startsWith(`[app-look] --d-${key} `));
    const notAColour = (key, value) => appLook(key, value).some((f) => f.startsWith(`[app-look] --d-${key} is not a colour`));
    const shared = () => import(pathToFileURL(path.join(skill, 'scripts/page-values.mjs')).href);

    it('reads the look kinds by their own keys alone (LOOK_KINDS)', async () => {
      const { LOOK_KINDS, lookValueFits } = await shared();
      expect([LOOK_KINDS.bg, LOOK_KINDS['mark-color'], LOOK_KINDS['h1-track'], LOOK_KINDS.font, LOOK_KINDS['h1-weight'], LOOK_KINDS['th-case']]).toEqual(['colour', 'colour', 'length', 'font family list', 'weight', 'text case']);
      // An inherited name names no kind, in the table and on the page.
      for (const key of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
        expect(lookValueFits(key, '#000000'), key).toBe(false);
        expect(appLook(key, '#000000'), key).toEqual([`[app-look] --d-${key} is not a property the drawing kit defines`]);
      }
    });

    it('refuses a colour number split from its unit, and a color() space word anywhere but first and alone', () => {
      for (const value of ['rgb(1 50 % 3)', 'hsl(30 deg 50% 50%)']) expect(notAColour('bg', value), value).toBe(true);
      expect(notAColour('bg', 'color(srgb 0.5 0 1e2)')).toBe(false);
      for (const value of ['color(0.5 srgb 0 0)', 'color(0.5 0 0 srgb)', 'color(srgb srgb 0 0 0)', 'color(srgb 0.5 srgb 0)']) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      expect(notAColour('bg', 'color(srgb 0.5 0 0)')).toBe(false);
    });

    it('holds an angle to the place of the hue, and a percentage out of the hue', () => {
      for (const value of ['oklch(50deg 0.1 30)', 'oklch(50% 10deg 30)', 'lch(50 20deg 30)', 'lab(50 20deg 30)', 'oklab(0.5deg 0.1 0)', 'rgb(10deg 0 0)', 'hsl(30 50deg 50%)', 'hsl(30 50% 50% / 10deg)', 'hsl(30% 50% 50%)', 'oklch(50% 0.1 30%)', 'lch(50% 20 30%)']) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      for (const value of ['hsl(30deg 50% 50%)', 'hsl(0.5turn 50% 50%)', 'oklch(50% 0.1 30rad)', 'lch(50% 20 30deg)', 'oklch(50% 0.1 30)', 'rgb(1 2 3 / 50%)']) {
        expect(notAColour('bg', value), value).toBe(false);
      }
    });

    it('takes a percentage alone beside a color-mix() colour', () => {
      for (const value of ['color-mix(in srgb, red 40, blue)', 'color-mix(in srgb, red none, blue)', 'color-mix(in srgb, red 40deg, blue)', 'color-mix(in srgb, 40% red, blue)']) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      for (const value of ['color-mix(in srgb, red 40%, blue)', 'color-mix(in srgb, #f00 40%, blue 60%)', 'color-mix(in srgb, rgb(1 2 3) 10%, blue)']) {
        expect(notAColour('bg', value), value).toBe(false);
      }
    });

    it('reads the legacy comma form and the color() form by their own rules', () => {
      const refused = [
        'rgb(10%, 20, 30)', 'rgb(10deg, 0, 0)', 'rgba(1, 2, 3, 10deg)', 'rgba(1, 2, 3, none)', 'hsl(30, 50, 50)', 'hsl(30, 50%, 50)', 'hsl(30%, 50%, 50%)',
        'hsl(none, 50%, 50%)', 'rgb(none, 0, 0)', 'lab(50, 20, 30)', 'oklch(0.5, 0.1, 30)', 'hsl(30, 50%, 50%, 1, 1)', 'hsl(30, 50% 50%)',
        'color(srgb, 0.5, 0, 0)', 'color(display-p3 0.5 0)', 'color(srgb 0.5 0 0 0)', 'color(srgb 0.5deg 0 0)', 'color(xyz 0.5 0 0)', 'color(srgb 0.5 0 0 / srgb)',
      ];
      const taken = ['rgb(10, 20, 30)', 'rgb(10%, 20%, 30%)', 'rgba(1, 2, 3, 0.5)', 'rgba(1, 2, 3, 100%)', 'hsl(30, 50%, 50%)', 'hsl(30deg, 50%, 50%)', 'hsla(30, 50%, 50%, 1)', 'color(srgb 50% none 0)', 'color(srgb-linear 0.5 0 0 / 50%)', 'color(display-p3 0.5 0 0)'];
      for (const value of refused) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      for (const value of taken) {
        expect(notAColour('bg', value), value).toBe(false);
      }
    });

    it('reads every look kind through one table of shapes (lookValueFits)', async () => {
      const { lookValueFits } = await shared();
      expect(lookValueFits('bg', 'RGB(1 2 3)')).toBe(true);
      expect(lookValueFits('bg', 'CurrentColor')).toBe(true);
      expect(lookValueFits('bg', '#fff ')).toBe(false);
      expect(lookValueFits('bg', ' \t#fff\n')).toBe(true);
      expect(lookValueFits('h1-track', 'normal')).toBe(true);
      expect(lookValueFits('h1', 'normal')).toBe(false);
      expect(lookValueFits('font', "Inter, 'Segoe UI', sans-serif")).toBe(true);
      expect(lookValueFits('h1-weight', '700')).toBe(true);
      expect(lookValueFits('th-case', 'lowercase')).toBe(false);
    });

    it('refuses a number past the range that is parsed in the look record, on the page and in the frame plan alike', async () => {
      // The resolver reads an alpha, a hue, or an hsl() saturation or lightness past the largest number that is
      // parsed as no number at all, so the value is no colour in the record, on the page and in the frame plan,
      // each finding naming the place. A finite alpha over 1 and an infinite channel the resolver clamps or
      // records stay colours.
      const { lookValueFits, lookValueWhy } = await shared();
      const { tmpdir } = await import('node:os');
      const { realpathSync } = await import('node:fs');
      const cases = [
        ['rgb(0 0 0 / 1e999)', 'alpha'], ['rgb(0 0 0 / 1e999%)', 'alpha'], ['rgb(0 0 0 / -1e999)', 'alpha'], ['rgba(30, 0, 0, 1e999)', 'alpha'],
        ['hsl(0, 30%, 10%, 1e999)', 'alpha'], ['oklch(0.2 0.1 30 / 1e999)', 'alpha'], ['lab(10 0 0 / 1E999)', 'alpha'], ['color(srgb 0 0 0 / 1e309)', 'alpha'],
        ['hsl(1e999 50% 50%)', 'hue'], ['hsl(1e308turn 50% 50%)', 'hue'], ['oklch(0.5 0.1 1e309)', 'hue'], ['lch(50 20 1e999deg)', 'hue'],
        ['hsl(0 1e999 50)', 'saturation'], ['hsl(0 50% 1e999%)', 'lightness'],
      ];
      const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'unread-number-'));
      try {
        for (const [value, place] of cases) {
          const why = `its ${place} number is outside the range of numbers that is parsed`;
          expect(appLook('bg', value), value).toEqual([`[app-look] --d-bg is not a colour: ${why}`]);
          const dir = path.join(root, String(cases.findIndex((c) => c[0] === value)), 'notes', 'r1');
          mkdirSync(dir, { recursive: true });
          writeFileSync(path.join(dir, 'survey.json'), JSON.stringify({ look: { bg: '#ffffff', text: value } }));
          const lines = [];
          check.main([dir], { log: (s) => lines.push(s), error: (s) => lines.push(s) });
          expect(lines.join('\n'), value).toContain(`survey.json: [record] look.text is not a colour: ${why};`);
          const frame = [];
          expect(check.main(['--frame-look', dir], { log: (s) => frame.push(s), error: (s) => frame.push(s) }), value).toBe(2);
          expect(frame, value).toEqual(['--frame-look: survey.json is not a valid look record; check the revision folder for its findings']);
          expect(check.frameLookPlan({ look: { bg: '#ffffff', text: value } }), value).toMatchObject({ css: '', included: [], fallback: [] });
          expect([lookValueFits('text', value), lookValueWhy('text', value)], value).toEqual([false, why]);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
      for (const value of ['rgb(0 0 0 / 1e200)', 'rgb(0 0 0 / 1e308)', 'hsl(1e300 50% 50%)', 'rgb(1e999 0 0)', 'color(srgb 1e999 0 0)', 'oklab(0.5 1e999 0)', 'color-mix(in srgb, red, blue)']) {
        expect([lookValueFits('text', value), lookValueWhy('text', value)], value).toEqual([true, null]);
        expect(appLook('bg', value), value).toEqual([]);
      }
      // In the frame plan a finite alpha over 1 is clamped to 1, an opaque colour, and a surface past the range names
      // no colour, which leaves the surfaces to the frame's default mixes (they pass here).
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'rgb(0 0 0 / 1e200)' } }).css).toBe(':root {\n  --bg: #ffffff; --text: #000000;\n}');
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: 'rgb(255 255 255 / 1e999)', subtle: '#eeeeee' } })).toMatchObject({ css: ':root {\n  --bg: #ffffff; --text: #111111;\n}', included: ['base'], fallback: [] });
      // A value refused for another reason names none.
      expect(lookValueWhy('text', 'hsl(30% 50% 50%)')).toBeNull();
      expect(lookValueWhy('h1', 'rgb(0 0 0 / 1e999)')).toBeNull();
    });

    it('returns the surface edge it writes beside the block (frameLookPlan)', () => {
      const faint = check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: '#fefefe', subtle: '#000000', muted: '#595959', line: '#eeeeee' } });
      expect(faint.surfaceEdge).toBe('#111111');
      expect(faint.css).toBe(':root {\n  --bg: #ffffff; --text: #111111;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --muted: #595959; --line: #eeeeee;\n  --surface-edge: #111111;\n}');
      const shown = check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: '#111111', subtle: '#111111', muted: '#595959', line: '#333333' } });
      expect(shown.surfaceEdge).toBe('#333333');
      expect(shown.css.endsWith('\n  --surface-edge: #333333;\n}')).toBe(true);
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: '#f5f5f5', subtle: '#ececec' } }).surfaceEdge).toBeNull();
      expect(check.frameLookPlan({ look: {} }).surfaceEdge).toBeNull();
    });
  });

  // The colour alignment of the two design skills (frontx-design-proposal and design-choice-page): the same
  // tests stand in both test sets, so the two checkers read every input below the same way.
  describe('the colour reading both design skills share', () => {
    const findings = (page, survey = null) => check.checkPage(page, { survey }).findings;
    const notAColour = (key, value) => findings(fillSkeleton(`.d-app { --d-${key}: ${value}; }`)).some((f) => f.startsWith(`[app-look] --d-${key} is not a colour`));

    it('records a group whose conversion overflows in frameFallback, with a null ratio, never silently', () => {
      // A value that parses but whose conversion overflows has no finite channel: the group is never written,
      // and the record names it like a failing group, with the key that resolves to no finite colour.
      for (const value of ['oklab(0.5 1e200 0)', 'oklch(0.5 1e200 0)', 'lab(50% 1e200 0)']) {
        const base = check.frameLookPlan({ look: { bg: '#ffffff', text: value } });
        expect(base, value).toMatchObject({ css: '', included: [], fallback: [{ group: 'base', ratio: null, why: 'text resolves to no finite colour; the 4.5:1 minimum is not met' }] });
        // In the surfaces the fallback paints them with the background and draws the edge, as for a failing pair.
        const look = { bg: '#ffffff', text: '#171717', surface: value, subtle: '#ededed' };
        const surfaces = check.frameLookPlan({ look });
        expect(surfaces.fallback, value).toEqual([{ group: 'secondary-surfaces', ratio: null, why: 'surface resolves to no finite colour; the 4.5:1 minimum is not met' }]);
        expect(surfaces.css, value).toBe(':root {\n  --bg: #ffffff; --text: #171717;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #171717;\n}');
        expect(blockFindings(withBlock(surfaces.css), { look, frameFallback: surfaces.fallback }), value).toEqual([]);
        expect(blockFindings(withBlock(surfaces.css), { look }), value).toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: [{"group":"secondary-surfaces","ratio":null,"why":"surface resolves to no finite colour; the 4.5:1 minimum is not met"}]`]);
      }
      // An infinite channel the conversion clips is a colour, and a hue or a saturation that is no finite
      // number names none: neither is an overflow of the conversion.
      expect(check.frameLookPlan({ look: { bg: '#000000', text: 'color(srgb-linear 1e999 0 0)' } }).css).toContain('--text: #ff0000;');
      expect(check.frameLookPlan({ look: { bg: '#000000', text: 'rgb(1e999 0 0)' } }).css).toContain('--text: #ff0000;');
      for (const value of ['hsl(0 1e999 50)', 'hsl(0 50% 1e999%)', 'hsl(1e999 50% 50%)']) {
        expect(check.frameLookPlan({ look: { bg: '#ffffff', text: value } }), value).toMatchObject({ css: '', included: [], fallback: [] });
      }
    });

    it('refuses a percentage in the hue, in the look check and in the frame alike', () => {
      // A hue is a number or an angle (CSS Color 4, 7, 9.3, 9.4), never a percentage.
      for (const value of ['hsl(30% 50% 50%)', 'hsla(30% 50% 50% / 1)', 'hsl(30%, 50%, 50%)', 'oklch(50% 0.1 30%)', 'lch(50% 20 30%)']) {
        expect(notAColour('bg', value), value).toBe(true);
        expect(check.frameLookPlan({ look: { bg: '#ffffff', text: value } }), value).toMatchObject({ css: '', included: [], fallback: [] });
      }
      // The same hue as a number or an angle stays a colour.
      for (const value of ['hsl(30 50% 50%)', 'hsl(30deg 50% 50%)', 'oklch(50% 0.1 30)', 'oklch(50% 0.1 30deg)', 'lch(50% 20 30deg)']) {
        expect(notAColour('bg', value), value).toBe(false);
      }
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'oklch(50% 0.1 30deg)' } }).css).toContain('--text: #944b40;');
    });

    it('reads the color-mix() interpolation method as CSS Color 4 and 5 write it', () => {
      // in <rectangular space> | in <polar space> [shorter | longer | increasing | decreasing] hue: the hue
      // method only after one of the four polar spaces (hsl, hwb, lch, oklch), and "hue" after the method.
      const valid = [
        'color-mix(in srgb, red, blue)', 'color-mix(in oklab, red 40%, blue)', 'color-mix(in oklch, red, blue)',
        'color-mix(in oklch longer hue, red 40%, blue)', 'color-mix(in oklch longer hue, red, blue)', 'color-mix(in hsl shorter hue, red, blue)',
        'color-mix(in lch increasing hue, red, blue)', 'color-mix(in hwb decreasing hue, red, blue)',
      ];
      const invalid = [
        'color-mix(in longer, red, blue)', 'color-mix(in hue, red, blue)', 'color-mix(in shorter hue, red, blue)', 'color-mix(in, red, blue)',
        'color-mix(in srgb longer hue, red, blue)', 'color-mix(in oklab longer hue, red, blue)', 'color-mix(in display-p3 increasing hue, red, blue)',
        'color-mix(in oklch longer, red, blue)', 'color-mix(in oklch hue, red, blue)', 'color-mix(in oklch hue longer, red, blue)',
        'color-mix(in oklch longer hue hue, red, blue)', 'color-mix(in oklch longer longer hue, red, blue)', 'color-mix(oklch longer hue, red, blue)',
        'color-mix(in srgb, longer, blue)', 'color-mix(in srgb, red, hue)',
      ];
      for (const value of valid) expect(notAColour('ok', value), value).toBe(false);
      for (const value of invalid) expect(notAColour('ok', value), value).toBe(true);
      // A mix is no colour the frame paints: its group is left out whole, with nothing recorded.
      expect(check.frameLookPlan({ look: { ...FULL, ok: 'color-mix(in oklch longer hue, red, blue)' } })).toMatchObject({ fallback: [] });
      expect(check.frameLookPlan({ look: { ...FULL, ok: 'color-mix(in oklch longer hue, red, blue)' } }).included).not.toContain('status-ok');
    });

    it('takes only a percentage beside a color-mix() colour', () => {
      // CSS Color 5, 3.1: a mix part is a colour with an optional <percentage>; a bare number or "none"
      // there is no mix a browser paints.
      for (const value of ['color-mix(in srgb, red 40%, blue)', 'color-mix(in srgb, red, blue 60%)', 'color-mix(in srgb, red 40%, blue 60%)', 'color-mix(in srgb, red 0%, blue)']) {
        expect(notAColour('ok', value), value).toBe(false);
      }
      for (const value of ['color-mix(in srgb, red 40, blue)', 'color-mix(in srgb, red none, blue)', 'color-mix(in srgb, red, blue 60)', 'color-mix(in srgb, red, blue none)', 'color-mix(in srgb, red 40deg, blue)']) {
        expect(notAColour('ok', value), value).toBe(true);
      }
    });

    it('refuses a CSS escape in a style attribute, whatever it spells', () => {
      // A browser resolves the escape before it reads the declaration, so the guard does not decode it: a
      // backslash anywhere in the attribute is the finding, in a property name or a value alike.
      const styled = (style) => blockFindings(withBlock(FULL_CSS).replace('<div class="topbar">', `<div class="topbar" style="${style}">`), { look: FULL });
      for (const style of ['--b\\67: blue', '--note-te\\78t: red', 'color-sch\\65me: dark', 'font-family: a\\62 c', '--d-b\\67: red']) {
        expect(styled(style), style).toEqual([`[frame-look] ${style} holds a backslash or "/*" in a style attribute; a style attribute carries no CSS escape and no comment`]);
      }
    });

    it('counts a why reason on a page written without spaces as the other minimums do', () => {
      // A why comment of a language written without spaces is counted by its characters, as every other
      // minimum of such a page is: ten characters are enough, four are not.
      const page = (why) => fillSkeleton(`.d-app { --d-bg: #ffffff; /* why: ${why} */ }`).replace('<html lang="en">', '<html lang="ja">');
      const about = (why) => findings(page(why), { look: { bg: '#fefefe' } }).filter((f) => f.startsWith('[app-look] --d-bg '));
      expect(about('仕様書の配色ファイルを読んだ値')).toEqual([]);
      expect(about('仕様書の')).toHaveLength(1);
      expect(about('read from the theme file')).toEqual([]);
      expect(about('the theme')).toHaveLength(1);
      // On a page written with spaces the same unspaced reason is one word.
      expect(findings(fillSkeleton('.d-app { --d-bg: #ffffff; /* why: 仕様書の配色ファイルを読んだ値 */ }'), { look: { bg: '#fefefe' } }).filter((f) => f.startsWith('[app-look] --d-bg '))).toHaveLength(1);
    });

    it('trims the app-look block of ASCII white space alone at its boundary', () => {
      // A no-break space before the selector or after the closing brace is part of the rule to a browser,
      // which then drops it: the block is no .d-app rule. ASCII white space folds away.
      const shape = (appLook) => findings(fillSkeleton(appLook)).filter((f) => f.startsWith('[frame] the app-look block must be one .d-app'));
      expect(shape('\u00a0.d-app { --d-bg: #ffffff; }')).toHaveLength(1);
      expect(shape('.d-app { --d-bg: #ffffff; }\u00a0')).toHaveLength(1);
      expect(shape(' \t.d-app { --d-bg: #ffffff; }\n ')).toEqual([]);
    });

    it('reads each single-quoted string of the app-look block as written: on one line, letters, digits, space, "-", "_" and "." alone', () => {
      // The comment cut does not know strings: a "/*" inside a font name hid from the check CSS a browser applies.
      // X1 sets --bg on .d-app; X2 closes the rule, paints :root red and hides the page. The string is not read
      // further: whatever it holds beyond the allowed characters is a finding.
      const quoteFindings = (appLook) => findings(fillSkeleton(appLook)).filter((f) => f.startsWith('[frame] app-look opens a single quote') || f.startsWith('[frame] app-look quotes '));
      const quotes = (s) => `[frame] app-look quotes ${JSON.stringify(s)}; between single quotes write only a font name of letters, digits, spaces, "-", "_" and "."`;
      const opens = (s) => `[frame] app-look opens a single quote it does not close on the same line: ${JSON.stringify(s)}; write a font name as 'Inter', both quotes on one line`;
      const rest = 'ui-sans-serif, system-ui, sans-serif';
      const x1 = `.d-app {\n  --d-font: 'Inter/*', x; --bg: red; --d-font: '*/', ${rest};\n}`;
      const x2 = `.d-app {\n  --d-font: 'Inter/*', x; } :root { --bg: red; } body { display: none; } .d-app { --d-font: '*/', ${rest};\n}`;
      expect(quoteFindings(x1)).toEqual([quotes("'Inter/*'"), quotes("'*/'")]);
      expect(quoteFindings(x2)).toEqual([quotes("'Inter/*'"), quotes("'*/'")]);
      // A quote left open ends at the line break, as in CSS; the next line is read afresh.
      expect(quoteFindings(`.d-app {\n  --d-font: 'Inter, ${rest};\n  --d-bg: #ffffff;\n}`)).toEqual([opens(`'Inter, ${rest};\n  --d-bg: #ffffff;`.slice(0, 40))]);
      for (const [name, css] of [[';', "'In;ter'"], ['{ and }', "'In{ter}'"], ['/* and */', "'In/*ter*/'"]]) {
        expect(quoteFindings(`.d-app {\n  --d-font: ${css}, ${rest};\n  --d-bg: #ffffff;\n}`), name).toEqual([quotes(css)]);
      }
      // Every font name the templates, the worked examples and the tests of both skills write passes the [frame]
      // rules, and so do a name in letters of another script and one with a dot (the font list kind is a check of its own).
      for (const font of ['Inter', "'Inter'", "'Segoe UI'", "'SF Pro Text'", "'JetBrains Mono'", "'SF Mono'", "'Kitlinksecret'", "'Fitting Font'", "'メイリオ'", "'Font_2.1-x'"]) {
        expect(findings(fillSkeleton(`.d-app {\n  --d-font: ${font}, ${rest};\n}`)).filter((f) => f.startsWith('[frame]')), font).toEqual([]);
      }
    });

    it('reads the whole --d-font value as one font family list: names split by commas, unquoted or in single quotes', () => {
      // One rule for the value (fontFamilyList): each name unquoted or in single quotes, of letters, digits, spaces,
      // "-" and "_", and a "." inside quotes only; no empty name, no name of spaces alone, no two commas in a row.
      // The quote scan above guards the block as written; this rule guards the value, in the [frame] declaration
      // check and in the font list kind alike. Combining marks are no letters here, so a name that needs one is a finding.
      // An unquoted name starts as a CSS identifier does (not a digit, a hyphen and a digit, or a lone hyphen); quoted, it may.
      const fontFindings = (value) => findings(fillSkeleton(`.d-app {\n  --d-font: ${value};\n}`)).filter((f) => f.startsWith('[frame]') || f.startsWith('[app-look] --d-font'));
      const NOT_A_LIST = "[app-look] --d-font is not a font family list (a name that starts with a digit or a hyphen goes in single quotes: '2Font')";
      for (const value of ["'Inter', ui-sans-serif, system-ui, sans-serif", "'メイリオ', sans-serif", "'Font_2.1-x', sans-serif", "'Segoe UI', 'SF Pro Text', sans-serif", "'JetBrains Mono', 'SF Mono', monospace", "'Kitlinksecret', 'Fitting Font'", 'Segoe UI, sans-serif', 'Inter', "'2Font', sans-serif", "'-1x', sans-serif", '-x, sans-serif', 'Font2, sans-serif']) {
        expect(fontFindings(value), value).toEqual([]);
      }
      for (const value of ["'', sans-serif", "'Inter', , sans-serif", 'Inter,, sans-serif', "'   ', sans-serif", '   , sans-serif', 'Font.1, sans-serif', "'Cafe\u0301', sans-serif", 'Inter,', '2Font, sans-serif', '-1x, sans-serif', '-, sans-serif']) {
        expect(fontFindings(value), JSON.stringify(value)).toContain(NOT_A_LIST);
      }
      // With a quote in the value the [frame] declaration check reads the same rule.
      for (const value of ["'', sans-serif", "'Inter', , sans-serif", "'   ', sans-serif", "'Cafe\u0301', sans-serif", "'Inter', Font.1"]) {
        expect(fontFindings(value).some((f) => f.startsWith('[frame] app-look declares ')), JSON.stringify(value)).toBe(true);
      }
    });

    it('writes --surface-edge on its own last line of the block', () => {
      const look = { bg: '#ffffff', text: '#767676', surface: '#fafafa', subtle: '#f4f4f4' };
      const plan = check.frameLookPlan({ look, colorScheme: 'light' });
      expect(plan.css).toBe(':root {\n  color-scheme: light;\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #767676;\n}');
      expect(blockFindings(withBlock(plan.css), { look, colorScheme: 'light', frameFallback: plan.fallback })).toEqual([]);
      const lined = check.frameLookPlan({ look: { ...look, muted: '#595959', line: '#8c8c8c' } });
      expect(lined.css).toBe(':root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --muted: #595959; --line: #8c8c8c;\n  --surface-edge: #8c8c8c;\n}');
    });
  });

  // A name read from a page, a record or a logo is looked up in a table with no prototype, or by its own keys alone:
  // the inherited names constructor, toString, __proto__ and hasOwnProperty answer as a name the table does not hold,
  // never as a value of Object.prototype and never with a throw. The same tests stand in both test sets.
  describe('the names both design skills look up by their own keys', () => {
    const INHERITED = ['constructor', 'toString', '__proto__', 'hasOwnProperty'];
    const values = () => import(pathToFileURL(path.join(skill, 'scripts/page-values.mjs')).href);
    const findings = (page, survey = null) => check.checkPage(page, { survey }).findings;
    const dirs = [];
    afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

    it('gives an svg element name and an svg attribute name the answer of a name the tables do not hold', async () => {
      const { svgName, safeSvgValue } = await values();
      expect(svgName('lineargradient')).toBe('linearGradient');
      for (const name of INHERITED) {
        expect(svgName(name), name).toBe(name);
        for (const value of ['x(1)', 'url(#a)', 'rgb(0 0 0)', '#000']) {
          expect(safeSvgValue(name, value), `${name}=${value}`).toBe(safeSvgValue('no-such-attribute', value));
        }
      }
    });

    it('names an svg element called constructor in the finding of an end tag that does not close it, run as a command', () => {
      // Its real path: the check does not follow a link on the way, and the system's temporary folder may be one.
      const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'fx-names-')));
      dirs.push(dir);
      const page = path.join(dir, 'page.html');
      writeFileSync(page, '<svg><constructor></b></svg>');
      const run = spawnSync(process.execPath, [path.join(skill, 'scripts/check-proposal.mjs'), page], { encoding: 'utf8' });
      const out = `${run.stdout}${run.stderr}`;
      expect(out).toContain('the end tag </b> inside <constructor> does not close it; close <constructor> with /> or </constructor> before </b>');
      expect(out).not.toContain('native code');
    });

    it('checks an attribute of an inlined logo named by an inherited name like any other name', () => {
      const page = readFileSync(path.join(skill, 'assets/proposals/docs-redesign/r1/proposal.html'), 'utf8');
      const marks = (attr) => {
        const after = page.replace('<path d="M10 10h12v12H10z"/></symbol>', `<path d="M10 10h12v12H10z" ${attr}="x"/></symbol>`);
        expect(after, attr).not.toBe(page);
        return findings(after).filter((f) => f.startsWith('[mark]'));
      };
      const unknown = (name) => [`[mark] the logo definition (svg.brand-defs) carries the attribute ${name}, which an inlined mark may not`];
      expect(marks('nosuchname')).toEqual(unknown('nosuchname'));
      // Attribute names are read in lower case, as a browser reads them.
      for (const name of INHERITED) expect(marks(name), name).toEqual(unknown(name.toLowerCase()));
    });

    it('reads a --d- name of the page against the look record by the record\'s own keys alone', () => {
      const own = (key) => findings(fillSkeleton(`.d-app { --d-${key}: #000000; }`), { look: { bg: '#ffffff' } }).filter((f) => f.includes(`--d-${key} `));
      expect(own('nosuchname').some((f) => /^\[app-look\] --d-nosuchname is not in /.test(f))).toBe(true);
      for (const name of INHERITED) expect(own(name), name).toEqual(own('nosuchname').map((f) => f.replaceAll('nosuchname', name)));
    });
  });
});

describe('the placement check on a hostile page', () => {
  // The placement check reads the parsed nodes: the frame-look block's own opening tag must start where the
  // frame block's closing tag ends, with only white space between, so neither a decoy tag in an attribute value or
  // a comment nor the spelling of the real opening tag changes the answer. A page that repeats the frame block's
  // opening tag with no closing tag in reach (in a comment, say) made the unanchored regex of the first reading
  // backtrack over every repeat, and the work grew with the square of the page's size; the read is one slice now.
  it('takes a correctly placed block whatever the spelling of its opening tag', () => {
    // A browser reads <STYLE id='frame-look'> and <style id=frame-look> as the same block; the regex of the
    // earlier reading took only <style id="frame-look" and gave a placement finding for a block in its place.
    const folder = path.join(skill, 'assets/proposals/account-settings/r1');
    const base = readFileSync(path.join(folder, 'proposal.html'), 'utf8');
    const survey = JSON.parse(readFileSync(path.join(folder, 'survey.json'), 'utf8'));
    const findings = (page) => check.checkPage(page, { survey }).findings;
    expect(findings(base)).toEqual([]);
    const MISPLACED = '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block';
    for (const tag of ["<STYLE id='frame-look'>", '<style id=frame-look>', '<style\n  id = "frame-look" >']) {
      expect(base.split('<style id="frame-look">')).toHaveLength(2);
      const page = base.replace('<style id="frame-look">', tag);
      expect(findings(page), tag).toEqual([]);
      // The same block moved after the draw block is still out of place.
      const block = /<style id="frame-look">[^<]*<\/style>\n?/.exec(base)[0];
      const moved = base.replace(block, '').replace('</head>', `${block.replace('<style id="frame-look">', tag)}</head>`);
      expect(findings(moved), tag).toContain(MISPLACED);
    }
  });

  it('checks the placement in time linear in the page size, with a page of repeated frame openers', { timeout: 30_000 }, () => {
    const base = withBlock(FULL_CSS);
    expect(base.includes('<style id="frame-look">')).toBe(true);
    const hostile = base.replace('<style id="frame-look">', `<!--${'<style id="frame">'.repeat(100000)}--><style id="frame-look">`);
    // A look with the base pair: the block is read against a record that fills groups, so the placement check runs.
    const survey = { look: { bg: '#ffffff', text: '#171717' } };
    const started = Date.now();
    const found = check.checkPage(hostile, { survey }).findings;
    const taken = Date.now() - started;
    expect(found).toContain('[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block');
    // The page (about 1.7 MB, a hundred thousand openers) checks in seconds; the quadratic reading took minutes.
    expect(taken, `${taken} ms for ${hostile.length} bytes of page`).toBeLessThan(10_000);
  });

  it('is not fooled by a decoy frame block inside an attribute value', () => {
    // The decoy satisfies an indexOf of the opening tag and an indexOf of the closing tag, so the old
    // read placed the block right after a frame block that is not there; the real frame-look block sits
    // at the end of the body, and the placement finding must name it. The page is built by replacing the
    // real block with its own full text, never by a lazy regex over the whole page: the lazy
    // `/<style id="frame-look">[\s\S]*?<\/style>/` started its match at the decoy inside the attribute
    // value and ran to the real block's closing tag, deleting the real block and leaving the page
    // malformed, so the finding came from the mangled page and not from the decoy (item 11 of
    // ocr-palette-149-r2).
    const decoy = `<html lang="en" data-x='<style id="frame"></style><style id="frame-look">'>`;
    const realBlock = `<style id="frame-look">\n${FULL_CSS}\n</style>`;
    // A correctly placed block beside the decoy: the decoy changes nothing, no finding (the case the old
    // test never had).
    expect(blockFindings(withBlock(FULL_CSS).replace('<html lang="en">', decoy), { look: FULL })).toEqual([]);
    // The real block moved to the end of the body: the placement finding, with the decoy and without it.
    const moveBlockToEnd = (page) => page.replace(realBlock, '').replace('</body>', `${realBlock}\n</body>`);
    const withDecoy = moveBlockToEnd(withBlock(FULL_CSS).replace('<html lang="en">', decoy));
    expect(blockFindings(withDecoy, { look: FULL })).toEqual([
      '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block',
    ]);
    const plain = moveBlockToEnd(withBlock(FULL_CSS));
    expect(blockFindings(plain, { look: FULL })).toEqual([
      '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block',
    ]);
    // Both pages are whole: each still carries exactly one frame-look block, and the moved block is
    // found by its full text where the move put it.
    expect((withDecoy.match(new RegExp(realBlock.replaceAll(/[$()*+.?[\\\]^{|]/g, '\\$&'), 'g')) ?? []).length).toBe(1);
    expect((plain.match(new RegExp(realBlock.replaceAll(/[$()*+.?[\\\]^{|]/g, '\\$&'), 'g')) ?? []).length).toBe(1);
  });
});

describe('the app-look values compared with the record', () => {
  it('folds only ASCII white space around a comma: a no-break space there is a different value', () => {
    const findings = (value) => check.checkPage(fillSkeleton(`.d-app { --d-font: ${value}; }`), { survey: { look: { font: 'Inter, sans-serif' } } }).findings.filter((f) => f.startsWith('[app-look]'));
    for (const value of ['Inter, sans-serif', 'Inter , sans-serif', 'Inter,sans-serif', 'Inter ,\tsans-serif']) expect(findings(value), JSON.stringify(value)).toEqual([]);
    // A no-break or an ideographic space is no space of the font list rule either (fontFamilyList), so such a
    // value is also no font family list.
    for (const value of ['Inter\u00a0, sans-serif', 'Inter,\u00a0sans-serif', 'Inter\u3000,sans-serif']) {
      expect(findings(value), JSON.stringify(value)).toEqual(["[app-look] --d-font is not a font family list (a name that starts with a digit or a hyphen goes in single quotes: '2Font')", `[app-look] --d-font is ${JSON.stringify(value)} but survey.json gives Inter, sans-serif; use the survey value or give the reason in a comment beside it (/* why: ... */)`]);
    }
  });
});
