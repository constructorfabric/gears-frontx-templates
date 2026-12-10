/**
 * The value rules the design skills share: the --d-* look grammar (colours, lengths, font family lists), the
 * frame-look plan, the SVG allow-lists of a brand mark, BRAND_USE and visible(). The file is the same, byte for
 * byte, in every design skill that carries it, and the scripts of the skill import it. It imports nothing, so no
 * script loads another through it in a cycle.
 */


/** The kind of every --d-* value; a value the writer of the look record copies must fit its kind, else it is dropped. */
const COLOUR_KEYS = ['bg', 'surface', 'text', 'muted', 'subtle', 'line', 'accent', 'accent-text', 'ok', 'ok-soft', 'warn', 'warn-soft', 'danger', 'danger-soft', 'info', 'info-soft', 'nav-bg', 'nav-text', 'nav-active', 'nav-active-text', 'tab-active', 'toplink', 'toplink-active', 'band-bg', 'band-text', 'band-alt-bg', 'band-alt-text', 'mark-color'];
const LENGTH_KEYS = ['h1', 'h1-phone', 'h1-track', 'h2', 'lead', 'body', 'small', 'stat', 'radius', 'gutter', 'gutter-phone', 'max', 'top', 'top-phone', 'btn-h', 'btn-radius', 'nav-h', 'nav-pad', 'nav-gap', 'nav-size', 'brand-size', 'mark', 'nav-h-phone', 'navrow-h-phone', 'band-title', 'band-title-phone', 'section', 'section-phone'];
/**
 * The kind of every --d-* value, read by Object.hasOwn so no inherited property names a kind (O3):
 * lookValueFits('constructor', x) reads 'constructor' as a plain name the kit does not define, as the
 * checker's Map held it, never as Object.prototype.constructor. Exported for the checker, which reads
 * the same table instead of keeping one of its own (the one grammar of this file).
 */
const LOOK_KINDS = {};
for (const k of COLOUR_KEYS) LOOK_KINDS[k] = 'colour';
for (const k of LENGTH_KEYS) LOOK_KINDS[k] = 'length';
LOOK_KINDS.font = 'font family list';
LOOK_KINDS['h1-weight'] = 'weight';
LOOK_KINDS['band-title-weight'] = 'weight';
LOOK_KINDS['th-case'] = 'text case';
const COLOUR_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'oklch', 'oklab', 'lab', 'lch', 'color', 'color-mix']);
/**
 * The CSS named colours, with transparent and currentcolor: the only single words a colour may be.
 * The one list of this file: the colour shape a look record is written to, the frame's contrast reading
 * and the checker (which imports the grammar from here, O1) read their names from it.
 */
const NAMED_COLOURS = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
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
 * they name is refused.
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
const COLOUR_HEX_ONLY = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const asciiLower = (v) => v.replace(/[A-Z]/g, (c) => c.toLowerCase());
/**
 * The ASCII white space off both ends, nothing more (F4): JavaScript's trim() would also strip a
 * no-break space, a line or paragraph separator or U+FEFF, and a value with one of those at its end is
 * no colour to a browser, so it must not pass the kind check because trim made it look like one.
 * Trimmed by one pass over a character class, never by an anchored pattern over a long run.
 */
const asciiTrim = (v) => {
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
function readColourCall(v, fn, at, depth) {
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
const isColourNumber = (t) => t.kind === 'num' || (t.kind === 'word' && t.value === 'none');
/** A number token whose unit is an angle: an angle is a hue, nothing else (O4). */
const isAngleToken = (t) => t.kind === 'num' && t.unit !== '' && t.unit !== '%';
/** Where each hue-bearing function keeps its hue: hsl and hsla first, oklch and lch third (CSS Color 4, 7, 9.3, 9.4). */
const HUE_INDEX = { hsl: 0, hsla: 0, oklch: 2, lch: 2 };
/**
 * The modern space form of one argument: three channels, or those with an alpha after a "/" (F3: the
 * alpha may be a number or a percentage whatever the channels are). An angle stands only where the
 * function keeps its hue, and a percentage stands in no hue: a hue is a number or an angle (CSS Color 4,
 * 7, 9.3, 9.4), never a percentage.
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
const colourMixPart = (t) => {
  const head = t[0];
  const colour = head !== undefined && (head.kind === 'hex' || head.kind === 'fn' || (head.kind === 'word' && (head.value === 'none' || NAMED_COLOURS.has(head.value))));
  return colour && (t.length === 1 || (t.length === 2 && t[1].kind === 'num' && t[1].unit === '%'));
};
/**
 * The argument shapes each colour function takes; anything else is no value the drawing can use. The one
 * grammar of this file: whatever writes the look record and the checker both read it from here, so no look
 * record carries a colour the checker refuses, and the two never drift again.
 */
const fitsColourCall = (fn, args) => fitsColourShape(fn, args) && (fn === 'color-mix' || unreadNumber(fn, args) === null);
const fitsColourShape = (fn, args) => {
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
/**
 * The place of a number the resolver reads and finds no number in: an alpha, a hue, or a saturation or
 * lightness of hsl()/hsla() past the largest number that is parsed (1e999, 1e309, or an angle such as
 * 1e308turn whose degrees overflow). frameCallColour reads each of these as no number and the value as no
 * colour, so the grammar refuses it too, and the record, the page and the frame plan give one answer. The
 * other channels stay in: the resolver clamps an infinite rgb() or color(srgb) channel (rgb(1e999 0 0) is
 * red), and an infinite lab or oklab channel reaches the plan's finite check, which records its group in
 * frameFallback. Returns 'alpha', 'hue', 'saturation' or 'lightness', or null when every number is read.
 */
const unreadNumber = (fn, args) => {
  const comma = args.length !== 1;
  const at = fn === 'color' ? 1 : 0;
  const chans = comma ? args.slice(0, 3).map((a) => a[0]) : args[0].slice(at, at + 3);
  const alpha = comma ? args[3]?.[0] : args[0][at + 4];
  if (alpha !== undefined && alpha.kind === 'num' && Number.isNaN(frameAlphaOf(alpha))) return 'alpha';
  const hue = chans[HUE_INDEX[fn]];
  if (hue !== undefined && hue.kind === 'num' && frameHueOf(hue) === null) return 'hue';
  if (fn !== 'hsl' && fn !== 'hsla') return null;
  if (chans[1].kind === 'num' && !Number.isFinite(frameChannel(chans[1], 100))) return 'saturation';
  if (chans[2].kind === 'num' && !Number.isFinite(frameChannel(chans[2], 100))) return 'lightness';
  return null;
};
/** A colour function call of the shapes above, read to its end: the one colour grammar of this file. */
const colourFunction = (v) => {
  const m = /^([a-z-]+)\(/.exec(v);
  if (m === null || !COLOUR_FUNCTIONS.has(m[1])) return false;
  const call = readColourCall(v, m[1], m[0].length, 0);
  return call !== null && call.end === v.length && fitsColourCall(m[1], call.args);
};
/** The longest value each look kind takes, applied before its shape is read. Exported for the checker. */
const LOOK_VALUE_CAPS = { colour: 200, length: 40, 'font family list': 300, weight: 10, 'text case': 12 };
/**
 * The one rule for a font family list (--d-font): names split by commas, each unquoted or in single quotes, of
 * letters, digits, spaces, "-" and "_", and a "." inside quotes only; no empty name and no name of spaces alone.
 * Combining marks are no letters here, so a name that needs one is refused. An unquoted name must start as a CSS
 * identifier does: not with a digit, a hyphen and a digit, or a lone hyphen (a browser drops such a list); quoted, it may.
 */
const fontFamilyList = (v) => v.split(',').every((name) => /^[ \t\n\r\f]*(?:'(?! *')[\p{L}\p{Nd} ._-]+'|(?!-?\p{Nd}|-(?![\p{L}\p{Nd}_-]))[\p{L}\p{Nd}_-]+(?: +[\p{L}\p{Nd}_-]+)*)[ \t\n\r\f]*$/u.test(name));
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
/**
 * Why a value of a colour key fits no colour, when the reason is a number past the range that is parsed
 * (unreadNumber): the words a finding adds after "is not a colour", or null for every other value. Exported
 * for the checker, so the record and the page name the same reason.
 */
const lookValueWhy = (key, value) => {
  if (!Object.hasOwn(LOOK_KINDS, key) || LOOK_KINDS[key] !== 'colour') return null;
  const v = asciiLower(asciiTrim(String(value)));
  if (v.length > LOOK_VALUE_CAPS.colour) return null;
  const m = /^([a-z-]+)\(/.exec(v);
  if (m === null || m[1] === 'color-mix' || !COLOUR_FUNCTIONS.has(m[1])) return null;
  const call = readColourCall(v, m[1], m[0].length, 0);
  const place = call !== null && call.end === v.length && fitsColourShape(m[1], call.args) ? unreadNumber(m[1], call.args) : null;
  return place === null ? null : `its ${place} number is outside the range of numbers that is parsed`;
};
/** Whether a value fits the kind of --d-<key>; a key with no kind fits nothing. */
const lookValueFits = (key, value) => {
  const kind = Object.hasOwn(LOOK_KINDS, key) ? LOOK_KINDS[key] : undefined;
  if (!kind) return false;
  const v = asciiTrim(String(value));
  if (v.length > LOOK_VALUE_CAPS[kind]) return false;
  if (kind === 'length') return fitsLength(key, v);
  return SHAPES[kind](v);
};

// ---- The frame-look block: the frame variables the app's look fills ----
// The plan lives here, beside the look keys and the colour grammar it reads, because the record
// carries what it plans: colorScheme and frameFallback come out of this plan, and the checker
// imports the same code, so what the record carries is what the check reconstructs.

/** The frame colour custom properties the frame-look block may set, and the scheme line beside them.
 * --surface-edge stands with the group variables only while the surfaces fallback stands (frameLookPlan). */
const FRAME_LOOK_VARS = ['--bg', '--raise', '--raise-2', '--surface-edge', '--text', '--muted', '--line', '--ok', '--ok-soft', '--warn', '--warn-soft', '--info', '--info-soft', '--danger', '--danger-soft', '--accent', '--on-accent'];
/**
 * The frame's other colour-bearing variables: the derived aliases the frame's own block defines beside
 * the seventeen above and reads where it paints (the strong line, the links, the note marks and their
 * ground, the window shadow, the dialog backdrop). A style attribute that sets any frame colour is a
 * finding, so the page guard holds this list beside FRAME_LOOK_VARS: the block's own list is what the
 * block may write, never the whole of what the frame paints with.
 */
const FRAME_DERIVED_VARS = ['--line-strong', '--link', '--note', '--note-text', '--window-shadow', '--backdrop'];
/**
 * The frame-look groups: each takes its look keys whole, fills the frame variables beside them, and is
 * taken whole or left whole. `pairs` are the look key combinations the frame really paints against, and
 * are read only when every group they need is included; the note number on its marker is the base pair
 * itself (--note is --text on --bg). A group the look fills only partly is left out whole without a
 * record, except the secondary surfaces beside an included base: the template's default mixes of the
 * base pair are scored in their place. A group whose contrast falls under 4.5:1, or that is left out
 * with a group it is read against, is recorded in the look record's frameFallback.
 */
const FRAME_LOOK_GROUPS = [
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
 * resolver of this file. It reads the value with the one grammar (readColourCall and fitsColourCall), so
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
/**
 * A token of the alpha position as a proportion. An ordinary alpha outside 0..1 is clamped as CSS clamps it (1.5 reads
 * as 1, -2 as 0). A number that does not read as a finite number (1e999, past the range of numbers that is parsed) is
 * refused: NaN, so unreadNumber refuses the whole value, and no clamp is promised for it.
 */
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
    // the browser clamps it, read off headless Chromium (canvas fillStyle, getComputedStyle agreeing):
    // a call whose saturation and lightness are both percentages clamps it at
    // 100% (hsl(15 150% 50%) paints #ff4000, the colour of 100%), while any bare number among the two
    // leaves it as it stands (hsl(15 150 50), hsl(15 150% 50) and hsl(15 150 50%) all paint #ff2000,
    // not the clamped #ff4000). Lightness is clamped to 0..100 in every form.
    const pctForm = chans[1].unit === '%' && chans[2].unit === '%';
    const satRaw = frameChannel(chans[1], 100);
    // The floor stands in every form: a negative saturation paints the grey of saturation 0 wherever a
    // bare number stands among the channels too (canvas probe: hsl(15 -30 50),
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
function frameLookPlan(survey) {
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

/** The largest raster logo, in bytes, that a look record embeds as a data URI. */
const RASTER_CAP = 16 * 1024;
const SVG_ELEMENTS = new Set(['svg', 'symbol', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'use']);
/**
 * An svg element name as an author writes it (svg names are lowercased when read). The table has no prototype, so a
 * name such as constructor is a name it does not hold and comes back as written.
 */
const SVG_NAMES = { __proto__: null, lineargradient: 'linearGradient', radialgradient: 'radialGradient', clippath: 'clipPath', foreignobject: 'foreignObject' };
const svgName = (name) => SVG_NAMES[name] ?? name;
const SVG_ATTRIBUTES = new Set([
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
 * with the name of a custom property and nothing else (var(--brand)), which can load nothing. The table has no
 * prototype: an attribute it does not list, constructor included, may call no function.
 */
const SVG_FUNCTIONS = {
  __proto__: null,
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
 * reference after that (a name this file does not know, or a reference
 * written twice) is refused. A backslash is refused anywhere (a CSS escape
 * could spell any function name), and so is "<", ">", "{" or "}". A "(" may
 * only open a function the attribute takes (SVG_FUNCTIONS): url(#fragment),
 * a color function, a transform with its count of numbers, var(--name). An href is a fragment of the
 * page with no space or control character, which a browser would trim. The
 * fragment of an href or a url(#...) holds no "%", which a browser would
 * percent-decode into another name.
 */
const safeSvgValue = (name, raw) => {
  const value = decodeEntities(raw);
  return !/&[#a-z]/i.test(value)
    && !/[\\<>{}]/.test(value)
    && callsAllowed(name, value)
    && (name !== 'href' || (/^#[^ %]*$/.test(value) && ![...value].some((c) => c.codePointAt(0) < 0x20)));
};

/** The text without every block from `open` to `close`; a block left open runs to the end. One pass, no regular expression. */
function withoutBlocks(text, open, close) {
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

/** The mark a drawn brand writes when the logo is defined once: a use of #brand-mark. */
const BRAND_USE = '<svg aria-hidden="true"><use href="#brand-mark"/></svg>';

/**
 * Text as the terminal may show it, the one escape of every line the record scripts print: every control character
 * (C0 with tab and line feed, DEL, C1 with U+0085), a bidirectional control, the line and paragraph separators U+2028
 * and U+2029, and U+FEFF are written as a visible escape such as \u001b, so no text of a project, a page, a record or
 * a path can move the cursor, recolour the screen, start a line of its own or reorder how a line looks. Text of more
 * than one line is escaped line by line, where each line break is the script's own.
 */
const HIDDEN = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\ufeff]/gu;
const visible = (s) => s.replace(HIDDEN, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export { LOOK_KINDS, asciiTrim, isWs, LOOK_VALUE_CAPS, fontFamilyList,
  SHAPES, lookValueFits, lookValueWhy, FRAME_LOOK_VARS, FRAME_DERIVED_VARS, FRAME_LOOK_GROUPS, frameLookPlan, RASTER_CAP,
  SVG_ELEMENTS, svgName, SVG_ATTRIBUTES, decodeEntities, safeSvgValue, withoutBlocks, BRAND_USE, visible };
