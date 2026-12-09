#!/usr/bin/env node
/**
 * Survey of a FrontX app for the frontx-design-proposal skill
 * (references/propose.md, step 1). Reads files only; no model, no build, no
 * browser, no network.
 *
 *   node survey-app.mjs [--project <root>] [--json] [--out <file>]
 *
 * It reports the app as it renders, not as the kit would draw it:
 * - screens: the screen extensions the app registers and shows. A package
 *   whose mfe.json says templateExample: true, a blank scaffold (name starts
 *   with "_") and, when public/generated-packages.json exists, a package
 *   that is not in it are listed apart under notShown, never as screens;
 * - services, mocks and design files (DESIGN.md and any other DESIGN*.md at
 *   the root, any design contract under .frontx outside .frontx/ai);
 * - the chrome: side menu or top header, where the header links sit, how the
 *   active link is marked (underline, pill or filled), the app name and its
 *   mark, and whether a phone shows a second row of links or a menu button,
 *   each with the file it was read from;
 * - brandMark, brandDefs and brandHtml: the shell's own logo, an SVG cleaned
 *   for inlining or a small image as a data URI (RASTER_CAP), else the accent
 *   square or initials with the reason; an SVG logo is defined once per page
 *   (brandDefs, a <symbol id="brand-mark">) and brandHtml, the brand as every
 *   drawn header writes it, refers to it with <use>;
 * - the look: every --d-* value of the drawing kit, resolved in the order the
 *   app uses it: the CSS Modules of the shown screens (their root's kit token
 *   bridge, page heading, lead, content column, cards, buttons, counters,
 *   table headers; the content column's width without its padding when the
 *   app's global reset or the column itself sets border-box) and of the
 *   shell's header and menu, then the active theme's own variables object (its
 *   literal pairs and those of a const object it spreads, followed one level,
 *   in source order, a later entry winning;
 *   a value built in code or a spread it cannot follow is unresolved), then
 *   the installed kit (theme.css and its component styles). Each value names its source; where the kit's value
 *   and the app's differ the app's wins and the survey says so;
 * - scale: real pixel sizes are scaled to the drawing window by one rule
 *   (SCALE_RULE below), so the agent never computes them;
 * - screenLooks: per shown screen, what it uses beyond the shared values:
 *   its own page heading when it differs from the shared one, the section
 *   heading, and the coloured bands (background and text colours from the
 *   app's own tokens); the first screen with bands sets --d-band-*, the
 *   first with a section heading sets --d-section;
 * - links: the address each screen's links carry as the app renders them
 *   (the shell's menu links, literal links in the screens' code), and
 *   whether they disagree with the registered route; a route template
 *   counts only where a link is built from it (an href or to prop, a
 *   navigation call, or a small helper named for addresses), templates that
 *   disagree leave the links unresolved, and so does a layout that builds
 *   links from code the survey does not read (link form not detected);
 * - variants: the drawing kit classes the app window, its navigation, the
 *   phone header and the brand take;
 * - appLookCss: the app-look style block for the proposal page.
 *
 * The project is untrusted input. Every value copied into the page passes a
 * strict allow-list for its kind (LOOK_KINDS: a colour, a length, a font
 * family list, a weight, a keyword), under the kind's length cap
 * (LOOK_VALUE_CAPS) read before its shape; a value that does not fit is never
 * written and is listed under dropped with the reason. A colour is a hex
 * colour, a CSS named colour (NAMED_COLOURS, not any word) or a colour
 * function whose arguments are read token by token as colour syntax only. A logo is embedded
 * only from a regular file whose real path lies inside the project, under
 * its size cap, whose first bytes match its extension. Every file is read
 * only when its real path lies inside the project (or inside the installed
 * kit's own folder, for the kit's styles: the real folder
 * node_modules/@gears-frontx/ui-kit leads to, a link included, from which only
 * theme.css and the CSS under chunks are read; every other read takes the
 * project root only, so a project link into the kit folder is a link out of
 * the project), and every folder is listed only
 * when its real path lies there too: a folder the survey starts from (a walk,
 * the themes, the packages, the global stylesheets) that is a link out of the
 * project is not listed, and inside a folder the walk follows no symbolic
 * link, so no name of a file outside the project reaches the output; a link
 * there that leads to a folder, or names a file the walk would have read, is
 * listed under skipped (the reason says when it leads to a regular file inside
 * the project, the one kind references/propose.md lets the agent read). Nothing
 * the project holds stops the survey or drops out of sight: a file over
 * TEXT_CAP or not a regular file, a CSS file with @media rules nested deeper
 * than MEDIA_DEPTH_CAP (the rest of it is not read), a file or a folder the survey cannot read
 * (no permission), a link to nothing or out of the project, a
 * file where a folder is expected, a folder out of the project, an empty
 * manifest and a manifest that does not parse or has the wrong shape are each
 * listed under skipped with the reason, and each counts as unresolved. Only a
 * project root the survey cannot list is an input error. Every pattern runs in time linear in
 * the text it reads (tags and comments are read by scanning, not by
 * backtracking patterns).
 *
 * A file with more than one hard link is not read: an archive can deliver a
 * hard link to a file outside the folder it is extracted into, and the path
 * inside the project would pass the containment check. Such a file under the
 * project root (a text file, a design file, the logo) is listed under skipped
 * with that reason and counts as unresolved; a logo is drawn as the accent
 * square with it. Only the look reading of the kit's own style files
 * (theme.css and the CSS under chunks, inside the kit folder) is exempt,
 * because package stores install files as hard links: refusing them would
 * leave every such install without its look. The project can make such a file
 * a hard link to any CSS file, so what a kit style file can put into the
 * survey is bounded instead: a kit declaration name is used only to look a
 * value up and is never written, each value that fits no look kind (a colour, a length or a calc of lengths, a
 * font family list of plain characters, a weight, a text case, each
 * length-capped as written, before a var() in it is read) is replaced by
 * KIT_HIDDEN, a kit value that does not fit its key is listed under dropped
 * as KIT_HIDDEN, never as written, a kit value is written as the
 * kit's side of an app value only when it fits the key's kind, and a kit
 * selector is matched but never written. Text, markup, a path or an address in
 * a kit file never reaches the output; a value that fits a look kind does
 * (that is the cost of reading the look of a package store install). Every
 * other read, the logo and the reason given for a skipped link included,
 * applies the hard link rule wherever the file lies. The project chooses where the kit link leads, so a
 * kit folder whose real path is the project root, a folder above it, or a
 * folder of the project outside its node_modules is not used: it is listed
 * under skipped with the reason and counts as unresolved.
 *
 * Output: a short readable list, then the JSON; with --json only the JSON;
 * with --out <file> the JSON is written to that file and the list is printed.
 * The --out path follows the link rule of every record script (link-guard.mjs):
 * a symbolic link at any level of it, the file included, is refused and named,
 * so the real path is given instead; the only exception is the working folder
 * and its parents. A missing folder is made, and the JSON goes to a new file
 * that is renamed onto the target, so it is never written through a symbolic
 * or a hard link.
 * Exit 0 everything resolved, 1 something unresolved (printed "unresolved":
 * the agent fills it by reading the files the list names, a skipped one only
 * as references/propose.md step 1 allows), 2 input error
 * (bad flag, no such folder, a project root it cannot list, --out not
 * writable or a symbolic link). The
 * CLI runs only when this file is the entry point.
 */
import { closeSync, existsSync, fchmodSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { guardPath } from './link-guard.mjs';

const USAGE = `usage: node survey-app.mjs [--project <root>] [--json] [--out <file>]

  --project <root>   The FrontX project root (default: the current folder)
  --json             Print only the JSON
  --out <file>       Write the JSON to <file> (for example the revision's survey.json)
  --help             Print this message

Exit 0 everything resolved, 1 something unresolved, 2 input error.`;

export const UNRESOLVED = 'unresolved';

/** The drawing window stands for a desktop screen of this width. */
const SCREEN_WIDTH = 1440;
const WINDOW_WIDTH = 1120;
const SCALE_RULE = 'A desktop size in pixels is drawn at round(px * 1120 / 1440), never below min(px, 16) px, so text stays readable; the phone window is 390 px like the phone, so phone sizes are drawn as they are; em values, weights and colours are not scaled.';

/** The drawn size of a real desktop size in pixels. */
export const scalePx = (px) => Math.max(Math.min(px, 16), Math.round((px * WINDOW_WIDTH) / SCREEN_WIDTH));

/** Colour and font properties: kit tokens in order of preference. */
const LOOK_TOKENS = {
  bg: ['--background'],
  surface: ['--card'],
  text: ['--foreground'],
  muted: ['--muted-foreground'],
  subtle: ['--muted'],
  line: ['--border'],
  accent: ['--primary'],
  'accent-text': ['--primary-foreground'],
  ok: ['--success-foreground', '--success'],
  'ok-soft': ['--success-soft'],
  warn: ['--warning-foreground', '--warning'],
  'warn-soft': ['--warning-soft'],
  danger: ['--danger-foreground', '--danger'],
  'danger-soft': ['--danger-soft'],
  info: ['--info'],
  'info-soft': ['--info-soft'],
  'nav-bg': ['--left-menu', '--sidebar'],
  'nav-text': ['--left-menu-foreground', '--sidebar-foreground'],
  'nav-active': ['--left-menu-selected', '--primary'],
  'nav-active-text': ['--left-menu-selected-foreground', '--primary-foreground'],
  font: ['--font-sans'],
};

/**
 * Sizes and shapes read from the shown screens' CSS Modules. sel: selector
 * patterns in order of preference; prop: properties in order; at: desktop
 * (the widest min-width rule up to 1440, scaled) or phone (the base rule,
 * not scaled); kit: the kit token when the app sets nothing.
 */
// .title, .screen and .description are the class names of the screen scaffold (template-mfe's _blank-mfe).
const TITLE = [/pageTitle/i, /pageHeading/i, /(^|[\s,])h1\b/, /heroTitle/i, /\.title(?![\w-])/];
/**
 * The screen root: the page background and the kit token bridge. Only a selector whose subject is the root class alone
 * counts (.screen, .dark .screen, a list with .screen in it), never one of its descendants (.screen .notice).
 */
const PAGE_ROOT = /(?:^|[\s>+~,])\.(root|screen)\s*(?=,|$)/;
/**
 * The shell's own page background behind the screen, innermost first: the stock shell's layout/Screen.module.css
 * .screen (background-color: var(--background)) wraps every screen; the global CSS's #root, body and html are under it,
 * in that order.
 */
const globalElement = (name) => new RegExp(`(^|,)\\s*${name}\\s*(?=,|$)`);
const SHELL_PAGE = [['src-app/app/layout/Screen.module.css', PAGE_ROOT], ...['#root', 'body', 'html'].map((name) => ['src-app/app/globals.css', globalElement(name)])];
/** The roles the scaffold names: with the shown screens' CSS Modules read, no match leaves them unresolved, not the kit's. */
const SCAFFOLD_ROLES = new Set(['h1', 'h1-phone', 'h1-weight', 'h1-track']);
const COLUMN = [/\.column\b/, /\.container\b/, /\.content\b/, /\.page\b/];
const BUTTON = [/\.(cta|button|btn)\w*/i];
const PAGE_ROLES = {
  h1: { sel: TITLE, prop: ['font-size'], at: 'desktop', kit: '--text-heading-1-size' },
  'h1-phone': { sel: TITLE, prop: ['font-size'], at: 'phone', kit: '--text-heading-1-size' },
  'h1-weight': { sel: TITLE, prop: ['font-weight'], at: 'desktop', kit: '--text-heading-1-weight', raw: true },
  'h1-track': { sel: TITLE, prop: ['letter-spacing'], at: 'desktop', kit: '--text-heading-1-tracking', raw: true },
  h2: { sel: [/cardTitle\b/i, /sectionTitle/i, /(^|[\s,])h2\b/], prop: ['font-size'], at: 'desktop', kit: '--text-heading-2-size' },
  lead: { sel: [/pageLead/i, /\.lead\b/i, /\.description(?![\w-])/], prop: ['font-size'], at: 'desktop', kit: '--text-body-size' },
  body: { sel: [/\.body\b/], prop: ['font-size'], at: 'desktop', kit: '--text-body-size' },
  small: { sel: [/\.(label|meta|small|note)\b/], prop: ['font-size'], at: 'desktop', kit: '--text-meta-size' },
  stat: { sel: [/(kpi|stat|metric|count)\w*(value|number|figure)/i, /\.(kpi|stat|metric)\b/i], prop: ['font-size'], at: 'desktop', kit: '--text-kpi-size' },
  radius: { sel: [/card/i], prop: ['border-radius'], at: 'desktop', kit: '--radius', raw: true },
  gutter: { sel: COLUMN, prop: ['padding-inline', 'padding'], side: 'x', at: 'desktop' },
  'gutter-phone': { sel: COLUMN, prop: ['padding-inline', 'padding'], side: 'x', at: 'phone' },
  max: { sel: COLUMN, prop: ['max-width'], at: 'desktop', content: true },
  top: { sel: [/pageHead/i, /\.head\b/i], prop: ['padding-top', 'padding'], side: 'top', at: 'desktop' },
  'top-phone': { sel: [/pageHead/i, /\.head\b/i], prop: ['padding-top', 'padding'], side: 'top', at: 'phone' },
  'btn-h': { sel: BUTTON, prop: ['--control-height-lg', 'height', 'min-height'], at: 'desktop', kit: '--control-height-md' },
  'btn-radius': { sel: BUTTON, prop: ['--radius-lg', 'border-radius'], at: 'desktop', raw: true },
  'th-case': { sel: [/tableHead|columnHead|(^|[\s,])th\b/i], prop: ['text-transform'], at: 'desktop', raw: true },
  // The active tab's text: the kit's line tabs keep --secondary-foreground; an app may colour it.
  'tab-active': { sel: [/tab\w*(\[data-(active|state=["']?active)|\[aria-selected|--active\b|Active\b|\.active\b)/i], prop: ['color'], at: 'desktop', kit: '--secondary-foreground', raw: true },
};

/** The kind of every --d-* value; a value the survey copies must fit its kind, else it is dropped. */
const COLOUR_KEYS = ['bg', 'surface', 'text', 'muted', 'subtle', 'line', 'accent', 'accent-text', 'ok', 'ok-soft', 'warn', 'warn-soft', 'danger', 'danger-soft', 'info', 'info-soft', 'nav-bg', 'nav-text', 'nav-active', 'nav-active-text', 'tab-active', 'toplink', 'toplink-active', 'band-bg', 'band-text', 'band-alt-bg', 'band-alt-text', 'mark-color'];
const LENGTH_KEYS = ['h1', 'h1-phone', 'h1-track', 'h2', 'lead', 'body', 'small', 'stat', 'radius', 'gutter', 'gutter-phone', 'max', 'top', 'top-phone', 'btn-h', 'btn-radius', 'nav-h', 'nav-pad', 'nav-gap', 'nav-size', 'brand-size', 'mark', 'nav-h-phone', 'navrow-h-phone', 'band-title', 'band-title-phone', 'section', 'section-phone'];
/**
 * The kind of every --d-* value, read by Object.hasOwn so no inherited property names a kind (O3):
 * lookValueFits('constructor', x) reads 'constructor' as a plain name the kit does not define, as the
 * checker's Map held it, never as Object.prototype.constructor. Exported for the checker, which reads
 * the same table instead of keeping one of its own (the one grammar of the bundle, O1-r2).
 */
export const LOOK_KINDS = {};
for (const k of COLOUR_KEYS) LOOK_KINDS[k] = 'colour';
for (const k of LENGTH_KEYS) LOOK_KINDS[k] = 'length';
LOOK_KINDS.font = 'font family list';
LOOK_KINDS['h1-weight'] = 'weight';
LOOK_KINDS['band-title-weight'] = 'weight';
LOOK_KINDS['th-case'] = 'text case';
const COLOUR_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'oklch', 'oklab', 'lab', 'lch', 'color', 'color-mix']);
/**
 * The CSS named colours, with transparent and currentcolor: the only single words a colour may be.
 * The one list of the bundle: the survey's colour shape, the frame's contrast reading and the checker
 * (which imports the grammar from here, O1) read their names from it.
 */
export const NAMED_COLOURS = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki
darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow
grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen
linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise
mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
whitesmoke yellow yellowgreen transparent currentcolor`.split(/\s+/));
/**
 * The colour spaces color-mix() takes (CSS Color 4, 13.1: the rectangular ones and the polar ones). The
 * words that are no space of their own ("in", "hue", the method words) are not here, so a first argument
 * they name is refused (item 6 of .golem/s2/ocr-palette-149-r2.md).
 */
const COLOUR_SPACE_WORDS = new Set(['srgb', 'srgb-linear', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz', 'xyz-d50', 'xyz-d65', 'lab', 'oklab', 'lch', 'oklch', 'hsl', 'hwb']);
/** The four polar colour spaces: the only ones a hue interpolation method may follow (CSS Color 4, 13.1). */
const POLAR_SPACE_WORDS = new Set(['hsl', 'hwb', 'lch', 'oklch']);
/** The hue interpolation method words; each stands beside "hue", as "longer hue" is written. */
const HUE_METHOD_WORDS = new Set(['shorter', 'longer', 'increasing', 'decreasing']);
/** The words of a color-mix() first argument the token reader passes on: "in", "hue" and the method words. */
const COLOUR_MIX_WORDS = new Set(['in', 'hue', ...HUE_METHOD_WORDS]);
const COLOUR_NUMBER = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(%|deg|grad|rad|turn)?/iy;
/** A hex colour has 3, 4, 6 or 8 digits. */
const COLOUR_HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})/iy;
const COLOUR_WORD = /[a-z][a-z0-9-]*/y;
export const COLOUR_HEX_ONLY = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const asciiLower = (v) => v.replace(/[A-Z]/g, (c) => c.toLowerCase());
/**
 * The ASCII white space off both ends, nothing more (F4): JavaScript's trim() would also strip a
 * no-break space, a line or paragraph separator or U+FEFF, and a value with one of those at its end is
 * no colour to a browser, so it must not pass the kind check because trim made it look like one.
 * Trimmed by one pass over a character class, never by an anchored pattern over a long run.
 */
export const asciiTrim = (v) => {
  let a = 0;
  let b = v.length;
  while (a < b && isWs(v[a])) a += 1;
  while (b > a && isWs(v[b - 1])) b -= 1;
  return a === 0 && b === v.length ? v : v.slice(a, b);
};
/** The ASCII white space of HTML and CSS: the only white space a browser folds in both. */
const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
/**
 * A number as a colour channel may carry it, its unit read beside it, never stripped: a bare number, a
 * percentage, or an angle (deg, grad, rad, turn). The unit decides where the token may stand, so
 * fitsColourCall and frameChannel hold each channel to the units its function takes (an angle only in the
 * hue of hsl/hsla and the h of oklch, O4; a percentage only where one means something).
 */
const readColourNumber = (v, i) => {
  COLOUR_NUMBER.lastIndex = i;
  const m = COLOUR_NUMBER.exec(v);
  return m === null ? null : { unit: m[1] ?? '', text: m[0], end: m[0].length };
};
/**
 * One colour function call, read token by token from `at` (just past its "("): { end, args }, or null
 * when the text is not colour syntax. args are the top-level comma-separated arguments, each a list of
 * tokens ({ kind: 'num', unit, text } | { kind: 'word', value } | { kind: 'hex', value } | { kind: 'fn',
 * fn, args }), a nested call already read counting as one "fn" token. Every token is a number (sign,
 * decimal part, exponent, then % or an angle unit), a word, a comma, or a slash standing alone between
 * tokens (the alpha separator); a word that opens a "(" is a nested colour function, read by the same
 * rule and checked by the same shapes, four deep at most. Nothing else: no dot outside a number, no free
 * word, no empty position (at least one token, and a token before every "," and before ")").
 */
export function readColourCall(v, fn, at, depth) {
  const args = [[]];
  let i = at;
  for (;;) {
    while (i < v.length && isWs(v[i])) i += 1;
    if (i >= v.length) return null;
    const c = v[i];
    if (c === ')') return args[args.length - 1].length ? { end: i + 1, args } : null;
    if (c === ',') {
      if (!args[args.length - 1].length) return null;
      args.push([]);
      i += 1;
      continue;
    }
    if (c === '/') {
      const last = args[args.length - 1];
      if (!last.length || last[last.length - 1].kind === '/') return null;
      last.push({ kind: '/' });
      i += 1;
      continue;
    }
    let m;
    const num = readColourNumber(v, i);
    if (num !== null) {
      args[args.length - 1].push({ kind: 'num', unit: num.unit, text: num.text });
      i += num.end;
    } else if (fn === 'color-mix' && (COLOUR_HEX.lastIndex = i, m = COLOUR_HEX.exec(v))) {
      args[args.length - 1].push({ kind: 'hex', value: m[0] });
      i += m[0].length;
    } else if ((COLOUR_WORD.lastIndex = i, m = COLOUR_WORD.exec(v))) {
      const word = m[0];
      i += word.length;
      if (fn === 'color-mix' && v[i] === '(' && COLOUR_FUNCTIONS.has(word) && depth < 4) {
        const nested = readColourCall(v, word, i + 1, depth + 1);
        if (nested === null || !fitsColourCall(word, nested.args)) return null;
        args[args.length - 1].push({ kind: 'fn', fn: word, args: nested.args });
        i = nested.end;
      } else {
        // The one word a non-mix colour call takes is "none", a missing channel; color() opens with its
        // space word (CSS Color 4, 10.1), held to the spaces the shape reads by fitsColourCall. The
        // words of a color-mix() first argument pass the token read and are held to their places by
        // fitsColourCall, so "in hue" or a hue method after a rectangular space is refused there.
        if (!(word === 'none'
          || (fn === 'color' && args[0].length === 0 && COLOUR_SPACE_WORDS.has(word))
          || (fn === 'color-mix' && (COLOUR_SPACE_WORDS.has(word) || COLOUR_MIX_WORDS.has(word) || NAMED_COLOURS.has(word))))) return null;
        args[args.length - 1].push({ kind: 'word', value: word });
      }
    } else return null;
    // A token ends at a space, a comma, a slash or ")": "1px2" or "#fffg" is not one token.
    if (i < v.length && !isWs(v[i]) && !',/)'.includes(v[i])) return null;
  }
}
/** Where a number is expected, the word "none" stands for one (a missing component): the space form only. */
export const isColourNumber = (t) => t.kind === 'num' || (t.kind === 'word' && t.value === 'none');
/** A number token whose unit is an angle: an angle is a hue, nothing else (O4). */
const isAngleToken = (t) => t.kind === 'num' && t.unit !== '' && t.unit !== '%';
/** Where each hue-bearing function keeps its hue: hsl and hsla first, oklch and lch third (CSS Color 4, 7, 9.3, 9.4; item 1 of ocr-palette-149-r2). */
const HUE_INDEX = { hsl: 0, hsla: 0, oklch: 2, lch: 2 };
/**
 * The modern space form of one argument: three channels, or those with an alpha after a "/" (F3: the
 * alpha may be a number or a percentage whatever the channels are). An angle stands only where the
 * function keeps its hue, and a percentage stands in no hue: a hue is a number or an angle (CSS Color 4,
 * 7, 9.3, 9.4), never a percentage (item 5 of ocr-palette-149-r2).
 */
const colourSpaceForm = (fn, t) => (t.length === 3 || t.length === 5)
  && t.every((x, i) => {
    if (i === 3) return x.kind === '/';
    if (!isColourNumber(x)) return false;
    if (isAngleToken(x)) return HUE_INDEX[fn] === i;
    return HUE_INDEX[fn] === i ? x.unit !== '%' : true;
  });
/**
 * The legacy comma form: three or four arguments of one number each (F3: all channels percentages or all
 * numbers, mixed the way Chrome refuses; the word none is refused, the comma form of CSS Color 4 takes
 * none nowhere). The hue of hsl/hsla stands first, an angle or a bare number, never a percentage, and its
 * saturation and lightness are percentages, as the legacy syntax of CSS Color 4 (7) writes them. Only
 * hsl/hsla have a legacy form here: lab, lch, oklab and oklch take none (CSS Color 4, 9.3, 9.4).
 */
const colourCommaForm = (fn, args) => {
  if (args.length !== 3 && args.length !== 4) return false;
  const channels = args.slice(0, 3);
  if (!channels.every((a) => a.length === 1 && a[0].kind === 'num')) return false;
  const units = channels.map((a) => a[0].unit);
  if (HUE_INDEX[fn] === 0) {
    if (units[0] === '%') return false;
    if (!units.slice(1).every((u) => u === '%')) return false;
  } else {
    if (units.some((u) => u === 'deg' || u === 'grad' || u === 'rad' || u === 'turn')) return false;
    if (!(units.every((u) => u === '%') || units.every((u) => u === ''))) return false;
  }
  if (args.length === 4) {
    const alpha = args[3];
    if (alpha.length !== 1 || alpha[0].kind !== 'num' || isAngleToken(alpha[0])) return false;
  }
  return true;
};
/** The color() spaces the resolver reads: one of these, then three components (CSS Color 4, 10.1). */
const COLOUR_COLOR_SPACES = new Set(['srgb', 'srgb-linear', 'display-p3']);
/** color(<space> <number|%|none>{3} [ / alpha ]): the space word first, no comma form (CSS Color 4, 10.1). */
const colourColorForm = (t) => (t.length === 4 || t.length === 6)
  && t[0].kind === 'word' && COLOUR_COLOR_SPACES.has(t[0].value)
  && (t.length === 4 || t[4].kind === '/')
  && t.slice(1, 4).every((x) => isColourNumber(x) && (x.kind !== 'num' || x.unit === '' || x.unit === '%'))
  && (t.length === 6 ? t[5].kind !== 'num' || t[5].unit === '' || t[5].unit === '%' : true);
/** One colour part of a color-mix(): a colour, with its optional percentage beside it. */
export const colourMixPart = (t) => {
  const head = t[0];
  const colour = head !== undefined && (head.kind === 'hex' || head.kind === 'fn' || (head.kind === 'word' && (head.value === 'none' || NAMED_COLOURS.has(head.value))));
  return colour && (t.length === 1 || (t.length === 2 && t[1].kind === 'num' && t[1].unit === '%'));
};
/**
 * The argument shapes each colour function takes; anything else is no value the drawing can use. The one
 * grammar of the bundle (O1): survey-app.mjs holds it and the checker imports it, so the survey never
 * writes a colour the checker refuses, and the two never drift again.
 */
export const fitsColourCall = (fn, args) => {
  if (fn === 'color-mix') {
    // The first argument: "in", a colour space, then nothing, or the hue interpolation words after one of
    // the four polar spaces (CSS Color 4, 13.1: a rectangular space takes no hue method, and "in" and
    // "hue" name no space of their own). What Chrome reads there.
    const space = args[0];
    const method = space.length === 4 && space[2].kind === 'word' && HUE_METHOD_WORDS.has(space[2].value) && space[3].kind === 'word' && space[3].value === 'hue';
    return args.length === 3
      && space.length >= 2 && space[0].kind === 'word' && space[0].value === 'in' && space[1].kind === 'word' && COLOUR_SPACE_WORDS.has(space[1].value) && (space.length === 2 || (method && POLAR_SPACE_WORDS.has(space[1].value)))
      && colourMixPart(args[1]) && colourMixPart(args[2]);
  }
  // lab, lch, oklab and oklch take no legacy comma form (CSS Color 4, 9.3, 9.4); color() takes its space
  // word first (CSS Color 4, 10.1), one of the three the resolver reads.
  if (fn === 'lab' || fn === 'lch' || fn === 'oklab' || fn === 'oklch') return args.length === 1 && colourSpaceForm(fn, args[0]);
  if (fn === 'color') return args.length === 1 && colourColorForm(args[0]);
  return args.length === 1 && colourSpaceForm(fn, args[0]) || colourCommaForm(fn, args);
};
/** A colour function call of the shapes above, read to its end: the one colour grammar of the bundle. */
export const colourFunction = (v) => {
  const m = /^([a-z-]+)\(/.exec(v);
  if (m === null || !COLOUR_FUNCTIONS.has(m[1])) return false;
  const call = readColourCall(v, m[1], m[0].length, 0);
  return call !== null && call.end === v.length && fitsColourCall(m[1], call.args);
};
/** The longest value each look kind takes, applied before its shape is read. Exported for the checker (O1-r2). */
export const LOOK_VALUE_CAPS = { colour: 200, length: 40, 'font family list': 300, weight: 10, 'text case': 12 };
/**
 * The one rule for a font family list (--d-font): names split by commas, each unquoted or in single quotes, of
 * letters, digits, spaces, "-" and "_", and a "." inside quotes only; no empty name and no name of spaces alone.
 * Combining marks are no letters here, so a name that needs one is refused. An unquoted name must start as a CSS
 * identifier does: not with a digit, a hyphen and a digit, or a lone hyphen (a browser drops such a list); quoted, it may.
 */
export const fontFamilyList = (v) => v.split(',').every((name) => /^[ \t\n\r\f]*(?:'(?! *')[\p{L}\p{Nd} ._-]+'|(?!-?\p{Nd}|-(?![\p{L}\p{Nd}_-]))[\p{L}\p{Nd}_-]+(?: +[\p{L}\p{Nd}_-]+)*)[ \t\n\r\f]*$/u.test(name));
const SHAPES = {
  // #hex, a CSS named colour, or a colour function of the one grammar's shapes (colourFunction). CSS reads
  // names in any ASCII case (the kit writes currentColor), so the value is read in ASCII lower case; no other letter
  // is folded, so a letter outside ASCII never turns into a name.
  colour: (v) => { const l = asciiLower(v); return COLOUR_HEX_ONLY.test(l) || NAMED_COLOURS.has(l) || colourFunction(l); },
  // Keyless (the kit value filter reads it with no key): any length a length key may take, signed or
  // "normal" included. The keyed check below (fitsLength) holds each key to its own range.
  length: (v) => LOOK_SIGNED_LENGTH.test(v) || v === 'normal',
  'font family list': fontFamilyList,
  weight: (v) => /^(?:[1-9]00|normal|bold|bolder|lighter)$/.test(v),
  'text case': (v) => /^(?:uppercase|none)$/.test(v),
};
/** A length with its unit, 0 included. Sizes and spacings never go below zero. */
const LOOK_LENGTH = /^(?:\d+|\d*\.\d+)(?:px|rem|em|%)$/;
const LOOK_SIGNED_LENGTH = /^-?(?:\d+|\d*\.\d+)(?:px|rem|em|%)$/;
/**
 * A length the drawing can take: a size or a spacing needs its unit and never goes below zero; the letter
 * spacing (h1-track) may go below zero or read "normal". The content column's width (max) is a length like
 * the others. draw.css reads these lengths inside calc() and max(), where "none" and a unitless 0 are invalid.
 */
const fitsLength = (key, v) => {
  if (key === 'h1-track') return v === 'normal' || LOOK_SIGNED_LENGTH.test(v);
  return LOOK_LENGTH.test(v);
};
const FITS = Object.fromEntries(Object.entries(SHAPES).map(([kind, shape]) => [kind, (v) => v.length <= LOOK_VALUE_CAPS[kind] && shape(v)]));
/** Whether a value fits the kind of --d-<key>; a key with no kind fits nothing. */
export const lookValueFits = (key, value) => {
  const kind = Object.hasOwn(LOOK_KINDS, key) ? LOOK_KINDS[key] : undefined;
  if (!kind) return false;
  const v = asciiTrim(String(value));
  if (v.length > LOOK_VALUE_CAPS[kind]) return false;
  if (kind === 'length') return fitsLength(key, v);
  return SHAPES[kind](v);
};

// ---- The frame-look block: the frame variables the app's look fills ----
// The plan lives here, beside the look keys and the colour grammar it reads, because the survey
// writes the record it plans: colorScheme and frameFallback come out of survey-app.mjs, and the
// checker imports the same code, so what the record carries is what the check reconstructs.

/** The frame colour custom properties the frame-look block may set, and the scheme line beside them.
 * --surface-edge stands with the group variables only while the surfaces fallback stands (frameLookPlan). */
export const FRAME_LOOK_VARS = ['--bg', '--raise', '--raise-2', '--surface-edge', '--text', '--muted', '--line', '--ok', '--ok-soft', '--warn', '--warn-soft', '--info', '--info-soft', '--danger', '--danger-soft', '--accent', '--on-accent'];
/**
 * The frame's other colour-bearing variables: the derived aliases the frame's own block defines beside
 * the seventeen above and reads where it paints (the strong line, the links, the note marks and their
 * ground, the window shadow, the dialog backdrop). A style attribute that sets any frame colour is a
 * finding, so the page guard holds this list beside FRAME_LOOK_VARS: the block's own list is what the
 * block may write, never the whole of what the frame paints with.
 */
export const FRAME_DERIVED_VARS = ['--line-strong', '--link', '--note', '--note-text', '--window-shadow', '--backdrop'];
/**
 * The frame-look groups: each takes its look keys whole, fills the frame variables beside them, and is
 * taken whole or left whole. `pairs` are the look key combinations the frame really paints against, and
 * are read only when every group they need is included; the note number on its marker is the base pair
 * itself (--note is --text on --bg). A group the look fills only partly is left out whole without a
 * record, except the secondary surfaces beside an included base: the template's default mixes of the
 * base pair are scored in their place. A group whose contrast falls under 4.5:1, or that is left out
 * with a group it is read against, is recorded in the survey record's frameFallback.
 */
export const FRAME_LOOK_GROUPS = [
  { name: 'base', keys: ['bg', 'text'], vars: ['--bg', '--text'], pairs: [['text', 'bg']] },
  { name: 'secondary-surfaces', keys: ['surface', 'subtle'], vars: ['--raise', '--raise-2'], pairs: [['text', 'surface'], ['text', 'subtle']], needs: ['base'] },
  // muted is read on every panel: beside the base background, on the supplied surfaces when they are included.
  { name: 'secondary-text', keys: ['muted', 'line'], vars: ['--muted', '--line'], pairs: [['muted', 'bg']], needs: ['base'] },
  // The status pairs and the action pair are read against the base too: the template derives their soft
  // fills and their fallbacks from the base pair, so a base left out takes them with it (O9), and a page
  // never mixes the app's status or accent colours with the system colours the missing base leaves.
  // The template paints every status foreground on the soft fill its pair is scored on (.mark--new on
  // --warn-soft, the removed row's heading on --danger-soft), so the scored pair is the painted pair.
  { name: 'status-ok', keys: ['ok', 'ok-soft'], vars: ['--ok', '--ok-soft'], pairs: [['ok', 'ok-soft']], needs: ['base'] },
  { name: 'status-warn', keys: ['warn', 'warn-soft'], vars: ['--warn', '--warn-soft'], pairs: [['warn', 'warn-soft']], needs: ['base'] },
  // The information background carries the base text too (.disclaimer, .request), so it is read with the base text.
  { name: 'status-info', keys: ['info', 'info-soft'], vars: ['--info', '--info-soft'], pairs: [['info', 'info-soft'], ['text', 'info-soft']], needs: ['base'] },
  { name: 'status-danger', keys: ['danger', 'danger-soft'], vars: ['--danger', '--danger-soft'], pairs: [['danger', 'danger-soft']], needs: ['base'] },
  { name: 'action', keys: ['accent', 'accent-text'], vars: ['--accent', '--on-accent'], pairs: [['accent-text', 'accent']], needs: ['base'] },
];

// The sRGB triple of every CSS named colour (the single words a look colour may take, NAMED_COLOURS above,
// minus transparent and currentcolor), read name and hex side by side.
const FRAME_NAMED_RGB = new Map(('aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc\n' +
  'bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a\n' +
  'burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed\n' +
  'cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b\n' +
  'darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f\n' +
  'darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b\n' +
  'darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493\n' +
  'deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0\n' +
  'forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520\n' +
  'gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c\n' +
  'indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00\n' +
  'lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2\n' +
  'lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa\n' +
  'lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0\n' +
  'lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa\n' +
  'mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee\n' +
  'mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa\n' +
  'mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23\n' +
  'orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee\n' +
  'palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd\n' +
  'powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1\n' +
  'saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0\n' +
  'skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f\n' +
  'steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee\n' +
  'wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32')
  .split(/\s+/)
  .reduce((pairs, word, i, all) => (i % 2 === 0 ? [...pairs, [word, all[i + 1]]] : pairs), [])
  .map(([name, hex]) => [name, [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))]));

/** The WCAG 2.2 relative luminance of an sRGB triple. */
const frameLuminance = ([r, g, b]) => {
  const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
/** The WCAG 2.2 contrast ratio of two sRGB triples. */
const frameContrast = (a, b) => {
  const [light, dark] = [frameLuminance(a), frameLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
/** A hue in degrees to an sRGB triple; saturation and lightness are proportions. */
const frameHslRgb = (h, s, l) => {
  const a = s * Math.min(l, 1 - l);
  const part = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [part(0), part(8), part(4)];
};
const FRAME_ANGLE = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };
// The CSS Color 4 conversion (section 19, sample code for color conversions): the matrices, the transfer
// functions and the white points the one resolver reads a look colour through.
const FRAME_MUL = (M, v) => [0, 1, 2].map((i) => M[i][0] * v[0] + M[i][1] * v[1] + M[i][2] * v[2]);
/** sRGB decode (10.2) and encode (19, gam_sRGB), each over the extended range. */
const FRAME_SRGB_DECODE = (c) => { const a = Math.abs(c); return a <= 0.04045 ? c / 12.92 : Math.sign(c) * (((a + 0.055) / 1.055) ** 2.4); };
const FRAME_SRGB_ENCODE = (c) => { const a = Math.abs(c); return a > 0.0031308 ? Math.sign(c) * (1.055 * a ** (1 / 2.4) - 0.055) : 12.92 * c; };
/** XYZ D65 to linear sRGB (19, XYZ_to_lin_sRGB), linear display-p3 to XYZ D65 (19, lin_P3_to_XYZ). */
const FRAME_XYZ_TO_LIN_SRGB = [[12831 / 3959, -329 / 214, -1974 / 3959], [-851781 / 878810, 1648619 / 878810, 36519 / 878810], [705 / 12673, -2585 / 12673, 705 / 667]];
const FRAME_LIN_P3_TO_XYZ = [[608311 / 1250200, 189793 / 714400, 198249 / 1000160], [35783 / 156275, 247089 / 357200, 198249 / 2500400], [0, 32229 / 714400, 5220557 / 5000800]];
/** The D50 white (19, D50) and the Bradford D50-to-D65 adaptation (19, D50_to_D65): lab() and lch() live in D50. */
const FRAME_D50 = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];
const FRAME_D50_TO_D65 = [[0.955473421488075, -0.02309845494876471, 0.06325924320057072], [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323], [0.012314014864481998, -0.020507649298898964, 1.330365926242124]];
/** Lab (D50) to XYZ D50 (19, Lab_to_XYZ), OKLab to XYZ D65 (19, OKLab_to_XYZ). */
const FRAME_LAB_TO_XYZ = ([L, a, b]) => {
  const k = 24389 / 27, e = 216 / 24389;
  const l116 = L / 116, a500 = a / 500, b200 = b / 200;
  const f1 = l116 + 16 / 116;
  const xyz = [
    (f1 + a500) ** 3 > e ? (f1 + a500) ** 3 : (l116 + a500) * (116 / k),
    L > k * e ? ((L + 16) / 116) ** 3 : L / k,
    (f1 - b200) ** 3 > e ? (f1 - b200) ** 3 : (l116 - b200) * (116 / k),
  ];
  return xyz.map((v, i) => v * FRAME_D50[i]);
};
const FRAME_OKLAB_TO_XYZ = ([L, a, b]) => {
  const lms = FRAME_MUL([[1, 0.3963377773761749, 0.2158037573099136], [1, -0.1055613458156586, -0.0638541728258133], [1, -0.0894841775298119, -1.2914855480194092]], [L, a, b]);
  return FRAME_MUL([[1.2268798758459243, -0.5578149944602171, 0.2813910456659647], [-0.0405757452148008, 1.1122868032803170, -0.0717110580655164], [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816]], lms.map((c) => c ** 3));
};
/** A linear sRGB triple to the 0..255 channel values, each channel clipped to 0..1 (the stated mapping). */
const FRAME_TO_SRGB = (lin) => lin.map((c) => Math.round(Math.max(0, Math.min(1, FRAME_SRGB_ENCODE(c))) * 255));
/** A gamma-encoded sRGB triple to the 0..255 channel values, each channel clipped to 0..1. */
const FRAME_CLIP8 = (rgb) => rgb.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255));
/**
 * One look value as an opaque [r, g, b] sRGB triple (0..255), or null when it names no colour: the one
 * resolver of the bundle. It reads the value with the one grammar (readColourCall and fitsColourCall), so
 * what the kind check accepts is what this reads. Supported, per CSS Color 4: the hex notations of 3, 4,
 * 6 and 8 digits, the 4 and 8 digit ones only when the alpha is full (5.2); the named colours (6.1);
 * rgb()/rgba() and hsl()/hsla() in the modern and the legacy forms (5.1, 7); oklch(), oklab(), lab(),
 * lch() (9.3, 9.4) and color(srgb | srgb-linear | display-p3 ...) (10.1). Each is converted to sRGB by
 * the CSS Color 4 formulas (7.1, 9.6, 19) and then clipped channel by channel to 0..1: the nearest sRGB
 * colour, with no gamut mapping. An alpha below 1 (or 100%) resolves to nothing, and the group a value
 * like that stands in goes to the browser's system colours. color-mix(), var(), currentColor, transparent
 * and the system keywords name no sRGB triple: nothing.
 */
function frameOpaqueColour(value) {
  const v = asciiLower(asciiTrim(String(value)));
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    const full = m[1].length < 6 ? [...m[1]].map((c) => c + c).join('') : m[1];
    // 4 and 8 digit hex hold alpha; only a fully opaque one is a colour the frame paints with.
    if (full.length === 6 || (full.length === 8 && full.endsWith('ff'))) return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    return null;
  }
  if (FRAME_NAMED_RGB.has(v)) return FRAME_NAMED_RGB.get(v);
  m = /^([a-z-]+)\(/.exec(v);
  if (m === null || m[1] === 'color-mix' || !COLOUR_FUNCTIONS.has(m[1]) || !v.endsWith(')')) return null;
  const call = readColourCall(v, m[1], m[0].length, 0);
  if (call === null || call.end !== v.length || !fitsColourCall(m[1], call.args)) return null;
  return frameCallColour(m[1], call.args);
}
/** A token of the alpha position as a proportion, clamped the way CSS clamps alpha; NaN when it is no number. */
const frameAlphaOf = (t) => {
  if (t.kind !== 'num') return 0;
  const a = t.unit === '%' ? parseFloat(t.text) / 100 : parseFloat(t.text);
  return Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : NaN;
};
/** A token as a number in the percent reference range the spec gives its channel; a missing one reads as 0 (11.2). */
const frameChannel = (t, range) => (t.kind === 'word' ? 0 : t.unit === '%' ? (parseFloat(t.text) / 100) * range : parseFloat(t.text));
/** The hue of a number token in degrees, wrapped to 0..360; null when the token names no hue (a percentage is none, CSS Color 4, 7). */
const frameHueOf = (t) => {
  if (t.unit === '%') return null;
  const d = t.unit ? parseFloat(t.text) * FRAME_ANGLE[t.unit] : parseFloat(t.text);
  return Number.isFinite(d) ? ((d % 360) + 360) % 360 : null;
};
/**
 * One grammar-valid colour call to its opaque sRGB triple, or null. The alpha decides first: any value
 * whose alpha is below 1 (or 100%) resolves to nothing. The channels are read by the percent reference
 * ranges of CSS Color 4 (5.1, 7, 9.3, 9.4, 10.1), with the parse-time clamps the spec gives (5.1, 7, 9.3,
 * 9.4), converted to sRGB and clipped channel by channel to 0..1.
 */
function frameCallColour(fn, args) {
  const comma = args.length !== 1;
  const tokens = comma ? args : args[0];
  let alpha = 1;
  if (comma) {
    if (args.length === 4) alpha = frameAlphaOf(args[3][0]);
  } else if (fn === 'color' ? tokens.length === 6 : tokens.length === 5) {
    alpha = frameAlphaOf(tokens[tokens.length - 1]);
  }
  if (!(alpha === 1)) return null;
  const chans = comma ? args.slice(0, 3).map((a) => a[0]) : [tokens[0], tokens[1], tokens[2]];
  if (fn === 'rgb' || fn === 'rgba') {
    // Numbers 0..255, percentages against 100% = 255, clamped at parse time (CSS Color 4, 5.1), then
    // rounded to the byte the browser paints: the canvas probe paints rgb(100% 50% 0%) as #ff8000 and
    // rgb(10.5 0 0) as #0b0000, half values rounding up (0.5, 1.5, 2.5 and 3.5 all round away from the
    // even byte), and an unrounded channel would write a broken #rrggbb (#ff7f.800).
    return chans.map((t) => Math.round(Math.max(0, Math.min(255, frameChannel(t, 255)))));
  }
  if (fn === 'hsl' || fn === 'hsla') {
    const h = chans[0].kind === 'word' ? 0 : frameHueOf(chans[0]);
    if (h === null || !Number.isFinite(frameChannel(chans[1], 100)) || !Number.isFinite(frameChannel(chans[2], 100))) return null;
    // The saturation is clamped to 0 at parse time (CSS Color 4, 7); it is clamped to 100% only where
    // the browser clamps it, read off headless Chromium (canvas fillStyle, getComputedStyle agreeing,
    // .golem/s2/b7-probe.log): a call whose saturation and lightness are both percentages clamps it at
    // 100% (hsl(15 150% 50%) paints #ff4000, the colour of 100%), while any bare number among the two
    // leaves it as it stands (hsl(15 150 50), hsl(15 150% 50) and hsl(15 150 50%) all paint #ff2000,
    // not the clamped #ff4000). Lightness is clamped to 0..100 in every form.
    const pctForm = chans[1].unit === '%' && chans[2].unit === '%';
    const satRaw = frameChannel(chans[1], 100);
    // The floor stands in every form: a negative saturation paints the grey of saturation 0 wherever a
    // bare number stands among the channels too (canvas probe, .golem/s2/b8-probe.log: hsl(15 -30 50),
    // hsl(15 -30% 50) and hsl(15 -50 50) all paint #808080), never the inverted hue a negative one gives.
    const sat = Math.max(0, pctForm ? Math.min(100, satRaw) : satRaw);
    const light = Math.max(0, Math.min(100, frameChannel(chans[2], 100))) / 100;
    // A saturation over 1 paints channels outside 0..255; the browser clips them at paint (CSS Color 4,
    // 15.1: an out-of-range sRGB channel is clamped), so the clip stands before the byte is rounded.
    return frameHslRgb(h, sat / 100, light).map((c) => Math.round(Math.max(0, Math.min(255, c))));
  }
  if (fn === 'oklch' || fn === 'oklab') {
    // L clamped to 0..1 (100% = 1), a and b against 100% = 0.4, C clamped to 0 (CSS Color 4, 9.4);
    // oklch keeps its hue third (9.6: a missing hue reads as 0).
    const L = Math.max(0, Math.min(1, frameChannel(chans[0], 1)));
    if (fn === 'oklab') return FRAME_TO_SRGB(FRAME_MUL(FRAME_XYZ_TO_LIN_SRGB, FRAME_OKLAB_TO_XYZ([L, frameChannel(chans[1], 0.4), frameChannel(chans[2], 0.4)])));
    const c = Math.max(0, frameChannel(chans[1], 0.4));
    const h = chans[2].kind === 'word' ? 0 : frameHueOf(chans[2]);
    if (h === null) return null;
    const rad = h * Math.PI / 180;
    return FRAME_TO_SRGB(FRAME_MUL(FRAME_XYZ_TO_LIN_SRGB, FRAME_OKLAB_TO_XYZ([L, c * Math.cos(rad), c * Math.sin(rad)])));
  }
  if (fn === 'lab' || fn === 'lch') {
    // L clamped to 0..100 (100% = 100), a and b against 100% = 125, C against 100% = 150 and clamped to 0
    // (CSS Color 4, 9.3); lch keeps its hue third (9.6: a missing hue reads as 0).
    const L = Math.max(0, Math.min(100, frameChannel(chans[0], 100)));
    if (fn === 'lab') return FRAME_TO_SRGB(FRAME_MUL(FRAME_XYZ_TO_LIN_SRGB, FRAME_MUL(FRAME_D50_TO_D65, FRAME_LAB_TO_XYZ([L, frameChannel(chans[1], 125), frameChannel(chans[2], 125)]))));
    const c = Math.max(0, frameChannel(chans[1], 150));
    const h = chans[2].kind === 'word' ? 0 : frameHueOf(chans[2]);
    if (h === null) return null;
    const rad = h * Math.PI / 180;
    return FRAME_TO_SRGB(FRAME_MUL(FRAME_XYZ_TO_LIN_SRGB, FRAME_MUL(FRAME_D50_TO_D65, FRAME_LAB_TO_XYZ([L, c * Math.cos(rad), c * Math.sin(rad)]))));
  }
  if (fn === 'color') {
    // Components 0..1, percentages against 100% = 1, out-of-range values kept for the computation (10.1).
    const c = [1, 2, 3].map((i) => frameChannel(tokens[i], 1));
    if (tokens[0].value === 'srgb') return FRAME_CLIP8(c);
    if (tokens[0].value === 'srgb-linear') return FRAME_TO_SRGB(c);
    return FRAME_TO_SRGB(FRAME_MUL(FRAME_XYZ_TO_LIN_SRGB, FRAME_MUL(FRAME_LIN_P3_TO_XYZ, c.map(FRAME_SRGB_DECODE))));
  }
  return null;
}
// Rounded down to one decimal: a ratio that rounds up to 4.5 while the pair is under the minimum would
// read "4.5:1" beside "the minimum is not met".
const frameRatio = (ratio) => Math.floor(ratio * 10) / 10;

/** The opaque #rrggbb of a triple, lower case: the only colour form the frame-look block writes. */
const frameHex = ([r, g, b]) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
/** Whether two triples are one colour: the equality the surface and the subtle are read on (O8-r2, C). */
const frameSameTriple = (a, b) => a !== null && b !== null && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
/** The srgb mix of fg into bg at the part given (color-mix(in srgb, fg part, bg)), as a triple. */
const frameMix = (fg, bg, part) => [0, 1, 2].map((i) => Math.round(fg[i] * part + bg[i] * (1 - part)));
/** Whether a triple is one the frame can paint and score with: every channel a finite number. A value
 * that parses can still overflow in the conversion (oklab(0.5 1e200 0) reads Infinity and NaN through
 * the matrices, 1e999 is an Infinity the parse keeps), and a channel like that serialises as #NaNNaNNaN
 * and reads NaN for its ratio, which no comparison catches. Every computed number is checked finite
 * before any comparison or serialisation: a group with one such colour is never written, and goes to
 * the fallback like a group whose contrast fails, recorded in frameFallback with a null ratio. */
const finiteTriple = (t) => t !== null && t.every((c) => Number.isFinite(c));

/**
 * The frame-look a look record generates: the groups it fills and in what order, the CSS of the page's one
 * frame-look block (empty when no group survives and the record carries no colorScheme), the frameFallback
 * entries the left-out groups are recorded by, and the color-scheme value the record's colorScheme carries.
 * The block never carries the record's text: every value it writes is the computed colour, the opaque
 * #rrggbb the one resolver reads out of the record's value (A), and every pair is scored on exactly the
 * colour the block writes (C). A surfaces group the record leaves incomplete beside an included base is
 * scored on the template's default mixes (the text 4% and 8% into the background), the colours the page
 * then paints; mixes that pass are not written, but the muted pairs are scored on them as on supplied
 * surfaces, so a muted under 4.5:1 on a default mix sends the secondary text to its fallback. The
 * secondary surfaces are the one fallen-back group the block still
 * writes: the base pair passed, so the block paints --raise and --raise-2 with the background #rrggbb it
 * computed to, and the record still names the group in frameFallback. That fallback alone also sets one
 * more frame variable, --surface-edge: the look's line when the block writes it and it reaches 3:1 on the
 * background, else the computed text colour. With the surfaces written equal to the background, the
 * frame separates them from the page by a 1px edge in that colour instead of a fill. surfaceEdge carries
 * the #rrggbb when the block writes it, null when it does not (a page outside the fallback carries none).
 */
export function frameLookPlan(survey) {
  const look = survey !== null && typeof survey === 'object' && survey.look !== null && typeof survey.look === 'object' && !Array.isArray(survey.look) ? survey.look : {};
  const colourOf = new Map(Object.entries(look).map(([key, value]) => [key, value === 'unresolved' ? null : frameOpaqueColour(value)]));
  // The triple each included key writes: its own resolved colour, and for the secondary surfaces a value
  // that names the bg's colour (read on the computed triples, so #fff, #ffffff and white are one colour)
  // the derived mix in its place: the text 4% into the bg for --raise, 8% for --raise-2 (O8-r2, C).
  const writtenBy = new Map();
  const included = new Set();
  const fallback = [];
  for (const group of FRAME_LOOK_GROUPS) {
    // An incomplete group is left out whole: a value the record does not hold, left unresolved, or one
    // that resolves to no colour at all (no entry, as before). The template's system default applies.
    // The surfaces are the one exception while the base is included: the template's defaults then derive
    // them from the written base pair (the text 4% and 8% into the background), so those mixes are what
    // the page paints and what is scored. A pair that fails sends the group to the same fallback as a
    // complete group that fails; mixes that pass leave the group out of the block with no record, and
    // their computed values stay for scoring only, so muted is read on them as on supplied surfaces.
    const complete = group.keys.every((key) => look[key] !== undefined && look[key] !== 'unresolved' && colourOf.get(key) !== null);
    const defaultSurfaces = !complete && group.name === 'secondary-surfaces' && included.has('base');
    if (!complete && !defaultSurfaces) continue;
    const unmet = (group.needs ?? []).filter((name) => !included.has(name));
    if (unmet.length) {
      fallback.push({ group: group.name, ratio: null, why: `left out with the ${unmet.join(' and ')} group, whose colour it is read against` });
      continue;
    }
    const written = group.keys.map((key) => {
      if (defaultSurfaces) return frameMix(writtenBy.get('text'), writtenBy.get('bg'), key === 'surface' ? 0.04 : 0.08);
      const triple = colourOf.get(key);
      if (group.name === 'secondary-surfaces' && frameSameTriple(triple, colourOf.get('bg'))) {
        return frameMix(colourOf.get('text'), colourOf.get('bg'), key === 'surface' ? 0.04 : 0.08);
      }
      return triple;
    });
    const of = (key) => {
      const at = group.keys.indexOf(key);
      return at === -1 ? (writtenBy.get(key) ?? colourOf.get(key)) : written[at];
    };
    // A surface colour stands for scoring whenever the page paints one the plan computed: the surfaces
    // included (supplied, or the fallback's background) or the default mixes that passed.
    const pairs = group.name === 'secondary-text' && writtenBy.has('surface') ? [...group.pairs, ['muted', 'surface'], ['muted', 'subtle']] : group.pairs;
    // Every colour the group writes or reads a pair on is checked finite first (A): a ratio is computed
    // only from finite triples, and a NaN ratio never reads as a pass.
    const broken = new Set(group.keys.filter((key, i) => !finiteTriple(written[i])));
    const scored = pairs.map(([fg, bg]) => {
      for (const key of [fg, bg]) if (!finiteTriple(of(key))) broken.add(key);
      const a = of(fg), b = of(bg);
      return { fg, bg, ratio: finiteTriple(a) && finiteTriple(b) ? frameContrast(a, b) : NaN };
    });
    const failing = scored.filter((p) => p.ratio < 4.5);
    if (broken.size || failing.length) {
      // The whole group falls back, and the record says so: the colours no conversion could read first,
      // then the failing pairs, the lowest ratio of the failing ones. The surfaces are the one
      // fallen-back group the block still writes: the base pair passed, so the text reads on the
      // background, and the block paints both surfaces with the background it computed to instead of
      // leaving them to a default that would re-derive the failing mix. The muted pairs read the painted
      // surfaces, so the background is what they are scored on.
      if (group.name === 'secondary-surfaces') {
        writtenBy.set('surface', colourOf.get('bg'));
        writtenBy.set('subtle', colourOf.get('bg'));
        included.add(group.name);
      }
      const worst = failing.length ? failing.reduce((a, b) => (b.ratio < a.ratio ? b : a)) : null;
      const why = [
        ...[...broken].map((key) => `${key} resolves to no finite colour`),
        ...failing.map((p) => `${p.fg} on ${p.bg} is ${frameRatio(p.ratio).toFixed(1)}:1`),
      ].join(', ');
      fallback.push({
        group: group.name,
        ratio: worst === null ? null : frameRatio(worst.ratio),
        why: `${why}; the 4.5:1 minimum is not met`,
      });
      continue;
    }
    // The passed default mixes are kept for scoring the muted pairs, never written: the group stays out
    // of `included`, so the block leaves --raise and --raise-2 to the frame's own derived defaults.
    group.keys.forEach((key, i) => writtenBy.set(key, written[i]));
    if (defaultSurfaces) continue;
    included.add(group.name);
  }
  const scheme = typeof survey?.colorScheme === 'string' && ['light', 'dark'].includes(survey.colorScheme) ? survey.colorScheme : null;
  // The one edge the fallback draws: the surfaces stand written with the background (the group recorded
  // above), so the frame separates them from the page by a 1px edge instead of a fill. The edge is the
  // look's line only when the block writes it (its group, the secondary text, was included) and it stands
  // at least 3:1 against the background, the contrast a boundary needs to be seen; otherwise it is the
  // computed text colour, which the base pair passed at 4.5:1 for this fallback to stand. Only this
  // fallback sets the variable: a page outside it carries none.
  const surfaceFellBack = included.has('secondary-surfaces') && fallback.some((f) => f.group === 'secondary-surfaces');
  const pageBg = writtenBy.get('bg');
  const line = included.has('secondary-text') ? writtenBy.get('line') : undefined;
  const lineShows = line !== undefined && line !== null && pageBg !== undefined && pageBg !== null && frameContrast(line, pageBg) >= 3;
  const surfaceEdge = surfaceFellBack ? frameHex(lineShows ? line : writtenBy.get('text')) : null;
  const lines = [];
  if (scheme !== null) lines.push(`  color-scheme: ${scheme};`);
  for (const group of FRAME_LOOK_GROUPS) {
    if (!included.has(group.name)) continue;
    lines.push(`  ${group.vars.map((v, i) => `${v}: ${frameHex(writtenBy.get(group.keys[i]))};`).join(' ')}`);
  }
  if (surfaceEdge !== null) lines.push(`  --surface-edge: ${surfaceEdge};`);
  return { css: lines.length ? `:root {\n${lines.join('\n')}\n}` : '', included: [...included], fallback, colorScheme: scheme, surfaceEdge };
}

/** Per screen: the section heading of a long page, and the coloured bands (a hero, a closing band). */
const SECTION_ROLE = { sel: [/sectionTitle/i, /sectionHeading/i, /sectionHead\b/i], prop: ['font-size'], at: 'desktop' };
const BAND = /\.(hero|band|banner|closing|promo|jumbotron|callout|outro|cover)\w*\b/i;
const NOT_BAND = /btn|button|cta|link|badge|chip|tag|card|title|lead|grid|inner|aside|loading|text|item|icon/i;

/**
 * The brand mark is drawn from the app's own logo when the survey can read
 * it safely: an SVG (inline in the shell, in a component the shell imports,
 * or an .svg file it imports) is cleaned to the elements and attributes
 * below and inlined; a raster file the shell imports is embedded as a data
 * URI up to RASTER_CAP bytes. Anything else falls back to the accent square
 * (a logo the survey cannot use) or to initials (no logo), and says why.
 */
export const RASTER_CAP = 16 * 1024;
export const SVG_CAP = 64 * 1024;
export const SVG_ELEMENTS = new Set(['svg', 'symbol', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'use']);
/** An svg element name as an author writes it (svg names are lowercased when read). */
export const svgName = (name) => ({ lineargradient: 'linearGradient', radialgradient: 'radialGradient', clippath: 'clipPath', foreignobject: 'foreignObject' })[name] ?? name;
const SVG_SHAPES = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'use']);
export const SVG_ATTRIBUTES = new Set([
  'viewbox', 'xmlns', 'fill', 'fill-rule', 'fill-opacity', 'clip-rule', 'clip-path', 'mask', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform', 'd', 'cx', 'cy', 'r',
  'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'fx', 'fy', 'width', 'height', 'points', 'id', 'offset', 'stop-color', 'stop-opacity',
  'gradientunits', 'gradienttransform', 'clippathunits', 'maskunits', 'preserveaspectratio', 'href', 'aria-hidden',
]);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** The basic HTML entities of a text, decoded once: an app name is escaped once on the page, an svg value is judged as read. */
const decodeEntities = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (m, dec, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()];
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
});
const COLOR_FUNCTIONS = ['rgb', 'rgba', 'hsl', 'hsla'];
const TRANSFORM_FUNCTIONS = ['matrix', 'translate', 'scale', 'rotate', 'skewx', 'skewy'];
/**
 * The functions an svg attribute may call, by attribute; url( only with a fragment of the page (url(#id)), var( only
 * with the name of a custom property and nothing else (var(--brand)), which can load nothing.
 */
const SVG_FUNCTIONS = {
  fill: [...COLOR_FUNCTIONS, 'url', 'var'],
  stroke: [...COLOR_FUNCTIONS, 'url', 'var'],
  'stop-color': [...COLOR_FUNCTIONS, 'var'],
  'clip-path': ['url'],
  mask: ['url'],
  transform: TRANSFORM_FUNCTIONS,
  gradienttransform: TRANSFORM_FUNCTIONS,
};

/** How many numbers each transform function takes (SVG 1.1, the transform attribute). */
const TRANSFORM_ARGS = { matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3], skewx: [1], skewy: [1] };
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
// A transform value as a whole: calls name(numbers) with optional spaces or one comma between them, nothing else around them.
// Numbers inside a call are separated by spaces and/or one comma, or by nothing where the next number starts with a sign or
// a "." (the SVG grammar reads translate(10-5) as 10 and -5, scale(.5.5) as .5 and .5, as minified logos write them).
// The number pattern has one way to match, so this stays linear: an integer part followed by "." always takes the
// fraction, so 1.5 can never be read as 1 and .5 through the empty separator.
// The value is trimmed of ASCII white space by a loop before the test (asciiTrim), so the pattern has no outer white-space
// run: an anchored "^\s*" or "\s*$" gives a long run back one character at a time and rescans the rest, quadratic.
// White space inside a call and between calls is ASCII only (space, tab, LF, CR, FF), as SVG reads it; \s would also take
// U+00A0 and the other Unicode spaces, which a browser refuses.
const WS = '[ \\t\\n\\r\\f]';
const NUM = '[+-]?(?:[0-9]+(?:\\.[0-9]*|(?!\\.))|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?';
const CALL = `[a-zA-Z]+${WS}*\\(${WS}*${NUM}(?:(?:${WS}*,${WS}*|${WS}+|(?=[+.-]))${NUM})*${WS}*\\)`;
const TRANSFORM_LIST = new RegExp(`^(?:${CALL}(?:(?:${WS}*,${WS}*|${WS}*)${CALL})*)?$`);
const VAR_NAME_ONLY = /\s*--[\w-]{1,100}\s*\)/y;
const isFunctionChar = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '-';
/**
 * Whether every "(" of a value opens a function this attribute may call.
 * Each "(" looks back over the spaces and the name before it, which end at
 * the "(" before, so the value is read about twice: linear.
 */
function callsAllowed(name, value) {
  const allowed = SVG_FUNCTIONS[name] ?? [];
  if (allowed === TRANSFORM_FUNCTIONS && !TRANSFORM_LIST.test(asciiTrim(value))) return false;
  for (let p = value.indexOf('('); p !== -1; p = value.indexOf('(', p + 1)) {
    let e = p;
    while (e > 0 && isWs(value[e - 1])) e -= 1;
    let s = e;
    while (s > 0 && isFunctionChar(value[s - 1])) s -= 1;
    const fn = value.slice(s, e).toLowerCase();
    if (!allowed.includes(fn)) return false;
    if (fn === 'url') {
      let k = p + 1;
      while (k < value.length && isWs(value[k])) k += 1;
      if (value[k] === '"' || value[k] === "'") k += 1;
      if (value[k] !== '#') return false;
      // A browser percent-decodes the fragment before it looks the id up, so "%" could spell a page id.
      for (k += 1; k < value.length && !isWs(value[k]) && !'()\'"'.includes(value[k]); k += 1) if (value[k] === '%') return false;
    }
    if (fn === 'var') {
      VAR_NAME_ONLY.lastIndex = p + 1;
      if (!VAR_NAME_ONLY.test(value)) return false;
    }
    if (TRANSFORM_ARGS[fn]) {
      // A transform takes numbers only, as many as the function reads; the next "(" lies after this ")", so still linear.
      const close = value.indexOf(')', p);
      if (close === -1) return false;
      const args = value.slice(p + 1, close);
      if (args.replace(NUMBER, '').replace(/[\s,]/g, '') !== '') return false;
      if (!TRANSFORM_ARGS[fn].includes((args.match(NUMBER) ?? []).length)) return false;
    }
  }
  return true;
}
/**
 * An attribute value an inlined mark may carry, judged by what it is allowed
 * to hold, not by a list of what is bad. The value is read as a browser
 * reads it, character references decoded once; one that still holds a
 * reference after that (a name the survey does not know, or a reference
 * written twice) is refused. A backslash is refused anywhere (a CSS escape
 * could spell any function name), and so is "<", ">", "{" or "}". A "(" may
 * only open a function the attribute takes (SVG_FUNCTIONS): url(#fragment),
 * a color function, a transform with its count of numbers, var(--name). An href is a fragment of the
 * page with no space or control character, which a browser would trim. The
 * fragment of an href or a url(#...) holds no "%", which a browser would
 * percent-decode into another name.
 */
export const safeSvgValue = (name, raw) => {
  const value = decodeEntities(raw);
  return !/&[#a-z]/i.test(value)
    && !/[\\<>{}]/.test(value)
    && callsAllowed(name, value)
    && (name !== 'href' || (/^#[^ %]*$/.test(value) && ![...value].some((c) => c.codePointAt(0) < 0x20)));
};
const JSX_NAMES = { classname: 'class', strokewidth: 'stroke-width', strokelinecap: 'stroke-linecap', strokelinejoin: 'stroke-linejoin', strokemiterlimit: 'stroke-miterlimit', strokeopacity: 'stroke-opacity', strokedasharray: 'stroke-dasharray', strokedashoffset: 'stroke-dashoffset', fillrule: 'fill-rule', fillopacity: 'fill-opacity', cliprule: 'clip-rule', clippath: 'clip-path', stopcolor: 'stop-color', stopopacity: 'stop-opacity', xlinkhref: 'href', 'xlink:href': 'href' };
const DROPPED = /^(class|style|on\w+|aria-(?!hidden$)[\w-]+|role|focusable|tabindex|data-[\w-]+|xmlns:\w+|xml:\w+|version|key|ref)$/;
/** The dropped attributes that would have styled or run something: the survey names them under removed. */
const NAMED_DROP = /^(class|style|on\w+)$/;

/** The text without every block from `open` to `close`; a block left open runs to the end. One pass, no regular expression. */
export function withoutBlocks(text, open, close) {
  let out = '';
  let i = 0;
  for (;;) {
    const a = text.indexOf(open, i);
    if (a === -1) return out + text.slice(i);
    out += text.slice(i, a);
    const b = text.indexOf(close, a + open.length);
    if (b === -1) return out;
    i = b + close.length;
  }
}

/** The most attributes one tag of a logo may carry; a tag with more is refused, not read. */
export const SVG_ATTR_CAP = 100;
/**
 * The most <use> elements one cleaned SVG may hold. The shipped templates and
 * the drawn brand mark hold a few; each <use> a browser expands into its
 * target's subtree, so groups of uses that draw groups of uses grow past any
 * size while the source itself stays small.
 */
const SVG_USE_CAP = 16;
const isNameStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isNameChar = (c) => isNameStart(c) || (c >= '0' && c <= '9') || c === '_' || c === ':' || c === '-';

/**
 * The next tag of SVG markup or JSX from text[at], read once from left to
 * right: { closing, rawName, list: [name, value, expr][], selfClose, end },
 * { skip, end } for a "<" that opens no tag, { error } for a tag that is never
 * closed or holds more than SVG_ATTR_CAP attributes, null when no "<" is left.
 * A value in braces is kept whole as expr; braces nest.
 */
function readSvgTag(text, at) {
  const n = text.length;
  const lt = text.indexOf('<', at);
  if (lt === -1) return null;
  let j = lt + 1;
  const closing = text[j] === '/';
  if (closing) j++;
  if (!isNameStart(text[j] ?? '')) return { skip: true, end: lt + 1 };
  const nameStart = j;
  while (j < n && isNameChar(text[j])) j++;
  const rawName = text.slice(nameStart, j);
  const list = [];
  const unclosed = { error: 'the <svg> element is not closed' };
  for (;;) {
    while (j < n && isWs(text[j])) j++;
    if (j >= n) return unclosed;
    if (text[j] === '>') return { closing, rawName, list, selfClose: false, end: j + 1 };
    if (text[j] === '/') {
      if (text[j + 1] === '>') return { closing, rawName, list, selfClose: true, end: j + 2 };
      j++;
      continue;
    }
    if (closing) return { skip: true, end: lt + 1 }; // an end tag carries no attributes
    if (list.length >= SVG_ATTR_CAP) return { error: `a <${rawName}> tag holds more than ${SVG_ATTR_CAP} attributes` };
    if (text[j] === '{') {
      // {...spread}: passes props from code; nothing to inline.
      const e = text.indexOf('}', j);
      if (e === -1) return unclosed;
      j = e + 1;
      continue;
    }
    const k0 = j;
    while (j < n && !isWs(text[j]) && text[j] !== '=' && text[j] !== '>' && text[j] !== '/') j++;
    if (j === k0) { j++; continue; } // a stray "="
    const name = text.slice(k0, j);
    while (j < n && isWs(text[j])) j++;
    let value = '';
    let expr = null;
    if (text[j] === '=') {
      j++;
      while (j < n && isWs(text[j])) j++;
      const q = text[j];
      if (q === '"' || q === "'") {
        const e = text.indexOf(q, j + 1);
        if (e === -1) return unclosed;
        value = text.slice(j + 1, e);
        j = e + 1;
      } else if (q === '{') {
        let depth = 0;
        const e0 = j;
        for (; j < n; j++) {
          if (text[j] === '{') depth++;
          else if (text[j] === '}' && --depth === 0) break;
        }
        if (j >= n) return unclosed;
        expr = text.slice(e0, ++j);
      } else {
        const e0 = j;
        while (j < n && !isWs(text[j]) && text[j] !== '>') j++;
        value = text.slice(e0, j);
      }
    }
    list.push([name, value, expr]);
  }
}

let skeleton = null;
/**
 * The ids the proposal skeleton (templates/proposal.html) gives its own
 * elements, and brand-mark, the id of the logo's symbol. An id the skeleton
 * writes with a part the page fills ("draw-...", "f-{{STEP}}") or one of a
 * numbered family ("option-a", "q-1") stands for every id with that start;
 * so does tip-, the family its script gives the tooltips (tip-0, tip-1, ...).
 * An id that starts with a filled part gives no start, since an empty one
 * would stand for every id.
 */
function skeletonIds() {
  if (skeleton) return skeleton;
  const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'proposal.html'), 'utf8');
  const exact = new Set(['brand-mark']);
  const starts = new Set(['tip-']);
  for (const m of html.matchAll(/\sid="([^"]*)"/g)) {
    const id = m[1];
    const cut = id.search(/\.\.\.|\{\{/);
    if (cut > 0) starts.add(id.slice(0, cut));
    else if (cut === -1) {
      exact.add(id);
      const family = /^(.+-)[a-z0-9]$/.exec(id);
      if (family) starts.add(family[1]);
    }
  }
  skeleton = { exact, starts: [...starts] };
  return skeleton;
}
const isPageId = (id) => skeletonIds().exact.has(id) || skeletonIds().starts.some((s) => id.startsWith(s));

/** The ids the cleaned tags define, decoded. */
const logoIds = (out) => {
  const ids = new Set();
  for (const t of out) for (const [n, v] of t.attrs ?? []) if (n === 'id') ids.add(decodeEntities(v));
  return ids;
};

/**
 * The cleaned tags written out. An id of the logo that the page itself uses
 * (isPageId) is renamed to logo-<id>, and every href="#id" and url(#id) of
 * the logo follows it, so the logo cannot stand in for a page element and
 * still draws the same. Values are read decoded only where a rename touches
 * them; every other value is written as the logo had it. null when an id
 * finds no free name within as many tries as there are names taken.
 */
function writeSvg(out) {
  const ids = logoIds(out);
  const renamed = new Map();
  const taken = new Set(ids);
  for (const id of ids) {
    if (!isPageId(id)) continue;
    let to = `logo-${id}`;
    // Each try is a new name, so at most taken.size of them are taken; past that every name is a page id.
    for (let k = 2; isPageId(to) || taken.has(to); k += 1) {
      if (k > taken.size + 2) return null;
      to = `logo-${id}-${k}`;
    }
    taken.add(to);
    renamed.set(id, to);
  }
  const valueOf = (n, v) => {
    if (!renamed.size) return v;
    const d = decodeEntities(v);
    let r = d;
    if (n === 'id') r = renamed.get(d) ?? d;
    else if (n === 'href') r = renamed.has(d.slice(1)) ? `#${renamed.get(d.slice(1))}` : d;
    else r = d.replace(/url\(\s*(['"]?)#([^'")\s]*)/gi, (m, q, id) => (renamed.has(id) ? `url(${q}#${renamed.get(id)}` : m));
    return r === d ? v : r.replace(/&/g, '&amp;');
  };
  return out.map((t) => (typeof t === 'string' ? t
    : `<${t.tag}${t.attrs.map(([n, v]) => ` ${n}="${valueOf(n, v).replace(/"/g, '&quot;')}"`).join('')}${t.end}`)).join('');
}

/**
 * Cleans an SVG (markup or JSX) to the elements and attributes the drawing
 * may inline. Returns { svg, removed } or { error }. Linear in the length of
 * the source: each tag is read once (readSvgTag). An SVG holding more than
 * SVG_USE_CAP <use> elements is refused: each one a browser expands into its
 * target's subtree, and groups that draw groups grow past any size.
 */
export function sanitizeSvg(source) {
  const text = withoutBlocks(withoutBlocks(String(source), '<!--', '-->'), '/*', '*/');
  const start = text.search(/<svg\b/i);
  if (start === -1) return { error: 'no <svg> element' };
  const out = [];
  const removed = new Set();
  const open = [];
  let skip = 0;
  let shapes = 0;
  let uses = 0;
  let at = start;
  for (;;) {
    const tag = readSvgTag(text, at);
    if (tag === null) break;
    if (tag.error) return { error: tag.error };
    at = tag.end;
    if (tag.skip) continue;
    const { closing, rawName, list, selfClose } = tag;
    const name = rawName.toLowerCase();
    if (closing) {
      const top = open.pop();
      if (top === undefined) break;
      if (top.skipped) skip -= 1;
      else if (!skip) out.push(`</${top.name}>`);
      if (!open.length) break;
      continue;
    }
    const allowed = SVG_ELEMENTS.has(name) && !skip;
    if (!allowed) {
      removed.add(`<${name}>`);
      if (!selfClose) { open.push({ name, skipped: true }); skip += 1; }
      continue;
    }
    const attrs = [];
    const literalOf = (expr) => /^\{\s*(?:"([^"]*)"|'([^']*)'|(-?[\d.]+))\s*\}$/.exec(expr);
    let size = {};
    for (const [rawAttr, rawValue, expr] of list) {
      const raw = rawAttr.toLowerCase();
      const attr = JSX_NAMES[raw] ?? raw;
      let value = rawValue;
      if (expr !== null) {
        const literal = literalOf(expr);
        if (!literal) {
          if (NAMED_DROP.test(attr)) removed.add(attr);
          if (DROPPED.test(attr) || (name === 'svg' && (attr === 'width' || attr === 'height'))) continue;
          return { error: `the SVG takes ${rawAttr} from code` };
        }
        value = literal[1] ?? literal[2] ?? literal[3];
      }
      if (name === 'svg' && (attr === 'width' || attr === 'height')) { size[attr] ??= /^\s*([\d.]+)/.exec(decodeEntities(value))?.[1]; continue; }
      if (DROPPED.test(attr)) { if (NAMED_DROP.test(attr)) removed.add(attr); continue; }
      if (!SVG_ATTRIBUTES.has(attr)) { removed.add(attr); continue; }
      if (!safeSvgValue(attr, value)) { removed.add(`${attr}="${value}"`); continue; }
      const outName = { viewbox: 'viewBox', gradientunits: 'gradientUnits', gradienttransform: 'gradientTransform', clippathunits: 'clipPathUnits', maskunits: 'maskUnits', preserveaspectratio: 'preserveAspectRatio' }[attr] ?? attr;
      attrs.push([outName, value]);
    }
    const outTag = svgName(name);
    if (name === 'svg' && !open.length) {
      if (!attrs.some(([n]) => n === 'viewBox')) {
        const { width: w, height: h } = size;
        if (!w || !h) return { error: 'the SVG has no viewBox and no width and height to make one' };
        attrs.unshift(['viewBox', `0 0 ${w} ${h}`]);
      }
      if (!attrs.some(([n, v]) => n === 'aria-hidden' && decodeEntities(v) === 'true')) attrs.push(['aria-hidden', 'true']);
    }
    // A use is counted below, once the ids the logo defines are known.
    if (SVG_SHAPES.has(name) && name !== 'use') shapes += 1;
    if (name === 'use') {
      uses += 1;
      if (uses > SVG_USE_CAP) return { error: `the SVG holds more than ${SVG_USE_CAP} <use> elements` };
    }
    out.push({ tag: outTag, attrs, end: selfClose ? '/>' : '>' });
    if (!selfClose) open.push({ name: outTag, skipped: false });
    if (selfClose && !open.length) break;
  }
  if (open.length) return { error: 'the <svg> element is not closed' };
  // A reference to a page id the logo does not define would point at the page's own element: it is dropped.
  const ids = logoIds(out);
  // Each element's place (its open tag and the token after its close) and its count of shapes other than use, itself included.
  const nodes = new Map();
  const stack = [];
  out.forEach((t, i) => {
    if (typeof t === 'string') { const n = stack.pop(); n.exit = i; if (stack.length) stack.at(-1).shapes += n.shapes; return; }
    const n = { enter: i, exit: i + 1, shapes: SVG_SHAPES.has(t.tag) && t.tag !== 'use' ? 1 : 0 };
    nodes.set(t, n);
    if (t.end === '/>') { if (stack.length) stack.at(-1).shapes += n.shapes; } else stack.push(n);
  });
  const byId = new Map();
  for (const t of out) for (const [n, v] of t.attrs ?? []) if (n === 'id' && !byId.has(decodeEntities(v))) byId.set(decodeEntities(v), nodes.get(t));
  const draws = (use, id) => {
    const target = byId.get(id);
    const u = nodes.get(use);
    return target !== undefined && target !== u && !(target.enter < u.enter && u.enter < target.exit) && target.shapes > 0;
  };
  const toPage = (n, v) => {
    const d = decodeEntities(v);
    const targets = n === 'href' ? [d.slice(1)] : [...d.matchAll(/url\(\s*['"]?#([^'")\s]*)/gi)].map((m) => m[1]);
    return targets.some((id) => isPageId(id) && !ids.has(id));
  };
  for (const t of out) {
    if (typeof t === 'string') continue;
    t.attrs = t.attrs.filter(([n, v]) => {
      if (!toPage(n, v)) return true;
      removed.add(`${n}="${v}" (it names an element of the page, which the logo does not define)`);
      return false;
    });
    // A use draws only what its fragment points to: it is a shape only when the logo itself defines that element, the
    // element is neither the use nor one of its ancestors (the root svg included), and it is a shape or holds one.
    if (t.tag === 'use' && t.attrs.some(([n, v]) => n === 'href' && draws(t, decodeEntities(v).slice(1)))) shapes += 1;
  }
  if (!shapes) return { error: 'the SVG draws no shape' };
  const svg = writeSvg(out);
  if (svg === null) return { error: 'an id of the SVG cannot be renamed apart from the ids of the page' };
  const svgBytes = Buffer.byteLength(svg, 'utf8');
  if (svgBytes > SVG_CAP) return { error: `the cleaned SVG is ${svgBytes} bytes, over the ${SVG_CAP} byte cap` };
  return { svg, removed: [...removed] };
}

/** Sizes read from the shell's header and menu CSS Modules (top header only). */
const SHELL_ROLES = {
  'nav-h': { sel: [/\.(bar|header|topbar|toolbar)\b/], prop: ['height', 'min-height'], at: 'desktop' },
  'nav-pad': { sel: [/\.(bar|header|topbar|toolbar)\b/], prop: ['padding-inline', 'padding'], side: 'x', at: 'desktop' },
  'nav-gap': { sel: [/\.(list|links|nav|navRow)\b/], prop: ['gap', 'column-gap'], at: 'desktop' },
  'nav-size': { sel: [/\.(link|navLink|item)\b/], prop: ['font-size'], at: 'desktop' },
  'brand-size': { sel: [/\.(name|brandName|appName|title)\b/], prop: ['font-size'], at: 'desktop' },
  mark: { sel: [/\.(mark|logo)\b/], prop: ['width', 'height'], at: 'desktop' },
  'nav-h-phone': { sel: [/\.(brand|logo)\b/, /\.(bar|header)\b/], prop: ['height', 'min-height'], at: 'phone' },
  'navrow-h-phone': { sel: [/\.(navRow|links|nav)\b/], prop: ['height', 'min-height'], at: 'phone' },
};

const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-lib', '.git', 'coverage']);
/** The largest project text file the survey reads; a bigger one is skipped. */
export const TEXT_CAP = 1024 * 1024;
/**
 * Files the survey meant to read and did not, each with the reason: over the
 * cap, not a regular file, a file or folder without read permission, a link
 * to nothing or out of the project, a folder that is a file, a manifest it
 * cannot read. Each one is also unresolved.
 */
let skipped = [];
/** The real folders a read may come from: the project, and the installed kit once it is found. */
let readRoots = [];
const skip = (file, why) => { skipped.push({ file, why }); };
const lexists = (file) => { try { lstatSync(file); return true; } catch { return false; } };
/** Whether a file is there; a link to nothing is listed under skipped and is not there. */
const exists = (file) => {
  if (existsSync(file)) return true;
  if (lexists(file)) skip(file, 'a link to a file that does not exist');
  return false;
};
/** Whether dir is a folder the survey can list; a file or a link to nothing in its place is listed under skipped. */
const isFolder = (dir) => {
  if (!lexists(dir)) return false;
  let stat;
  try { stat = statSync(dir); } catch { skip(dir, 'a link to a folder that does not exist'); return false; }
  if (!stat.isDirectory()) { skip(dir, 'not a folder: the survey expected a folder here'); return false; }
  return true;
};
/**
 * The real path of a file or folder when it lies inside the project, else null with the reason under skipped. Only the
 * look reading of the kit's own style files passes kit (theme.css and the walk of the CSS under chunks): for it alone the
 * kit folder counts too. Every other read takes the project root only, so a project link into the kit folder is a link
 * out of the project like any other.
 */
const contained = (file, what = 'file', kit = false) => {
  let real;
  try { real = realpathSync(file); } catch { skip(file, `cannot be read: no such ${what}, or a link to nothing`); return null; }
  if (!(kit ? readRoots : readRoots.slice(0, 1)).some((r) => within(real, r))) { skip(file, `a link to a ${what} outside the project`); return null; }
  return real;
};
/**
 * The entries of a folder whose real path lies inside the project (or the
 * kit); null when it is not there, not a folder, out of the project or cannot
 * be listed (listed under skipped).
 */
const list = (dir, kit = false) => {
  if (!isFolder(dir) || contained(dir, 'folder', kit) === null) return null;
  try { return readdirSync(dir, { withFileTypes: true }); } catch (err) { skip(dir, `cannot be listed (${err.code ?? err.message})`); return null; }
};
/** Why a file with more than one hard link is skipped. */
const HARD_LINK = 'a file with more than one hard link, which the survey does not read';
/**
 * Whether a file has more than one hard link: an archive can deliver a hard link to a file outside the project. Where the
 * file lies does not matter, as the project chooses where the kit link leads.
 */
const multiLinked = (stat) => stat.isFile() && stat.nlink > 1;
/**
 * What a skip reason adds for a file with more than one hard link: only a kit style file reaches a reason other than
 * HARD_LINK so, and the note keeps the agent from opening it by hand (references/propose.md).
 */
const LINK_NOTE = ', and it has more than one hard link';
const linkNote = (file) => { try { return multiLinked(statSync(file)) ? LINK_NOTE : ''; } catch { return ''; } };
/**
 * A project text file, or '' when it is outside the project, not a regular file, linked more than once, over TEXT_CAP or
 * cannot be read (listed under skipped). kitStyle is set only by the look reading of the kit's own style files
 * (theme.css and the CSS under chunks), which package stores install as hard links: that read alone, of a file in the
 * kit folder, skips the hard link rule.
 */
const read = (file, kitStyle = false) => {
  const real = contained(file, 'file', kitStyle);
  if (real === null) return '';
  const stat = statSync(real);
  // The flag alone does not do it: the file must also lie in the kit folder findKitDir accepted.
  const kitFile = kitStyle && readRoots.length > 1 && within(real, readRoots[1]);
  if (!kitFile && multiLinked(stat)) { skip(file, HARD_LINK); return ''; }
  const note = multiLinked(stat) ? LINK_NOTE : '';
  if (!stat.isFile() || stat.size > TEXT_CAP) {
    skip(file, stat.isFile() ? `${stat.size} bytes, over the ${TEXT_CAP} byte cap${note}` : 'not a regular file');
    return '';
  }
  try { return readFileSync(real, 'utf8'); } catch (err) { skip(file, `cannot be read (${err.code ?? err.message})${note}`); return ''; }
};
/** A record file the survey parses: its text, or null when read() skipped it (already listed under skipped); an empty file is text. */
const readRecord = (file) => {
  const before = skipped.length;
  const text = read(file);
  return skipped.length > before ? null : text;
};
const rel = (root, file) => path.relative(root, file).split(path.sep).join('/');
// A // inside a quoted string or a template literal (src="//cdn/a//b.svg") or right after a colon
// (a URL in JSX text) is not a comment. A quote or double quote ends at its line's end, so an
// apostrophe in JSX text hides comments for that line only.
const stripComments = (text) => {
  const code = withoutBlocks(text, '/*', '*/');
  const kept = [];
  let from = 0;
  let quote = null;
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    if (quote !== null) {
      if (c === '\\') i += 1;
      else if (c === quote || (c === '\n' && quote !== '`')) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '/' && code[i + 1] === '/' && code[i - 1] !== ':') {
      kept.push(code.slice(from, i));
      const end = code.indexOf('\n', i);
      from = end === -1 ? code.length : end;
      i = from - 1;
    }
  }
  kept.push(code.slice(from));
  return kept.join('');
};

/**
 * Files under dir that keep() accepts. dir itself is walked only when its
 * real path lies inside the project (or the kit); inside it symbolic links
 * are not followed, so a loop or a link out of the project is never walked.
 * A link that keep() would have taken or that leads to a folder (inside the
 * project, or out of it, as such), a dir out of the project and a dir that is
 * a file are listed under skipped.
 */
function walk(dir, keep, out = [], kit = false) {
  const entries = list(dir, kit);
  if (entries === null) return out;
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      if (keep(full)) skip(full, linkedFileWhy(full));
      // contained() names a link out of the project itself, as it does for a folder the survey starts from.
      else if (leadsToFolder(full) && contained(full, 'folder', kit) !== null) skip(full, 'a symbolic link to a folder, which the survey does not walk');
    }
    else if (entry.isDirectory()) walk(full, keep, out, kit);
    else if (entry.isFile() && keep(full)) out.push(full);
  }
  return out;
}

/**
 * Why a symbolic link the walk would have read is skipped: a regular file inside the project (one hard link, its real
 * path under the project root) is said so, as references/propose.md lets the agent read that one by hand; a link out of
 * the project or to nothing keeps its own reason; anything else is a link the survey does not follow.
 */
const linkedFileWhy = (file) => {
  let real;
  try { real = realpathSync(file); } catch { return 'cannot be read: no such file, or a link to nothing'; }
  const base = readRoots[0];
  if (real !== base && !real.startsWith(base + path.sep)) return 'a link to a file outside the project';
  let stat = null;
  try { stat = statSync(real); } catch { /* the generic reason below */ }
  return stat?.isFile() && !multiLinked(stat) ? 'a symbolic link to a file inside the project, which the survey does not follow' : 'a symbolic link, which the survey does not follow';
};

/** Whether a real path is folder or lies under it. */
const within = (real, folder) => { const r = path.relative(folder, real); return r === '' || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };

const leadsToFolder = (file) => { try { return statSync(file).isDirectory(); } catch { return false; } };

/** Custom property declarations per scope of a CSS file: root, light, dark. */
function parseKitCss(full) {
  const scopes = { root: new Map(), light: new Map(), dark: new Map() };
  for (const rule of cssRules(full, '', true)) {
    if (rule.media !== null) continue;
    const names = rule.selector.split(',').map((s) => s.trim().replace(/"/g, "'"));
    const targets = [];
    if (names.includes(':root')) targets.push('root');
    if (names.includes("[data-theme='light']")) targets.push('light');
    if (names.includes("[data-theme='dark']")) targets.push('dark');
    for (const [name, value] of rule.decls) if (name.startsWith('--')) for (const t of targets) scopes[t].set(name, value);
  }
  return scopes;
}

/** The deepest nesting of @media rules the survey reads; past it the rest of the file is skipped. */
export const MEDIA_DEPTH_CAP = 32;
/** The block at-rules that hold style rules: each opens a frame like a non-min-width @media does, with media
 * 'other'; for @layer too, because the survey does not model the cascade layers. */
const RULE_HOLDING_AT_RULES = new Set(['@supports', '@layer', '@container', '@scope', '@starting-style', '@document']);

/**
 * Rules of a CSS file: { selector, media, decls }. media is null for a top
 * level rule, the min-width in px of the innermost @media (min-width: N px,
 * or N rem or N em read as N * 16 px) for a rule inside one, or 'other' for any other @media and for a rule
 * inside a rule-holding block at-rule (@supports, @layer, @container, @scope,
 * @starting-style, @document), which opens a frame like a non-min-width
 * @media does: layered rules are not read into the look because the survey
 * does not model the cascade layers. A block at-rule opened inside a frame
 * with media 'other' gets media 'other' too, whatever its own condition says,
 * so a min-width @media inside one of those blocks or inside a non-min-width
 * @media never feeds the look; a min-width @media inside a min-width @media
 * takes the innermost min-width. A rule inside any other at-rule is not
 * kept and the file is read on. One pass:
 * each open @media body is a frame with its own brace depth, start and
 * selector, so a body is read where it stands and never scanned again. A
 * semicolon ends an at-statement (@import, @charset, @layer a;, @namespace,
 * @value) in every frame, at its own depth 0: the statement itself is no
 * rule, and the rule after it is read as its own, as is the rule after a
 * stray semicolon. While a frame's pending text is an at-statement, a quoted
 * string ("...", '...', with backslash escapes) and the content of url(...)
 * in it hold no end: no semicolon or brace inside one ends or opens anything.
 * A string also ends at an unescaped newline, as a bad string: the file reads
 * on from there, while a quote inside an unquoted url( opens no string, a
 * quoted url("...") holds a string like any other and then everything up to
 * its ")", and url( is matched in any case. A rule inside a block at-rule the file never closes is not kept
 * and the file, given as full, is listed under skipped, once, also when the
 * file ends inside the string or url() of an at-statement there. An @media
 * nested deeper than MEDIA_DEPTH_CAP ends the reading: the rules before it
 * are kept and the file is listed under skipped; so does a "}" at the top
 * level with no rule open, and a file that ends inside the string or url()
 * of an at-statement.
 */
function parseCssRules(css, file = '', full = null) {
  const rules = [];
  const text = withoutBlocks(css, '/*', '*/');
  // head says what a frame's pending text (from start to the character being read) opens with: 'empty' while it holds
  // no character but white space and stray semicolons, 'at' when it opens with @, 'other' after any other character.
  // quote and url hold the string and url(...) the frame is inside while its pending text is an at-statement: no
  // semicolon or brace inside them ends or opens anything.
  const top = { media: null, depth: 0, start: 0, selector: '', kept: 0, head: 'empty', quote: '', url: 0 };
  const frames = [top];
  // A frame's pending text starts over: what a fresh frame would open with.
  const reset = (f, at) => { f.start = at; f.head = 'empty'; f.quote = ''; f.url = 0; };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const f = frames[frames.length - 1];
    // What the innermost frame's pending text opens with, read in one pass; a string or url() of a pending
    // at-statement is text of the statement and says nothing of what follows.
    if (f.depth === 0 && !f.quote && !f.url && f.head === 'empty' && c !== ';' && !/\s/.test(c)) f.head = c === '@' ? 'at' : 'other';
    if (f.head === 'at') {
      // A quoted string ends at its matching unescaped quote, or at an unescaped newline, which ends it as a bad
      // string: the file reads on from there. Inside a url( only ")" ends it, and a quote opens no string; a url(
      // whose first character after white space is a quote opens its string at once, read by the string branch while
      // url stays set, so a ")" inside the quotes ends nothing and, once the string ends, the url reads on to its ")".
      // url( is matched in any case.
      if (f.quote) {
        if (c === '\\') i += 1;
        else if (c === f.quote) f.quote = '';
        else if (c === '\n' || c === '\r' || c === '\f') f.quote = '';
        continue;
      }
      if (f.url) { if (c === ')') f.url = 0; continue; }
      if (c === '"' || c === "'") { f.quote = c; continue; }
      if ((c === 'u' || c === 'U') && /^url\(/i.test(text.slice(i, i + 4))) {
        let j = i + 4;
        while (j < text.length && /\s/.test(text[j])) j += 1;
        f.url = 1;
        if (text[j] === '"' || text[j] === "'") { f.quote = text[j]; i = j; } else i = j - 1;
        continue;
      }
    }
    if (c !== '{' && c !== '}' && !(c === ';' && f.depth === 0)) continue;
    if (c === ';') {
      // An at-statement ends here in any frame, at the frame's own depth 0: what follows is read as its own rule. A
      // pending text that is empty or holds only stray semicolons is no rule either, so the start moves past it.
      if (f.head !== 'other') reset(f, i + 1);
      continue;
    }
    if (c === '{') {
      if (f.depth === 0) {
        f.selector = text.slice(f.start, i).trim();
        reset(f, i + 1);
        // A min-width in rem or em is read as that many times 16 px: the survey assumes the browser's 16 px root size.
        const minMatch = /min-width:\s*(?:(\d+)px|(\d+(?:\.\d+)?)r?em\b)/i.exec(f.selector);
        const min = minMatch && [minMatch[0], minMatch[1] ?? String(Number(minMatch[2]) * 16)];
        // The at-rule name is read once, lower cased, and used for both the @media test and the rule-holding test, so
        // @MEDIA (min-width: 600px){ and @supports(display:grid){ are read like their lower case spellings. A
        // rule-holding block at-rule, @layer included, opens a frame like a non-min-width @media does, with media
        // 'other': layered rules are not read into the look because the survey does not model the cascade layers.
        // Nesting counts toward MEDIA_DEPTH_CAP the way @media nesting does. A frame opened inside a frame with media
        // 'other' gets media 'other' too, whatever its own selector says, so a min-width @media inside @layer,
        // @supports or @media print never feeds the look; a min-width @media inside a min-width @media takes the
        // innermost min-width.
        const name = /^@[\w-]+/.exec(f.selector)?.[0]?.toLowerCase() ?? '';
        const atMedia = name === '@media';
        const holding = !atMedia && RULE_HOLDING_AT_RULES.has(name);
        if (atMedia || holding) {
          if (frames.length > MEDIA_DEPTH_CAP) {
            if (full) skip(full, `block at-rules (@media, @supports, @layer, ...) nested more than ${MEDIA_DEPTH_CAP} deep: the rest of the file is not read${linkNote(full)}`);
            return rules;
          }
          f.depth = 1;
          frames.push({ media: f.media !== 'other' && atMedia ? (min && !/max-width/i.test(f.selector) ? Number(min[1]) : 'other') : 'other', depth: 0, start: i + 1, selector: '', kept: rules.length, head: 'empty', quote: '', url: 0 });
          continue;
        }
      }
      f.depth += 1;
    } else if (f === top && f.depth === 0) {
      // A "}" with no rule open: reading on would put every rule after it at the wrong depth, and so drop it.
      if (full) skip(full, `a closing brace with no rule open: the rest of the file is not read${linkNote(full)}`);
      return rules;
    } else if (f.depth === 0) {
      // The end of an @media or rule-holding at-rule body: the block that holds it closes too.
      frames.pop();
      const outer = frames[frames.length - 1];
      outer.depth = 0;
      reset(outer, i + 1);
    } else {
      f.depth -= 1;
      if (f.depth === 0) {
        if (!f.selector.startsWith('@')) {
          const decls = new Map();
          for (const m of text.slice(f.start, i).matchAll(/(?<![\w-])(--[\w-]{1,100}|[a-z-]{1,100})\s*:\s*([^;{}]+)/g)) decls.set(m[1], m[2].trim());
          rules.push({ selector: f.selector, media: f.media, decls, file });
        }
        reset(f, i + 1);
      }
    }
  }
  // The end of the file inside a string or url() of a pending at-statement, or inside a block the file never closes:
  // the rules of the unclosed block are cut, the rules before it stay, and the file is listed under skipped once.
  const last = frames[frames.length - 1];
  if (frames.length > 1) rules.length = frames[1].kept;
  if (full && (last.quote || last.url)) skip(full, `an unterminated string or url() in an at-rule: the rest of the file is not read${linkNote(full)}`);
  else if (full && frames.length > 1) skip(full, `a block at-rule (@media, @supports, ...) the file never closes: its rules are not read${linkNote(full)}`);
  return rules;
}

/** The longest custom property name a var() in a kit value may carry. */
const KIT_NAME_CAP = 64;
/** What stands in the survey for a kit value that fits no look kind: it fits none either, and holds nothing of the file. */
export const KIT_HIDDEN = '[a kit value that fits no look kind]';
/**
 * Whether a kit value may stand as it is: the value as written is within the cap of a look kind (LOOK_VALUE_CAPS) and,
 * with each var(--name) read as 0, fits that kind, or it is within KIT_CALC_CAP and a length toPx reads (a calc of
 * lengths). A var() counts only with a custom property name of the property shape, at most KIT_NAME_CAP long, and no
 * fallback. Anything else, text, markup, a path or an address, is replaced by KIT_HIDDEN.
 */
const KIT_CALC_CAP = 200;
const KIT_VAR = new RegExp(`var\\(\\s*--[A-Za-z0-9_-]{1,${KIT_NAME_CAP - 2}}\\s*\\)`, 'g');
export const kitValueFits = (value) => {
  // Each var(--name) stands for a value of the kind the shape reads: the value is tried bare, with every
  // var() read as the number 0, and the colour kind is tried tinted and tripled too, where a bare number
  // fits no colour shape (item 3 of ocr-palette-149-r2): rgb(var(--r) var(--g) var(--b)) is a colour
  // through the bare number, rgb(var(--c) / .5) and hsl(var(--primary)) through the three numbers, and
  // color-mix(in oklab, var(--primary) 40%, transparent) through the opaque colour.
  const bare = value.replace(KIT_VAR, '0');
  const tinted = value.replace(KIT_VAR, '#000000');
  const tripled = value.replace(KIT_VAR, '0 0 0');
  return Object.entries(FITS).some(([kind, fits]) => value.length <= LOOK_VALUE_CAPS[kind]
    && (fits(bare) || (kind === 'colour' && (fits(tinted) || fits(tripled)))))
    || (value.length <= KIT_CALC_CAP && toPx(bare) !== null);
};
/**
 * The rules of a project or kit CSS file read through read(); kitStyle only for the kit's own style files. In a kit rule
 * each value that fits no look kind becomes KIT_HIDDEN, so the survey can write nothing else from a kit file. Its
 * selector and its declaration names are kept for matching and looking up and are never written to the output.
 */
const cssRules = (full, file, kitStyle = false) => {
  const rules = parseCssRules(read(full, kitStyle), file, full);
  if (!kitStyle) return rules;
  return rules.map((rule) => ({
    ...rule,
    decls: new Map([...rule.decls].map(([name, value]) => [name, kitValueFits(value) ? value : KIT_HIDDEN])),
  }));
};

/** An entry of an object literal: a spread, or a pair whose key is a quoted custom property name; a value written as one plain string. */
const SPREAD_ENTRY = /^\.\.\.\s*([\s\S]*)$/;
const PAIR_ENTRY = /^(['"])(--[\w-]+)\1\s*:\s*([\s\S]*)$/;
const LITERAL_VALUE = /^(?:'([^'\\\n]*)'|"([^"\\\n]*)")$/;

/**
 * The text of the object literal whose "{" is at open, up to its matching "}", or null when the file never closes it.
 * Quoted strings and template literals are skipped whole, so a brace inside one counts for nothing.
 */
function objectBody(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i += 1; i < text.length && text[i] !== c; i += 1) if (text[i] === '\\') i += 1;
    } else if (c === '{') depth += 1;
    else if (c === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  return null;
}

/**
 * The top level entries of an object literal's body, in source order: the text between two commas outside strings,
 * template literals and brackets, trimmed; an empty one (after a trailing comma) is left out. One pass.
 */
function objectEntries(body) {
  const entries = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= body.length; i += 1) {
    const c = body[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i += 1; i < body.length && body[i] !== c; i += 1) if (body[i] === '\\') i += 1;
    } else if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') depth -= 1;
    else if (i === body.length || (c === ',' && depth === 0)) {
      const entry = body.slice(start, i).trim();
      if (entry) entries.push(entry);
      start = i + 1;
    }
  }
  return entries;
}

/**
 * Where the object literal each const (let, var) of a file opens, by name, the first of each name: local holds every
 * one, exported those written export const. One pass; the "=" is looked for within 200 characters of the name (room for
 * a type), so a declaration with none costs no more than that.
 */
const DECLARATION = /\b(export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)(?![\w$])[^=;{}]{0,200}=\s*\{/g;
function declarations(code) {
  const local = new Map();
  const exported = new Map();
  for (const m of code.matchAll(DECLARATION)) {
    const open = m.index + m[0].length - 1;
    if (!local.has(m[2])) local.set(m[2], open);
    if (m[1] && !exported.has(m[2])) exported.set(m[2], open);
  }
  return { local, exported };
}

const THEME_UNKNOWN = 'the colours of the theme are not known';

/**
 * The entries of the theme's own variables object (body), in source order: a literal '--x': '...' pair, a pair built
 * in code (a call, a template), or a spread (...name), followed one level to a const object in the theme file itself or
 * exported by a file the theme imports by a relative path, read through read() like every other file. A key takes the
 * value of the last entry that sets it, as in JS: the entries are applied last first, each key once, so a spread met
 * again sets nothing new and costs nothing. Each spread name is followed once and each imported file read once. A
 * literal goes to variables, a value built in code to unread with the reason, so no lookup falls through to the kit for
 * it. Returns why the colours are not known when a spread cannot be followed (the first in source order), else null.
 */
function readVariables(root, file, code, body, variables, from, unread) {
  const themeFile = rel(root, file);
  const own = declarations(code);
  const imports = importTable(code);
  const files = new Map();
  const spreads = new Map();
  const pair = (key, value, where, why) => {
    const literal = LITERAL_VALUE.exec(value.trim());
    return { key, where, value: literal ? literal[1] ?? literal[2] : null, why };
  };
  const follow = (name) => {
    const fail = (why) => ({ blocked: `${themeFile} spreads ${why}` });
    if (!/^[A-Za-z_$][\w$]*$/.test(name)) return fail(`${name.slice(0, 60)}, which the survey does not read: ${THEME_UNKNOWN}`);
    let where = file;
    let source = code;
    let open = own.local.get(name);
    if (open === undefined) {
      const spec = imports.get(name);
      if (spec === undefined) return fail(`${name}, which the survey cannot find: ${THEME_UNKNOWN}`);
      const target = { spec, file: resolveImport(root, file, spec) };
      if (!target.spec.startsWith('.') || !target.file) return fail(`${name} from ${target.spec}, which the survey does not read: ${THEME_UNKNOWN}`);
      if (!files.has(target.file)) { const text = stripComments(read(target.file)); files.set(target.file, { text, exported: declarations(text).exported }); }
      where = target.file;
      source = files.get(where).text;
      open = files.get(where).exported.get(name);
    }
    const object = open === undefined ? null : objectBody(source, open);
    if (object === null) return fail(`${name} from ${rel(root, where)}, which holds no ${where === file ? '' : 'exported '}object of that name the survey can read: ${THEME_UNKNOWN}`);
    const entries = objectEntries(object);
    if (entries.some((e) => SPREAD_ENTRY.test(e))) return fail(`${name} from ${rel(root, where)}, which spreads another object: the survey follows one level, so ${THEME_UNKNOWN}`);
    const pairs = [];
    for (const entry of entries) {
      const p = PAIR_ENTRY.exec(entry);
      if (p) pairs.push(pair(p[2], p[3], rel(root, where), `${themeFile} spreads ${name} from ${rel(root, where)}, which builds ${p[2]} in code (a call or a template, not a literal): the survey does not run it`));
    }
    return { pairs };
  };
  let blocked = null;
  const entries = objectEntries(body).map((entry) => {
    const spread = SPREAD_ENTRY.exec(entry);
    if (spread) {
      const name = spread[1].trim();
      if (!spreads.has(name)) spreads.set(name, follow(name));
      const got = spreads.get(name);
      if (got.blocked) { blocked ??= got.blocked; return null; }
      return { name, pairs: got.pairs };
    }
    const p = PAIR_ENTRY.exec(entry);
    return p ? { pairs: [pair(p[2], p[3], themeFile, `${themeFile} builds ${p[2]} in code (a call or a template, not a literal): the survey does not run it`)] } : null;
  });
  const set = new Set();
  const applied = new Set();
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (!entry || applied.has(entry.name)) continue;
    if (entry.name) applied.add(entry.name);
    for (let j = entry.pairs.length - 1; j >= 0; j -= 1) {
      const { key, where, value, why } = entry.pairs[j];
      if (set.has(key)) continue;
      set.add(key);
      from.set(key, where);
      if (value === null) unread.set(key, why);
      else variables.set(key, value);
    }
  }
  return blocked;
}

/** A "{" that opens a type: a type alias, an interface, or the annotation of a const (let, var). */
const TYPE_OPEN = /(?:\btype\s+[A-Za-z_$][\w$]*(?:\s*<[^;{}]*>)?\s*=|\binterface\s+[A-Za-z_$][\w$]*[^{};=]*|\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*:)\s*$/;
const DEFAULT_KEY = /default\s*:\s*true(?![\w$])/y;
const VARIABLES_KEY = /variables\s*:\s*(\{)?/y;
/** The rest of a quoted variables key ('variables' or "variables") after its closing quote. */
const QUOTED_TAIL = /\s*:\s*(\{)?/y;
/** A bare variables entry that is no key: a shorthand (variables, or variables }) or a method (variables() {...}). */
const VARIABLES_OTHER = /variables\s*[,}(]/y;
/** What may stand before a method name in an object entry: get, set, async, a generator's *. */
const METHOD_MODIFIER = /^(?:(?:get|set|async)\s+\*?\s*|\*\s*|async\s*\*\s*)$/;
const ID_KEY = /id\s*:\s*(?:(['"])([\w-]+)\1|([A-Za-z_$][\w$]*))/y;
const APPEARANCE_KEY = /appearance\s*:\s*(['"])(light|dark)\1/y;
/** A "{" at the top of the file that opens the literal of a (exported) const. */
const CONST_OPEN = /(?:^|[^\w$.])(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*(?::[^=;{}]*)?=\s*$/;

/**
 * The theme object of a theme file (comments stripped): the one object literal that holds default: true as its own key,
 * taken only when it is unambiguous: exactly one such object, the literal of a const at the top of the file, and no
 * other object says default: true. Returns whether there is one, whether it has a variables key (bare or quoted), where
 * its variables object literal opens (-1 when it is not one), later: the form the survey does not read that sets or may
 * set variables after the last key it read (a shorthand or a method named variables, after get, set, async or * too, a
 * computed key, a spread), and its own id (a literal, or the name it is read from: idName) and appearance; otherwise
 * why, the cases that make it ambiguous (a type or interface, a nested object, an object that is no top-level const
 * literal, several). A variables key counts only as an entry of the object, and the last variables entry wins, as in
 * JS. One pass; strings and template literals are skipped whole, as objectBody does.
 */
function themeObject(code) {
  const stack = [];
  const taken = [];
  const why = new Set();
  // The last character outside white space and strings: an entry of the innermost object starts after its { or a comma,
  // outside any ( or [ opened inside it (inner).
  let prev = '';
  const atEntry = () => stack.length > 0 && stack[stack.length - 1].inner === 0 && (prev === '{' || prev === ',');
  // Where the current entry of the innermost object starts: a method name after get, set, async or * (METHOD_MODIFIER,
  // looked for in the first 40 characters of the entry only, so each test costs a bounded time).
  let entryAt = -1;
  const afterModifier = (i) => stack[stack.length - 1].inner === 0 && entryAt >= 0 && i - entryAt <= 40 && METHOD_MODIFIER.test(code.slice(entryAt, i));
  const variablesAt = (top, open) => { top.hasVariables = true; top.open = open; top.later = null; };
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    const top = stack[stack.length - 1];
    if (c !== ' ' && c !== '\n' && c !== '\t' && c !== '\r' && atEntry()) entryAt = i;
    if (c === '"' || c === "'" || c === '`') {
      const key = c !== '`' && atEntry();
      const start = i;
      for (i += 1; i < code.length && code[i] !== c; i += 1) if (code[i] === '\\') i += 1;
      if (key && i - start === 10 && code.startsWith('variables', start + 1)) {
        QUOTED_TAIL.lastIndex = i + 1;
        const m = QUOTED_TAIL.exec(code);
        if (m) variablesAt(top, m[1] ? i + m[0].length : -1);
        else top.later = 'a shorthand or a method';
      }
    } else if (c === '[' || c === '(') {
      if (c === '[' && atEntry()) top.later = 'a computed key';
      if (top) top.inner += 1;
    } else if (c === ']' || c === ')') {
      if (top?.inner > 0) top.inner -= 1;
    } else if (c === '.' && atEntry() && code.startsWith('...', i)) {
      top.later = 'a spread';
      i += 2;
    } else if (c === '{') {
      const parent = top;
      const before = code.slice(Math.max(0, i - 200), i);
      stack.push({ type: Boolean(parent?.type) || TYPE_OPEN.test(before), literal: !parent && CONST_OPEN.test(before), isDefault: false, hasVariables: false, open: -1, later: null, inner: 0, id: null, idName: null, appearance: null });
    } else if (c === '}') {
      const frame = stack.pop();
      if (!frame?.isDefault) continue;
      if (frame.type) why.add('a type or interface declaration');
      else if (stack.length) why.add('an object nested in another object');
      else if (!frame.literal) why.add('an object that is not a top-level const literal');
      else taken.push(frame);
    } else if ('dvia'.includes(c) && stack.length && !/[\w$.]/.test(code[i - 1] ?? '')) {
      for (const key of [DEFAULT_KEY, VARIABLES_KEY, VARIABLES_OTHER, ID_KEY, APPEARANCE_KEY]) key.lastIndex = i;
      if (c === 'd' && DEFAULT_KEY.test(code)) top.isDefault = true;
      else if (c === 'i' && !top.id && !top.idName) {
        const m = ID_KEY.exec(code);
        if (m) { top.id = m[2] ?? null; top.idName = m[3] ?? null; }
      } else if (c === 'a' && !top.appearance) top.appearance = APPEARANCE_KEY.exec(code)?.[2] ?? null;
      else if (c === 'v') {
        // Only an entry of the object is a key: a typed parameter (variables: string) or a ternary (? variables :) is none.
        const entry = atEntry();
        const m = entry ? VARIABLES_KEY.exec(code) : null;
        if (m) variablesAt(top, m[1] ? i + m[0].length - 1 : -1);
        else if ((entry || afterModifier(i)) && VARIABLES_OTHER.test(code)) top.later = 'a shorthand or a method';
      }
    }
    const last = code[i];
    if (last !== ' ' && last !== '\n' && last !== '\t' && last !== '\r') prev = last;
  }
  if (taken.length > 1) why.add('more than one top-level object');
  if (taken.length === 1 && !why.size) return { ...taken[0], found: true };
  return { found: false, hasVariables: false, open: -1, later: null, id: null, idName: null, appearance: null, why: [...why].join(' and ') };
}

const WORD_CHAR = /\w/;
const CONST_SPACE = /\s*/y;
const CONST_STOP = /[=;]/g;
const CONST_VALUE = /=\s*['"]([\w-]+)['"]/y;
/**
 * The string the const name is set to in code (`const name = 'x'`, `const name: T = "x"`), read where name first starts
 * a word and is followed by its value, or undefined. name comes from the app's code, so it is found with indexOf and no
 * pattern is built from it. It reads what the pattern /\s*(?::[^=;]*)?=\s*['"]([\w-]+)['"]/ read after the name, in
 * time linear in the code: a type after ":" runs to the first "=" or ";", found once and reused by every place of the
 * name before it, and the value after one "=" is tried once, however many places of the name lead to it.
 */
function constString(code, name) {
  let stop = -1; // the first "=" or ";" after the last ":" looked from; still the first for every later ":" before it
  const tried = new Set();
  for (let at = code.indexOf(name); at !== -1; at = at < code.length ? code.indexOf(name, at + 1) : -1) {
    if (WORD_CHAR.test(code[at - 1] ?? '') === WORD_CHAR.test(name[0] ?? '')) continue; // \b before the name
    CONST_SPACE.lastIndex = at + name.length;
    CONST_SPACE.test(code);
    let p = CONST_SPACE.lastIndex;
    if (code[p] === ':') {
      if (stop <= p) { CONST_STOP.lastIndex = p + 1; stop = CONST_STOP.exec(code)?.index ?? code.length; }
      p = stop;
    }
    if (tried.has(p)) continue;
    tried.add(p);
    CONST_VALUE.lastIndex = p;
    const m = CONST_VALUE.exec(code);
    if (m) return m[1];
  }
  return undefined;
}

/**
 * The active theme: the first file (by name) under src-app/app/themes whose text outside comments says default: true,
 * read from the variables object of its theme object (themeObject, readVariables), comments stripped: from names the
 * file each value comes from, unread the names built in code, blocked why the colours are not known when a spread cannot
 * be followed, the variables are not an object literal or are set in a form the survey does not read, the file holds no
 * theme object that says default: true, or which object is the theme is ambiguous (themeObject).
 */
function readActiveTheme(root) {
  const dir = path.join(root, 'src-app/app/themes');
  const names = list(dir)?.map((e) => e.name);
  if (!names) return null;
  const files = names.sort().filter((n) => /\.ts$/.test(n) && !/\.test\.ts$/.test(n)).map((n) => path.join(dir, n));
  // Comments stripped, as themeObject reads the file: a default: true only in a comment passes on to the next file.
  // The stripping is not string-aware (a // or /* inside a string hides what follows), so when no file says it outside
  // comments but one says it in its raw text, that file is taken and themeObject blocks its colours: never the kit's.
  // Each file is read once (a skipped file is listed once).
  const SAYS_DEFAULT = /\bdefault:\s*true\b/;
  const texts = new Map();
  const textOf = (f) => { if (!texts.has(f)) texts.set(f, read(f)); return texts.get(f); };
  let code = '';
  let file = files.find((f) => SAYS_DEFAULT.test(code = stripComments(textOf(f))));
  if (!file) {
    file = files.find((f) => SAYS_DEFAULT.test(textOf(f)));
    if (!file) return null;
    code = stripComments(textOf(file));
  }
  const variables = new Map();
  const from = new Map();
  const unread = new Map();
  const theme = themeObject(code);
  const body = theme.open >= 0 ? objectBody(code, theme.open) : null;
  const blocked = theme.later ? `${rel(root, file)} may set variables through ${theme.later} the survey does not read: ${THEME_UNKNOWN}`
    : body !== null ? readVariables(root, file, code, body, variables, from, unread)
    : theme.why ? `${rel(root, file)} says default: true in ${theme.why}, so the survey cannot tell which object is the theme: ${THEME_UNKNOWN}`
    : !theme.found ? `${rel(root, file)} holds no theme object that says default: true the survey can read: ${THEME_UNKNOWN}`
      : theme.hasVariables ? `${rel(root, file)} gives variables no object literal the survey can read: ${THEME_UNKNOWN}` : null;
  return {
    file: rel(root, file),
    // The id and appearance of the theme object the colours come from; an id given by name is read from that const.
    id: theme.id ?? (theme.idName && constString(code, theme.idName)) ?? UNRESOLVED,
    appearance: theme.appearance ?? 'light',
    variables,
    from,
    unread,
    blocked,
  };
}

function findKitDir(root) {
  let dir = root;
  for (;;) {
    for (const sub of ['node_modules/@gears-frontx/ui-kit/dist', 'node_modules/@gears-frontx/ui-kit']) {
      if (existsSync(path.join(dir, sub, 'theme.css'))) {
        // The kit may be installed above the project or linked from a package store: its own real folder is the one place
        // outside the project a read may come from. The project chooses where the kit link leads, so a kit folder that is
        // the project root, a folder above it, or a folder of the project outside its node_modules is refused.
        const kit = realpathSync(path.join(dir, sub));
        const base = readRoots[0];
        const why = within(base, kit) ? 'the kit folder is the project root or a folder above it'
          : within(kit, base) && !within(kit, path.join(base, 'node_modules')) ? 'the kit folder lies inside the project outside its node_modules' : null;
        if (why) { skip(path.join(dir, sub), `${why}: the survey reads no kit from it`); return null; }
        readRoots.push(kit);
        return path.join(dir, sub);
      }
    }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The longest value one var() resolution may produce; over it the value cannot be resolved. */
const RESOLVE_CAP = 4096;

/**
 * Replaces every var(--x[, fallback]) in a value through lookup; null when one cannot be resolved or the resolved
 * value would be over RESOLVE_CAP characters. Within one resolution a name is resolved once and cached, so a value
 * with many var() calls of the same names costs one resolution of each name, not one per appearance; the depth cap
 * and the cycle behaviour are as before. A null is a result at a depth: the depth cap refuses only deep chains, so
 * the same name may still resolve in a frame shallower in the same resolution, and a null is reused only at or under
 * the depth it failed at, while a resolved value is reused at any depth. Caching nulls by depth keeps the work
 * bounded even when nothing resolves: a name is then resolved at most once per depth it is asked at.
 */
function resolveVars(raw, lookup, depth = 0, cache = new Map()) {
  if (raw === null || raw === undefined || depth > 12) return null;
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const at = raw.indexOf('var(', i);
    if (at === -1) { out += raw.slice(i); if (out.length > RESOLVE_CAP) return null; break; }
    out += raw.slice(i, at);
    let level = 1;
    let j = at + 4;
    for (; j < raw.length && level; j += 1) {
      if (raw[j] === '(') level += 1;
      else if (raw[j] === ')') level -= 1;
    }
    const inner = raw.slice(at + 4, j - 1);
    const comma = inner.indexOf(',');
    const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma === -1 ? null : inner.slice(comma + 1).trim();
    let value;
    const cached = cache.get(name);
    if (cached !== undefined && (cached.value !== null || depth >= cached.depth)) value = cached.value;
    else {
      value = resolveVars(lookup(name), lookup, depth + 1, cache);
      cache.set(name, value === null ? { value: null, depth } : { value, depth: 0 });
    }
    if (value === null && fallback !== null) value = resolveVars(fallback, lookup, depth + 1, cache);
    if (value === null) return null;
    out += value;
    if (out.length > RESOLVE_CAP) return null;
    i = j;
  }
  return out.trim();
}

/**
 * A length in px: px, rem (16 px), or a calc() of them; null for anything
 * else, so a caller reads null as "unknown". A malformed number (more than
 * one dot, a lone dot or dash) is unknown too, and the plain branch never
 * returns NaN or Infinity.
 */
function toPx(value) {
  if (value === null || value === undefined) return null;
  const v = String(value).trim();
  const plain = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|rem)?$/.exec(v);
  if (plain) {
    const n = Number(plain[1]) * (plain[2] === 'rem' ? 16 : 1);
    if (!Number.isFinite(n)) return null;
    return plain[2] || n === 0 ? n : null;
  }
  const calc = /^calc\((.*)\)$/.exec(v);
  if (!calc) return null;
  // A number is read from its first digit only (the look-behind), so a long run of digits is scanned once, not once per digit.
  const expr = calc[1].replace(/calc\(/g, '(').replace(/(?<![\d.])(-?[\d.]+)rem\b/g, (_, n) => String(Number(n) * 16)).replace(/(?<![\d.])(-?[\d.]+)px\b/g, '$1');
  if (!/^[\d.+\-*/()\s]+$/.test(expr)) return null;
  return calcValue(expr);
}

/** The deepest nesting of parentheses a calc() body may hold (a nested calc( counts as one); deeper is unknown. */
export const CALC_DEPTH_CAP = 32;
const CALC_SPACE = /[ \t\n\r\f]+/y;
const CALC_NUMBER = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)/y;
const CALC_REFUSED = Symbol('calc refused');

/**
 * The value of a calc() body after toPx's unit pass (digits, ".", "+ - * /", parentheses, white space), or
 * null. It reads only the CSS calc() grammar (CSS Values 4) over numbers: a number is digits with an optional
 * fraction or a fraction alone (".5"; "1." is not one; leading zeros are allowed, "08" is 8, as in CSS), with
 * an optional sign only as part of the number ("-2", "1 - -2"); * and / between values, white space around
 * them optional; + and - between values with white space required on both sides, as CSS requires; parentheses
 * (a nested calc( arrives as one). White space is CSS white space (space, tab, line feed, carriage return,
 * form feed). The white space reaches this parser as written: toPx only trims the value and replaces px and
 * rem numbers in place, var() is replaced by its value, and CSS comments are removed with nothing in their
 * place, which CSS reads as no white space too. Anything else is null: a sign apart from its number ("- 1",
 * "-(1)", "+-1"), "**", "1.", JavaScript comments, a body that closes and reopens its parentheses ("1)+(2"),
 * "1+2" or "1 -2" (no white space around the operator), empty parentheses, parentheses deeper than
 * CALC_DEPTH_CAP, and a result that is not finite (a division by zero). One pass over the text: the only
 * recursion is the parentheses, held by that cap.
 */
export function calcValue(body) {
  const s = String(body);
  let i = 0;
  let depth = 0;
  let cur;
  const refuse = () => { throw CALC_REFUSED; };
  // The next token; ws says white space stood before it.
  const advance = () => {
    CALC_SPACE.lastIndex = i;
    const ws = CALC_SPACE.test(s);
    if (ws) i = CALC_SPACE.lastIndex;
    if (i >= s.length) { cur = { t: 'end', ws }; return; }
    CALC_NUMBER.lastIndex = i;
    const num = CALC_NUMBER.exec(s);
    if (num) { i = CALC_NUMBER.lastIndex; cur = { t: 'num', v: Number(num[0]), ws }; return; }
    if (!'+-*/()'.includes(s[i])) refuse(); // a "." that starts no number
    cur = { t: s[i], ws };
    i += 1;
  };
  const value = () => {
    if (cur.t === 'num') { const v = cur.v; advance(); return v; }
    if (cur.t !== '(') refuse();
    depth += 1;
    if (depth > CALC_DEPTH_CAP) refuse();
    advance();
    const v = sum();
    if (cur.t !== ')') refuse();
    depth -= 1;
    advance();
    return v;
  };
  const product = () => {
    let v = value();
    while (cur.t === '*' || cur.t === '/') {
      const op = cur.t;
      advance();
      const r = value();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  function sum() {
    let v = product();
    while (cur.t === '+' || cur.t === '-') {
      const op = cur.t;
      if (!cur.ws) refuse();
      advance();
      if (!cur.ws) refuse(); // CSS needs white space on both sides of + and -
      const r = product();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  try {
    advance();
    const v = sum();
    return cur.t === 'end' && Number.isFinite(v) ? v : null;
  } catch (e) {
    if (e === CALC_REFUSED) return null;
    throw e;
  }
}

/** The parts of a shorthand value, split at white space outside parentheses; one pass. */
function shorthandParts(value) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const c of value.trim()) {
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && isWs(c)) { if (cur) parts.push(cur); cur = ''; } else cur += c;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** The horizontal (x) or top value of a padding shorthand. */
function side(value, which) {
  const parts = shorthandParts(value);
  if (which === 'top') return parts[0];
  return parts[1] ?? parts[0];
}

// [^{}]: a failed start stops at the next brace, so many "import {" before one "}" cost no more than one.
const KIT_IMPORT = /import\s+(type\s+)?\{([^{}]*)\}\s*from\s*['"]@gears-frontx\/ui-kit[^'"]*['"]/g;

/** PascalCase value imports from the kit in the given files. */
function kitImports(files) {
  const names = new Set();
  for (const file of files) {
    for (const m of read(file).matchAll(KIT_IMPORT)) {
      if (m[1]) continue;
      for (const part of m[2].split(',')) {
        // Split on white-space runs, linear on any run: the name counts only as one word, alone or before "as <alias>".
        const words = part.trim().replace(/^type\s+/, '').split(/\s+/);
        const name = words.length === 1 || (words.length > 2 && words[1] === 'as') ? words[0] : '';
        if (/^[A-Z]\w*$/.test(name) && !part.trim().startsWith('type ')) names.add(name);
      }
    }
  }
  return [...names].sort();
}

/**
 * Extension ids the app registers: public/generated-packages.json, or null when there is none.
 * Only the records the shell admits count: a `manifestUrl` that is a non-empty string no earlier record carries.
 */
function registeredIds(root) {
  const file = path.join(root, 'public/generated-packages.json');
  if (!exists(file)) return null;
  const text = readRecord(file);
  if (text === null) return null;
  if (text.trim() === '') { skip(file, 'an empty file, not the list of registered screens; every screen is taken as shown'); return null; }
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data) || data.some((item) => !item || typeof item !== 'object' || (item.extensions !== undefined && !Array.isArray(item.extensions)))) throw new Error('not a list of package records, each with a list of extensions');
    const ids = new Set();
    const urls = new Set();
    for (const item of data) {
      if (typeof item.manifestUrl !== 'string' || item.manifestUrl === '' || urls.has(item.manifestUrl)) continue;
      urls.add(item.manifestUrl);
      for (const ext of item.extensions ?? []) if (ext && typeof ext.id === 'string') ids.add(ext.id);
    }
    return ids;
  } catch (err) {
    skip(file, `cannot be read as the list of registered screens (${err.message}); every screen is taken as shown`);
    return null;
  }
}

/** What is wrong with the shape of a parsed mfe.json, or null when the survey can read it. */
function manifestShape(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'is not a JSON object';
  for (const key of ['entries', 'extensions']) {
    if (data[key] === undefined) continue;
    if (!Array.isArray(data[key])) return `"${key}" is not a list`;
    if (data[key].some((x) => !x || typeof x !== 'object' || Array.isArray(x))) return `an item of "${key}" is not an object`;
  }
  if (data.exposes !== undefined) {
    if (!data.exposes || typeof data.exposes !== 'object' || Array.isArray(data.exposes)) return '"exposes" is not an object';
    if (Object.values(data.exposes).some((ids) => !Array.isArray(ids) || ids.some((id) => typeof id !== 'string'))) return 'an item of "exposes" is not a list of entry ids';
  }
  for (const x of data.extensions ?? []) {
    if (x.route !== undefined && typeof x.route !== 'string') return 'an extension\'s route is not a text';
    // Every extension of the templates names its domain; the survey reads it as text (a screen is a layout.screen one).
    if (typeof x.domain !== 'string') return `an extension's domain is not a text (${x.route ? `route ${JSON.stringify(x.route)}` : 'no route'})`;
    if (x.presentation !== undefined && (!x.presentation || typeof x.presentation !== 'object')) return 'an extension\'s presentation is not an object';
    if (x.presentation?.label !== undefined && typeof x.presentation.label !== 'string') return 'an extension\'s label is not a text';
    if (x.presentation?.order !== undefined && !Number.isFinite(x.presentation.order)) return 'an extension\'s order is not a number';
  }
  return null;
}

function readScreens(root) {
  const base = path.join(root, 'src-app/mfe_packages');
  const screens = [];
  const notShown = [];
  const packages = list(base)?.map((e) => e.name);
  if (!packages) return { screens, notShown, registry: null };
  const registered = registeredIds(root);
  for (const pkg of packages.sort()) {
    const manifest = path.join(base, pkg, 'mfe.json');
    if (!exists(manifest)) continue;
    const text = readRecord(manifest);
    if (text === null) continue;
    if (text.trim() === '') { skip(manifest, 'an empty file: its screens are not listed'); continue; }
    let data;
    try { data = JSON.parse(text); } catch (err) { skip(manifest, `not valid JSON (${err.message}): its screens are not listed`); continue; }
    const wrong = manifestShape(data);
    if (wrong) { skip(manifest, `${wrong}: its screens are not listed`); continue; }
    const src = path.join(base, pkg, 'src');
    for (const ext of data.extensions ?? []) {
      if (!ext.route || !ext.domain.includes('layout.screen')) continue;
      const label = ext.presentation?.label ?? UNRESOLVED;
      let reason = null;
      if (pkg.startsWith('_')) reason = 'a blank scaffold (its folder name starts with "_")';
      else if (data.templateExample === true) reason = 'a template example (templateExample: true in its mfe.json)';
      else if (registered && !registered.has(ext.id)) reason = 'not in public/generated-packages.json';
      if (reason) { notShown.push({ package: pkg, route: ext.route, label, reason }); continue; }
      const module = Object.entries(data.exposes ?? {}).find(([, ids]) => ids.includes(ext.entry))?.[0].replace(/^\.\//, '');
      const lifecycle = module && ['.tsx', '.ts'].map((x) => path.join(src, module + x)).find((f) => exists(f));
      const dirs = lifecycle ? [...new Set([...read(lifecycle).matchAll(/screens\/([\w-]+)/g)].map((m) => m[1]))] : [];
      const files = dirs.flatMap((d) => walk(path.join(src, 'screens', d), (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)));
      const css = dirs.flatMap((d) => walk(path.join(src, 'screens', d), (f) => /\.module\.css$/.test(f))).map((f) => rel(root, f));
      screens.push({
        package: pkg,
        route: ext.route,
        label,
        order: ext.presentation?.order ?? null,
        source: dirs.length ? dirs.map((d) => `src-app/mfe_packages/${pkg}/src/screens/${d}/`) : [UNRESOLVED],
        kitComponents: kitImports(files),
        css,
      });
    }
  }
  // UTF-16 code units, like every other sort of the file: the order must not change with the machine's locale.
  // A screen without an order sorts at 999, the shell's ORDER_WITHOUT_ONE (template-shell src-app/app/mfe/defaultScreen.ts).
  screens.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.route < b.route ? -1 : a.route > b.route ? 1 : 0));
  return { screens, notShown, registry: registered ? 'public/generated-packages.json' : null };
}

/** Data services and mocks of the shell and of the shown screens' packages only. */
function readServices(root, shown) {
  const inShown = (f) => { const m = /^src-app\/mfe_packages\/([^/]+)\//.exec(rel(root, f)); return !m || shown.has(m[1]); };
  const files = walk(path.join(root, 'src-app'), (f) => /\/api\/[^/]+\.ts$/.test(f.split(path.sep).join('/')) && !/\.test\.ts$/.test(f) && inShown(f));
  const services = [];
  for (const file of files) {
    const classes = [...read(file).matchAll(/export\s+class\s+(\w+ApiService)\b/g)].map((m) => m[1]);
    for (const name of classes) services.push({ name, file: rel(root, file) });
  }
  const mocks = files.filter((f) => /mocks\.ts$/.test(f)).map((f) => rel(root, f));
  return { services, mocks };
}

function readDesignFiles(root) {
  // The project root itself is listed with readdirSync: a root the survey cannot list is an input error (exit 2).
  const found = readdirSync(root).filter((n) => {
    if (!/^DESIGN.*\.md$/i.test(n)) return false;
    const real = contained(path.join(root, n));
    if (real === null) return false;
    const stat = statSync(real);
    if (multiLinked(stat)) { skip(path.join(root, n), HARD_LINK); return false; }
    if (stat.isFile()) return true;
    skip(path.join(root, n), 'not a regular file');
    return false;
  }).sort();
  for (const f of walk(path.join(root, '.frontx'), (file) => /design-contract[\w.-]*\.(json|md)$/i.test(file))) {
    // walk() lists only regular files, follows no link and opens only folders list() checked, so this cannot skip anything today;
    // it stays so a later change to walk() cannot let a file out of the project through.
    const real = contained(f);
    if (real === null) continue;
    if (multiLinked(statSync(real))) { skip(f, HARD_LINK); continue; }
    const r = rel(root, f);
    if (!r.startsWith('.frontx/ai/')) found.push(r);
  }
  return found;
}

/** The value of a role: the first matching rule (by selector preference) that sets one of its properties. */
function pickRule(rules, role) {
  const fits = (rule) => (role.at === 'phone' ? rule.media === null : rule.media === null || (typeof rule.media === 'number' && rule.media <= SCREEN_WIDTH));
  for (const pattern of role.sel) {
    for (const prop of role.prop) {
      const hits = rules.filter((r) => fits(r) && pattern.test(r.selector) && r.decls.has(prop) && !/:hover|:focus/.test(r.selector));
      if (!hits.length) continue;
      // Desktop: the widest min-width rule wins over the base rule of the same file and selector.
      const first = hits[0];
      const same = hits.filter((r) => r.file === first.file && r.selector === first.selector);
      const rule = role.at === 'phone' ? same[0] : same.reduce((a, b) => ((b.media ?? 0) >= (a.media ?? 0) ? b : a));
      return { rule, prop };
    }
  }
  return null;
}

/** The first selector of a list, white space before its comma dropped: an indexOf, linear on any white-space run, where a split on white space around the comma is not. */
const firstSelector = (selector) => { const comma = selector.indexOf(','); return comma === -1 ? selector : selector.slice(0, comma).trimEnd(); };
const describe = (hit) => `${hit.rule.file} ${firstSelector(hit.rule.selector)}${hit.rule.media ? ` (from ${hit.rule.media} px)` : ''} ${hit.prop}`;

function readChrome(root, lookup) {
  const layoutDir = path.join(root, 'src-app/app/layout');
  const layout = path.join(layoutDir, 'Layout.tsx');
  const chrome = { nav: UNRESOLVED, links: null, active: UNRESOLVED, phone: UNRESOLVED, mark: 'logo', initials: null, sources: {} };
  const tsx = ['Layout.tsx', 'Header.tsx', 'Menu.tsx', 'Sidebar.tsx'].map((n) => path.join(layoutDir, n)).filter((f) => exists(f));
  const code = tsx.map((f) => stripComments(read(f))).join('\n');
  if (exists(layout)) {
    const text = stripComments(read(layout));
    // The side menu is <Menu />: the stock shell's <Sidebar /> is the right-hand panel and renders with or without it.
    if (/<Menu\b/.test(text)) chrome.nav = 'side';
    else if (/<Header\b/.test(text)) chrome.nav = 'top';
    chrome.sources.nav = rel(root, layout);
  }
  const shellCss = walk(layoutDir, (f) => /(Header|Menu|Sidebar|Nav\w*)\.module\.css$/.test(f));
  const rules = shellCss.flatMap((f) => cssRules(f, rel(root, f)));
  // How the active link is marked.
  const activeRules = rules.filter((r) => /active|aria-current|selected/i.test(r.selector) && !/:hover|:focus/.test(r.selector));
  const isLine = (r) => (/::?(after|before)/.test(r.selector) && (toPx(r.decls.get('height')) ?? 99) <= 4 && /background/.test([...r.decls.keys()].join(' ')))
    || r.decls.has('border-bottom') || r.decls.has('border-bottom-width') || /underline/.test(r.decls.get('text-decoration') ?? '') || /inset\s+0\s+-/.test(r.decls.get('box-shadow') ?? '');
  const line = activeRules.find(isLine);
  const fill = activeRules.find((r) => !/::?(after|before)/.test(r.selector) && (r.decls.has('background-color') || r.decls.has('background')));
  if (line) { chrome.active = 'underline'; chrome.sources.active = `${line.file} ${line.selector}`; }
  else if (fill) {
    const bg = resolveVars(fill.decls.get('background-color') ?? fill.decls.get('background'), lookup);
    chrome.active = bg && bg === resolveVars('var(--primary)', lookup) ? 'filled' : 'pill';
    chrome.sources.active = `${fill.file} ${fill.selector}`;
  } else if (chrome.nav === 'side' && lookup('--left-menu-selected') !== null) {
    chrome.active = 'filled';
    chrome.sources.active = 'the shell side menu fills the active link with --left-menu-selected';
  } else if (activeRules.length || chrome.nav === 'top') chrome.active = UNRESOLVED;
  // Where the header links sit.
  if (chrome.nav === 'top') {
    const bar = rules.filter((r) => /\.(bar|header|topbar|toolbar)\b/.test(r.selector));
    const between = bar.find((r) => /space-between/.test(r.decls.get('justify-content') ?? ''));
    const pushed = rules.find((r) => /\.(nav|navRow|links|list)\b/.test(r.selector) && /auto/.test(r.decls.get('margin-left') ?? r.decls.get('margin-inline-start') ?? ''));
    if (between || pushed) { chrome.links = 'end'; chrome.sources.links = `${(between ?? pushed).file} ${(between ?? pushed).selector}`; }
    else if (bar.length) { chrome.links = 'after-brand'; chrome.sources.links = `${bar[0].file} ${bar[0].selector}`; }
    else chrome.links = UNRESOLVED;
  }
  // The phone header.
  const button = /<\s*(Burger|Hamburger|MenuButton|MenuToggle|NavToggle|SidebarTrigger|DrawerTrigger)\b|aria-label=\{?['"](open |toggle )?(the )?(menu|navigation)['"]/i.exec(code);
  if (button) { chrome.phone = 'menu-button'; chrome.sources.phone = `a menu button in src-app/app/layout (${button[0].trim()})`; }
  else if (chrome.nav === 'top') {
    const column = rules.find((r) => r.media === null && /\.(bar|header)\b/.test(r.selector) && r.decls.get('flex-direction') === 'column');
    if (column) { chrome.phone = 'rows'; chrome.sources.phone = `${column.file} ${column.selector} flex-direction: column, no menu button`; }
  } else if (chrome.nav === 'side') { chrome.phone = 'menu-button'; chrome.sources.phone = 'the shell folds the side menu into a menu button on a phone'; }
  // The app's mark.
  const brand = readBrandMark(root, tsx);
  chrome.mark = brand.kind;
  chrome.sources.mark = brand.why;
  return { chrome, rules, shellCss: shellCss.map((f) => rel(root, f)), brand, menuRules: menuOwnRules(root, layoutDir, shellCss) };
}

/**
 * The rules of the menu's own CSS: the CSS Modules imported by the files Menu.tsx imports from the app (the stock
 * shell's components/ui/sidebar.tsx and its sidebar.module.css), one level, each read through read(). Only the
 * logo's colour is taken from them.
 */
function menuOwnRules(root, layoutDir, shellCss) {
  const menu = path.join(layoutDir, 'Menu.tsx');
  if (!exists(menu)) return [];
  // Each file once, by resolved path: a file imported many times is read, stripped and scanned once.
  const specs = (file, code) => new Set([...code.matchAll(/\bimport\s/g)]
    .map((m) => /^([^'";]*?)\bfrom\s*['"]([^'"\n]+)['"]/.exec(code.slice(m.index + 7, m.index + 7 + IMPORT_SPAN))?.[2])
    .filter(Boolean).map((spec) => resolveImport(root, file, spec)).filter(Boolean));
  const css = new Set();
  for (const file of specs(menu, stripComments(read(menu)))) {
    if (!CODE_EXT.some((x) => file.endsWith(x))) continue;
    for (const f of specs(file, stripComments(read(file)))) if (/\.module\.css$/.test(f) && !shellCss.includes(f)) css.add(f);
  }
  return [...css].sort().flatMap((f) => cssRules(f, rel(root, f)));
}

const RASTER = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const CODE_EXT = ['.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts'];

/** A module specifier as a file: relative to the importing file, "@/" from src-app, "/" from public; null for a package. */
function resolveImport(root, from, spec) {
  let base;
  const file = spec.replace(/\?.*$/, ''); // a query (?react, ?v=2) names no file
  if (file.startsWith('.')) base = path.resolve(path.dirname(from), file);
  else if (file.startsWith('@/')) base = path.join(root, 'src-app', file.slice(2));
  else if (file.startsWith('/')) {
    const pub = path.join(root, 'public');
    base = path.join(pub, file.slice(1));
    if (!within(base, pub)) return null;
  } else return null;
  if (existsSync(base) && statSync(base).isFile()) return base;
  return CODE_EXT.map((x) => base + x).find((f) => existsSync(f)) ?? null;
}

/**
 * The module specifier each name of a file's imports comes from, the first import of a name winning: the default
 * import and every word of the brace list. Each import statement is read on its own, up to IMPORT_SPAN characters, and
 * no pattern is built from a name, so a name with a $ is read as written.
 */
function importTable(code) {
  const table = new Map();
  for (const m of code.matchAll(/\bimport\s/g)) {
    const span = code.slice(m.index + 7, m.index + 7 + IMPORT_SPAN);
    const from = /^([^'";]*?)\bfrom\s*['"]([^'"\n]+)['"]/.exec(span);
    if (!from) continue;
    const clause = from[1].trim();
    const brace = clause.indexOf('{');
    const head = (brace === -1 ? clause : clause.slice(0, brace)).replace(/,\s*$/, '').trim();
    const list = brace === -1 ? '' : clause.slice(brace + 1, clause.lastIndexOf('}'));
    for (const name of [head, ...(list.match(/[A-Za-z_$][\w$]*/g) ?? [])]) if (name && !table.has(name)) table.set(name, from[2]);
  }
  return table;
}

/** The file a name is imported from (null for a package) with its specifier, or null when the file does not import it. */
function importOf(root, file, code, name) {
  const spec = importTable(code).get(name);
  return spec === undefined ? null : { spec, file: resolveImport(root, file, spec) };
}
const IMPORT_SPAN = 2000;

/** The first bytes each raster type starts with. */
const MAGIC = {
  png: (b) => b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG',
  jpg: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: (b) => b.toString('latin1', 0, 4) === 'GIF8',
  webp: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
};
MAGIC.jpeg = MAGIC.jpg;
const SVG_ROOT = /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!doctype[^>]*>\s*)?<svg\b/i;

/** The most files one logo is followed through: the first file and the imports after it. */
const LOGO_HOPS = 8;

/**
 * A mark from a file: an SVG file or a component with an <svg>, cleaned; a raster file under the cap. Only a regular
 * file inside the project. seen holds the real paths this resolution has visited: a file met again (an import loop) or
 * a chain longer than LOGO_HOPS gives the accent square.
 */
function markFromFile(root, file, via, seen = new Set()) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const where = `${rel(root, file)}${via ? ` (${via})` : ''}`;
  const square = (why) => ({ kind: 'logo', why: `the logo ${where} ${why}: drawn as the accent square` });
  let real;
  try { real = realpathSync(file); } catch { return square('cannot be read'); }
  const base = realpathSync(root);
  if (real !== base && !real.startsWith(base + path.sep)) return square('is a link to a file outside the project');
  if (seen.has(real)) return square('is imported again in a loop of imports');
  if (seen.size >= LOGO_HOPS) return square(`is reached through more than ${LOGO_HOPS} files`);
  seen.add(real);
  const stat = statSync(real);
  if (!stat.isFile()) return square('is not a regular file');
  if (multiLinked(stat)) return square(`is ${HARD_LINK}`);
  const load = (encoding) => { try { return readFileSync(real, encoding); } catch (err) { return { failed: err.code ?? err.message }; } };
  if (RASTER[ext]) {
    if (stat.size > RASTER_CAP) return square(`is a ${stat.size} byte image, over the ${RASTER_CAP} byte cap for an embedded image`);
    const bytes = load();
    if (bytes.failed) return square(`cannot be read (${bytes.failed})`);
    if (!MAGIC[ext](bytes)) return square(`is not a ${ext} image: its first bytes say otherwise`);
    return { kind: 'raster', file: rel(root, file), src: `data:${RASTER[ext]};base64,${bytes.toString('base64')}`, why: `the logo ${where}, a ${bytes.length} byte image embedded as a data URI` };
  }
  if (stat.size > TEXT_CAP) return square(`is ${stat.size} bytes, over the ${TEXT_CAP} byte cap`);
  const text = load('utf8');
  if (text.failed) return square(`cannot be read (${text.failed})`);
  if (ext === 'svg' && !SVG_ROOT.test(text)) return square('is named .svg but does not start with an <svg> element');
  if (!/<svg\b/i.test(text)) {
    // A component that renders an imported image or SVG file.
    const img = /<img\b[^<>]*\bsrc=\{(\w+)\}/.exec(text);
    const target = img && importOf(root, file, text, img[1]);
    if (target?.file && !CODE_EXT.some((x) => target.file.endsWith(x))) return markFromFile(root, target.file, `imported by ${rel(root, file)}`, seen);
    return { kind: 'logo', why: `the logo ${where} holds no <svg> and no image file the survey can read: drawn as the accent square` };
  }
  const clean = sanitizeSvg(text);
  if (clean.error) return { kind: 'logo', why: `the logo ${where} cannot be inlined (${clean.error}): drawn as the accent square` };
  return { kind: 'svg', file: rel(root, file), svg: clean.svg, removed: clean.removed, why: `the logo ${where}, its SVG inlined${clean.removed.length ? ` without ${clean.removed.join(', ')}` : ''}` };
}

/** The shell's brand mark: { kind: svg | raster | logo | initials, why, svg?, src?, file? }. */
function readBrandMark(root, files) {
  for (const file of files) {
    const code = stripComments(read(file));
    const name = /<\s*([A-Z]\w{0,60}(?:Logo|Mark)\w{0,60}|[A-Z]\w{0,60}Brand\w{0,60}Icon)\b/.exec(code)?.[1];
    if (name) {
      const target = importOf(root, file, code, name);
      if (!target) return { kind: 'logo', why: `a logo in ${rel(root, file)} (${name}) whose import the survey cannot find: drawn as the accent square` };
      if (!target.file) return { kind: 'logo', why: `a logo in ${rel(root, file)} (${name}) from ${target.spec}, outside the app: drawn as the accent square` };
      return markFromFile(root, target.file, `${name}, imported by ${rel(root, file)}`);
    }
    const img = /<img\b[^<>]*\bsrc=(?:\{(\w+)\}|"([^"]+)"|\{`([^`]*)`\}|\{([^{}]*\bBASE_URL\b[^{}]*)\})/.exec(code);
    if (img) {
      // The base URL followed by a quoted file name with + (import.meta.env.BASE_URL + 'frontx-mark.svg'):
      // read as the template form below. The reverse order does not load at runtime: it cannot be read.
      const shown = img[4] ?? img[3];
      let literal = img[3];
      if (img[4] !== undefined) {
        const base = String.raw`(?:import\.meta\.env\.)?BASE_URL`;
        const quoted = String.raw`(['"\x60])([^'"\x60$]*)\1`;
        const joined = new RegExp(String.raw`^\s*${base}\s*\+\s*${quoted}\s*$`).exec(img[4]);
        literal = joined ? `\${BASE_URL}${joined[2]}` : img[4];
      }
      // The base ends in / (Vite's default is /), so a / right after it makes //name at runtime, in the
      // template form and the + form alike: an address of another host, not the public file.
      if (literal !== undefined && /^\$\{\s*(?:import\.meta\.env\.)?BASE_URL\s*\}\//.test(literal)) return { kind: 'logo', why: `an image in ${rel(root, file)} from ${shown}, outside the app: drawn as the accent square` };
      // A template string of the build's base URL and a file name, as a built app's Header writes it
      // (`${import.meta.env.BASE_URL}frontx-mark.svg`, `BASE_URL` alone taken too): the file in the
      // app's public/ folder, where Vite serves it from. An absolute src (`/frontx-mark.svg`) is the
      // same public file, which resolveImport below resolves.
      const template = literal !== undefined ? /^\$\{\s*(?:import\.meta\.env\.)?BASE_URL\s*\}([\w][\w./-]*)(?:\?[^\s]*)?$/.exec(literal) : null;
      if (literal !== undefined && !template) {
        // A template literal the survey cannot resolve (dynamic parts, other variables, a name the
        // capture cannot match): the accent square, as before the BASE_URL branch existed.
        return { kind: 'logo', why: `an image in ${rel(root, file)} the survey cannot read (${shown}): drawn as the accent square` };
      }
      if (template) {
        const name = template[1];
        const publicFile = path.join(root, 'public', name);
        if (!within(publicFile, path.join(root, 'public'))) return { kind: 'logo', why: `an image in ${rel(root, file)} the survey cannot read (${shown}): drawn as the accent square` };
        if (!existsSync(publicFile)) return { kind: 'logo', why: `an image in ${rel(root, file)} the survey cannot find (${shown}): the app's public/ folder holds no ${name}: drawn as the accent square` };
        return markFromFile(root, publicFile, `the image in ${rel(root, file)}`);
      }
      if (img[2] && /^(?:[a-z][\w+.-]*:|\/\/)/i.test(img[2])) return { kind: 'logo', why: `an image in ${rel(root, file)} from ${img[2]}, outside the app: drawn as the accent square` };
      const target = img[1] ? importOf(root, file, code, img[1]) : { spec: img[2], file: resolveImport(root, file, img[2]) };
      if (!target?.file) return { kind: 'logo', why: `an image in ${rel(root, file)} the survey cannot find (${img[1] ?? img[2]}): drawn as the accent square` };
      return markFromFile(root, target.file, `the image in ${rel(root, file)}`);
    }
    const svgAt = code.search(/<svg\b/);
    const svgEnd = svgAt === -1 ? -1 : code.indexOf('</svg>', svgAt);
    if (svgEnd !== -1 && /brand|logo|mark/i.test(code.slice(Math.max(0, svgAt - 300), svgAt + 200))) {
      const clean = sanitizeSvg(code.slice(svgAt, svgEnd + 6));
      if (clean.error) return { kind: 'logo', why: `an inline logo in ${rel(root, file)} cannot be inlined (${clean.error}): drawn as the accent square` };
      return { kind: 'svg', file: rel(root, file), svg: clean.svg, removed: clean.removed, why: `the inline logo in ${rel(root, file)}, its SVG inlined${clean.removed.length ? ` without ${clean.removed.join(', ')}` : ''}` };
    }
  }
  return { kind: 'initials', why: 'no logo in src-app/app/layout: drawn as initials' };
}

/**
 * The box-sizing the app gives every element: a top level rule for * in a
 * global stylesheet (a .css file in src-app/app or src-app that is not a CSS
 * Module), as the templates' globals.css has; null when there is none.
 */
function globalBox(root) {
  let box = null;
  for (const dir of ['src-app', 'src-app/app']) {
    const folder = path.join(root, dir);
    const names = list(folder)?.map((e) => e.name);
    if (!names) continue;
    for (const name of names.sort()) {
      if (!/\.css$/.test(name) || /\.module\.css$/.test(name)) continue;
      for (const r of cssRules(path.join(folder, name), `${dir}/${name}`)) {
        if (r.media === null && r.decls.has('box-sizing') && r.selector.split(',').some((x) => x.trim() === '*')) box = r.decls.get('box-sizing');
      }
    }
  }
  return box;
}

function readLook(root, screens, chromeOf) {
  const theme = readActiveTheme(root);
  const kitDir = findKitDir(root);
  const kit = kitDir ? parseKitCss(path.join(kitDir, 'theme.css')) : { root: new Map(), light: new Map(), dark: new Map() };
  const appearance = theme?.appearance ?? 'light';
  const scope = new Map([...kit.root, ...kit[appearance]]);
  const kitRules = kitDir && existsSync(path.join(kitDir, 'chunks')) ? walk(path.join(kitDir, 'chunks'), (f) => /\.css$/.test(f), [], true).flatMap((f) => cssRules(f, rel(root, f), true)) : [];
  // Page CSS: the CSS Modules of the shown screens, in menu order.
  const pageCss = [...new Set(screens.flatMap((s) => s.css))];
  const pageRules = pageCss.flatMap((f) => cssRules(path.join(root, f), f));
  // The kit token bridge: kit tokens a screen root re-declares for the kit components inside it. The shared one takes
  // the first screen's value of each name; a screen's own values (screenLooks) come from its own bridge.
  const bridgeOf = (rules) => {
    const found = new Map();
    for (const r of rules) {
      if (r.media !== null || !PAGE_ROOT.test(r.selector)) continue;
      for (const [name, value] of r.decls) if (name.startsWith('--') && !found.has(name)) found.set(name, { value, file: r.file, root: `.${PAGE_ROOT.exec(r.selector)[1]}` });
    }
    return found;
  };
  const bridge = bridgeOf(pageRules);
  // A name the theme builds in code is unknown: a lookup gives null for it, never the kit's value.
  const lookupVia = (via) => (name) => via.get(name)?.value ?? (theme?.unread.has(name) ? null : theme?.variables.get(name) ?? scope.get(name) ?? null);
  const appLookup = lookupVia(bridge);
  // The shell (its menu, header and mark) sits outside every screen: the screens' kit token bridge never reaches it.
  const shellLookup = lookupVia(new Map());
  /**
   * One resolution of a value that keeps its own reason: through the screens' kit token bridge (unless bridged is
   * false; a Map is one screen's own bridge), then the theme, then the kit. A name the theme builds in code, and for a
   * colour any name the theme or kit would answer while a theme spread cannot be followed, makes this resolution, and
   * only this one, unresolved with that reason; a value the app's own CSS gives without the theme or kit stands.
   */
  const resolveIn = (raw, { colour = false, bridged = true } = {}) => {
    const via = bridged === true ? bridge : bridged || null;
    let why = null;
    const value = resolveVars(raw, (name) => {
      if (via?.has(name)) return via.get(name).value;
      const built = theme?.unread.get(name);
      if (built || (colour && theme?.blocked)) { why ??= built ?? theme.blocked; return null; }
      return theme?.variables.get(name) ?? scope.get(name) ?? null;
    });
    return why ? { value: null, why } : { value, why: null };
  };
  /** The reason a colour read from a rule is unresolved, after its source. */
  const because = (source, why) => (why ? `${source}: ${why}` : source);
  const whereToken = (name, bridged = true) => (bridged && bridge.has(name) ? `${bridge.get(name).file} ${bridge.get(name).root} ${name}` : theme?.variables.has(name) ? `${theme.from.get(name)} ${name}` : scope.has(name) ? `kit theme.css ${name}` : null);
  /** The kind of where whereToken finds a name: the screen's own bridge, the theme's variables, else the kit. */
  const tokenKind = (name) => (bridge.has(name) ? 'screen' : theme?.variables.has(name) ? 'theme' : 'kit');
  const { chrome, rules: shellRules, shellCss, brand, menuRules } = chromeOf(shellLookup);

  const look = {};
  const sources = {};
  const real = {};
  const disagree = [];
  const unresolved = [];
  const dropped = [];
  const set = (key, value, source, kitValue, realValue) => {
    if (value !== UNRESOLVED && !lookValueFits(key, value)) {
      // A kit value that does not fit is never written, not even here: a kit style file may be a hard link to any file.
      const shown = source.startsWith('kit ') ? KIT_HIDDEN : String(value).slice(0, 120);
      dropped.push({ key: `look.${key}`, value: shown, source, why: `not a ${LOOK_KINDS[key] ?? 'value'} the drawing can take` });
      unresolved.push(`look.${key}`);
      return;
    }
    look[key] = value;
    sources[key] = source;
    if (realValue !== undefined && realValue !== value) real[key] = realValue;
    // The kit side is written only when it fits the kind of the key, as the app side does.
    if (kitValue !== undefined && kitValue !== null && value !== UNRESOLVED && kitValue !== value && lookValueFits(key, kitValue)) disagree.push({ key, kit: kitValue, app: value, source });
    if (value === UNRESOLVED) unresolved.push(`look.${key}`);
  };
  const sized = (value, at) => {
    const px = toPx(value);
    if (px === null) return null;
    return `${at === 'phone' ? Math.round(px) : scalePx(px)}px`;
  };

  // Colours and the font: the app's own page surface first, then kit tokens through the bridge, the theme and the kit.
  for (const [key, tokens] of Object.entries(LOOK_TOKENS)) {
    let value = null;
    let source = null;
    let kitValue = null;
    let why = null;
    let found = null;
    // A theme spread the survey cannot follow may set any colour: only a value the screens give without the theme stands.
    const colour = key !== 'font';
    // The menu's colours are the shell's: no screen's bridge reaches them.
    const bridged = !key.startsWith('nav-');
    for (const token of tokens) {
      ({ value, why } = resolveIn(`var(${token})`, { colour, bridged }));
      kitValue = resolveIn(`var(${token})`, { bridged: false }).value;
      // A token the theme builds in code is unknown: the next token in the list does not stand for it.
      if (why) break;
      if (value) { source = whereToken(token, bridged); found = token; break; }
    }
    if (key === 'bg') {
      // What the page really shows, front to back, with the kind of its source: a shown screen's own background, else the
      // shell's page background behind the screen (SHELL_PAGE), else the token loop above, named by where the token is
      // found. In each layer the last rule of its file wins, as in CSS; a transparent background shows the layer behind.
      const paints = (r) => r.media === null && (r.decls.has('background-color') || r.decls.has('background'));
      const lastOfFile = (rules) => rules.filter((r) => r.file === rules[0]?.file).at(-1);
      const layers = [{ kind: 'screen', rules: pageRules.filter((r) => PAGE_ROOT.test(r.selector)) }, ...SHELL_PAGE.map(([f, sel]) => ({
        kind: 'shell', rules: (exists(path.join(root, f)) ? cssRules(path.join(root, f), f) : []).filter((r) => sel.test(r.selector)),
      }))];
      let shown = false;
      let blocked = false;
      for (const layer of layers) {
        const hit = lastOfFile(layer.rules.filter(paints));
        if (!hit) continue;
        const prop = hit.decls.has('background-color') ? 'background-color' : 'background';
        const at = `${hit.file} ${hit.selector} ${prop} (${layer.kind})`;
        // The screen's own kit tokens reach its own background only; the shell's element is outside the screen.
        const got = resolveIn(hit.decls.get(prop), { colour, bridged: layer.kind === 'screen' });
        if (!got.value) { set(key, UNRESOLVED, because(at, got.why ?? 'a value the survey cannot resolve')); blocked = true; break; }
        if (/^(?:transparent|none)$/i.test(got.value)) continue;
        if (layer.kind === 'shell' && !shellCss.includes(hit.file)) shellCss.push(hit.file);
        value = got.value; source = at; why = null; shown = true;
        break;
      }
      if (blocked) continue;
      if (!shown && source) source = `${source} (${tokenKind(found)})`;
    }
    set(key, value ?? UNRESOLVED, why ?? source ?? 'none', kitValue);
  }

  const role = (key, spec, rules, bridged = true) => {
    const hit = pickRule(rules, spec);
    const colour = LOOK_KINDS[key] === 'colour';
    const kit = spec.kit ? resolveIn(`var(${spec.kit})`, { colour, bridged: false }) : { value: null, why: null };
    const kitRaw = kit.value;
    const asRaw = (v) => (toPx(v) !== null ? `${toPx(v)}px` : v);
    const realPx = (v) => (toPx(v) !== null ? `${Math.round(toPx(v))}px` : v);
    const kitValue = kitRaw === null ? null : spec.raw ? asRaw(kitRaw) : sized(kitRaw, spec.at);
    if (hit) {
      const got = resolveIn(hit.rule.decls.get(hit.prop), { colour, bridged });
      let raw = got.value;
      if (raw !== null && spec.side) raw = side(raw, spec.side);
      if (raw !== null && spec.content) {
        const pad = pickRule(rules, { ...spec, prop: ['padding-inline', 'padding'], side: 'x' });
        const padPx = pad ? toPx(side(resolveVars(pad.rule.decls.get(pad.prop), bridged ? appLookup : shellLookup) ?? '', 'x')) : 0;
        // The column's own box-sizing wins; else the app's global reset; else the browser's content-box.
        const own = hit.rule.decls.get('box-sizing') ?? pad?.rule.decls.get('box-sizing');
        const box = (own ?? globalBox(root)) === 'border-box';
        const maxPx = toPx(raw);
        raw = maxPx === null ? null : `${box ? maxPx - 2 * (padPx ?? 0) : maxPx}px`;
      }
      if (raw === null) { set(key, UNRESOLVED, `${describe(hit)}: ${got.why ?? 'a value the survey cannot resolve'}`); return; }
      const value = spec.raw ? asRaw(raw) : sized(raw, spec.at);
      if (value === null) { set(key, UNRESOLVED, `${describe(hit)}: ${raw} is not a length`); return; }
      set(key, value, describe(hit), kitValue, spec.raw ? undefined : realPx(raw));
      return;
    }
    if (SCAFFOLD_ROLES.has(key) && pageCss.length) {
      set(key, UNRESOLVED, `no page title rule (.pageTitle, .pageHeading, h1, .heroTitle, .title) sets ${spec.prop.join(' or ')}${spec.at === 'phone' ? ' outside @media' : ''} in ${pageCss.join(', ')}`);
      return;
    }
    if (kit.why) { set(key, UNRESOLVED, kit.why); return; }
    if (kitValue !== null) { set(key, kitValue, `kit ${spec.kit} (the app sets none)`, undefined, spec.raw ? undefined : realPx(kitRaw)); return; }
    if (key === 'th-case') {
      const head = kitRules.find((r) => /_?tableHead/i.test(r.selector) && r.decls.has('text-transform'));
      // The kit selector is matched, never written: the source names the file and the property.
      if (head) set(key, head.decls.get('text-transform'), `kit ${head.file} table head text-transform (the app sets none)`);
    }
  };
  for (const [key, spec] of Object.entries(PAGE_ROLES)) role(key, spec, pageRules);
  if (chrome.nav === 'top') {
    for (const [key, spec] of Object.entries(SHELL_ROLES)) {
      if (key.endsWith('-phone') && chrome.phone !== 'rows' && key === 'navrow-h-phone') continue;
      role(key, spec, shellRules, false);
    }
    const link = shellRules.find((r) => /\.(link|navLink)\b/.test(r.selector) && r.media === null && !/active|:hover|:focus/.test(r.selector) && r.decls.has('color'));
    const ruleColour = (key, rule) => { const got = resolveIn(rule.decls.get('color'), { colour: true, bridged: false }); set(key, got.value ?? UNRESOLVED, because(`${rule.file} ${rule.selector} color`, got.why)); };
    if (link) ruleColour('toplink', link);
    const active = shellRules.find((r) => /active|aria-current/.test(r.selector) && !/::?(after|before)|:hover|:focus/.test(r.selector) && r.decls.has('color'));
    if (active) ruleColour('toplink-active', active);
  }
  // Per screen: its own heading when it differs from the shared one, its section heading and its bands.
  const measure = (spec, rules, own) => {
    const hit = pickRule(rules, spec);
    if (!hit) return null;
    let raw = resolveVars(hit.rule.decls.get(hit.prop), lookupVia(own));
    if (raw === null) return null;
    if (spec.raw) return { value: toPx(raw) !== null ? `${toPx(raw)}px` : raw, source: describe(hit) };
    const px = toPx(raw);
    if (px === null) return null;
    return { value: sized(raw, spec.at), real: `${Math.round(px)}px`, source: describe(hit) };
  };
  const screenLooks = [];
  for (const s of screens) {
    const rules = s.css.flatMap((f) => cssRules(path.join(root, f), f));
    const entry = { route: s.route, label: s.label };
    const own = bridgeOf(rules);
    const size = measure(PAGE_ROLES.h1, rules, own);
    const weight = measure(PAGE_ROLES['h1-weight'], rules, own);
    const phone = measure(PAGE_ROLES['h1-phone'], rules, own);
    const fitWeight = weight && FITS.weight(weight.value) ? weight.value : null;
    if (size && ((size.real ?? size.value) !== (real.h1 ?? look.h1) || (fitWeight && fitWeight !== look['h1-weight']))) {
      entry.heading = { size: size.value, real: size.real, phone: phone?.value ?? null, weight: fitWeight, source: size.source };
    }
    const section = measure(SECTION_ROLE, rules, own);
    if (section) entry.section = { size: section.value, real: section.real, phone: measure({ ...SECTION_ROLE, at: 'phone' }, rules, own)?.value ?? null, source: section.source };
    const bands = [];
    for (const r of rules) {
      if (r.media !== null || !BAND.test(r.selector) || NOT_BAND.test(r.selector.replace(BAND, '')) || /:hover|:focus/.test(r.selector)) continue;
      const prop = r.decls.has('background-color') ? 'background-color' : r.decls.has('background') ? 'background' : null;
      if (!prop || !r.decls.has('color')) continue;
      const name = firstSelector(r.selector);
      const source = `${r.file} ${name} ${prop} and color`;
      const [bgIn, textIn] = [resolveIn(r.decls.get(prop), { colour: true, bridged: own }), resolveIn(r.decls.get('color'), { colour: true, bridged: own })];
      // A band coloured through the theme or kit while the theme refuses it is kept, unresolved, with the reason.
      if (bgIn.why || textIn.why) { bands.push({ name, bg: bgIn.value ?? UNRESOLVED, text: textIn.value ?? UNRESOLVED, source, bgWhy: bgIn.why, textWhy: textIn.why }); continue; }
      const [bg, text] = [bgIn.value, textIn.value];
      if (!bg || !text || /transparent|none|url\(/i.test(bg) || bg === look.bg) continue;
      if (!FITS.colour(bg) || !FITS.colour(text)) {
        dropped.push({ key: `screenLooks.${s.label}.band`, value: `${bg} / ${text}`.slice(0, 120), source: `${r.file} ${firstSelector(r.selector)}`, why: 'not a colour the drawing can take' });
        continue;
      }
      bands.push({ name, bg, text, source });
    }
    if (bands.length) entry.bands = bands;
    screenLooks.push(entry);
  }
  const banded = screenLooks.find((e) => e.bands);
  if (banded) {
    const [first, second] = banded.bands;
    const band = (b, bgKey, textKey) => {
      set(bgKey, b.bg, because(b.source.replace(/ and color$/, ''), b.bgWhy));
      set(textKey, b.text, because(b.source.replace(/background(-color)? and /, ''), b.textWhy));
    };
    band(first, 'band-bg', 'band-text');
    if (second) band(second, 'band-alt-bg', 'band-alt-text');
    const own = banded.heading;
    if (own) {
      set('band-title', own.size, `${own.source} (the ${banded.label} screen's own heading)`, undefined, own.real);
      if (own.phone) set('band-title-phone', own.phone, `${own.source.replace(/ \(from \d+ px\)/, '')} (phone)`);
      if (own.weight) set('band-title-weight', own.weight, own.source.replace(/font-size$/, 'font-weight'));
    }
  }
  const sectioned = screenLooks.find((e) => e.section);
  if (sectioned) {
    set('section', sectioned.section.size, sectioned.section.source, undefined, sectioned.section.real);
    if (sectioned.section.phone) set('section-phone', sectioned.section.phone, `${sectioned.section.source.replace(/ \(from \d+ px\)/, '')} (phone)`);
  }
  // An inlined SVG mark draws in currentColor: the colour the shell gives the mark, else the accent.
  if (brand.kind === 'svg') {
    // The mark's own rule in the shell's CSS, else the colour the menu's own CSS gives the logo, the header it sits in or
    // the menu panel it inherits from (the stock shell's .sidebar).
    const plain = (r) => r.media === null && !/:hover|:focus|\[|::?(after|before)/.test(r.selector) && r.decls.has('color');
    const markRule = shellRules.find((r) => /\.(mark|logo)(?![\w-])/.test(r.selector) && r.media === null && !/:hover|:focus/.test(r.selector) && r.decls.has('color'))
      ?? [/\.(mark|logo)(?![\w-])/, /\.(brand|header|headerRow)(?![\w-])/, /\.(sidebar|menu|nav)(?![\w-])/].map((p) => menuRules.find((r) => plain(r) && p.test(r.selector))).find(Boolean);
    const got = markRule ? resolveIn(markRule.decls.get('color'), { colour: true }) : { value: null, why: null };
    if (markRule) set('mark-color', got.value ?? UNRESOLVED, because(`${markRule.file} ${markRule.selector} color`, got.value ? null : got.why ?? 'a value the survey cannot resolve'));
    else set('mark-color', look.accent, 'the accent (the shell gives the mark no colour of its own)');
  }
  return {
    look, sources, real, disagree, unresolved, dropped, chrome, shellCss, pageCss, brand, screenLooks,
    lookSources: {
      theme: theme ? theme.file : UNRESOLVED,
      themeId: theme ? theme.id : UNRESOLVED,
      appearance,
      kitCss: kitDir ? rel(root, path.join(kitDir, 'theme.css')) : UNRESOLVED,
    },
  };
}

/**
 * The address each screen's links carry as the app renders them: the shell's
 * menu builds its links from a template around the route (`/?screen=${route}`)
 * in an href or to prop or key (href= or href:) or a navigation call (LINK_BUILT), or as
 * what a small helper returns whose one parameter is the route and whose name
 * says it makes an address (LINK_HELPER: hrefFor, linkTo, pathOf); other templates
 * are not links, and two that disagree leave every link unresolved,
 * and a screen may carry literal links (an href or a *HREF constant). When no
 * template is read but the layout builds an href or to prop from code, or an
 * object key href: or to: from a call or a template with an expression
 * (LINK_UNREAD), the link form is not detected and every link is unresolved:
 * the person checks the menu code by hand. The same holds when a template is
 * read but the layout also builds an href or to from a call to a function that
 * is not a helper a template was read from (LINK_CALL), or from any other
 * expression (LINK_EXPR: item.href in a prop or an href: or to: key, a template not read as the link form)
 * that is not a const a read template was assigned to in that file: the readable
 * template does not stand for that link. A layout that builds no link from code
 * gets the address the shell's router writes for a mounted screen,
 * /?screen=<route without the leading slash>. Each
 * screen gets its link and where it was read; mismatch says the registered
 * route is not what a shared link carries.
 */
// The white space around an optional { is one run or two split by the {, never two runs side by side: two adjacent
// \s* backtrack quadratically over a long run.
const LINK_BUILT = /(?:\b(?:href|to)\s*[=:](?:\s*\{)?|\b(?:navigate|push|assign|open|redirect)\(|\blocation(?:\.href)?\s*=)\s*$/;
const LINK_HELPER = /(?:\b(?:const|let|var)\s+(\w*(?:href|link|url|path)\w*)\s*=\s*\(\s*route\b[^()]*\)\s*(?::[^=;{}()]*)?=>|\bfunction\s+(\w*(?:href|link|url|path)\w*)\s*\(\s*route\b[^()]*\)[^{}]*\{\s*return)\s*\(?\s*(?:route\b[^?;]{0,40}\?\s*)?$/i;
const LINK_UNREAD = /\b(?:href|to)\s*=\s*\{(?!\s*['"])|\b(?:href|to)\s*:\s*(?:[A-Za-z_$][\w$.]*\s*\(|`[^`$]{0,200}\$\{)/;
const LINK_CALL = /\b(?:href|to)\s*[=:]\s*(?:\{\s*)?([A-Za-z_$][\w$.]*)\s*\(/g;
const LINK_EXPR = /\b(?:href|to)\s*=\s*\{(?!\s*['"])\s*|\b(?:href|to)\s*:\s*(?=[A-Za-z_$]|`[^`$]{0,200}\$\{)/g;
// A type annotation (href: string) in the key form is not a link.
const TYPE_WORD = /^(?:string|number|boolean|any|unknown|undefined|null|void|never|object)\b/;
// Nor is a member of a type declaration (type Name = { href: Address }, interface Name { to: To }). A declaration starts
// a line, so the words in JSX text, a // comment or a string do not open one.
const TYPE_DECL = /^[ \t]*(?:export\s+)?(?:declare\s+)?(?:type\s+[A-Za-z_$][\w$]*\s*(?:<[^<>=;]{0,200}>\s*)?=(?![=>])|interface\s+[A-Za-z_$][\w$]*[^{};=]{0,400}\{)/gm;

/**
 * The spans of a file's type declarations, in order: an interface up to its closing brace, a type alias up to a ; or a
 * line break outside brackets (a line that goes on with | or &, or follows a = | & < , or =>, is still the alias). One pass:
 * a declaration inside a span already read is skipped. Strings and // comments are skipped; block comments are gone.
 * A quote left open at its line end or a bare = (not => == != <= >=) is not a type: the declaration was text in a
 * string or is broken, so it gives no span, and no declaration up to that point opens one (each character is read once).
 */
function typeSpans(text) {
  const spans = [];
  let end = 0;
  for (const d of text.matchAll(TYPE_DECL)) {
    if (d.index < end) continue;
    const iface = d[0].endsWith('{');
    let i = d.index + d[0].length - (iface ? 1 : 0);
    let depth = 0;
    let last = '=';
    let drop = false;
    for (; i < text.length; i += 1) {
      const c = text[i];
      if (c === '"' || c === "'" || c === '`') {
        for (i += 1; i < text.length && text[i] !== c && text[i] !== '\n'; i += 1) if (text[i] === '\\') i += 1;
        if (text[i] !== c) { drop = true; break; }
      } else if (c === '=' && !'=!<>'.includes(text[i - 1]) && text[i + 1] !== '=' && text[i + 1] !== '>') {
        drop = true;
        break;
      } else if (c === '/' && text[i + 1] === '/') {
        while (i + 1 < text.length && text[i + 1] !== '\n') i += 1;
        continue;
      } else if (c === '{' || c === '(' || c === '[') depth += 1;
      else if (c === '}' || c === ')' || c === ']') {
        if (--depth < 0) break;
        if (iface && depth === 0) { i += 1; break; }
      } else if (depth === 0 && c === ';') break;
      else if (depth === 0 && c === '\n' && !/[=|&<,]$|=>$/.test(last)) {
        let j = i;
        while (j < text.length && isWs(text[j])) j += 1;
        if (text[j] !== '|' && text[j] !== '&') break;
        i = j - 1;
        continue;
      }
      if (!isWs(c)) last = last.slice(-1) + c;
    }
    if (!drop) spans.push([d.index, i]);
    end = i;
  }
  return spans;
}

function readLinks(root, screens) {
  const layoutDir = path.join(root, 'src-app/app/layout');
  const files = walk(layoutDir, (f) => /\.(tsx|ts|jsx|js)$/.test(f) && !/\.test\./.test(f));
  // A template counts only where a link is built from it: an href or to prop (or a const of that name), a navigation call, or a link helper.
  const candidates = [];
  const unread = [];
  const calls = [];
  // Link expressions (LINK_EXPR) other than a read template or a call (LINK_CALL, judged below), and the consts a read
  // template was assigned to, keyed by file and name: an expression naming one of them in the same file is that template
  // (a prop of the same name shadowing it there is a limit: the survey does no scope analysis).
  const exprs = [];
  const named = new Set();
  for (const file of files) {
    // Raw text: the template may hold a regular expression with // in it (`.replace(/^\//, '')`).
    const text = withoutBlocks(read(file), '/*', '*/');
    const at = new Set();
    for (const m of text.matchAll(/`([^`$]*)\$\{\s*route((?:\.replace\([^)]*\))?)\s*\}([^`]*)`/g)) {
      // Both tests look at a short window before the template, so the read stays linear in the file's size.
      const before = text.slice(Math.max(0, m.index - 120), m.index);
      const built = LINK_BUILT.test(before.slice(-80));
      const helper = built ? null : LINK_HELPER.exec(before);
      if (!built && !helper) continue;
      at.add(m.index);
      const name = built ? /\b(?:const|let|var)\s+([\w$]+)\s*=\s*$/.exec(before)?.[1] : null;
      if (name) named.add(`${rel(root, file)}\0${name}`);
      candidates.push({ prefix: m[1], strip: /\^\\?\//.test(m[2]), suffix: m[3], file: rel(root, file), template: m[0], helper: helper?.[1] ?? helper?.[2] ?? null });
    }
    if (LINK_UNREAD.test(text)) unread.push(rel(root, file));
    for (const c of text.matchAll(LINK_CALL)) calls.push({ name: c[1], file: rel(root, file) });
    const spans = typeSpans(text);
    let k = 0;
    for (const e of text.matchAll(LINK_EXPR)) {
      while (k < spans.length && spans[k][1] <= e.index) k += 1;
      if (k < spans.length && spans[k][0] <= e.index) continue;
      const start = e.index + e[0].length;
      const rest = text.slice(start, start + 80);
      if (rest.startsWith('`') ? at.has(start) : /^[A-Za-z_$][\w$.]*\s*\(/.test(rest)) continue;
      const key = !e[0].includes('=');
      if (key && TYPE_WORD.test(rest)) continue;
      exprs.push({ name: (key ? /^([A-Za-z_$][\w$]*)\s*[,}]/ : /^([A-Za-z_$][\w$]*)\s*\}/).exec(rest)?.[1] ?? null, file: rel(root, file) });
    }
  }
  const shapes = new Set(candidates.map((c) => JSON.stringify([c.prefix, c.strip, c.suffix])));
  const rule = shapes.size === 1 ? candidates[0] : null;
  const disagree = shapes.size > 1;
  // A link built by a call to anything but a helper a template was read from is a link form the survey does not read.
  const helpers = new Set(candidates.map((c) => c.helper).filter(Boolean));
  // So is a link built from any other expression: a template not read as the link form, or a name no read template was
  // assigned to (item.href).
  const foreign = rule ? [...new Set([...calls.filter((c) => !helpers.has(c.name)), ...exprs.filter((e) => !named.has(`${e.file}\0${e.name}`))].map((c) => c.file))] : [];
  if (foreign.length > 0) unread.splice(0, unread.length, ...foreign);
  const notDetected = !disagree && (rule ? foreign.length > 0 : unread.length > 0);
  const inCode = [];
  const base = path.join(root, 'src-app/mfe_packages');
  for (const pkg of [...new Set(screens.map((x) => x.package))]) {
    for (const file of walk(path.join(base, pkg, 'src'), (f) => /\.(tsx|ts)$/.test(f) && !/\.test\./.test(f))) {
      for (const m of stripComments(read(file)).matchAll(/(?:\b\w{0,60}HREF\w{0,60}\s*=\s*|\bhref=\{?\s*)['"](\/[^'"\s]*)['"]/g)) inCode.push({ href: m[1], file: rel(root, file) });
    }
  }
  const out = screens.map((x) => {
    if (disagree) return { route: x.route, label: x.label, link: UNRESOLVED, source: `the shell builds links from ${candidates.length} templates that disagree: ${candidates.map((c) => `${c.file} ${c.template}`).join('; ')}` };
    if (notDetected) return { route: x.route, label: x.label, link: UNRESOLVED, source: `link form not detected, check the menu code by hand: ${unread.join(', ')} ${unread.length > 1 ? 'build links' : 'builds a link'} from code the survey does not read` };
    // Without a template the menu mounts the screen in code (the stock shell dispatches mount_ext) and the shell's
    // router, from @gears-frontx/routing, writes the mount into the address as ?screen=<route without the slash>.
    const link = rule ? `${rule.prefix}${rule.strip ? x.route.replace(/^\//, '') : x.route}${rule.suffix}` : `/?screen=${x.route.replace(/^\//, '')}`;
    return { route: x.route, label: x.label, link, source: rule ? `${rule.file} ${rule.template}` : 'no link template in src-app/app/layout: the address the shell\'s router writes for a mounted screen, /?screen=<route without the leading slash>' };
  });
  return {
    screens: out,
    inCode,
    mismatch: !disagree && !notDetected && out.some((x) => x.link !== x.route),
    ...(disagree ? { templates: candidates.map((c) => `${c.file} ${c.template}`) } : {}),
    ...(notDetected ? { unread } : {}),
  };
}


function readAppName(root) {
  const index = path.join(root, 'index.html');
  const text = exists(index) ? read(index) : '';
  // The first <title> up to its </title>, found with two scans of the text, so a title holding "<" still names the app.
  // Only A to Z are lowered: that keeps every offset of lower true in text.
  const lower = text.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const open = lower.indexOf('<title>');
  const close = open === -1 ? -1 : lower.indexOf('</title>', open + 7);
  const title = close === -1 ? null : text.slice(open + 7, close);
  return title ? decodeEntities(title).replace(/\s+/g, ' ').trim() || UNRESOLVED : UNRESOLVED;
}

const initialsOf = (name) => (name === UNRESOLVED ? UNRESOLVED : name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''));

/** The drawing kit classes of the app window, its navigation, the phone header and the brand. */
function variantsOf(chrome) {
  const active = chrome.active === UNRESOLVED ? null : `d-active--${chrome.active}`;
  const nav = chrome.nav === 'side' ? ['d-side', active] : ['d-top', chrome.links === 'end' ? 'd-top--end' : null, active];
  const phone = chrome.phone === 'rows' ? ['d-top', 'd-top--rows', active] : ['d-top'];
  return {
    window: chrome.nav === 'side' ? 'd-app' : 'd-app d-app--top',
    nav: nav.filter(Boolean).join(' '),
    phone: phone.filter(Boolean).join(' '),
    brand: chrome.mark === 'initials' ? 'd-brand d-brand--initials' : chrome.mark === 'svg' || chrome.mark === 'raster' ? 'd-brand d-brand--logo' : 'd-brand',
  };
}

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The app's SVG logo defined once per page: one <symbol id="brand-mark"> in a hidden svg; null for any other mark. */
export function brandDefs(brand) {
  if (brand.kind !== 'svg') return null;
  const m = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/.exec(brand.svg);
  if (!m) return null;
  // The symbol takes the logo's drawing attributes; its own id, xmlns and aria-hidden would clash with the symbol's.
  // A match starts only where a white-space run starts, so each run is read a bounded number of times: linear.
  const attrs = m[1].replace(/(?<!\s)\s+(xmlns|aria-hidden|id)="[^"]*"/g, '');
  return `<svg class="brand-defs" aria-hidden="true"><symbol id="brand-mark"${attrs}>${m[2]}</symbol></svg>`;
}

/** The mark a drawn brand writes when the logo is defined once: a use of #brand-mark. */
export const BRAND_USE = '<svg aria-hidden="true"><use href="#brand-mark"/></svg>';

/** The brand as the drawing writes it: the variant classes, the mark (the logo defined once, an embedded image, initials or none) and the app name. */
function brandHtml(variants, brand, appName, initials) {
  const name = escapeHtml(appName === UNRESOLVED ? 'App name' : appName);
  if (brand.kind === 'svg') return `<span class="${variants.brand}"><span class="d-logo">${BRAND_USE}</span>${name}</span>`;
  if (brand.kind === 'raster') return `<span class="${variants.brand}"><span class="d-logo"><img src="${brand.src}" alt=""></span>${name}</span>`;
  if (brand.kind === 'initials') return `<span class="${variants.brand}"><span class="d-mark">${escapeHtml(initials ?? '')}</span>${name}</span>`;
  return `<span class="${variants.brand}">${name}</span>`;
}

/** The app-look style block for the proposal page; each value carries its source as a comment. */
function appLookCss(look) {
  const lines = Object.entries(look).map(([key, value]) =>
    value === UNRESOLVED ? `  /* --d-${key}: unresolved, read the file lookFrom names in survey.json */` : `  --d-${key}: ${value};`);
  return `.d-app {\n${lines.join('\n')}\n}`;
}

export function survey(root) {
  skipped = [];
  readRoots = [realpathSync(root)];
  const appName = readAppName(root);
  const { screens, notShown, registry } = readScreens(root);
  const { services, mocks } = readServices(root, new Set(screens.map((s) => s.package)));
  const { look, sources, real, disagree, unresolved, dropped, chrome, shellCss, pageCss, lookSources, brand, screenLooks } = readLook(root, screens, (lookup) => readChrome(root, lookup));
  const plan = frameLookPlan({ look });
  chrome.initials = chrome.mark === 'initials' ? initialsOf(appName) : null;
  const variants = variantsOf(chrome);
  const wasRead = (f) => !skipped.some((s) => s.file === path.join(root, f));
  const result = {
    project: root,
    appName,
    nav: chrome.nav,
    chrome,
    variants,
    brandMark: { kind: brand.kind, file: brand.file ?? null, why: brand.why, ...(brand.svg ? { svg: brand.svg } : {}), ...(brand.src ? { src: brand.src } : {}) },
    brandDefs: brandDefs(brand),
    brandHtml: brandHtml(variants, brand, appName, chrome.initials),
    screens: screens.map((s) => { const out = { ...s }; delete out.css; return out; }),
    links: readLinks(root, screens),
    screenLooks,
    notShown,
    registry,
    services,
    mocks,
    designFiles: readDesignFiles(root),
    // Only the files whose rules were read: a file the survey skipped is listed under skipped instead.
    lookSources: { ...lookSources, pageCss: pageCss.filter(wasRead), shellCss: shellCss.filter(wasRead) },
    scale: { screen: SCREEN_WIDTH, window: WINDOW_WIDTH, rule: SCALE_RULE },
    look,
    lookFrom: sources,
    lookReal: real,
    appOverKit: disagree,
    dropped,
    // The theme mode the captured look was read in, one value, and the groups the look's contrast leaves
    // to the frame's system defaults (frameLookPlan, the list the check reconstructs and holds the record to).
    // The mode is written only when the look holds a value the frame reads (O2): a colorScheme beside no
    // frame key is a record the checker's own shape check refuses, so the survey never writes one.
    ...(FRAME_LOOK_GROUPS.some((g) => g.keys.some((k) => look[k] !== undefined)) ? { colorScheme: lookSources.appearance } : {}),
    frameFallback: plan.fallback.length ? plan.fallback : null,
  };
  result.appLookCss = appLookCss(look);
  result.unresolved = [
    ...unresolved,
    ...['nav', 'active', 'phone', 'links'].filter((k) => chrome[k] === UNRESOLVED).map((k) => `chrome.${k}`),
    ...(appName === UNRESOLVED ? ['appName'] : []),
    ...['theme', 'themeId', 'kitCss'].filter((k) => lookSources[k] === UNRESOLVED).map((k) => `lookSources.${k}`),
    ...result.screens.flatMap((s) => [
      ...(s.label === UNRESOLVED ? [`screens.${s.route}.label`] : []),
      ...(s.source.includes(UNRESOLVED) ? [`screens.${s.route}.source`] : []),
    ]),
    ...(result.links.templates || result.links.unread ? ['links'] : []),
  ];
  // One entry per file, the first reason recorded: the first skip is the one that stopped or limited the reading.
  const firstSkip = new Map();
  for (const s of skipped) if (!firstSkip.has(s.file)) firstSkip.set(s.file, { file: rel(root, s.file), why: s.why });
  result.skipped = [...firstSkip.values()];
  // A file the survey meant to read and could not is a gap the agent fills by hand.
  result.unresolved.push(...result.skipped.map((s) => `skipped ${s.file}`));
  return result;
}

/**
 * Text as the terminal may show it, the one escape of every line the record scripts print: every control character
 * (C0 with tab and line feed, DEL, C1 with U+0085), a bidirectional control, the line and paragraph separators U+2028
 * and U+2029, and U+FEFF are written as a visible escape such as \u001b, so no text of a project, a page, a record or
 * a path can move the cursor, recolour the screen, start a line of its own or reorder how a line looks. Text of more
 * than one line is escaped line by line, where each line break is the script's own.
 */
const HIDDEN = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\ufeff]/gu;
export const visible = (s) => s.replace(HIDDEN, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The survey as a short list for the person at the terminal; every line goes through visible(). */
export function readable(result) {
  const c = result.chrome;
  const navWord = result.nav === 'side' ? 'side menu' : result.nav === 'top' ? 'top header' : result.nav;
  const out = [`App: ${result.appName}, navigation: ${navWord} (${c.sources.nav ?? 'unresolved'})`];
  out.push(`Screens the app shows (${result.screens.length}, in menu order${result.registry ? `, registered in ${result.registry}` : ''}):`);
  for (const s of result.screens) {
    out.push(`  ${s.order ?? '-'}  ${s.label}  ${s.route}  [${s.package}]  ${s.source.join(', ')}`);
    out.push(`      kit: ${s.kitComponents.join(', ') || 'none'}`);
  }
  const L = result.links;
  out.push(`Addresses the app's links carry (${L.screens[0]?.source ?? 'no screens'}):`);
  for (const x of L.screens) out.push(`  ${x.label}  ${x.link}${x.link !== x.route ? `  (registered route ${x.route})` : ''}`);
  for (const x of L.inCode) out.push(`  link in code: ${x.href}  (${x.file})`);
  if (L.mismatch) out.push('  The registered routes and the links disagree: a shared link carries the address above; the addresses table states what it opens.');
  out.push(`Not shown (${result.notShown.length}, never drawn as screens):`);
  for (const s of result.notShown) out.push(`  ${s.label}  ${s.route}  [${s.package}]  ${s.reason}`);
  if (result.nav === 'top') out.push(`Header links: ${c.links === 'end' ? 'at the far end' : c.links === 'after-brand' ? 'right after the brand' : c.links} (${c.sources.links ?? 'unresolved'})`);
  out.push(`Active link: ${c.active} (${c.sources.active ?? 'unresolved'})`);
  out.push(`Phone header: ${c.phone === 'rows' ? 'a second row of links, no menu button' : c.phone === 'menu-button' ? 'a menu button' : c.phone} (${c.sources.phone ?? 'unresolved'})`);
  const markWord = { svg: 'the app\'s logo, inlined', raster: 'the app\'s logo image, embedded', logo: 'the accent square', initials: `initials ${c.initials}` }[c.mark] ?? c.mark;
  out.push(`Brand: ${result.appName}, mark: ${markWord} (${c.sources.mark})`);
  if (result.brandDefs) out.push(`Brand mark, defined once right after <body> (paste as is, ${result.brandDefs.length} characters; take it whole from brandDefs in the JSON): ${result.brandDefs.slice(0, 120)}...`);
  out.push(`Brand markup for every drawn header (paste as is): ${result.brandHtml.length > 400 ? `${result.brandHtml.slice(0, 160)}... (${result.brandHtml.length} characters; take it whole from brandHtml in the JSON)` : result.brandHtml}`);
  out.push(`Drawing kit classes: window "${result.variants.window}", nav "${result.variants.nav}", phone header "${result.variants.phone}", brand "${result.variants.brand}"`);
  out.push(`Services: ${result.services.map((s) => `${s.name} (${s.file})`).join('; ') || 'none'}`);
  out.push(`Mocks: ${result.mocks.join('; ') || 'none'}`);
  out.push(`Design files (read them; their rules bind the drawing): ${result.designFiles.join('; ') || 'none'}`);
  out.push(`Look from: page CSS ${result.lookSources.pageCss.join(', ') || 'none'}; shell CSS ${result.lookSources.shellCss.join(', ') || 'none'}; theme ${result.lookSources.themeId} (${result.lookSources.theme}, ${result.lookSources.appearance}); kit ${result.lookSources.kitCss}`);
  out.push(`Scale: ${result.scale.rule}`);
  out.push('Values (drawn value, real value when scaled, source):');
  for (const [key, value] of Object.entries(result.look)) out.push(`  --d-${key}: ${value}${result.lookReal[key] ? ` (${result.lookReal[key]} in the app)` : ''}  ${result.lookFrom[key]}`);
  const looks = result.screenLooks.filter((e) => e.heading || e.section || e.bands);
  if (looks.length) {
    out.push('What each screen uses beyond the shared values (drawn value, real value, source):');
    for (const e of looks) {
      if (e.heading) out.push(`  ${e.label}: own page heading ${e.heading.size} (${e.heading.real} in the app)${e.heading.phone ? `, ${e.heading.phone} on a phone` : ''}${e.heading.weight ? `, weight ${e.heading.weight}` : ''}  ${e.heading.source}`);
      if (e.section) out.push(`  ${e.label}: section heading ${e.section.size} (${e.section.real} in the app)${e.section.phone ? `, ${e.section.phone} on a phone` : ''}  ${e.section.source}`);
      for (const b of e.bands ?? []) out.push(`  ${e.label}: band ${b.name} background ${b.bg}, text ${b.text}  ${b.source}`);
    }
  }
  if (result.appOverKit.length) {
    out.push('The app sets its own value where the kit says otherwise; the app wins:');
    for (const d of result.appOverKit) out.push(`  --d-${d.key}: app ${d.app}, kit ${d.kit}`);
  }
  for (const d of result.dropped) out.push(`Dropped, not written to the page: ${d.key} "${d.value}" (${d.source}): ${d.why}`);
  for (const s of result.skipped) out.push(`Skipped: ${s.file}, ${s.why}`);
  // The frame-look block is built from these two record keys beside the look (references/drawing-kit.md, "The frame colours").
  out.push(`Frame colours: ${result.colorScheme === undefined ? 'no theme mode captured (the look holds no value the frame reads)' : `captured in the ${result.colorScheme} theme`}; the groups the look's contrast leaves out, the surfaces among them painted with the background and a --surface-edge edge in the look's line colour or the text colour (frameFallback): ${result.frameFallback ? result.frameFallback.map((f) => `${f.group}, ${f.why}`).join('; ') : 'none'}`);
  out.push('App-look CSS for the proposal page:');
  out.push(...result.appLookCss.split('\n'));
  out.push(result.unresolved.length ? `Unresolved: ${result.unresolved.join(', ')}; read the files named above (a skipped one only as references/propose.md step 1 allows) and fill each with a "why" comment` : 'Unresolved: none');
  return out.map(visible).join('\n');
}

function parseArgs(argv) {
  const opts = { project: '.', json: false, out: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--project' || arg === '--out') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${arg} needs a ${arg === '--out' ? 'file' : 'folder'}`);
      opts[arg.slice(2)] = argv[(i += 1)];
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return opts;
}

// The entry states of the page folder above the --out folder in which --out may write: no revision yet, with no record
// or only a mark (the rows of references/record.md, "Entering again", that start r1). Beside them only the unfinished
// highest revision (uncommitted) takes a survey.json; a written revision's survey.json is part of its record.
const OUT_STATES = new Set(['no-record', 'offered', 'declined', 'skipped']);
/**
 * Writes the JSON for --out; returns null, or why it could not. The path is checked by the link rule of every record
 * script (guardPath, link-guard.mjs): a symbolic link at any level of it, the file itself included, is refused and
 * named, so the person gives the real path; the only exception is the working folder and its parents (macOS /tmp and
 * /var). A target that exists and is no regular file (a folder, a FIFO, a socket, a device) is refused too. Missing
 * folders are then made, and the text goes to a new file in the last folder (flag wx) that is renamed onto the target,
 * so nothing is written through a hard link either. The new file takes the permission bits (0o777, never setuid,
 * setgid or sticky) of an existing target file, so a private survey.json stays private; a new target gets the default
 * mode, like any file the person makes. Limit: the check and the write are not atomic, as in guardPath.
 */
function writeOut(given, text) {
  try {
    const { refusal, path: file, stat: target } = guardPath(given, { file: true });
    if (refusal?.why === 'link') return `${refusal.at === file ? 'it is' : 'its path passes through'} a symbolic link (${refusal.spelled}), which --out does not follow; give its real path`;
    if (refusal?.why === 'up') return `its path goes up (..) out of ${refusal.at}, a symbolic link or no folder, which --out does not follow; give its real path`;
    if (refusal) return 'it is not a regular file';
    // The record state decides before anything is written (security audit F3), by entry() of check-proposal.mjs, the
    // function its publish check uses: read with require, as check-proposal.mjs imports this file.
    const revision = path.dirname(file);
    const now = createRequire(import.meta.url)('./check-proposal.mjs').entry(path.dirname(revision));
    if (!OUT_STATES.has(now.state) && !(now.state === 'uncommitted' && now.top === path.basename(revision))) {
      return `the page folder's entry state is ${now.state}${now.state === 'uncommitted' ? `, and ${path.basename(revision)} is not its unfinished highest revision ${now.top}` : ''}; --out writes survey.json only into a page folder with no revision yet or into its unfinished highest revision`;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    const temp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}-${Date.now()}.tmp`);
    // Only the permission bits: no setuid, setgid or sticky bit is ever copied.
    const mode = target ? target.mode & 0o777 : null;
    let made = false;
    try {
      // Over an existing file the new one is private while it is written and takes the target's bits last, so a write
      // that clears a bit on some systems does not decide the mode the file ends with.
      const fd = mode === null ? openSync(temp, 'wx') : openSync(temp, 'wx', 0o600);
      made = true;
      try { writeFileSync(fd, text); if (mode !== null) fchmodSync(fd, mode); } finally { closeSync(fd); }
      renameSync(temp, file);
    } catch (err) {
      // Only a file this call made is removed (not one already at the name); the first error is the one reported.
      if (made) try { unlinkSync(temp); } catch { /* keep the first error */ }
      throw err;
    }
    return null;
  } catch (err) { return err.message.split('\n')[0]; }
}

export function main(argv, { log = console.log, error = console.error } = {}) {
  let opts;
  try { opts = parseArgs(argv); } catch (err) { error(`${visible(err.message)}\n\n${USAGE}`); return 2; }
  if (opts.help) { log(USAGE); return 0; }
  const root = path.resolve(opts.project);
  if (!existsSync(root) || !statSync(root).isDirectory()) { error(`no such folder: ${visible(opts.project)}`); return 2; }
  let result;
  try { result = survey(root); } catch (err) { error(`the survey could not read the project: ${visible(err.message)}`); return 2; }
  // JSON escapes the control characters below 0x20 and its own lines break only between values; visible() escapes the
  // rest of its list line by line, as a JSON escape, so the printed and the saved JSON carry none raw.
  const json = JSON.stringify({ ...result, project: '.' }, null, 2).split('\n').map(visible).join('\n');
  if (opts.out) {
    const problem = writeOut(opts.out, `${json}\n`);
    if (problem) { error(`cannot write ${visible(opts.out)}: ${visible(problem)}`); return 2; }
  }
  if (opts.json) log(json);
  else {
    log(readable(result));
    if (opts.out) log(`Saved the JSON to ${visible(opts.out)}`);
    else log(`\n${json}`);
  }
  return result.unresolved.length ? 1 : 0;
}

const isEntry = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isEntry) process.exitCode = main(process.argv.slice(2));
