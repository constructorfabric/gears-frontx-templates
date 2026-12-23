/**
 * The two scripts of the frontx-design-proposal skill and the hover of its page:
 * - survey-app.mjs against a small app with Home and Docs written into a temp
 *   folder (tests/proposal-fixture.mjs), whose survey is the worked example's
 *   survey.json;
 * - survey-app.mjs against a top header app that styles itself
 *   (tests/proposal-fixture.mjs): the screens it shows, its chrome and its
 *   own page values over the kit's; screens with the same presentation order
 *   come out in the UTF-16 code unit order of their routes, not the locale's;
 * - check-proposal.mjs on the worked example (r1 replaced, r2 awaiting, the
 *   r2 record selected) and on broken copies, one per finding kind, a pin
 *   number that is not digits included; the page parts have their own file,
 *   proposal-parts.test.mjs;
 * - the hover of the skeleton's frame script on a pin numbered 1": its
 *   selectors escape the number, so the pin and its note light up.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import './replace-or-fail.mjs';
import { expectLinear } from './linear-time.mjs';
import { writeProposalApp, writeTopApp } from './proposal-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const example = path.join(skill, 'assets/proposals/team-tasks');
const survey = await import(pathToFileURL(path.join(skill, 'scripts/survey-app.mjs')).href);
const { parseCssRules } = survey;
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);

const temps = [];
const tempDir = () => {
  // The real path: checkTarget refuses a path through a link, and on macOS the temp folder lies under one (/var).
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), 'fx-proposal-'));
  temps.push(dir);
  return dir;
};
afterAll(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });

const silent = () => {
  const out = [];
  return { out, io: { log: (line) => out.push(line), error: (line) => out.push(line) } };
};

// Gives both screens of a top header app the same presentation order, so the route tie-break decides.
const withRoutes = (root, edits) => {
  for (const [rel, route] of Object.entries(edits)) {
    const file = path.join(root, rel);
    const data = JSON.parse(readFileSync(file, 'utf8'));
    data.extensions = data.extensions.map((x) => ({ ...x, route, presentation: { ...x.presentation, order: 10 } }));
    writeFileSync(file, JSON.stringify(data, null, 2));
  }
  return root;
};

describe('survey-app.mjs', () => {
  const app = writeProposalApp(tempDir());

  it('finds the screens in menu order with their kit components, skipping blanks and tests', () => {
    const result = survey.survey(app);
    expect(result.screens.map((s) => [s.order, s.label, s.route])).toEqual([[10, 'Home', '/home'], [20, 'Docs', '/docs']]);
    expect(result.screens[0].kitComponents).toEqual(['Button', 'Card', 'CardContent', 'CardHeader', 'CardTitle']);
    expect(result.screens[1].kitComponents).not.toContain('Dialog');
    expect(result.screens[1].source).toEqual(['src-app/mfe_packages/team-mfe/src/screens/docs/']);
  });

  // The routes here are upper and lower case letters on purpose: localeCompare sorts 'a' before 'B',
  // UTF-16 code units sort 'B' (U+0042) before 'a' (U+0061), whichever screen holds which route.
  it('orders screens with the same order by the UTF-16 code units of their routes, not by the locale', () => {
    const result = survey.survey(withRoutes(writeTopApp(tempDir()), {
      'src-app/mfe_packages/home-mfe/mfe.json': '/a',
      'src-app/mfe_packages/docs-mfe/mfe.json': '/B',
    }));
    expect(result.screens.map((s) => s.route)).toEqual(['/B', '/a']);
  });

  it('orders screens with the same order by their routes whichever package holds which route', () => {
    const result = survey.survey(withRoutes(writeTopApp(tempDir()), {
      'src-app/mfe_packages/home-mfe/mfe.json': '/B',
      'src-app/mfe_packages/docs-mfe/mfe.json': '/a',
    }));
    expect(result.screens.map((s) => s.route)).toEqual(['/B', '/a']);
  });

  it('reports services, mocks, design files, navigation and the app name', () => {
    const result = survey.survey(app);
    expect(result.services.map((s) => s.name)).toEqual(['AccountsApiService', 'DocsApiService']);
    expect(result.mocks).toHaveLength(2);
    expect(result.designFiles).toEqual(['DESIGN.md']);
    expect([result.nav, result.appName]).toEqual(['side', 'Team Hub']);
  });

  it('draws the phone of a side menu whose layout CSS keeps a collapsed width below the phone breakpoint as an icon rail, not a menu button', () => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), '@media (max-width: 767.98px) {\n  .menuSlot { width: 3.5rem; }\n}\n');
    const result = survey.survey(rail);
    expect(result.chrome.phone).toBe('icon-rail');
    expect(result.chrome.sources.phone).toContain('3.5rem');
    expect(result.chrome.sources.phone).toContain('Layout.module.css');
    expect(result.variants.phone).toBe('d-side d-side--rail d-active--filled');
    // The drawing kit holds the block the survey names: the drawing-kit classes exist and a block fragment shows them.
    const blocks = readFileSync(path.join(skill, 'templates/draw/blocks.html'), 'utf8');
    expect(blocks).toContain('d-side--rail');
  });

  // The rail rule may carry a state of the menu itself: an attribute selector
  // or a functional pseudo-class names no second element, so the rule still
  // draws the icon rail. The argument of a functional pseudo-class may hold
  // another functional pseudo-class of its own. A pseudo-element check reads
  // the selector without its attribute selectors, so a value of an attribute
  // that holds a pseudo-element name or a double colon is no pseudo-element.
  it.each([
    ['.menuSlot[data-collapsed] { width: 3.5rem; }', 'the menu slot with a collapsed state attribute'],
    ['.menuSlot:not(.open) { width: 3.5rem; }', 'the menu slot outside its open state'],
    ['.menuSlot:not(:is(.a) .b) { width: 3.5rem; }', 'the menu slot outside a state whose argument holds a state of its own'],
    ['.menuSlot[data-label="a::b"] { width: 3.5rem; }', 'the menu slot with an attribute whose value holds a double colon'],
    ['.menuSlot[title=":before"] { width: 3.5rem; }', 'the menu slot with an attribute whose value holds a pseudo-element name'],
  ])('draws the icon rail when the only narrow rule below the phone breakpoint styles %s', (rule, what) => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), `@media (max-width: 767.98px) {\n  ${rule}\n}\n`);
    const result = survey.survey(rail);
    expect(result.chrome.phone, what).toBe('icon-rail');
    expect(result.chrome.sources.phone).toContain('3.5rem');
  });

  // The rail rule may name the menu inside a selector list: the rule counts
  // when any selector of the list names the menu by itself, and the survey
  // names that selector, not the first of the list. A comma inside
  // parentheses or an attribute selector is no list separator.
  it.each([
    ['.menuIcon, .menuSlot { width: 3.5rem; }', '.menuSlot', 'a list whose second selector names the menu'],
    ['.menuSlot, .sidebar { width: 3.5rem; }', '.menuSlot', 'a list whose first selector names the menu'],
    ['.menuSlot:not(.open, .wide) { width: 3.5rem; }', '.menuSlot:not(.open, .wide)', 'a menu state whose argument holds a comma'],
  ])('draws the icon rail when %s, and names the selector that names the menu', (rule, named, what) => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), `@media (max-width: 767.98px) {\n  ${rule}\n}\n`);
    const result = survey.survey(rail);
    expect(result.chrome.phone, what).toBe('icon-rail');
    expect(result.chrome.sources.phone, what).toContain(`${named} width 3.5rem`);
  });

  it('keeps the menu button when no selector of the list names the menu', () => {
    const notRail = writeProposalApp(tempDir());
    writeFileSync(path.join(notRail, 'src-app/app/layout/Layout.module.css'), '@media (max-width: 767.98px) {\n  .menuIcon, .sidebar { width: 3.5rem; }\n}\n');
    const result = survey.survey(notRail);
    expect(result.chrome.phone).toBe('menu-button');
  });

  // A max-width condition counts toward the phone only where it holds on a screen at the 390 px window: a media
  // type other than screen or all, or a not, can keep it false there, and a nested @media adds a condition of its
  // own: both max-widths hold only up to the smaller one, and a nested condition read no further holds nowhere known.
  // A comma list or a max-width the survey cannot read leaves the condition uncertain, so the menu button stays.
  it.each([
    ['a max-width of the print media type', '@media print and (max-width: 800px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a max-width the not turns over', '@media not screen and (max-width: 800px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a nested max-width false at the phone width', '@media (max-width: 800px) {\n  @media (max-width: 300px) {\n    .menuSlot { width: 3.5rem; }\n  }\n}\n'],
    ['a nested print max-width', '@media (max-width: 800px) {\n  @media print and (max-width: 600px) {\n    .menuSlot { width: 3.5rem; }\n  }\n}\n'],
    ['a nested condition with no max-width', '@media (max-width: 800px) {\n  @media (orientation: landscape) {\n    .menuSlot { width: 3.5rem; }\n  }\n}\n'],
    ['a nested condition whose second max-width is false at the phone width', '@media (max-width: 800px) {\n  @media (max-width: 600px) and (max-width: 300px) {\n    .menuSlot { width: 3.5rem; }\n  }\n}\n'],
    ['a condition whose second max-width is false at the phone width', '@media (max-width: 800px) and (max-width: 300px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['an outer max-width false at the phone width around a wider one', '@media (max-width: 300px) {\n  @media (max-width: 800px) {\n    .menuSlot { width: 3.5rem; }\n  }\n}\n'],
    ['a comma list of max-widths', '@media (max-width: 800px), (max-width: 300px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a comma list whose every max-width holds at the phone width', '@media (max-width: 800px), (max-width: 600px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a second max-width with white space before its colon', '@media (max-width: 800px) and (max-width : 300px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a second max-width in rem with no leading zero', '@media (max-width: 800px) and (max-width: .5rem) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a smaller max-width before a wider one', '@media (max-width: 300px) and (max-width: 800px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a max-width beside a width range', '@media (max-width : 800px) and (width = 320px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a max-width beside an orientation', '@media (max-width : 800px) and (orientation: landscape) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a max-width with text after its unit', '@media (max-width : 800px-extra) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['two max-widths joined by or', '@media ((max-width: 800px) or (max-width: 600px)) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a max-width with white space between its number and unit', '@media (max-width: 800 px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['a second max-width after an and with no white space on either side', '@media (max-width: 800px)and(max-width: 600px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['two ungrouped max-widths joined by or', '@media (max-width: 800px) or (max-width: 600px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
  ])('keeps the menu button when the narrow menu rule stands under %s', (what, css) => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), css);
    expect(survey.survey(app).chrome.phone, what).toBe('menu-button');
  });

  it.each([
    ['@media screen and (max-width: 767.98px)', 'the screen media type'],
    ['@media only screen and (max-width: 767.98px)', 'only screen'],
    ['@media all and (max-width: 767.98px)', 'the all media type'],
    ['@media (max-width : 800px)', 'white space before the colon'],
    ['@media only screen and (max-width: 47.99rem)', 'only screen and a width in rem'],
  ])('draws the icon rail when the narrow menu rule stands under %s', (condition, what) => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), `${condition} {\n  .menuSlot { width: 3.5rem; }\n}\n`);
    expect(survey.survey(rail).chrome.phone, what).toBe('icon-rail');
  });

  it.each([
    ['a nested max-width that holds at the phone width', '@media (max-width: 800px) {\n  @media (max-width: 600px) {\n    .menuSlot { width: 3.5rem; }\n  }\n}\n'],
    ['a nested max-width wider than the outer one', '@media (max-width: 600px) {\n  @media screen and (max-width: 800px) {\n    .menuSlot { width: 3.5rem; }\n  }\n}\n'],
    ['two max-widths that both hold at the phone width', '@media (max-width: 600px) and (max-width: 800px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
    ['two max-widths with no white space before their and', '@media (max-width:800px)and (max-width:600px) {\n  .menuSlot { width: 3.5rem; }\n}\n'],
  ])('draws the icon rail when the narrow menu rule stands under %s', (what, css) => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), css);
    expect(survey.survey(rail).chrome.phone, what).toBe('icon-rail');
  });

  // A conditional block at-rule (@supports, @container) inside a max-width @media may be false on the phone, so its
  // rules hold no max-width the survey knows; an at-rule the survey does not name holds none either. An unconditional
  // one (@layer) keeps the max-width of the @media outside it. The @foo case also passes before the frame max change,
  // so it proves nothing about that change; it stays as a guard.
  it.each([
    ['a @supports whose condition may be false', '@media (max-width: 800px) {\n  @supports (display: nonexistent) {\n    .menuSlot { width: 56px; }\n  }\n}\n'],
    ['a @container whose condition may be false', '@media (max-width: 800px) {\n  @container (min-width: 2000px) {\n    .menuSlot { width: 56px; }\n  }\n}\n'],
    ['an at-rule the survey does not name', '@media (max-width: 800px) {\n  @foo {\n    .menuSlot { width: 56px; }\n  }\n}\n'],
  ])('keeps the menu button when the narrow menu rule stands in %s inside a max-width @media', (what, css) => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), css);
    expect(survey.survey(app).chrome.phone, what).toBe('menu-button');
  });

  it('draws the icon rail when the narrow menu rule stands in a @layer inside a max-width @media', () => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), '@media (max-width: 800px) {\n  @layer base {\n    .menuSlot { width: 56px; }\n  }\n}\n');
    expect(survey.survey(rail).chrome.phone).toBe('icon-rail');
  });

  // Starting styles do not apply to the after-change style (CSS Transitions Level 2, section 3.3), so a width inside
  // @starting-style neither draws the rail nor competes with one.
  it('draws the icon rail when a wider menu width stands only in a @starting-style inside the max-width @media', () => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), '@media(max-width:800px){.menuSlot{width:56px}@starting-style{.menuSlot{width:240px}}}');
    expect(survey.survey(rail).chrome.phone).toBe('icon-rail');
  });

  it('keeps the menu button when the only narrow menu width stands in a @starting-style inside the max-width @media', () => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), '@media(max-width:800px){@starting-style{.menuSlot{width:56px}}}');
    expect(survey.survey(app).chrome.phone).toBe('menu-button');
  });

  // A block nested in a rule (@starting-style, &:hover, ...) styles another state or another element, so its
  // declarations are not the rule's own: only the text directly in the rule, on either side of every nested
  // block, says what the rule itself sets.
  it.each([
    ['a nested @starting-style before the own width', '@media(max-width:800px){.menuSlot{width:56px;@starting-style{width:240px}}}'],
    ['the own width after a nested @starting-style', '@media(max-width:800px){.menuSlot{@starting-style{width:240px}width:56px}}'],
    ['a nested &:hover after the own width', '@media(max-width:800px){.menuSlot{width:56px;&:hover{width:240px}}}'],
    ['a nested &:hover before the own width', '@media(max-width:800px){.menuSlot{&:hover{width:240px}width:56px}}'],
    ['a nested block inside the nested &:hover', '@media(max-width:800px){.menuSlot{width:56px;&:hover{width:240px;&.open{color:red}}}}'],
  ])('draws the icon rail when the narrow menu rule holds a wider width only in %s', (what, css) => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), css);
    expect(survey.survey(rail).chrome.phone, what).toBe('icon-rail');
  });

  // The doc block of parseCssRules says what a block nested in a rule does, so a reader of the parser learns
  // where the nested text goes without reading the body.
  it('says in its doc block that a block nested in a rule styles another state or another element', () => {
    const source = readFileSync(path.join(skill, 'scripts/survey-app.mjs'), 'utf8');
    const at = source.indexOf('export function parseCssRules');
    // The doc block is wrapped; the joins are undone before the sentences are read.
    const doc = source.slice(source.lastIndexOf('/**', at), at).replaceAll('\n * ', ' ');
    expect(doc).toContain('block nested in a rule styles another state or another element');
    expect(doc).toContain("its declarations are not the rule's own and are dropped without a skip entry");
  });

  // The scan of a file with a nested block in every rule stays linear in the file's length: the own text of a
  // rule is gathered in one pass, each character read once.
  it('reads a file of rules with nested blocks in linear time', () => {
    const withBlocks = (n) => parseCssRules(`${Array.from({ length: n }, (_, i) => `.m${i}{width:56px;@starting-style{width:240px}&:hover{width:64px}}`).join('')}`).length;
    expectLinear(withBlocks, 4000, 'a file of rules with a nested block in each');
  });

  // Another rule for the same menu selector that holds on the phone and sets a width no rail has may win the cascade,
  // so the survey draws no rail, in either order. One rail rule alone still draws it.
  it.each([
    ['the rail width first', '@media (max-width: 800px) {\n  .menuSlot { width: 56px; }\n  .menuSlot { width: 240px; }\n}\n'],
    ['the wide width first', '@media (max-width: 800px) {\n  .menuSlot { width: 240px; }\n  .menuSlot { width: 56px; }\n}\n'],
  ])('keeps the menu button when two phone rules set the menu width, %s', (what, css) => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), css);
    expect(survey.survey(app).chrome.phone, what).toBe('menu-button');
  });

  it('draws the icon rail from one phone rule that sets the menu width to 56px', () => {
    const rail = writeProposalApp(tempDir());
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), '@media (max-width: 800px) {\n  .menuSlot { width: 56px; }\n}\n');
    expect(survey.survey(rail).chrome.phone).toBe('icon-rail');
  });

  // Every selector of a list that names the menu by itself competes, not only the first one, so the place of the
  // menu selector in the list changes nothing.
  it.each([
    ['the menu selector last', '.nav, .menuSlot'],
    ['the menu selector first', '.menuSlot, .nav'],
  ])('keeps the menu button when a wide phone rule names the menu in a list, %s', (what, list) => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), `@media (max-width: 800px) {\n  .menuSlot { width: 56px; }\n  ${list} { width: 240px; }\n}\n`);
    expect(survey.survey(app).chrome.phone, what).toBe('menu-button');
  });

  // A class of a CSS Module is local to its file, so a wide rule for the same class name in another module styles
  // another element and does not compete with the rail of the layout file.
  it('draws the icon rail when another CSS Module sets a wide width for its own class of the same name', () => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), '@media (max-width: 800px) {\n  .menuSlot { width: 56px; }\n}\n');
    writeFileSync(path.join(app, 'src-app/app/layout/Panel.module.css'), '@media (max-width: 800px) {\n  .menuSlot { width: 240px; }\n}\n');
    const result = survey.survey(app);
    expect(result.chrome.phone).toBe('icon-rail');
    expect(result.chrome.sources.phone).toContain('Layout.module.css .menuSlot width 56px');
  });

  // A selector with a wide phone width loses its rail, but another menu selector with only a rail width still draws
  // it, whatever the order of the rules.
  it.each([
    ['the rail of .menuSlot first', '.menuSlot { width: 56px; }\n  .nav { width: 56px; }\n  .nav { width: 240px; }'],
    ['the rail of .menuSlot last', '.nav { width: 56px; }\n  .nav { width: 240px; }\n  .menuSlot { width: 56px; }'],
  ])('draws the icon rail from .menuSlot when .nav also has a wide phone width, %s', (what, rules) => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), `@media (max-width: 800px) {\n  ${rules}\n}\n`);
    const result = survey.survey(app);
    expect(result.chrome.phone, what).toBe('icon-rail');
    expect(result.chrome.sources.phone, what).toContain('.menuSlot width 56px');
  });

  // A file of 150000 menu rules, under the 1 MiB read cap, is read without spreading its rules into one call, and
  // its rail is still found.
  it('reads a layout file of 150000 phone menu rules without throwing and finds its rail', () => {
    const app = writeProposalApp(tempDir());
    const css = `@media (max-width: 800px) {${'.nav{}'.repeat(150000)}.menuSlot{width:56px}}`;
    expect(css.length).toBeLessThan(1024 * 1024);
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), css);
    const result = survey.survey(app);
    expect(result.chrome.phone).toBe('icon-rail');
    expect(result.chrome.sources.phone).toContain('.menuSlot width 56px');
  });

  // The selector's functional arguments go in one pass, so a selector nested 32000 levels deep is read at once; the
  // old repeated innermost-pair removal took several seconds here. The bar is far above a normal run, which takes
  // well under a second, so the test does not fail under load.
  it('reads a menu selector with 32000 nested :is() levels quickly', () => {
    const app = writeProposalApp(tempDir());
    const deep = `.menuSlot${':is('.repeat(32000)}.open${')'.repeat(32000)}`;
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), `@media (max-width: 800px) {\n  ${deep} { width: 56px; }\n}\n`);
    const started = performance.now();
    const result = survey.survey(app);
    const took = performance.now() - started;
    expect(result.chrome.phone).toBe('icon-rail');
    expect(took, 'milliseconds for the survey').toBeLessThan(2000);
  });

  it('draws the icon rail from the stock template-shell layout CSS', () => {
    const rail = writeProposalApp(tempDir());
    const stock = readFileSync(path.join(here, '../../template-shell/src-app/app/layout/Layout.module.css'), 'utf8');
    expect(stock).toContain('@media (max-width: 767.98px)');
    writeFileSync(path.join(rail, 'src-app/app/layout/Layout.module.css'), stock);
    const result = survey.survey(rail);
    expect(result.chrome.phone).toBe('icon-rail');
    expect(result.chrome.sources.phone).toContain('below 767.98 px');
  });

  // The bound is matched by one anchored pattern with no nested quantifier, so a long run of digits before a unit the
  // survey does not read fails at once. The bar is far above a normal run, which takes a few milliseconds.
  it('rejects a max-width of 20000 digits before an unsupported unit quickly', () => {
    const app = writeProposalApp(tempDir());
    writeFileSync(path.join(app, 'src-app/app/layout/Layout.module.css'), `@media (max-width: ${'9'.repeat(20000)}vw) {\n  .menuSlot { width: 3.5rem; }\n}\n`);
    const started = performance.now();
    const result = survey.survey(app);
    const took = performance.now() - started;
    expect(result.chrome.phone).toBe('menu-button');
    expect(took, 'milliseconds for the survey').toBeLessThan(200);
  });

  it('keeps the menu button for a side menu with no collapsed width of its own below the phone breakpoint', () => {
    const wide = writeProposalApp(tempDir());
    writeFileSync(path.join(wide, 'src-app/app/layout/Layout.module.css'), '@media (max-width: 767.98px) {\n  .menuSlot { width: 240px; }\n}\n');
    const result = survey.survey(wide);
    expect(result.chrome.phone).toBe('menu-button');
  });

  // The rail read names the menu element itself: a small element inside the
  // menu (an icon, a link, a badge) or another panel (the stock shell's
  // sidebar is the right-hand panel) with a narrow width of its own is no
  // rail, and the phone keeps the menu button. A pseudo-element of the menu
  // (a double-colon one, or the legacy single-colon name) draws no element of
  // its own in the layout, so it is no rail either.
  it.each([
    ['.navLink svg { width: 20px; }', 'a link inside the menu'],
    ['.menuIcon { width: 1.5rem; }', 'the menu\'s icon'],
    ['.navBadge { width: 1.5rem; }', 'a badge inside the menu'],
    ['.sidebar { width: 3.5rem; }', 'the right-hand panel'],
    ['.nav~.menu { width: 3.5rem; }', 'a sibling of the menu'],
    ['.nav+.menu { width: 3.5rem; }', 'the menu that follows another element'],
    ['.menuSlot::before { width: 3.5rem; }', 'the menu slot before its content'],
    ['.menuSlot::after { width: 3.5rem; }', 'the menu slot after its content'],
    ['.menuSlot:before { width: 3.5rem; }', 'the menu slot before its content, the legacy single-colon name'],
    ['.menuSlot:first-letter { width: 3.5rem; }', 'the menu slot first letter, the legacy single-colon name'],
  ])('keeps the menu button when the only narrow rule below the phone breakpoint styles %s', (rule, what) => {
    const notRail = writeProposalApp(tempDir());
    writeFileSync(path.join(notRail, 'src-app/app/layout/Layout.module.css'), `@media (max-width: 767.98px) {\n  ${rule}\n}\n`);
    const result = survey.survey(notRail);
    expect(result.chrome.phone, what).toBe('menu-button');
  });

  it('reads a width that carries !important as the rail it is', () => {
    const forced = writeProposalApp(tempDir());
    writeFileSync(path.join(forced, 'src-app/app/layout/Layout.module.css'), '@media (max-width: 767.98px) {\n  .menuSlot { width: 3.5rem !important; }\n}\n');
    const result = survey.survey(forced);
    expect(result.chrome.phone).toBe('icon-rail');
    expect(result.chrome.sources.phone).toContain('3.5rem');
    expect(result.chrome.sources.phone).toContain('Layout.module.css');
  });

  it('folds the header links of a top header app into a menu button when they cannot fit a 390 px row', () => {
    const wide = writeTopApp(tempDir());
    for (const [rel, label] of [['src-app/mfe_packages/home-mfe/mfe.json', 'Operations overview'], ['src-app/mfe_packages/docs-mfe/mfe.json', 'Customer billing statements']]) {
      const file = path.join(wide, rel);
      writeFileSync(file, readFileSync(file, 'utf8').replaceOrFail(/"label": "[^"]+"/, `"label": "${label}"`));
    }
    const result = survey.survey(wide);
    expect(result.chrome.phone).toBe('menu-button');
    expect(result.chrome.sources.phone).toContain('390 px row');
    // The burger header carries no links, so it takes no active-link variant.
    expect(result.variants.phone).toBe('d-top');
  });

  it('resolves the look through the theme first, then the kit scope of its appearance', () => {
    const { look, lookSources, unresolved } = survey.survey(app);
    expect(lookSources.themeId).toBe('default');
    expect(look.bg).toBe('#f1f5f9');
    expect(look['nav-bg']).toBe('#0f172a');
    expect(look['nav-text']).toBe('color-mix(in oklab, #f1f5f9 70%, #0f172a)');
    // Kit sizes in rem become drawn pixels by the scale rule: 20 px is drawn at 16, 10 and 12 px stay.
    expect([look.radius, look.h1, look.small]).toEqual(['10px', '16px', '12px']);
    expect(unresolved).toEqual([]);
  });

  it('matches the worked example survey.json', () => {
    const saved = JSON.parse(readFileSync(path.join(example, 'r1/survey.json'), 'utf8'));
    expect({ ...survey.survey(app), project: '.' }).toEqual(saved);
  });

  it('prints "unresolved" and exits 1 when a value cannot be found', () => {
    const bare = tempDir();
    writeFileSync(path.join(bare, 'index.html'), '<title>Bare</title>');
    const { out, io } = silent();
    expect(survey.main(['--project', bare, '--json'], io)).toBe(1);
    const result = JSON.parse(out.join('\n'));
    expect(result.look.bg).toBe(survey.UNRESOLVED);
    expect(result.appLookCss).toContain('/* --d-bg: unresolved, read ');
  });

  it('exits 0 on the full app, prints --help, and exits 2 on a bad flag or folder', () => {
    expect(survey.main(['--project', app], silent().io)).toBe(0);
    const help = silent();
    expect(survey.main(['--help'], help.io)).toBe(0);
    expect(help.out.join('\n')).toContain('usage: node survey-app.mjs');
    expect(survey.main(['--nope'], silent().io)).toBe(2);
    expect(survey.main(['--project', path.join(app, 'missing')], silent().io)).toBe(2);
  });
});

describe('check-proposal.mjs on the worked examples', () => {
  it.each(['team-tasks/r1', 'team-tasks/r2', 'account-settings/r1', 'docs-redesign/r1', 'invite-teammate/r1'])('finds the revision folder %s clean: page, survey and record', (dir) => {
    expect(check.checkTarget(path.join(skill, 'assets/proposals', dir))).toEqual([]);
  });

  it('keeps r1 as replaced and r2 as awaiting selection, naming r1', () => {
    expect(readFileSync(path.join(example, 'r1/CHOICE.md'), 'utf8')).toMatch(/^- Status: replaced$/m);
    const r2 = readFileSync(path.join(example, 'r2/CHOICE.md'), 'utf8');
    expect(r2).toMatch(/^- Status: awaiting selection$/m);
    expect(r2).toMatch(/^- Replaces: r1$/m);
  });

  it('keeps the survey of both revisions the same', () => {
    expect(readFileSync(path.join(example, 'r2/survey.json'), 'utf8')).toBe(readFileSync(path.join(example, 'r1/survey.json'), 'utf8'));
  });

  it('finds the selected record clean', () => {
    const text = readFileSync(path.join(example, 'CHOICE.selected.md'), 'utf8');
    expect(text).toMatch(/^- Status: selected$/m);
    expect(check.checkChoice(text, { options: [], pageId: 'team-tasks', revision: 'r2' })).toEqual([]);
  });

  it('flags the unfilled CHOICE.md template', () => {
    const findings = check.checkChoice(readFileSync(path.join(skill, 'templates/CHOICE.md'), 'utf8'));
    expect(findings.some((f) => f.includes('placeholder'))).toBe(true);
  });

  it('runs as a command: the check prints its last line and exits 0, the survey prints its usage', () => {
    const run = (script, args) => spawnSync(process.execPath, [path.join(skill, 'scripts', script), ...args], { encoding: 'utf8' });
    const checked = run('check-proposal.mjs', [path.join(example, 'r1')]);
    expect([checked.status, checked.stdout.trim().split('\n').at(-1)]).toEqual([0, 'clean: 0 findings']);
    const help = run('survey-app.mjs', ['--help']);
    expect([help.status, help.stdout.split('\n')[0]]).toEqual([0, 'usage: node survey-app.mjs [--project <root>] [--json] [--out <file>] [--request <text>]']);
  });

  it('exits 0 clean, 1 with findings, 2 on bad input', () => {
    expect(check.main([path.join(example, 'r1')], silent().io)).toBe(0);
    expect(check.main([path.join(skill, 'templates/proposal.html')], silent().io)).toBe(1);
    expect(check.main([], silent().io)).toBe(2);
    expect(check.main(['--x', 'y'], silent().io)).toBe(2);
    expect(check.main([path.join(example, 'nope')], silent().io)).toBe(2);
  });
});

describe('check-proposal.mjs on broken copies', () => {
  const page = readFileSync(path.join(example, 'r1/proposal.html'), 'utf8');
  const choice = readFileSync(path.join(example, 'r1/CHOICE.md'), 'utf8');
  // The record the page was drawn from: the frame-look block the page carries is read against it, as a
  // revision folder check reads the record beside the page.
  const record = JSON.parse(readFileSync(path.join(example, 'r1/survey.json'), 'utf8'));
  const kinds = (html) => check.checkPage(html, { survey: record }).findings;
  const swap = (from, to) => {
    expect(page.includes(from), from).toBe(true);
    return page.replaceOrFail(from, to);
  };

  it.each([
    ['external', 'points outside the page', swap('</main>', '<img src="https://example.org/x.png"></main>')],
    ['external', 'url("x.png")', swap('</main>', '<span style="background: url(x.png)"></span></main>')],
    ['frame', 'the draw block differs', swap('.d-app, .d-app * { box-sizing: border-box; }', '.d-app, .d-app * { box-sizing: content-box; }')],
    ['frame', 'only --d-* properties', swap('--d-nav-text: color-mix(in oklab, #f1f5f9 70%, #0f172a);', '--d-nav-text: color-mix(in oklab, #f1f5f9 70%, #0f172a); color: red;')],
    ['sections', 'required section #asked is missing', swap('<section class="sec" id="asked">', '<section class="sec" id="asked-x">')],
    ['sections', 'sections out of order', page.replaceOrFail(/(<section class="sec" id="place">[\s\S]*?<\/section>\n\n)(<section class="sec" id="how">)/, '$2').replaceOrFail('<section class="sec" id="built">', (m) => `${page.match(/<section class="sec" id="place">[\s\S]*?<\/section>\n\n/)[0]}${m}`)],
    ['head', 'one sentence', swap('opens its details.</p>', 'opens its details. It is quick.</p>')],
    ['head', 'drawings for deciding', swap('<p class="disclaimer">These are drawings for deciding.', '<p class="note-x">These are')],
    ['pins', 'pin 9 has no note', swap('<li data-n="9"><b>Missing values</b>', '<li data-n="10"><b>Missing values</b>')],
    ['pins', 'note 10 has no pin', swap('<li data-n="9"><b>Missing values</b>', '<li data-n="10"><b>Missing values</b>')],
    ['overview', 'link to #option-x, which does not exist', swap('<a class="opt-link" href="#option-b"><span class="mini" data-mini-of="draw-b"></span>', '<a class="opt-link" href="#option-x"><span class="mini" data-mini-of="draw-b"></span>')],
    ['overview', 'holds no thumbnail', swap('<span class="mini" data-mini-of="draw-c"></span>', '')],
    ['drawing', 'class "fancy" is not in the drawing kit', swap('<span class="d-h1">Tasks</span><span class="d-muted">10 tasks across the team</span></div><span class="d-btn d-btn--primary" data-note="1">', '<span class="d-h1 fancy">Tasks</span><span class="d-muted">10 tasks across the team</span></div><span class="d-btn d-btn--primary" data-note="1">')],
    ['drawing', 'only --cols, --w and --h', swap('<div class="d-grid" style="--cols: 3">', '<div class="d-grid" style="--cols: 3; color: #ff0000">')],
    ['drawing', '<p> inside a drawing', swap('<span class="d-skel" style="--w: 80%"></span>', '<p>The loading state shows grey lines where the tasks will be while the list loads from the server.</p>')],
    ['options', 'has no "Trade-off"', swap('<dt>Trade-off</dt><dd>about half', '<dt>Cost</dt><dd>about half')],
    ['text', 'longer than five words', swap('<b>Status select</b>', '<b>The select that replaces the status tabs</b>')],
    ['frame', 'the frame block has the attributes id="frame" media="print"', swap('<style id="frame">', '<style id="frame" media="print">')],
    ['frame', 'the frame-js block has the attributes id="frame-js" type="text/plain"', swap('<script id="frame-js">', '<script id="frame-js" type="text/plain">')],
    ['frame', 'the answer-js block has the attributes id="answer-js" nonce="x"', swap('<script id="answer-js">', '<script id="answer-js" nonce="x">')],
    ['frame', 'the draw block has the attributes id="draw" id="draw"', swap('<style id="draw">', '<style id="draw" ID="draw">')],
    ['frame', 'no zoom dialog (dialog#zoom)', page.replaceOrFail(/<dialog id="zoom"[\s\S]*?<\/dialog>\n/, '')],
    ['frame', 'the zoom dialog (dialog#zoom) holds no #zoom-body', swap('<div id="zoom-body"></div>', '')],
    ['text', 'placeholder {{PAGE_TITLE}}', swap('<h1 class="topbar-title">Proposal: Team tasks</h1>', '<h1 class="topbar-title">Proposal: {{PAGE_TITLE}}</h1>')],
  ])('reports %s: %s', (kind, message, html) => {
    const found = kinds(html);
    expect(found.filter((f) => f.startsWith(`[${kind}]`) && f.includes(message)), found.join('\n')).toHaveLength(1);
  });

  it('reports a pin and its note numbered 1&quot; though they match: the hover finds a note by a number of digits only', () => {
    const html = swap(' data-note="1">Tasks <span class="d-new">', ' data-note="1&quot;">Tasks <span class="d-new">')
      .replaceOrFail('<ol class="notes" data-for="draw-place">\n<li data-n="1">', '<ol class="notes" data-for="draw-place">\n<li data-n="1&quot;">');
    expect(kinds(html)).toEqual(['[pins] <span data-note="1\\"">: a pin or note number is digits only', '[pins] <li data-n="1\\"">: a pin or note number is digits only']);
  });

  it('reports a recommendation and option fields on a one-design page', () => {
    const one = page
      .replaceOrFail(/<section class="option" id="option-b"[\s\S]*?<\/section>\n\n  <section class="option" id="option-c"[\s\S]*?<\/section>\n/, '')
      .replaceOrFail('<section class="option" id="option-a" data-option="a">', '<section class="option" id="design">');
    const found = kinds(one);
    expect(found).toContain('[sections] with one design there is no recommendation section');
    expect(found).toContain('[options] one design has no option fields (Best for, Trade-off)');
  });

  it('reports a selected record without the person\'s words and an unknown option', () => {
    const selected = choice.replaceOrFail('- Status: replaced', '- Status: selected').replaceOrFail('- Chosen: a', '- Chosen: d').replaceOrFail(/^- Person's words: .*$/m, "- Person's words: none yet");
    const found = check.checkChoice(selected, { options: ['a', 'b', 'c'] });
    // Person's words "none yet" in a selected record is a mixed record: one finding naming both sides.
    expect(found.filter((f) => f.startsWith('[choice] Status "selected" does not fit its Selection and Build hand-off fields: "none yet" in Person\'s words, ')), found.join('\n')).toHaveLength(1);
    expect(found).toContain('[choice] Chosen "d" is not one of a, b, c');
  });

  it.each([
    ['without its page', (dir) => rmSync(path.join(dir, 'proposal.html')), ['proposal.html: [record] missing']],
    ['without its record', (dir) => rmSync(path.join(dir, 'CHOICE.md')), ['CHOICE.md: [record] missing']],
    // A record the check cannot read is no record to read the page's frame-look block against, so the page
    // check adds its frame-look finding beside the record one.
    ['with a broken survey.json', (dir) => writeFileSync(path.join(dir, 'survey.json'), '{'), ['survey.json: [record] not valid JSON', 'proposal.html: [frame-look] the page carries a frame-look block, but the look record fills no frame-look group and carries no colorScheme; a frame-look block is written only from the look record']],
  ])('reports a revision folder %s', (_, breakIt, want) => {
    const dir = path.join(tempDir(), 'team-tasks', 'r1');
    cpSync(path.join(example, 'r1'), dir, { recursive: true });
    breakIt(dir);
    expect(check.checkTarget(dir)).toEqual(want);
  });

  it('reports a page copied from r1 into r2 that still names r1, in its page facts and its answer', () => {
    const dir = path.join(tempDir(), 'account-settings', 'r2');
    cpSync(path.join(skill, 'assets/proposals/account-settings/r1'), dir, { recursive: true });
    const record = path.join(dir, 'CHOICE.md');
    writeFileSync(record, readFileSync(record, 'utf8').replaceOrFail(/^- Revision: r1$/m, '- Revision: r2').replaceOrFail(/^- Replaces: none$/m, '- Replaces: r1'));
    const found = check.checkTarget(dir);
    expect(found).toContain('proposal.html: [revision] the page facts name page "account-settings", revision "r1", but the page lies in account-settings/r2: a copied page names its own folder');
    // The data-subject echo goes through snippet (40 characters, JSON-quoted), so a finding line stays bounded.
    expect(found).toContain('proposal.html: [answer] data-subject "the Account settings proposal (page acco" does not name page account-settings and revision r2 as its folder does');
    expect(check.checkTarget(path.join(skill, 'assets/proposals/account-settings/r1'))).toEqual([]);
  });

  it('reports a record whose options differ from the page and a folder name mismatch', () => {
    const dir = path.join(tempDir(), 'other-page', 'r2');
    cpSync(path.join(example, 'r1'), dir, { recursive: true });
    writeFileSync(path.join(dir, 'CHOICE.md'), choice.replaceOrFail(/^- Option c: .*\n/m, ''));
    const found = check.checkTarget(dir);
    expect(found).toContain('CHOICE.md: [choice] options a, b differ from the page\'s a, b, c');
    expect(found).toContain('CHOICE.md: [choice] Page id "team-tasks" is not the folder\'s "other-page"');
    expect(found).toContain('CHOICE.md: [choice] Revision "r1" is not the folder\'s "r2"');
  });
});

describe('survey-app.mjs on a top header app that styles itself', () => {
  const app = writeTopApp(tempDir());
  const result = survey.survey(app);

  it('lists only the screens the app registers, the rest apart as not shown', () => {
    expect(result.screens.map((s) => [s.label, s.route])).toEqual([['Home', '/home'], ['Docs', '/docs']]);
    expect(result.registry).toBe('public/generated-packages.json');
    expect(result.notShown.map((s) => [s.label, s.reason])).toEqual([
      ['Blank Home', 'a blank scaffold (its folder name starts with "_")'],
      ['Hello World', 'a template example (templateExample: true in its mfe.json)'],
      ['Profile', 'a template example (templateExample: true in its mfe.json)'],
      ['Drafts', 'not in public/generated-packages.json'],
    ]);
  });

  it('reads the chrome: a top header, links at the far end, an underlined active link, a second row of links on a phone', () => {
    expect([result.nav, result.chrome.links, result.chrome.active, result.chrome.phone]).toEqual(['top', 'end', 'underline', 'rows']);
    expect(result.look['toplink-active']).toBe('#2f6fd6');
    expect(result.variants).toEqual({ window: 'd-app d-app--top', nav: 'd-top d-top--end d-active--underline', phone: 'd-top d-top--rows d-active--underline', brand: 'd-brand d-brand--logo' });
    expect(result.chrome.sources.active).toMatch(/^src-app\/app\/layout\/Menu\.module\.css /);
  });

  it('takes the app\'s own values over the kit\'s, scaled to the drawing window, each with its source', () => {
    const { look, lookReal: real, lookFrom: from } = result;
    expect(look.bg).toBe('#ffffff');
    expect([real.h1, look.h1, look['h1-weight'], look['h1-track']]).toEqual(['48px', '37px', '600', '-0.02em']);
    expect([real.gutter, look.gutter, real.max]).toEqual(['64px', '50px', '1112px']);
    expect([look.radius, look['th-case'], real['btn-h'], look['btn-radius']]).toEqual(['12px', 'uppercase', '44px', '8px']);
    expect([real['nav-h'], look['nav-h']]).toEqual(['68px', '53px']);
    expect([look['gutter-phone'], look['navrow-h-phone']]).toEqual(['20px', '44px']);
    expect(from.h1).toMatch(/DocsScreen\.module\.css \.pageTitle \(from 1024 px\) font-size$/);
    expect(result.appOverKit.find((d) => d.key === 'bg')).toEqual(expect.objectContaining({ app: '#ffffff', kit: '#f1f5f9' }));
    expect(result.designFiles).toEqual(['DESIGN-RULES.md', 'DESIGN.md']);
    expect(result.unresolved).toEqual([]);
  });

  it('is the survey of the account-settings and docs-redesign examples', () => {
    const saved = JSON.parse(readFileSync(path.join(skill, 'assets/proposals/account-settings/r1/survey.json'), 'utf8'));
    expect({ ...result, project: '.' }).toEqual(saved);
    expect(readFileSync(path.join(skill, 'assets/proposals/docs-redesign/r1/survey.json'), 'utf8')).toBe(readFileSync(path.join(skill, 'assets/proposals/account-settings/r1/survey.json'), 'utf8'));
  });

  it('applies one scale rule to desktop pixels, never below the real size up to 16 px', () => {
    expect([52, 68, 72, 22, 12, 16, 18].map(survey.scalePx)).toEqual([40, 53, 56, 17, 12, 16, 16]);
  });

  it('prints only JSON with --json, writes it with --out, and exits 1 on a look value it cannot resolve', () => {
    const json = silent();
    expect(survey.main(['--project', app, '--json'], json.io)).toBe(0);
    expect(JSON.parse(json.out.join('\n')).screens).toHaveLength(2);
    // Into the project surveyed, the only place --out writes.
    const file = path.join(app, '.frontx/proposals/p/r1/survey.json');
    const saved = silent();
    expect(survey.main(['--project', app, '--out', file], saved.io)).toBe(0);
    expect(JSON.parse(readFileSync(file, 'utf8')).project).toBe('.');
    expect(saved.out.join('\n')).not.toContain('"appLookCss"');
    const broken = writeTopApp(tempDir());
    const css = path.join(broken, 'src-app/mfe_packages/docs-mfe/src/screens/docs/DocsScreen.module.css');
    writeFileSync(css, readFileSync(css, 'utf8').replaceOrFail(/(\.pageTitle \{[^}]*?font-size:)[^;]+;/, '$1 var(--app-missing);'));
    const out = silent();
    expect(survey.main(['--project', broken], out.io)).toBe(1);
    expect(out.out.join('\n')).toMatch(/--d-h1-phone: unresolved/);
  });
});

describe('check-proposal.mjs against the survey beside the page', () => {
  const page = readFileSync(path.join(example, 'r1/proposal.html'), 'utf8');
  const saved = JSON.parse(readFileSync(path.join(example, 'r1/survey.json'), 'utf8'));
  const findings = (html, surveyJson = saved) => check.checkPage(html, { survey: surveyJson }).findings;
  const swap = (from, to) => {
    expect(page.includes(from), from).toBe(true);
    return page.replaceOrFail(from, to);
  };

  it('finds the worked example clean against its survey', () => {
    expect(findings(page)).toEqual([]);
  });

  it.each([
    ['app-look', '--d-radius is "14px" but survey.json gives 10px', swap('  --d-radius: 10px;\n', '  --d-radius: 14px;\n')],
    ['app-look', '--d-radius is missing', swap('  --d-radius: 10px;\n', '')],
    ['app-look', '--d-glow is not in survey.json', swap('  --d-radius: 10px;\n', '  --d-radius: 10px;\n  --d-glow: 4px;\n')],
    ['app-look', '--d-radius is "14px"', swap('  --d-radius: 10px;\n', '  --d-radius: 14px; /* why: */\n')],
    ['variants', 'the navigation lacks d-active--filled', swap('<nav class="d-side d-active--filled"><span class="d-brand d-brand--initials"><span class="d-mark">TH</span>Team Hub</span><span class="d-navlink">Home</span><span class="d-navlink">Docs</span><span class="d-navlink d-navlink--active">Tasks</span></nav>', '<nav class="d-side"><span class="d-brand d-brand--initials"><span class="d-mark">TH</span>Team Hub</span><span class="d-navlink">Home</span><span class="d-navlink">Docs</span><span class="d-navlink d-navlink--active">Tasks</span></nav>')],
    ['strip', 'starts with a side-by-side strip', page.replaceOrFail(/ {2}<div class="strip">[\s\S]*?<\/div>\n/, '')],
    ['strip', 'option #option-c has 0 strip cells', swap('data-strip-of="draw-c"', 'data-strip-of="draw-a"')],
    ['built', 'one short line', swap('in C, board columns.</p>', 'in C, board columns.</p><ul><li>Table</li></ul>')],
  ])('reports %s: %s', (kind, message, html) => {
    const found = findings(html);
    expect(found.filter((f) => f.startsWith(`[${kind}]`) && f.includes(message)), found.join('\n')).toHaveLength(1);
  });

  it('accepts a value that differs from the survey with its reason beside it, and data-why on a variant', () => {
    expect(findings(swap('  --d-radius: 10px;\n', '  --d-radius: 14px; /* why: DESIGN.md rounds cards at 14 px */\n'))).toEqual([]);
    const plain = swap('<nav class="d-side d-active--filled"><span class="d-brand d-brand--initials"><span class="d-mark">TH</span>Team Hub</span><span class="d-navlink">Home</span><span class="d-navlink">Docs</span><span class="d-navlink d-navlink--active">Tasks</span></nav>', '<nav class="d-side" data-why="the menu of this screen hides the active mark"><span class="d-brand d-brand--initials"><span class="d-mark">TH</span>Team Hub</span><span class="d-navlink">Home</span><span class="d-navlink">Docs</span><span class="d-navlink d-navlink--active">Tasks</span></nav>');
    expect(findings(plain)).toEqual([]);
  });

  it('reads a survey.json that lacks the variants it would compare, without failing', () => {
    expect(findings(page, { ...saved, variants: {} })).toEqual([]);
  });

  it('reads survey.json beside the page in a folder check', () => {
    const dir = path.join(tempDir(), 'team-tasks', 'r1');
    cpSync(path.join(example, 'r1'), dir, { recursive: true });
    writeFileSync(path.join(dir, 'survey.json'), JSON.stringify({ ...saved, look: { ...saved.look, radius: '4px' } }));
    expect(check.checkTarget(dir)).toEqual(['proposal.html: [app-look] --d-radius is "10px" but survey.json gives 4px; use the survey value or give the reason in a comment beside it (/* why: ... */)']);
  });
});

describe('the record lookup in references/build.md', () => {
  const block = /```bash\n([\s\S]*?)```/.exec(readFileSync(path.join(skill, 'references/build.md'), 'utf8'))?.[1] ?? '';
  const lookup = block.split('\n').find((line) => line.includes('<page-id>')) ?? '';

  // The lookup is the check of the page folder (references/record.md, "Entering again"): it reads the highest revision
  // by its number, so of r1, r2, r9 and r10, copies of r1's page without its CHOICE.md as revise.md copies them, r10 is
  // the highest, unfinished above an unwritten r9 (text order would name r9).
  it.skipIf(process.platform === 'win32')('checks the highest revision by its number, r10 after r9, with the shell of macOS and Linux', () => {
    const root = tempDir();
    for (const r of ['r1', 'r2', 'r9', 'r10']) cpSync(path.join(example, 'r1'), path.join(root, '.frontx/proposals/team-tasks', r), { recursive: true, filter: (src) => r === 'r1' || path.basename(src) !== 'CHOICE.md' });
    const run = spawnSync('sh', ['-c', `S='${skill}'; ${lookup.replaceAll('<page-id>', 'team-tasks')}`], { cwd: root, encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.stdout).toBe('r10: [record] no CHOICE.md, an unfinished revision, above r9, which is not written either; both are kept and reported, never removed\nstate: damaged\n1 finding(s)\n');
  });

  it('names no GNU-only listing option in SKILL.md or any reference', () => {
    const docs = ['SKILL.md', ...readdirSync(path.join(skill, 'references')).filter((f) => f.endsWith('.md')).map((f) => `references/${f}`)];
    expect(docs.length).toBeGreaterThan(6);
    for (const doc of docs) expect(readFileSync(path.join(skill, doc), 'utf8'), doc).not.toMatch(/\bls -\w*v/);
  });

  it('names another skill\'s steps by what they do, never by a number that can go stale', () => {
    const docs = ['SKILL.md', ...readdirSync(path.join(skill, 'references')).filter((f) => f.endsWith('.md')).map((f) => `references/${f}`)];
    for (const doc of docs) expect(readFileSync(path.join(skill, doc), 'utf8'), doc).not.toMatch(/add-mfe-package[^.]*\bsteps? \d/i);
  });
});

describe('the overflow cue of the phone link row (draw.css and the frame script of templates/proposal.html)', () => {
  const page = readFileSync(path.join(skill, 'templates/proposal.html'), 'utf8');
  const js = /<script id="frame-js">([\s\S]*?)<\/script>/.exec(page)[1];
  // The pattern follows the skeleton's layout (two-space indent, the function
  // closed by "  }"): the fade's read (rowOver) and the function that marks
  // the rows, from the read's first line to the function's closing brace.
  const src = /\n {2}const rowOver = \(row\) =>[\s\S]*?\n {2}\}\n/.exec(js)?.[0];

  it('holds the phone header to the window, so the links row overflows itself', () => {
    const css = readFileSync(path.join(skill, 'templates/draw/draw.css'), 'utf8');
    // The bar is a grid item of the phone window: without a rule that lets it shrink below its
    // content width it grows to its links, the window clips it, and the row never overflows itself.
    expect(css).toMatch(/\.d-top--rows \{[^}]*min-inline-size: 0/);
    expect(css).toMatch(/\.d-toplinks \{[^}]*min-width: 0/);
  });

  it('styles the overflow cue in the drawing kit, on the row the frame script marks', () => {
    const css = readFileSync(path.join(skill, 'templates/draw/draw.css'), 'utf8');
    expect(css).toMatch(/\.d-toplinks\[data-over\]/);
    expect(css).toContain('mask-image');
  });

  it('marks an overflowing row and keeps its active link in view by scrolling the row itself', () => {
    if (!src) throw new Error('the frame script of templates/proposal.html has no markToplinks over the link rows');
    // No scrollIntoView on anything and no page scroll restore: the row sets its own scrollLeft,
    // so no ancestor of the row (the phone window among them) ever scrolls.
    expect(src).not.toContain('scrollIntoView');
    expect(src).not.toContain('scrollTo');
    const active = {
      rect: { left: 0, width: 60 },
      calls: 0,
      getBoundingClientRect() { return this.rect; },
      scrollIntoView() { this.calls += 1; },
    };
    const row = (over, box, rect) => ({
      attrs: new Set(),
      scrollLeft: 0,
      offsetWidth: 358,
      clientWidth: 358,
      scrollWidth: over ? 500 : 100,
      getBoundingClientRect: () => rect,
      toggleAttribute(name, on) { on ? this.attrs.add(name) : this.attrs.delete(name); },
      addEventListener() {},
      querySelector: (s) => (s === '.d-navlink--active' ? active : null),
      ...box,
    });
    // The active link sits 300 px into the row's content, the row's visible box is 100 px from the
    // page's left edge: 300 less half the free room (358 - 60) centres it at 151, and the row's room
    // to scroll (500 - 358) clamps that to 142.
    const wide = row(true, {}, { left: 100, width: 358 });
    // The same row drawn half size (a thumbnail): the boxes read in the page's px, the row scrolls
    // in its own, so the same 142 comes out of the half-size boxes.
    const mini = row(true, {}, { left: 50, width: 179 });
    // The active link at 200 px into the content centres without a clamp; at 40 px the centre is
    // negative, so the row stays at 0.
    const mid = row(true, {}, { left: 100, width: 358 });
    const early = row(true, {}, { left: 100, width: 358 });
    const quiet = row(false, {}, { left: 100, width: 358 });
    const rows = [wide, mini, mid, early, quiet];
    const doc = { querySelectorAll: (s) => (s === '.d-toplinks' ? rows : []) };
    const markToplinks = new Function('document', `${src}\nreturn markToplinks;`)(doc);
    wide.querySelector = (s) => { active.rect = { left: 400, width: 60 }; return s === '.d-navlink--active' ? active : null; };
    mini.querySelector = (s) => { active.rect = { left: 200, width: 30 }; return s === '.d-navlink--active' ? active : null; };
    mid.querySelector = (s) => { active.rect = { left: 300, width: 60 }; return s === '.d-navlink--active' ? active : null; };
    early.querySelector = (s) => { active.rect = { left: 140, width: 60 }; return s === '.d-navlink--active' ? active : null; };
    quiet.querySelector = () => null;
    markToplinks();
    // Wide and mini sit scrolled to their end, so no link hides at their right
    // any more and the fade that would cover the active link goes.
    expect([...wide.attrs]).toEqual([]);
    expect([...mid.attrs]).toEqual(['data-over']);
    expect([...early.attrs]).toEqual(['data-over']);
    expect([...quiet.attrs]).toEqual([]);
    expect(wide.scrollLeft).toBe(142);
    expect(mini.scrollLeft).toBe(142);
    expect(mid.scrollLeft).toBe(51);
    expect(early.scrollLeft).toBe(0);
    expect(quiet.scrollLeft).toBe(0);
    expect(active.calls).toBe(0);
  });

  // The fade says whether links still hide at the row's right end, and the
  // row's own scroll keeps it honest; the centring is the first pass's job
  // alone, so a reader who scrolled the row keeps their place when a details
  // toggle or a resize runs layout() again.
  it('moves the fade with the row\u2019s own scroll and centres each row once', () => {
    if (!src) throw new Error('the frame script of templates/proposal.html has no markToplinks over the link rows');
    const active = {
      rect: { left: 400, width: 60 },
      getBoundingClientRect() { return this.rect; },
    };
    const row = () => {
      const standIn = {
        attrs: new Set(),
        scrollLeft: 0,
        offsetWidth: 358,
        clientWidth: 358,
        scrollWidth: 500,
        getBoundingClientRect: () => ({ left: 100, width: 358 }),
        toggleAttribute(name, on) { on ? standIn.attrs.add(name) : standIn.attrs.delete(name); },
        addEventListener(type, fn) { standIn.onScroll = fn; },
        querySelector: (s) => (s === '.d-navlink--active' ? active : null),
      };
      return standIn;
    };
    const wide = row();
    const doc = { querySelectorAll: (s) => (s === '.d-toplinks' ? [wide] : []) };
    const markToplinks = new Function('document', `${src}\nreturn markToplinks;`)(doc);
    markToplinks();
    // The centring scroll runs the row to its end: no link hides at the right, no fade.
    expect(wide.scrollLeft).toBe(142);
    expect([...wide.attrs]).toEqual([]);
    // The reader scrolls the row back: the fade comes back with the scroll itself.
    wide.scrollLeft = 0;
    wide.onScroll();
    expect([...wide.attrs]).toEqual(['data-over']);
    // A details toggle or a resize runs layout() again: the reader's place stays.
    markToplinks();
    expect(wide.scrollLeft).toBe(0);
    expect([...wide.attrs]).toEqual(['data-over']);
  });

  // A row inside a closed details has no layout: its clientWidth is 0 and its
  // boxes read as nothing. Centring such a row would record it before it ever
  // got its place, so when the details opens the row would stay where it was.
  // The row is centred on the pass that first finds a layout.
  it('centres a row on the pass that first finds a layout, so a row inside a closed details is centred when the details opens', () => {
    if (!src) throw new Error('the frame script of templates/proposal.html has no markToplinks over the link rows');
    const active = {
      rect: { left: 400, width: 60 },
      getBoundingClientRect() { return this.rect; },
    };
    const row = (closed) => ({
      attrs: new Set(),
      scrollLeft: 0,
      offsetWidth: closed ? 0 : 358,
      clientWidth: closed ? 0 : 358,
      scrollWidth: 500,
      getBoundingClientRect: () => ({ left: 100, width: 358 }),
      toggleAttribute(name, on) { on ? this.attrs.add(name) : this.attrs.delete(name); },
      addEventListener() {},
      querySelector: (s) => (s === '.d-navlink--active' ? active : null),
    });
    const closed = row(true);
    const doc = { querySelectorAll: (s) => (s === '.d-toplinks' ? [closed] : []) };
    const markToplinks = new Function('document', `${src}\nreturn markToplinks;`)(doc);
    markToplinks();
    // No layout: no centring, and nothing recorded as centred.
    expect(closed.scrollLeft).toBe(0);
    // The details opens: the next pass centres the row on its active link.
    closed.offsetWidth = 358;
    closed.clientWidth = 358;
    markToplinks();
    expect(closed.scrollLeft).toBe(142);
  });

  // The enlarged copy of a drawing holds no scroll of its own (cloneNode keeps
  // no scrollLeft), so the enlargement centres its rows itself: markToplinks
  // reads the rows of the root it is given, not always the document's.
  it('marks the rows of the root it is given, so an enlarged drawing keeps its active link in view', () => {
    if (!src) throw new Error('the frame script of templates/proposal.html has no markToplinks over the link rows');
    const active = {
      rect: { left: 400, width: 60 },
      getBoundingClientRect() { return this.rect; },
    };
    const row = () => ({
      attrs: new Set(),
      scrollLeft: 0,
      offsetWidth: 358,
      clientWidth: 358,
      scrollWidth: 500,
      getBoundingClientRect: () => ({ left: 100, width: 358 }),
      toggleAttribute(name, on) { on ? this.attrs.add(name) : this.attrs.delete(name); },
      addEventListener() {},
      querySelector: (s) => (s === '.d-navlink--active' ? active : null),
    });
    const pageRow = row();
    const zoomRow = row();
    const document = { querySelectorAll: (s) => (s === '.d-toplinks' ? [pageRow] : []) };
    const zoomBody = { querySelectorAll: (s) => (s === '.d-toplinks' ? [zoomRow] : []) };
    const markToplinks = new Function('document', `${src}\nreturn markToplinks;`)(document);
    markToplinks(zoomBody);
    // The page's own row stays where it was; the enlarged copy's row is centred on its active link.
    expect(pageRow.scrollLeft).toBe(0);
    expect([...pageRow.attrs]).toEqual([]);
    expect([...zoomRow.attrs]).toEqual([]);
    expect(zoomRow.scrollLeft).toBe(142);
  });
});

describe('the hover of the page script (frame-js of templates/proposal.html)', () => {
  const js = /<script id="frame-js">([\s\S]*?)<\/script>/.exec(readFileSync(path.join(skill, 'templates/proposal.html'), 'utf8'))[1];
  // The pattern follows the skeleton's layout (two-space indent, the function closed by "  }").
  const src = /\n {2}function hot\(figure, n, on\) \{[\s\S]*?\n {2}\}\n/.exec(js)?.[0];
  /** CSS.escape as CSSOM defines it. */
  const cssEscape = (s) => [...String(s)].map((ch, i, all) => {
    const c = ch.codePointAt(0);
    if (c === 0) return '\ufffd';
    if ((c >= 1 && c <= 0x1f) || c === 0x7f || (i === 0 && /\d/.test(ch)) || (i === 1 && /\d/.test(ch) && all[0] === '-')) return `\\${c.toString(16)} `;
    if (i === 0 && ch === '-' && all.length === 1) return '\\-';
    return c >= 0x80 || /[-\w]/.test(ch) ? ch : `\\${ch}`;
  }).join('');
  /**
   * querySelectorAll of a stand-in: a list of [name="value"] parts, each with an optional tag or .class before it and
   * the value in CSS string escapes. Anything else throws the SyntaxError a browser throws on a selector it cannot read.
   */
  const select = (els, selector) => {
    const parts = [];
    const part = /\s*(?:([a-z]+)|\.([\w-]+))?\[([\w-]+)="((?:\\[\s\S]|[^"\\])*)"\]\s*(?:,|$)/y;
    while (part.lastIndex < selector.length) {
      const m = part.exec(selector);
      if (!m) throw new SyntaxError(`'${selector}' is not a valid selector`);
      parts.push({ tag: m[1], cls: m[2], name: m[3], value: m[4].replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?|\\([\s\S])/g, (_, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch)) });
    }
    return els.filter((el) => parts.some((p) => (!p.tag || el.tag === p.tag) && (!p.cls || el.cls === p.cls) && el.attrs[p.name] === p.value));
  };
  const el = (tag, cls, attrs) => {
    const node = { tag, cls, attrs, hot: false };
    node.classList = { toggle: (name, on) => { if (name === 'is-hot') node.hot = on; } };
    return node;
  };

  it('lights a pin numbered 1" and its note in a figure whose id holds a quote, and nothing else, without a selector error', () => {
    if (!src) throw new Error('the frame script of templates/proposal.html has no function hot');
    const [pin, other, note, otherNote] = [el('span', 'd-btn', { 'data-note': '1"' }), el('span', 'd-btn', { 'data-note': '2' }), el('li', undefined, { 'data-n': '1"' }), el('li', undefined, { 'data-n': '2' })];
    const list = { ...el('ol', 'notes', { 'data-for': 'draw"place' }), querySelectorAll: (s) => select([note, otherNote], s) };
    const figure = { id: 'draw"place', querySelectorAll: (s) => select([pin, other], s) };
    const doc = { querySelector: (s) => select([list], s)[0] ?? null };
    const hot = new Function('document', 'CSS', `${src}\nreturn hot;`)(doc, { escape: cssEscape });
    hot(figure, '1"', true);
    expect([pin.hot, note.hot, other.hot, otherNote.hot]).toEqual([true, true, false, false]);
  });
});
