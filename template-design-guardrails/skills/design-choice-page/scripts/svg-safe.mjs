/**
 * Safe SVG and text helpers for the choice page: the whitelist of svg
 * elements, attributes and attribute values an inlined mark may carry, the
 * caps of an embedded raster logo, and the block stripper the page readers
 * share. Node standard library only; no imports.
 */

/** Whitespace, as CSS and HTML read it. */
const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
/** The value without ASCII white space at either end, trimmed by one pass, never by an anchored pattern over a long run. */
const asciiTrim = (v) => {
  let a = 0;
  let b = v.length;
  while (a < b && isWs(v[a])) a += 1;
  while (b > a && isWs(v[b - 1])) b -= 1;
  return a === 0 && b === v.length ? v : v.slice(a, b);
};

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

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** The basic HTML entities of a text, decoded once: an app name is escaped once on the page, an svg value is judged as read. */
const decodeEntities = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (m, dec, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()];
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
});

/** The most bytes an embedded raster logo may hold as a data URI. */
export const RASTER_CAP = 16 * 1024;
export const SVG_ELEMENTS = new Set(['svg', 'symbol', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'use']);
/** An svg element name as an author writes it (svg names are lowercased when read). */
export const svgName = (name) => ({ lineargradient: 'linearGradient', radialgradient: 'radialGradient', clippath: 'clipPath', foreignobject: 'foreignObject' })[name] ?? name;
export const SVG_ATTRIBUTES = new Set([
  'viewbox', 'xmlns', 'fill', 'fill-rule', 'fill-opacity', 'clip-rule', 'clip-path', 'mask', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform', 'd', 'cx', 'cy', 'r',
  'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'fx', 'fy', 'width', 'height', 'points', 'id', 'offset', 'stop-color', 'stop-opacity',
  'gradientunits', 'gradienttransform', 'clippathunits', 'maskunits', 'preserveaspectratio', 'href', 'aria-hidden',
]);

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

/** The mark a drawn brand writes when the logo is defined once: a use of #brand-mark. */
export const BRAND_USE = '<svg aria-hidden="true"><use href="#brand-mark"/></svg>';
