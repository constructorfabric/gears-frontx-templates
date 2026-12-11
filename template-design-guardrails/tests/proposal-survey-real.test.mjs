/**
 * survey-app.mjs on a project made from the real templates: the shell's own
 * files (template-shell) and a copy of the screen scaffold every screen is
 * made from (template-mfe's _blank-mfe), copied into a temp folder, never
 * written inside the repository. Only the files the survey reads are copied
 * (SHELL_FILES); the kit is the fixture's cut-down theme.css, as the kit is
 * not installed in the repository.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import './replace-or-fail.mjs';
import { FILES, writeTopApp } from './proposal-fixture.mjs';
import { expectLinear } from './linear-time.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '../..');
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const survey = await import(pathToFileURL(path.join(skill, 'scripts/survey-app.mjs')).href);

/**
 * The shell files the survey reads for the look, the nav and the links: the app name (index.html), the layout, the
 * themes, the logo, the menu's own CSS (components/ui), the global CSS. The rest of src-app (api, mfe, actions, i18n)
 * changes only the services and mocks lists, which these tests do not assert.
 */
const SHELL_FILES = [
  'index.html',
  'src-app/app/layout',
  'src-app/app/themes',
  'src-app/app/icons',
  'src-app/app/components/ui',
  'src-app/app/globals.css',
  'src-app/app/font.css',
];
const SCAFFOLD = path.join(repo, 'template-mfe/src-app/mfe_packages/_blank-mfe');
const SCREEN_CSS = 'src-app/mfe_packages/blank-mfe/src/screens/home/HomeScreen.module.css';

/** The scaffold's build output and installs (its .gitignore): a fresh copy of the scaffold has none, and copying them made every temp app several times bigger. */
const UNTRACKED = new Set(['node_modules', 'dist', 'dist-ssr', '.vite']);

// Each test removes its own copies, so no single hook removes the copies of the whole file at once.
const temps = [];
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/**
 * The stock shell plus a copy of _blank-mfe as blank-mfe, with templateExample deleted from its mfe.json as the shell's
 * empty menu hint says, so it reaches the menu.
 */
const realApp = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'fx-proposal-real-'));
  temps.push(root);
  for (const rel of SHELL_FILES) cpSync(path.join(repo, 'template-shell', rel), path.join(root, rel), { recursive: true });
  const blank = path.join(root, 'src-app/mfe_packages/blank-mfe');
  cpSync(SCAFFOLD, blank, { recursive: true, filter: (src) => !path.relative(SCAFFOLD, src).split(path.sep).some((part) => UNTRACKED.has(part)) });
  const manifest = JSON.parse(readFileSync(path.join(blank, 'mfe.json'), 'utf8'));
  delete manifest.templateExample;
  writeFileSync(path.join(blank, 'mfe.json'), JSON.stringify(manifest, null, 2));
  const kit = path.join(root, 'node_modules/@gears-frontx/ui-kit/dist');
  mkdirSync(kit, { recursive: true });
  writeFileSync(path.join(kit, 'theme.css'), FILES['node_modules/@gears-frontx/ui-kit/dist/theme.css']);
  // The screen roots paint var(--surface) (the white-page workaround) and the real kit's light palette has the token;
  // the cut-down fixture theme gains it, so the survey resolves the page background as the real kit's white.
  edit(root, 'node_modules/@gears-frontx/ui-kit/dist/theme.css', '  --background: #f1f5f9;', '  --surface: #ffffff;\n  --background: #f1f5f9;');
  return root;
};
const edit = (root, rel, from, to) => {
  const file = path.join(root, rel);
  writeFileSync(file, readFileSync(file, 'utf8').replaceOrFail(from, to));
  return root;
};
/** The page background line the white-page workaround paints: the shell's layout .screen and the scaffold's screen root both carry it. */
const SHELL_BG = '  background-color: var(--surface);\n';
/** Removes the scaffold copy's own page background, for the cases that test what paints behind a screen that sets none. */
const withoutScreenBg = (root) => edit(root, SCREEN_CSS, SHELL_BG, '');
/** Removes the shell globals' page background of the same workaround, for the cases where nothing may paint. */
const withoutGlobalsBg = (root) => edit(root, 'src-app/app/globals.css', ':root,\nbody {\n  background-color: var(--surface);\n}\n\n', '');

describe('survey-app.mjs on the scaffold\'s own class names and breakpoints', () => {
  it('reads the title from .title and the page background from .screen, naming the scaffold file', () => {
    const root = edit(realApp(), SCREEN_CSS, '.title {\n  font-size: var(--text-heading-1-size);', '.title {\n  font-size: 2.5rem;');
    edit(root, SCREEN_CSS, SHELL_BG, '  background: #fdf6e3;\n');
    const result = survey.survey(root);
    // 40 px is drawn at round(40 * 1120 / 1440) = 31 px by the scale rule.
    expect([result.look.h1, result.lookReal.h1, result.look.bg]).toEqual(['31px', '40px', '#fdf6e3']);
    expect(result.lookFrom.h1).toBe(`${SCREEN_CSS} .title font-size`);
    expect(result.lookFrom.bg).toBe(`${SCREEN_CSS} .screen,\n.screen[data-theme] background (screen)`);
  });

  it('reads a kit token .screen re-declares as the screen\'s own, naming .screen', () => {
    const result = survey.survey(edit(realApp(), SCREEN_CSS, '.screen,\n.screen[data-theme] {\n', '.screen,\n.screen[data-theme] {\n  --primary: #123456;\n'));
    expect([result.look.accent, result.lookFrom.accent]).toEqual(['#123456', `${SCREEN_CSS} .screen --primary`]);
  });

  it('takes .screen as the root only where it is the selector\'s subject: .screen .notice is no page background or bridge', () => {
    const stock = survey.survey(realApp());
    const result = survey.survey(edit(realApp(), SCREEN_CSS, '.intro {\n', '.screen .notice {\n  background-color: #ff0000;\n  --primary: #00ff00;\n}\n\n.intro {\n'));
    expect([result.look.bg, result.lookFrom.bg, result.look.accent]).toEqual([stock.look.bg, stock.lookFrom.bg, stock.look.accent]);
  });

  it('keeps a selector list whose part is .screen alone, or .screen under an ancestor, as the root', () => {
    for (const selector of ['.intro, .screen', '.dark .screen']) {
      const result = survey.survey(edit(realApp(), SCREEN_CSS, '.intro {\n', `${selector} {\n  --primary: #123456;\n}\n\n.intro {\n`));
      expect([result.look.accent, result.lookFrom.accent], selector).toEqual(['#123456', `${SCREEN_CSS} .screen --primary`]);
    }
  });

  it('draws the shell\'s menu in the shell\'s colours: the screen\'s own kit tokens stay inside the screen', () => {
    const stock = survey.survey(realApp());
    const result = survey.survey(edit(realApp(), SCREEN_CSS, '.screen,\n.screen[data-theme] {\n', '.screen,\n.screen[data-theme] {\n  --primary: #aa0000;\n  --left-menu: #aa0000;\n  --left-menu-foreground: #aa0000;\n'));
    expect(result.look.accent).toBe('#aa0000');
    const SHELL = ['nav-bg', 'nav-text', 'nav-active', 'nav-active-text'];
    expect(SHELL.map((k) => [k, result.look[k], result.lookFrom[k]])).toEqual(SHELL.map((k) => [k, stock.look[k], stock.lookFrom[k]]));
  });

  it('reads @media (min-width: 40rem) as a frame of 640 px', () => {
    const root = edit(realApp(), SCREEN_CSS, '.title {\n  font-size: var(--text-heading-1-size);', '.title {\n  font-size: 2rem;\n}\n@media (min-width: 40rem) {\n  .title { font-size: 3rem; }\n}\n.unused {');
    const result = survey.survey(root);
    expect([result.lookReal.h1, result.look['h1-phone']]).toEqual(['48px', '32px']);
    expect(result.lookFrom.h1).toBe(`${SCREEN_CSS} .title (from 640 px) font-size`);
  });

  it('lists the title role as unresolved, with the file it looked in, when the screen has no title rule', () => {
    const root = edit(realApp(), SCREEN_CSS, /\.title \{[^}]*\}/, '');
    const result = survey.survey(root);
    expect(result.unresolved).toEqual(expect.arrayContaining(['look.h1', 'look.h1-phone', 'look.h1-weight', 'look.h1-track']));
    expect(result.look.h1).toBe(survey.UNRESOLVED);
    expect(result.lookFrom.h1).toContain(SCREEN_CSS);
  });
});

/** Moves default: true from the stock default theme to the given theme file. */
const withDefault = (root, theme) => {
  edit(root, 'src-app/app/themes/default.ts', '  default: true,\n', '');
  return edit(root, `src-app/app/themes/${theme}`, "  appearance: 'dark',\n", "  appearance: 'dark',\n  default: true,\n");
};
const COLOUR_ROLES = ['bg', 'surface', 'text', 'accent', 'nav-bg', 'nav-text'];

describe('survey-app.mjs on a theme built from spreads', () => {
  it('leaves the colour keys of the real Dracula default unresolved, naming the palette file, never the kit palette', () => {
    const result = survey.survey(withDefault(realApp(), 'dracula.ts'));
    expect(result.lookSources.theme).toBe('src-app/app/themes/dracula.ts');
    expect(COLOUR_ROLES.map((k) => result.look[k])).toEqual(COLOUR_ROLES.map(() => survey.UNRESOLVED));
    expect(result.unresolved).toEqual(expect.arrayContaining(COLOUR_ROLES.map((k) => `look.${k}`)));
    // The scaffold's screen root paints var(--surface); the Dracula palette builds --surface in code, so the page
    // background stays unresolved and names the screen's own rule.
    expect(result.lookFrom.bg).toMatch(/^src-app\/mfe_packages\/blank-mfe\/src\/screens\/home\/HomeScreen\.module\.css \.screen,\n\.screen\[data-theme\] background-color \(screen\): src-app\/app\/themes\/dracula\.ts spreads draculaKitColors from src-app\/app\/themes\/draculaPalette\.ts, which builds --surface in code/);
    expect(result.lookFrom.accent).toMatch(/^src-app\/app\/themes\/dracula\.ts spreads draculaKitColors from src-app\/app\/themes\/draculaPalette\.ts, which builds --primary in code/);
    expect(result.lookFrom['nav-bg']).toMatch(/^src-app\/app\/themes\/dracula\.ts spreads draculaShellColors from src-app\/app\/themes\/draculaPalette\.ts, which builds --left-menu in code/);
  });

  it('leaves the colour keys unresolved when the theme spreads an object from a package', () => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), "import { brand } from '@acme/palette';\nexport const defaultTheme = { id: 'default', appearance: 'light', default: true, variables: { ...brand, '--left-menu': '#000000' } };\n");
    const result = survey.survey(root);
    expect(COLOUR_ROLES.map((k) => result.look[k])).toEqual(COLOUR_ROLES.map(() => survey.UNRESOLVED));
    expect(result.lookFrom.accent).toBe('src-app/app/themes/default.ts spreads brand from @acme/palette, which the survey does not read: the colours of the theme are not known');
  });

  it('follows a spread of literal pairs from the same file and from a file of the themes folder', () => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/themes/palette.ts'), "export const shell = {\n  '--left-menu': '#202020',\n  '--left-menu-foreground': '#eeeeee',\n};\n");
    writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), "import { shell } from './palette';\nconst base = { '--background': '#101010', '--primary': '#ff0066' };\nexport const defaultTheme = { id: 'default', appearance: 'light', default: true, variables: { ...base, ...shell } };\n");
    const result = survey.survey(root);
    expect([result.look.accent, result.look['nav-bg'], result.look['nav-text']]).toEqual(['#ff0066', '#202020', '#eeeeee']);
    expect([result.lookFrom.accent, result.lookFrom['nav-bg']]).toEqual(['src-app/app/themes/default.ts --primary', 'src-app/app/themes/palette.ts --left-menu']);
  });
});

/** A default theme whose variables object is `variables`, after `head` (imports, consts), with `tail` after it. */
const themeWith = (root, variables, head = '', tail = '') => {
  writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), `${head}export const defaultTheme = { id: 'default', appearance: 'light', default: true, variables: { ${variables} } };\n${tail}`);
  return root;
};
const accentOf = (root) => { const result = survey.survey(root); return [result.look.accent, result.lookFrom.accent]; };

describe('survey-app.mjs reads the spreads and pairs of the theme\'s own variables object, in source order', () => {
  it.each([
    ['a "..." in a string', "export const hint = 'Loading...';\n"],
    ['a rest parameter', 'const f = (...args) => args;\n'],
    ['an array spread', "const list = [...['a']];\n"],
  ])('ignores %s outside the variables object', (what, head) => {
    expect(accentOf(themeWith(realApp(), "'--primary': '#ff0066'", head))).toEqual(['#ff0066', 'src-app/app/themes/default.ts --primary']);
  });

  it.each([
    ['a theme without default: true written before it', "export const lightTheme = { id: 'light', appearance: 'light', variables: { '--primary': '#111111' } };\n"],
    ['a type alias with a variables object', "type Shape = { variables: { [name: string]: string } };\n"],
  ])('reads the variables of the object that says default: true, not of %s', (what, head) => {
    expect(accentOf(themeWith(realApp(), "'--primary': '#ff0066'", head))).toEqual(['#ff0066', 'src-app/app/themes/default.ts --primary']);
  });

  it('leaves the colours unresolved when default: true is said only by a type', () => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), "interface Shape { default: true }\nexport const defaultTheme = { id: 'default', appearance: 'light', variables: { '--primary': '#ff0066' } };\n");
    expect(accentOf(root)).toEqual([survey.UNRESOLVED, 'src-app/app/themes/default.ts says default: true in a type or interface declaration, so the survey cannot tell which object is the theme: the colours of the theme are not known']);
  });

  const THEME = "export const t = { id:'dark', appearance:'dark', default: true, variables:{'--primary':'#ff0066'} };\n";
  it.each([
    ['a type declaration with a default type parameter', "type Theme<T = string> = { default: true; variables: {'--primary':'#00ff00'} };\n" + THEME, 'a type or interface declaration'],
    ['an interface whose variables hold a pair', "interface Shape { default: true; variables: { '--primary': '#00ff00' } }\n" + THEME, 'a type or interface declaration'],
    ['an object nested in another object', "export const t = { id:'d', variables:{'--primary':'#ff0066'}, meta:{ default: true } };\n", 'an object nested in another object'],
    ['two top-level objects', THEME + "export const u = { id:'u', appearance:'dark', default: true, variables:{'--primary':'#00ff00'} };\n", 'more than one top-level object'],
    ['an object passed to a call', "export const t = defineTheme({ id:'d', default: true, variables:{'--primary':'#ff0066'} });\n", 'an object that is not a top-level const literal'],
  ])('leaves every colour key unresolved, naming the file and the case, for default: true in %s', (what, source, why) => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), source);
    const result = survey.survey(root);
    expect(COLOUR_ROLES.map((k) => result.look[k])).toEqual(COLOUR_ROLES.map(() => survey.UNRESOLVED));
    expect(result.lookFrom.accent).toBe(`src-app/app/themes/default.ts says default: true in ${why}, so the survey cannot tell which object is the theme: the colours of the theme are not known`);
    expect(result.lookSources.themeId).toBe(survey.UNRESOLVED);
  });

  it('takes the theme id and appearance from the object the colours come from, not from a theme written before it', () => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), "export const light = { id:'light', appearance:'light', variables:{'--primary':'#111111'} };\n"
      + "export const t = { id:'dark', appearance:'dark', default: true, variables:{'--primary':'#ff0066'} };\n");
    const result = survey.survey(root);
    expect([result.look.accent, result.lookSources.themeId, result.lookSources.appearance]).toEqual(['#ff0066', 'dark', 'dark']);
  });

  // The const name comes from the app's code, so it is found with indexOf; no pattern is built from it.
  it.each([
    ['a const set to a string', "const THEME_ID = 'night';\n", 'night'],
    ['a typed const', 'const THEME_ID: string = "night-2";\n', 'night-2'],
    ['the name only inside a longer name', "const MY_THEME_ID = 'other';\n", survey.UNRESOLVED],
    ['no const of that name', '', survey.UNRESOLVED],
  ])('reads a theme id given by name from %s', (what, before, id) => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), `${before}export const t = { id: THEME_ID, appearance:'dark', default: true, variables:{'--primary':'#ff0066'} };\n`);
    expect(survey.survey(root).lookSources.themeId).toBe(id);
  });

  it('ignores a commented-out pair', () => {
    expect(accentOf(themeWith(realApp(), "'--primary': '#ff0066',\n    // '--primary': '#00ff00',\n"))[0]).toBe('#ff0066');
  });

  it('lets a later entry win, as JS does: a spread after a pair, and a pair after a spread', () => {
    const base = "const base = { '--primary': '#aa0000' };\n";
    expect(accentOf(themeWith(realApp(), "'--primary': '#00ff00', ...base", base))).toEqual(['#aa0000', 'src-app/app/themes/default.ts --primary']);
    expect(accentOf(themeWith(realApp(), "...base, '--primary': '#00ff00'", base))[0]).toBe('#00ff00');
  });

  it('marks a pair the theme itself builds in code after a spread as built in code, not the spread\'s value', () => {
    const [accent, from] = accentOf(themeWith(realApp(), "...base, '--primary': mk('#f00')", "const base = { '--primary': '#aa0000' };\n"));
    expect(accent).toBe(survey.UNRESOLVED);
    expect(from).toMatch(/^src-app\/app\/themes\/default\.ts builds --primary in code/);
  });

  it('finds an imported name that holds a $', () => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/themes/pal.ts'), "export const $tokens = { '--primary': '#abcdef' };\n");
    expect(accentOf(themeWith(root, '...$tokens', "import { $tokens } from './pal';\n"))).toEqual(['#abcdef', 'src-app/app/themes/pal.ts --primary']);
  });

  it('leaves the colour keys unresolved for a spread of a spread: the survey follows one level', () => {
    const result = survey.survey(themeWith(realApp(), '...outer', "const inner = { '--primary': '#aa0000' };\nconst outer = { ...inner, '--card': '#ffffff' };\n"));
    expect(COLOUR_ROLES.map((k) => result.look[k])).toEqual(COLOUR_ROLES.map(() => survey.UNRESOLVED));
    expect(result.lookFrom.accent).toBe('src-app/app/themes/default.ts spreads outer from src-app/app/themes/default.ts, which spreads another object: the survey follows one level, so the colours of the theme are not known');
  });
});

describe('survey-app.mjs reads a quoted variables key and blocks a variables key it cannot read, never falling back to the kit', () => {
  const THEME_FILE = 'src-app/app/themes/default.ts';
  /** The stock default theme with its variables key written as `key` and --primary set to #ff0000 first. */
  const stockWith = (key) => edit(realApp(), THEME_FILE, '  variables: {\n', `  ${key}: {\n    '--primary': '#ff0000',\n`);
  const notRead = (what) => `${THEME_FILE} may set variables through ${what} the survey does not read: the colours of the theme are not known`;

  it.each(['variables', "'variables'", '"variables"'])('reads the stock theme\'s colours under the key %s', (key) => {
    expect(accentOf(stockWith(key))).toEqual(['#ff0000', `${THEME_FILE} --primary`]);
  });

  it.each([
    ['a shorthand variables entry', '  variables,\n  other: {\n', 'a shorthand or a method'],
    ['a shorthand variables entry last in the object', '  other: {\n', 'a shorthand or a method', (t) => t.replaceOrFail(/\n  },\n};\s*$/, '\n  },\n  variables\n};\n')],
    ['a method named variables', '  variables() { return {}; },\n  other: {\n', 'a shorthand or a method'],
    ['a computed variables key', "  ['variables']: {\n", 'a computed key'],
    ['a spread after the variables object', '  variables: {\n', 'a spread', (t) => t.replaceOrFail(/\n  },\n};\s*$/, '\n  },\n  ...overrides,\n};\n')],
    ['a spread and no variables key', '  other: {\n', 'a spread', (t) => t.replaceOrFail(/\n  },\n};\s*$/, '\n  },\n  ...overrides,\n};\n')],
  ])('leaves every colour key unresolved, naming the file, for %s', (what, key, form, tail) => {
    const root = edit(realApp(), THEME_FILE, '  variables: {\n', `${key}    '--primary': '#ff0000',\n`);
    if (tail) edit(root, THEME_FILE, /[^]*/, tail);
    const result = survey.survey(root);
    expect(COLOUR_ROLES.map((k) => result.look[k])).toEqual(COLOUR_ROLES.map(() => survey.UNRESOLVED));
    expect(result.lookFrom.accent).toBe(notRead(form));
  });

  /** The stock default theme with --primary #ff0000 in its variables object and `entry` after that object. */
  const after = (entry) => edit(edit(realApp(), THEME_FILE, '  variables: {\n', "  variables: {\n    '--primary': '#ff0000',\n"), THEME_FILE, /\n  },\n};\s*$/, `\n  },\n${entry}\n};\n`);

  it.each([
    ['a typed arrow parameter named variables', "  toCss: (variables: Record<string, string>) => '',"],
    ['a typed method parameter named variables', '  format(variables: string) { return variables; },'],
    ['a variables word in a ternary', '  alt: flag ? variables : null,'],
  ])('still reads the variables object before %s, a variables : that is no key of the theme', (what, entry) => {
    expect(accentOf(after(entry))).toEqual(['#ff0000', `${THEME_FILE} --primary`]);
  });

  it.each([
    ['a getter', '  get variables() { return {}; },'],
    ['an async method', '  async variables() { return {}; },'],
    ['a generator method', '  *variables() { yield 1; },'],
    ['a quoted method', "  'variables'() { return {}; },"],
  ])('leaves every colour key unresolved for %s named variables after the variables object', (what, entry) => {
    const result = survey.survey(after(entry));
    expect(COLOUR_ROLES.map((k) => result.look[k])).toEqual(COLOUR_ROLES.map(() => survey.UNRESOLVED));
    expect(result.lookFrom.accent).toBe(notRead('a shorthand or a method'));
  });

  it.each([
    ['a spread before the variables object', "  ...base,\n  variables: {\n"],
    ['a variables word inside an array or a call', "  tags: ['variables', variables],\n  make: f(variables, ...rest),\n  variables: {\n"],
    ['a quoted variables value', "  label: 'variables',\n  variables: {\n"],
  ])('still reads the variables object beside %s', (what, key) => {
    expect(accentOf(edit(realApp(), THEME_FILE, '  variables: {\n', `${key}    '--primary': '#ff0000',\n`))).toEqual(['#ff0000', `${THEME_FILE} --primary`]);
  });
});

describe('survey-app.mjs picks the theme file by a default: true outside comments', () => {
  // The block-comment stripping is not string-aware: a /* inside a string can hide the default: true after it. The
  // file that says it in its raw text is then taken, and its colours are blocked, never the kit's.
  it.each([
    ['a /* inside a string above it', "  icons: 'icons/*.svg',\n  default: true,\n"],
  ])('blocks the theme colours, never falls back to the kit, when %s hides default: true from the stripped text', (what, line) => {
    const root = edit(realApp(), 'src-app/app/themes/default.ts', '  default: true,\n', line);
    const result = survey.survey(root);
    expect(COLOUR_ROLES.map((k) => result.look[k])).toEqual(COLOUR_ROLES.map(() => survey.UNRESOLVED));
    expect([result.lookSources.theme, result.lookFrom.accent]).toEqual(['src-app/app/themes/default.ts', 'src-app/app/themes/default.ts holds no theme object that says default: true the survey can read: the colours of the theme are not known']);
  });

  it('reads the theme colours when a // inside a string sits on the line of default: true', () => {
    const root = edit(realApp(), 'src-app/app/themes/default.ts', '  default: true,\n', "  note: 'a // b', default: true,\n");
    const result = survey.survey(root);
    const stock = survey.survey(realApp());
    expect([result.lookSources.theme, result.look, result.lookFrom]).toEqual(['src-app/app/themes/default.ts', stock.look, stock.lookFrom]);
  });

  it.each([
    ['a line comment', "// Not the default: true theme lives in default.ts\nexport const aTheme = { id: 'a', appearance: 'light', variables: { '--primary': '#00ff00' } };\n"],
    ['a block comment', "/* default: true */\nexport const aTheme = { id: 'a', appearance: 'light', variables: { '--primary': '#00ff00' } };\n"],
  ])('passes over a file sorted first that says default: true only in %s and reads the real default file', (what, source) => {
    const root = edit(realApp(), 'src-app/app/themes/default.ts', '  variables: {\n', "  variables: {\n    '--primary': '#ff0000',\n");
    writeFileSync(path.join(root, 'src-app/app/themes/a-theme.ts'), source);
    const result = survey.survey(root);
    expect([result.lookSources.theme, result.look.accent, result.lookFrom.accent]).toEqual(['src-app/app/themes/default.ts', '#ff0000', 'src-app/app/themes/default.ts --primary']);
  });
});

const BLOCKED = 'src-app/app/themes/default.ts spreads brand from @acme/palette, which the survey does not read: the colours of the theme are not known';
/** A theme whose colours are not known: it spreads an object from a package. */
const blockedTheme = (root, more = '') => themeWith(root, `...brand${more}`, "import { brand } from '@acme/palette';\n");
const addCss = (root, rel, css) => edit(root, rel, /$/, `\n${css}\n`);

describe('survey-app.mjs matches class names whole', () => {
  it('does not take .screen-header for the page root', () => {
    const result = survey.survey(addCss(realApp(), SCREEN_CSS, '.screen-header { background-color: #abcdef; --primary: #ff00ff; }'));
    expect([result.look.bg, result.lookFrom.bg]).toEqual(['#ffffff', `${SCREEN_CSS} .screen,\n.screen[data-theme] background-color (screen)`]);
    expect([result.look.accent, result.lookFrom.accent]).toEqual(['#0065e3', 'kit theme.css --primary']);
  });

  it('does not take .menu-item for the menu the logo inherits its colour from', () => {
    const result = survey.survey(edit(realApp(), 'src-app/app/components/ui/sidebar.module.css', /^/, '.menu-item { color: #ff0000; }\n'));
    expect([result.look['mark-color'], result.lookFrom['mark-color']]).toEqual(['color-mix(in oklab, #f1f5f9 70%, #0f172a)', 'src-app/app/components/ui/sidebar.module.css .sidebar color']);
  });

  it('does not take .title-bar for the title or .description-x for the lead', () => {
    const result = survey.survey(edit(realApp(), SCREEN_CSS, '.intro {', '.title-bar { font-size: 3rem; }\n.description-x { font-size: 3rem; }\n.intro {'));
    expect([result.lookFrom.h1, result.lookFrom.lead]).toEqual([`${SCREEN_CSS} .title font-size`, `${SCREEN_CSS} .description font-size`]);
  });

  it('resolves the shell\'s page background without the screen\'s own token bridge: the shell is outside the screen', () => {
    const result = survey.survey(withoutScreenBg(edit(realApp(), SCREEN_CSS, '.screen,\n.screen[data-theme] {\n', '.screen,\n.screen[data-theme] {\n  --surface: #123456;\n')));
    expect([result.look.bg, result.lookFrom.bg]).toEqual(['#ffffff', 'src-app/app/layout/Screen.module.css .screen background-color (shell)']);
  });

  it('leaves a role the kit answers unresolved, with the theme\'s reason, when the theme builds its kit token in code', () => {
    const result = survey.survey(themeWith(realApp(), "'--text-meta-size': mk('12px')"));
    expect([result.look.small, result.lookFrom.small]).toEqual([survey.UNRESOLVED, 'src-app/app/themes/default.ts builds --text-meta-size in code (a call or a template, not a literal): the survey does not run it']);
  });

  it('names the page background rule whose value it cannot resolve', () => {
    const result = survey.survey(addCss(realApp(), SCREEN_CSS, '.root { background-color: var(--nope); }'));
    expect([result.look.bg, result.lookFrom.bg]).toEqual([survey.UNRESOLVED, `${SCREEN_CSS} .root background-color (screen): a value the survey cannot resolve`]);
  });
});

describe('survey-app.mjs never puts the kit palette under an app file\'s name when the theme is blocked or builds a token in code', () => {
  it('leaves a screen\'s colours unresolved when they come through the kit, naming the rule and the theme reason', () => {
    const result = survey.survey(addCss(blockedTheme(realApp()), SCREEN_CSS, '.root { background-color: var(--background); --primary: var(--info); }'));
    expect([result.look.bg, result.look.accent]).toEqual([survey.UNRESOLVED, survey.UNRESOLVED]);
    expect(result.lookFrom.bg).toBe(`${SCREEN_CSS} .root background-color (screen): ${BLOCKED}`);
    expect(result.lookFrom.accent).toBe(BLOCKED);
  });

  it('keeps the screen\'s own literal values when the theme is blocked', () => {
    const result = survey.survey(addCss(blockedTheme(realApp()), SCREEN_CSS, '.root { background-color: #fafafa; --primary: #123456; }'));
    expect([result.look.bg, result.look.accent]).toEqual(['#fafafa', '#123456']);
    expect([result.lookFrom.bg, result.lookFrom.accent]).toEqual([`${SCREEN_CSS} .root background-color (screen)`, `${SCREEN_CSS} .root --primary`]);
  });

  it('leaves the logo colour unresolved when the menu\'s rule resolves it through the kit', () => {
    const result = survey.survey(blockedTheme(realApp(), ", '--left-menu-foreground': 'var(--foreground)'"));
    expect(result.look['mark-color']).toBe(survey.UNRESOLVED);
    expect(result.lookFrom['mark-color']).toBe(`src-app/app/components/ui/sidebar.module.css .sidebar color: ${BLOCKED}`);
  });

  it('leaves the header link and band colours unresolved when they come through the kit, and keeps a band the screen colours itself', () => {
    const root = writeTopApp(mkdtempSync(path.join(tmpdir(), 'fx-proposal-real-')));
    temps.push(root);
    edit(root, 'src-app/app/themes/default.ts', /variables: \{/, 'variables: {\n    ...mystery(),');
    edit(root, 'src-app/app/layout/Menu.module.css', 'font-size: 14px; color: #1d2433;', 'font-size: 14px; color: var(--danger-foreground);');
    const home = 'src-app/mfe_packages/home-mfe/src/screens/home/HomeScreen.module.css';
    const why = 'src-app/app/themes/default.ts spreads mystery(), which the survey does not read: the colours of the theme are not known';
    let result = survey.survey(root);
    expect([result.look.toplink, result.lookFrom.toplink]).toEqual([survey.UNRESOLVED, `src-app/app/layout/Menu.module.css .link color: ${why}`]);
    // .hero takes --primary from the screen's own .root: it stands.
    expect([result.look['band-bg'], result.lookFrom['band-bg']]).toEqual(['#2f6fd6', `${home} .hero background-color`]);
    result = survey.survey(edit(root, home, '.hero { background-color: var(--primary);', '.hero { background-color: var(--info);'));
    expect([result.look['band-bg'], result.lookFrom['band-bg']]).toEqual([survey.UNRESOLVED, `${home} .hero background-color: ${why}`]);
  });

  it('draws the top header\'s link colour and name size with the shell\'s values when the screen re-declares their tokens', () => {
    const root = writeTopApp(mkdtempSync(path.join(tmpdir(), 'fx-proposal-real-')));
    temps.push(root);
    edit(root, 'src-app/app/layout/Menu.module.css', 'font-size: 14px; color: #1d2433;', 'font-size: 14px; color: var(--foreground);');
    edit(root, 'src-app/app/layout/Header.module.css', '.name { font-size: 17px;', '.name { font-size: var(--brand-size, 17px);');
    // The screen's .root already re-declares --foreground (#1d2433); --brand-size is added there too.
    edit(root, 'src-app/mfe_packages/home-mfe/src/screens/home/HomeScreen.module.css', '.root {\n', '.root {\n  --brand-size: 40px;\n');
    const result = survey.survey(root);
    // The kit's --foreground (#0f172a) and the fallback 17px, not the screen's #1d2433 and 40px.
    expect([result.look.toplink, result.lookFrom.toplink, result.lookReal['brand-size']]).toEqual(['#0f172a', 'src-app/app/layout/Menu.module.css .link color', '17px']);
  });

  it('keeps the screen\'s own value of a token the theme builds in code', () => {
    const root = themeWith(realApp(), '...base', "const base = { '--primary': mk('#f00') };\n");
    expect(accentOf(addCss(root, SCREEN_CSS, '.root { --primary: #123456; }'))).toEqual(['#123456', `${SCREEN_CSS} .root --primary`]);
  });

  it('does not let the next token of the list stand for one the theme builds in code', () => {
    const result = survey.survey(themeWith(realApp(), "'--success': '#00aa00', '--success-foreground': mk('#0a0')"));
    expect(result.look.ok).toBe(survey.UNRESOLVED);
    expect(result.lookFrom.ok).toMatch(/^src-app\/app\/themes\/default\.ts builds --success-foreground in code/);
  });

  it('gives a rule\'s own reason, not that of a kit token the theme builds in code', () => {
    const root = themeWith(realApp(), '...base', "const base = { '--text-heading-1-size': mk('2rem') };\n");
    const result = survey.survey(addCss(root, SCREEN_CSS, '.pageTitle { font-size: var(--zzz); }'));
    expect(result.lookFrom.h1).toBe(`${SCREEN_CSS} .pageTitle font-size: a value the survey cannot resolve`);
  });
});

describe('survey-app.mjs reads theme spreads in time linear in their number', { timeout: 600_000 }, () => {
  const rows = (build) => {
    const roots = new Map();
    const at = (n) => { if (!roots.has(n)) roots.set(n, build(n)); return roots.get(n); };
    return { at, done: () => { for (const root of roots.values()) rmSync(root, { recursive: true, force: true }); } };
  };

  it('a theme of many spreads of one const declared after it, whose object grows with them', () => {
    // n spreads of one const that grows with them (80 characters a spread, in an entry that is no pair): reading the const
    // once per spread, not once per name, would grow as their square.
    const { at, done } = rows((n) => themeWith(realApp(), `${'...base, '.repeat(n)}'--card': '#ffffff'`, '', `const base = { '--primary': '#aa0000', pad: '${'x'.repeat(80 * n)}' };\n`));
    try { expect(accentOf(at(500))[0]).toBe('#aa0000'); expectLinear((n) => survey.survey(at(n)), 500, 'theme spreads of one local const'); } finally { done(); }
  });

  it('a theme of spreads of many names imported from one large file', () => {
    // n distinct names exported by one file of n consts: reading the file once per name, not once, would grow as their square.
    const names = (n) => Array.from({ length: n }, (_, i) => `c${i}`);
    const { at, done } = rows((n) => {
      const root = realApp();
      writeFileSync(path.join(root, 'src-app/app/themes/pal.ts'), `${names(n).map((c, i) => `export const ${c} = { '--p${i}': '#000000' };\n`).join('')}export const big = { '--primary': '#abcdef' };\n`);
      return themeWith(root, `${names(n).map((c) => `...${c}, `).join('')}...big, '--card': '#ffffff'`, [...names(n), 'big'].map((c) => `import { ${c} } from './pal';\n`).join(''));
    });
    try { expect(accentOf(at(1000))[0]).toBe('#abcdef'); expectLinear((n) => survey.survey(at(n)), 1000, 'theme spreads of many imported names'); } finally { done(); }
  });

  it.each([
    ['theme entries the variables key reader tries and does not take', 1000, (n) => `${"'variables'          , variables          , ...s, [k]: 1, f(variables), ".repeat(n)}`],
    ['method entries named variables after a modifier, and variables words that are no key', 1000, (n) => `${"get    variables() {}, async variables() {}, *variables() {}, x: a ? variables : b, f: (variables: T) => 1, ".repeat(n)}`],
    ['white space after a quoted variables key with no colon', 20000, (n) => `'variables'${' '.repeat(n)}, `],
    ['white space after a bare variables word with no colon', 20000, (n) => `variables${' '.repeat(n)}, `],
  ])('a theme object of %s', (what, size, grow) => {
    // Every grown entry comes before the variables object the survey reads, so the reading itself is checked too.
    const { at, done } = rows((n) => {
      const root = realApp();
      writeFileSync(path.join(root, 'src-app/app/themes/default.ts'), `export const defaultTheme = { id: 'default', appearance: 'light', default: true, ${grow(n)}variables: { '--primary': '#aa0000' } };\n`);
      return root;
    });
    try { expect(accentOf(at(size))[0]).toBe('#aa0000'); expectLinear((n) => survey.survey(at(n)), size, what); } finally { done(); }
  });

  it('a menu that imports one large file many times', () => {
    // The imported file grows with the imports (40 characters an import), so reading it once per import would grow as their square.
    const { at, done } = rows((n) => {
      const root = realApp();
      writeFileSync(path.join(root, 'src-app/app/components/ui/big.tsx'), `export const big = 1;\nexport const pad = '${'x'.repeat(40 * n)}';\n`);
      return edit(root, 'src-app/app/layout/Menu.tsx', /^/, "import big from '../components/ui/big';\n".repeat(n));
    });
    try { expect(survey.survey(at(2000)).lookFrom['mark-color']).toBe('src-app/app/components/ui/sidebar.module.css .sidebar color'); expectLinear((n) => survey.survey(at(n)), 2000, 'menu imports of one file'); } finally { done(); }
  });
});

describe('survey-app.mjs on the stock shell', () => {
  // Each fact of the unchanged stock shell has one owner test: the title and the background here, then the logo colour,
  // the nav and the router address, each in its own test below.
  it('reads the unchanged stock shell and scaffold: the title from .title, the background from the screen root, and exits 0', () => {
    const root = realApp();
    const result = survey.survey(root);
    // The scaffold's .title is the title; its screen root paints the white-page workaround's var(--surface), which the
    // stock default theme leaves to the kit: the page shows the kit's white surface, named by the screen's own rule.
    expect([result.lookFrom.h1, result.lookFrom['h1-weight'], result.lookFrom.lead]).toEqual([`${SCREEN_CSS} .title font-size`, `${SCREEN_CSS} .title font-weight`, `${SCREEN_CSS} .description font-size`]);
    expect([result.look.bg, result.lookFrom.bg, result.unresolved]).toEqual(['#ffffff', `${SCREEN_CSS} .screen,\n.screen[data-theme] background-color (screen)`, []]);
    expect(survey.main(['--project', root], { log: () => {}, error: () => {} })).toBe(0);
  });
  it('takes the shell\'s global body background when its layout .screen sets none', () => {
    const root = withoutScreenBg(edit(realApp(), 'src-app/app/layout/Screen.module.css', SHELL_BG, ''));
    const result = survey.survey(addCss(root, 'src-app/app/globals.css', 'body { background-color: #222222; }'));
    expect([result.look.bg, result.lookFrom.bg]).toEqual(['#222222', 'src-app/app/globals.css body background-color (shell)']);
  });
  it('takes the active theme\'s --background when neither the screen nor the shell sets a page background', () => {
    const root = withoutGlobalsBg(withoutScreenBg(edit(themeWith(realApp(), "'--background': '#101010'"), 'src-app/app/layout/Screen.module.css', SHELL_BG, '')));
    const result = survey.survey(root);
    expect([result.look.bg, result.lookFrom.bg]).toEqual(['#101010', 'src-app/app/themes/default.ts --background (theme)']);
  });
  it('takes the last of two shell rules for the same element, as CSS does', () => {
    const root = withoutScreenBg(edit(realApp(), 'src-app/app/layout/Screen.module.css', SHELL_BG, ''));
    const result = survey.survey(addCss(root, 'src-app/app/globals.css', 'body {background-color:#111111}\nbody {background-color:#eeeeee}'));
    expect([result.look.bg, result.lookFrom.bg]).toEqual(['#eeeeee', 'src-app/app/globals.css body background-color (shell)']);
  });
  it('shows the body behind a shell .screen whose background is transparent', () => {
    const root = withoutScreenBg(edit(realApp(), 'src-app/app/layout/Screen.module.css', SHELL_BG, '  background: transparent;\n'));
    const result = survey.survey(addCss(root, 'src-app/app/globals.css', 'body {background-color:#222222}'));
    expect([result.look.bg, result.lookFrom.bg]).toEqual(['#222222', 'src-app/app/globals.css body background-color (shell)']);
  });
  it('names where --background is found when neither the screen nor the shell paints: the kit, or the screen\'s own bridge', () => {
    const kit = survey.survey(withoutGlobalsBg(withoutScreenBg(edit(realApp(), 'src-app/app/layout/Screen.module.css', SHELL_BG, ''))));
    expect([kit.look.bg, kit.lookFrom.bg]).toEqual(['#f1f5f9', 'kit theme.css --background (kit)']);
    const bridged = survey.survey(withoutGlobalsBg(withoutScreenBg(edit(edit(realApp(), 'src-app/app/layout/Screen.module.css', SHELL_BG, ''), SCREEN_CSS, '.screen,\n.screen[data-theme] {\n', '.screen,\n.screen[data-theme] {\n  --background: #123456;\n'))));
    expect([bridged.look.bg, bridged.lookFrom.bg]).toEqual(['#123456', `${SCREEN_CSS} .screen --background (screen)`]);
  });
  it('leaves the logo colour unresolved, naming the rule, when the shell\'s .logo colour cannot be resolved', () => {
    const result = survey.survey(edit(realApp(), 'src-app/app/components/ui/sidebar.module.css', /^/, '.logo { color: var(--nope); }\n'));
    expect([result.look['mark-color'], result.lookFrom['mark-color']]).toEqual([survey.UNRESOLVED, 'src-app/app/components/ui/sidebar.module.css .logo color: a value the survey cannot resolve']);
  });
  it('colours the logo from the menu\'s own CSS module, --left-menu-foreground, not the accent', () => {
    const result = survey.survey(realApp());
    expect(result.brandMark.kind).toBe('svg');
    // The SVG logo takes --left-menu-foreground from the menu's own CSS module: the colour of the menu's text.
    expect([result.look['mark-color'], result.look['nav-text']]).toEqual(['color-mix(in oklab, #f1f5f9 70%, #0f172a)', 'color-mix(in oklab, #f1f5f9 70%, #0f172a)']);
    expect(result.lookFrom['mark-color']).toBe('src-app/app/components/ui/sidebar.module.css .sidebar color');
  });
  it('reads nav from <Menu />, not from the right-hand <Sidebar />: without the menu the header is the nav', () => {
    expect(survey.survey(realApp()).nav).toBe('side');
    const result = survey.survey(edit(realApp(), 'src-app/app/layout/Layout.tsx', '<Menu />', ''));
    expect([result.nav, result.chrome.sources.nav]).toEqual(['top', 'src-app/app/layout/Layout.tsx']);
  });
  it('sorts a screen without an order at 999, as the shell does, so one at 1000 comes after it', () => {
    const root = realApp();
    const file = path.join(root, 'src-app/mfe_packages/blank-mfe/mfe.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    const screen = manifest.extensions.find((x) => x.route);
    delete screen.presentation.order;
    manifest.extensions.push({ ...screen, id: `${screen.id}-late`, route: '/late', presentation: { ...screen.presentation, label: 'Late', order: 1000 } });
    writeFileSync(file, JSON.stringify(manifest, null, 2));
    expect(survey.survey(root).screens.map((s) => [s.route, s.order])).toEqual([['/blank-home', null], ['/late', 1000]]);
  });

  it('gives the address the shell\'s router writes, /?screen=<route without the slash>, when the menu builds no link', () => {
    const { links } = survey.survey(realApp());
    expect(links.screens.map((x) => [x.route, x.link])).toEqual([['/blank-home', '/?screen=blank-home']]);
    expect(links.screens[0].source).toMatch(/router/);
    expect(links.mismatch).toBe(true);
  });
});

describe('survey-app.mjs reads the app\'s logo from the Header\'s img', () => {
  const MARK = readFileSync(path.join(repo, 'template-shell/public/frontx-mark.svg'));

  /**
   * The stock shell with the layout's Header replaced by one that draws the mark from an img whose src
   * attribute is written the way a project's Header writes it, and the mark in the app's public/ folder
   * (or not, for the missing-file cases).
   */
  const headerApp = (srcAttr, { publicMark = true, mark = MARK } = {}) => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/layout/Header.tsx'), `export const Header = () => (\n  <header className="header">\n    <img className="mark" ${srcAttr} alt="" width={30} height={30} />\n    <span className="name">FrontX</span>\n  </header>\n);\n`);
    if (publicMark) {
      mkdirSync(path.join(root, 'public'), { recursive: true });
      writeFileSync(path.join(root, 'public/frontx-mark.svg'), mark);
    }
    return root;
  };

  it('reads a template string of the build base URL and a file name as the file in public/', () => {
    const result = survey.survey(headerApp('src={`${import.meta.env.BASE_URL}frontx-mark.svg`}'));
    expect([result.brandMark.kind, result.brandMark.file, result.chrome.mark]).toEqual(['svg', 'public/frontx-mark.svg', 'svg']);
    expect(result.brandMark.why).toBe('the logo public/frontx-mark.svg (the image in src-app/app/layout/Header.tsx), its SVG inlined without <title>');
  });

  it('reads a template string of BASE_URL alone and a file name the same way', () => {
    const result = survey.survey(headerApp('src={`${BASE_URL}frontx-mark.svg`}'));
    expect([result.brandMark.kind, result.brandMark.file]).toEqual(['svg', 'public/frontx-mark.svg']);
  });

  it.each([
    ['the build base URL', 'src={`${import.meta.env.BASE_URL}/frontx-mark.svg`}', '${import.meta.env.BASE_URL}/frontx-mark.svg'],
    ['BASE_URL alone', 'src={`${BASE_URL}/frontx-mark.svg`}', '${BASE_URL}/frontx-mark.svg'],
  ])('takes a template string of %s, a slash and a name, a protocol-relative address at runtime, as outside the app', (what, srcAttr, shown) => {
    const result = survey.survey(headerApp(srcAttr));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe(`an image in src-app/app/layout/Header.tsx from ${shown}, outside the app: drawn as the accent square`);
  });

  it('reads an absolute src as the file in public/', () => {
    const result = survey.survey(headerApp('src="/frontx-mark.svg"'));
    expect([result.brandMark.kind, result.brandMark.file, result.chrome.mark]).toEqual(['svg', 'public/frontx-mark.svg', 'svg']);
    expect(result.brandMark.why).toContain('the image in src-app/app/layout/Header.tsx');
  });

  it.each([
    ['a template literal with dynamic parts after the base URL', 'src={`${BASE_URL}img/${name}.svg`}', '(${BASE_URL}img/${name}.svg)'],
    ['a template literal of another variable than the base URL', 'src={`${CDN_URL}/logo.png`}', '(${CDN_URL}/logo.png)'],
  ])('draws the accent square, never crashing, for %s', (what, srcAttr, shown) => {
    const result = survey.survey(headerApp(srcAttr));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe(`an image in src-app/app/layout/Header.tsx the survey cannot read ${shown}: drawn as the accent square`);
  });

  it('names the missing public file for a template string src, drawing the accent square, not crashing', () => {
    const result = survey.survey(headerApp('src={`${import.meta.env.BASE_URL}frontx-mark.svg`}', { publicMark: false }));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe('an image in src-app/app/layout/Header.tsx the survey cannot find (${import.meta.env.BASE_URL}frontx-mark.svg): the app\'s public/ folder holds no frontx-mark.svg: drawn as the accent square');
  });

  it('names the missing public file for an absolute src the same way', () => {
    const result = survey.survey(headerApp('src="/frontx-mark.svg"', { publicMark: false }));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe('an image in src-app/app/layout/Header.tsx the survey cannot find (/frontx-mark.svg): drawn as the accent square');
  });

  it('refuses a public SVG whose cleaned output is over the byte cap: a long non-ASCII id counts in bytes, not characters', () => {
    // 40000 'é' are 40000 characters but 80000 UTF-8 bytes: a cap measured on the string's length
    // would pass this mark, the byte cap on the cleaned output refuses it.
    const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><path id="${'é'.repeat(40000)}" d="M0 0h30v30h-30z" fill="#0641AD"/></svg>\n`;
    const result = survey.survey(headerApp('src={`${import.meta.env.BASE_URL}frontx-mark.svg`}', { mark }));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toMatch(
      /^the logo public\/frontx-mark\.svg \(the image in src-app\/app\/layout\/Header\.tsx\) cannot be inlined \(the cleaned SVG is (\d+) bytes, over the 65536 byte cap\): drawn as the accent square$/,
    );
    expect(Number(/the cleaned SVG is (\d+) bytes/.exec(result.brandMark.why)[1])).toBeGreaterThan(65536);
  });

  it.each([
    ['the base URL plus a quoted name', "src={import.meta.env.BASE_URL + 'frontx-mark.svg'}"],
    ['BASE_URL alone plus a double-quoted name', 'src={BASE_URL + "frontx-mark.svg"}'],
  ])('reads %s as the file in public/, like the template form', (what, srcAttr) => {
    const result = survey.survey(headerApp(srcAttr));
    expect([result.brandMark.kind, result.brandMark.file]).toEqual(['svg', 'public/frontx-mark.svg']);
    expect(result.brandMark.why).toBe('the logo public/frontx-mark.svg (the image in src-app/app/layout/Header.tsx), its SVG inlined without <title>');
  });

  it('takes the base URL plus a name with a leading slash, a protocol-relative address at runtime, as outside the app', () => {
    const result = survey.survey(headerApp("src={import.meta.env.BASE_URL + '/frontx-mark.svg'}"));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe("an image in src-app/app/layout/Header.tsx from import.meta.env.BASE_URL + '/frontx-mark.svg', outside the app: drawn as the accent square");
  });

  it('cannot read the reverse concatenation, which does not load at runtime, and draws the accent square', () => {
    const result = survey.survey(headerApp("src={'frontx-mark.svg' + import.meta.env.BASE_URL}"));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe("an image in src-app/app/layout/Header.tsx the survey cannot read ('frontx-mark.svg' + import.meta.env.BASE_URL): drawn as the accent square");
  });

  it('reads the concatenated img as the logo, never the next img in the file', () => {
    const root = headerApp("src={import.meta.env.BASE_URL + 'frontx-mark.svg'}");
    const header = path.join(root, 'src-app/app/layout/Header.tsx');
    writeFileSync(header, readFileSync(header, 'utf8').replace('<span className="name">', '<img src="/other.svg" alt="" /><span className="name">'));
    writeFileSync(path.join(root, 'public/other.svg'), MARK);
    expect(survey.survey(root).brandMark.file).toBe('public/frontx-mark.svg');
  });

  // The first <img> is the logo whatever form its src has: one the survey cannot read gives the accent square, never
  // the later <img> the file also holds.
  it.each([
    ['a single-quoted src', "src='/frontx-mark.svg'"],
    ['a quoted name in braces', "src={'/frontx-mark.svg'}"],
    ['a conditional', "src={dark ? '/frontx-mark.svg' : '/frontx-mark-light.svg'}"],
    ['a helper call', "src={asset('frontx-mark.svg')}"],
    ['an onError arrow before src', 'onError={() => setBroken(true)} src="/frontx-mark.svg"'],
  ])('draws the accent square for %s in the first img, never the later img', (what, srcAttr) => {
    const root = headerApp(srcAttr);
    const header = path.join(root, 'src-app/app/layout/Header.tsx');
    writeFileSync(header, readFileSync(header, 'utf8').replace('<span className="name">', '<img src="/other.svg" alt="" /><span className="name">'));
    writeFileSync(path.join(root, 'public/other.svg'), MARK);
    const result = survey.survey(root);
    expect([result.brandMark.kind, result.brandMark.file ?? null]).toEqual(['logo', null]);
    expect(result.brandMark.why).toBe('the first image in src-app/app/layout/Header.tsx has a src the survey cannot read: drawn as the accent square');
  });

  it('reads an inline SVG logo next to an avatar img whose src the survey cannot read', () => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/layout/Header.tsx'), `export const Header = ({ user }) => (\n  <header className="header">\n    <svg className="logo" viewBox="0 0 30 30" aria-label="brand"><rect width="30" height="30" /></svg>\n    <img className="avatar" src={user.avatarUrl} alt="" />\n  </header>\n);\n`);
    const result = survey.survey(root);
    expect([result.brandMark.kind, result.brandMark.file]).toEqual(['svg', 'src-app/app/layout/Header.tsx']);
    expect(result.brandMark.why).toBe('the inline logo in src-app/app/layout/Header.tsx, its SVG inlined without class');
  });

  // The look-behind for a brand word stops at the end of an <img> before the <svg>: the img's own logo class does not make
  // an icon svg after it the logo.
  it('draws the accent square for an unreadable logo img before an icon svg, never the icon', () => {
    const root = realApp();
    writeFileSync(path.join(root, 'src-app/app/layout/Header.tsx'), `export const Header = () => (\n  <header className="header">\n    <img className="logo" src={logoUrl()} alt="" />\n    <button><svg viewBox="0 0 10 10"><path d="M2 4l3 3 3-3" /></svg></button>\n  </header>\n);\n`);
    const result = survey.survey(root);
    expect([result.brandMark.kind, result.brandMark.file ?? null]).toEqual(['logo', null]);
    expect(result.brandMark.why).toBe('the first image in src-app/app/layout/Header.tsx has a src the survey cannot read: drawn as the accent square');
  });

  // The first image of the first file that holds one is the logo: one whose src the survey cannot read gives the accent
  // square, though the stock Menu, a later file, draws the FrontX logo component.
  it('draws the accent square for an earlier file\'s first image it cannot read, never the logo of a later file', () => {
    const result = survey.survey(headerApp('src={user.avatarUrl}'));
    expect([result.brandMark.kind, result.brandMark.file ?? null]).toEqual(['logo', null]);
    expect(result.brandMark.why).toBe('the first image in src-app/app/layout/Header.tsx has a src the survey cannot read: drawn as the accent square');
  });

  it.each([
    ['an absolute src', 'src="/frontx-mark.svg?v=2"'],
    ['a template string src', 'src={`${import.meta.env.BASE_URL}frontx-mark.svg?v=2`}'],
  ])('strips a query string before resolving %s', (what, srcAttr) => {
    const result = survey.survey(headerApp(srcAttr));
    expect([result.brandMark.kind, result.brandMark.file]).toEqual(['svg', 'public/frontx-mark.svg']);
  });

  it('reads a protocol-relative src as an image outside the app, never as a comment', () => {
    const result = survey.survey(headerApp('src="//cdn.example/frontx-mark.svg"'));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe('an image in src-app/app/layout/Header.tsx from //cdn.example/frontx-mark.svg, outside the app: drawn as the accent square');
  });

  it('refuses an absolute src that climbs out of public/', () => {
    const root = headerApp('src="/../secret.svg"');
    writeFileSync(path.join(root, 'secret.svg'), MARK);
    const result = survey.survey(root);
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe('an image in src-app/app/layout/Header.tsx the survey cannot find (/../secret.svg): drawn as the accent square');
  });

  it.each([
    ['an absolute src', 'src="/img/../../secret.svg"', 'the survey cannot find (/img/../../secret.svg)'],
    ['a template string src', 'src={`${BASE_URL}img/../../secret.svg`}', 'the survey cannot read (${BASE_URL}img/../../secret.svg)'],
  ])('refuses %s whose segments climb out of public/', (what, srcAttr, said) => {
    const root = headerApp(srcAttr);
    writeFileSync(path.join(root, 'secret.svg'), MARK);
    const result = survey.survey(root);
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe(`an image in src-app/app/layout/Header.tsx ${said}: drawn as the accent square`);
  });

  it.each([
    ['an absolute src to a file whose own name starts with ..', 'src="/..frontx-mark.svg"', 'public/..frontx-mark.svg'],
    ['a template string src whose .. segment stays inside public/', 'src={`${BASE_URL}img/../..frontx-mark.svg`}', 'public/..frontx-mark.svg'],
  ])('reads %s', (what, srcAttr, file) => {
    const root = headerApp(srcAttr);
    writeFileSync(path.join(root, 'public/..frontx-mark.svg'), MARK);
    const result = survey.survey(root);
    expect([result.brandMark.kind, result.brandMark.file]).toEqual(['svg', file]);
  });

  it('keeps a second // inside a quoted src, never reading it as a comment', () => {
    const result = survey.survey(headerApp('src="//cdn.example/a//frontx-mark.svg"'));
    expect(result.brandMark.kind).toBe('logo');
    expect(result.brandMark.why).toBe('an image in src-app/app/layout/Header.tsx from //cdn.example/a//frontx-mark.svg, outside the app: drawn as the accent square');
  });
});

/**
 * The base pair comes whole (the check refuses a survey.json look with one of bg and text alone), so a value of the
 * pair the drawing cannot take is kept in the look as unresolved with its reason, never left out: each form below
 * made the survey drop exactly one half and write a survey.json its own check refused.
 */
describe('survey-app.mjs keeps a dropped half of the base pair as unresolved', () => {
  const THEME = 'node_modules/@gears-frontx/ui-kit/dist/theme.css';
  const SCREEN_ROOT = '.screen,\n.screen[data-theme] {\n';
  const DROPPED = [
    ['light-dark()', 'light-dark(#ffffff, #111111)'],
    ['a system colour', 'Canvas'],
    ['another system colour', 'Field'],
    ['a deprecated system colour', 'Window'],
    ['inherit', 'inherit'],
    ['initial', 'initial'],
    ['unset', 'unset'],
    ['revert', 'revert'],
    ['a relative colour', 'rgb(from #ffffff r g b)'],
    ['a value with !important', '#ffffff !important'],
    ['env()', 'env(--x, #ffffff)'],
    ['attr()', 'attr(data-bg type(<color>), #ffffff)'],
  ];
  const expectPair = (result, half, other, value) => {
    expect(result.look[half]).toBe('unresolved');
    expect(result.look[other]).toBe(value);
    expect(result.unresolved).toContain(`look.${half}`);
    expect(result.dropped.map((d) => d.key)).toContain(`look.${half}`);
    expect(result.lookFrom[half]).toMatch(/: not a colour the drawing can take$/);
    expect(result.appLookCss).toContain(`/* --d-${half}: unresolved, read the file lookFrom names in survey.json */`);
  };

  it.each(DROPPED)('keeps bg as unresolved when the screen root paints %s', (what, value) => {
    expectPair(survey.survey(edit(realApp(), SCREEN_CSS, SHELL_BG, `  background-color: ${value};\n`)), 'bg', 'text', '#0f172a');
  });

  it.each([
    ['a gradient', 'background: linear-gradient(#ffffff, #eeeeee);'],
    ['a colour beside an image', 'background: #ffffff url(x.png);'],
  ])('keeps bg as unresolved when the screen root paints %s through the background shorthand', (what, declaration) => {
    expectPair(survey.survey(edit(realApp(), SCREEN_CSS, SHELL_BG, `  ${declaration}\n`)), 'bg', 'text', '#0f172a');
  });

  it.each([...DROPPED.map(([what, value]) => [what, value === 'Canvas' ? 'CanvasText' : value]), ['a var() with a fallback', 'var(--nope, #ffffff)']])(
    'keeps text as unresolved when the kit gives --foreground as %s',
    (what, value) => {
      expectPair(survey.survey(edit(realApp(), THEME, '--foreground: #0f172a;', `--foreground: ${value};`)), 'text', 'bg', '#ffffff');
    },
  );

  it.each(DROPPED.map(([what, value]) => [what, value === 'Canvas' ? 'CanvasText' : value]))(
    'keeps text as unresolved when the screen root re-declares --foreground as %s',
    (what, value) => {
      expectPair(survey.survey(edit(realApp(), SCREEN_CSS, SCREEN_ROOT, `${SCREEN_ROOT}  --foreground: ${value};\n`)), 'text', 'bg', '#ffffff');
    },
  );

  it('writes a survey.json the check passes once the page fills the dropped half as references/propose.md says', () => {
    // Child processes, as the documents run them: the survey writes the record, the check reads the folder.
    const root = realpathSync(edit(realApp(), SCREEN_CSS, SHELL_BG, '  background-color: light-dark(#ffffff, #111111);\n'));
    const folder = path.join(root, '.frontx/proposals/pair/r1');
    const run = (script, args) => {
      try {
        return { code: 0, out: execFileSync(process.execPath, [path.join(skill, 'scripts', script), ...args], { encoding: 'utf8' }) };
      } catch (e) {
        return { code: e.status, out: `${e.stdout}${e.stderr}` };
      }
    };
    const surveyed = run('survey-app.mjs', ['--project', root, '--json', '--out', path.join(folder, 'survey.json')]);
    expect(surveyed.code).toBe(1);
    const written = JSON.parse(readFileSync(path.join(folder, 'survey.json'), 'utf8'));
    expect([written.look.bg, written.look.text]).toEqual(['unresolved', '#0f172a']);
    // The worked example's page with the survey's own app-look block: the unresolved half is left as printed first,
    // then filled with the value read from the file lookFrom names and a reason comment beside it.
    const example = readFileSync(path.join(skill, 'assets/proposals/account-settings/r1/proposal.html'), 'utf8');
    const withBlock = (css) => example.replace(/<style id="app-look">\n[\s\S]*?\n<\/style>/, () => `<style id="app-look">\n${css}\n</style>`);
    const recordFindings = (css) => {
      writeFileSync(path.join(folder, 'proposal.html'), withBlock(css));
      return run('check-proposal.mjs', [folder]).out.split('\n').filter((line) => /survey\.json: |\[app-look\]/.test(line));
    };
    const pending = written.appLookCss;
    expect(recordFindings(pending)).toEqual([expect.stringContaining('survey.json left --d-bg unresolved; fill it from the files the survey names')]);
    const filled = pending.replaceOrFail(
      '  /* --d-bg: unresolved, read the file lookFrom names in survey.json */',
      '  --d-bg: #ffffff; /* why: HomeScreen.module.css .screen background-color is light-dark(#ffffff, #111111), the light side */',
    );
    expect(recordFindings(filled)).toEqual([]);
  });
});
