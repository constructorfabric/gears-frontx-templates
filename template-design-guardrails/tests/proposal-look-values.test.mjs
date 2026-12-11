/**
 * The typed per-value check of the look values, ported from the standalone
 * design-choice-page checker: every look value of survey.json (the bundle
 * reads no look.json) and every --d-* declaration of the app-look block must
 * fit the kind of the property the drawing kit defines, by the standalone
 * grammars: a colour is hex, a named colour or a colour function of the
 * allowed argument shapes (rgb/rgba/hsl/hsla/oklch/oklab/lab/lch/color/
 * color-mix); a
 * length has its unit, 0 included, and never goes below zero (h1-track may
 * go below zero or read normal); a font family list, a weight and a text
 * case have their shapes; every kind has its length cap. The look values the
 * survey really writes, on the fixture apps and in the worked examples, all
 * pass unchanged.
 */
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import './replace-or-fail.mjs';
import { writeProposalApp, writeTopApp } from './proposal-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);
const survey = await import(pathToFileURL(path.join(skill, 'scripts/survey-app.mjs')).href);

const example = path.join(skill, 'assets/proposals/account-settings/r1');
const page = readFileSync(path.join(example, 'proposal.html'), 'utf8');
const saved = JSON.parse(readFileSync(path.join(example, 'survey.json'), 'utf8'));

const temps = [];
const tempDir = (name) => {
  // The real path: checkTarget refuses a path through a link, and on macOS the temp folder lies under one (/var).
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), `fx-proposal-values-${name}-`));
  temps.push(dir);
  return dir;
};
afterAll(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });

const APP_LOOK = /<style id="app-look">\n[\s\S]*?\n<\/style>/;

/** The worked example's page with its app-look block replaced by the given declarations. */
const withAppLook = (declarations) => {
  const appLook = `.d-app {\n${declarations.map(([key, value]) => `  --d-${key}: ${value};`).join('\n')}\n}`;
  // A plain replace: the block built from the example's own survey look equals the one the page
  // already holds, and the edit helper would call that "matched nothing".
  expect(APP_LOOK.test(page), 'the worked example\'s app-look block').toBe(true);
  return page.replace(APP_LOOK, `<style id="app-look">\n${appLook}\n</style>`);
};

/** The app-look findings of the worked example whose app-look block declares the given properties, with no survey. */
const appLookFindings = (declarations) =>
  check.checkPage(withAppLook(declarations), { survey: null }).findings.filter((f) => f.startsWith('[app-look] '));

/** The survey.json findings of a revision record: the worked example's page beside the given look object. */
const SURVEY_TAIL = '; write it with survey-app.mjs --out';
const recordFindings = (look) => {
  const dir = tempDir('record');
  copyFileSync(path.join(example, 'proposal.html'), path.join(dir, 'proposal.html'));
  writeFileSync(path.join(dir, 'survey.json'), JSON.stringify({ ...saved, look }));
  return check.checkTarget(dir)
    .filter((f) => f.startsWith('survey.json: [record] look.'))
    .map((f) => f.slice(0, -SURVEY_TAIL.length));
};

describe('the typed look-value check on survey.json', () => {
  it('keeps the worked example\'s real look clean, and names one value that fits no kind', () => {
    expect(recordFindings(saved.look)).toEqual([]);
    expect(recordFindings({ ...saved.look, bg: 'notacolour' })).toContain('survey.json: [record] look.bg is not a colour');
    expect(recordFindings({ ...saved.look, font: '2Font, sans-serif' })).toContain("survey.json: [record] look.font is not a font family list (a name that starts with a digit or a hyphen goes in single quotes: '2Font')");
  });

  it('names a look key the drawing kit does not define, and reads constructor and __proto__ as plain names', () => {
    const withExtras = JSON.stringify({ ...saved, look: { ...saved.look, 'heading-size': '30px' } }, null, 2)
      .replaceOrFail('"look": {\n', '"look": {\n    "constructor": "#010101",\n    "__proto__": "#020202",\n');
    const dir = tempDir('keys');
    copyFileSync(path.join(example, 'proposal.html'), path.join(dir, 'proposal.html'));
    writeFileSync(path.join(dir, 'survey.json'), withExtras);
    const text = check.checkTarget(dir).filter((f) => f.startsWith('survey.json: [record] look.')).join('\n');
    expect(text).toContain('look.heading-size is not a property the drawing kit defines');
    expect(text).toContain('look.constructor is not a property the drawing kit defines');
    expect(text).toContain('look.__proto__ is not a property the drawing kit defines');
    expect(text).not.toContain('unexpected error');
  });

  it('names a look that holds one of bg and text without the other: the drawing would mix the app\'s colour with the system one', () => {
    // A look of { bg: #000000 } alone paints the drawing's background black under the system CanvasText, black on
    // black where the system text is black; the same for text alone over the system Canvas.
    const pair = (look) => {
      const dir = tempDir('pair');
      copyFileSync(path.join(example, 'proposal.html'), path.join(dir, 'proposal.html'));
      writeFileSync(path.join(dir, 'survey.json'), JSON.stringify({ ...saved, look }));
      return check.checkTarget(dir).filter((x) => x.includes('look holds'));
    };
    const { bg, text, ...rest } = saved.look;
    const FINDING = (which) => `survey.json: [record] look holds ${which}; the drawing would paint the app's colour beside the system's, black on black at worst: record both, or neither`;
    const only = (list) => list.map((x) => x.slice(0, -SURVEY_TAIL.length));
    expect(only(pair({ ...rest, bg: '#000000' }))).toEqual([FINDING('bg without text')]);
    expect(only(pair({ ...rest, text: '#ffffff' }))).toEqual([FINDING('text without bg')]);
    expect(pair({ ...rest, bg, text })).toEqual([]);
    expect(pair(rest)).toEqual([]);
  });

  it('leaves the legacy unresolved value to the page, and refuses a misspelt one', () => {
    expect(recordFindings({ ...saved.look, bg: 'unresolved' })).toEqual([]);
    expect(recordFindings({ ...saved.look, bg: 'unresolved ' })).toContain('survey.json: [record] look.bg is not a colour');
  });
});

describe('the typed look-value check on the app-look block', () => {
  it('names an app-look key the drawing kit does not define, and reads constructor and __proto__ as plain names', () => {
    const found = appLookFindings([['bg', '#123456'], ['heading-size', '30px'], ['constructor', '#010101'], ['__proto__', '#020202']]);
    expect(found).toContain('[app-look] --d-heading-size is not a property the drawing kit defines');
    expect(found).toContain('[app-look] --d-constructor is not a property the drawing kit defines');
    expect(found).toContain('[app-look] --d-__proto__ is not a property the drawing kit defines');
    expect(found.filter((f) => f.includes('--d-bg'))).toEqual([]);
  });

  it('takes the valid values of every kind on the page and refuses the loose ones', () => {
    // [property, value, fits]. One page per round, each property declared once in it.
    const rows = [
      // sizes and spacings: a unit, 0 included (draw.css reads them inside calc() and max()), never below zero
      ['h1', '40px', true], ['h2', '0', false], ['radius', '0', false], ['lead', '0px', true], ['gutter', '50px', true], ['radius', '12.5px', true],
      ['body', '40', false], ['small', '-4px', false], ['stat', '40px (52px in the app)', false],
      // the legacy sentinel is no value a page may hold as one
      ['h1', 'unresolved', false],
      // the letter spacing may go below zero, or read normal
      ['h1-track', '-0.02em', true], ['h1-track', '0.02em', true], ['h1-track', 'normal', true], ['h1-track', '40', false],
      // the content column's width is a length: draw.css reads it inside calc(), where none is invalid
      ['max', 'none', false], ['max', '865px', true], ['max', '-4px', false], ['max', '0', false],
      // colours: hex, the named colours, and the colour functions with their argument counts
      ['bg', '#f1f5f9', true], ['surface', '#fff', true], ['text', 'white', true], ['muted', 'rgb(240, 245, 249)', true],
      ['subtle', 'rgba(240, 245, 249, 0.5)', true], ['line', 'rgb(240 245 249 / 50%)', true], ['accent', 'hsl(210deg, 50%, 50%)', true],
      ['accent-text', 'oklch(0.5 0.1 250)', true], ['ok', 'color-mix(in oklab, #f1f5f9 70%, #0f172a)', true],
      ['ok-soft', 'rgb(1)', false], ['warn', 'rgb(1, 2)', false], ['warn-soft', 'color-mix(red)', false], ['danger', 'notacolour', false], ['danger-soft', '#12345', false],
      // the other kinds
      ['font', "'Inter', ui-sans-serif, system-ui, sans-serif", true],
      ['font', `${'a,'.repeat(150)}a`, false],
      ['h1-weight', '600', true], ['band-title-weight', 'normal', true], ['h1-weight', '450', false],
      ['th-case', 'uppercase', true], ['th-case', 'none', true], ['th-case', 'lowercase', false],
      // a property the drawing kit does not define fits nothing
      ['heading-size', '30px', false], ['constructor', '30px', false], ['__proto__', '30px', false],
    ];
    const rounds = [];
    for (const [key, value] of rows) {
      const round = rounds.find((r) => !r.has(key)) ?? rounds[rounds.push(new Map()) - 1];
      round.set(key, value);
    }
    const refused = rounds.flatMap((round) => appLookFindings([...round]).map((f) => {
      const key = f.match(/^\[app-look\] --d-([\w-]+) is not a /)?.[1];
      expect(key, `not a value finding: ${f}`).toBeTruthy();
      return `${key}=${round.get(key)}`;
    }));
    expect(refused.sort()).toEqual(rows.filter(([, , fits]) => !fits).map(([key, value]) => `${key}=${value}`).sort());
  });
});

describe('the look values the survey really writes pass the kinds', { timeout: 60_000 }, () => {
  /** Every look value of one survey, declared on the page: none may be refused by its kind. */
  const passes = (label, look) => {
    const entries = Object.entries(look).filter(([, value]) => value !== 'unresolved');
    expect(appLookFindings(entries), `${label}: the survey's own values`).toEqual([]);
  };

  it('takes every value the fixture apps\' surveys write, and refuses an injection beside them', () => {
    const root = tempDir('fixtures');
    passes('writeProposalApp', survey.survey(writeProposalApp(path.join(root, 'side'))).look);
    passes('writeTopApp', survey.survey(writeTopApp(path.join(root, 'top'))).look);
    expect(appLookFindings([['bg', 'url(x)'], ['text', '#1d2433']])).toContain('[app-look] --d-bg is not a colour');
  });

  it('takes every look value the worked examples record, and refuses a wrong one beside them', () => {
    // Every revision folder of every example: team-tasks carries r2 beside r1, and its record is
    // read by this check like the others, never only r1 of each example.
    const examples = readdirSync(path.join(skill, 'assets/proposals'), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .flatMap((e) => readdirSync(path.join(skill, 'assets/proposals', e.name), { withFileTypes: true })
        .filter((s) => s.isDirectory() && /^r\d+$/.test(s.name))
        .map((s) => `${e.name}/${s.name}`))
      .sort();
    expect(examples).toContain('team-tasks/r2');
    for (const name of examples) {
      passes(name, JSON.parse(readFileSync(path.join(skill, `assets/proposals/${name}/survey.json`), 'utf8')).look ?? {});
    }
    expect(appLookFindings([['danger', 'notacolour']])).toContain('[app-look] --d-danger is not a colour');
  });
});
