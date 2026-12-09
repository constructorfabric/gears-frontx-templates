#!/usr/bin/env node
/**
 * Check of a proposal page, or of a whole revision folder, of the
 * design-choice-page skill (references/propose.md, step 6). No browser:
 * the page is read as text.
 *
 *   node check-proposal.mjs <proposal.html | revision-dir>
 *
 * Findings, one line each as `file: [kind] message`, every character of the
 * one output escape (visible: a control character, a bidi control, U+2028,
 * U+2029, U+FEFF) printed as \uXXXX:
 * - external: the page is not self-contained or runs code of its own: an
 *   attribute that holds a list of addresses (srcset, imagesrcset, ping,
 *   itemtype, profile, attributionsrc, archive), whatever it holds; an
 *   attribute that moves the base addresses resolve against (xml:base, in
 *   any case and under any prefix), whatever it holds; an
 *   attribute that takes an address (src, href, xlink:href, poster,
 *   data, action, formaction and any other *src or *href) that is not a
 *   #fragment, except a small data: image in an img and an https link in the
 *   top bar's page facts (a link of the one p.topbar-meta closed by its own
 *   </a>); srcdoc; any on* event handler attribute;
 *   javascript: in any attribute; a CSS url() that is not a #fragment or a
 *   data: image, image-set(), image(), cross-fade(), element(),
 *   expression(), src(), @import or @font-face, in any case and through CSS
 *   or HTML escapes, comments included (a comment does not name url() or
 *   @import: the check reads comments as CSS); a control character a browser keeps in an address; an
 *   iframe, object, embed, link, base, frame, applet, portal, SVG animation
 *   or foreignObject; outside a logo and a drawing, an element that embeds
 *   an image or another document (img, a data: image included, picture,
 *   source, video, audio, canvas, object, embed, iframe, svg image or
 *   feImage, a use of another document); math or any MathML element, an svg desc anywhere, and
 *   inside svg any element but the drawing elements of SVG_ELEMENTS (the
 *   drawing elements an inlined logo may use); a meta http-equiv other than the
 *   skeleton's Content-Security-Policy, and, read from the raw text apart
 *   from the tree, any meta tag but the skeleton's three or a second
 *   http-equiv attribute outside comments and the text of style and script blocks; a title outside the head; a template; a comment
 *   holding markup; markup the check cannot read as a browser does (a cut
 *   tag, an unclosed comment, CDATA, a processing instruction, a bogus
 *   declaration, an end tag with attributes, an end tag inside svg that does
 *   not close the element it is in, a tag or attribute name with a
 *   character outside printable ASCII, a second html, head or body, nesting
 *   deeper than 512 elements, markup inside a text block such as style,
 *   textarea or title); a network call in a script: fetch, XMLHttpRequest, WebSocket,
 *   EventSource, sendBeacon, import(). CSS is read where a browser reads
 *   it: style blocks, style attributes and the svg presentation attributes,
 *   these on every element, whatever its namespace;
 * - frame: a raw NUL character (U+0000) anywhere in the page, reported first,
 *   as a browser rewrites it by where it stands; the frame, draw, frame-js or answer-js block is missing or differs from
 *   templates/proposal.html in its attributes (the exact set and values) or its text (the two scripts byte for byte, since the
 *   Content-Security-Policy allows them by their hashes), the
 *   Content-Security-Policy meta is missing, doubled, outside the head,
 *   differs from the skeleton's or comes after anything but the doctype,
 *   html, head, meta tags and the title (where a browser has closed the
 *   head or the policy would come too late), the app-look block holds more than --d-*
 *   declarations on .d-app or a "{", a "[" or a "(" its declaration does not close
 *   (CSS would lose the rest of the rule), a double quote, a backslash or a single quote
 *   outside --d-font, another style or script block is present, or the zoom
 *   dialog (dialog#zoom holding #zoom-body) the frame script enlarges a drawing into is missing;
 * - app-look (when a look file lies beside the page): a --d-* value that
 *   differs from the look file, is missing from the block, is not in
 *   it, or fills a value the survey left unresolved, without a
 *   reason in a comment beside it (a "why:" comment that starts on the same line, three
 *   words or more; comments are read as CSS reads them, across lines, and the last
 *   declaration before "}" needs no ";"); every --d-* declaration of the block,
 *   with no look file beside the page too, must name a property the drawing kit
 *   defines and hold a value that fits the property's kind, and a why comment
 *   waives only the agreement with the look file, never that check;
 * - variants (when a look file lies beside the page): an app window, its
 *   navigation, a phone header or the brand without the drawing kit classes
 *   the look file names (variants), unless the element says why in data-why;
 * - strip: with options, no side-by-side strip (.strip) above the overview
 *   links, or one whose cells (data-strip-of) do not name one full drawing
 *   per option holding a region marked data-strip; a strip with one design;
 * - built: the "Built from what the app already has" section is longer than
 *   one short line (forty words) or holds a list;
 * - sections: a required section (head, asked, how, answer) is missing, the
 *   page has neither an overview nor a map, the sections are out of order, a section has no h2, or the
 *   recommendation section is missing with options or present with one design;
 * - takeaway: a section (all but the head, the glossary and the answer) without a
 *   one-sentence takeaway right under its h2, a takeaway of more than thirty
 *   words (the head's too), or one that only says its heading again; a
 *   sentence breaks at ".", "!" or "?" before more text, whatever starts it
 *   (at a full-width "。", "！" or "？" before more text, a space or none),
 *   never at the period of a common abbreviation (e.g.), and at an ellipsis
 *   only before a capital letter;
 * - ids: an id used twice;
 * - links: an in-page link (href="#...") to an id the page does not have;
 * - wordy: a section with more than 120 words of prose outside its heading,
 *   takeaway, drawings, notes, tables, link cards and the quoted request;
 * - label: a table cell of the mapping, the paths or the addresses longer
 *   than twelve words; an arrow written as text (\u2192, ->, \u21d2, \u2190, or a
 *   character reference a browser shows as one, such as &rarr;) in a
 *   drawing, a note, a map or a table, where the relation belongs in a drawn
 *   mark or a column;
 * - head: no top bar (.topbar) before main, a product mark in the top bar
 *   (a .topbar-logo element, or an svg or img in it), the page title not as
 *   its only h1 or not reading
 *   "Proposal: <title>" (.topbar-title), or no page facts (.topbar-meta);
 *   a document <title> that differs from the h1;
 *   a takeaway that is not one sentence, no ask, no line saying these are
 *   drawings; no lang on <html>, or a lang that is not a language tag (two
 *   or three letters, then optional parts joined by hyphens);
 * - language: the page is written in the person's own language, named by
 *   <html lang>. A lang that is not a language tag is read as English. On a
 *   page in English the labels the agent writes read as
 *   below ("Proposal:", "Best for", "suggested", a chip's state, "Changed
 *   since", "on a phone", the table columns). On a page in another language
 *   the same parts are found by their place and class instead: the title is
 *   a word, a colon (or a full-width colon, with or without a space) and the
 *   title; in a language written without spaces (UNSPACED_LANGS) the word
 *   minimums count the characters of those scripts (CHARS_PER_WORD) and other text
 *   as words between spaces; a disclaimer has text; an option has two
 *   fields; the overview's comparison is a dl with two terms or more; a tag
 *   in a ready answer marks it suggested; a chip has text; the
 *   "Changed since" line names the previous revision; a storyboard's width
 *   heading is there; every column of the mapping, paths and addresses
 *   tables has a heading with text, and today's cells are found by their
 *   class;
 * - views: an option, a screen without options or the one design without a
 *   phone drawing of its own (a .d-app--phone figure) or without a desktop
 *   drawing, a phone drawing after the desktop one or inside a disclosure,
 *   options that differ in which views they show;
 * - options: two or three options, each with Best for and Trade-off; one
 *   design with no option fields; ids unique;
 * - overview: every option (or the one design) has exactly one overview link
 *   that holds its thumbnail and its name, the link's target exists, and the
 *   thumbnail's drawing exists and is a drawing of that option (or of
 *   #design); with options, the overview and the
 *   recommendation each mark exactly one link recommended
 *   (.opt-link.recommended), and every such mark names the same option;
 * - pins: every data-note in a drawing has a note, every note a pin, numbers
 *   unique per drawing and digits only (data-note and data-n in a drawing, a
 *   notes list or a pin reference), every notes list belongs to a drawing;
 * - drawing: a class that is not in templates/draw/draw.css, a style that
 *   sets anything but --cols, --w or --h, a raw colour, an img, svg, canvas,
 *   p, h1-h6 or style element inside a drawing, a text run of more than 16
 *   words;
 * - mark: the app's logo in a .d-logo is the one exception to the img and
 *   svg rule: a use of the logo defined once (<svg><use href="#brand-mark">
 *   with one svg.brand-defs holding symbol#brand-mark of clean elements and
 *   attributes, checked over the whole definition svg, within the 16-<use>
 *   cap), an svg of the look file's clean elements and attributes only
 *   (no script, no reference outside the page), or an img whose src is a
 *   data: image under the look file's size cap; with a look file beside the
 *   page, the same mark the look file gives (brandMark), and when it gives
 *   brandDefs, the logo defined once and never inlined again, with the
 *   definition svg as a whole equal to brandDefs (with no look file beside
 *   the page it holds only symbol#brand-mark); a second symbol#brand-mark
 *   anywhere; anywhere on the page, a <use> that refers to anything but
 *   #brand-mark;
 * - colour: the colour rule where a drawing's own checks do not reach: a
 *   <font> element anywhere; the HTML attributes color, bgcolor, text, link,
 *   vlink, alink, bordercolor and background on any element; an svg paint
 *   attribute (fill, stroke, stop-color, flood-color, lighting-color, color)
 *   outside the logos the checks read that is not none, currentColor, url(#id)
 *   of an element of this page outside those logos, or var() of a frame
 *   colour variable; a style attribute outside a
 *   drawing's canvas that sets anything but --cols, --w or --h, or a raw
 *   colour;
 * - text: a {{placeholder}}, TODO, REPLACE or <what goes here> left in the
 *   visible text or an aria-label (written as a tag, it is an element name
 *   that is not HTML, which a browser shows as nothing), garbled characters (UTF-8 read as another
 *   code page), a note label longer than five words or a note longer than
 *   thirty-six words;
 * - thumbnail: a .mini anywhere that does not point at a full drawing (a
 *   zoom, a missing id, or a drawing inside a disclosure);
 * - map: with more than one screen no map; a map node without its thumbnail
 *   or name, or pointing at no screen, or a thumbnail (data-mini-of) showing
 *   a drawing outside the screen the node links; a screen with no map node, or more
 *   than one; no line saying what the arrows mean;
 * - chips: a state other than accepted, proposed or open; a chip whose text
 *   is not its state; a chip repeating the state its head or section heading
 *   already gives; an open chip that does not link to an open question;
 * - disclosure: a disclosure inside a disclosure, or one whose summary does
 *   not say in three words or more what it hides;
 * - glossary: a term with no entry, an entry no term uses, a term marked
 *   twice in one section, a term marked in the map or the overview (they say
 *   it in plain words), an entry with no meaning, a term used in a section
 *   before the one its entry links to, a term over 60 characters;
 * - tips: an empty data-tip, or a tip inside a takeaway;
 * - paths: a page that changes an existing screen (a mapping section) without
 *   paths, or a new single page (no screens, no mapping) with paths; no
 *   paths table (table.paths-tbl), a task with fewer than two step
 *   cells, a step cell without its number in order, its screen, its pin or
 *   what is used; when the page changes an existing screen (a mapping
 *   section), no Today column, a Today cell without its count of steps
 *   (data-steps), a path longer than today without the "!" mark (.longer)
 *   linked to an open question, or the mark on a path that is not longer; a
 *   "!" mark without an aria-label; a pin reference to a drawing or pin that
 *   does not exist;
 * - addresses: no addresses table, fewer rows than screens, a row without
 *   its screen and address, the column "Today the same link opens" missing
 *   when the page changes an existing screen, base lines (.bases) for a
 *   single base or a base line without its tag and address, no closing note
 *   (p.note) after the table;
 * - data: a screen without its data line (.reads) when the page has a data
 *   section, a data line without a mark;
 * - mapping: the mapping table without the columns Part, Today and Proposed,
 *   a row without its part, today's place and its proposed place, a row
 *   without a change mark (data-change moved, removed, kept, renamed or
 *   added), a
 *   removed part without its reason, no legend naming every mark the table
 *   uses, no disclosure holding a drawing of today's page;
 * - answer: an ask (.ask) that does not link to the answer block (#answer);
 *   no answer block (form#answer-form.answer in #answer); a data-subject
 *   that does not name the top bar's page id and revision, each as a whole
 *   token (account-settings-v2 does not name account-settings, nor r12 r1); its options
 *   (values, names and data-say, which Copy answer writes) differ from the
 *   page's options, or with one design from "Build it as drawn" and "Change
 *   it first" (on a page not in English: a name and a data-say); not exactly one
 *   suggested option, the suggested option not the one checked, or not the
 *   recommended one; an open question missing from the block, or a question
 *   in the block the page has not; a question with fewer than two ready
 *   answers (radios named q<n>), not exactly one suggested answer, or the
 *   suggested answer not the one checked; a ready answer without data-say or
 *   with one shorter than five words; an answer that is a "not decided"
 *   placeholder; an open question without the reason for its suggested
 *   answer (.why); a group without its legend; no "Anything to change?"
 *   textarea in its label, or no answer text, Copy button or state line;
 *   on a page not in English, a data-phrase-* of the form (the words the
 *   scripts write: choose, answer, questions, changes, none, copied, failed,
 *   wide-part) missing, empty or left as the skeleton's English; on any page, a phrase given without a place
 *   the script fills ({subject}, {letter}, {name}, {answer}, {changes});
 * - revision: in a folder check, page facts that do not name the folder's
 *   page id and revision exactly (the data-subject then names the folder's); from r2 on, no "Changed since r<n-1>:" line in the head, or
 *   one without links or with a link to nothing; in r1, such a line; a
 *   revision named r0 or with a leading zero (r007).
 * Optional parts (references/page-parts.md, "Optional parts"):
 * - flow: a flow outside #flow or more than one; a box off the grid
 *   (data-row, data-col, each a plain positive integer) or two on one cell; a step that neither links a
 *   drawing nor is marked outside the app (data-outside), or whose name is no
 *   screen of the map (without a map: not in the caption of the drawing it
 *   links); not exactly one start (data-start) or a start that is
 *   not a step; on a page not in English, a start whose data-start gives
 *   no word to show above it; a box with no way in but the start, or no way out but an end;
 *   an end that leads on, or with data-end other than done or stop; a
 *   decision with fewer than two ways out, or a way out without its label; a
 *   connector naming a box the flow lacks; a box the start never reaches, or
 *   one from which no end is reached; a decision with no refusal or error end
 *   (data-end="stop"); a flow of fewer than three steps and no decision;
 * - storyboard: a storyboard (ol.story) outside a screen, an option or the
 *   design, or inside a disclosure; without data-width phone or desktop and
 *   a heading right before it that names the same width; fewer than three or
 *   more than six frames; a frame without one drawing, or without its caption
 *   numbered in order, or with a caption over sixteen words; with options, a
 *   storyboard in some options but not all that is not in the recommended
 *   option alone or lacks the line saying it is the same in the others
 *   (p.story-same);
 * - stretched (rendered only, checkProposalLayout): a badge or chip wider
 *   than its text by far, stretched across its row;
 * - guarantee: a sentence of a section (but What you asked for, the open
 *   questions, the glossary and the answer, and outside drawings, flows and
 *   notes) that promises never, always, cannot, can only, only once or only
 *   ... can, with no pin reference (a.pinref) to what makes it true and no
 *   link to its open question;
 * - cue: past seven sections after the head or three screens, no position
 *   cue (nav.cue right after the head), or one on a shorter page; a cue entry
 *   to an id that is not a section; a section missing from the cue, or out of
 *   the page's order.
 * For a revision folder also the look file (missing is a finding) and CHOICE.md:
 * required fields, no <placeholder> outside the person's quoted words,
 * Proposal naming proposal.html, the optional parts each said added or not
 * added with a reason, and each matching the page (guarantees: added when a
 * promising sentence links a pin), a known Status, a Revision with no leading
 * zero, Replaces naming the previous revision, the options matching the page,
 * Chosen one of them whenever it is given, and the selection and hand-off fields by one requirement table per
 * record state (awaiting, selected, declined, and replaced after feedback, after
 * a selection or after a refusal; a mix of them is one finding); the revision
 * before it replaced, and a replaced selection or refusal followed by the
 * revision that replaced it (references/record.md, references/revise.md).
 * A record without its page is still checked, with no comparison to the page.
 * For a page folder: its mark (declined.md) while it has
 * no revision folder, else its highest revision, and the row of the entry table
 * of references/record.md, "Entering again", printed as "state: <name>" (the
 * record states are exported as RECORD_STATES).
 * A record file not yet published (.CHOICE.md.tmp, .declined.md.tmp) is checked as the
 * file it will become. Every value a finding echoes is cut short (snippet, clip,
 * listOf), the command prints at most FINDINGS_SHOWN findings in BYTES_SHOWN bytes, and control
 * characters are escaped before they reach the terminal.
 *
 * The look file beside the page (look.json; survey.json only when the folder
 * holds no look.json, for records made before the look file) that is not an
 * object, or whose look,
 * variants, brandDefs or brandMark has the wrong shape, or whose look names a
 * property the drawing kit does not define or holds a value that does not fit
 * the property's kind (a legacy "unresolved" stands until the page fills it),
 * is a record finding and is not used; the rest of the page and CHOICE.md are
 * still checked. A look file, CHOICE.md or, in a revision folder, the page
 * itself that is a symbolic link is a record finding and is not read: the
 * record is the files in the revision folder itself. A symbolic link at any
 * level of the target's path (the target, a temporary file to publish, every
 * folder above them) is refused, never read, except the working folder and its
 * parents (link-guard.mjs; the path is walked as given, ".." included). The
 * check and the mv -f after it are not atomic: a link swapped in between is
 * not caught. Only a path that is not there is missing: a lookup the system
 * refuses (a folder without search permission) names the record damaged,
 * never unfinished.
 * Every pattern applied to the whole page or a whole record runs in time
 * linear in its length (comments are read by scanning, not by a pattern).
 *
 * Exit 0 clean, 1 findings, 2 input error (bad flag, no such file).
 * The CLI runs only when this file is the entry point.
 */
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardPath } from './link-guard.mjs';
import { BRAND_USE, RASTER_CAP, SVG_ATTRIBUTES, SVG_ELEMENTS, safeSvgValue, svgName, withoutBlocks } from './svg-safe.mjs';

const USAGE = `usage: node check-proposal.mjs <proposal.html | revision-dir | page-dir | record file>

  <proposal.html>   A proposal page
  <revision-dir>    The record folder's <page-id>/<revision>/ with proposal.html, look.json (or an older survey.json) and CHOICE.md
  <page-dir>        The record folder's <page-id>/: checks its highest revision and ends with "state: <name>",
                    the row of references/record.md, "Entering again", that applies; a page id with no folder
                    yet is "state: no-record", and a folder with neither a revision nor declined.md is no page-dir
  <record file>     <revision-dir>/.CHOICE.md.tmp, a record not yet published: checks the folder with it as CHOICE.md;
                    <page-dir>/declined.md or <page-dir>/.declined.md.tmp: checks the refusal before any revision
  --frame-look <revision-dir>
                    Print only the frame-look block the revision folder's look.json (or an older survey.json)
                    generates, with its real newlines, to copy into the page as it stands; exit 2 when the look
                    record is missing or invalid
  --help            Print this message

A symbolic link at any level of the path given is refused, except the working folder and its parents: give the real
path of a page outside the working folder reached through a system link (macOS /tmp, /var).

Exit 0 clean, 1 findings, 2 input error.`;

const here = path.dirname(fileURLToPath(import.meta.url));
// A frame-look finding never prints the block: every printed finding escapes its control characters, newlines too, so
// no page text can print a line of its own. The block is printed alone by the flag below, from the record only.
const PRINT_BLOCK = 'print the block the record generates with node "$S/scripts/check-proposal.mjs" --frame-look "$R/<page-id>/<revision>" and copy its output into the page as it stands';
const TEMPLATE = path.join(here, '../templates/proposal.html');
const DRAW_CSS = path.join(here, '../templates/draw/draw.css');

const SECTION_ORDER = ['head', 'asked', 'problem', 'map', 'flow', 'overview', 'place', 'how', 'mapping', 'paths', 'addresses', 'built', 'data', 'states', 'recommendation', 'questions', 'glossary', 'answer'];
const REQUIRED_SECTIONS = ['head', 'asked', 'how', 'answer'];
const STATES = ['accepted', 'proposed', 'open'];
const CHANGES = ['moved', 'removed', 'kept', 'renamed', 'added'];
const TAKEAWAY_MAX = 30;
const SECTION_MAX = 120;
const LABEL_MAX = 12;
/** The longest glossary term, in characters (references/page-parts.md, Glossary). */
const GLOSSARY_TERM_MAX = 60;
const ARROW = /\u2192|->|\u21d2|\u2190/;
/** The named references a browser shows as one of the ARROW characters. */
const ARROW_REFS = { rarr: '\u2192', rightarrow: '\u2192', RightArrow: '\u2192', srarr: '\u2192', ShortRightArrow: '\u2192', larr: '\u2190', leftarrow: '\u2190', LeftArrow: '\u2190', slarr: '\u2190', ShortLeftArrow: '\u2190', rArr: '\u21d2', Rightarrow: '\u21d2', DoubleRightArrow: '\u21d2', Implies: '\u21d2' };
// UTF-8 read as Windows-1252: a lead letter followed by a continuation-byte character, or the replacement character.
const GARBLED = /[\u00c3\u00c2\u00e2][\u0080-\u00bf\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013-\u203a\u20ac\u2122]|\ufffd/;
const UNFILLED = /&lt;[a-zA-Z][a-zA-Z0-9 ,.'-]{0,60}&gt;|\bREPLACE\b|\bTODO\b/;
/**
 * An address written with a named part, `/tasks/<id>`, `/docs/<doc>;tab=open` or `/list/<page>;q=<term>`: the form
 * the app's links take (references/page-parts.md, the addresses), not a placeholder left. It starts with "/" at the
 * start of a word, every named part is one word in angle brackets, and it holds no space. After a named part comes a
 * separator ("/", "?", "=", ...) or the end of the address, never a letter, a digit or another bracket. After a ";"
 * comes only a name=value part (`;tab=open`, `;q=limits`), so text after a ";" that is no such part
 * (`<route>;TODO`) is not taken in. The address ends at a boundary (a space, the end of the text, or closing
 * punctuation), so text glued to it (`<route>TODO`, `<route><REPLACE>`) is not taken in either. A match starts only
 * where a word starts and no address part holds a space, so no two tries cover the same text and the scan stays
 * linear; a match with no named part is no address form and stays text. `lt` and `gt` are the brackets as the text
 * writes them.
 */
const addressForm = (lt, gt) => {
  const part = `${lt}[a-zA-Z][\\w-]{0,30}${gt}`;
  const chunk = `[\\w\\-./?=#%]*(?:${part}(?:[\\-./?=#%][\\w\\-./?=#%]*${part})*(?:[\\-./?=#%][\\w\\-./?=#%]*)?)?`;
  return {
    address: new RegExp(`(?<=^|[\\s("'\`])/${chunk}(?:;[a-zA-Z][\\w-]*=${chunk})*(?=$|[\\s.,;:)'"\`\\u2019\\u201d])`, 'g'),
    part: new RegExp(part),
  };
};
const ADDRESS_FORM_HTML = addressForm('&lt;', '&gt;');
const ADDRESS_FORM_TEXT = addressForm('<', '>');
/**
 * The text with each address written with a named part (addressForm) replaced by a space. A ";" part whose name or
 * value holds a TODO or REPLACE marker is no address part: the address ends before it and the rest stays text.
 */
const dropAddresses = (text, form) => text.replace(form.address, (m) => {
  const marker = m.search(/;[^;]*\b(?:TODO|REPLACE)\b/);
  const head = marker < 0 ? m : m.slice(0, marker);
  return (form.part.test(head) ? ' ' : head) + m.slice(head.length);
});
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'are', 'it', 'its', 'with', 'each', 'every', 'this', 'that', 'what', 'where', 'how', 'goes', 'go']);
const ALLOWED_STYLE_PROPS = new Set(['--cols', '--w', '--h']);
const FORBIDDEN_IN_DRAWING = new Set(['img', 'svg', 'canvas', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'style', 'script', 'iframe']);
/** The HTML element names a browser knows; any other name in the page is markup a browser shows as nothing. */
const HTML_ELEMENTS = new Set('html head body title meta link style script noscript base main header footer nav section article aside h1 h2 h3 h4 h5 h6 hgroup address search p hr pre blockquote ol ul li dl dt dd figure figcaption div a em strong small s cite q dfn abbr ruby rt rp data time code var samp kbd sub sup i b u mark bdi bdo span br wbr ins del picture source img iframe embed object param video audio track map area table caption colgroup col tbody thead tfoot tr td th form label input button select datalist optgroup option textarea output progress meter fieldset legend details summary dialog menu slot template canvas center font big strike tt nobr listing xmp plaintext noembed noframes frame frameset applet marquee portal dir'.split(' '));
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix)\(|\b(?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink)\b/i;
/** The old HTML attributes that paint a colour or a background of their own, on any element (checkColours). */
const HTML_COLOUR_ATTRS = ['color', 'bgcolor', 'text', 'link', 'vlink', 'alink', 'bordercolor', 'background'];
/** The svg attributes that paint; outside a logo each takes only what paintFits allows (checkColours). */
const SVG_PAINT_ATTRS = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color'];
const PAINT_URL = /^url\(\s*(["']?)#([^\s"'()\\%]+)\1\s*\)$/i;
const PAINT_VAR = /^var\(\s*(--[\w-]+)\s*\)$/;
const words =(text) => text.trim().split(/\s+/).filter(Boolean).length;
/**
 * Languages written without spaces between words (Japanese, Chinese with Cantonese and Mandarin by their own tags,
 * Thai, Lao, Khmer, Burmese), by the primary
 * subtag of <html lang>: a count of words between spaces says nothing there, so a word minimum counts characters.
 */
const UNSPACED_LANGS = new Set(['ja', 'zh', 'yue', 'cmn', 'th', 'lo', 'km', 'my']);
/**
 * Letters and digits that count as one word in such a language, for the word minimums only. One English word is
 * about 1.5 Chinese characters, 2 to 3 Japanese ones and more in Thai; the lowest ratio is taken, so a minimum
 * never asks more of such a text than of the same text in English, and an answer of one or two characters still
 * falls short. The maximums keep counting words between spaces, and bind little in such a language.
 */
const CHARS_PER_WORD = 1.5;
/** The primary subtag of <html lang>, lower case ("" with none). */
const primaryLang = (root) => (langOf(root) ?? '').toLowerCase().split('-')[0];
const unspaced = (root) => UNSPACED_LANGS.has(primaryLang(root));
/** Languages whose sentences take no end mark (Thai, Lao): a takeaway in them ends where its text does. */
const NO_END_LANGS = new Set(['th', 'lo']);
/**
 * The letters and digits of the scripts written without spaces (Han, Hiragana, Katakana and its long vowel mark, Thai,
 * Lao, Khmer, Myanmar); their combining marks (vowel signs, tone marks) are no characters of their own.
 */
const UNSPACED_CHARS = /[[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}ーｰ]&&[\p{L}\p{N}]]/gv;
/**
 * The words of a text for a minimum: words between spaces; in a language without spaces, the characters of the
 * unspaced scripts over CHARS_PER_WORD plus the words between spaces of the rest (a run with a letter or a digit), so
 * English text on such a page counts as it does on an English page.
 */
const wordsFor = (text, spaceless) => {
  if (!spaceless) return words(text);
  const chars = text.match(UNSPACED_CHARS)?.length ?? 0;
  const rest = text.replace(UNSPACED_CHARS, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return chars / CHARS_PER_WORD + rest;
};
/** A language tag: two or three letters, then optional parts of letters or digits joined by hyphens (en, de, pt-BR). */
const LANG_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/i;
const langOf = (root) => find(root, (n) => n.tag === 'html')[0]?.attrs.lang?.trim();
/** The page is in English when <html lang> says so, names no language or is no language tag; then the check reads its English labels. */
const inEnglish = (root) => {
  const lang = langOf(root);
  return !lang || !LANG_TAG.test(lang) || /^en(?:-|$)/i.test(lang);
};
/** On a page not in English: every column of a table has a heading with text (th in thead), counted against its widest body row. */
const headsEveryColumn = (table) => {
  const span = (n) => Math.max(1, Number.parseInt(n.attrs.colspan ?? '1', 10) || 1);
  const heads = find(table, (n) => n.tag === 'th' && inside(n, (a) => a.tag === 'thead'));
  const columns = Math.max(0, ...find(table, (n) => n.tag === 'tr' && inside(n, (a) => a.tag === 'tbody'))
    .map((tr) => tr.children.filter((c) => typeof c !== 'string' && (c.tag === 'th' || c.tag === 'td')).reduce((sum, c) => sum + span(c), 0)));
  return heads.every((n) => norm(textOf(n))) && heads.reduce((sum, n) => sum + span(n), 0) >= columns;
};
/**
 * The revision the top bar's page facts give: the second code (r<n>), else the words "revision r<n>".
 * The digits come back as text: the caller refuses r0 and a leading zero (r007) before it reads them as a
 * BigInt, never a Number: a Number rounds a suffix past 2**53 - 1, and r10000000000000000 would read as one
 * revision with r9999999999999999 beside it.
 */
const revisionOf = (meta) => {
  if (!meta) return null;
  const code = find(meta, (n) => n.tag === 'code').map((n) => norm(textOf(n)))[1];
  const m = /^r(\d+)$/.exec(code ?? '') ?? /revision\s+r(\d+)/i.exec(textOf(meta));
  return m ? m[1] : null;
};

// The tokenizer below follows the HTML standard's tokenizer, and the parts of its tree builder that
// decide how the text after a tag is read: tag and attribute grammar, comments, raw text and RCDATA
// blocks, and foreign content (svg, math) with its integration points and the tags that leave it.
// Where the tree builder does something the check does not model and a page could use it to make
// the browser read markup differently, the parser reports the place instead (root.unread).
//
// svg and math: a proposal page has no math, and an svg holds only drawing elements (SVG_ELEMENTS,
// the list the survey's logo cleaner keeps), each closed by its own end tag or by />. Everything else met
// inside svg or math is a finding, and so is any MathML element or svg integration point anywhere.
// So no page that passes has an integration point, and no HTML sits inside svg: the question where a
// browser reads svg content as HTML again, which four review rounds found new answers to, does not
// arise. The verdict does not depend on the namespace either: presentation attributes are read as
// CSS on every element (PRESENTATION), and addresses, handlers, title and style or script blocks
// are checked by name on every element.
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
/** A browser lowercases only the ASCII letters of a name: the Kelvin sign stays as it is. */
const lowerAscii = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
/** A tag or attribute name with a character outside printable ASCII: no honest page needs one. */
const ODD_NAME = /[^\x21-\x7e]/;
/** Elements whose content a browser reads as text up to their own end tag (outside svg and math). */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
const FOREIGN = new Set(['svg', 'math']);
/** MathML elements and svg integration points: a finding wherever they stand, whatever namespace a reader gives them. */
const NO_SUCH_ELEMENT = new Set(['math', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mglyph', 'malignmark', 'annotation', 'annotation-xml', 'semantics', 'mrow', 'mfrac', 'msqrt', 'mroot', 'mstyle', 'merror', 'mpadded', 'mphantom', 'mfenced', 'menclose', 'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mmultiscripts', 'mprescripts', 'mtable', 'mtr', 'mtd', 'mlabeledtr', 'maligngroup', 'mspace', 'maction', 'mstack', 'mlongdiv', 'msgroup', 'msrow', 'mscarries', 'mscarry', 'msline', 'foreignobject', 'desc']);
/** Start tags that end svg or math content in a browser (font only with color, face or size; the check leaves at any font, which is a finding inside svg either way). */
const BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre', 'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var', 'font']);
const SVG_ONLY = `an svg on a proposal page holds only drawing elements (${[...SVG_ELEMENTS].map(svgName).join(', ')}), each closed by its own end tag or by />; name an icon with aria-label on the svg, not a title inside it, and put text, links and formulas in HTML outside it`;
/** Elements nested deeper than this are a finding; the parser then stops going down, so every walk of the tree stays shallow. */
const MAX_DEPTH = 512;
/** Start tags that keep a browser in the document head; the Content-Security-Policy meta counts only after these. */
const HEAD_PRELUDE = new Set(['html', 'head', 'meta', 'title']);
const END_TAG = /<\/([a-zA-Z][^\t\n\f\r /><]*)[\t\n\f\r ]*>/y;
const DOCTYPE = /<!doctype[\t\n\f\r ]+html[\t\n\f\r ]*>/iy;
// Every page or record value a finding echoes in quotes goes through snippet: 40 characters at most, JSON-quoted, so a finding
// stays one short line whatever the page holds.
const snippet = (html, at = 0) => JSON.stringify(String(html).slice(at, at + 40));
// A page or record value a finding echoes unquoted (an element id after "#", a tag or attribute name, a question
// number, a folder name): 40 characters at most, then "...", so `#id` stays readable and a line stays short.
const clip = (value) => { const s = String(value); return s.length > 40 ? `${s.slice(0, 40)}...` : s; };
/** A look kind as a finding names it; a font family list carries the quote advice (a browser drops an invalid list). */
const kindText = (kind) => (kind === 'font family list' ? `${kind} (a name that starts with a digit or a hyphen goes in single quotes: '2Font')` : kind);
/** An argument echoed in an input error: its first and last 20 characters, so a long path still shows its page id. */
const clipEnds = (value) => { const s = String(value); return s.length > 40 ? `${s.slice(0, 20)}...${s.slice(-20)}` : s; };
/** The most entries a finding lists from a page: each entry is cut already, and the list is cut too. */
const LISTED = 10;
// A list of page values a finding echoes, joined by ", ": its first LISTED entries, then how many more there are.
const listOf = (xs) => (xs.length > LISTED ? `${xs.slice(0, LISTED).join(', ')}, and ${xs.length - LISTED} more` : xs.join(', '));

/** The comment that opens at html[lt] ("<!--"), read as a browser reads it: { end, text, closed }; an unclosed one runs to the end of the page. */
function readComment(html, lt) {
  if (html.startsWith('>', lt + 4)) return { end: lt + 5, text: '', closed: true }; // <!-->
  if (html.startsWith('->', lt + 4)) return { end: lt + 6, text: '', closed: true }; // <!--->
  const close = /--!?>/g;
  close.lastIndex = lt + 4;
  const m = close.exec(html);
  return m ? { end: m.index + m[0].length, text: html.slice(lt + 4, m.index), closed: true } : { end: html.length, text: html.slice(lt + 4), closed: false };
}

/**
 * The page without its comments and without the text of its style and script blocks: what a raw-text count of
 * attributes may look at. The places are the ones the tree parser read (parseHtml's skips, in page order), so an
 * opener inside an attribute value or another text block hides nothing, and a block ends where a browser ends it.
 */
function withoutCommentsAndBlocks(html, skips) {
  let out = '';
  let i = 0;
  for (const [start, end] of skips) { out += html.slice(i, start); i = end; }
  return out + html.slice(i);
}

/** One start tag from html[at] (the letter after "<"), read as a browser reads it; null when the page ends inside it. */
function readStartTag(html, at) {
  const n = html.length;
  let j = at;
  while (j < n && !isSpace(html[j]) && html[j] !== '/' && html[j] !== '>') j++;
  const tag = lowerAscii(html.slice(at, j));
  const list = [];
  let slash = false;
  let odd = ODD_NAME.test(tag) ? tag : null;
  for (;;) {
    while (j < n && (isSpace(html[j]) || html[j] === '/')) slash = html[j++] === '/';
    if (j >= n) return null;
    if (html[j] === '>') return { tag, list, selfClose: slash, end: j + 1, odd };
    slash = false;
    let k = j + 1; // a first "=" belongs to the name
    while (k < n && !isSpace(html[k]) && html[k] !== '/' && html[k] !== '>' && html[k] !== '=') k++;
    const name = lowerAscii(html.slice(j, k));
    if (odd === null && ODD_NAME.test(name)) odd = name;
    j = k;
    while (j < n && isSpace(html[j])) j++;
    let value = '';
    if (html[j] === '=') {
      j++;
      while (j < n && isSpace(html[j])) j++;
      const q = html[j];
      if (q === '"' || q === "'") {
        const e = html.indexOf(q, j + 1);
        if (e === -1) return null;
        value = html.slice(j + 1, e);
        j = e + 1;
      } else {
        k = j;
        while (k < n && !isSpace(html[k]) && html[k] !== '>') k++;
        value = html.slice(j, k);
        j = k;
      }
    }
    list.push([name, value.replace(/\0/g, '\ufffd')]); // a NUL in a value is U+FFFD to a browser
  }
}

/**
 * A small tree of the markup: nodes { tag, ns, attrs, list, children, parent, depth }, text as
 * strings; ns is html, svg or math, as a browser gives it. root.unread lists every place where the
 * page holds markup the check cannot read the way a browser does (a cut tag, a bogus comment, an
 * end tag with attributes, an end tag in svg or math that does not close the element it is in, an
 * element svg may not hold, math, a name outside printable ASCII, a second body, nesting past
 * MAX_DEPTH); a text block holding markup carries markupInText; root.comments keeps the text of
 * every comment. The check reports each one, so the parser fails closed.
 * Each node notes prelude: whether only white space, comments, the doctype and the start tags of
 * HEAD_PRELUDE came before it, which is where a browser still reads the document head.
 * Linear in the page's length: every step looks at the current node or pops nodes it pushed,
 * and a count of the open elements by name answers whether an end tag closes anything.
 */
function parseHtml(html) {
  // skips: [start, end) of every comment and of the text of every style and script block, in page order.
  const rootNode = { tag: '#root', ns: 'html', attrs: {}, list: [], children: [], parent: null, depth: 0, unread: [], comments: [], skips: [] };
  const { unread, comments, skips } = rootNode;
  const n = html.length;
  const open = new Map(); // tag -> how many elements of that name are open
  const seen = new Set();
  let node = rootNode;
  let textStart = 0;
  let i = 0;
  let prelude = true;
  let titleEnd = -1; // where the text of the last title block ends
  let tooDeep = false;
  const flush = (end) => {
    if (end <= textStart) return;
    const text = html.slice(textStart, end);
    if (/[^\t\n\f\r ]/.test(text)) prelude = false; // text a browser does not skip ends the head
    node.children.push(text);
  };
  const popTo = (target) => { for (; node !== target; node = node.parent) open.set(node.tag, open.get(node.tag) - 1); };
  const close = (up) => { up.closedOwn = up === node; popTo(up.parent); };
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    const c = html[lt + 1] ?? '';
    i = lt + 1;
    if (html.startsWith('<!--', lt)) {
      flush(lt);
      const { end, text, closed } = readComment(html, lt);
      if (!closed) unread.push(`an unclosed comment hides the rest of the page from ${snippet(html, lt)}`);
      comments.push(text);
      skips.push([lt, end]);
      i = textStart = end;
      continue;
    }
    if (c === '!') {
      DOCTYPE.lastIndex = lt;
      if (DOCTYPE.test(html)) { flush(lt); i = textStart = DOCTYPE.lastIndex; }
      else { unread.push(`markup the check cannot read: ${snippet(html, lt)}`); prelude = false; }
      continue;
    }
    if (c === '?') { unread.push(`markup the check cannot read: ${snippet(html, lt)}`); prelude = false; continue; }
    if (c === '/') {
      END_TAG.lastIndex = lt;
      const m = END_TAG.exec(html);
      if (!m) { unread.push(`markup the check cannot read: ${snippet(html, lt)}`); prelude = false; continue; }
      flush(lt);
      const tag = lowerAscii(m[1]);
      // The end tag of a title read as a text block in the head keeps the head open, as in a browser.
      if (!(tag === 'title' && titleEnd === lt)) prelude = false;
      i = textStart = END_TAG.lastIndex;
      if (ODD_NAME.test(tag)) unread.push(`markup the check cannot read: the end tag name ${snippet(tag)} holds a character outside printable ASCII; write tag names in plain ASCII letters`);
      if (node.ns !== 'html') {
        // Inside svg or math an end tag closes exactly the element it is in, or the page is refused:
        // a browser reads the other end tags by rules (closing outer elements, leaving at </p> and
        // </br>) that a page has no honest use for.
        if (tag !== node.tag) unread.push(`markup the check cannot read: the end tag </${clip(tag)}> inside <${clip(svgName(node.tag))}> does not close it; close <${clip(svgName(node.tag))}> with /> or </${clip(svgName(node.tag))}> before </${clip(tag)}>; ${SVG_ONLY}: ${snippet(html, lt)}`);
        if (tag === 'p' || tag === 'br') {
          while (node.ns !== 'html') popTo(node.parent); // the browser leaves svg or math here
        } else {
          let up = node;
          while (up.ns !== 'html' && up.tag !== tag) up = up.parent;
          if (up.ns !== 'html') { close(up); continue; }
        }
      }
      if (!open.get(tag)) continue; // nothing of that name is open
      let up = node;
      while (up.tag !== tag) up = up.parent;
      close(up);
      continue;
    }
    if (!/[a-zA-Z]/.test(c)) continue;
    const t = readStartTag(html, lt + 1);
    if (!t) { unread.push(`a tag the page never closes hides the rest of the page from ${snippet(html, lt)}`); flush(lt); textStart = n; break; }
    flush(lt);
    i = textStart = t.end;
    if (t.odd !== null) unread.push(`markup the check cannot read: the name ${snippet(t.odd)} holds a character outside printable ASCII; write tag and attribute names in plain ASCII: ${snippet(html, lt)}`);
    if (NO_SUCH_ELEMENT.has(t.tag)) unread.push(`<${svgName(t.tag)}> is not allowed: a proposal page has no math and no svg ${t.tag === 'desc' || t.tag === 'foreignobject' ? 'description or embedded HTML' : 'formula'}; ${SVG_ONLY}`);
    else if (node.ns === 'svg' && !SVG_ELEMENTS.has(t.tag)) unread.push(`<svg> holds <${clip(t.tag)}>; ${SVG_ONLY}: ${snippet(html, lt)}`);
    if (node.ns !== 'html' && BREAKOUT.has(t.tag)) {
      while (node.ns !== 'html') popTo(node.parent); // the browser leaves svg or math here
    }
    const ns = node.ns === 'html' ? (FOREIGN.has(t.tag) ? t.tag : 'html') : node.ns;
    if (ns === 'html' && (t.tag === 'html' || t.tag === 'head' || t.tag === 'body')) {
      if (seen.has(t.tag)) unread.push(`markup the check cannot read: a second <${t.tag}> start tag, which a browser does not open again (it adds the attributes of a second <html> or <body> to the first): ${snippet(html, lt)}`);
      seen.add(t.tag);
    }
    const attrs = {};
    // A browser keeps the first of two equal names. Every check reads a value as the browser and the page script read
    // it, with its character references decoded: id="answer&#45;form" is the id answer-form, and style="--w: 1&#59
    // background: red" sets background. attrs holds the decoded values; list stays raw, for the address scan and the
    // svg value check, which decode once themselves.
    for (const [k, v] of t.list) if (!(k in attrs)) attrs[k] = decodeHtml(v);
    const child = { tag: t.tag, ns, attrs, list: t.list, children: [], parent: node, depth: node.depth + 1, prelude };
    if (!HEAD_PRELUDE.has(t.tag) || ns !== 'html') prelude = false;
    node.children.push(child);
    if (ns === 'html' && RAW_TEXT.has(t.tag)) {
      let end = n;
      if (t.tag !== 'plaintext') {
        const closer = new RegExp(`</${t.tag}[\\t\\n\\f\\r />]`, 'gi'); // a browser ends the block at </STYLE as at </style>
        closer.lastIndex = i;
        end = closer.exec(html)?.index ?? n;
      }
      const body = html.slice(i, end);
      if (t.tag === 'script' || t.tag === 'style') skips.push([i, end]);
      child.children.push(body);
      child.raw = true;
      // Where the element starts (the "<" of its opening tag) and where it ends (the ">" of its closing tag,
      // or the page's end when the block never closes): the placement check reads these (F2), never an indexOf
      // hit of the opening tag, which an attribute value can fake.
      child.rawStart = lt;
      child.rawEnd = end >= n ? n : (() => { const gt = html.indexOf('>', end); return gt === -1 ? n : gt + 1; })();
      const at = body.search(/<[a-zA-Z/!?]/);
      if (at !== -1) child.markupInText = `markup inside the text of a <${t.tag}> block: ${snippet(body, at)}; write no "<" before a letter, "/", "!" or "?" in a style, script, title or other text block, not even in a comment (name a component as Header, not <Header>)`;
      if (t.tag === 'title') titleEnd = end;
      i = textStart = end;
      continue;
    }
    if (ns !== 'html' ? t.selfClose : VOID.has(t.tag)) continue;
    if (child.depth > MAX_DEPTH) {
      if (!tooDeep) unread.push(`markup the check cannot read: elements nested deeper than ${MAX_DEPTH} levels from ${snippet(html, lt)}`);
      tooDeep = true;
      continue;
    }
    node = child;
    open.set(t.tag, (open.get(t.tag) ?? 0) + 1);
  }
  flush(n);
  return rootNode;
}

/** The named character references a browser knows that can change how an address reads; names are case-sensitive. */
const HTML_ENTITIES = { amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'", colon: ':', lpar: '(', rpar: ')', sol: '/', bsol: '\\', Tab: '\t', NewLine: '\n', nbsp: '\u00a0', num: '#', period: '.', comma: ',', semi: ';', equals: '=' };
/** The ones a browser also reads without ";", in an attribute only when no "=", letter or digit follows. */
const LEGACY = new Set(['amp', 'AMP', 'lt', 'LT', 'gt', 'GT', 'quot', 'QUOT', 'nbsp']);
/** An attribute value as the browser reads it: character references decoded where a browser decodes them, and no others. */
const decodeHtml = (s) => s.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]*))(;?)/g, (m, dec, hex, name, semi, at, all) => {
  if (name) {
    if (!Object.hasOwn(HTML_ENTITIES, name)) return m;
    if (semi || (LEGACY.has(name) && !/[=a-zA-Z0-9]/.test(all[at + m.length] ?? ''))) return HTML_ENTITIES[name];
    return m;
  }
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
});
/**
 * A link's href as parseHtml keeps it, decoded once, for comparing a fragment with the ids: href="#answer&#45;form"
 * goes to id="answer&#45;form". The address scan reads node.list, raw. fragment is that without its leading "#".
 */
const hrefOf = (a) => a.attrs.href ?? '';
/** An attribute value as written (the first of equal names), for a finding to quote where the author wrote it; checks read attrs. */
const asWritten = (n, k) => n.list.find(([name]) => name === k)?.[1];
const fragment = (a) => hrefOf(a).replace(/^#/, '');
/**
 * CSS text as the browser reads it: escapes decoded, so \75 rl( is url(. A hex escape ends with one CSS whitespace
 * (space, tab, LF, CR, CRLF or form feed), not a no-break space or another character JavaScript's \s takes.
 */
const decodeCss = (s) => s.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|[\t\n\f\r ])?|\n|(.))/gi, (m, hex, ch) => (hex ? String.fromCodePoint(Math.min(parseInt(hex, 16) || 0xfffd, 0x10ffff)) : ch ?? ''));
/**
 * An address as URL parsing reads it: C0 controls and the ASCII space removed at the ends, tab, LF and CR anywhere,
 * nothing more. JavaScript's trim() and \s would also drop a no-break space, U+2028, U+FEFF or U+3000, which a URL
 * keeps as a path character, so no check of what an address starts with uses them. U+0000 is kept: HTML and CSS turn a
 * raw NUL into U+FFFD before URL parsing, which keeps that as a path character, so an address that holds one fails
 * the checks of what it starts with (checkPage also reports any raw NUL on its own).
 */
const urlStripped = (s) => {
  // Trimmed by two loops: a pattern anchored at the end would start again at every space of a long run.
  let a = 0;
  let b = s.length;
  while (a < b && s.charCodeAt(a) >= 0x01 && s.charCodeAt(a) <= 0x20) a += 1;
  while (b > a && s.charCodeAt(b - 1) >= 0x01 && s.charCodeAt(b - 1) <= 0x20) b -= 1;
  return s.slice(a, b).replace(/[\t\n\r]/g, '');
};
/** The text a scheme check reads: the address as URL parsing reads it, in ASCII lower case. */
const bare = (s) => lowerAscii(urlStripped(s));
/**
 * A control character a browser does not strip from inside an address; no honest address holds one: every C0 control
 * but tab, line feed and carriage return, and DEL (\p{Cc} with those three and the C1 block taken out).
 */
const ADDRESS_CONTROL = /(?![\t\n\r\x80-\x9f])\p{Cc}/u;

const URL_ATTRS = new Set(['srcset', 'poster', 'data', 'action', 'formaction', 'ping', 'background', 'lowsrc', 'dynsrc', 'longdesc', 'cite', 'codebase', 'classid', 'manifest', 'icon', 'archive', 'usemap', 'itemtype']);
/**
 * Attributes a browser or the HTML standard reads as a list of addresses, not one: srcset and imagesrcset (image
 * candidates), ping, itemtype, profile and attributionsrc (space-separated), archive (space- or comma-separated). The
 * check of what an address starts with would read only the first, so each is refused on any element: a proposal page
 * needs none of them (its logo is an img src with a data image).
 */
const MULTI_URL_ATTRS = new Set(['srcset', 'imagesrcset', 'ping', 'itemtype', 'profile', 'attributionsrc', 'archive']);
const takesUrl = (name) => URL_ATTRS.has(name) || /(?:^|:)(?:href|src)$/.test(name);
/**
 * An attribute that moves the base every relative address and fragment of its element and its children resolves
 * against: xml:base (XML Base, which an svg reader may honour), in any case and under any prefix, as a document can
 * bind its own prefix to the XML namespace with xmlns. It is refused on any element whatever it holds; the base
 * element is refused as an element.
 */
const changesBase = (name) => /(?:^|:)base$/.test(name);
const NOT_ALLOWED = new Set(['iframe', 'object', 'embed', 'link', 'base', 'frame', 'frameset', 'applet', 'portal', 'template', 'set', 'animate', 'animatemotion', 'animatetransform', 'discard', 'handler', 'listener']);
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i;
/**
 * The svg presentation attributes (SVG 2 and the older ones a browser still maps to CSS). They are
 * read as CSS on every element, whatever namespace a reader gives it, so the verdict does not
 * depend on where svg content begins and ends; text attributes (alt, title, aria-*, data-*) stay text.
 */
const PRESENTATION = new Set(['alignment-baseline', 'baseline-shift', 'clip', 'clip-path', 'clip-rule', 'color', 'color-interpolation', 'color-interpolation-filters', 'color-profile', 'color-rendering', 'cursor', 'cx', 'cy', 'd', 'direction', 'display', 'dominant-baseline', 'enable-background', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'flood-color', 'flood-opacity', 'font', 'font-family', 'font-size', 'font-size-adjust', 'font-stretch', 'font-style', 'font-variant', 'font-weight', 'glyph-orientation-horizontal', 'glyph-orientation-vertical', 'height', 'image-rendering', 'kerning', 'letter-spacing', 'lighting-color', 'marker', 'marker-end', 'marker-mid', 'marker-start', 'mask', 'mask-type', 'opacity', 'overflow', 'paint-order', 'pointer-events', 'r', 'rx', 'ry', 'shape-rendering', 'stop-color', 'stop-opacity', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'text-anchor', 'text-decoration', 'text-overflow', 'text-rendering', 'transform', 'transform-origin', 'unicode-bidi', 'vector-effect', 'visibility', 'white-space', 'width', 'word-spacing', 'writing-mode', 'x', 'y']);
const readsCss = (name) => name === 'style' || PRESENTATION.has(name);
const CSS_LOADS = [[/(?:^|[^\w-])(src)\(/i, 'src()'], [/(?:^|[^\w-])((?:-webkit-)?image-set)\(/i, 'image-set()'], [/(?:^|[^\w-])(image)\(/i, 'image()'], [/(?:^|[^\w-])(cross-fade)\(/i, 'cross-fade()'], [/(?:^|[^\w-])(element)\(/i, 'element()'], [/(?:^|[^\w-])(expression)\(/i, 'expression()'], [/@import\b/i, '@import'], [/@font-face\b/i, '@font-face']];

/**
 * The page facts of the top bar, where an https link may stand: the one
 * p.topbar-meta, in .topbar-in in .topbar, holding only span, code and a, so
 * that no start tag inside it makes a browser close it early. Null when the
 * page has another shape.
 */
function factsOf(root) {
  const all = find(root, (n) => hasClass(n, 'topbar-meta'));
  const facts = all.length === 1 ? all[0] : null;
  if (!facts || facts.tag !== 'p' || facts.ns !== 'html' || !hasClass(facts.parent, 'topbar-in') || !hasClass(facts.parent.parent ?? { attrs: {} }, 'topbar')) return null;
  return [...walk(facts)].every((n) => ['span', 'code', 'a'].includes(n.tag) && n.ns === 'html') ? facts : null;
}

/**
 * A link a browser keeps where the check sees it: a direct child of a span of
 * the page facts, closed by its own </a>. A link closed any other way stays
 * open to a browser, which copies it into later blocks.
 */
const isFactsLink = (n, facts) => facts !== null && n.tag === 'a' && n.closedOwn && n.parent.tag === 'span' && n.parent.parent === facts;

/**
 * The page fetches nothing and runs only the skeleton's two scripts: every
 * address points into the page (a small data: image in an img, an https link
 * in the top bar's page facts are the exceptions), no event handler, no
 * javascript:, no CSS that loads, no embedding or animation element, no meta
 * but the skeleton's, no title but the document's, no comment holding markup.
 * Linear in the size of the tree.
 */
function checkExternal({ html, template, root, tpl, add }) {
  for (const place of root.unread) add('external', place);
  const tplText = new Set(find(tpl, (n) => n.raw).map(textOf));
  for (const n of find(root, (x) => x.markupInText && !tplText.has(textOf(x)))) add('external', n.markupInText);
  // A comment holding markup: no page needs one, and a browser that reads the place as text shows what follows it.
  const tplComments = new Set(tpl.comments);
  for (const text of root.comments) {
    const at = text.search(/<[a-zA-Z/!]/);
    if (at !== -1 && !tplComments.has(text)) add('external', `a comment holds markup: ${snippet(text, at)}; write the comment without "<" before a letter, "/" or "!", or drop it`);
  }
  // Independent of the tree: the page's meta tags are the skeleton's, as written, and only one http-equiv attribute.
  const metas = (text) => (text.match(/<meta(?=[\t\n\f\r />])[^>]*>?/gi) ?? []).sort();
  if (metas(html).join('\n') !== metas(template).join('\n')) add('external', 'the page has meta tags other than the skeleton\'s; keep only its three, as written');
  // Counted where it can be an attribute: after a space, "/" or a quote, before "=". Prose that names it is not counted.
  const equivs = (text) => (text.match(/[\t\n\f\r /"']http-equiv[\t\n\f\r ]*=/gi) ?? []).length;
  // Comments and the text of style and script blocks are left out: they may name the attribute in words.
  const pageEquivs = equivs(withoutCommentsAndBlocks(html, root.skips));
  if (pageEquivs !== equivs(withoutCommentsAndBlocks(template, tpl.skips))) add('external', `the page has ${pageEquivs} http-equiv attributes; only the skeleton's Content-Security-Policy meta has one`);
  const tplMetas = new Set(find(tpl, (n) => n.tag === 'meta').map((n) => serialize(n)));
  const facts = factsOf(root);
  const css = [];
  for (const n of walk(root)) {
    if (NOT_ALLOWED.has(n.tag)) add('external', `<${n.tag}> is not allowed`);
    if (n.tag === 'meta' && n.attrs['http-equiv'] !== undefined && !tplMetas.has(serialize(n))) add('external', `<meta http-equiv=${snippet(asWritten(n, 'http-equiv'))}> is not allowed; the page keeps only the skeleton's meta`);
    if (n.tag === 'title' && !(n.ns === 'html' && n.parent.tag === 'head')) add('external', 'a <title> outside the document head; the page has one title, in the head');
    if (n.tag === 'style') css.push(textOf(n));
    for (const [name, raw] of n.list) {
      const value = decodeHtml(raw);
      const scheme = bare(value);
      if (readsCss(name)) css.push(value);
      if (takesUrl(name) && ADDRESS_CONTROL.test(value)) add('external', `<${clip(n.tag)} ${clip(name)}> holds a control character, which a browser keeps in the address; write the address without it`);
      if (name.startsWith('on')) add('external', `<${clip(n.tag)} ${clip(name)}> is an event handler; the page runs only its own scripts`);
      else if (/(?:java|vb)script:/.test(scheme)) add('external', `<${clip(n.tag)} ${clip(name)}=${snippet(raw)}> runs code`);
      else if (name === 'srcdoc') add('external', `<${clip(n.tag)} srcdoc> embeds another page`);
      else if (changesBase(name)) add('external', `<${clip(n.tag)} ${clip(name)}> changes the base the page's addresses resolve against, which a proposal page does not need; drop it`);
      else if (MULTI_URL_ATTRS.has(name)) add('external', `<${clip(n.tag)} ${clip(name)}> holds a list of addresses, which a proposal page does not need; drop it (a logo is an img src with a data image)`);
      else if (takesUrl(name) && scheme !== '' && !scheme.startsWith('#')) {
        const address = urlStripped(value);
        const image = n.tag === 'img' && name === 'src' && DATA_IMAGE.test(address);
        const factsLink = name === 'href' && isFactsLink(n, facts) && /^https:\/\/[^\s"'<>\\]+$/i.test(address);
        if (!image && !factsLink) add('external', `<${clip(n.tag)} ${clip(name)}=${snippet(raw)}> points outside the page`);
      }
    }
  }
  // Comments are read as CSS: a comment that names url() or @import is reported, never one that hides a real load. The
  // finding for a url() that only a comment holds says so; the verdict is the same either way.
  for (const raw of css) {
    const text = decodeCss(raw);
    const outside = new Map();
    for (const m of decodeCss(cssWithoutComments(raw)).matchAll(CSS_URL)) outside.set(m[1], (outside.get(m[1]) ?? 0) + 1);
    for (const m of text.matchAll(CSS_URL)) {
      const address = urlStripped(m[1]);
      const left = outside.get(m[1]) ?? 0;
      if (left) outside.set(m[1], left - 1);
      if (!address.startsWith('#') && !DATA_IMAGE.test(address)) add('external', `url(${snippet(m[1])}) points outside the page${left ? '' : ' (comments are read as CSS)'}`);
    }
    for (const [re, name] of CSS_LOADS) if (re.test(text)) add('external', `${name} is not allowed`);
  }
}

/** A url() of CSS: only CSS whitespace may stand between "url(" and the address, which is then read as URL parsing reads it. */
const CSS_URL = /url\([\t\n\f\r ]*['"]?([^'")]*)/gi;
/** An unquoted url() token, from its "u": "/*" inside it is part of the address, not a comment. */
const URL_TOKEN = /url\((?![\t\n\f\r ]*['"])[^)]*\)?/iy;
/**
 * CSS text with each comment replaced by a space, the comments found as a CSS tokenizer finds them: "/*" after a
 * backslash, inside a string or inside an unquoted url() is text, and a comment left open runs to the end. One pass.
 * It decides only the wording of a finding, never whether a url() is reported.
 */
function cssWithoutComments(css) {
  let out = '';
  let from = 0;
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '\\') i += 2;
    else if (c === '"' || c === "'") {
      // A string ends at its quote or at a line break; a backslash escapes the next character, CRLF counted as one.
      for (i += 1; i < css.length && css[i] !== c && !'\n\r\f'.includes(css[i]); i += 1) if (css[i] === '\\') i += css.startsWith('\r\n', i + 1) ? 2 : 1;
      i += 1;
    } else if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      out += `${css.slice(from, i)} `;
      i = from = end === -1 ? css.length : end + 2;
    } else if ((c === 'u' || c === 'U') && !/[\w-]/.test(css[i - 1] ?? '') && (URL_TOKEN.lastIndex = i, URL_TOKEN.test(css))) i = URL_TOKEN.lastIndex;
    else i += 1;
  }
  return out + css.slice(from);
}

/** Every element under node in document order; a loop, not a recursion, so a deep page costs no more per element. */
function* walk(node) {
  const stack = [[node, 0]];
  while (stack.length) {
    const top = stack[stack.length - 1];
    const child = top[0].children[top[1]++];
    if (child === undefined) stack.pop();
    else if (typeof child !== 'string') { yield child; stack.push([child, 0]); }
  }
}
const classes = (node) => (node.attrs.class ?? '').split(/\s+/).filter(Boolean);
const hasClass = (node, name) => classes(node).includes(name);
const textOf = (node) => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const find = (root, pred) => [...walk(root)].filter(pred);
/** Nodes by a key, the first in document order winning as a find(...)[0] would: one lookup instead of a walk per use. */
const firstBy = (nodes, key) => {
  const map = new Map();
  for (const n of nodes) if (!map.has(key(n))) map.set(key(n), n);
  return map;
};
/** The element offset places after (or before) node among its parent's elements; each parent's list is made once. */
const elementLists = new WeakMap();
const elementIndex = new WeakMap();
const sibling = (node, offset) => {
  let list = elementLists.get(node.parent);
  if (!list) {
    list = node.parent.children.filter((c) => typeof c !== 'string');
    elementLists.set(node.parent, list);
    list.forEach((c, i) => elementIndex.set(c, i));
  }
  return list[elementIndex.get(node) + offset];
};
/** How many nodes give each key. */
const countBy = (nodes, key) => {
  const map = new Map();
  for (const n of nodes) map.set(key(n), (map.get(key(n)) ?? 0) + 1);
  return map;
};
const norm = (s) => s.replace(/\s+/g, ' ').trim();
/** White space as a browser reads it in CSS, folded the way norm folds: for comparisons with CSS the page carries.
 * Only ASCII white space is white space here, at the ends too: trim() would also take a no-break space off, and a
 * block that opens with one (U+00A0 after the opening tag) drops the rule in a browser while a trimmed comparison
 * would read it as the block. */
const asciiFold = (s) => asciiTrim(s.replace(/[ \t\n\f\r]+/g, ' '));
/** The text with its ASCII white space ends taken off: the only ends a browser drops when it reads a value.
 * trim() would also take a no-break space, U+2028 or U+FEFF off, and a value with one of those inside ends is
 * invalid CSS the browser refuses, so a check must not trim it away. Trimmed by one pass over a character class,
 * never by an anchored pattern over a long run (a /[ \t]+$/ match retries every start of a long run of spaces
 * that a later character ends, and its work grows with the square of the run). */
const asciiTrim = (v) => {
  let a = 0;
  let b = v.length;
  while (a < b && isSpace(v[a])) a += 1;
  while (b > a && isSpace(v[b - 1])) b -= 1;
  return a === 0 && b === v.length ? v : v.slice(a, b);
};

/** Elements a browser shows as blocks of their own; every other element sits inside a line of text. */
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'col', 'colgroup', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html', 'legend', 'li', 'listing', 'main', 'menu', 'nav', 'ol', 'optgroup', 'option', 'p', 'plaintext', 'pre', 'search', 'section', 'summary', 'table', 'tbody', 'td', 'template', 'tfoot', 'th', 'thead', 'title', 'tr', 'ul', 'xmp']);

/**
 * The shown text of the page, in document order, outside script and style
 * blocks: one string per run of text that no block element breaks (text
 * split by inline markup stays joined), then each attribute value; character
 * references decoded. A loop, not a recursion, like walk().
 */
function shownStrings(root) {
  const runs = [];
  let run = [];
  const values = [];
  const breakRun = () => { if (run.length) { runs.push(run.join('')); run = []; } };
  const stack = [[root, 0]];
  while (stack.length) {
    const top = stack[stack.length - 1];
    const child = top[0].children[top[1]++];
    if (child === undefined) {
      stack.pop();
      if (BLOCK.has(top[0].tag)) breakRun();
    } else if (typeof child === 'string') run.push(decodeHtml(child));
    else if (child.tag !== 'script' && child.tag !== 'style') {
      if (BLOCK.has(child.tag)) breakRun();
      for (const [, v] of child.list) values.push(decodeHtml(v));
      stack.push([child, 0]);
    }
  }
  breakRun();
  return [...runs, ...values];
}

/**
 * The {{...}} placeholders of a text: "{{", any text without "}", then "}}".
 * One pass: the search for "}" and the search for "{{" each move forward
 * only, so no character is looked at more than twice.
 */
function placeholders(text) {
  const out = [];
  let open = -1;
  for (let i = 0; ;) {
    const close = text.indexOf('}', i);
    if (close === -1) return out;
    if (text[close + 1] === '}') {
      if (open < i) open = text.indexOf('{{', i);
      if (open === -1) return out;
      if (open + 1 < close) { out.push(text.slice(open, close + 2)); i = close + 2; continue; }
    }
    i = close + 1;
  }
}

/** Raw text of the style or script block with this id. */
function block(root, tag, id) {
  const node = find(root, (n) => n.tag === tag && n.attrs.id === id)[0];
  return node ? textOf(node) : null;
}

function drawClasses(css = readFileSync(DRAW_CSS, 'utf8')) {
  const names = new Set();
  for (const m of withoutBlocks(css, '/*', '*/').matchAll(/\.(d-[\w-]+)/g)) names.add(m[1]);
  return names;
}

/**
 * Declarations of the app-look block with the reason comment beside each: Map name -> { value, why }.
 * A "why:" comment covers the declaration it follows on the line where the comment starts, or the one declaration of
 * that line.
 */
function appLookDeclarations(look) {
  const out = new Map();
  // The block without its comments, as CSS reads it: a comment may span lines and one left open runs to the end. Each
  // comment leaves only its line breaks, so the lines stay where they were; each "why:" comment is kept with the place
  // in that text where it started.
  let text = '';
  const allWhys = [];
  for (let i = 0; ;) {
    const a = look.indexOf('/*', i);
    if (a === -1) { text += look.slice(i); break; }
    text += look.slice(i, a);
    const b = look.indexOf('*/', a + 2);
    if (b === -1) break;
    const inner = look.slice(a + 2, b);
    const why = /^\s*why:\s*([\s\S]*)$/.exec(inner);
    if (why) allWhys.push({ at: text.length, text: why[1].trim() });
    text += inner.replace(/[^\n]+/g, '');
    i = b + 2;
  }
  // Split the whole block at ";", "{" and "}", as CSS ends a declaration: the selector is a piece of its own, a
  // declaration is read wherever it stands, and the last one before "}" needs no ";". Each piece is read from its
  // start, so no pattern scans past the end of its own declaration; the piece after the last "}" is outside the rule.
  const decls = [];
  let at = 0;
  for (const piece of text.split(/[;{}]/)) {
    const end = at + piece.length;
    const m = end < text.length ? /^(\s*)(--d-[\w-]{1,100})\s*:\s*([\s\S]+)$/.exec(piece) : null;
    if (m) decls.push({ name: m[2], value: asciiTrim(m[3]), at: at + m[1].length, why: null });
    at = end + 1;
  }
  // A "why:" comment pairs with the declarations that start on its line: the last one before it, else the line's only
  // one. Declarations, comments and line breaks all run in text order, so one pass pairs them.
  let d = 0;
  let w = 0;
  for (let start = 0; start <= text.length;) {
    const nl = text.indexOf('\n', start);
    const stop = nl === -1 ? text.length : nl;
    const line = [];
    for (; d < decls.length && decls[d].at <= stop; d += 1) line.push(decls[d]);
    let k = 0;
    for (; w < allWhys.length && allWhys[w].at <= stop; w += 1) {
      while (k < line.length && line[k].at < allWhys[w].at) k += 1;
      const mine = k ? line[k - 1] : line.length === 1 ? line[0] : null;
      if (mine && mine.why === null) mine.why = allWhys[w].text;
    }
    start = stop + 1;
  }
  for (const x of decls) out.set(x.name, { value: x.value, why: x.why });
  return out;
}

// Two look values read as one when their ASCII white space folds and their case does not differ: the
// fold is the CSS one (U+0009, U+000A, U+000C, U+000D, U+0020), never the wider prose fold, and the
// ends are trimmed of ASCII white space alone, so a value closed by a no-break space stays a different
// value, the one a browser reads in the declaration.
// The fold around a comma is the same ASCII white space: \s would also fold a no-break space there.
// After asciiFold a run of that white space is one space at most, so the comma fold reads at most one on each side.
const sameValue = (a, b) => asciiFold(String(a)).toLowerCase().replace(/ ?, ?/g, ', ') === asciiFold(String(b)).toLowerCase().replace(/ ?, ?/g, ', ');
const enoughWhy = (why, spaceless) => why !== null && wordsFor(why, spaceless) >= 3;

// The drawing kit's properties and the values each kind takes. The kit defines one list of --d-*
// properties (references/drawing-kit.md, "Custom properties"; the same keys templates/draw/draw.css
// reads), held as a Map: a key the kit does not define draws nothing, so a made-up name is a finding
// of its own wherever it stands, in the record or in the page's app-look block, and names such as
// "constructor" or "__proto__" are read as plain names, never as inherited keys. A value is read by
// its kind against a small allow-list, as strict as the values the kit writes itself; no general CSS
// parser.
const LOOK_KINDS = new Map([
  ...['bg', 'surface', 'text', 'muted', 'subtle', 'line', 'accent', 'accent-text', 'ok', 'ok-soft', 'warn', 'warn-soft', 'danger', 'danger-soft', 'info', 'info-soft', 'nav-bg', 'nav-text', 'nav-active', 'nav-active-text', 'tab-active', 'toplink', 'toplink-active', 'band-bg', 'band-text', 'band-alt-bg', 'band-alt-text', 'mark-color'].map((k) => [k, 'colour']),
  ...['h1', 'h1-phone', 'h1-track', 'h2', 'lead', 'body', 'small', 'stat', 'radius', 'gutter', 'gutter-phone', 'max', 'top', 'top-phone', 'btn-h', 'btn-radius', 'nav-h', 'nav-pad', 'nav-gap', 'nav-size', 'brand-size', 'mark', 'nav-h-phone', 'navrow-h-phone', 'band-title', 'band-title-phone', 'section', 'section-phone'].map((k) => [k, 'length']),
  ['font', 'font family list'], ['h1-weight', 'weight'], ['band-title-weight', 'weight'], ['th-case', 'text case'],
]);
/** The longest value each kind takes, read before its shape. */
const LOOK_VALUE_CAPS = { colour: 200, length: 40, 'font family list': 300, weight: 10, 'text case': 12 };
/** A length with its unit, 0 included. Sizes and spacings never go below zero. */
const LOOK_LENGTH = /^(?:\d+|\d*\.\d+)(?:px|rem|em|%)$/;
const LOOK_SIGNED_LENGTH = /^-?(?:\d+|\d*\.\d+)(?:px|rem|em|%)$/;
/**
 * The one rule for a font family list (--d-font): names split by commas, each unquoted or in single quotes, of
 * letters, digits, spaces, "-" and "_", and a "." inside quotes only; no empty name and no name of spaces alone.
 * Combining marks are no letters here, so a name that needs one is refused. An unquoted name must start as a CSS
 * identifier does: not with a digit, a hyphen and a digit, or a lone hyphen (a browser drops such a list); quoted, it may.
 */
const fontFamilyList = (v) => v.split(',').every((name) => /^[ \t\n\r\f]*(?:'(?! *')[\p{L}\p{Nd} ._-]+'|(?!-?\p{Nd}|-(?![\p{L}\p{Nd}_-]))[\p{L}\p{Nd}_-]+(?: +[\p{L}\p{Nd}_-]+)*)[ \t\n\r\f]*$/u.test(name));
const LOOK_SHAPES = {
  'font family list': fontFamilyList,
  weight: (v) => /^(?:[1-9]00|normal|bold|bolder|lighter)$/.test(v),
  'text case': (v) => /^(?:uppercase|none)$/.test(v),
};
/**
 * A length the drawing can take: a size or a spacing needs its unit and never goes below zero; the letter
 * spacing (h1-track) may go below zero or read "normal". The content column's width (max) is a length like
 * the others. draw.css reads these lengths inside calc() and max(), where "none" and a unitless 0 are invalid.
 */
const fitsLength = (key, v) => {
  if (key === 'h1-track') return v === 'normal' || LOOK_SIGNED_LENGTH.test(v);
  return LOOK_LENGTH.test(v);
};

const COLOUR_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'oklch', 'oklab', 'lab', 'lch', 'color', 'color-mix']);
/** The predefined RGB spaces the frame reads (CSS Color 4, section 10.1): srgb, its linear-light form
 * and display-p3. A color() in another space is no value the drawing can take. */
const PREDEFINED_SPACES = new Set(['srgb', 'srgb-linear', 'display-p3']);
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
const COLOUR_NUMBER = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:%|deg|grad|rad|turn)?/iy;
/** A hex colour has 3, 4, 6 or 8 digits. */
const COLOUR_HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})/iy;
const COLOUR_WORD = /[a-z][a-z0-9-]*/y;
const COLOUR_HEX_ONLY = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** The CSS named colours, with transparent and currentcolor: the only single words a colour may be. */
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
/** Where a number is expected, the word "none" stands for one (a missing component). */
const isColourNumber = (t) => t.kind === 'num' || (t.kind === 'word' && t.value === 'none');
/** A number token that carries an angle unit: the shape of a hue, and of no other channel. */
const isAngleNumber = (t) => t.kind === 'num' && /(?:deg|grad|rad|turn)$/.test(t.value);
/** The modern space form of one argument: three numbers, or those with an alpha after a "/". */
const colourSpaceForm = (t) => t.length === 3 && t.every(isColourNumber)
  || t.length === 5 && t.every((x, i) => (i === 3 ? x.kind === '/' : isColourNumber(x)));
/** The tokens of a call that took one of the shapes below, each with its position among the channels: the
 * space form reads one argument left to right, the legacy comma form reads one token per argument; null when
 * the call took neither shape. */
const colourChannels = (args) => args.length === 1
  ? args[0].map((t, at) => [t, at])
  : args.every((a) => a.length === 1) ? args.map((a, at) => [a[0], at]) : null;
/**
 * The legacy comma form of rgb and rgba: three channels of one shape (all percentages or all numbers, with
 * "none" refused: mixed shapes and a "none" are invalid in CSS Color 4 and dropped by the browser, so a
 * contrast read from them is read from a colour nobody sees), then an optional alpha of either shape.
 */
const fitsRgbComma = (args) => {
  if (!(args.length === 3 || args.length === 4) || !args.every((a) => a.length === 1 && a[0].kind === 'num')) return false;
  const pct = args.slice(0, 3).map((a) => a[0].value.endsWith('%'));
  return pct.every(Boolean) || pct.every((x) => !x);
};
/** The legacy comma form of hsl and hsla: a hue (a number or an angle, never a percentage) and two percentages. */
const fitsHslComma = (args) => (args.length === 3 || args.length === 4)
  && args.every((a) => a.length === 1 && a[0].kind === 'num')
  && !args[0][0].value.endsWith('%') && args[1][0].value.endsWith('%') && args[2][0].value.endsWith('%');
/** One colour part of a color-mix(): a colour, with its optional percentage beside it. */
const colourMixPart = (t) => {
  const head = t[0];
  const colour = head !== undefined && (head.kind === 'hex' || head.kind === 'fn' || (head.kind === 'word' && (head.value === 'none' || NAMED_COLOURS.has(head.value))));
  return colour && (t.length === 1 || (t.length === 2 && t[1].kind === 'num' && t[1].value.endsWith('%')));
};
/** The channel positions an angle unit may stand in: the hue of hsl and hsla, of oklch and of lch, and
 * nowhere else (rgb(10deg 0 0) names no colour a browser paints, and neither does lab(50% 10deg 20)). */
const ANGLE_CHANNELS = { hsl: [0], hsla: [0], oklch: [2], lch: [2] };
/** Whether every angle-carrying number of a call stands in a channel that reads one, and no hue is a
 * percentage: a hue is a number or an angle (CSS Color 4, 7, 9.3, 9.4), never a percentage, so
 * oklch(50% 0.1 30%) and hsl(30% 50% 50%) are no colour. */
const anglesFit = (fn, args) => {
  const at = ANGLE_CHANNELS[fn] ?? [];
  const channels = colourChannels(args);
  return channels !== null && channels.every(([t, i]) => (!isAngleNumber(t) || at.includes(i)) && !(at.includes(i) && t.kind === 'num' && t.value.endsWith('%')));
};
/** The argument shapes each colour function takes; anything else is no value the drawing can use. */
const fitsColourCall = (fn, args) => {
  if (fn === 'color-mix') {
    // The first argument: "in", a colour space, then nothing, or the hue interpolation words after one of
    // the four polar spaces (CSS Color 4, 13.1: a rectangular space takes no hue method, and "in" and
    // "hue" name no space of their own). What Chrome reads there.
    const space = args[0];
    const method = space.length === 4 && space[2].kind === 'word' && HUE_METHOD_WORDS.has(space[2].value) && space[3].kind === 'word' && space[3].value === 'hue';
    return args.length === 3
      && space.length >= 2 && space[0].kind === 'word' && space[0].value === 'in' && space[1].kind === 'word' && COLOUR_SPACE_WORDS.has(space[1].value) && (space.length === 2 || (method && POLAR_SPACE_WORDS.has(space[1].value)))
      && colourMixPart(args[1]) && colourMixPart(args[2])
      && args.flat().every((t) => !isAngleNumber(t));
  }
  // color() takes the space word first, then three channels, then an optional / alpha; no angle channel.
  if (fn === 'color') {
    const t = args.length === 1 ? args[0] : [];
    return (t.length === 4 || t.length === 6)
      && t[0].kind === 'word' && PREDEFINED_SPACES.has(t[0].value)
      && (t.length === 4
        ? t.slice(1).every(isColourNumber)
        : isColourNumber(t[1]) && isColourNumber(t[2]) && isColourNumber(t[3]) && t[4].kind === '/' && isColourNumber(t[5]))
      && t.every((x) => !isAngleNumber(x));
  }
  // Lab, LCH, Oklab and OkLCh have no legacy comma form: the modern space form only (CSS Color 4,
  // sections 9.3 and 9.4), with an angle only where a hue belongs.
  if (fn === 'oklch' || fn === 'oklab' || fn === 'lab' || fn === 'lch') return args.length === 1 && colourSpaceForm(args[0]) && anglesFit(fn, args);
  return (args.length === 1 && colourSpaceForm(args[0]) || (fn === 'hsl' || fn === 'hsla' ? fitsHslComma(args) : fitsRgbComma(args))) && anglesFit(fn, args);
};
/**
 * One colour function call, read token by token from `at` (just past its "("): { end, args }, or null
 * when the text is not colour syntax. args are the top-level comma-separated arguments, each a list of
 * tokens ({ kind: 'num' | 'word' | 'hex' | 'fn' }), a nested call already read counting as one "fn"
 * token. Every token is a number (sign, decimal part, exponent, then % or an angle unit), a word, a
 * comma, or a slash standing alone between tokens (the alpha separator); a word that opens a "(" is a
 * nested colour function, read by the same rule and checked by the same shapes, four deep at most.
 * Nothing else: no dot outside a number, no free word, no empty position (at least one token, and a
 * token before every "," and before ")").
 */
function readColourCall(v, fn, at, depth) {
  const args = [[]];
  let i = at;
  for (;;) {
    while (i < v.length && isSpace(v[i])) i += 1;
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
    if ((COLOUR_NUMBER.lastIndex = i, m = COLOUR_NUMBER.exec(v))) {
      args[args.length - 1].push({ kind: 'num', value: m[0] });
      i += m[0].length;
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
        // The words of a color-mix() first argument pass the token read and are held to their places by
        // fitsColourCall, so "in hue" or a hue method after a rectangular space is refused there.
        if (!(word === 'none' || (fn === 'color-mix' && (COLOUR_SPACE_WORDS.has(word) || COLOUR_MIX_WORDS.has(word) || NAMED_COLOURS.has(word))) || (fn === 'color' && PREDEFINED_SPACES.has(word)))) return null;
        args[args.length - 1].push({ kind: 'word', value: word });
      }
    } else return null;
    // A token ends at a space, a comma, a slash or ")": "1px2" or "#fffg" is not one token.
    if (i < v.length && !isSpace(v[i]) && !',/)'.includes(v[i])) return null;
  }
}
const colourFunction = (v) => {
  const m = /^([a-z-]+)\(/.exec(v);
  if (m === null || !COLOUR_FUNCTIONS.has(m[1])) return false;
  const call = readColourCall(v, m[1], m[0].length, 0);
  return call !== null && call.end === v.length && fitsColourCall(m[1], call.args);
};
/** A colour the drawing can take: hex, a named colour, or a colour function of the shapes above. */
const fitsColour = (v) => {
  const l = lowerAscii(v);
  return COLOUR_HEX_ONLY.test(l) || NAMED_COLOURS.has(l) || colourFunction(l);
};
/** Whether a value fits the kind of --d-<key>; a key with no kind fits nothing. */
const lookValueFits = (key, value) => {
  const kind = LOOK_KINDS.get(key);
  if (kind === undefined) return false;
  const v = asciiTrim(String(value));
  if (v.length > LOOK_VALUE_CAPS[kind]) return false;
  if (kind === 'colour') return fitsColour(v);
  if (kind === 'length') return fitsLength(key, v);
  return LOOK_SHAPES[kind](v);
};

// ---- The frame-look block: the frame variables the app's look fills ----

/** The frame colour custom properties the frame-look block may set, and the scheme line beside them.
 * --surface-edge is the one the block writes only in the secondary-surfaces contrast fallback (the edge
 * the frame separates the painted surfaces from the page with); everywhere else it stays unset and every
 * rule that draws with it falls back to transparent. */
const FRAME_LOOK_VARS = ['--bg', '--raise', '--raise-2', '--text', '--muted', '--line', '--ok', '--ok-soft', '--warn', '--warn-soft', '--info', '--info-soft', '--danger', '--danger-soft', '--accent', '--on-accent', '--surface-edge'];
/**
 * Every colour-bearing frame variable, the block's own and the derived aliases the frame block defines from
 * them (--line-strong, --link, --note, --note-text, --backdrop, --window-shadow): a style attribute may set
 * none of them, since each paints a colour the frame-look block owns. The numbered pins read --note and
 * --note-text directly, so an override there is white on white while the block still reads as the inverse
 * base pair. The generated-block list alone is no override-denial list: it names the groups the record fills,
 * not the colours the frame uses.
 */
const FRAME_COLOUR_VARS = [...FRAME_LOOK_VARS, '--line-strong', '--link', '--note', '--note-text', '--backdrop', '--window-shadow']
  .sort((a, b) => (a.length !== b.length ? b.length - a.length : a < b ? -1 : 1));
/**
 * The frame-look groups (palette design, section 2): each takes its look keys whole, fills the frame variables
 * beside them, and is taken whole or left whole. `pairs` are the look key combinations the frame really paints
 * (palette design, section 5) and reads only when every group they need is included; the note number on its
 * marker is the base pair itself (--note is --text on --bg). Every group is read against the base pair, so all
 * of them carry needs: ['base']: a group the base is left out or falling back with is left out with it. A group
 * the look fills only partly is left out whole without a record; a group whose contrast falls under 4.5:1, or
 * that is left out with a group it is read against, is recorded in the look file's frameFallback. The surfaces
 * are the one fallen-back group the block still writes: the base pair passed, so the block paints --raise and
 * --raise-2 with the background it computed to, and the record still names the group in frameFallback. The same
 * fallback writes --surface-edge, the colour the frame draws the surfaces' 1px separating edge with, so the
 * painted surfaces never merge with the page. A
 * surface or a subtle whose computed colour equals the background's is written as the frame's derived step
 * itself: a step of --text mixed into --bg, so what the block carries is what the pair is scored on.
 */
const FRAME_LOOK_GROUPS = [
  { name: 'base', keys: ['bg', 'text'], vars: ['--bg', '--text'], pairs: [['text', 'bg']] },
  { name: 'secondary-surfaces', keys: ['surface', 'subtle'], vars: ['--raise', '--raise-2'], pairs: [['text', 'surface'], ['text', 'subtle']], needs: ['base'] },
  // muted is read on every panel: beside the base background, and on the surfaces the page paints, the supplied
  // ones when they are included and the frame's default mixes when those are scored and pass.
  { name: 'secondary-text', keys: ['muted', 'line'], vars: ['--muted', '--line'], pairs: [['muted', 'bg']], needs: ['base'] },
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
/**
 * The conversions of the one resolver, by the CSS Color 4 formulas (the sample code of section 19 and
 * the sections named at each step). A colour outside the sRGB gamut is CLIPPED channel by channel into
 * it: that is the stated mapping, no gamut mapping - the frame writes the nearest sRGB colour.
 */
// sRGB's own transfer function, linear light to gamma-encoded (section 10.2, gam_sRGB in section 19),
// and its inverse (lin_sRGB in section 19): display-p3 shares the curve (section 10.4). A channel may
// leave the 0..1 window through zero (a display-p3 channel of -0.5), so both read the threshold and
// the curve on |c| and keep the sign: lin_sRGB(-0.5) is -0.214, where a negative falling into the
// c / 12.92 branch would give -0.0387, and gam_sRGB mirrors the same shape.
const frameGam = (c) => {
  const a = Math.abs(c);
  return a <= 0.0031308 ? 12.92 * c : Math.sign(c) * (1.055 * a ** (1 / 2.4) - 0.055);
};
const frameLin = (c) => {
  const a = Math.abs(c);
  return a <= 0.04045 ? c / 12.92 : Math.sign(c) * ((a + 0.055) / 1.055) ** 2.4;
};
const frameByMatrix = (m, v) => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];
// XYZ (D65) to linear-light sRGB, and linear-light display-p3 to XYZ (D65) (section 19:
// XYZ_to_lin_sRGB, lin_P3_to_XYZ).
const FRAME_XYZ_TO_SRGB = [[12831 / 3959, -329 / 214, -1974 / 3959], [-851781 / 878810, 1648619 / 878810, 36519 / 878810], [705 / 12673, -2585 / 12673, 705 / 667]];
const FRAME_P3_TO_XYZ = [[608311 / 1250200, 189793 / 714400, 198249 / 1000160], [35783 / 156275, 247089 / 357200, 198249 / 2500400], [0, 32229 / 714400, 5220557 / 5000800]];
// Bradford adaptation from D50 to D65, and the D50 white itself (section 19: D50_to_D65, D50).
const FRAME_D50_TO_D65 = [[0.955473421488075, -0.02309845494876471, 0.06325924320057072], [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323], [0.012314014864481998, -0.020507649298898964, 1.330365926242124]];
const FRAME_D50 = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];
// Oklab to XYZ (D65) (section 19: OKLab_to_XYZ).
const FRAME_OKLAB_TO_LMS = [[1, 0.3963377773761749, 0.2158037573099136], [1, -0.1055613458156586, -0.0638541728258133], [1, -0.0894841775298119, -1.2914855480194092]];
const FRAME_LMS_TO_XYZ = [[1.2268798758459243, -0.5578149944602171, 0.2813910456659647], [-0.0405757452148008, 1.1122868032803170, -0.0717110580655164], [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816]];
/** Whether a triple is one the frame can paint and score with: every channel a finite number. A value
 * that parses can still overflow in the conversion (oklab(0.5 1e200 0) reads Infinity and NaN through
 * the matrices), and a channel like that serialises as #NaNNaNNaN and reads NaN for its ratio, which no
 * comparison catches. Every computed number is checked finite before any comparison or serialisation: a
 * group with one such colour is never written, and goes to the fallback like a group whose contrast
 * fails, recorded in frameFallback with a null ratio. */
const finiteTriple = (t) => t !== null && t.every((c) => Number.isFinite(c));
/** Linear-light sRGB to the frame's own 8-bit sRGB triple: each channel clipped to 0..1, then
 * gamma-encoded, then scaled to a byte. An infinite channel clips like any other; a NaN one (an overflow
 * upstream) stays NaN, and frameLookPlan records the group it stands in (finiteTriple). */
const frameSrgbFromLinear = (lin) => lin.map((c) => Math.round(255 * frameGam(Math.max(0, Math.min(1, c)))));
/** XYZ (D65) to 8-bit sRGB: to linear sRGB, then the clip and encode of frameSrgbFromLinear. */
const frameSrgbFromXyz = (xyz) => frameSrgbFromLinear(frameByMatrix(FRAME_XYZ_TO_SRGB, xyz));
/** Gamma-encoded display-p3 to sRGB: decode with sRGB's curve (section 10.4: the same transfer
 * function), to XYZ (D65), then the conversion of frameSrgbFromXyz. */
const frameSrgbFromP3 = (p3) => frameSrgbFromXyz(frameByMatrix(FRAME_P3_TO_XYZ, p3.map(frameLin)));
/** Oklab to sRGB: to XYZ (D65) through LMS, then the conversion of frameSrgbFromXyz. */
const frameSrgbFromOklab = (oklab) => frameSrgbFromXyz(frameByMatrix(FRAME_LMS_TO_XYZ, frameByMatrix(FRAME_OKLAB_TO_LMS, oklab).map((c) => c ** 3)));
/** CIE Lab to sRGB: Lab lives on the D50 white, so to XYZ (D50), Bradford to D65, then the conversion
 * of frameSrgbFromXyz (section 9.1, Lab_to_XYZ in section 19). */
const frameSrgbFromLab = ([L, a, b]) => {
  const e = 216 / 24389, k = 24389 / 27; // 6^3/29^3, 29^3/3^3
  const f1 = L / 116 + 16 / 116;
  const f0 = f1 + a / 500, f2 = f1 - b / 200;
  const xyz = [
    f0 ** 3 > e ? f0 ** 3 : (L / 116 + a / 500) * (116 / k),
    L > k * e ? ((L + 16) / 116) ** 3 : L / k,
    f2 ** 3 > e ? f2 ** 3 : (L / 116 - b / 200) * (116 / k),
  ].map((v, i) => v * FRAME_D50[i]);
  return frameSrgbFromXyz(frameByMatrix(FRAME_D50_TO_D65, xyz));
};
/** A hue token in degrees, normalised to 0..360: a bare number is degrees, an angle by its unit
 * (0.5turn is 180 degrees, not 0.5). */
const frameHueDegrees = (t) => {
  // The unit is the run of letters at the end, read backward once: /[a-z]+$/ would start again at every letter.
  let s = t.value.length;
  while (s > 0 && t.value[s - 1] >= 'a' && t.value[s - 1] <= 'z') s -= 1;
  const unit = s < t.value.length ? t.value.slice(s) : undefined;
  const degrees = unit ? parseFloat(t.value) * FRAME_ANGLE[unit] : parseFloat(t.value);
  return Number.isFinite(degrees) ? ((degrees % 360) + 360) % 360 : NaN;
};
/**
 * The one resolver: a look value as an opaque 8-bit sRGB triple, or null when it resolves to no colour
 * the frame can paint. A hex (3, 4, 6 or 8 digits; 4 and 8 only when the alpha is full), a named colour,
 * rgb()/rgba() and hsl()/hsla() in their CSS Color 4 modern and legacy forms, oklch(), oklab(), lab(),
 * lch() and color(srgb | srgb-linear | display-p3) all resolve: the CSS Color 4 conversion formulas of
 * this file's block above, each channel then CLIPPED to the sRGB gamut (no gamut mapping). A value whose
 * alpha is below 1 (or 100%) resolves to nothing: the frame would paint it over nothing, so the group it
 * stands in falls back to the browser's system colours. So do color-mix(), var(), currentColor,
 * transparent and the system keywords: the value is read by the one colour grammar the look validation
 * reads (readColourCall and fitsColourCall above), so a value that passes the look check is read here
 * exactly as a browser paints it, or to no colour at all - and a group with a value like that is left
 * out whole.
 */
function frameOpaqueColour(value) {
  const v = lowerAscii(asciiTrim(String(value)));
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    const full = m[1].length < 6 ? [...m[1]].map((c) => c + c).join('') : m[1];
    // 4 and 8 digit hex hold alpha; only a fully opaque one is a colour the frame paints with.
    if (full.length === 6 || (full.length === 8 && full.endsWith('ff'))) return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    return null;
  }
  if (FRAME_NAMED_RGB.has(v)) return FRAME_NAMED_RGB.get(v);
  m = /^([a-z-]+)\((.*)\)$/.exec(v);
  if (m === null || !COLOUR_FUNCTIONS.has(m[1]) || m[1] === 'color-mix') return null;
  const fn = m[1];
  const call = readColourCall(v, fn, fn.length + 1, 0);
  if (call === null || call.end !== v.length || !fitsColourCall(fn, call.args)) return null;
  const comma = call.args.length !== 1;
  const flat = comma ? call.args.map((a) => a[0]) : call.args[0];
  const slash = comma ? -1 : flat.findIndex((t) => t.kind === '/');
  // A "none" channel is the missing component a browser paints as 0.
  const chans = (comma ? flat.slice(0, 3) : fn === 'color' ? flat.slice(1, slash === -1 ? 4 : slash) : flat.slice(0, slash === -1 ? 3 : slash))
    .map((t) => (t.kind === 'word' && t.value === 'none' ? { kind: 'num', value: '0' } : t));
  const alphaAt = comma ? (flat.length === 4 ? flat[3] : null) : slash === -1 ? null : flat[slash + 1] ?? null;
  if (chans.length !== 3 || chans.some((t) => t.kind !== 'num')) return null;
  // The alpha first, for every form alike: a colour with any alpha below 1 is one the frame paints
  // over nothing, so it resolves to no opaque colour whatever its channels.
  if (alphaAt !== null) {
    if (alphaAt.kind !== 'num') return null;
    const alpha = alphaAt.value.endsWith('%') ? parseFloat(alphaAt.value) / 100 : parseFloat(alphaAt.value);
    if (alpha < 1) return null;
  }
  const numPct = (t, scale) => t.value.endsWith('%') ? parseFloat(t.value) / 100 * scale : parseFloat(t.value);
  if (fn === 'rgb' || fn === 'rgba') {
    // 0% is 0.0 and 100% is 255.0; values outside the range are clamped, not invalid (section 5.1).
    return chans.map((t) => Math.round(Math.max(0, Math.min(255, numPct(t, 255)))));
  }
  if (fn.startsWith('hsl')) {
    const [h, s, l] = chans;
    // The hue is never a percentage (section 7); a bare number is degrees, an angle by its unit.
    if (h.value.endsWith('%')) return null;
    const degrees = frameHueDegrees(h);
    if (!Number.isFinite(degrees) || !Number.isFinite(numPct(s, 100)) || !Number.isFinite(numPct(l, 100))) return null;
    // 100% or 100 is the fully saturated colour and 50% or 50 the lightness of the "normal" colour
    // (section 7). Lightness is clamped to 0..1 however it is written, and a negative saturation
    // clamps to 0 in every form, the grey its lightness names and not the inverted hue a negative
    // saturation carries. Where the top of the window sits is read off headless Chromium (canvas
    // fillStyle, getComputedStyle agreeing): a call whose saturation and lightness are both
    // percentages clamps it at 100%
    // (hsl(15 150% 50%) paints the colour of hsl(15 100% 50%)), while a bare-number saturation or
    // lightness is used as it stands and the channels that over-run the window are clipped at paint
    // (hsl(15 150 50) paints #ff2000, not the clamped #ff4000).
    const pctForm = s.value.endsWith('%') && l.value.endsWith('%');
    const sat = Math.max(0, pctForm ? Math.min(1, numPct(s, 100) / 100) : numPct(s, 100) / 100);
    const light = Math.max(0, Math.min(1, numPct(l, 100) / 100));
    // A saturation over 1 paints channels outside 0..255; the browser clips them (section 15.1: an
    // out-of-range sRGB channel is clamped), so the clip stands before the byte is written.
    return frameHslRgb(degrees, sat, light).map((c) => Math.round(Math.max(0, Math.min(255, c))));
  }
  if (fn === 'oklab' || fn === 'oklch') {
    // 100% of L is 1.0, 100% of a and b is 0.4, 100% of C is 0.4 (section 9.4); L is clamped to
    // 0..1 and C to 0 at parsed-value time, as the section states.
    const L = Math.max(0, Math.min(1, numPct(chans[0], 1)));
    let a, b;
    if (fn === 'oklab') {
      a = numPct(chans[1], 0.4);
      b = numPct(chans[2], 0.4);
    } else {
      const c = Math.max(0, numPct(chans[1], 0.4));
      const hue = frameHueDegrees(chans[2]);
      if (!Number.isFinite(hue)) return null;
      a = c * Math.cos(hue * Math.PI / 180);
      b = c * Math.sin(hue * Math.PI / 180);
    }
    return frameSrgbFromOklab([L, a, b]);
  }
  if (fn === 'lab' || fn === 'lch') {
    // 100% of L is 100, 100% of a and b is 125, 100% of C is 150 (section 9.3); L is clamped to
    // 0..100 and C to 0 at parsed-value time, as the section states.
    const L = Math.max(0, Math.min(100, numPct(chans[0], 100)));
    let a, b;
    if (fn === 'lab') {
      a = numPct(chans[1], 125);
      b = numPct(chans[2], 125);
    } else {
      const c = Math.max(0, numPct(chans[1], 150));
      const hue = frameHueDegrees(chans[2]);
      if (!Number.isFinite(hue)) return null;
      a = c * Math.cos(hue * Math.PI / 180);
      b = c * Math.sin(hue * Math.PI / 180);
    }
    return frameSrgbFromLab([L, a, b]);
  }
  // color(): the space word decides the path. srgb is the frame's own gamma-encoded space (section
  // 10.2), srgb-linear is linear light (section 10.3), display-p3 goes through XYZ (section 10.4,
  // 10.12). The channels are 0..1, 100% = 1.0, and end in the same clip and encode as the rest.
  const space = flat[0]?.kind === 'word' ? flat[0].value : null;
  if (space === 'srgb') return chans.map((t) => Math.round(255 * Math.max(0, Math.min(1, numPct(t, 1)))));
  if (space === 'srgb-linear') return frameSrgbFromLinear(chans.map((t) => numPct(t, 1)));
  return frameSrgbFromP3(chans.map((t) => numPct(t, 1)));
}
// Rounded down to one decimal: a ratio that rounds up to 4.5 while the pair is under the minimum would
// read "4.5:1" beside "the minimum is not met".
const frameRatio = (ratio) => Math.floor(ratio * 10) / 10;

/** The look key each contrast pair names, as the frame variable the block writes for it. */
const FRAME_PAIR_VAR = new Map(FRAME_LOOK_GROUPS.flatMap((g) => g.keys.map((key, i) => [key, g.vars[i]])));
/** Whether two computed triples are the same colour: the surface-equals-background rule reads the
 * triples, so another notation of the same colour is equal too. */
const sameTriple = (a, b) => a !== null && b !== undefined && b !== null && a.length === 3 && a.every((c, i) => c === b[i]);

/**
 * The frame-look a look record generates: the groups it fills and in what order, the CSS of the page's one
 * frame-look block (empty when no group survives and the record carries no colorScheme), the frameFallback
 * entries the left-out groups are recorded by, and the color-scheme value the record's colorScheme carries.
 * Every value the block carries is the opaque #rrggbb colour the resolver computed from the record's value,
 * never the record's text: the block is data the check compares the page against, and every pair is scored
 * on exactly the colour the block writes.
 */
export function frameLookPlan(survey) {
  const look = survey !== null && typeof survey === 'object' && survey.look !== null && typeof survey.look === 'object' && !Array.isArray(survey.look) ? survey.look : {};
  const colourOf = new Map(Object.entries(look).map(([key, value]) => [key, value === 'unresolved' ? null : frameOpaqueColour(value)]));
  // var name -> the 8-bit triple the block writes for it, for every group included so far.
  const written = new Map();
  // The surfaces-fallback edge colour, set only where that fallback runs (the surfaces painted with the
  // background); null everywhere else, so the block carries no --surface-edge.
  let edge = null;
  let surfacesFellBack = false;
  const hex = (triple) => `#${triple.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
  // The frame's own derived surface: a step of the text mixed into the background, in sRGB (4% of the
  // text for --raise, 8% for --raise-2), written as the #rrggbb it computes to.
  const derived = (pct) => written.get('--bg').map((c, i) => Math.round(c + (written.get('--text')[i] - c) * pct));
  // The default surface mixes that passed: the page paints them, so the muted pairs are scored on them, but
  // the block does not write them (the frame block's own defaults compute to the same colours).
  const scoredOnly = new Map();
  const pairColour = (key, wrote) => wrote.get(FRAME_PAIR_VAR.get(key)) ?? written.get(FRAME_PAIR_VAR.get(key)) ?? scoredOnly.get(FRAME_PAIR_VAR.get(key));
  const included = new Set();
  const fallback = [];
  for (const group of FRAME_LOOK_GROUPS) {
    // An incomplete group is left out whole: a value the record does not hold, left unresolved, or one that
    // resolves to no opaque colour. The template's system default applies, so there is no swap to record.
    // The surfaces are the exception while the base is written: the frame's defaults for them are mixes of
    // the base pair (the text 4% and 8% into the background), so those mixes are what the page paints and
    // what is scored; failing ones fall back like a filled group that fails, passing ones leave the group
    // out with nothing recorded and are kept for scoring alone, so the muted text is scored on them too.
    const complete = group.keys.every((key) => look[key] !== undefined && look[key] !== 'unresolved' && colourOf.get(key) !== null);
    const defaults = !complete && group.name === 'secondary-surfaces' && included.has('base');
    if (!complete && !defaults) continue;
    const unmet = (group.needs ?? []).filter((name) => !included.has(name));
    if (unmet.length) {
      fallback.push({ group: group.name, ratio: null, why: `left out with the ${unmet.join(' and ')} group, whose colour it is read against` });
      continue;
    }
    // The colours this group's block line carries: the computed triple of each look value; a surface or a
    // subtle whose computed triple equals the background's is written as the derived step, so the block
    // still sets the surface off. Equality is decided on the triples, never on the record's text.
    const wrote = new Map(defaults
      ? [[group.vars[0], derived(0.04)], [group.vars[1], derived(0.08)]]
      : group.name === 'secondary-surfaces'
      ? [
        [group.vars[0], sameTriple(colourOf.get('surface'), colourOf.get('bg')) ? derived(0.04) : colourOf.get('surface')],
        [group.vars[1], sameTriple(colourOf.get('subtle'), colourOf.get('bg')) ? derived(0.08) : colourOf.get('subtle')],
      ]
      : group.keys.map((key, i) => [group.vars[i], colourOf.get(key)]));
    const pairs = group.name === 'secondary-text' && (included.has('secondary-surfaces') || scoredOnly.size) ? [...group.pairs, ['muted', 'surface'], ['muted', 'subtle']] : group.pairs;
    // Every colour the group writes or reads a pair on is checked finite first: a ratio is computed only from
    // finite triples, and a NaN ratio never reads as a pass.
    const broken = new Set(group.keys.filter((key, i) => !finiteTriple(wrote.get(group.vars[i]))));
    const scored = pairs.map(([fg, bg]) => {
      for (const key of [fg, bg]) if (!finiteTriple(pairColour(key, wrote))) broken.add(key);
      const a = pairColour(fg, wrote), b = pairColour(bg, wrote);
      return { fg, bg, ratio: finiteTriple(a) && finiteTriple(b) ? frameContrast(a, b) : NaN };
    });
    const failing = scored.filter((p) => p.ratio < 4.5);
    if (broken.size || failing.length) {
      // The whole group falls back, and the record says so: the colours no conversion could read first,
      // then the failing pairs, the lowest ratio of the failing ones, each pair named with its own. A group
      // with a colour no conversion could read is recorded with a null ratio. The surfaces are the one
      // group the block still writes here: the base pair passed, so the text reads on the background, and
      // the block paints both surfaces with the
      // background it computed to instead of leaving them to a default that could re-derive the failing
      // mix. The muted pairs read the painted surfaces, so the background is what they are scored on.
      // Painting them with the background merges them with the page, so the same fallback also writes
      // --surface-edge, the colour the frame draws their 1px separating edge with (chosen after the loop,
      // once the secondary text group is decided). No other path writes it.
      if (group.name === 'secondary-surfaces') {
        written.set('--raise', colourOf.get('bg'));
        written.set('--raise-2', colourOf.get('bg'));
        surfacesFellBack = true;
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
    // Default mixes that pass are the frame's own: the group stays out of the block, with nothing recorded,
    // and their colours are kept for scoring alone, so the muted text is read on them as on filled surfaces.
    if (defaults) {
      for (const [name, triple] of wrote) scoredOnly.set(name, triple);
      continue;
    }
    included.add(group.name);
    for (const [name, triple] of wrote) written.set(name, triple);
  }
  // The edge is the look's line only when the block writes it (the secondary text group is included) and it
  // reaches 3:1 against the background, the minimum for a part a person must see; otherwise it is the text
  // colour, which passed 4.5:1 there. A line equal to the background would draw an edge no one sees.
  if (surfacesFellBack) {
    const line = included.has('secondary-text') ? written.get('--line') : undefined;
    edge = line !== undefined && line !== null && frameContrast(line, written.get('--bg')) >= 3 ? line : written.get('--text');
  }
  const scheme = typeof survey?.colorScheme === 'string' && ['light', 'dark'].includes(survey.colorScheme) ? survey.colorScheme : null;
  const lines = [];
  if (scheme !== null) lines.push(`  color-scheme: ${scheme};`);
  for (const group of FRAME_LOOK_GROUPS) {
    if (!included.has(group.name)) continue;
    lines.push(`  ${group.vars.map((v) => `${v}: ${hex(written.get(v))};`).join(' ')}`);
  }
  // The edge colour stands on its own last line: it is written because the surfaces group fell back, and no
  // other group or path writes it.
  if (edge !== null) lines.push(`  --surface-edge: ${hex(edge)};`);
  return { css: lines.length ? `:root {\n${lines.join('\n')}\n}` : '', included: [...included], fallback, colorScheme: scheme };
}

/**
 * The generated frame-look block: at most one, right after the frame block, with the id alone, equal to the one
 * the look record generates with ASCII white space folded. A "why:" comment waives nothing here: the block is
 * read whole, comments included, as the app-look waiver (checkAgainstSurvey) reads the app-look block only. A
 * frame colour custom property set in a style attribute is a finding of its own.
 */
function checkFrameLook({ root, html, survey, add }) {
  const plan = frameLookPlan(survey);
  const blocks = find(root, (n) => n.tag === 'style' && n.attrs.id === 'frame-look');
  if (blocks.length > 1) add('frame-look', `the page carries ${blocks.length} frame-look blocks; at most one, right after the frame block`);
  const mine = blocks.length ? textOf(blocks[0]) : null;
  if (plan.css === '') {
    if (mine !== null) add('frame-look', 'the page carries a frame-look block, but the look record fills no frame-look group and carries no colorScheme; a frame-look block is written only from the look record');
  } else if (mine === null) {
    const vars = plan.css.match(/--[\w-]+(?=:)/g) ?? [];
    add('frame-look', `the frame-look block is missing; write the one the look record generates right after the frame block: one :root rule setting ${vars.join(', ')}, each value the opaque #rrggbb colour the record's look value computes to${plan.colorScheme === null ? '' : `, with color-scheme: ${plan.colorScheme}`}; ${PRINT_BLOCK}`);
  } else {
    const attrs = (blocks[0].list ?? []).map(([k, v]) => `${k}="${decodeHtml(v)}"`).sort().join(' ');
    if (attrs !== 'id="frame-look"') add('frame-look', `the frame-look block has the attributes ${clip(attrs)}; the id alone, as an attribute changes how a browser reads the block`);
    // Read on the parsed nodes (F2): the frame-look block's own opening tag, however it is spelled (<STYLE
    // id='frame-look'>, id=frame-look), starts where the frame block's closing tag ends, with only white space
    // between. parseHtml records where each raw-text element starts and ends, so a decoy opening tag inside an
    // attribute value or a comment never stands in for the block, and the read is one slice, linear in the page.
    const frameBlock = find(root, (x) => x.tag === 'style' && x.attrs.id === 'frame')[0];
    const start = blocks[0].rawStart;
    const placed = frameBlock !== undefined && typeof frameBlock.rawEnd === 'number' && typeof start === 'number'
      && start >= frameBlock.rawEnd && /^[ \t\r\n]*$/.test(html.slice(frameBlock.rawEnd, start));
    if (!placed) add('frame-look', 'the frame-look block does not stand right after the frame block; place it between the frame and the draw block');
    // The comparison folds ASCII white space only (U+0009, U+000A, U+000C, U+000D, U+0020): these are the
    // characters a browser treats as white space in CSS. A wider fold would let a block that puts another
    // character there (a no-break space between the selector and the brace, say) pass, while the browser
    // drops the rule it stands in.
    if (asciiFold(mine) !== asciiFold(plan.css)) add('frame-look', `the frame-look block differs from the one the look record generates; write every value, every group the record fills and the color-scheme line as the #rrggbb colours the record's look values compute to, with no comment of its own; ${PRINT_BLOCK}`);
  }
  // The record names the groups the look's contrast leaves out: exactly the ones the reconstruction finds, with
  // their ratios and reasons, never a list of its own.
  const want = plan.fallback;
  const given = survey?.frameFallback;
  const agrees = want.length === 0
    ? given === undefined || given === null || (Array.isArray(given) && given.length === 0)
    : Array.isArray(given) && given.length === want.length && want.every((e, i) => {
      const x = given[i];
      return x !== null && typeof x === 'object' && !Array.isArray(x) && x.group === e.group && x.ratio === e.ratio && x.why === e.why;
    });
  if (!agrees) {
    add('frame-look', want.length
      ? `the look record's frameFallback must name the groups the look's contrast leaves out: ${JSON.stringify(want)}`
      : `the look record's frameFallback ${clip(JSON.stringify(given ?? null))} names a group the look's contrast does not leave out; the record carries no frameFallback when every group reaches 4.5:1`);
  }
  // No other route sets a frame colour: the frame-look block is the only writer of the frame's colour variables.
  // A browser reads the attribute with the character references decoded, so style="--b&#103;: red" sets --bg as
  // surely as --bg: red does; the guard reads the value decoded the same way. A browser then reads it as CSS, with
  // comments gone and CSS escapes resolved, so `--b\67: blue` or `/**/--bg: red` would set --bg too. A style
  // attribute needs neither, so a backslash or "/*" anywhere in the decoded value is a finding on its own, with no
  // parsing, and the names are matched only in a value that holds neither. A standard property such as
  // color-scheme is matched case-insensitively; custom property names are case-sensitive, so --Bg is another
  // variable and no finding.
  const frameVarRe = new RegExp(`(?:^|[;{\\s])(${FRAME_COLOUR_VARS.join('|')})\\s*:`);
  const frameSchemeRe = /(?:^|[;{\s])color-scheme\s*:/i;
  for (const n of find(root, (x) => x.attrs.style !== undefined)) {
    const style = n.attrs.style;
    if (style.includes('\\') || style.includes('/*')) {
      add('frame-look', `${clip(asWritten(n, 'style'))} holds a backslash or "/*" in a style attribute; a style attribute carries no CSS escape and no comment`);
      continue;
    }
    const m = frameVarRe.exec(style);
    if (m) add('frame-look', `${clip(asWritten(n, 'style'))} sets ${m[1]} in a style attribute; the frame-look block is the only place the frame's colours are set`);
    else if (frameSchemeRe.test(style)) add('frame-look', `${clip(asWritten(n, 'style'))} sets color-scheme in a style attribute; the frame-look block is the only place the frame's colours are set`);
  }
}

/** Findings of the app-look block and the drawing kit variants against the look file the page was drawn from. */
function checkAgainstSurvey({ look, declared, drawings, survey, spaceless, add }) {
  if (look !== null && survey.look) {
    for (const [key, value] of Object.entries(survey.look)) {
      const name = `--d-${key}`;
      const mine = declared.get(name);
      if (value === 'unresolved') {
        if (!mine) add('app-look', `the look file left ${clip(name)} unresolved; fill it from the files it names, with a reason comment (/* why: ... */)`);
        else if (!enoughWhy(mine.why, spaceless)) add('app-look', `${clip(name)} fills a value the look file left unresolved; say where it was read in a comment beside it (/* why: ... */)`);
      } else if (!mine) add('app-look', `${clip(name)} is missing; the look file gives ${clip(value)}`);
      else if (!sameValue(mine.value, value) && !enoughWhy(mine.why, spaceless)) add('app-look', `${clip(name)} is ${snippet(mine.value)} but the look file gives ${clip(value)}; use the look file's value or give the reason in a comment beside it (/* why: ... */)`);
    }
    for (const [name, mine] of declared) {
      if (!(name.slice(4) in survey.look) && !enoughWhy(mine.why, spaceless)) add('app-look', `${clip(name)} is not in the look file; give the reason in a comment beside it (/* why: ... */)`);
    }
  }
  const variants = survey.variants;
  if (!variants) return;
  const missing = (node, wanted) => String(wanted ?? '').split(/\s+/).filter(Boolean).filter((c) => !hasClass(node, c));
  for (const d of drawings) {
    if (d.attrs['data-zoom-of'] !== undefined) continue;
    for (const w of find(d, (n) => hasClass(n, 'd-app') && !hasClass(n, 'd-app--zoom'))) {
      const phone = hasClass(w, 'd-app--phone');
      const nav = w.children.find((c) => typeof c !== 'string' && (hasClass(c, 'd-side') || hasClass(c, 'd-top')));
      if (!phone && w.attrs['data-why'] === undefined) {
        const lack = missing(w, variants.window);
        if (lack.length) add('variants', `#${clip(d.attrs.id)}: an app window without ${clip(lack.join(', '))} (the look file's variants.window ${snippet(variants.window)})`);
      }
      if (nav && nav.attrs['data-why'] === undefined) {
        const want = phone ? variants.phone : variants.nav;
        const lack = missing(nav, want);
        if (lack.length) add('variants', `#${clip(d.attrs.id)}: ${phone ? 'the phone header' : 'the navigation'} lacks ${clip(lack.join(', '))} (the look file's variants.${phone ? 'phone' : 'nav'} ${snippet(want)}); or say why in data-why`);
      }
      for (const brand of find(w, (n) => hasClass(n, 'd-brand'))) {
        const lack = brand.attrs['data-why'] === undefined ? missing(brand, variants.brand) : [];
        if (lack.length) add('variants', `#${clip(d.attrs.id)}: the brand lacks ${clip(lack.join(', '))} (the look file's variants.brand ${snippet(variants.brand)})`);
        else if (brand.attrs['data-why'] === undefined && /\bd-brand--logo\b/.test(variants.brand) && !find(brand, (n) => hasClass(n, 'd-logo')).length) add('mark', `#${clip(d.attrs.id)}: the brand has no logo (.d-logo); paste the look file's brandHtml as it is`);
      }
    }
  }
}

/** Findings for the text of a proposal page; survey is the parsed look file (look.json, or an older survey.json) the page was drawn from, when known. */
/**
 * folder: { pageId, revision } of the revision folder the page lies in (a folder check), or null; the page facts
 * and the answer's subject then name that folder's page id and revision exactly.
 */
export function checkPage(html, { survey = null, folder = null, html: htmlText = null } = {}) {
  const pageText = htmlText ?? html;
  const template = readFileSync(TEMPLATE, 'utf8');
  const kitClasses = drawClasses();
  const findings = [];
  const add = (kind, message) => findings.push(`[${kind}] ${message}`);
  // A raw NUL is reported before anything is read: a browser rewrites it by where it stands (U+FFFD in CSS and in
  // attribute values, dropped or replaced in text), so no later reading can be sure to see what a browser sees.
  const nul = pageText.indexOf('\u0000');
  if (nul !== -1) add('frame', `the page holds a raw NUL character (U+0000) on line ${pageText.slice(0, nul).split('\n').length}; a browser rewrites it by where it stands, so the check cannot read the page as a browser does: remove it`);
  const root = parseHtml(html);
  const tpl = parseHtml(template);

  // external
  checkExternal({ html, template, root, tpl, add });
  for (const s of find(root, (n) => n.tag === 'script')) {
    const code = textOf(s);
    for (const call of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'import(']) {
      if (code.includes(call)) add('external', `a script calls ${call.replace('(', '')}`);
    }
  }

  // frame
  for (const [tag, id] of [['style', 'frame'], ['style', 'draw'], ['script', 'frame-js'], ['script', 'answer-js']]) {
    const mine = block(root, tag, id);
    const theirs = block(tpl, tag, id) ?? '';
    if (mine === null) add('frame', `the ${id} block is missing`);
    else if (tag === 'script' ? mine !== theirs : norm(mine) !== norm(theirs)) add('frame', `the ${id} block differs from templates/proposal.html; do not restyle the frame or the drawing kit${tag === 'script' ? ', and keep its script byte for byte: the Content-Security-Policy allows it by its hash' : ''}`);
    // The attributes too, the exact set and values: media="print" or type="text/plain" keeps a browser from using
    // a block whose text is the skeleton's.
    if (mine !== null) {
      const attrsOf = (r) => (find(r, (n) => n.tag === tag && n.attrs.id === id)[0]?.list ?? []).map(([k, v]) => `${k}="${decodeHtml(v)}"`).sort().join(' ');
      const [have, want] = [attrsOf(root), attrsOf(tpl)];
      if (have !== want) add('frame', `the ${id} block has the attributes ${clip(have)}; templates/proposal.html gives it ${want} and nothing else, as an attribute changes how a browser reads the block`);
    }
  }
  const isCsp = (n) => n.tag === 'meta' && (n.attrs['http-equiv'] ?? '').toLowerCase() === 'content-security-policy';
  const csps = find(root, isCsp);
  const tplCsp = find(tpl, isCsp)[0]?.attrs.content;
  // A browser honours the policy only in the head, and closes the head at the first text or element that does not belong there.
  if (csps.length !== 1 || csps[0].attrs.content !== tplCsp || csps[0].parent.tag !== 'head' || !csps[0].prelude) {
    add('frame', 'the Content-Security-Policy meta is missing, differs from templates/proposal.html or does not open the head; keep it as the skeleton has it, right after the charset, with only the doctype, <html>, <head>, meta tags and the title before it, since a browser honours it only there');
  }
  const look = block(root, 'style', 'app-look');
  if (look === null) add('frame', 'the app-look block is missing');
  else {
    // The comment cut below does not know strings, so a "/*" inside a string would hide from it CSS that a browser
    // applies. Read on the block as written, comments skipped: a single-quoted string opens and closes on its own line
    // and holds only letters, digits, space, "-", "_" and "."; anything else is a finding, its content not read. A quote
    // left open ends at the line break, as in CSS.
    for (let i = 0; i < look.length;) {
      if (look.startsWith('/*', i)) {
        const end = look.indexOf('*/', i + 2);
        i = end === -1 ? look.length : end + 2;
      } else if (look[i] === "'") {
        const quoted = /'([^'\n]*)'/y;
        quoted.lastIndex = i;
        const m = quoted.exec(look);
        if (!m) add('frame', `app-look opens a single quote it does not close on the same line: ${snippet(look, i)}; write a font name as 'Inter', both quotes on one line`);
        else if (!/^[\p{L}\p{Nd} ._-]*$/u.test(m[1])) add('frame', `app-look quotes ${snippet(m[0])}; between single quotes write only a font name of letters, digits, spaces, "-", "_" and "."`);
        i = m ? quoted.lastIndex : (look.indexOf('\n', i) + 1 || look.length);
      } else i += 1;
    }
    // The ends are trimmed of ASCII white space alone (never with trim(), which strips a no-break space
    // too): a block that opens or closes with one is a block whose selector a browser does not match.
    const body = asciiTrim(withoutBlocks(look, '/*', '*/'));
    // In CSS a "{" or a "[" in a value, or a "(" its declaration does not close, opens a block that swallows the ";"
    // and the "}" after it, so every later declaration is lost while this check would still read it.
    const m = /^\.d-app\s*\{([^{}[]*)\}$/.exec(body);
    if (!m) add('frame', 'the app-look block must be one .d-app { --d-*: value; } rule, or an empty .d-app rule when the page has no look values');
    else {
      for (const decl of m[1].split(';').map((d) => asciiTrim(d)).filter(Boolean)) {
        if (!/^--d-[\w-]+\s*:/.test(decl)) add('frame', `app-look declares ${snippet(decl)}; only --d-* properties belong there`);
        // No string may hold a ";", "(", "{" or "[", so the split above and the count below read the rule as CSS does:
        // no double quote or backslash, and single quotes only in --d-font, in pairs in a font list such as 'Inter', sans-serif.
        const value = decl.slice(decl.indexOf(':') + 1);
        const font = asciiTrim(decl.slice(0, decl.indexOf(':'))) === '--d-font';
        if (/["\\]/.test(decl) || (decl.includes("'") && (!font || !fontFamilyList(asciiTrim(value))))) {
          add('frame', `app-look declares ${snippet(decl)} with a quote or a backslash; write values without double quotes or escapes, single quotes only in --d-font, in pairs around a font name`);
        }
        let depth = 0;
        for (const c of decl) depth = c === '(' ? depth + 1 : c === ')' ? Math.max(0, depth - 1) : depth;
        if (depth) add('frame', `app-look declares ${snippet(decl)} with a "(" it does not close; a browser would lose the rest of the rule`);
      }
    }
  }
  // Every declaration of the app-look block, with no look file beside the page too: the drawing kit
  // defines the properties, and a value that does not fit its kind is no CSS the kit can draw. A
  // "why:" comment waives the agreement with the look file (checkAgainstSurvey), never this check.
  const declared = look === null ? new Map() : appLookDeclarations(look);
  for (const [name, mine] of declared) {
    const key = name.slice(4);
    const kind = LOOK_KINDS.get(key);
    if (kind === undefined) add('app-look', `${clip(name)} is not a property the drawing kit defines`);
    else if (!lookValueFits(key, mine.value)) add('app-look', `${clip(name)} is not a ${kindText(kind)}`);
  }
  // The generated frame-look block, reconstructed from the look record beside the page (or from nothing when
  // there is none): at most one, right after the frame block, equal to what the record generates. Placement is
  // read on the page text: a block after the draw block differs from one between the frame and the draw block
  // only there.
  checkFrameLook({ root, html: pageText, survey, add });
  // The zoom dialog the frame script enlarges a drawing into; the agent edits it to translate Close.
  const zoom = find(root, (n) => n.tag === 'dialog' && n.attrs.id === 'zoom')[0];
  if (!zoom) add('frame', 'no zoom dialog (dialog#zoom) with its #zoom-body: the frame script enlarges a drawing into it; keep it as templates/proposal.html has it, only Close in the page\'s language');
  else if (!find(zoom, (n) => n.attrs.id === 'zoom-body').length) add('frame', 'the zoom dialog (dialog#zoom) holds no #zoom-body, where the frame script puts the enlarged drawing; keep it as templates/proposal.html has it');
  for (const n of find(root, (x) => x.tag === 'style' || x.tag === 'script')) {
    if (['frame', 'frame-look', 'draw', 'app-look', 'frame-js', 'answer-js'].includes(n.attrs.id)) continue;
    add('frame', `an extra <${n.tag}> block${n.attrs.id ? ` (#${clip(n.attrs.id)})` : ''}`);
  }

  // placeholders
  // Read from the tree: the shown text outside script and style blocks, comments left out, read whole so markup
  // inside a placeholder does not hide it, and each attribute value.
  const shown = new Set();
  for (const text of shownStrings(root)) for (const m of placeholders(text)) shown.add(m);
  for (const m of shown) add('text', `placeholder ${m.length > 80 ? `${m.slice(0, 60)}...${m.slice(-12)}` : m} left in the page`);
  checkText({ root, add });

  // sections
  const main = find(root, (n) => n.tag === 'main')[0] ?? root;
  const sections = main.children.filter((n) => typeof n !== 'string' && n.attrs.id && hasClass(n, 'sec'));
  const ids = sections.map((n) => n.attrs.id);
  for (const id of ids) if (!SECTION_ORDER.includes(id)) add('sections', `unknown section #${clip(id)}`);
  for (const id of REQUIRED_SECTIONS) if (!ids.includes(id)) add('sections', `required section #${id} is missing`);
  if (!ids.includes('map') && !ids.includes('overview')) add('sections', 'the page needs an overview, or a map of the screens');
  const known = ids.filter((id) => SECTION_ORDER.includes(id));
  const sorted = [...known].sort((a, b) => SECTION_ORDER.indexOf(a) - SECTION_ORDER.indexOf(b));
  if (known.join() !== sorted.join()) add('sections', `sections out of order: ${listOf(known)}; expected ${listOf(sorted)}`);
  const sectionById = new Map(sections.map((n) => [n.attrs.id, n]));
  const labels = optionLabels(sectionById.get('how'));
  checkTakeaways({ sections, spaceless: unspaced(root), lang: primaryLang(root), labels, add });

  // language: the page names the language it is written in; the English labels bind a page in English only
  const english = inEnglish(root);
  if (!find(root, (n) => n.tag === 'html' && norm(n.attrs.lang ?? '')).length) add('head', 'the page has no lang on <html>: the language the page is written in, the person\'s own');
  const lang = langOf(root);
  if (lang && !LANG_TAG.test(lang)) add('head', `the lang on <html> is not a language tag: ${snippet(lang)} (two or three letters, then optional parts joined by hyphens, as de or pt-BR)`);

  // top bar: the top bar's mark, the page title as the page's only h1, the page facts
  const topbar = find(root, (n) => hasClass(n, 'topbar'))[0];
  if (!topbar) add('head', 'no top bar (.topbar) before main with the title and the page facts');
  else {
    if (inside(topbar, (a) => a.tag === 'main')) add('head', 'the top bar (.topbar) sits before main, not inside it');
    const h1s = find(root, (n) => n.tag === 'h1');
    const title = find(topbar, (n) => n.tag === 'h1' && hasClass(n, 'topbar-title'))[0];
    if (!title || !(english ? /^Proposal: \S/ : /^[^:\uff1a]+(?:: |\uff1a ?)\S/).test(norm(textOf(title)))) add('head', `the title must read ${english ? '"Proposal: <page title>"' : '"<the word for proposal>: <page title>"'} (h1.topbar-title in the top bar)`);
    if (h1s.length !== 1) add('head', `${h1s.length} h1 elements; the top bar's title is the page's only h1`);
    const docTitle = find(root, (n) => n.tag === 'title')[0];
    if (title && (!docTitle || norm(textOf(docTitle)) !== norm(textOf(title)))) add('head', `the document <title> ${snippet(docTitle ? norm(textOf(docTitle)) : '')} differs from the h1 ${snippet(norm(textOf(title)))}`);
    if (!find(topbar, (n) => hasClass(n, 'topbar-meta')).length) add('head', 'the top bar has no page facts (.topbar-meta): page id, revision, date and the scope chip');
    const logo = find(topbar, (n) => hasClass(n, 'topbar-logo'));
    if (logo.length) add('head', 'the top bar carries a product mark (a .topbar-logo element); the proposal frame has no mark: remove it');
    else if (find(topbar, (n) => n.tag === 'svg' || n.tag === 'img').length) add('head', 'the top bar carries a mark (an svg or img in the top bar); the proposal frame has no product mark: remove it');
  }

  // head
  const head = sectionById.get('head');
  if (head) {
    const takeaway = find(head, (n) => hasClass(n, 'takeaway'))[0];
    if (!takeaway) add('head', 'no takeaway (.takeaway)');
    else {
      const t = norm(textOf(takeaway));
      if (sentenceFindings(unlabel(t, labels), unspaced(root), primaryLang(root))) add('head', 'the takeaway must be one sentence');
      if (words(t) > TAKEAWAY_MAX) add('head', `the takeaway runs ${words(t)} words; ${TAKEAWAY_MAX} at most`);
    }
    if (!find(head, (n) => hasClass(n, 'ask')).length) add('head', 'no ask (.ask) in the head');
    const disclaimer = find(head, (n) => hasClass(n, 'disclaimer'))[0];
    if (!disclaimer || !(english ? /drawings/i : /\S/).test(textOf(disclaimer))) add('head', 'no line saying these are drawings for deciding (.disclaimer)');
  }

  // options
  const how = sectionById.get('how');
  const screens = how ? find(how, (n) => n.tag === 'section' && hasClass(n, 'screen')) : [];
  const optionNodes = how ? find(how, (n) => hasClass(n, 'option')) : [];
  const withOptions = optionNodes.some((n) => n.attrs['data-option'] !== undefined);
  const optionIds = optionNodes.map((n) => n.attrs.id);
  if (new Set(optionIds).size !== optionIds.length) add('options', 'option ids repeat');
  if (withOptions) {
    if (optionNodes.length < 2 || optionNodes.length > 3) add('options', `${optionNodes.length} options; two or three, or one design`);
    for (const opt of optionNodes) {
      if (opt.attrs['data-option'] === undefined || opt.attrs.id !== `option-${opt.attrs['data-option']}`) add('options', `option #${clip(opt.attrs.id)} needs data-option and the id option-<letter>`);
      const dts = find(opt, (n) => n.tag === 'dt').map((n) => norm(textOf(n)));
      if (english) for (const label of ['Best for', 'Trade-off']) if (!dts.includes(label)) add('options', `option #${clip(opt.attrs.id)} has no ${snippet(label)}`);
      if (!english && find(opt, (n) => n.tag === 'dl' && hasClass(n, 'fields')).flatMap((dl) => find(dl, (n) => n.tag === 'dt' && norm(textOf(n)))).length < 2) add('options', `option #${clip(opt.attrs.id)} has fewer than two fields (dl.fields: what it is best for, its trade-off)`);
    }
    if (!sectionById.has('recommendation')) add('sections', 'with options the recommendation section is required');
  } else {
    if (!screens.length && (optionNodes.length !== 1 || optionNodes[0].attrs.id !== 'design')) add('options', 'one design needs exactly one .option with id "design" in #how');
    if (screens.length && optionNodes.length) add('options', 'with several screens and no options, each .screen holds its drawing directly');
    if (how && find(how, (n) => hasClass(n, 'fields')).length) add('options', 'one design has no option fields (Best for, Trade-off)');
    if (sectionById.has('recommendation')) add('sections', 'with one design there is no recommendation section');
  }

  // the logo defined once: one svg.brand-defs outside main holding symbol#brand-mark
  const defs = find(root, (n) => n.tag === 'svg' && hasClass(n, 'brand-defs'));
  const brandSymbol = defs.length === 1 ? find(defs[0], (n) => n.tag === 'symbol' && n.attrs.id === 'brand-mark')[0] ?? null : null;
  if (defs.length > 1) add('mark', `${defs.length} brand definitions (svg.brand-defs); the logo is defined once`);
  if (defs.length && inside(defs[0], (a) => a.tag === 'main')) add('mark', 'the logo definition (svg.brand-defs) sits right after <body>, outside main');
  if (defs.length === 1 && !brandSymbol) add('mark', 'svg.brand-defs holds no <symbol id="brand-mark">');
  // A browser draws the first element with the id, so a second symbol#brand-mark, in the definition or elsewhere, can stand in for the logo.
  const brandSymbols = find(root, (n) => n.tag === 'symbol' && n.attrs.id === 'brand-mark').length;
  if (brandSymbols > 1) add('mark', `${brandSymbols} <symbol id="brand-mark"> on the page; the logo is defined once, in svg.brand-defs`);
  // The nodes the drawing checks read (drawn), and the one set of exempt regions (exempt): the nodes of the logos the
  // logo checks read and matched, each checked on its own terms there. The colour and embed rules ask only this set: a
  // node in it is exempt from both, and a paint url(#id) outside it points only at an element outside it. It is
  // complete before checkEmbeds and checkColours run: the logo definition here, each .d-logo checkLogo reads in the
  // drawing loop below.
  const drawn = new Set();
  const exempt = new Set();
  if (brandSymbol) {
    checkBrandSymbol(defs[0], survey, add);
    for (const p of [defs[0], ...walk(defs[0])]) exempt.add(p);
  }
  // The nodes inside a .d-logo, by one walk in document order (a parent comes before its children): a walk up the
  // ancestors per node would grow with the square of the nesting depth. A structural question, not an exemption: the
  // drawing loop skips what lies in a logo it reads, and a use stands only in a .d-logo. A .d-logo outside a drawing is
  // in this set but no exempt region, so the colour and embed rules hold it.
  const inLogo = new Set();
  for (const n of walk(root)) if (inLogo.has(n.parent) || hasClass(n.parent, 'd-logo')) inLogo.add(n);
  // A browser draws the target of each <use>, so a chain of symbols using each other draws shapes without bound.
  // The cap holds only inside svg.brand-defs: outside it a use refers to the logo defined once and nothing else, and
  // inside it a use refers only to an id of that same definition, so every link of a chain lies within the cap.
  // The whole page is counted too: one use for each logo (.d-logo) and the cap inside the definition, nothing more.
  const uses = find(root, (n) => n.tag === 'use');
  const logos = find(root, (n) => hasClass(n, 'd-logo')).length;
  if (uses.length > logos + BRAND_USE_CAP) add('mark', `the page holds ${uses.length} <use> elements, more than the ${logos + BRAND_USE_CAP} its logos and the logo definition need (one in each .d-logo, ${BRAND_USE_CAP} in svg.brand-defs): a browser draws the target of each use`);
  // The element a use draws is the first one with its id, as a browser finds it.
  const firstById = new Map();
  for (const n of find(root, (x) => x.attrs.id !== undefined)) if (!firstById.has(`#${n.attrs.id}`)) firstById.set(`#${n.attrs.id}`, n);
  // Each subtree is walked once, however many uses refer to it: per use the walk would grow with the square of the page.
  const once = (cache, key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
  const idsIn = new Map();
  const holdsUse = new Map();
  // The logo definition a node lies in, by one walk up its ancestors against the set of definitions: per use a walk per
  // definition would grow with uses times definitions.
  const defSet = new Set(defs);
  const defOf = (node) => { for (let n = node.parent; n; n = n.parent) if (defSet.has(n)) return n; return undefined; };
  for (const u of uses) {
    const refs = ['href', 'xlink:href'].filter((k) => u.attrs[k] !== undefined).map((k) => u.attrs[k]);
    const shown = refs.length ? refs.map((r) => snippet(r)).join(' and ') : 'nothing';
    const home = defOf(u);
    if (home) {
      const ids = once(idsIn, home, () => new Set(find(home, (n) => n.attrs.id !== undefined).map((n) => `#${n.attrs.id}`)));
      if (refs.length !== 1 || !ids.has(refs[0])) add('mark', `a <use> in the logo definition (svg.brand-defs) refers to ${shown}; a use there refers only to an id defined in that same definition`);
    } else if (refs.length !== 1 || refs[0] !== '#brand-mark') add('mark', `a <use> refers to ${shown}; a use on the page refers only to the logo defined once (href="#brand-mark")`);
    else if (!inLogo.has(u)) add('mark', 'a <use> stands outside a logo (.d-logo) and the logo definition (svg.brand-defs); a use draws only the logo, inside a .d-logo');
    // What it draws may hold a use only inside the logo definition, where the cap holds every link of a chain.
    const target = refs.length === 1 ? firstById.get(refs[0]) : undefined;
    if (target && !defSet.has(target) && !defOf(target) && once(holdsUse, target, () => find(target, (n) => n.tag === 'use').length > 0)) add('mark', `a <use> refers to ${shown}, an element outside the logo definition (svg.brand-defs) that holds another <use>; uses of uses draw shapes without bound`);
  }

  // drawings and notes
  const drawings = find(main, (n) => n.tag === 'figure' && hasClass(n, 'drawing'));
  const drawingIds = new Set(drawings.map((d) => d.attrs.id));
  const drawingById = firstBy(drawings, (d) => d.attrs.id);
  const noteLists = find(main, (n) => n.tag === 'ol' && hasClass(n, 'notes'));
  // The hover script finds a pin, its note and its references by this number: the numbers it reads are in a drawing,
  // a notes list and a pin reference (a.pinref).
  const numbered = new Set([
    ...drawings.flatMap((d) => find(d, (x) => x.attrs['data-note'] !== undefined || x.attrs['data-n'] !== undefined)),
    ...noteLists.flatMap((l) => find(l, (x) => x.tag === 'li' && x.attrs['data-n'] !== undefined)),
    ...find(main, (x) => x.tag === 'a' && hasClass(x, 'pinref') && x.attrs['data-n'] !== undefined),
  ]);
  for (const n of numbered) {
    for (const key of ['data-note', 'data-n']) {
      const v = n.attrs[key];
      if (v !== undefined && !/^\d+$/.test(v)) add('pins', `<${clip(n.tag)} ${key}=${snippet(v)}>: a pin or note number is digits only`);
    }
  }
  const notesFor = firstBy(noteLists, (n) => n.attrs['data-for']);
  for (const [id, count] of countBy(noteLists, (n) => n.attrs['data-for'])) {
    if (id !== undefined && count > 1) add('pins', `${count === 2 ? 'two' : count} notes lists for #${clip(id)}; a drawing has one`);
  }
  for (const d of drawings) {
    if (!d.attrs.id) { add('pins', 'a drawing without an id'); continue; }
    const pins = find(d, (n) => n.attrs['data-note'] !== undefined).map((n) => n.attrs['data-note']);
    const pinSet = new Set();
    const dup = new Set();
    for (const p of pins) (pinSet.has(p) ? dup : pinSet).add(p);
    if (dup.size) add('pins', `#${clip(d.attrs.id)}: pin ${clip([...dup].join(', '))} used twice`);
    const list = notesFor.get(d.attrs.id);
    const notes = list ? find(list, (n) => n.tag === 'li').map((n) => n.attrs['data-n']) : [];
    const noteSet = new Set();
    const twice = new Set();
    for (const n of notes) (noteSet.has(n) && n !== undefined ? twice : noteSet).add(n);
    if (twice.size) add('pins', `#${clip(d.attrs.id)}: note ${clip([...twice].join(', '))} listed twice in its notes list`);
    for (const p of pinSet) if (!noteSet.has(p)) add('pins', `#${clip(d.attrs.id)}: pin ${clip(p)} has no note`);
    for (const n of notes) if (!pinSet.has(n)) add('pins', `#${clip(d.attrs.id)}: note ${clip(n)} has no pin`);
    const canvas = find(d, (n) => hasClass(n, 'canvas'))[0];
    const windows = canvas ? find(canvas, (n) => hasClass(n, 'd-app')) : [];
    if (!windows.length) add('drawing', `#${clip(d.attrs.id)}: no .canvas with a .d-app window`);
    const zoomOf = d.attrs['data-zoom-of'];
    if (zoomOf !== undefined) {
      const target = drawingById.get(zoomOf);
      if (!target || target.attrs['data-zoom-of'] !== undefined) add('drawing', `#${clip(d.attrs.id)}: zoom of ${snippet(zoomOf)}, which is not a full drawing`);
      for (const w of windows) if (!hasClass(w, 'd-app--zoom')) add('drawing', `#${clip(d.attrs.id)}: a zoom holds only .d-app--zoom windows`);
    } else {
      for (const w of windows) {
        if (hasClass(w, 'd-app--zoom')) add('drawing', `#${clip(d.attrs.id)}: a .d-app--zoom window outside a zoom (data-zoom-of)`);
        else if (!w.children.some((c) => typeof c !== 'string' && (hasClass(c, 'd-side') || hasClass(c, 'd-top')))) add('drawing', `#${clip(d.attrs.id)}: an app window without its navigation (.d-side or .d-top); a bare part is a zoom`);
      }
    }
    for (const n of canvas ? walk(canvas) : []) {
      drawn.add(n);
      if (inLogo.has(n)) continue;
      if (hasClass(n, 'd-logo')) {
        checkLogo(n, d.attrs.id, survey, add, brandSymbol);
        for (const p of walk(n)) exempt.add(p);
      }
      if (FORBIDDEN_IN_DRAWING.has(n.tag)) add('drawing', `#${clip(d.attrs.id)}: <${clip(n.tag)}> inside a drawing`);
      for (const c of classes(n)) if (!kitClasses.has(c)) add('drawing', `#${clip(d.attrs.id)}: class ${snippet(c)} is not in the drawing kit`);
      if (n.attrs.style !== undefined) {
        for (const decl of n.attrs.style.split(';').map((s) => s.trim()).filter(Boolean)) {
          const [prop, ...rest] = decl.split(':');
          if (!ALLOWED_STYLE_PROPS.has(prop.trim())) add('drawing', `#${clip(d.attrs.id)}: style sets ${snippet(prop.trim())}; only --cols, --w and --h`);
          else if (RAW_COLOUR.test(rest.join(':'))) add('drawing', `#${clip(d.attrs.id)}: raw colour in style ${snippet(decl)}`);
        }
      }
      for (const t of n.children) if (typeof t === 'string' && words(t) > 16) add('drawing', `#${clip(d.attrs.id)}: a text of ${words(t)} words; drawings carry labels, not paragraphs`);
    }
  }
  checkEmbeds({ root, drawn, exempt, add });
  checkColours({ root, drawn, exempt, firstById, add });
  for (const list of noteLists) {
    if (!drawingIds.has(list.attrs['data-for'])) add('pins', `notes list for ${snippet(list.attrs['data-for'])} has no drawing`);
    for (const li of find(list, (n) => n.tag === 'li')) {
      const label = find(li, (n) => n.tag === 'b')[0];
      if (!label) add('text', `note ${clip(li.attrs['data-n'])} of ${clip(list.attrs['data-for'])} has no bold label`);
      else if (words(textOf(label)) > 5) add('text', `note ${clip(li.attrs['data-n'])} of ${clip(list.attrs['data-for'])}: label ${snippet(norm(textOf(label)))} is longer than five words`);
      if (words(textOf(li)) > 36) add('text', `note ${clip(li.attrs['data-n'])} of ${clip(list.attrs['data-for'])} is longer than one line`);
    }
  }

  // overview
  const overview = sectionById.get('overview');
  if (overview) {
    const links = find(overview, (n) => n.tag === 'a' && hasClass(n, 'opt-link'));
    const mainIds = new Set(find(main, (n) => n.attrs.id !== undefined).map((n) => n.attrs.id));
    for (const link of links) {
      const target = fragment(link);
      if (!mainIds.has(target)) add('overview', `link to #${clip(target)}, which does not exist`);
      const mini = find(link, (n) => hasClass(n, 'mini'))[0];
      if (!mini) add('overview', `the link to #${clip(target)} holds no thumbnail (.mini)`);
      else if (!drawingIds.has(mini.attrs['data-mini-of'])) add('overview', `the thumbnail of #${clip(target)} shows ${snippet(mini.attrs['data-mini-of'])}, which is not a drawing`);
      else {
        // The card of an option (or of #design) shows a drawing of that option: swapped thumbnails would show B under A's name.
        const opt = optionNodes.find((o) => o.attrs.id === target);
        if (opt && !find(opt, (n) => n.tag === 'figure' && hasClass(n, 'drawing') && n.attrs.id === mini.attrs['data-mini-of']).length) add('overview', `the thumbnail of #${clip(target)} shows ${snippet(mini.attrs['data-mini-of'])}, which is not a drawing of #${clip(target)}`);
      }
      if (!find(link, (n) => hasClass(n, 'opt-name')).length) add('overview', `the link to #${clip(target)} holds no name (.opt-name)`);
    }
    const linksTo = countBy(links, hrefOf);
    for (const id of optionIds) {
      const count = linksTo.get(`#${id}`) ?? 0;
      if (count !== 1) add('overview', `#${clip(id)} has ${count} overview links; exactly one, the thumbnail with its name`);
    }
    // On a page in English the comparison is found by its label; in another language by its structure, a dl of the
    // overview with two terms or more (what is the same, what differs).
    const compares = english
      ? find(overview, (n) => n.tag === 'dt' && /same in every option/i.test(textOf(n))).length > 0
      : find(overview, (n) => n.tag === 'dl' && find(n, (t) => t.tag === 'dt' && norm(textOf(t))).length >= 2).length > 0;
    if (withOptions && !compares) add('overview','with options the overview marks "The same in every option" and "What differs"');
  }

  // strip: the same rows of every option side by side, above the overview links
  const strips = find(main, (n) => hasClass(n, 'strip'));
  if (withOptions) {
    const strip = overview ? find(overview, (n) => hasClass(n, 'strip'))[0] : undefined;
    if (!strip) add('strip', 'with options the overview starts with a side-by-side strip (.strip): the same rows cut from every option\'s drawing');
    else {
      const order = [...walk(overview)];
      const firstLink = order.findIndex((n) => hasClass(n, 'opt-link'));
      if (firstLink !== -1 && order.indexOf(strip) > firstLink) add('strip', 'the strip sits above the overview links');
      const cells = find(strip, (n) => n.attrs['data-strip-of'] !== undefined);
      const cellsOf = countBy(cells, (c) => c.attrs['data-strip-of']);
      for (const opt of optionNodes) {
        const own = new Set(find(opt, (n) => n.tag === 'figure' && hasClass(n, 'drawing') && n.attrs['data-zoom-of'] === undefined).map((n) => n.attrs.id));
        const mine = [...own].reduce((sum, id) => sum + (cellsOf.get(id) ?? 0), 0);
        if (mine !== 1) add('strip', `option #${clip(opt.attrs.id)} has ${mine} strip cells; exactly one, cut from its drawing`);
      }
      const fullById = firstBy(drawings.filter((x) => x.attrs['data-zoom-of'] === undefined), (x) => x.attrs.id);
      for (const c of cells) {
        const id = c.attrs['data-strip-of'];
        const d = fullById.get(id);
        if (!d) add('strip', `a strip cell of ${snippet(id)}, which is not a full drawing`);
        else if (!find(d, (n) => n.attrs['data-strip'] !== undefined).length) add('strip', `#${clip(id)} marks no region (data-strip) for the strip`);
        else if (inside(d, (a) => a.tag === 'details')) add('strip', `the strip cell of ${snippet(id)} shows a drawing inside a disclosure`);
      }
    }
  } else if (strips.length) add('strip', 'a strip compares options; with one design there is none');

  // built: one short line; the full list of reused components goes to CHOICE.md
  const built = sectionById.get('built');
  if (built) {
    const body = built.children.filter((c) => typeof c === 'string' || !/^h[1-6]$/.test(c.tag));
    const text = norm(body.map((c) => (typeof c === 'string' ? c : textOf(c))).join(' '));
    if (words(text) > 40 || find(built, (n) => n.tag === 'li').length) add('built', 'the "Built from what the app already has" part is one short line; the full list of components goes to CHOICE.md (Reuses)');
  }
  if (survey) checkAgainstSurvey({ look, declared, drawings, survey, spaceless: unspaced(root), add });
  const rec = sectionById.get('recommendation');
  if (rec) {
    for (const link of find(rec, (n) => n.tag === 'a')) {
      if (!optionIds.includes(fragment(link))) add('overview', `recommendation link ${clip(asWritten(link, 'href'))} is not an option`);
    }
  }
  // With options the overview and the recommendation each mark the recommended option once, and every mark on the
  // page names the same option: the answer block and the storyboard read it from these marks.
  if (withOptions) {
    const marks = find(main, (n) => hasClass(n, 'opt-link') && hasClass(n, 'recommended'));
    for (const [id, sec] of [['overview', overview], ['recommendation', rec]]) {
      if (!sec) continue;
      const count = marks.filter((m) => inside(m, (a) => a === sec)).length;
      if (count !== 1) add('overview', `#${clip(id)} marks ${count} options recommended (.opt-link.recommended); exactly one, the option the page suggests`);
    }
    const named = [...new Set(marks.map(hrefOf))];
    if (named.length > 1) add('overview', `the recommended marks (.opt-link.recommended) name different options: ${clip(named.join(', '))}; every mark names the one recommended option`);
  }
  checkAnswer({ root, tpl, sectionById, optionNodes, withOptions, english, folder, add });
  checkViews({ how, screens, optionNodes, add });
  const { guarantees } = checkParts({ root, main, sectionById, drawings, screens, how, add });
  const parts = { guarantees, flow: sectionById.has('flow'), storyboard: find(main, (n) => n.tag === 'ol' && hasClass(n, 'story')).length > 0, cue: find(main, (n) => n.tag === 'nav' && hasClass(n, 'cue')).length > 0 };
  // What CHOICE.md is compared against, read from the parts checked above: each option's name (its h3 "A. Table"
  // without the letter), the recommended letter (.opt-link.recommended), the open questions (li#q-N in #questions) and
  // the questions the answer block offers ready answers for (fieldset.ans-q data-q="N").
  const qSec = sectionById.get('questions');
  const answerSec = sectionById.get('answer');
  const recMark = find(main, (n) => hasClass(n, 'opt-link') && hasClass(n, 'recommended') && /^#option-[a-z]$/.test(hrefOf(n)))[0];
  const record = {
    // Names as a browser shows them, entities decoded once as in data-say: "Board &amp; status" is the name Board & status.
    names: new Map(withOptions ? optionNodes.map((o) => [o.attrs['data-option'], norm(decodeHtml(textOf(find(o, (n) => n.tag === 'h3')[0] ?? { children: [] }))).replace(/^[A-Z]\.\s+/, '')]) : []),
    recommended: withOptions && recMark ? hrefOf(recMark).slice(-1) : null,
    questions: qSec ? find(qSec, (n) => n.tag === 'li' && /^q-\d+$/.test(n.attrs.id ?? '')).map((n) => n.attrs.id.slice(2)) : [],
    answered: answerSec ? find(answerSec, (n) => n.tag === 'fieldset' && hasClass(n, 'ans-q') && /^\d+$/.test(n.attrs['data-q'] ?? '')).map((n) => n.attrs['data-q']) : [],
    // Each question's text without its .small notes (Touches, the reason), and each ready answer's suggested one: the label marked with a .tag.
    texts: new Map(qSec ? find(qSec, (n) => n.tag === 'li' && /^q-\d+$/.test(n.attrs.id ?? '')).map((n) => [n.attrs.id.slice(2), norm(proseOf(n, (x) => hasClass(x, 'small')))]) : []),
    suggested: new Map(answerSec ? find(answerSec, (n) => n.tag === 'fieldset' && hasClass(n, 'ans-q') && /^\d+$/.test(n.attrs['data-q'] ?? '')).map((g) => {
      const label = find(g, (n) => n.tag === 'label' && find(n, (t) => hasClass(t, 'tag') && norm(textOf(t))).length > 0)[0];
      return [g.attrs['data-q'], label ? norm(proseOf(label, (n) => hasClass(n, 'tag') || hasClass(n, 'small'))) : ''];
    }) : []),
    // Each question's note on the part it touches, without its label.
    touches: new Map(qSec ? find(qSec, (n) => n.tag === 'li' && /^q-\d+$/.test(n.attrs.id ?? '')).flatMap((n) => {
      const note = touchNote(n);
      return note !== undefined ? [[n.attrs.id.slice(2), note]] : [];
    }) : []),
    // Each ready answer group's answers as the record lists them: every label in order, the suggested one followed by
    // " (suggested)", joined by ", ".
    answers: new Map(answerSec ? find(answerSec, (n) => n.tag === 'fieldset' && hasClass(n, 'ans-q') && /^\d+$/.test(n.attrs['data-q'] ?? '')).map((g) => [g.attrs['data-q'],
      find(g, (n) => n.tag === 'label' && find(n, (x) => x.tag === 'input' && x.attrs.name === `q${g.attrs['data-q']}`).length > 0)
        .map((l) => `${norm(proseOf(l, (n) => hasClass(n, 'tag') || hasClass(n, 'small')))}${find(l, (t) => hasClass(t, 'tag') && norm(textOf(t))).length ? ' (suggested)' : ''}`).join(', ')]) : []),
  };
  return { findings, options: withOptions ? optionNodes.map((n) => n.attrs['data-option']) : [], parts, record };
}

// A ready answer that defers the decision instead of making it.
// "Skip" alone defers; "Skip the confirmation step" is a real answer. The skip form is read on the trimmed text with
// an anchored pattern, linear on a long run of spaces (security audit F2).
const DEFERS = /\b(?:not (?:yet )?decided|undecided|decide later|no answer|not sure|don'?t know|no preference|tbd|to be decided)\b/i;
const notDecided = (text) => DEFERS.test(text) || /^skip(?:ped)?\s*[.!]?$/i.test(asciiTrim(text));
/** The words the page's scripts write, from the answer form's data-phrase-*, and the places each must keep for the script to fill. */
const PHRASES = { choose: ['{subject}', '{letter}', '{name}'], answer: ['{subject}', '{answer}'], questions: [], changes: ['{changes}'], none: [], copied: [], failed: [], 'wide-part': [] };
const DESIGN_PICKS = [{ value: 'build', name: 'Build it as drawn', say: 'build it as drawn' }, { value: 'change', name: 'Change it first', say: 'change it first, as written under Changes' }];

/**
 * The answer block (references/page-parts.md, "Answer block"): every ask links
 * to it; it names the page, offers the page's options and every open question
 * with ready answers, the suggested ones checked, each with a full sentence to
 * copy, plus the changes and the Copy button.
 */
function checkAnswer({ root, tpl, sectionById, optionNodes, withOptions, english, folder, add }) {
  for (const ask of find(root, (n) => hasClass(n, 'ask'))) {
    if (!find(ask, (n) => n.tag === 'a' && hrefOf(n) === '#answer').length) add('answer', `the ask ${snippet(norm(textOf(ask)).slice(0, 50))} does not link to the answer block (<a href="#answer">)`);
  }
  const spaceless = unspaced(root);
  const sec = sectionById.get('answer');
  const form = sec ? find(sec, (n) => n.tag === 'form' && n.attrs.id === 'answer-form' && hasClass(n, 'answer'))[0] : undefined;
  if (!form) { add('answer', 'no answer block (form#answer-form.answer in #answer) with the option, the open questions, the changes and Copy answer'); return; }
  const meta = find(root, (n) => hasClass(n, 'topbar-meta'))[0];
  const [pageId, revision] = meta ? find(meta, (n) => n.tag === 'code').map((n) => norm(textOf(n))) : [];
  // In a folder check the page names its folder: a page copied from r1 into r2 (references/revise.md) and left
  // naming r1 would have Copy answer name the old revision.
  if (folder && (pageId !== folder.pageId || revision !== folder.revision)) add('revision', `the page facts name page ${snippet(pageId ?? '')}, revision ${snippet(revision ?? '')}, but the page lies in ${clip(folder.pageId)}/${clip(folder.revision)}: a copied page names its own folder`);
  const subject = form.attrs['data-subject'] ?? '';
  const want = folder ?? { pageId, revision };
  // Each name is a whole token: account-settings-v2 does not name account-settings, nor r12 r1.
  const names = english ? [`page ${want.pageId}`, `revision ${want.revision}`] : [want.pageId, want.revision];
  if (want.pageId && want.revision && !names.every((x) => wholeToken(subject, x))) add('answer', `data-subject ${snippet(subject)} does not name page ${clip(want.pageId)} and revision ${clip(want.revision)} as ${folder ? 'its folder' : 'the top bar'} does`);
  // The scripts' own words: English by default, so a page in another language gives each one in its language,
  // never the skeleton's English left as it was.
  const tplForm = find(tpl, (n) => n.tag === 'form' && n.attrs.id === 'answer-form')[0];
  for (const [key, places] of Object.entries(PHRASES)) {
    const words = norm(form.attrs[`data-phrase-${key}`] ?? '');
    if (!words) { if (!english) add('answer', `the answer form has no words in data-phrase-${key}: the script writes them, so give them in the page's language`); continue; }
    if (!english && words === norm(tplForm?.attrs[`data-phrase-${key}`] ?? '')) add('answer', `data-phrase-${key} keeps the skeleton's English ${snippet(words)} on a page not in English; write it in the page's language`);
    for (const place of places) if (!words.includes(place)) add('answer', `data-phrase-${key} leaves out ${place}, the place the script fills in`);
  }
  const groups = find(form, (n) => n.tag === 'fieldset' && hasClass(n, 'ans-q'));
  for (const g of groups) if (!g.children.some((c) => typeof c !== 'string' && c.tag === 'legend' && norm(textOf(c)))) add('answer', `the group ${snippet(g.attrs['data-q'] ?? '')} has no legend`);
  // An input's type as a browser reads it: entities decoded, ASCII letters in any case (type="RADIO" and type="radi&#111;"
  // are radios of their group). Copy answer reads the checked radio of each group, so an input of an answer group that
  // is no radio (a checkbox matches :checked too) is refused, never passed over.
  const inputType = (n) => (n.attrs.type ?? '').replace(/[A-Z]+/g, (x) => x.toLowerCase());
  for (const g of groups) {
    for (const n of find(g, (x) => x.tag === 'input' && inputType(x) !== 'radio')) add('answer', `the answer group ${snippet(g.attrs['data-q'] ?? '')} holds an <input type=${snippet(inputType(n))} name=${snippet(n.attrs.name ?? '')}>, which is not a radio: a ready answer is a radio, and Copy answer reads only the radios`);
  }
  // A browser puts every radio of a name into one group wherever it stands in the form, the last checked wins, and the
  // answer script reads the checked one of the form: an input named option or q<N> anywhere on the page stands in its
  // own group's fieldset in the answer form, or it is refused. The name is read decoded, as the browser reads it.
  for (const n of find(root, (x) => x.tag === 'input' && /^(?:option|q\d+)$/.test(x.attrs.name ?? ''))) {
    const q = n.attrs.name === 'option' ? 'option' : n.attrs.name.slice(1);
    const own = [...ancestors(n)].find((a) => a.tag === 'fieldset' && hasClass(a, 'ans-q'));
    if (!own || own.attrs['data-q'] !== q || !inside(own, (a) => a === form)) add('answer', `an <input name=${snippet(n.attrs.name)}> stands outside the answer group ${snippet(q)}: a browser makes one group of the radios of a name across the form, and Copy answer reads its checked one, so a ready answer stands in its own group's fieldset only`);
  }
  const picksOf = (g, name) => find(g, (n) => n.tag === 'input' && inputType(n) === 'radio' && n.attrs.name === name).map((input) => {
    const label = [...ancestors(input)].find((a) => a.tag === 'label');
    return {
      input,
      text: label ? norm(proseOf(label, (n) => hasClass(n, 'tag') || hasClass(n, 'small'))) : '',
      name: label ? norm(decodeHtml(textOf(find(label, (n) => n.tag === 'b')[0] ?? { children: [] }))) : '',
      suggested: !!label && find(label, (n) => hasClass(n, 'tag') && (english ? norm(textOf(n)) === 'suggested' : norm(textOf(n)) !== '')).length > 0,
      checked: input.attrs.checked !== undefined,
    };
  });
  const oneChecked = (picks, sug) => sug.checked && picks.filter((p) => p.checked).length === 1;

  // the option
  const optGroup = groups.find((g) => g.attrs['data-q'] === 'option');
  if (!optGroup) add('answer', 'no "Which option?" group (fieldset data-q="option")');
  else {
    const picks = picksOf(optGroup, 'option');
    // The visible names decoded with the rules data-say is read by, so a name holding "&amp;" compares with its data-say.
    const want = withOptions ? optionNodes.map((o) => ({ value: (o.attrs['data-option'] ?? '').toUpperCase(), name: norm(decodeHtml(textOf(find(o, (n) => n.tag === 'h3')[0] ?? { children: [] }))) })) : DESIGN_PICKS;
    const have = picks.map((p) => ({ value: p.input.attrs.value ?? '', name: p.name, say: norm(p.input.attrs['data-say'] ?? '') }));
    // On a page in another language the two cards of one design are named in that language: their values bind, a
    // name and a data-say. Copy answer writes the checked card's data-say, so every card carries one.
    const named = (w, h) => (english || withOptions ? w.name === h.name : h.name !== '');
    const said = (w, h) => (withOptions ? `${w.value}. ${h.say}` === w.name : english ? h.say === w.say : h.say !== '');
    const same = want.length === have.length && want.every((w, i) => w.value === have[i].value && named(w, have[i]) && said(w, have[i]));
    const show = (xs) => listOf(xs.map((x) => `${clip(x.value)} ${snippet(x.name)}${x.say === undefined ? '' : ` say ${snippet(x.say)}`}`)) || 'none';
    if (!same) add('answer', `the options of the answer block (${show(have.map((h) => ({ value: h.value, name: h.name, say: h.say })))}) differ from the page's (${show(want.map((w) => (english && w.say ? { value: w.value, name: w.name, say: w.say } : w)))})`);
    // As with the phrases: a card of one design on a page in another language says its answer in that language.
    if (!english && !withOptions) {
      for (const h of have) {
        const skeleton = DESIGN_PICKS.find((w) => w.value === h.value)?.say;
        if (skeleton && h.say === skeleton) add('answer', `the card ${clip(h.value)}'s data-say keeps the skeleton's English ${snippet(skeleton)} on a page not in English; write it in the page's language`);
      }
    }
    const sug = picks.filter((p) => p.suggested);
    if (sug.length !== 1) add('answer', `"Which option?" marks ${sug.length} options suggested; exactly one, the recommended one`);
    else {
      if (!oneChecked(picks, sug[0])) add('answer', `the suggested option ${clip(asWritten(sug[0].input, 'value'))} is not the one checked`);
      const rec = find(root, (n) => hasClass(n, 'opt-link') && hasClass(n, 'recommended') && /^#option-[a-z]$/.test(hrefOf(n)))[0];
      const letter = rec ? hrefOf(rec).slice(-1).toUpperCase() : null;
      if (letter && sug[0].input.attrs.value !== letter) add('answer', `the suggested option ${clip(asWritten(sug[0].input, 'value'))} is not the recommended option ${clip(letter)}`);
    }
  }

  // the open questions
  const qSec = sectionById.get('questions');
  const items = qSec ? find(qSec, (n) => n.tag === 'li' && /^q-\d+$/.test(n.attrs.id ?? '')) : [];
  const pageQs = items.map((n) => n.attrs.id.slice(2));
  const blockQs = groups.filter((g) => g.attrs['data-q'] !== 'option');
  const asked = new Set(blockQs.map((g) => g.attrs['data-q']));
  const itemOf = firstBy(items, (x) => x.attrs.id.slice(2));
  for (const n of pageQs) if (!asked.has(n)) add('answer', `open question ${clip(n)} is not in the answer block (fieldset data-q=${snippet(n)})`);
  // CHOICE.md carries the note in round brackets, so a bracket inside it could not be told from the end of the record's.
  for (const li of items) if (touchNote(li) === null) add('questions', `open question ${clip(li.attrs.id.slice(2))} has a note on the part it touches without a "Label: text" form; write it as "Touches: ..." (the label in the page's language)`);
  for (const li of items) if (touchNote(li) === '') add('questions', `open question ${clip(li.attrs.id.slice(2))} has a note on the part it touches with nothing after its label; name the part it touches after "Touches:" (the label in the page's language)`);
  for (const li of items) if (/[()]/.test(touchNote(li) ?? '')) add('questions', `open question ${clip(li.attrs.id.slice(2))} has round brackets in its note on the part it touches, which CHOICE.md cannot record; reword the note without them`);
  for (const g of blockQs) {
    const n = g.attrs['data-q'] ?? '';
    if (!itemOf.has(n)) { add('answer', `the answer block asks question ${snippet(n)}, which the open questions do not have (#q-${clip(n)})`); continue; }
    const picks = picksOf(g, `q${n}`);
    if (picks.length < 2 || picks.length > 4) add('answer', `question ${clip(n)} has ${picks.length} ready answer(s) (radios named q${clip(n)}); two to four`);
    const sug = picks.filter((p) => p.suggested);
    if (sug.length !== 1) add('answer', `question ${clip(n)} marks ${sug.length} answers suggested; exactly one`);
    else if (!oneChecked(picks, sug[0])) add('answer', `the suggested answer of question ${clip(n)} is not the one checked`);
    for (const p of picks) {
      const say = norm(p.input.attrs['data-say'] ?? '');
      if (wordsFor(say, spaceless) < 5) add('answer', `the answer ${snippet(p.text)} of question ${clip(n)} has ${say ? 'a data-say of fewer than five words' : 'no data-say'}; write the full sentence the copied answer carries`);
      if (notDecided(p.text) || notDecided(p.input.attrs.value ?? '')) add('answer', `the answer ${snippet(p.text)} of question ${clip(n)} is a "not decided" placeholder; offer real answers and pick the suggested one`);
    }
    const li = itemOf.get(n);
    if (!find(li, (x) => hasClass(x, 'why') && wordsFor(textOf(x), spaceless) >= 3).length) add('answer', `open question ${clip(n)} gives no reason for its suggested answer (.why)`);
  }

  // the changes, the text and the Copy button
  if (!find(form, (n) => n.tag === 'textarea' && n.attrs.name === 'changes' && inside(n, (a) => a.tag === 'label')).length) add('answer', 'no "Anything to change?" textarea (name="changes") inside its label');
  for (const id of ['answer-text', 'answer-copy', 'answer-state']) if (!find(form, (n) => n.attrs.id === id).length) add('answer', `the answer block has no #${id}`);
}

/**
 * An open question's note on the part it touches: the first .small of li#q-N that is not its .why, without the label
 * up to the first colon ("Touches:" in English, the page's own word in another language). Undefined when the question
 * has no note; null when the note has no colon.
 */
const touchNote = (li) => {
  const note = find(li, (x) => hasClass(x, 'small') && !hasClass(x, 'why'))[0];
  if (!note) return undefined;
  const m = /^[^:：]+[:：](.*)$/.exec(norm(textOf(note)));
  return m ? norm(m[1]) : null;
};

// Page and record text is looked for with indexOf and checked around with fixed patterns; no pattern is built from it.
/** Each index where text holds part, left to right. */
function* indexesOf(text, part) {
  for (let at = text.indexOf(part); at !== -1; at = at < text.length ? text.indexOf(part, at + 1) : -1) yield at;
}
const TOKEN_CHAR = /[\w-]/;
/** text holds token whole: no letter, digit, "_" or "-" right before or after it. */
const wholeToken = (text, token) => {
  for (const at of indexesOf(text, token)) if (!TOKEN_CHAR.test(text[at - 1] ?? '') && !TOKEN_CHAR.test(text[at + token.length] ?? '')) return true;
  return false;
};
const WORD_CHAR = /\w/;
const COLON_AFTER = /\s*:/y;
/** text names the revision rev ("r1") as the line before a change list does: no word character before it, then a colon. */
const namesBefore = (text, rev) => {
  for (const at of indexesOf(text, rev)) {
    if (WORD_CHAR.test(text[at - 1] ?? '')) continue;
    COLON_AFTER.lastIndex = at + rev.length;
    if (COLON_AFTER.test(text)) return true;
  }
  return false;
};

// A glossary term is looked for in prose word by word; no pattern is built from page text. The answers are those of
// the earlier pattern: the term's white-space runs as \s+, case-insensitive with Unicode case folding (the "iu"
// flags), no letter or digit right before it, an optional "s" or "es" after it, then no letter or digit. That
// pattern cost the term's length times the text's and threw "Stack overflow" on a term of about 4000 words.
/** Two characters are the same under the case folding of an "iu" pattern: a backreference compares them so. */
const FOLD_SAME = /^([^])\1$/iu;
/** A character a letter or digit may not touch: the earlier pattern's [^\p{L}\p{N}] with its "iu" flags. */
const TERM_EDGE = /^[^\p{L}\p{N}]$/iu;
const sameChar = (a, b) => a === b || FOLD_SAME.test(a + b);
/** Text as words, each an array of code points, split at the white space \s matches. */
const termWords = (text) => text.split(/\s+/).filter(Boolean).map((w) => Array.from(w));
/** word holds part at index at, character by character. */
const holds = (word, at, part) => at >= 0 && at + part.length <= word.length && part.every((c, i) => sameChar(word[at + i], c));
/** The term may end at index at of word: then "", "s" or "es", then the word's end or an edge character. */
const termEnds = (word, at) => ['', 's', 'es'].some((tail) => holds(word, at, [...tail]) && (at + tail.length === word.length || TERM_EDGE.test(word[at + tail.length])));
/** The term may start at index at of word: the word's start (white space or the text's start before it) or after an edge character. */
const termStarts = (word, at) => at === 0 || TERM_EDGE.test(word[at - 1]);
/** words (termWords of the prose) hold term (termWords of the term), as the earlier pattern found it. */
function holdsTerm(words, term) {
  const k = term.length;
  if (!k) return false;
  const [first] = term;
  const last = term[k - 1];
  for (let j = 0; j + k <= words.length; j += 1) {
    const w = words[j];
    if (k === 1) {
      for (let at = 0; at + first.length <= w.length; at += 1) if (termStarts(w, at) && holds(w, at, first) && termEnds(w, at + first.length)) return true;
      continue;
    }
    // The first part ends its word and the last starts its word; the parts between are whole words.
    const at = w.length - first.length;
    if (!(holds(w, at, first) && termStarts(w, at))) continue;
    let middle = true;
    for (let i = 1; i < k - 1 && middle; i += 1) middle = words[j + i].length === term[i].length && holds(words[j + i], 0, term[i]);
    if (middle && holds(words[j + k - 1], 0, last) && termEnds(words[j + k - 1], last.length)) return true;
  }
  return false;
}
const ancestors = function* (node) { for (let n = node.parent; n; n = n.parent) yield n; };
const inside = (node, pred) => { for (let n = node.parent; n; n = n.parent) if (pred(n)) return true; return false; };

/** The markup of a node as the check sees it, for comparing an inlined mark with the survey's. */
function serialize(node) {
  if (typeof node === 'string') return node.trim();
  const attrs = Object.entries(node.attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
  return `<${node.tag}${attrs}>${node.children.map(serialize).join('')}</${node.tag}>`;
}

const BRAND_USE_NODE = serialize(parseHtml(BRAND_USE).children.find((c) => typeof c !== 'string'));

/** Clean elements and attributes only, no text: an inlined mark or the logo's one definition. */
function checkClean(mark, at, add) {
  for (const n of [mark, ...walk(mark)]) {
    if (!SVG_ELEMENTS.has(n.tag)) add('mark', `${at} holds <${clip(n.tag)}>, which an inlined mark may not`);
    for (const k of Object.keys(n.attrs)) {
      // safeSvgValue decodes once itself, so it gets the value as written (the first of equal names, as in attrs).
      const v = n.list.find(([name]) => name === k)[1];
      if (!SVG_ATTRIBUTES.has(k) && !(n === mark && n.tag === 'svg' && k === 'class')) add('mark', `${at} carries the attribute ${clip(k)}, which an inlined mark may not`);
      else if (!safeSvgValue(k, v)) add('mark', `${at} carries ${clip(k)}=${snippet(v)}, which points outside the page or runs code`);
    }
    for (const t of n.children) if (typeof t === 'string' && t.trim()) add('mark', `${at} holds text`);
  }
}

/**
 * The most <use> elements the logo definition may hold: a browser draws the target of each use, so uses of uses across
 * nested levels grow as a power of the depth; the check holds the cap itself, also when no look file lies beside the page.
 */
const BRAND_USE_CAP = 16;

/** The logo defined once: clean, within the cap of <use> elements, and with a look file beside the page the look file's own (brandDefs). */
function checkBrandSymbol(defsSvg, survey, add) {
  // The whole definition svg is checked, not just the symbol's parent: a symbol nested in a
  // <g> would otherwise leave its siblings and the svg's own attributes unchecked.
  const symbol = find(defsSvg, (n) => n.tag === 'symbol' && n.attrs.id === 'brand-mark')[0];
  checkClean(defsSvg, 'the logo definition (svg.brand-defs)', add);
  const uses = find(defsSvg, (n) => n.tag === 'use').length;
  if (uses > BRAND_USE_CAP) add('mark', `the logo definition (svg.brand-defs) holds ${uses} <use> elements, more than the ${BRAND_USE_CAP} allowed: a browser draws the target of each use, so uses of uses draw shapes without bound`);
  if (survey && 'brandDefs' in survey) {
    // The whole definition svg is compared, not just the symbol: a gradient or a pattern beside the symbol would paint
    // the page's svgs a colour of its own through url(#id).
    const theirs = survey.brandDefs ? parseHtml(survey.brandDefs).children.find((c) => typeof c !== 'string') ?? null : null;
    if (!theirs) add('mark', 'the look file defines no logo (brandDefs is null); remove svg.brand-defs and paste brandHtml');
    else if (serialize(defsSvg) !== serialize(theirs)) add('mark', 'the logo definition differs from the look file\'s brandDefs; paste it as it is');
  } else {
    const kids = defsSvg.children.filter((c) => typeof c !== 'string');
    if (kids.length !== 1 || kids[0] !== symbol) add('mark', 'the logo definition (svg.brand-defs) holds more than <symbol id="brand-mark">; with no look file beside the page it holds only the symbol');
  }
}

/** A logo: a use of the logo defined once, one svg of clean elements and attributes, or one img with a small data: image; the look file's own mark when known. */
function checkLogo(logo, id, survey, add, brandSymbol = null) {
  const kids = logo.children.filter((c) => typeof c !== 'string' || c.trim());
  const at = `#${clip(id)}: the logo (.d-logo)`;
  if (kids.length !== 1 || typeof kids[0] === 'string' || !['svg', 'img'].includes(kids[0].tag)) { add('mark', `${at} holds one svg or one img and nothing else`); return; }
  const mark = kids[0];
  if (find(mark, (n) => n.tag === 'use').length) {
    if (serialize(mark) !== BRAND_USE_NODE) add('mark', `${at} refers to something other than the logo defined once; paste brandHtml as it is`);
    else if (!brandSymbol) add('mark', `${at} refers to #brand-mark, but the page does not define it; paste the look file's brandDefs once right after <body>`);
    return;
  }
  if (mark.tag === 'svg' && survey?.brandDefs) { add('mark', `${at} inlines the logo again; define it once (brandDefs) and paste brandHtml, which refers to it`); return; }
  if (mark.tag === 'img') {
    const src = mark.attrs.src ?? '';
    const m = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(src);
    if (!m) add('mark', `${at} img is not a data: png, jpeg, gif or webp image`);
    else if (Buffer.from(m[2], 'base64').length > RASTER_CAP) add('mark', `${at} image is over the ${RASTER_CAP} byte cap; draw the accent square instead`);
  } else checkClean(mark, at, add);
  const want = survey?.brandMark;
  if (want) {
    const theirs = want.kind === 'svg' ? want.svg : want.kind === 'raster' ? `<img src="${want.src}" alt="">` : null;
    const theirNode = theirs === null ? null : parseHtml(theirs).children.find((c) => typeof c !== 'string');
    if (theirs === null) add('mark', `${at}: the look file draws no logo (brandMark ${want.kind}); use its brandHtml`);
    else if (!theirNode) add('mark', `${at}: the look file's brandMark holds no element to compare with; write the look file again`);
    else if (serialize(mark) !== serialize(theirNode)) add('mark', `${at} differs from the mark the look file gives (brandMark); paste its brandHtml as it is`);
  }
}

/**
 * An svg paint value outside the exempt regions: none, currentColor, url(#id) of an element of this page outside them
 * (exempt), or var() of a frame colour variable. A logo paints its own colours, so a paint server in it would give an
 * svg outside the logo a colour of its own.
 */
function paintFits(value, firstById, exempt) {
  const v = asciiTrim(value);
  if (/^(?:none|currentcolor)$/i.test(v)) return true;
  const url = PAINT_URL.exec(v);
  if (url) {
    const target = firstById.get(`#${url[2]}`);
    return target !== undefined && !exempt.has(target);
  }
  const m = PAINT_VAR.exec(v);
  return m !== null && FRAME_COLOUR_VARS.includes(m[1]);
}

/**
 * The colour rule where a drawing's own checks do not reach: the frame and the drawing kit give every colour on the
 * page. <font> and the old HTML colour attributes are findings anywhere, inside drawings too. An svg paints only with
 * what paintFits allows (a gradient or a pattern of the page is itself under the rule: stop-color, flood-color,
 * lighting-color, and fill and stroke inside a pattern, marker, mask or filter); the exempt regions are the exception (exempt), each logo checked on its own terms where it is read. A
 * style attribute the drawing checks did not read (drawn) holds what one inside a drawing holds: --cols, --w and --h,
 * with no raw colour. Values are read decoded (attrs), findings quote them as written.
 */
function checkColours({ root, drawn, exempt, firstById, add }) {
  for (const n of walk(root)) {
    const at = `<${clip(svgName(n.tag))}>`;
    if (n.ns === 'html' && n.tag === 'font') add('colour', `${at} sets a colour and type of its own; write the text without it, the frame gives the page its colours`);
    else if (n.ns === 'html') {
      for (const k of HTML_COLOUR_ATTRS) if (n.attrs[k] !== undefined) add('colour', `${at} carries ${k}=${snippet(asWritten(n, k))}, which paints a colour or a background of its own; remove it, the frame gives the page its colours`);
    } else if (n.ns === 'svg' && !exempt.has(n)) {
      for (const k of SVG_PAINT_ATTRS) if (n.attrs[k] !== undefined && !paintFits(n.attrs[k], firstById, exempt)) add('colour', `${at} paints ${k}=${snippet(asWritten(n, k))}; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))`);
    }
    if (n.attrs.style !== undefined && !drawn.has(n)) {
      for (const decl of n.attrs.style.split(';').map((s) => s.trim()).filter(Boolean)) {
        const [prop, ...rest] = decl.split(':');
        if (!ALLOWED_STYLE_PROPS.has(prop.trim())) add('colour', `${at} style sets ${snippet(prop.trim())} outside a drawing; a style attribute sets only --cols, --w and --h`);
        else if (RAW_COLOUR.test(rest.join(':'))) add('colour', `${at} raw colour in style ${snippet(decl)}`);
      }
    }
  }
}

/** The elements that embed an image or another document; an svg image and feImage as the check reads them, lowercased. */
const EMBEDS = new Set(['img', 'picture', 'source', 'video', 'audio', 'canvas', 'object', 'embed', 'iframe', 'image', 'feimage']);

/**
 * Outside a logo and a drawing a page embeds no image and no other document: no img (a data: image included),
 * picture, source, video, audio, canvas, object, embed, iframe, svg image or feImage, and no use whose reference is
 * not to this page. Inside a drawing (drawn) the drawing's own checks read them; an exempt region (exempt) is checked on
 * its own terms. A .d-logo outside a drawing is no logo the checks read, as for the colour rule, so it is held here too.
 */
function checkEmbeds({ root, drawn, exempt, add }) {
  for (const n of walk(root)) {
    if (drawn.has(n) || exempt.has(n)) continue;
    const foreignUse = n.tag === 'use' && ['href', 'xlink:href'].some((k) => n.attrs[k] !== undefined && !n.attrs[k].startsWith('#'));
    if (EMBEDS.has(n.tag) || foreignUse) add('external', `<${clip(n.tag)}> embeds an image or another document outside a logo (.d-logo) and a drawing; the page draws its pictures, the app's own logo goes in .d-logo`);
  }
}

/** A full drawing's view: phone when its window is .d-app--phone, desktop otherwise; null for a zoom. */
const viewOf = (fig) => {
  if (fig.attrs['data-zoom-of'] !== undefined) return null;
  const windows = find(fig, (n) => hasClass(n, 'd-app') && !hasClass(n, 'd-app--zoom'));
  if (!windows.length) return null;
  return windows.every((w) => hasClass(w, 'd-app--phone')) ? 'phone' : 'desktop';
};

/**
 * Mobile first: every option, every screen without options and the one design
 * shows a phone drawing of its own, then a desktop drawing; a phone drawing is
 * never inside a disclosure; all options show the same views.
 */
function checkViews({ how, screens, optionNodes, add }) {
  if (!how) return;
  const units = [...optionNodes, ...screens.filter((s) => !find(s, (n) => hasClass(n, 'option')).length)];
  const viewsOf = new Map();
  for (const unit of units) {
    const name = `${hasClass(unit, 'screen') ? 'screen' : 'option'} #${clip(unit.attrs.id)}`;
    const figs = find(unit, (n) => n.tag === 'figure' && hasClass(n, 'drawing')).map((f) => ({ f, view: viewOf(f) })).filter((x) => x.view);
    const phones = figs.filter((x) => x.view === 'phone');
    const desktops = figs.filter((x) => x.view === 'desktop');
    if (!phones.length) add('views', `${name} has no phone drawing (a .d-app--phone figure of its own); a phone view comes first, then the desktop`);
    if (!desktops.length) add('views', `${name} has no desktop drawing`);
    if (phones.length && desktops.length && figs.indexOf(phones[0]) > figs.indexOf(desktops[0])) add('views', `${name}: the phone drawing comes after the desktop one; the phone comes first`);
    for (const { f } of phones) if (inside(f, (a) => a.tag === 'details')) add('views', `${name}: the phone drawing #${clip(f.attrs.id)} is inside a disclosure; a phone view is never secondary`);
    viewsOf.set(unit, [...new Set(figs.map((x) => x.view))].sort().join('+') || 'none');
  }
  const optionViews = new Set(optionNodes.map((o) => viewsOf.get(o)));
  if (optionViews.size > 1) add('views', `options differ in which views they show (${listOf(optionNodes.map((o) => `#${clip(o.attrs.id)}: ${viewsOf.get(o)}`))}); show every option the same way`);
}

/** The parts of references/page-parts.md: thumbnails, map, chips, disclosures, glossary, tips, paths, data lines, mapping, revision. */
function checkParts({ root, main, sectionById, drawings, screens, how, add }) {
  const english = inEnglish(root);
  const byId = new Map(find(root, (n) => n.attrs.id).map((n) => [n.attrs.id, n]));
  const full = new Map(drawings.filter((d) => d.attrs['data-zoom-of'] === undefined).map((d) => [d.attrs.id, d]));
  const pinsOf = (d) => new Set(find(d, (n) => n.attrs['data-note'] !== undefined).map((n) => n.attrs['data-note']));

  // thumbnail
  for (const mini of find(main, (n) => hasClass(n, 'mini'))) {
    const id = mini.attrs['data-mini-of'];
    const target = full.get(id);
    if (!target) add('thumbnail', `a thumbnail of ${snippet(id ?? '')}, which is not a full drawing`);
    else if (inside(target, (a) => a.tag === 'details')) add('thumbnail', `the thumbnail of ${snippet(id)} shows a drawing inside a disclosure`);
  }

  // map
  const map = sectionById.get('map');
  if (screens.length > 1 && !map) add('map', `${screens.length} screens and no map (#map)`);
  if (map) {
    const nodes = find(map, (n) => n.tag === 'a' && hasClass(n, 'map-node'));
    if (nodes.length < 2) add('map', 'a map shows two screens or more');
    const screenById = new Map(screens.map((s) => [s.attrs.id, s]));
    for (const node of nodes) {
      const target = fragment(node);
      const screen = screenById.get(target);
      if (!screen) add('map', `map node #${clip(target)} is not a screen (.screen in #how)`);
      const minis = find(node, (n) => hasClass(n, 'mini'));
      if (!minis.length) add('map', `map node #${clip(target)} holds no thumbnail (.mini)`);
      // Each node's thumbnail shows the screen it links: a full drawing inside that screen's section, so two nodes
      // cannot swap their thumbnails unnoticed.
      for (const mini of minis) {
        const drawing = full.get(mini.attrs['data-mini-of']);
        if (screen && drawing && !inside(drawing, (a) => a === screen)) add('map', `map node #${clip(target)} shows ${snippet(mini.attrs['data-mini-of'])}, a drawing outside that screen; its thumbnail shows the screen it links`);
      }
      if (!find(node, (n) => hasClass(n, 'map-name')).length) add('map', `map node #${clip(target)} holds no name (.map-name)`);
    }
    const nodesTo = countBy(nodes, hrefOf);
    for (const s of screens) {
      const count = nodesTo.get(`#${s.attrs.id}`) ?? 0;
      if (count !== 1) add('map', `screen #${clip(s.attrs.id)} has ${count} map nodes; exactly one`);
    }
    if (!find(map, (n) => hasClass(n, 'map-key') && norm(textOf(n))).length) add('map', 'no line saying what the arrows mean (.map-key)');
  }

  // chips: a scope chip sits in a heading or in the top bar's page facts and gives its state to its section (the top bar's: the page)
  const isScope = (chip) => inside(chip, (a) => /^h[1-4]$/.test(a.tag) || hasClass(a, 'topbar-meta'));
  const owner = (n) => [...ancestors(n)].find((a) => a.tag === 'section' || a.tag === 'header');
  const scopes = find(main, (n) => hasClass(n, 'chip') && isScope(n));
  const topMeta = find(root, (n) => hasClass(n, 'topbar-meta'))[0];
  const pageScope = topMeta ? find(topMeta, (n) => hasClass(n, 'chip'))[0] : undefined;
  const scopeByOwner = firstBy(scopes, owner);
  const scopeOf = (chip) => {
    for (const a of ancestors(chip)) {
      if ((a.tag !== 'section' && a.tag !== 'header') || a.attrs.id === 'head') continue;
      const own = scopeByOwner.get(a);
      if (own) return own;
    }
    return pageScope ?? null;
  };
  const questions = sectionById.get('questions');
  const questionIds = new Set(questions ? find(questions, (n) => n.tag === 'li' && n.attrs.id).map((n) => n.attrs.id) : []);
  for (const chip of [...(topMeta ? find(topMeta, (n) => hasClass(n, 'chip')) : []), ...find(main, (n) => hasClass(n, 'chip'))]) {
    const state = chip.attrs['data-state'];
    if (!STATES.includes(state)) { add('chips', `a chip with state ${snippet(state ?? '')}; one of ${STATES.join(', ')}`); continue; }
    if (english ? norm(textOf(chip)).toLowerCase() !== state : !norm(textOf(chip))) add('chips', `a chip reads ${snippet(norm(textOf(chip)))} but its state is ${state}`);
    if (isScope(chip)) continue;
    if (scopeOf(chip)?.attrs['data-state'] === state) add('chips', `a chip repeats ${snippet(state)}, which its heading already gives`);
    if (state === 'open' && (chip.tag !== 'a' || !questionIds.has(fragment(chip)))) add('chips', 'an open chip links to its open question (<a class="chip" href="#q-n">)');
  }

  // disclosure
  for (const d of find(main, (n) => n.tag === 'details')) {
    if (inside(d, (a) => a.tag === 'details')) add('disclosure', 'a disclosure inside a disclosure; two levels at most');
    const summary = d.children.find((c) => typeof c !== 'string' && c.tag === 'summary');
    if (!summary || wordsFor(textOf(summary), unspaced(root)) < 3) add('disclosure', 'a disclosure whose summary does not say what it hides');
  }

  // glossary
  const glossary = sectionById.get('glossary');
  const entries = glossary ? find(glossary, (n) => n.tag === 'dt') : [];
  const entryKeys = new Set(entries.map((n) => (n.attrs.id ?? '').replace(/^term-/, '')));
  const terms = find(main, (n) => hasClass(n, 'term'));
  const used = new Set();
  const perSection = new Set();
  const order = [...sectionById.values()];
  const orderAt = new Map(order.map((sec, i) => [sec, i]));
  // The prose of each section as it is read for one home section, made once per pair however many entries share it.
  const proseFor = new Map();
  for (const t of terms) {
    const key = t.attrs['data-term'] ?? '';
    used.add(key);
    if (!entryKeys.has(key)) add('glossary', `term ${snippet(key)} has no glossary entry (#term-${clip(key)})`);
    const sec = [...ancestors(t)].find((a) => hasClass(a, 'sec'));
    if (['overview', 'map'].includes(sec?.attrs.id)) add('glossary', `term ${snippet(key)} is marked in #${clip(sec.attrs.id)}; the ${clip(sec.attrs.id)} says it in plain words, the section that draws it introduces the term`);
    const mark = `${sec?.attrs.id}/${key}`;
    if (perSection.has(mark)) add('glossary', `term ${snippet(key)} is marked twice in #${clip(sec?.attrs.id)}; mark its first use only`);
    perSection.add(mark);
  }
  for (const dt of entries) {
    const key = (dt.attrs.id ?? '').replace(/^term-/, '');
    if (!dt.attrs.id?.startsWith('term-')) add('glossary', `entry ${snippet(norm(textOf(dt)))} needs the id term-<key>`);
    else if (!used.has(key)) add('glossary', `entry ${snippet(key)} is used by no term on the page`);
    const dd = sibling(dt, 1);
    if (!dd || dd.tag !== 'dd' || !norm(textOf(dd))) add('glossary', `entry ${snippet(key)} has no meaning (dd)`);
    // A term is met first in the section its entry links to; before it the page says the thing in plain words.
    const home = dd ? find(dd, (n) => n.tag === 'a' && /^#./.test(hrefOf(n)))[0] : undefined;
    const target = home && byId.get(fragment(home));
    const homeSec = target && (hasClass(target, 'sec') ? target : [...ancestors(target)].find((a) => hasClass(a, 'sec')));
    const at = homeSec ? orderAt.get(homeSec) ?? -1 : -1;
    const term = norm(textOf(dt));
    const length = Array.from(term).length;
    if (length > GLOSSARY_TERM_MAX) add('glossary', `entry ${snippet(term)} is ${length} characters long; a glossary term is a name of ${GLOSSARY_TERM_MAX} characters at most`);
    else if (at > 0 && term) {
      const words = termWords(term);
      if (!proseFor.has(homeSec)) proseFor.set(homeSec, new Map());
      const prose = proseFor.get(homeSec);
      // A link into the home section, the strip (copies of the options' drawings under their names) and the person's quoted words may use the term.
      const into = (n) => n.tag === 'a' && hrefOf(n).startsWith('#') && [byId.get(fragment(n)), ...ancestors(byId.get(fragment(n)) ?? { parent: null })].includes(homeSec);
      for (const sec of order.slice(0, at)) {
        if (sec.attrs.id === 'head') continue;
        if (!prose.has(sec)) prose.set(sec, termWords(proseOf(sec, (n) => into(n) || hasClass(n, 'strip') || hasClass(n, 'request'))));
        if (holdsTerm(prose.get(sec), words)) add('glossary', `${snippet(term)} appears in #${clip(sec.attrs.id)}, before #${clip(homeSec.attrs.id)}, the section its entry links to; say it in plain words there`);
      }
    }
  }

  // tips
  for (const n of find(main, (x) => x.attrs['data-tip'] !== undefined)) {
    if (!norm(n.attrs['data-tip'])) add('tips', 'an empty data-tip');
    if (inside(n, (a) => hasClass(a, 'takeaway')) || hasClass(n, 'takeaway')) add('tips', 'a tip inside a takeaway; the takeaway is understood without one');
  }

  checkFlow({ flowSec: sectionById.get('flow'), main, map, english, add });
  checkStory({ main, how, english, add });
  const guarantees = checkGuarantees({ sections: [...sectionById.values()], add });
  checkCue({ main, sections: [...sectionById.values()], screens, add });
  if (sectionById.has('mapping') && !sectionById.has('paths')) add('paths', 'the page changes an existing screen (a mapping section): it needs Paths with the Today column, two or three typical tasks, steps named by their pins');
  if (sectionById.has('paths') && !sectionById.has('mapping') && screens.length < 2) add('paths', 'a new single page has no Paths; they are for several screens or for a change to an existing page');
  checkPaths({ paths: sectionById.get('paths'), changes: sectionById.has('mapping'), byId, main, english, add });
  checkAddresses({ addresses: sectionById.get('addresses'), screens, changes: sectionById.has('mapping'), english, add });
  const drawingById = firstBy(drawings, (x) => x.attrs.id);
  const pinsByDrawing = new Map();
  for (const ref of find(main, (n) => n.tag === 'a' && hasClass(n, 'pinref'))) {
    const id = fragment(ref);
    const d = drawingById.get(id);
    if (d && !pinsByDrawing.has(d)) pinsByDrawing.set(d, pinsOf(d));
    if (!d) add('paths', `a pin reference to ${snippet(id)}, which is not a drawing`);
    else if (!pinsByDrawing.get(d).has(ref.attrs['data-n'])) add('paths', `a pin reference to pin ${clip(ref.attrs['data-n'])} of #${clip(id)}, which has no such pin`);
  }

  // data lines
  if (sectionById.has('data') && how) {
    for (const holder of screens.length ? screens : [how]) {
      if (!find(holder, (n) => hasClass(n, 'reads')).length) add('data', `${holder === how ? '#how' : `screen #${clip(holder.attrs.id)}`} has no data line (.reads) under its drawing`);
    }
  }
  for (const r of find(main, (n) => hasClass(n, 'reads'))) if (!find(r, (n) => hasClass(n, 'mark')).length) add('data', 'a data line without "exists today" or "needs a new data request" (.mark)');

  checkMapping({ mapping: sectionById.get('mapping'), english, spaceless: unspaced(root), add });
  checkDensity({ sections: [...sectionById.values()], add });
  checkLinksAndIds({ root, byId, add });

  // revision
  const head = sectionById.get('head');
  if (head) {
    const meta = topMeta;
    const changed = find(head, (n) => hasClass(n, 'changed'))[0];
    const digits = revisionOf(meta);
    // A revision is named as its folder is (r1, r2, ...): r0 or a leading zero (r007) names no revision.
    const named = digits === null || REVISION.test(`r${digits}`);
    if (!named) add('revision', `the page facts name revision r${clip(digits)}; a revision is r1, r2, and so on, with no leading zero`);
    const n = named && digits !== null ? BigInt(digits) : 1n;
    const since = (text) => (english ? text.startsWith(`Changed since r${n - 1n}:`) : namesBefore(text, `r${n - 1n}`));
    if (n > 1n) {
      if (!changed || !since(norm(textOf(changed)))) add('revision', `revision r${clip(digits)} needs the line "Changed since ${clip(`r${n - 1n}`)}: ..." (.changed) in the head`);
      else {
        const links = find(changed, (x) => x.tag === 'a');
        if (!links.length) add('revision', 'the "Changed since" line links to the changed sections');
        for (const a of links) if (!byId.has(fragment(a))) add('revision', `the "Changed since" line links to ${clip(asWritten(a, 'href'))}, which does not exist`);
      }
    } else if (changed && named) add('revision', 'r1 has no "Changed since" line');
  }
  return { guarantees };
}

/**
 * The flow (references/page-parts.md, "Flow"): boxes on a grid, steps that
 * link their drawings or say they are outside the app, one start, a way in
 * and a way out for every box, labelled ways out of a decision, every branch
 * reaching an end, the refusal or error branch drawn.
 */
function checkFlow({ flowSec, main, map, english, add }) {
  const flows = find(main, (n) => n.tag === 'div' && hasClass(n, 'flow'));
  if (!flowSec) { if (flows.length) add('flow', 'a flow lives in its own section #flow'); return; }
  const flow = flows.find((f) => inside(f, (a) => a === flowSec));
  if (!flow || flows.length !== 1) add('flow', '#flow holds the page\'s one flow (div.flow)');
  if (!flow) return;
  const cols = Number(flow.attrs['data-cols'] ?? 3);
  if (![2, 3, 4].includes(cols) || (flow.attrs['data-cols'] !== undefined && !/^[1-9]\d*$/.test(flow.attrs['data-cols']))) add('flow', `data-cols=${snippet(flow.attrs['data-cols'])}; a flow has 2, 3 or 4 columns`);
  const KINDS = ['flow-step', 'flow-decision', 'flow-end'];
  const nodes = find(flow, (n) => KINDS.some((k) => hasClass(n, k)));
  const edges = find(flow, (n) => hasClass(n, 'flow-edge'));
  const label = (n) => norm(textOf(find(n, (x) => hasClass(x, 'flow-name'))[0] ?? n));
  const ids = new Map();
  const cells = new Map();
  for (const n of nodes) {
    const id = n.attrs.id;
    if (!id) { add('flow', `the box ${snippet(label(n))} has no id`); continue; }
    ids.set(id, n);
    // Written as plain positive integers: Number() would read "02", " 2" or "2e0" as 2, and CSS grid lines would not.
    const plainInts = /^[1-9]\d*$/.test(n.attrs['data-row'] ?? '') && /^[1-9]\d*$/.test(n.attrs['data-col'] ?? '');
    const row = Number(n.attrs['data-row']); const col = Number(n.attrs['data-col']);
    if (!plainInts || !Number.isInteger(row) || row < 1 || row > 10 || !Number.isInteger(col) || col < 1 || col > cols) add('flow', `the box ${snippet(label(n))} is off the grid: data-row 1 to 10, data-col 1 to ${cols}`);
    else if (cells.has(`${row}/${col}`)) add('flow', `${snippet(label(n))} and ${snippet(label(cells.get(`${row}/${col}`)))} sit on one cell (row ${row}, column ${col})`);
    else cells.set(`${row}/${col}`, n);
  }
  const mapNames = map ? new Set(find(map, (n) => hasClass(n, 'map-name')).map((n) => norm(textOf(n)))) : null;
  const steps = nodes.filter((n) => hasClass(n, 'flow-step'));
  const drawingById = firstBy(find(main, (n) => n.tag === 'figure' && hasClass(n, 'drawing')), (n) => n.attrs.id);
  for (const s of steps) {
    if (s.attrs['data-outside'] !== undefined) {
      if (s.tag === 'a') add('flow', `the step ${snippet(label(s))} is outside the app and links nowhere`);
      continue;
    }
    const target = s.tag === 'a' ? fragment(s) : '';
    const drawing = target && drawingById.get(target);
    if (!drawing) add('flow', `the step ${snippet(label(s))} links no drawing; link the drawing that shows it, or mark it outside the app (data-outside)`);
    if (!find(s, (n) => hasClass(n, 'flow-name')).length) add('flow', `the step ${snippet(label(s))} has no name (.flow-name)`);
    else if (mapNames && !mapNames.has(label(s))) add('flow', `the step ${snippet(label(s))} is not a screen of the map (${clip([...mapNames].join(', '))})`);
    else if (!mapNames && drawing) {
      const cap = find(drawing, (n) => n.tag === 'figcaption')[0];
      if (!cap || !norm(textOf(cap)).toLowerCase().includes(label(s).toLowerCase())) add('flow', `the step ${snippet(label(s))} is not the name of the drawing it links (#${clip(target)}'s caption); a page without a map names a step by its screen's drawing`);
    }
  }
  const out = new Map(nodes.map((n) => [n, []]));
  const into = new Map(nodes.map((n) => [n, []]));
  for (const e of edges) {
    const from = ids.get(e.attrs['data-from']); const to = ids.get(e.attrs['data-to']);
    if (!from || !to) { add('flow', `a connector from ${snippet(e.attrs['data-from'] ?? '')} to ${snippet(e.attrs['data-to'] ?? '')} names a box the flow lacks`); continue; }
    out.get(from).push({ e, to });
    into.get(to).push(from);
    if (words(textOf(e)) > 5) add('flow', `the connector label ${snippet(norm(textOf(e)))} runs past five words`);
  }
  const starts = nodes.filter((n) => n.attrs['data-start'] !== undefined);
  if (starts.length !== 1) add('flow', `${starts.length} starts; a flow has one (data-start)`);
  if (!english && starts.some((n) => !norm(n.attrs['data-start']))) add('flow', 'the start has no word in data-start: the word shown above it, "Start" in the page\'s language');
  for (const s of starts) if (!hasClass(s, 'flow-step')) add('flow', `the start ${snippet(label(s))} is not a step`);
  for (const n of nodes) {
    const end = hasClass(n, 'flow-end');
    if (n.attrs['data-start'] === undefined && !into.get(n).length) add('flow', `${snippet(label(n))} has no way in`);
    if (end) {
      if (!['done', 'stop'].includes(n.attrs['data-end'])) add('flow', `the end ${snippet(label(n))} needs data-end="done" or "stop"`);
      if (out.get(n).length) add('flow', `the end ${snippet(label(n))} leads on; an end has no way out`);
    } else if (!out.get(n).length) add('flow', `${snippet(label(n))} has no way out; it leads to a box or is an end (.flow-end)`);
    if (hasClass(n, 'flow-decision')) {
      if (out.get(n).length < 2) add('flow', `the decision ${snippet(label(n))} has ${out.get(n).length} way out; two or more`);
      for (const { e, to } of out.get(n)) if (!norm(textOf(e))) add('flow', `the way out of ${snippet(label(n))} to ${snippet(label(to))} has no label`);
    }
  }
  if (starts.length === 1) {
    const seen = new Set([starts[0]]);
    for (const queue = [starts[0]]; queue.length;) for (const { to } of out.get(queue.shift())) if (!seen.has(to)) { seen.add(to); queue.push(to); }
    for (const n of nodes) if (!seen.has(n)) add('flow', `${snippet(label(n))} cannot be reached from the start`);
  }
  const ends = nodes.filter((n) => hasClass(n, 'flow-end'));
  const reach = new Set(ends);
  for (const queue = [...ends]; queue.length;) for (const from of into.get(queue.shift())) if (!reach.has(from)) { reach.add(from); queue.push(from); }
  for (const n of nodes) if (!reach.has(n)) add('flow', `no end is reached from ${snippet(label(n))}: every branch reaches an end`);
  const decisions = nodes.filter((n) => hasClass(n, 'flow-decision'));
  if (decisions.length && !ends.some((n) => n.attrs['data-end'] === 'stop')) add('flow', 'a flow with a decision draws its refusal or error branch: an end with data-end="stop"');
  if (!decisions.length && steps.length < 3) add('flow', 'a flow of fewer than three steps and no decision says nothing the map does not; leave it out');
}

/** A storyboard (references/page-parts.md, "Storyboard"): three to six still frames of one screen, numbered captions, at a named width. */
function checkStory({ main, how, english, add }) {
  const options = how ? find(how, (n) => n.tag === 'section' && hasClass(n, 'option') && n.attrs['data-option'] !== undefined) : [];
  const withStory = options.filter((o) => find(o, (n) => n.tag === 'ol' && hasClass(n, 'story')).length);
  if (withStory.length && withStory.length < options.length) {
    const rec = find(main, (n) => hasClass(n, 'opt-link') && hasClass(n, 'recommended'))[0];
    const recId = rec ? fragment(rec) : null;
    if (withStory.length > 1 || withStory[0].attrs.id !== recId) add('storyboard', `storyboards in ${listOf(withStory.map((o) => `#${clip(o.attrs.id)}`))} but not in every option: one storyboard sits in the recommended option when the interaction is the same in all, else one per option`);
    else if (!find(withStory[0], (n) => n.tag === 'p' && hasClass(n, 'story-same') && norm(textOf(n))).length) add('storyboard', `the storyboard in #${clip(withStory[0].attrs.id)} is the only one: add the line (p.story-same) saying it is the same in the other options`);
  }
  for (const story of find(main, (n) => n.tag === 'ol' && hasClass(n, 'story'))) {
    const holder = [...ancestors(story)].find((a) => a.tag === 'section' && (hasClass(a, 'screen') || hasClass(a, 'option')));
    const name = `the storyboard ${snippet(asWritten(story, 'aria-label') ?? '')}`;
    if (!holder) add('storyboard', `${name} sits outside a screen, an option or the design`);
    if (inside(story, (a) => a.tag === 'details')) add('storyboard', `${name} is inside a disclosure`);
    if (!norm(story.attrs['aria-label'] ?? '')) add('storyboard', 'a storyboard (ol.story) without an aria-label naming what it shows');
    const width = story.attrs['data-width'];
    const before = sibling(story, -1);
    if (!['phone', 'desktop'].includes(width)) add('storyboard', `${name} needs data-width="phone" or "desktop": the width it is drawn at`);
    else if (!before || before.tag !== 'h4' || !hasClass(before, 'view-name') || !(english ? new RegExp(`on a ${width}`, 'i') : /\S/).test(textOf(before))) add('storyboard', `${name}: the heading right before it (h4.view-name) says "on a ${width}"`);
    const frames = story.children.filter((c) => typeof c !== 'string');
    if (frames.length < 3 || frames.length > 6) add('storyboard', `${name} has ${frames.length} frames; three to six`);
    frames.forEach((li, i) => {
      if (li.tag !== 'li' || !hasClass(li, 'story-frame')) { add('storyboard', `${name}: frame ${i + 1} is not an li.story-frame`); return; }
      if (find(li, (n) => n.tag === 'figure' && hasClass(n, 'drawing')).length !== 1) add('storyboard', `${name}: frame ${i + 1} holds one drawing`);
      const cap = find(li, (n) => hasClass(n, 'story-cap'))[0];
      const no = cap ? find(cap, (n) => hasClass(n, 'story-no'))[0] : undefined;
      if (!cap || !no || norm(textOf(no)) !== String(i + 1)) add('storyboard', `${name}: frame ${i + 1} has no caption (.story-cap) numbered ${i + 1} (.story-no)`);
      else if (words(proseOf(cap, (n) => n === no)) > 16) add('storyboard', `${name}: the caption of frame ${i + 1} runs past sixteen words`);
    });
  }
}

// A promise the proposal makes: never, always, cannot, can only, only once, only ... can.
const GUARANTEE = /\b(?:never|always|cannot|can['’]t|can not|can only|may only|only once|only\b[^.!?;:]{0,30}?\b(?:can|may))\b/i;
const GUARANTEE_FREE = new Set(['asked', 'questions', 'glossary', 'answer']);
const BLOCKS = new Set(['p', 'li', 'dd', 'dt', 'td', 'th', 'figcaption', 'h2', 'h3', 'h4', 'summary']);

/**
 * A guarantee is drawn as its mechanism: each sentence that promises it links the pin of what makes it true, or its open
 * question. Returns whether the page draws one: a promising sentence that links a pin (CHOICE.md's "guarantees: added").
 */
function checkGuarantees({ sections, add }) {
  const MARK = '\u0001';
  const PIN = '\u0002';
  let drawn = false;
  const skip = (n) => ['script', 'style', 'code', 'pre', 'figure', 'nav'].includes(n.tag) || ['notes', 'canvas', 'request', 'story', 'flow-fig'].some((c) => hasClass(n, c));
  // The page's own copies of the two marks are taken out first (checkText reports them), so only a link makes a mark.
  const unmarked = (s) => s.replaceAll(MARK, '').replaceAll(PIN, '');
  const flat = (node) => node.children.map((c) => {
    if (typeof c === 'string') return unmarked(c);
    if (skip(c)) return ' ';
    if (c.tag === 'a' && hasClass(c, 'pinref')) return `${unmarked(textOf(c))}${MARK}${PIN}`;
    return c.tag === 'a' && /^#q-\d+$/.test(hrefOf(c)) ? `${unmarked(textOf(c))}${MARK}` : flat(c);
  }).join('');
  for (const sec of sections) {
    if (GUARANTEE_FREE.has(sec.attrs.id)) continue;
    // A holder is a block with no block inside it: mark each block's ancestors once, stopping at one already marked.
    const below = new Set();
    for (const n of walk(sec)) if (BLOCKS.has(n.tag)) for (let a = n.parent; a && a !== sec && !below.has(a); a = a.parent) below.add(a);
    const holders = find(sec, (n) => BLOCKS.has(n.tag) && !below.has(n) && ![...ancestors(n)].some(skip));
    for (const h of holders) {
      for (const sentence of norm(flat(h)).match(/[^.!?]+[.!?]*/g) ?? []) {
        const said = sentence.replaceAll(MARK, '').replaceAll(PIN, '');
        if (GUARANTEE.test(said) && sentence.includes(PIN)) drawn = true;
        if (GUARANTEE.test(said) && !sentence.includes(MARK)) add('guarantee', `#${clip(sec.attrs.id)}: ${snippet(norm(said).slice(0, 80))} promises a guarantee; link the pin of what makes it true (a.pinref), or its open question`);
      }
    }
  }
  return drawn;
}

/** The position cue (references/page-parts.md, "Position cue"): past seven sections or three screens, a list of every section right after the head. */
function checkCue({ main, sections, screens, add }) {
  const after = sections.filter((s) => s.attrs.id !== 'head');
  const long = after.length > 7 || screens.length > 3;
  const kids = main.children.filter((c) => typeof c !== 'string');
  const cues = find(main, (n) => hasClass(n, 'cue'));
  const cue = cues.find((n) => n.tag === 'nav' && n.parent === main);
  if (!cue) {
    if (long) add('cue', `${after.length} sections and ${screens.length} screens: past seven sections or three screens the page needs its position cue (nav.cue right after the head)`);
    if (cues.length) add('cue', 'the position cue is a nav.cue right in main, after the head');
    return;
  }
  if (!long) add('cue', `${after.length} sections and ${screens.length} screens: a page this short has no position cue`);
  const head = kids.find((k) => k.attrs.id === 'head');
  if (head && kids.indexOf(cue) !== kids.indexOf(head) + 1) add('cue', 'the position cue sits right after the head');
  if (!norm(cue.attrs['aria-label'] ?? '')) add('cue', 'the position cue (nav.cue) has no aria-label');
  const targets = find(cue, (n) => n.tag === 'a').map((a) => fragment(a));
  const ids = after.map((s) => s.attrs.id);
  const idSet = new Set(ids);
  const targetSet = new Set(targets);
  for (const t of targets) if (!idSet.has(t)) add('cue', `the cue entry #${clip(t)} points at no section of the page`);
  for (const id of ids) if (!targetSet.has(id)) add('cue', `section #${clip(id)} is missing from the cue`);
  const listed = targets.filter((t) => idSet.has(t));
  if (listed.join() !== ids.filter((id) => targetSet.has(id)).join()) add('cue', 'the cue lists the sections out of the page\'s order');
}

/** Text of a node as a reader meets it: no script, style, code or pre, and nothing under a node skip() names. */
function proseOf(node, skip = () => false) {
  return node.children.map((c) => {
    if (typeof c === 'string') return ` ${c} `;
    if (['script', 'style', 'code', 'pre'].includes(c.tag) || skip(c)) return ' ';
    return proseOf(c, skip);
  }).join('');
}
/** Text as a browser shows it: character references decoded, the arrow names among them. */
const shownText = (raw) => decodeHtml(raw.replace(/&([a-zA-Z]{2,20});/g, (m, name) => (Object.hasOwn(ARROW_REFS, name) ? ARROW_REFS[name] : m)));
/** Abbreviations whose period ends no sentence. */
const ABBREVIATIONS = /\b(?:e\.g|i\.e|etc|vs|cf|approx|incl|Dr|Mr|Mrs|Ms|St|No)\.(?=\s)/g;
/** The sentence ends of Chinese and Japanese text (。．｡！？) and the ellipsis "…"; all but the ellipsis break a text (WIDE_BREAK). */
const WIDE_END = '\u3002\uff0e\uff61\uff01\uff1f\u2026';
const WIDE_BREAK = '\u3002\uff0e\uff61\uff01\uff1f';
/**
 * The brackets and quotes that open a part an end mark inside does not break, each with its own closer (WIDE_PAIRS),
 * and those that may follow an end mark as part of its sentence (WIDE_CLOSE): the closers and the ASCII quotes, which
 * open and close nothing.
 */
const WIDE_PAIRS = new Map([['「', '」'], ['『', '』'], ['（', '）'], ['(', ')'], ['［', '］'], ['【', '】'], ['“', '”'], ['‘', '’']]);
const WIDE_CLOSE = `${[...WIDE_PAIRS.values()].join('')}"'`;
const WIDE_ENDING = new RegExp(`[${WIDE_END}][${WIDE_CLOSE}]*$`);
/**
 * The other sentence ends Unicode names (Sentence_Terminal): Devanagari ।, Urdu ۔, Arabic ؟, Armenian ։, Khmer
 * ។, Myanmar ။ and more; the ASCII and the wide ones are read above. Such an end before a space and more text
 * is a break, as "." is. Greek's question mark (U+037E) is not one of them. The Myanmar little section mark ၊ (U+104A)
 * is one in Unicode, but Burmese writes it as a comma, so it is left out.
 */
const OTHER_TERMINAL = `(?![.!?${WIDE_BREAK}\u104A])\\p{Sentence_Terminal}`;
const OTHER_ENDING = new RegExp(`${OTHER_TERMINAL}[${WIDE_CLOSE}]*$`, 'u');
const OTHER_BREAK = new RegExp(`${OTHER_TERMINAL}[${WIDE_CLOSE}]*\\s+\\S`, 'u');
/** One character that is "!", "?" or another script's end (OTHER_TERMINAL): an end mark on a page written without spaces. */
const UNSPACED_BREAK = new RegExp(`^(?:[!?]|${OTHER_TERMINAL})$`, 'u');
/** A letter or mark outside ASCII: the letters an ASCII "!" or "?" must stand between to break a text with no space. */
const WIDE_LETTER = /^(?![\0-\x7f])[\p{L}\p{M}]$/u;
/**
 * Whether a wide end mark breaks the text in two, in one pass: an end mark outside every open bracket or quote, then
 * the run of end marks and of the closing brackets and quotes after it, then more text, with or without a space
 * between, as such text puts none. The open marks are a stack: a closer ends the part only when it is the closer of
 * the mark on top; a mark never closed hides nothing, so a break inside it counts at the end of the text. An ellipsis
 * is no wide break: sentenceFindings reads it. On a page in a language written without spaces (spaceless), the other
 * scripts' ends (OTHER_TERMINAL) are wide end marks too, and so is an ASCII "!" or "?" glued between two letters outside
 * ASCII (ありません!保存); one beside an ASCII character (Yahoo!ショッピング, /list?page=2, a!==b) ends nothing. "." is
 * never one, so 3.5 and e.g.x stay whole.
 */
const wideBreak = (t, spaceless = false) => {
  const letterAt = (j) => j >= 0 && j < t.length && WIDE_LETTER.test(String.fromCodePoint(t.codePointAt(j)));
  // The character before i: one code unit back, or two for a letter outside the BMP.
  const before = (i) => letterAt(i - 1) || (i >= 2 && /[\udc00-\udfff]/.test(t[i - 1]) && letterAt(i - 2));
  const isBreak = (c, i) => WIDE_BREAK.includes(c) || (spaceless && (c === '!' || c === '?' ? before(i) && letterAt(i + 1) : UNSPACED_BREAK.test(c)));
  const isMark = (c) => WIDE_END.includes(c) || WIDE_CLOSE.includes(c) || (spaceless && UNSPACED_BREAK.test(c));
  const open = [];
  // Every end mark of one run ends where the first does: the run is walked once, inside a bracket too.
  let run = { j: -1 };
  const breakAfter = (i) => {
    if (i < run.j) return run;
    let j = i + 1;
    while (j < t.length && isMark(t[j])) j += 1;
    while (j < t.length && /\s/.test(t[j])) j += 1;
    run = { j, breaks: j < t.length };
    return run;
  };
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    const top = open[open.length - 1];
    if (WIDE_PAIRS.has(c)) open.push({ closer: WIDE_PAIRS.get(c), broken: false });
    else if (top && c === top.closer) open.pop();
    else if (isBreak(c, i)) {
      const { j, breaks } = breakAfter(i);
      if (!top) {
        if (breaks) return true;
        i = j - 1;
      } else if (breaks) top.broken = true;
    }
  }
  return open.some((mark) => mark.broken);
};
/**
 * One sentence: it ends with ".", "!" or "?", with another script's end (OTHER_TERMINAL), in Thai and Lao with no end
 * at all when it has a letter (NO_END_LANGS), or with a wide end (WIDE_END) and the closing brackets and quotes after
 * it, and no break stands inside it. A break is ".", "!" or "?" before more text, whatever starts it (a capital, a
 * lower-case word, a number); a period after a common abbreviation is no break. A run of periods (an ellipsis) is a
 * break only before a capital: "counts... then" is one sentence, "counts... Then" two; "…" breaks as "..." does on a
 * page in a language written with spaces, and never by itself on a page in one written without (spaceless). A wide
 * end breaks as wideBreak reads it: an end mark inside 「...」 or (...) is no break, and a closing bracket or quote right
 * after an end mark belongs to its sentence; on a spaceless page the other scripts' ends, and an ASCII "!" or "?"
 * between two letters outside ASCII, break as a wide end does, with no space after them.
 */
const sentenceFindings = (t, spaceless, lang = '') => {
  const plain = t.replace(ABBREVIATIONS, (m) => m.slice(0, -1));
  const ends = /[.!?]$/.test(t) || WIDE_ENDING.test(t) || OTHER_ENDING.test(t) || (NO_END_LANGS.has(lang) && /\p{L}/u.test(t));
  const ellipsis = spaceless ? /\.\.\s+\p{Lu}/u : /(?:\.\.|\u2026)\s+\p{Lu}/u;
  return !ends || /(?:(?<!\.)\.|[!?])\s+\S/u.test(plain) || ellipsis.test(plain) || OTHER_BREAK.test(plain) || wideBreak(plain, spaceless) ? 'is not one sentence' : null;
};
/** The options' own labels ("A. Table", each option's h3 in #how), whose period ends no sentence in a takeaway. */
const optionLabels = (how) => (how ? find(how, (n) => hasClass(n, 'option')) : [])
  .map((o) => norm(textOf(find(o, (n) => n.tag === 'h3')[0] ?? { children: [] })))
  .filter((name) => /^\p{Lu}\. \S/u.test(name));
/**
 * The text with the period of each option label dropped ("We suggest A. Table: ..." reads "A Table"), only where the
 * whole label stands: "A. Tables" and "DATA. Table" hold no label "A. Table", so their period still ends a sentence.
 */
const unlabel = (t, labels) => labels.reduce((s, label) => {
  let out = '';
  let from = 0;
  for (const at of indexesOf(s, label)) {
    const end = at + label.length;
    if (at < from || splitsPair(s, end) || LETTER_OR_DIGIT.test(pointBefore(s, at)) || LETTER_OR_DIGIT.test(pointAt(s, end))) continue;
    out += s.slice(from, at) + label.replace('. ', ' ');
    from = end;
  }
  return out + s.slice(from);
}, t);
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const HIGH_HALF = /[\uD800-\uDBFF]/;
const LOW_HALF = /[\uDC00-\uDFFF]/;
/** Index at of s falls inside a surrogate pair, where a "u" pattern never starts or ends a match. */
const splitsPair = (s, at) => at > 0 && HIGH_HALF.test(s[at - 1]) && LOW_HALF.test(s[at] ?? '');
/** The code point of s that ends at index at (a surrogate pair whole), or ''. */
const pointBefore = (s, at) => (splitsPair(s, at - 1) ? s.slice(at - 2, at) : s[at - 1] ?? '');
/** The code point of s that starts at index at, or ''. */
const pointAt = (s, at) => (at < s.length ? String.fromCodePoint(s.codePointAt(at)) : '');
const contentWords = (t) => t.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];

/** Visible text left from the template, garbled characters, and placeholders in aria-labels. */
function checkText({ root, add }) {
  const body = find(root, (n) => n.tag === 'body')[0] ?? root;
  const text = proseOf(body);
  const left = UNFILLED.exec(dropAddresses(text, ADDRESS_FORM_HTML));
  if (left) add('text', `template text ${snippet(left[0])} left in the page`);
  const bad = GARBLED.exec(text);
  if (bad) add('text', `garbled characters ${snippet(bad[0])}: the text was saved in one encoding and read in another`);
  // A control character (C0, DEL or C1) other than tab, line feed, form feed and carriage return shows as nothing, in
  // the text or in an attribute value, and the check's own reading of sentences uses two of them as private marks
  // (checkGuarantees); so does a line or paragraph separator (U+2028, U+2029). Text and attribute values are both read
  // decoded, as a browser shows them: &#1; or &#x2028; is the character itself.
  const controls = new Set();
  const scan = (s) => { for (const m of s.matchAll(/(?![\t\n\f\r])\p{Cc}|[\u2028\u2029]/gu)) controls.add(`U+${m[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`); };
  for (const n of [root, ...walk(root)]) {
    if (n.tag === 'script' || n.tag === 'style') continue;
    for (const c of n.children) if (typeof c === 'string') scan(decodeHtml(c));
    for (const [, v] of n.list ?? []) scan(decodeHtml(v));
  }
  if (controls.size) add('text', `the text holds the control character${controls.size > 1 ? 's' : ''} ${[...controls].join(', ')}, which a reader cannot see; remove ${controls.size > 1 ? 'them' : 'it'}`);
  for (const n of walk(root)) {
    // A placeholder written as <what goes here> is read as an element a browser shows as nothing.
    if (n.ns === 'html' && !HTML_ELEMENTS.has(n.tag) && !NO_SUCH_ELEMENT.has(n.tag) && !NOT_ALLOWED.has(n.tag)) add('text', `<${clip(n.tag)}${n.list.length ? ` ${clip(n.list.map(([k]) => k).join(' '))}` : ''}> is not an HTML element, so a browser shows nothing for it; write the text it stands for, or escape "<" as &lt;`);
    const label = n.attrs['aria-label'];
    if (label && /<[a-zA-Z][a-zA-Z0-9 ,.'-]{0,60}>|\bREPLACE\b|\bTODO\b|\{\{/.test(label)) add('text', `aria-label ${snippet(asWritten(n, 'aria-label'))} still holds template text`);
  }
}

/** Every section but the head and the glossary: an h2, then one takeaway sentence of thirty words at most that is not its heading again. */
function checkTakeaways({ sections, spaceless, lang, labels, add }) {
  for (const sec of sections) {
    const id = sec.attrs.id;
    if (id === 'head') continue;
    const kids = sec.children.filter((c) => typeof c !== 'string');
    const h2 = kids[0]?.tag === 'h2' ? kids[0] : null;
    if (!h2) { add('sections', `#${clip(id)} does not start with its heading (h2)`); continue; }
    if (id === 'glossary' || id === 'answer') continue;
    const take = kids[1];
    if (!take || take.tag !== 'p' || !hasClass(take, 'takeaway')) { add('takeaway', `#${clip(id)} has no takeaway (p.takeaway) right under its heading: one sentence saying what the section settles`); continue; }
    const t = norm(textOf(take));
    const wrong = sentenceFindings(unlabel(t, labels), spaceless, lang);
    if (wrong) add('takeaway', `the takeaway of #${clip(id)} ${wrong}`);
    if (words(t) > TAKEAWAY_MAX) add('takeaway', `the takeaway of #${clip(id)} runs ${words(t)} words; ${TAKEAWAY_MAX} at most`);
    const heading = new Set(contentWords(textOf(h2)));
    if (contentWords(t).every((w) => heading.has(w))) add('takeaway', `the takeaway of #${clip(id)} only says its heading again; say what the section settles`);
  }
}

/** Prose a section shows beside its drawings: at most SECTION_MAX words per section, per screen and per option. */
function checkDensity({ sections, add }) {
  const skip = (n) => /^h[1-6]$/.test(n.tag) || n.tag === 'figure' || n.tag === 'table' || n.tag === 'details'
    || (n.tag === 'ol' && hasClass(n, 'notes')) || ['takeaway', 'request', 'canvas', 'mini', 'strip', 'map', 'overview', 'cards', 'opt-link', 'screen', 'option', 'answer', 'ans-hint', 'why', 'flow-fig', 'story', 'cue'].some((c) => hasClass(n, c));
  const units = [];
  for (const sec of sections) {
    if (sec.attrs.id === 'head') continue;
    units.push([`#${clip(sec.attrs.id)}`, sec]);
    for (const u of find(sec, (n) => n.tag === 'section' && (hasClass(n, 'screen') || hasClass(n, 'option')))) units.push([`#${clip(u.attrs.id)}`, u]);
  }
  for (const [name, node] of units) {
    const own = { ...node, children: node.children };
    const count = words(proseOf(own, skip));
    if (count > SECTION_MAX) add('wordy', `${name} shows ${count} words of prose; ${SECTION_MAX} at most: draw it, move it to a note, or cut it`);
  }
}

/** Ids used once; every in-page link names an id that exists; labels in tables short; no arrow written as text in a label. */
function checkLinksAndIds({ root, byId, add }) {
  const seen = new Map();
  for (const n of walk(root)) if (n.attrs.id) seen.set(n.attrs.id, (seen.get(n.attrs.id) ?? 0) + 1);
  for (const [id, count] of seen) if (count > 1) add('ids', `id ${snippet(id)} is used ${count} times`);
  for (const a of find(root, (n) => n.tag === 'a' && /^#./.test(hrefOf(n)))) {
    if (!byId.has(fragment(a))) add('links', `a link to ${clip(asWritten(a, 'href'))}, which the page does not have`);
  }
  for (const table of find(root, (n) => n.tag === 'table' && ['mapping', 'paths-tbl', 'addresses'].some((c) => hasClass(n, c)))) {
    for (const cell of find(table, (n) => (n.tag === 'td' || n.tag === 'th') && inside(n, (a) => a.tag === 'tbody'))) {
      const count = words(proseOf(cell));
      if (count > LABEL_MAX) add('label', `${snippet(norm(proseOf(cell)).slice(0, 50))} runs ${count} words in a table cell; ${LABEL_MAX} at most`);
    }
  }
  const labelled = find(root, (n) => hasClass(n, 'canvas') || (n.tag === 'ol' && hasClass(n, 'notes')) || n.tag === 'table' || hasClass(n, 'map') || hasClass(n, 'flow') || hasClass(n, 'story'));
  const isLabelled = new Set(labelled);
  for (const holder of labelled.filter((h) => !inside(h, (a) => isLabelled.has(a)))) {
    const arrow = ARROW.exec(shownText(proseOf(holder)));
    if (arrow) add('label', `${snippet(arrow[0])} written in a label; draw the relation, or name it in words`);
  }
}

/** The mapping of today's page: Part, Today, Proposed; a change mark on every row; a reason for a removal; the legend; today's page drawn in a disclosure. */
function checkMapping({ mapping, english, spaceless, add }) {
  if (!mapping) return;
  const table = find(mapping, (n) => n.tag === 'table' && hasClass(n, 'mapping'))[0];
  if (!table) { add('mapping', 'no mapping table (table.mapping)'); return; }
  const heads = find(table, (n) => n.tag === 'th' && inside(n, (a) => a.tag === 'thead')).map((n) => norm(textOf(n)));
  if (english ? heads.join('|') !== 'Part|Today|Proposed' : heads.length !== 3) add('mapping', 'the mapping table has the columns Part, Today and Proposed');
  if (!english && !headsEveryColumn(table)) add('mapping', 'the mapping table has a column without a heading (th in thead, with text)');
  const rows = find(table, (n) => n.tag === 'tr' && inside(n, (a) => a.tag === 'tbody'));
  if (!rows.length) add('mapping', 'the mapping table has no part of today\'s page');
  const used = new Set();
  for (const tr of rows) {
    const th = find(tr, (n) => n.tag === 'th')[0];
    const cells = find(tr, (n) => n.tag === 'td');
    const part = th ? norm(textOf(th)) : '';
    if (!part || cells.length !== 2 || !norm(textOf(cells[0]))) add('mapping', `a mapping row needs the part (th), where it is today and where it goes${part ? `: ${snippet(part)}` : ''}`);
    const change = tr.attrs['data-change'];
    if (!CHANGES.includes(change)) { add('mapping', `the row ${snippet(part)} has no change mark (data-change: ${CHANGES.join(', ')})`); continue; }
    used.add(change);
    const proposed = cells[1] ? norm(textOf(cells[1])) : '';
    if (change === 'removed' && wordsFor(proposed, spaceless) < 3) add('mapping', `the removed part ${snippet(part)} does not say why it goes`);
    if (change !== 'removed' && !proposed) add('mapping', `the row ${snippet(part)} does not say where it goes`);
  }
  const legend = find(mapping, (n) => hasClass(n, 'legend'))[0];
  for (const change of used) {
    if (!legend || !find(legend, (n) => hasClass(n, 'swatch') && n.attrs['data-change'] === change).length) add('mapping', `the legend (.legend) does not name the mark ${snippet(change)} the table uses`);
  }
  const today = find(mapping, (n) => n.tag === 'details')[0];
  if (!today || !find(today, (n) => n.tag === 'figure' && hasClass(n, 'drawing')).length) add('mapping', 'today\'s page, drawn full size, goes in a disclosure (details) in this section');
}

/** The paths table: a row per task, numbered step cells with the screen, the pin and what is used; today's way when an existing screen changes. */
function checkPaths({ paths, changes, byId, main, english, add }) {
  for (const m of find(main, (n) => hasClass(n, 'longer'))) {
    if (m.attrs['aria-hidden'] !== 'true' && !norm(m.attrs['aria-label'] ?? '')) add('paths', 'a "!" mark (.longer) without an aria-label saying what it means');
  }
  if (!paths) return;
  const table = find(paths, (n) => n.tag === 'table' && hasClass(n, 'paths-tbl'))[0];
  if (!table) { add('paths', 'no paths table (table.paths-tbl): a row per task, a numbered cell per step'); return; }
  const heads = find(table, (n) => n.tag === 'th' && inside(n, (a) => a.tag === 'thead')).map((n) => norm(textOf(n)));
  const rows = find(table, (n) => n.tag === 'tr' && inside(n, (a) => a.tag === 'tbody'));
  const hasToday = english ? heads.includes('Today') : rows.some((tr) => find(tr, (n) => n.tag === 'td' && hasClass(n, 'today')).length);
  if (!english && !headsEveryColumn(table)) add('paths', 'the paths table has a column without a heading (th in thead, with text)');
  if (changes && !hasToday) add('paths', 'the page changes an existing screen; the paths table needs a Today column');
  if (!rows.length) add('paths', 'the paths table has no task');
  for (const tr of rows) {
    const th = find(tr, (n) => n.tag === 'th')[0];
    const mark = th ? find(th, (n) => hasClass(n, 'longer'))[0] : undefined;
    const name = th ? norm(proseOf(th, (n) => hasClass(n, 'longer'))) : '';
    if (!name) add('paths', 'a path row without its task (th scope="row")');
    const steps = find(tr, (n) => n.tag === 'td' && hasClass(n, 'step'));
    if (steps.length < 2) add('paths', `the task ${snippet(name)} has fewer than two steps`);
    steps.forEach((td, i) => {
      const no = find(td, (n) => hasClass(n, 'step-no'))[0];
      if (!no || norm(textOf(no)) !== String(i + 1)) add('paths', `step ${i + 1} of ${snippet(name)} does not show its number ${i + 1} (.step-no)`);
      if (!find(td, (n) => hasClass(n, 'step-screen') && norm(textOf(n))).length) add('paths', `step ${i + 1} of ${snippet(name)} does not name its screen (.step-screen)`);
      if (!find(td, (n) => n.tag === 'a' && hasClass(n, 'pinref')).length) add('paths', `step ${i + 1} of ${snippet(name)} has no pin (a.pinref) of the control used`);
      if (!find(td, (n) => hasClass(n, 'step-what') && norm(textOf(n))).length) add('paths', `step ${i + 1} of ${snippet(name)} does not say what is used there (.step-what)`);
    });
    const today = find(tr, (n) => n.tag === 'td' && hasClass(n, 'today'))[0];
    if (hasToday) {
      if (!today || !norm(textOf(today))) add('paths', `the task ${snippet(name)} has no Today cell saying how it goes today`);
      else if (!/^\d+$/.test(today.attrs['data-steps'] ?? '')) add('paths', `the Today cell of ${snippet(name)} has no count of steps (data-steps)`);
      else {
        const before = Number(today.attrs['data-steps']);
        const longer = before > 0 && steps.length > before;
        if (longer && !mark) add('paths', `${snippet(name)} takes ${steps.length} steps, today ${before}: mark it with "!" (.longer) linked to its open question`);
        if (!longer && mark) add('paths', `${snippet(name)} carries the "!" mark but takes no more steps than today`);
      }
    } else if (mark) add('paths', 'a "!" mark with no Today column to compare against');
    if (mark && (!/^#q-\d+$/.test(hrefOf(mark)) || !byId.has(fragment(mark)))) add('paths', `the "!" mark of ${snippet(name)} links to no open question`);
  }
}

/** The addresses: a row per screen with its address, the base lines when there is more than one base, today's same link when a screen changes, a closing note. */
function checkAddresses({ addresses, screens, changes, english, add }) {
  if (!addresses) return;
  const table = find(addresses, (n) => n.tag === 'table' && hasClass(n, 'addresses'))[0];
  if (!table) { add('addresses', 'no addresses table (table.addresses): a row per screen'); return; }
  const heads = find(table, (n) => n.tag === 'th' && inside(n, (a) => a.tag === 'thead')).map((n) => norm(textOf(n)));
  if (english) for (const h of ['Screen', 'Address']) if (!heads.includes(h)) add('addresses', `the addresses table has no ${snippet(h)} column`);
  if (!english && heads.length < 2) add('addresses', 'the addresses table has no screen and address columns');
  if (!english && !headsEveryColumn(table)) add('addresses', 'the addresses table has a column without a heading (th in thead, with text)');
  const todayOpens = english ? heads.includes('Today the same link opens') : find(table, (n) => n.tag === 'td' && hasClass(n, 'today-opens')).length > 0;
  if (changes && !todayOpens) add('addresses', 'the page changes an existing screen; the table needs the column "Today the same link opens"');
  const rows = find(table, (n) => n.tag === 'tr' && inside(n, (a) => a.tag === 'tbody'));
  const want = Math.max(screens.length, 1);
  if (rows.length < want) add('addresses', `${rows.length} address rows for ${want} screens; every screen has its row`);
  for (const tr of rows) {
    const th = find(tr, (n) => n.tag === 'th')[0];
    if (!th || !norm(textOf(th)) || !find(tr, (n) => n.tag === 'code').length) add('addresses', 'an address row needs its screen (th) and its address (code)');
  }
  const bases = find(addresses, (n) => hasClass(n, 'bases'))[0];
  if (bases) {
    const lines = bases.children.filter((c) => typeof c !== 'string');
    if (lines.length < 2) add('addresses', 'base lines (.bases) are for more than one base; with one base the table gives the whole address');
    for (const line of lines) if (!find(line, (n) => hasClass(n, 'base-tag')).length || !find(line, (n) => n.tag === 'code').length) add('addresses', 'a base line needs its tag (.base-tag) and its address (code)');
  }
  const order = [...walk(addresses)];
  if (!order.slice(order.indexOf(table)).some((n) => n.tag === 'p' && hasClass(n, 'note') && norm(textOf(n)))) add('addresses', 'no closing note (p.note) after the table: what a shared link keeps, and what Back does');
}

const CHOICE_FIELDS = [
  'Page id', 'Revision', 'Replaces', 'Status', 'Created', 'Proposal',
  'Request', 'Purpose', 'Users', 'Main task', 'Assumptions', 'Non-goals',
  'Design', 'Recommended', 'Open questions', 'Ready answers', 'Decisions', 'Reuses', 'Optional parts',
  'UI library version', 'Versions', 'Survey',
  "Person's words", 'Chosen', 'Answers', 'Requested changes', 'Selected on',
  'Route', 'Navigation place', 'Regions', 'Blocks', 'Data fields', 'States to build', 'Kit gaps',
];
const SELECTION_FIELDS = ["Person's words", 'Chosen', 'Answers', 'Requested changes', 'Selected on', 'Route', 'Navigation place', 'Regions', 'Blocks', 'Data fields', 'States to build', 'Kit gaps'];
const NONE_YET = 'none yet';
/** The Request line of templates/CHOICE.md as the template writes it, the one quoted value that is a placeholder. */
const TEMPLATE_REQUEST = '"<the request in the person\'s own words>"';
const STATUSES = ['awaiting selection', 'selected', 'declined', 'replaced'];
// The fields a choice fills and a feedback round leaves "none yet": Selected on and the build hand-off.
const LATE_FIELDS = SELECTION_FIELDS.slice(SELECTION_FIELDS.indexOf('Selected on'));
// A refusal fills the person's words and the answer date, and leaves every other selection and hand-off field "none yet".
const REFUSAL_FILLED = ["Person's words", 'Selected on'];
const REFUSAL_EMPTY = SELECTION_FIELDS.filter((l) => !REFUSAL_FILLED.includes(l));
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A real calendar day written YYYY-MM-DD: 2028-02-29 is one, 2026-02-29 and 2026-13-45 are not. */
const isDate = (value) => {
  const m = DATE.exec(value ?? '');
  if (!m) return false;
  const [year, month, day] = m.slice(1).map(Number);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day >= 1 && day <= (days ?? 0);
};
/**
 * A quote of the person's words: double quotes around at least one character that is not a space, on one line. Tested
 * without a backtracking pattern, so a long unclosed quote costs time linear in its length.
 */
const isQuoted = (v) => typeof v === 'string' && v.length >= 3 && v[0] === '"' && v.at(-1) === '"' && !/[\n\r\u2028\u2029]/.test(v) && /\S/.test(v.slice(1, -1));

/** The record states CHOICE.md can be in by its fields (references/record.md, "Entering again"). */
export const RECORD_STATES = ['awaiting', 'selected', 'declined', 'replaced-from-feedback', 'replaced-from-selected', 'replaced-from-declined'];
const STATE_WORDS = {
  awaiting: 'while awaiting selection',
  selected: 'once selected',
  declined: 'in a declined revision',
  'replaced-from-feedback': 'in a revision replaced after feedback',
  'replaced-from-selected': 'in a selected revision a later request replaced',
  'replaced-from-declined': 'in a declined revision a later request replaced',
};
/** What a field may hold, and the finding when it does not. */
const REQUIREMENTS = {
  'none yet': { fits: (v) => v === NONE_YET, say: (l, v, when) => `${snippet(l)} must be ${snippet(NONE_YET)} ${when}` },
  quoted: { fits: isQuoted, say: (l, v, when) => `${snippet(l)} must be the person's reply quoted word for word, in double quotes, ${when}` },
  filled: { fits: (v) => v !== NONE_YET, say: (l, v, when) => `${snippet(l)} must be filled ${when}` },
  built: {
    fits: (v) => v !== NONE_YET && !/^none\b/i.test(v),
    say: (l, v, when) => (v === NONE_YET ? `${snippet(l)} must be filled ${when}` : `${snippet(l)} cannot be "none" ${when}: the build of the chosen page needs it`),
  },
  date: { fits: isDate, say: (l, v, when) => `${snippet(l)} must be a date, YYYY-MM-DD, ${when}` },
  any: { fits: () => true },
};
/**
 * The requirement table: per group of fields, what each record state needs, in the order of RECORD_STATES.
 * "filled" for Chosen also takes the letter check that runs whenever Chosen is given; "built" is filled and never "none".
 */
const FIELD_RULES = [
  [["Person's words"], 'none yet', 'quoted', 'quoted', 'quoted', 'quoted', 'quoted'],
  [['Chosen', 'Answers', 'Requested changes'], 'none yet', 'filled', 'none yet', 'any', 'filled', 'none yet'],
  [['Selected on'], 'none yet', 'date', 'date', 'none yet', 'date', 'date'],
  [['Route', 'Regions', 'Blocks', 'States to build'], 'none yet', 'built', 'none yet', 'none yet', 'built', 'none yet'],
  [['Navigation place', 'Data fields', 'Kit gaps'], 'none yet', 'filled', 'none yet', 'none yet', 'filled', 'none yet'],
];

/**
 * How many "- <label>:" lines a record or a mark holds. The check reads the first; a label on more than one line is a
 * finding (security audit F5), as a reader may take another of its values.
 */
const labelLines = (text, label) => text.split('\n').filter((l) => l.startsWith(`- ${label}:`)).length;
const TWICE = (label) => `"- ${label}:" stands on more than one line; write it once`;

function readFields(text) {
  const fields = new Map();
  for (const label of CHOICE_FIELDS) {
    const m = new RegExp(`^- ${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:[ \\t]*(.*)$`, 'm').exec(text);
    if (m) fields.set(label, m[1].trim());
  }
  return fields;
}

/**
 * The record state of a CHOICE.md, from its Status and its field groups: awaiting with every selection and hand-off
 * field "none yet", selected with every one filled, declined with the person's words and the answer date filled and
 * every other one "none yet"; replaced after feedback with Selected on and the hand-off "none yet", a selected revision a
 * later request replaced with them all filled, a declined one with the refusal's fields. Any other mix is "mixed", any
 * other Status "unknown". A missing or empty field counts on neither side: it is a finding of its own, so a record
 * with one is never clean, whatever shape the rest has.
 */
export function recordState(fieldsOrText) {
  const fields = typeof fieldsOrText === 'string' ? readFields(fieldsOrText) : fieldsOrText;
  const status = fields.get('Status');
  if (!STATUSES.includes(status)) return 'unknown';
  const given = (labels) => labels.filter((l) => fields.has(l) && fields.get(l) !== '').map((l) => fields.get(l));
  const empty = (labels) => given(labels).every((v) => v === NONE_YET);
  const full = (labels) => given(labels).every((v) => v !== NONE_YET);
  const refusal = full(REFUSAL_FILLED) && empty(REFUSAL_EMPTY);
  if (status === 'awaiting selection') return empty(SELECTION_FIELDS) ? 'awaiting' : 'mixed';
  if (status === 'selected') return full(SELECTION_FIELDS) ? 'selected' : 'mixed';
  if (status === 'declined') return refusal ? 'declined' : 'mixed';
  if (empty(LATE_FIELDS)) return 'replaced-from-feedback';
  if (full(LATE_FIELDS)) return 'replaced-from-selected';
  return refusal ? 'replaced-from-declined' : 'mixed';
}

/**
 * The one finding of a mixed record: every selection and hand-off field on its side. Each Status reads them all (a
 * replaced record reads Chosen, Answers and Requested changes for the refusal shape), so the broken one is always named.
 */
function mixedFinding(fields) {
  const status = fields.get('Status');
  const labels = SELECTION_FIELDS.filter((l) => fields.has(l) && fields.get(l) !== '');
  const list = (xs) => xs.join(', ') || 'none';
  const yet = list(labels.filter((l) => fields.get(l) === NONE_YET));
  const filled = list(labels.filter((l) => fields.get(l) !== NONE_YET));
  const want = {
    'awaiting selection': 'every one stays "none yet" until the person answers',
    selected: 'a choice fills every one at once',
    declined: 'a refusal fills Person\'s words and Selected on at once and leaves every other one "none yet"',
    replaced: 'Selected on and the build hand-off are all "none yet" (replaced after feedback), all filled (a selected revision a later request replaced), or Selected on alone filled with Chosen, Answers and Requested changes "none yet" (a declined revision a later request replaced)',
  }[status];
  return `Status "${status}" does not fit its Selection and Build hand-off fields: "none yet" in ${yet}; filled in ${filled}; ${want}`;
}

// The optional parts CHOICE.md accounts for, by the name the field uses, and the key checkPage reports.
const OPTIONAL_PARTS = [['flow', 'flow'], ['storyboard', 'storyboard'], ['guarantees', 'guarantees'], ['position cue', 'cue']];

// The fields that list one line per question under them ("  - q-N: <text>"), so a ";" or "," in a question splits nothing.
const QUESTION_LISTS = ['Open questions', 'Ready answers'];

/** The "  - ..." lines right under a field's own line, without their dash. */
function linesUnder(text, label) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`- ${label}:`));
  const out = [];
  if (at !== -1) for (let i = at + 1; i < lines.length && /^[ \t]+- /.test(lines[i]); i += 1) out.push(lines[i].trim().slice(2));
  return out;
}

// The option lines ("- Option a: ...") as one field of the record, by the name a finding and the shown-field list use.
const OPTION_LINES = 'Option lines';
/** Each line of a record with the field it belongs to: a "- <label>:" line, and the "  - " lines right under it. */
function fieldsOfLines(text) {
  let at = null;
  return text.split('\n').map((line) => {
    const m = /^- ([^:]+):/.exec(line);
    if (m) at = /^Option [a-z]$/.test(m[1]) ? OPTION_LINES : m[1];
    else if (!/^[ \t]+- /.test(line)) at = null;
    return [line, at];
  }).filter(([, label]) => label !== null);
}

// A question or an answer as compared: case, runs of spaces and the punctuation it ends with do not count. The tail
// is trimmed by a backward loop, linear on a long run (security audit F2).
const PLAIN_TAIL = /[\s?.!:;,]/;
const plain = (s) => {
  const t = norm(s).toLowerCase();
  let end = t.length;
  while (end > 0 && PLAIN_TAIL.test(t[end - 1])) end -= 1;
  return t.slice(0, end);
};

/**
 * Findings for CHOICE.md against the options of its page. `options` null means the page is missing: nothing is
 * compared with it (its absence is a finding of its own).
 */
function checkChoice(text, { options = [], pageId, revision, parts = null, record = null, previous = null } = {}) {
  const findings = [];
  // The fields each finding concerns (OPTION_LINES for the option lines), carried beside the findings as `fields`.
  const carried = new Set();
  const add = (message, ...labels) => { findings.push(`[choice] ${message}`); for (const l of labels) carried.add(l); };
  const fields = readFields(text);
  // Each question list: its "  - q-N: <text>" lines, read whatever the page says, as [id, text].
  const lists = new Map(QUESTION_LISTS.map((label) => {
    const items = [];
    for (const line of linesUnder(text, label)) {
      const m = /^q-(\d+):\s+(\S.*)$/.exec(line);
      if (m) items.push([m[1], m[2]]);
      else add(`${label}: the line ${snippet(line.slice(0, 60))} is not "- q-N: <text>"`, label);
    }
    return [label, items];
  }));
  for (const label of CHOICE_FIELDS) {
    const listed = QUESTION_LISTS.includes(label) ? linesUnder(text, label).length : 0;
    if (labelLines(text, label) > 1) add(`field ${TWICE(label)}`, label);
    if (!fields.has(label)) add(`field ${snippet(label)} is missing`, label);
    else if (QUESTION_LISTS.includes(label) && fields.get(label) === '' && !listed) add(`field ${snippet(label)} is empty; write "none", or one "- q-N: <text>" line per question under it`, label);
    else if (QUESTION_LISTS.includes(label) && fields.get(label) !== '' && (fields.get(label) !== 'none' || listed)) add(`field ${snippet(label)} is "none" with no lines under it, or empty with one "- q-N: <text>" line per question under it`, label);
    else if (fields.get(label) === '' && !QUESTION_LISTS.includes(label)) add(`field ${snippet(label)} is empty; write "none" when there is nothing`, label);
  }
  // Inline code may name a placeholder on purpose (`<revision-dir>`), and so may an address form (/docs/<id>); field values may not.
  // The person's quoted words are theirs ("Show <Admin> settings.", "<Admin>"), so only the template's own placeholder counts.
  const unquoted = text.replace(/^(- (?:Request|Person's words): )(".*")[ \t]*$/gm, (m, head, quote) => (quote === TEMPLATE_REQUEST ? m : `${head}""`));
  const lineFields = fieldsOfLines(text);
  for (const m of new Set(dropAddresses(unquoted.replace(/`[^`\n]*`/g, ''), ADDRESS_FORM_TEXT).match(/<[a-z@][^<>\n]*>/gi) ?? [])) add(`placeholder ${clip(m)} left`, ...lineFields.filter(([line]) => line.includes(m)).map(([, label]) => label));
  if (pageId && fields.has('Page id') && fields.get('Page id') !== pageId) add(`Page id ${snippet(fields.get('Page id'))} is not the folder's ${snippet(pageId)}`, 'Page id');
  if (revision && fields.has('Revision') && fields.get('Revision') !== revision) add(`Revision ${snippet(fields.get('Revision'))} is not the folder's ${snippet(revision)}`, 'Revision');
  // In a revision folder the record names the page beside it, which is always proposal.html.
  if (revision && fields.has('Proposal') && fields.get('Proposal') !== 'proposal.html') add(`Proposal ${snippet(fields.get('Proposal'))} is not "proposal.html", the page of this revision folder`, 'Proposal');
  // The revision number is a BigInt of the digits, never a Number: the predecessor it names is read
  // exactly, so a suffix past 2**53 - 1 still replaces the revision one below it.
  const revNo = /^r(\d+)$/.exec(fields.get('Revision') ?? '')?.[1];
  const rev = revNo === undefined ? 0n : BigInt(revNo);
  // A revision is named as its folder is (r1, r2, ...): r0 or a leading zero (r007) names no revision.
  if (revNo !== undefined && !REVISION.test(`r${revNo}`)) add(`Revision ${snippet(fields.get('Revision'))} names no revision: a revision is r1, r2, and so on, with no leading zero`, 'Revision');
  else if (rev && fields.has('Replaces')) {
    const want = rev > 1n ? `r${rev - 1n}` : 'none';
    if (fields.get('Replaces') !== want) add(`Replaces is ${snippet(fields.get('Replaces'))}; revision r${clip(revNo)} replaces ${clip(want)}`, 'Replaces');
  }
  // Optional parts: each one considered, "added" or "not added" with its reason, and what the page has
  if (fields.has('Optional parts') && fields.get('Optional parts') !== '') {
    const said = new Map();
    for (const item of fields.get('Optional parts').split(';')) {
      const m = /^\s*([a-z][a-z ]*?):\s*(added|not added)\b,?\s*(.*)$/i.exec(item);
      if (m) said.set(m[1].toLowerCase(), { added: m[2].toLowerCase() === 'added', why: m[3].trim() });
    }
    for (const [name, key] of OPTIONAL_PARTS) {
      const entry = said.get(name);
      if (!entry) { add(`Optional parts does not say whether the ${name} was added ("${name}: added, <why>" or "${name}: not added, <why>")`, 'Optional parts'); continue; }
      if (entry.why.split(/\s+/).filter(Boolean).length < 3) add(`Optional parts: the ${name} needs its reason, three words or more`, 'Optional parts');
      const was = name.endsWith('s') ? 'were' : 'was';
      if (parts && key && entry.added !== parts[key]) add(`Optional parts says the ${name} ${was} ${entry.added ? '' : 'not '}added, but the page ${parts[key] ? 'has' : 'has no'} ${name}`, 'Optional parts');
    }
  }
  const status = fields.get('Status');
  if (status !== undefined && !STATUSES.includes(status)) add(`unknown Status ${snippet(status)}; one of ${STATUSES.join(', ')}`, 'Status');
  const listed = [...text.matchAll(/^- Option ([a-z]): \S/gm)].map((m) => m[1]);
  const design = fields.get('Design');
  if (design !== undefined && !['one', 'options'].includes(design)) add('Design is "one" or "options"', 'Design');
  if (design === 'options' && listed.length < 2) add('Design is "options" but fewer than two "- Option <letter>:" lines', 'Design', OPTION_LINES);
  if (design === 'one' && listed.length) add('Design is "one" but option lines are listed', 'Design', OPTION_LINES);
  if (options?.length && listed.join() !== options.join()) add(`options ${clip(listed.join(', ') || 'none')} differ from the page's ${clip(options.join(', '))}`, 'Design', OPTION_LINES);
  if (options && !options.length && design === 'options') add('the page shows one design but CHOICE.md lists options', 'Design', OPTION_LINES);
  if (record) {
    // Each option line starts with the option's name as the page's h3 gives it ("- Option a: Table. Best for: ...").
    for (const [, letter, rest] of text.matchAll(/^- Option ([a-z]): (.*)$/gm)) {
      const name = record.names.get(letter);
      const after = rest.slice(name?.length ?? 0, (name?.length ?? 0) + 1);
      if (name && (rest.slice(0, name.length).toLowerCase() !== name.toLowerCase() || /[\p{L}\p{N}]/u.test(after))) add(`Option ${letter} does not start with the page's name for it, ${snippet(name)}`, OPTION_LINES);
    }
    const rec = fields.get('Recommended');
    if (rec !== undefined && options.length && record.recommended && /^([a-z])\b/i.exec(rec)?.[1].toLowerCase() !== record.recommended) add(`Recommended ${snippet(rec.slice(0, 40))} does not start with the page's recommended option, ${clip(record.recommended)}`, 'Recommended');
    if (rec !== undefined && !options.length && !/^none\b/.test(rec)) add('Recommended is "none" with one design: the page recommends no option', 'Recommended');
    // Open questions: a line per question of the page, in its order, the page's question with the part it touches in brackets
    // after it; Ready answers: a line per question of the answer block, its suggested answer marked "(suggested)".
    const ids = (xs) => clip(xs.map((q) => `q-${q}`).join(', ') || 'none');
    const open = lists.get('Open questions');
    if (fields.has('Open questions') && open.map(([id]) => id).join() !== record.questions.join()) add(`Open questions lists ${ids(open.map(([id]) => id))}; the page asks ${ids(record.questions)}`, 'Open questions');
    for (const [id, said] of open) {
      const asked = record.texts.get(id);
      if (asked === undefined) continue;
      const want = plain(asked);
      const have = norm(said).toLowerCase();
      if (plain(have) !== want && !(have.startsWith(want) && /^[?.!:;,]*\s*\([^()]*\)$/.test(have.slice(want.length)))) add(`Open questions q-${clip(id)} is not the page's question ${snippet(asked)} (with the part it touches in brackets after it)`, 'Open questions');
      // The bracket carries the page's note on the part it touches word for word, and is absent when the page has no note.
      // A note with brackets in it is a page finding already.
      const touch = record.touches.get(id);
      const bracket = /\(([^()]*)\)$/.exec(norm(said))?.[1];
      // Empty brackets name no part, whatever the page's note: a finding of their own instead of a mismatch.
      if (bracket !== undefined && !norm(bracket) && have.startsWith(want)) add(`Open questions q-${clip(id)} ends with empty brackets; name the part the question touches in them, or drop them when the page gives no note`, 'Open questions');
      else if (typeof touch === 'string' && !/[()]/.test(touch) && norm(bracket ?? '') !== touch) add(`Open questions q-${clip(id)} does not end with the page's note on the part it touches, ${snippet(`(${touch})`)}, word for word`, 'Open questions');
      else if (touch === undefined && bracket !== undefined && plain(have) !== want && have.startsWith(want)) add(`Open questions q-${clip(id)} ends with a note in brackets, but the page gives q-${clip(id)} no note on the part it touches`, 'Open questions');
    }
    const ready = lists.get('Ready answers');
    if (fields.has('Ready answers') && ready.map(([id]) => id).join() !== record.answered.join()) add(`Ready answers list ${ids(ready.map(([id]) => id))}; the answer block of the page asks ${ids(record.answered)}`, 'Ready answers');
    for (const [id, said] of ready) {
      const have = norm(said).toLowerCase();
      if (have.split('(suggested)').length !== 2) { add(`Ready answers q-${clip(id)} marks ${have.split('(suggested)').length - 1} answers "(suggested)"; exactly one`, 'Ready answers'); continue; }
      const sug = record.suggested.get(id);
      if (!sug) continue;
      // The label keeps its punctuation ("Yes!"), as in the whole-list comparison below; only case and whitespace are normalised.
      const mark = `${norm(sug).toLowerCase()} (suggested)`;
      if (!(have === mark || have.startsWith(`${mark},`) || have.endsWith(`, ${mark}`) || have.includes(`, ${mark},`))) { add(`Ready answers q-${clip(id)} does not mark the page's suggested answer ${snippet(sug)} as "(suggested)"`, 'Ready answers'); continue; }
      // The whole list as one string: an answer may hold ", " itself, so the list is never split.
      const all = record.answers.get(id);
      if (all !== undefined && plain(have) !== plain(all)) add(`Ready answers q-${clip(id)} is not the page's answers ${snippet(all)}`, 'Ready answers');
    }
  }
  // Decisions cite open questions by id: each one a question of this page, or of the revision it replaces when that page is beside it.
  // A decision still "open q-N" waits on a question of this page; only an answered or replaced one cites the revision before.
  const current = new Set(record ? record.questions : lists.get('Open questions').map(([id]) => id));
  const known = new Set([...current, ...(previous?.questions ?? [])]);
  const decisions = fields.get('Decisions') ?? '';
  const openIds = new Set([...decisions.matchAll(/\bopen q-(\d+)\b/g)].map((m) => m[1]));
  for (const id of openIds) if (!current.has(id)) add(`Decisions leave q-${clip(id)} open, which is no open question of this page; an open decision waits on a question the page asks`, 'Decisions');
  for (const id of new Set([...decisions.matchAll(/\bq-(\d+)\b/g)].map((m) => m[1]))) {
    if (!openIds.has(id) && !known.has(id)) add(`Decisions cite q-${clip(id)}, which is no open question of this page${previous ? ` or of ${previous.revision}` : ''}`, 'Decisions');
  }
  const valid = design === 'one' ? ['design'] : listed;
  // A replaced revision keeps the option that was chosen, so the value is checked whenever it is given.
  if (fields.has('Chosen') && fields.get('Chosen') !== NONE_YET && fields.get('Chosen') !== '' && !valid.includes(fields.get('Chosen').toLowerCase())) add(`Chosen ${snippet(fields.get('Chosen'))} is not one of ${clip(valid.join(', '))}`, 'Chosen');
  // One requirement table for every record state: what each Selection and Build hand-off field holds.
  const state = recordState(fields);
  if (state === 'mixed') add(mixedFinding(fields));
  if (RECORD_STATES.includes(state)) {
    for (const [labels, ...kinds] of FIELD_RULES) {
      const kind = kinds[RECORD_STATES.indexOf(state)];
      for (const label of labels) {
        const value = fields.get(label);
        if (value === undefined || value === '' || REQUIREMENTS[kind].fits(value)) continue;
        add(REQUIREMENTS[kind].say(label, value, STATE_WORDS[state]), label);
      }
    }
  }
  return Object.defineProperty(findings, 'fields', { value: carried });
}

/** The largest file the check reads: a proposal page, its look file, its CHOICE.md. */
const CAPS = { 'proposal.html': 2 * 1024 * 1024, 'look.json': 2 * 1024 * 1024, 'survey.json': 2 * 1024 * 1024, 'CHOICE.md': 256 * 1024, 'declined.md': 256 * 1024 };
/**
 * A record file is published whole: written to ".<name>.tmp" in the same folder, checked, then renamed over <name>
 * (references/record.md, "Entering again"). A folder check and the entry state ignore these files; the agent removes them.
 */
const TEMP_OF = { 'CHOICE.md': '.CHOICE.md.tmp', 'declined.md': '.declined.md.tmp' };
// A page id is never shaped like a revision (r1, r2, ...): such a folder would read as a revision folder.
const PAGE_ID = /^(?!r[1-9]\d*$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REVISION = /^r[1-9]\d*$/;
// The Revision line of templates/CHOICE.md before it is filled.
const TEMPLATE_REVISION = '<r1, r2, ...>';
// templates/CHOICE.md as the skill ships it, read once: a CHOICE.md equal to it byte for byte is an unfinished record.
let choiceTemplateBytes = null;
const choiceTemplate = () => (choiceTemplateBytes ??= readFileSync(path.join(here, '../templates/CHOICE.md')));

/** What is wrong with the shape of a parsed look file (look.json, or an older survey.json) where the check reads it; an empty list when nothing is. */
function surveyShape(survey) {
  if (!survey || typeof survey !== 'object' || Array.isArray(survey)) return ['not a JSON object'];
  const wrong = [];
  const textMap = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string');
  if (survey.look !== undefined && !textMap(survey.look)) wrong.push('look is not an object of text values');
  else if (survey.look) {
    for (const [key, value] of Object.entries(survey.look)) {
      // A legacy "unresolved" stands until the page fills it with a reason (checkAgainstSurvey);
      // every other value must fit the kind of the property the drawing kit defines.
      if (!LOOK_KINDS.has(key)) wrong.push(`look.${clip(key)} is not a property the drawing kit defines`);
      else if (value !== 'unresolved' && !lookValueFits(key, value)) wrong.push(`look.${clip(key)} is not a ${kindText(LOOK_KINDS.get(key))}`);
    }
  }
  if (survey.variants !== undefined && survey.variants !== null && !textMap(survey.variants)) wrong.push('variants is not an object of text values');
  // The theme mode of the captured look (palette design, section 2): one value, and one the frame's frame-look
  // block can set, so it stands only beside look values the frame reads.
  const scheme = survey.colorScheme;
  if (scheme !== undefined && scheme !== null && !['light', 'dark'].includes(scheme)) wrong.push('colorScheme is neither "light" nor "dark"');
  if (['light', 'dark'].includes(scheme) && !FRAME_LOOK_GROUPS.some((g) => g.keys.some((k) => survey.look?.[k] !== undefined))) {
    wrong.push('colorScheme stands without a look value the frame reads; record it with the app\'s captured look values, or leave it out');
  }
  // The groups the look's contrast leaves out, as the frame-look check reconstructs them (the surfaces
  // among them: the block paints them with the background and a --surface-edge edge, the record still
  // names the group): group, the lowest failing ratio (null when the group falls back with another),
  // and the reason.
  if (survey.frameFallback !== undefined && survey.frameFallback !== null) {
    if (!Array.isArray(survey.frameFallback)) wrong.push('frameFallback is not a list of the groups the look\'s contrast leaves out');
    else for (const entry of survey.frameFallback) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) wrong.push('frameFallback holds an entry that is not an object');
      else if (typeof entry.group !== 'string' || !FRAME_LOOK_GROUPS.some((g) => g.name === entry.group)) wrong.push(`frameFallback group ${clip(entry.group)} is not a frame-look group`);
      else if (entry.ratio !== null && typeof entry.ratio !== 'number') wrong.push(`frameFallback ratio of ${clip(entry.group)} is neither a number nor null`);
      else if (typeof entry.why !== 'string' || entry.why === '') wrong.push(`frameFallback entry of ${clip(entry.group)} holds no why text`);
    }
  }
  if (survey.brandDefs !== undefined && survey.brandDefs !== null && typeof survey.brandDefs !== 'string') wrong.push('brandDefs is neither text nor null');
  const mark = survey.brandMark;
  if (mark !== undefined && mark !== null) {
    // The mark shapes are the ones this skill's references document for brandMark; an unknown kind is refused
    // here, before any page comparison reads it.
    if (typeof mark !== 'object' || Array.isArray(mark) || typeof mark.kind !== 'string') wrong.push('brandMark is not an object with a kind');
    else if (!['svg', 'raster', 'initials'].includes(mark.kind)) wrong.push(`brandMark kind ${snippet(mark.kind)} is not a mark shape of "The brandMark shapes"`);
    else if (mark.kind === 'svg' && typeof mark.svg !== 'string') wrong.push('brandMark of kind svg holds no svg text');
    else if (mark.kind === 'raster') {
      const src = typeof mark.src === 'string' ? mark.src : '';
      if (!DATA_IMAGE.test(src)) wrong.push('brandMark of kind raster holds no data: png, jpeg, gif or webp image in src');
      else if (Buffer.from(src.slice(src.indexOf(',') + 1), 'base64').length > RASTER_CAP) wrong.push(`brandMark of kind raster holds an image over the ${RASTER_CAP} byte cap`);
    }
  }
  return wrong;
}

// Only a path that is not there is missing (ENOENT; ENOTDIR when a file stands where a folder on the way should be;
// ENAMETOOLONG, a name no folder can hold). Any other error (EACCES on a folder without search permission) is thrown:
// what the check cannot look at is never absent, so a written record behind it is never read as unfinished and removed.
const ABSENT = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG']);
const lstatOrNull = (file) => { try { return lstatSync(inPlace(file)); } catch (err) { if (ABSENT.has(err.code)) return null; throw err; } };
const isMissing = (file) => { try { lstatSync(inPlace(file)); return false; } catch (err) { return ABSENT.has(err.code); } };
/** The exact number of a revision name: a BigInt of its digits, never a Number, which rounds a suffix
 * past 2**53 - 1 and would read r9999999999999999 as the same revision as r10000000000000000, naming
 * the wrong folder the highest and the wrong one for removal. */
const revisionNumber = (name) => BigInt(name.slice(1));

// Opened read-only, never through a symbolic link (O_NOFOLLOW, where the system has it), and never left waiting on a
// FIFO (O_NONBLOCK).
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
/**
 * A record file read through one descriptor, so what is checked is what is read: { text } for a regular file under
 * `cap`, else { why } with the reason it is not read ('link', 'not a file', 'over', with its size, or 'error', with its
 * code). At most cap + 1 bytes are read, so a file that grows past the cap after its size was taken is still refused.
 */
function readCapped(file, cap) {
  let fd;
  try {
    fd = openSync(inPlace(file), READ_FLAGS);
  } catch (err) {
    if (err?.code === 'ELOOP' || err?.code === 'EMLINK') return { why: 'link' };
    return { why: 'error', code: err?.code ?? 'error' };
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return { why: 'not a file' };
    if (stat.size > cap) return { why: 'over', size: stat.size };
    const buf = Buffer.alloc(cap + 1);
    let got = 0;
    for (let n = 1; n > 0 && got <= cap; got += n) n = readSync(fd, buf, got, cap + 1 - got, null);
    if (got > cap) return { why: 'over', size: got };
    return { text: buf.toString('utf8', 0, got), bytes: buf.subarray(0, got) };
  } catch (err) {
    return { why: 'error', code: err?.code ?? 'error' };
  } finally {
    closeSync(fd);
  }
}

/**
 * What a revision folder's record is: `written` (a real folder holding a regular CHOICE.md under its cap whose
 * Revision names the folder, with its fields), `uncommitted` (a real folder with no CHOICE.md, or with one that is
 * templates/CHOICE.md unchanged, byte for byte: unfinished, with `why` naming which), `damaged` (a CHOICE.md that is
 * not a regular file, is over the cap or cannot be read or looked up, one whose Revision is missing, empty, names
 * another revision or no revision name, one that keeps the template's placeholder Revision but differs from the
 * template, or a revision entry that is no real folder: kept and reported, never removed), or `missing`. A readable
 * record that is not the template byte for byte keeps its normal state: only a wrong or placeholder Revision makes it
 * damaged, and every other error of a readable record is a finding of CHOICE.md (record-findings), never damage.
 * "Lower" in the entry rules always means the next revision folder below that exists, whatever its number.
 */
function recordAt(pageFolder, revision) {
  const dir = path.join(pageFolder, revision);
  const file = path.join(dir, 'CHOICE.md');
  let dirStat;
  let stat;
  try {
    dirStat = lstatOrNull(dir);
    stat = dirStat?.isDirectory() ? lstatOrNull(file) : null;
  } catch (err) {
    return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] cannot be looked up (${err.code ?? 'error'}); the record is kept and reported, never removed` };
  }
  if (!dirStat) return { kind: 'missing' };
  if (!dirStat.isDirectory()) return { kind: 'damaged', why: `${clip(revision)}: [record] ${dirStat.isSymbolicLink() ? 'a symbolic link' : 'a file'}, not a revision folder` };
  if (!stat) return { kind: 'uncommitted', why: 'no CHOICE.md' };
  if (!stat.isFile()) return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] ${stat.isSymbolicLink() ? 'a symbolic link' : 'not a regular file'}; the record cannot be read` };
  // Read through one descriptor: the file read is the file whose kind and size are checked.
  const read = readCapped(file, CAPS['CHOICE.md']);
  if (read.why === 'link') return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] a symbolic link; the record cannot be read` };
  if (read.why === 'not a file') return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] not a regular file; the record cannot be read` };
  if (read.why === 'over' || stat.size > CAPS['CHOICE.md']) return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] ${read.size ?? stat.size} bytes, over the ${CAPS['CHOICE.md']} byte cap; the record cannot be read` };
  if (read.why) return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] cannot be read (${clip(read.code)})` };
  const fields = readFields(read.text);
  const named = fields.get('Revision');
  if (named === revision) return { kind: 'written', fields };
  // Only the template itself, byte for byte, is an unfinished record. A readable record that is not the template
  // keeps its normal state, whatever its Revision says: only a wrong or placeholder Revision makes it damaged,
  // and every other error of it is a finding of CHOICE.md, never damage. Removing it could destroy a record, so
  // it is kept and reported.
  if (named === TEMPLATE_REVISION) {
    if (read.bytes.equals(choiceTemplate())) return { kind: 'uncommitted', why: 'a CHOICE.md that is templates/CHOICE.md unchanged' };
    return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] keeps the template's placeholder Revision but differs from templates/CHOICE.md; the record is kept and reported, never removed` };
  }
  const what = named === undefined ? 'has no "- Revision:" line' : named === '' ? 'has an empty Revision' : REVISION.test(named) ? `names Revision ${snippet(named)}, another revision` : `names Revision ${snippet(named)}, no revision folder name`;
  return { kind: 'damaged', why: `${clip(revision)}/CHOICE.md: [record] ${what}; the record is kept and reported, never removed` };
}

/** The fields of a written revision, or null. */
const writtenRecord = (pageFolder, revision) => {
  const rec = recordAt(pageFolder, revision);
  return rec.kind === 'written' ? rec.fields : null;
};

// A revision's answer that a later revision replaces: the one before it is still selected or declined while this one,
// written and awaiting selection, replaces it (references/record.md, "Entering again", replace-pending).
const ANSWERED = ['selected', 'declined'];
// A replaced revision whose choice or refusal is kept: it needs the revision that replaces it.
const REPLACED_ANSWER = { 'replaced-from-selected': 'a selected revision', 'replaced-from-declined': 'a declined revision' };

/**
 * The record against the revisions beside it: the one before it is replaced (or still selected or declined while this
 * one, awaiting selection, replaces it), and a selected or declined revision a later request replaced has the revision
 * that replaces it.
 */
function lineageFindings(pageFolder, revision, fields) {
  const out = [];
  const n = revisionNumber(revision);
  const before = `r${n - 1n}`;
  if (n > 1n && lstatOrNull(path.join(pageFolder, before))) {
    const prev = recordAt(pageFolder, before);
    const status = prev.fields?.get('Status');
    const pending = ANSWERED.includes(status) && fields.get('Status') === 'awaiting selection';
    const what = prev.kind === 'written' ? `${snippet(status)}` : prev.kind === 'damaged' ? 'a damaged record' : 'no written revision';
    if (status !== 'replaced' && !pending) out.push(`[record] ${clip(before)} beside it is ${what}, not replaced: a revision replaces the one before it (references/record.md, "Entering again")`);
  }
  const answer = REPLACED_ANSWER[recordState(fields)];
  if (answer) {
    const after = `r${n + 1n}`;
    if (writtenRecord(pageFolder, after)?.get('Replaces') !== revision) out.push(`[record] ${answer} becomes replaced only after the revision that replaces it is written; no written ${clip(after)} beside it replaces ${clip(revision)}`);
  }
  return out;
}

/** The rows of references/record.md, "Entering again", in order: the first that matches the record folder applies. */
export const ENTRY_STATES = ['no-record', 'declined', 'uncommitted', 'damaged', 'page-missing', 'replace-pending', 'lineage-broken', 'record-findings', 'revision-declined', 'page-findings', 'selected', 'awaiting', 'replaced'];

// The file a finding of checkTarget names: its label before the first ": ".
const fileOf = (finding) => finding.slice(0, finding.indexOf(': '));
// The findings of the files checkTarget could not read (fileStatus "unreadable"): such a folder is damaged. Readability
// comes from fileStatus alone, never from the words of a finding, so a record that quotes a diagnostic is not damaged.
const unreadFindings = (found) => found.filter((f) => found.fileStatus[fileOf(f)] === 'unreadable');

/** What is wrong with a refusal before any revision (declined.md): its heading, its date and the person's words. */
function declinedFindings(text) {
  const out = [];
  const first = text.split('\n').find((l) => l.trim() !== '');
  if (first?.trim() !== '# Declined') out.push('[record] does not start with the heading "# Declined"');
  const field = (label) => new RegExp(`^- ${label}:[ \\t]*(.*)$`, 'm').exec(text)?.[1].trim();
  if (!isDate(field('Date'))) out.push('[record] "- Date: <YYYY-MM-DD>" is missing or not a date');
  if (!isQuoted(field("Person's words"))) out.push('[record] "- Person\'s words:" is missing or not the refusal quoted word for word, in double quotes');
  for (const label of ['Date', "Person's words"]) if (labelLines(text, label) > 1) out.push(`[record] ${TWICE(label)}`);
  return out;
}

/**
 * The findings of a refusal mark file (declined.md, or its temporary file before it is published), as `name: message`,
 * with the same non-enumerable `fileStatus` as checkTarget: the mark's name mapped to read, unreadable or missing.
 */
function markFindings(file) {
  const name = path.basename(file);
  const result = (status, findings) => Object.defineProperty(findings, 'fileStatus', { value: { [name]: status } });
  const stat = lstatOrNull(file);
  if (!stat) return result('missing', [`${name}: [record] missing`]);
  if (stat.isSymbolicLink()) return result('unreadable', [`${name}: ${LINK_REFUSAL}`]);
  if (!stat.isFile()) return result('unreadable', [`${name}: [record] not a regular file`]);
  const read = readCapped(file, CAPS['declined.md']);
  if (read.why === 'link') return result('unreadable', [`${name}: ${LINK_REFUSAL}`]);
  if (read.why === 'not a file') return result('unreadable', [`${name}: [record] not a regular file`]);
  if (read.why === 'over' || stat.size > CAPS['declined.md']) return result('unreadable', [`${name}: [record] ${read.size ?? stat.size} bytes, over the ${CAPS['declined.md']} byte cap; it is not read`]);
  if (read.why) return result('unreadable', [`${name}: [record] cannot be read (${clip(read.code)})`]);
  return result('read', declinedFindings(read.text).map((f) => `${name}: ${f}`));
}

const damaged = (findings) => ({ state: 'damaged', findings });

/** The entry state of a page folder and the findings behind it: the row of references/record.md that applies. */
function entryOf(at) {
  let folder;
  try { folder = lstatOrNull(at); } catch { return damaged([`${clip(path.basename(at))}: [record] the page folder cannot be read`]); }
  if (!folder) return { state: 'no-record', findings: [] };
  if (!folder.isDirectory()) return damaged([`${clip(path.basename(at))}: [record] not a page folder`]);
  // Only rN entries are revisions: a temporary file (.CHOICE.md.tmp, .declined.md.tmp) is never one.
  const revisions = readdirSync(at).filter((name) => REVISION.test(name)).sort((a, b) => { const x = revisionNumber(a), y = revisionNumber(b); return x < y ? -1 : x > y ? 1 : 0; });
  if (!revisions.length) {
    if (!lstatOrNull(path.join(at, 'declined.md'))) return { state: 'no-record', findings: [] };
    // A refusal counts only when it is whole; anything else is a mark the person may have meant, kept and reported.
    const wrong = markFindings(path.join(at, 'declined.md'));
    return wrong.length ? damaged(wrong) : { state: 'declined', findings: [] };
  }
  const top = revisions.at(-1);
  const rec = recordAt(at, top);
  // Once a revision exists declined.md decides nothing, but one that is a symbolic link or no regular file is still
  // damage: the next publication of a refusal (mv -f onto it) would write where the link leads. Read before every
  // damaged return, the unfinished highest revision's included, so a damaged record never hides a linked mark beside it.
  const mark = lstatOrNull(path.join(at, 'declined.md'));
  const badMarks = mark && !mark.isFile() ? [`declined.md: ${mark.isSymbolicLink() ? LINK_REFUSAL : '[record] not a regular file'}`] : [];
  if (rec.kind === 'uncommitted') {
    // Only the highest revision is ever removed: an unfinished one above the next lower revision folder that exists, when
    // that one is not written, is damage, since removing it would leave that one the highest, unfinished in its turn.
    // The next lower folder is the second highest by number, not r<n-1>: a gap in the numbers hides nothing.
    const prevName = revisions.at(-2);
    const below = prevName ? recordAt(at, prevName) : null;
    if (below?.kind === 'damaged') return damaged([below.why, ...badMarks]);
    if (below && below.kind !== 'written') return damaged([`${clip(top)}: [record] ${rec.why}, an unfinished revision, above ${clip(prevName)}, which is not written either; both are kept and reported, never removed`, ...badMarks]);
    // A mark that is not valid beside it is damage first (the documented order): the folder is kept and reported.
    if (badMarks.length) return damaged(badMarks);
    return { state: 'uncommitted', top, findings: [`${clip(top)}: [record] ${rec.why}: an unfinished revision, removed before the record is read again`] };
  }
  // A record the check cannot read (a link, no regular file, over the cap, a read or lookup error, a revision entry
  // that is no real folder) is damaged like a wrong Revision: kept and reported, never published again, since a
  // publication (mv -f) onto a linked entry would write into the record it leads to.
  if (rec.kind === 'damaged') return damaged([rec.why, ...badMarks]);
  if (badMarks.length) return damaged(badMarks);
  const { fields } = rec;
  const state = recordState(fields);
  const n = revisionNumber(top);
  const before = `r${n - 1n}`;
  const prev = n > 1n ? recordAt(at, before) : null;
  // The pair a stopped revise leaves: this revision written and awaiting selection, naming the one before it, which is
  // still selected or declined. Only a pair whose two records check clean is finished automatically.
  const pair = n > 1n && fields.get('Replaces') === before && prev.kind === 'written' && ANSWERED.includes(prev.fields.get('Status')) && fields.get('Status') === 'awaiting selection';
  if (pair) {
    const old = checkTarget(path.join(at, before));
    // A missing page of the revision before is lost history, as row 5 is for the highest one: the pair is damaged, with
    // the findings of its record, which is checked without the page.
    const lost = (f) => old.fileStatus[fileOf(f)] === 'unreadable' || fileOf(f) === 'CHOICE.md' || (fileOf(f) === 'proposal.html' && old.fileStatus['proposal.html'] === 'missing');
    const bad = old.filter(lost).map((f) => `${before}/${f}`);
    // The page of the revision before is kept as it was shown: its own page findings do not stop the change.
    if (bad.length) return damaged(bad);
  }
  // The revision before it cannot be read (a denied folder, a record that is no regular file, a malformed Revision): it is
  // kept and reported as damaged, never read as an unwritten revision.
  if (prev?.kind === 'damaged') return damaged([prev.why]);
  if (!lstatOrNull(path.join(at, top, 'proposal.html'))) return { state: 'page-missing', findings: [`${clip(top)}/proposal.html: [record] missing from a written revision; it is never drawn again`] };
  const found = checkTarget(path.join(at, top));
  const unread = unreadFindings(found);
  if (unread.length) return damaged(unread.map((f) => `${top}/${f}`));
  const now = found.map((f) => `${top}/${f}`);
  const isRecord = (f) => f.startsWith(`${top}/CHOICE.md: `);
  if (pair) {
    // The new record is repaired before the change it would finish.
    if (now.some(isRecord)) return { state: 'record-findings', findings: now };
    return { state: 'replace-pending', findings: [`${clip(before)}/CHOICE.md: [record] still ${prev.fields.get('Status')} while ${clip(top)} replaces it; its Status becomes replaced`] };
  }
  // Only a Replaces naming another revision breaks the lineage; "none", a missing or a malformed value is a finding
  // of CHOICE.md itself (row 8), the same as on r1.
  const names = REVISION.test(fields.get('Replaces') ?? '');
  if (n > 1n && ((names && fields.get('Replaces') !== before) || prev.kind !== 'written' || !String(recordState(prev.fields)).startsWith('replaced-'))) {
    const what = prev.kind === 'written' ? `${snippet(prev.fields.get('Status'))} (${recordState(prev.fields)})` : prev.kind === 'damaged' ? 'a damaged record' : 'no written revision';
    return { state: 'lineage-broken', findings: [`${clip(top)}/CHOICE.md: [record] Replaces ${snippet(fields.get('Replaces') ?? '')}, and ${clip(before)} beside it is ${what}: ${clip(top)} does not follow from ${clip(before)}`] };
  }
  if (REPLACED_ANSWER[state]) return { state: 'lineage-broken', findings: [`${clip(top)}/CHOICE.md: [record] ${REPLACED_ANSWER[state]} replaced by a later request, with no revision after it`] };
  // Any finding in CHOICE.md is repaired first, whatever the page or the look file show beside it.
  if (now.some(isRecord)) return { state: 'record-findings', findings: now };
  // A valid refusal is the answer, whatever the frozen page shows: its findings are reported with it.
  if (state === 'declined') return { state: 'revision-declined', findings: now };
  if (now.length) return { state: 'page-findings', findings: now };
  const clean = { selected: 'selected', awaiting: 'awaiting', 'replaced-from-feedback': 'replaced' }[state];
  if (!clean) throw new Error(`no row of "Entering again" matches ${top} in record state ${state}`);
  return { state: clean, findings: now };
}

/**
 * The entry state (the row of references/record.md, "Entering again", that applies; main prints it as "state: <name>")
 * and its findings, with `top`, the unfinished highest revision, in the uncommitted row; a check that cannot finish
 * names the folder damaged, never clean or without a record.
 */
function entry(pageFolder) {
  try {
    const at = path.resolve(pageFolder);
    const found = entryOf(at);
    // A page in the page folder itself, outside any revision folder, is a copy mistake: named beside the row it is in.
    let stray = false;
    try { stray = lstatOrNull(path.join(at, 'proposal.html')) !== null; } catch { /* a folder entryOf could not read */ }
    if (stray) found.findings = [...found.findings, `proposal.html: ${STRAY_PAGE}`];
    return found;
  } catch (err) {
    return damaged([`${clip(path.basename(path.resolve(pageFolder)))}: [external] the check stopped on an unexpected error (${String(err?.message ?? err).slice(0, 200)}); the folder is not clean`]);
  }
}

// The one mark of this skill, a refusal before any revision (references/record.md, row 1): its cells of the publish table.
const MARK_INSTEAD = {};
const MARK_CELLS = { 'no-record': { 'mark-declined': { create: true, as: ['declined'] } } };

/**
 * The decision fields (references/record.md, "Publishing", one list): Status, then every field under "Selection" and
 * "Build hand-off", the fields the person's answer fills. A publication into a revision that already has a record fills
 * an empty one ("none yet", or no value) and never changes a filled one; Status is filled once it is not "awaiting
 * selection".
 */
const DECISION_FIELDS = ['Status', ...SELECTION_FIELDS];
const isOpenField = (label, value) => value === undefined || value === '' || value === NONE_YET || (label === 'Status' && value === 'awaiting selection');
/**
 * The fields of the shown revision (references/record.md, "Publishing", the second list): every field filled when the
 * revision is published that is not a decision field, the option lines among them. None is filled at choice time. A
 * publication into a revision that already has a record changes one only where the check names a finding in it.
 */
const SHOWN_FIELDS = [...CHOICE_FIELDS.filter((l) => !DECISION_FIELDS.includes(l)), OPTION_LINES];
/** A shown field as compared: its value with the "  - " lines under it; the option lines all together. */
const shownValue = (text, label) => (label === OPTION_LINES ? text.split('\n').filter((l) => /^- Option [a-z]:/.test(l)) : [readFields(text).get(label) ?? '', ...linesUnder(text, label)]).join('\n');

// The damaged group: nothing is published over it, the same bytes neither, with its row's action.
const DAMAGED_GROUP = {
  damaged: 'report the findings with the folder\'s absolute path and ask the person what to do',
  'page-missing': 'report it with the folder\'s absolute path and ask the person what to do; the page is never drawn again',
  'lineage-broken': 'report the check\'s line with the folder\'s absolute path and ask the person what to do',
};
// What a publication is (references/record.md, "Publishing", its columns), named in a refusal.
const COLUMN_WORDS = {
  awaiting: 'a record awaiting selection',
  selected: 'a selected record',
  'declined-rec': 'a declined record',
  'replaced-fb': 'a record replaced after feedback',
  'replaced-st': 'a record replaced by its Status alone',
  'mark-declined': 'declined.md',
  'mark-offered': 'offered.md',
  'mark-skipped': 'skipped.md',
};
const MARK_COLUMN = { 'declined.md': 'mark-declined', 'offered.md': 'mark-offered', 'skipped.md': 'mark-skipped' };
// What to do instead of a refused publication, by the state of the page folder now.
const INSTEAD = {
  'no-record': 'a drawing starts r1 (references/propose.md); a refusal before it is a whole declined.md ("Record a refusal")',
  declined: 'a request to see the page drawn starts r1 (references/propose.md); the refusal is never rewritten',
  uncommitted: 'only the record of the unfinished highest revision, Status awaiting selection, is published, into that revision',
  'replace-pending': 'finish the replacement first: the revision the highest one replaces gets Status replaced, its Status alone',
  'record-findings': 'publish the highest revision\'s record again with every filled decision field as it is; a value only the person gives is asked again',
  'revision-declined': 'a request to see a design again starts the next revision (references/revise.md); the declined revision is never reopened',
  selected: 'a new request makes a new revision (references/revise.md); the chosen revision keeps its record',
  awaiting: 'the answer, a refusal or the feedback is published into the highest revision\'s record',
  replaced: 'make the next revision first (references/revise.md)',
  ...MARK_INSTEAD,
};
/**
 * The publish table (references/record.md, "Publishing"): per state of the page folder now, the publications it allows.
 * A column not named is refused. `H`: only into the highest revision; `as`: the state the page folder must be in once the
 * file lies in its place (page-findings counts as the row of its Status); `same`: only the same bytes; `create`: only when
 * the file is not there yet, else the same bytes only; `beside`: only with that mark in the page folder; `statusOnly`:
 * the revision the highest one replaces, its Status alone changed to replaced; `refuse`: what to do instead.
 */
const PUBLISH_CELLS = {
  declined: { 'mark-declined': { create: true, as: ['declined'] } },
  uncommitted: { awaiting: { H: true, as: ['awaiting', 'replace-pending'] } },
  'replace-pending': { awaiting: { same: true }, 'replaced-st': { statusOnly: true, as: ['awaiting'] } },
  'record-findings': {
    awaiting: { H: true, as: ['awaiting', 'record-findings'] },
    selected: { H: true, as: ['selected', 'page-findings', 'record-findings'] },
    'declined-rec': { H: true, as: ['revision-declined', 'page-findings', 'record-findings'] },
    'replaced-fb': { H: true, as: ['replaced', 'page-findings', 'record-findings'] },
  },
  'revision-declined': { 'declined-rec': { same: true } },
  selected: { selected: { same: true } },
  awaiting: {
    awaiting: { same: true },
    selected: { H: true, as: ['selected', 'page-findings'] },
    'declined-rec': { H: true, as: ['revision-declined', 'page-findings'] },
    'replaced-fb': { H: true, as: ['replaced', 'page-findings'] },
  },
};
const cellOf = (state, column) => MARK_CELLS[state]?.[column] ?? PUBLISH_CELLS[state]?.[column] ?? null;
// The row page-findings takes: the one of its Status.
const ROW_OF_STATUS = { 'awaiting selection': 'awaiting', selected: 'selected', replaced: 'replaced' };

// The one file entry() reads in place of another while a publication is weighed (asIf below); null otherwise.
let override = null;
const inPlace = (file) => (override && file === override.file ? override.tmp : file);

/** The entry state of `pageFolder` as if `tmp` lay in place of `file`: an override of that one file, nothing written. */
function asIf(pageFolder, file, tmp, top) {
  override = { file, tmp };
  try {
    const { state } = entry(pageFolder);
    return state === 'page-findings' ? ROW_OF_STATUS[recordAt(pageFolder, top).fields?.get('Status')] ?? state : state;
  } finally {
    override = null;
  }
}

/**
 * The publish check of a temporary file (references/record.md, "Publishing"): its state rule, before its content check.
 * `folder` is the physical folder holding it (realpath), `name` its name. Returns the refusals, as `file: message`, or
 * an empty list when the publication is allowed (the content check then runs as for any record file).
 */
function publishFindings(folder, name) {
  const label = name.slice(1, -'.tmp'.length);
  const isChoice = label === 'CHOICE.md';
  const pageFolder = isChoice ? path.dirname(folder) : folder;
  const rev = isChoice ? path.basename(folder) : null;
  const dest = isChoice ? `${clip(path.basename(pageFolder))}/${clip(rev)}` : clip(path.basename(pageFolder));
  const refuse = (text) => [`${label}: [record] ${dest}: ${text}`];
  if (isChoice && !REVISION.test(rev)) return refuse('no revision folder; a record is published only into its revision folder (r1, r2, ...)');
  // A mark is published only into a page folder (security audit F4): one named by a page id, never a revision folder or
  // another folder, where no entry state reads it.
  if (!isChoice && !PAGE_ID.test(path.basename(pageFolder))) return refuse('no page folder; a mark is published only into its page folder, whose name is a page id (lower-case letters, digits and single hyphens)');
  const now = entry(pageFolder);
  if (DAMAGED_GROUP[now.state]) return refuse(`the record is ${now.state}; nothing is published over it: ${DAMAGED_GROUP[now.state]}`);
  const tmp = path.join(folder, name);
  const file = path.join(folder, label);
  const fresh = readCapped(tmp, CAPS[label]);
  // A file the check cannot read is refused by the content check that follows.
  if (fresh.why) return [];
  const old = lstatOrNull(file) ? readCapped(file, CAPS[label]) : null;
  // A retry of the same bytes: allowed outside the damaged group; the content check still runs and still reports.
  if (old?.bytes?.equals(fresh.bytes)) return [];
  const names = readdirSync(pageFolder).filter((n) => REVISION.test(n));
  const top = names.length ? names.reduce((a, b) => (BigInt(b.slice(1)) > BigInt(a.slice(1)) ? b : a)) : null;
  const highest = rev === top;
  const fields = isChoice ? readFields(fresh.text) : null;
  const status = fields?.get('Status');
  const column = !isChoice ? MARK_COLUMN[label] : { 'awaiting selection': 'awaiting', selected: 'selected', declined: 'declined-rec', replaced: highest ? 'replaced-fb' : 'replaced-st' }[status];
  if (!column) return refuse(`its Status ${snippet(status ?? '')} names no publication (awaiting selection, selected, declined or replaced)`);
  const said = `the record is ${now.state}`;
  const row = now.state === 'page-findings' ? ROW_OF_STATUS[recordAt(pageFolder, top).fields?.get('Status')] ?? now.state : now.state;
  const cell = cellOf(row, column);
  const instead = INSTEAD[row] ?? INSTEAD[now.state];
  if (isChoice && !highest && !cell?.statusOnly) return refuse(`${said}; ${clip(rev)} is below the highest revision ${clip(top)}, which takes no publication but its Status alone when the highest one replaces it (replace-pending)`);
  // The repair rule: a record whose Status is unknown, missing or mixed takes no publication but the same-bytes retry
  // above; a filled decision field never changes, and a field of the shown revision changes only where it has a finding.
  // The Status-only replacement is compared by bytes instead, below.
  const written = isChoice ? recordAt(pageFolder, rev) : null;
  if (written?.kind === 'written') {
    const kind = recordState(written.fields);
    if (kind === 'unknown' || kind === 'mixed') return refuse(`its record's Status is ${written.fields.has('Status') ? (kind === 'mixed' ? 'mixed with its decision fields' : 'unknown') : 'missing'}; nothing is published over it: ask the person`);
    if (column !== 'replaced-st') {
      const changed = DECISION_FIELDS.find((l) => !isOpenField(l, written.fields.get(l)) && fields.get(l) !== written.fields.get(l));
      if (changed) return refuse(`${said}; ${changed} is ${snippet(written.fields.get(changed))} there and would change: a filled decision field never changes; ask the person`);
      // A field of the shown revision changes only to repair a finding the check names in the record as written.
      const carried = checkTarget(folder).choiceFields;
      const moved = SHOWN_FIELDS.find((l) => !carried.has(l) && shownValue(fresh.text, l) !== shownValue(old.text, l));
      if (moved) return refuse(`${said}; ${moved} is ${snippet(shownValue(old.text, moved))} there and would change with no finding in it: a field of the shown revision changes only to repair a finding the check names in it`);
    }
  }
  if (!cell || cell.refuse) return refuse(`${said}; ${COLUMN_WORDS[column]} is not published there: ${cell?.refuse ?? instead}`);
  if (cell.same) return refuse(`${said}; only the same bytes are published over it: ${instead}`);
  if (cell.H && !highest) return refuse(`${said}; ${COLUMN_WORDS[column]} is published only into the highest revision ${clip(top)}`);
  if (cell.create && old) return refuse(`${said}; ${label} is there already and is never rewritten: only the same bytes are published over it`);
  if (cell.beside && !lstatOrNull(path.join(pageFolder, cell.beside))) return refuse(`${said}; ${label} is published here only beside ${cell.beside}: ${instead}`);
  if (cell.statusOnly) {
    if (recordAt(pageFolder, top).fields?.get('Replaces') !== rev) return refuse(`${said}; ${clip(rev)} is not the revision ${clip(top)} replaces`);
    const want = old?.text === undefined ? null : old.text.replace(/^- Status:.*$/m, '- Status: replaced');
    if (want === null || !Buffer.from(want).equals(fresh.bytes)) return refuse(`${said}; ${clip(rev)} becomes replaced by its Status alone: the Status line reads "- Status: replaced" and every other byte stays as it is`);
  }
  const after = asIf(pageFolder, file, tmp, top);
  // The state it would leave may come from the file's own content: its findings follow the refusal.
  if (after === 'damaged' || after === 'lineage-broken' || !cell.as.includes(after)) return [...refuse(`${said}; published, it would leave the record ${after}: ${instead}`), ...contentFindings(folder, name)];
  return [];
}

/** The content check of a temporary file in its physical folder: a mark on its own, a record as its folder's CHOICE.md. */
const contentFindings = (folder, name) => (name === TEMP_OF['CHOICE.md'] ? checkTarget(folder, { choice: name }) : markFindings(path.join(folder, name)));

const STRAY_PAGE = '[record] a page in the page folder itself, outside any revision folder; a page lies only in its revision folder (r1, r2, ...)';

/** The row of references/record.md, "Entering again", that applies to a page folder (one of ENTRY_STATES). */
export const entryState = (pageFolder) => entry(pageFolder).state;

const LINK_REFUSAL = '[record] a symbolic link, which the check does not follow; keep the file itself in the revision folder';
/**
 * The text of a refusal by guardPath (link-guard.mjs), named for `name`, the file or folder the check was given: the
 * link found, as the argument spells it (a ".." by the folder it leaves), and a request for the real path.
 */
function linkRefusalText(name, { why, at, spelled }, target) {
  const where = clipEnds(visible(spelled));
  if (why === 'link' && at === target) return `${clip(name)}: ${LINK_REFUSAL}`;
  if (why === 'link') return `${clip(name)}: [record] the path to it passes through a symbolic link (${where}), which the check does not follow; give its real path`;
  if (why === 'up') return `${clip(name)}: [record] the path to it goes up (..) out of ${clipEnds(visible(at))}, a symbolic link or no folder, which the check does not follow; give its real path`;
  return `${clip(name)}: [record] not a regular file, so it is not published`;
}

/**
 * Checks a page file or a revision folder; returns findings as `file: message`. `choice` names the record file read as
 * CHOICE.md, its temporary file (.CHOICE.md.tmp) when a record is checked before it is published.
 *
 * The returned array also carries `fileStatus`, a non-enumerable property (so callers and tests that compare the list of
 * findings see only the findings): an object mapping each file the check reads (the page, `look.json` or `survey.json`,
 * `CHOICE.md`, the page of the revision a record replaces) to `read`, `unreadable` (not a regular file, a symbolic link,
 * over its cap, a read error) or `missing`; the CHOICE.md key holds the temporary file when that is the one read.
 * Whether a file could be read is taken from it, never from the text of a finding. A second non-enumerable property,
 * `choiceFields`, is the set of CHOICE.md fields its findings name (OPTION_LINES for the option lines). The record is
 * checked even when the page or the look file cannot be read.
 */
export function checkTarget(given, { choice: choiceName = 'CHOICE.md' } = {}) {
  // The path given is walked as given (guardPath, ".." included); once it passes, its resolved path names the same place
  // for the kernel, so the check reads that path.
  const target = path.resolve(given);
  const out = [];
  const fileStatus = {};
  // The CHOICE.md fields a finding of the record names (checkChoice), for the publish check's shown-field rule.
  let choiceFields = new Set();
  const done = () => Object.defineProperties(out, { fileStatus: { value: fileStatus }, choiceFields: { value: choiceFields } });
  const unreadable = (name, why) => { out.push(`${clip(name)}: ${why}`); fileStatus[name] = 'unreadable'; return null; };
  // The target itself, a revision folder or a page given directly, and every folder above it, is read as it lies,
  // never through a link: a link there would have the check read files elsewhere (the link rule, guardPath).
  const walked = guardPath(given).refusal;
  const refused = walked ? linkRefusalText(path.basename(target), walked, target) : null;
  if (refused) { out.push(refused); fileStatus[fileOf(refused)] = 'unreadable'; return done(); }
  const isDir = statSync(target).isDirectory();
  const page = isDir ? path.join(target, 'proposal.html') : target;
  const pageName = path.basename(page);
  // A record file, read only when it is a regular file under its cap, through one descriptor that never follows a link:
  // the file read is the file whose kind and size are checked.
  const load = (file, cap, name) => {
    const read = readCapped(file, cap);
    if (read.why === 'link') return unreadable(name, LINK_REFUSAL);
    if (read.why === 'not a file') return unreadable(name, '[record] not a regular file');
    if (read.why === 'over') return unreadable(name, `[record] ${read.size} bytes, over the ${cap} byte cap; it is not read`);
    if (read.why) return unreadable(name, `[record] cannot be read (${clip(read.code)})`);
    fileStatus[name] = 'read';
    return read.text;
  };
  // A link that leads nowhere is still a link: it gets the refusal below, never "missing". In a revision folder the
  // record is still read without its page, so a record beside a missing page is never taken as clean.
  const pageMissing = !existsSync(page) && !lstatOrNull(page);
  if (pageMissing) { out.push(`${clip(pageName)}: [record] missing`); fileStatus[pageName] = 'missing'; }
  if (pageMissing && !isDir) return done();
  const abs = path.resolve(path.dirname(page));
  if (isDir) {
    const pageId = path.basename(path.dirname(abs));
    const revision = path.basename(abs);
    if (!PAGE_ID.test(pageId)) out.push(`${clip(pageId)}: [record] the page id is lower-case letters, digits and single hyphens, and never a revision name (r1, r2, ...)`);
    if (!REVISION.test(revision)) out.push(`${clip(revision)}: [record] a revision folder is r1, r2, and so on`);
  }
  // The record files are read as they lie in the folder: a symbolic link is named, never followed. The page gets the
  // same refusal when the folder is checked; the record beside it is still checked.
  const pageLinked = isDir && Boolean(lstatOrNull(page)?.isSymbolicLink());
  if (pageLinked) unreadable(pageName, LINK_REFUSAL);
  // The look file beside the page is the record it was drawn from. Only when the folder holds no
  // look.json does the check read survey.json, the name records made before the look file existed.
  // A look.json that is there but cannot be read is an error, never a fallback to survey.json.
  const dir = path.dirname(page);
  const recordOf = (name) => {
    const file = path.join(dir, name);
    const stat = lstatOrNull(file);
    if (!stat) return null;
    if (stat.isSymbolicLink()) return unreadable(name, LINK_REFUSAL);
    const text = load(file, CAPS[name], name);
    // A file that parses is shape-checked whatever it holds, null included: only a missing file means no record.
    let parsed;
    let read = false;
    if (text !== null) { try { parsed = JSON.parse(text); read = true; } catch { out.push(`${name}: [record] not valid JSON`); } }
    const wrong = read ? surveyShape(parsed) : [];
    if (wrong.length) { out.push(...wrong.map((w) => `${name}: [record] ${w}; write it again as references/look.md shows`)); return null; }
    return read ? parsed : null;
  };
  let survey = null;
  const lookStat = lstatOrNull(path.join(dir, 'look.json'));
  if (lookStat?.isSymbolicLink()) unreadable('look.json', LINK_REFUSAL);
  else if (lookStat) survey = recordOf('look.json');
  else if (lstatOrNull(path.join(dir, 'survey.json'))) survey = recordOf('survey.json');
  else {
    fileStatus['look.json'] = 'missing';
    // A revision folder keeps the look its page was drawn from; with neither file the folder is not complete.
    if (isDir) out.push('look.json: [record] missing');
  }
  const html = pageMissing || pageLinked ? null : load(page, CAPS['proposal.html'], pageName);
  // A page file the check cannot read has no record beside it to check.
  if (html === null && !isDir) return done();
  const folder = isDir && PAGE_ID.test(path.basename(path.dirname(abs))) && REVISION.test(path.basename(abs)) ? { pageId: path.basename(path.dirname(abs)), revision: path.basename(abs) } : null;
  // Without its page the record is checked on its own: options null leaves out every comparison with the page.
  let options = null;
  let parts = null;
  let record = null;
  if (html !== null) {
    let findings;
    ({ findings, options, parts, record } = checkPage(html, { survey, folder }));
    out.push(...findings.map((f) => `${clip(pageName)}: ${f}`));
  }
  if (isDir) {
    const choice = path.join(target, choiceName);
    const choiceStat = lstatOrNull(choice);
    if (!choiceStat) { out.push('CHOICE.md: [record] missing'); fileStatus['CHOICE.md'] = 'missing'; }
    else if (choiceStat.isSymbolicLink()) unreadable('CHOICE.md', LINK_REFUSAL);
    else {
      const text = load(choice, CAPS['CHOICE.md'], 'CHOICE.md');
      // The page of the revision this one replaces, when it lies beside it, gives the question ids Decisions may cite from it.
      let previous = null;
      const replaces = text === null ? undefined : readFields(text).get('Replaces');
      if (replaces && REVISION.test(replaces) && replaces !== path.basename(abs)) {
        const before = path.join(path.dirname(abs), replaces);
        const name = `${clip(replaces)}/proposal.html`;
        const dirStat = lstatOrNull(before);
        const pageStat = dirStat?.isDirectory() ? lstatOrNull(path.join(before, 'proposal.html')) : null;
        if (dirStat?.isSymbolicLink()) unreadable(replaces, LINK_REFUSAL);
        else if (pageStat?.isSymbolicLink()) unreadable(name, LINK_REFUSAL);
        else if (pageStat) {
          const old = load(path.join(before, 'proposal.html'), CAPS['proposal.html'], name);
          if (old !== null) previous = { revision: replaces, questions: checkPage(old, {}).record.questions };
        }
      }
      if (text !== null) {
        const found = checkChoice(text, { options, pageId: path.basename(path.dirname(abs)), revision: path.basename(abs), parts, record, previous });
        choiceFields = found.fields;
        out.push(...found.map((f) => `CHOICE.md: ${f}`));
      }
      if (text !== null && folder) out.push(...lineageFindings(path.dirname(abs), folder.revision, readFields(text)).map((f) => `CHOICE.md: ${f}`));
    }
  }
  return done();
}

// A finding quotes the page and the record, and an error quotes an argument, so each goes through visible(): a control
// character (ESC, BEL, a newline), a bidi control (which reorders what the terminal shows), a line or paragraph separator
// and U+FEFF are escaped before they reach the terminal, and no page or record text can print a line of its own. A frame-look finding never prints the block; the --frame-look mode
// prints it alone (frameLookOutput below).
/** The most findings the command prints one by one, and the most bytes they take together. */
const FINDINGS_SHOWN = 200;
const BYTES_SHOWN = 16 * 1024;
// The svg rule is long and the same in every finding that breaks it: printed in full once, then named.
const SVG_ONLY_AGAIN = 'an svg on a proposal page holds only drawing elements (the full rule is in the first svg finding above)';
/**
 * Text as the terminal may show it, the one escape of every line the record scripts print: every control character
 * (C0 with tab and line feed, DEL, C1 with U+0085), a bidirectional control, the line and paragraph separators U+2028
 * and U+2029, and U+FEFF are written as a visible escape such as \u001b, so no text of a project, a page, a record or
 * a path can move the cursor, recolour the screen, start a line of its own or reorder how a line looks. Text of more
 * than one line is escaped line by line, where each line break is the script's own.
 */
const HIDDEN = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\ufeff]/gu;
export const visible = (s) => s.replace(HIDDEN, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/**
 * What a folder target is: `page` (a page folder, read for its entry state), `other` (a folder that is neither a page
 * folder nor a revision folder), or null (a page, a revision folder, a record file, which checkTarget reads). A page
 * folder is named as a page id and holds a revision entry (rN) or declined.md, or nothing but hidden entries (the
 * temporary files, a folder made before r1); a page id that does not exist yet, in a record folder, has no record.
 */
function folderKind(target) {
  const name = path.basename(target);
  let stat = null;
  try { stat = lstatOrNull(target); } catch { /* not missing: read below as a page folder entry() names damaged */ }
  // A link on the way to the target is refused before the entry state is read (main, guardPath).
  if (!stat) return PAGE_ID.test(name) && (!isMissing(target) || isRecordFolder(path.dirname(target))) ? 'page' : null;
  // A link named as a page id, wherever it leads (a folder, a file, nowhere), is a page folder the check refuses,
  // without reading through it.
  if (stat.isSymbolicLink()) return PAGE_ID.test(name) ? 'page' : null;
  if (!stat.isDirectory() || REVISION.test(name)) return null;
  // A folder holding a page is a revision folder (a misnamed one too), unless its page id name and a revision or
  // declined.md in it make it a page folder: a page lying there is then a copy mistake, which entry() names.
  const page = existsSync(path.join(target, 'proposal.html'));
  if (!PAGE_ID.test(name)) return page ? null : 'other';
  let names;
  try { names = readdirSync(target); } catch { return page ? null : 'page'; } // entry() names a folder it cannot read damaged
  if (names.some((n) => REVISION.test(n) || n === 'declined.md')) return 'page';
  return page ? null : names.every((n) => n.startsWith('.')) ? 'page' : 'other';
}

/**
 * Whether the parent of a missing page folder is a record folder: a folder not named as a revision that holds no
 * revision entry, no declined.md and no proposal.html (a page folder or a revision folder is no record folder). A link
 * counts, so that main refuses it; a folder that cannot be read does not.
 */
function isRecordFolder(dir) {
  let stat = null;
  try { stat = lstatOrNull(dir); } catch { return false; }
  if (stat?.isSymbolicLink()) return true;
  if (!stat?.isDirectory() || REVISION.test(path.basename(dir))) return false;
  try { return !readdirSync(dir).some((n) => REVISION.test(n) || n === 'declined.md' || n === 'proposal.html'); } catch { return false; }
}

/**
 * The --frame-look mode: the frame-look block the revision folder's look record generates (look.json, or survey.json
 * when the folder holds no look.json, as the check reads it), built by frameLookPlan only after the check's own shape
 * check passes. The output is that CSS alone (computed #rrggbb values and a color-scheme line, never record text), so
 * it prints with its real newlines. A record that is missing, a link, over the cap, unreadable, not JSON or of the wrong
 * shape, or one that generates no block, is an input error.
 */
function frameLookOutput(raw) {
  const dir = path.resolve(raw);
  const fail = (why) => ({ code: 2, text: `--frame-look: ${why}` });
  const { refusal } = guardPath(raw);
  if (refusal) return fail(linkRefusalText(path.basename(dir), refusal, dir));
  const dirStat = lstatOrNull(dir);
  if (!dirStat?.isDirectory()) return fail('a revision folder holding look.json expected');
  const name = lstatOrNull(path.join(dir, 'look.json')) || !lstatOrNull(path.join(dir, 'survey.json')) ? 'look.json' : 'survey.json';
  const file = path.join(dir, name);
  if (!lstatOrNull(file)) return fail(`${name} is missing`);
  const read = readCapped(file, CAPS[name]);
  if (read.why) return fail(`${name} cannot be read (${read.why === 'link' ? 'a symbolic link' : read.why === 'over' ? 'over the cap' : read.why === 'not a file' ? 'not a regular file' : clip(read.code)})`);
  let survey;
  try { survey = JSON.parse(read.text); } catch { return fail(`${name} is not valid JSON`); }
  if (surveyShape(survey).length) return fail(`${name} is not a valid look record; check the revision folder for its findings`);
  const { css } = frameLookPlan(survey);
  if (css === '') return fail('the look record generates no frame-look block; the page carries none');
  return { code: 0, text: css };
}

export function main(argv, { log = console.log, error = console.error } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) { log(USAGE); return 0; }
  if (argv[0] === '--frame-look') {
    if (argv.length !== 2 || argv[1].startsWith('--')) { error(`--frame-look takes one revision folder\n\n${USAGE}`); return 2; }
    let code, text;
    try { ({ code, text } = frameLookOutput(argv[1])); } catch (err) { code = 2; text = `--frame-look: the revision folder cannot be read (${clip(err?.code ?? 'error')})`; }
    if (code) error(visible(text)); else log(text);
    return code;
  }
  const unknown = argv.filter((a) => a.startsWith('--'));
  if (unknown.length || argv.length !== 1) { error(`${unknown.length ? `unknown argument: ${clipEnds(visible(unknown[0]))}` : 'one file or folder expected'}\n\n${USAGE}`); return 2; }
  // The argument is walked as given, ".." included (guardPath): once it passes, its resolved path names the same place
  // for the kernel, so the check reads that path.
  const target = path.resolve(argv[0]);
  const name = path.basename(target);
  // A record file names its folder: a record not yet published is checked in its revision folder as CHOICE.md, and a
  // refusal before any revision on its own.
  const mark = name === 'declined.md' || name === TEMP_OF['declined.md'];
  const pending = name === TEMP_OF['CHOICE.md'];
  // A record file not yet published (.<name>.tmp) is renamed over its name with mv -f: the file itself must be a regular
  // file (mv -f of a folder would put it in the record's place), and the name beside it missing or a regular file, since
  // the rename would replace a link there and put the file inside a folder there.
  const published = pending || name === TEMP_OF['declined.md'] ? path.join(path.dirname(target), name.slice(1, -'.tmp'.length)) : null;
  let refused = null;
  let failed = null;
  try {
    const walked = guardPath(argv[0], { file: published !== null });
    if (walked.refusal) refused = linkRefusalText(name, walked.refusal, target);
  } catch (err) { failed = err; }
  // A refused path is never read: whether it is a page folder comes from its name alone, so the output is the same
  // whatever lies behind the link.
  const kind = refused ? (PAGE_ID.test(name) ? 'page' : null) : folderKind(target);
  // A page folder ends with its entry state, damaged too when the check is refused or cannot finish.
  const pageFolder = kind === 'page';
  try {
    const over = published && !refused && !failed ? guardPath(published, { file: true }).refusal : null;
    // A link to a file there would be replaced by the rename itself, a link to a folder there would take the file inside
    // it on mv -f, and so would a folder there (references/record.md, "Why links are refused").
    if (over) refused = `${path.basename(published)}: ${over.why === 'link' ? '[record] a symbolic link' : '[record] not a regular file'}; ${over.why === 'link' ? `renaming ${clip(name)} over a link to a file would replace the link itself, and mv -f onto a link to a folder would move the file into that folder, so it is refused and the file is not published` : `renaming ${clip(name)} over it would not put the file in its place, so the file is not published`}`;
  } catch (err) { failed = err; }
  if (!refused && !failed && kind === null && !existsSync(target)) { error(`no such file or folder: ${clipEnds(visible(argv[0]))}`); return 2; }
  let findings;
  let state = null;
  try {
    if (failed) throw failed;
    if (refused) { findings = [refused]; if (pageFolder) state = 'damaged'; }
    else if (kind === 'other') findings = [`${clip(name)}: [record] not a page folder: ${PAGE_ID.test(name) ? 'it holds no revision folder (r1, r2, ...) and no declined.md, but other entries' : 'its name is no page id (lower-case letters, digits and single hyphens)'}; give the check a page folder ($R/<page-id>), a revision folder or a page`];
    else if (pageFolder) ({ state, findings } = entry(target));
    else if (published) {
      // The destination by its physical path (references/record.md, "Publishing"): its revision, its page folder and
      // every message come from the real folder, whatever spelling reached it; the state rule first, then the content.
      const folder = realpathSync(path.dirname(target));
      const refusals = publishFindings(folder, name);
      findings = refusals.length ? refusals : contentFindings(folder, name);
    } else if (mark) findings = markFindings(target);
    else findings = checkTarget(target);
  } catch (err) {
    // Fail closed: a page the check cannot finish is never called clean.
    findings = [`${clip(path.basename(target))}: [external] the check stopped on an unexpected error (${String(err?.message ?? err).slice(0, 200)}); the ${pageFolder ? 'folder' : 'page'} is not clean`];
    state = pageFolder ? 'damaged' : null;
  }
  // A page can hold any number of faults: the output stops after the first FINDINGS_SHOWN, or before the line that
  // would pass BYTES_SHOWN, with one line for the rest.
  let shown = 0;
  let bytes = 0;
  let svgRule = false;
  for (const f of findings) {
    let line = visible(f);
    if (line.includes(SVG_ONLY)) { if (svgRule) line = line.replaceAll(SVG_ONLY, SVG_ONLY_AGAIN); svgRule = true; }
    const size = Buffer.byteLength(line) + 1;
    if (shown === FINDINGS_SHOWN || bytes + size > BYTES_SHOWN) break;
    log(line);
    shown += 1;
    bytes += size;
  }
  if (findings.length > shown) log(`... and ${findings.length - shown} more finding(s), not shown; fix these and check again`);
  if (state) log(`state: ${state}`);
  log(findings.length ? `${findings.length} finding(s)` : 'clean: 0 findings');
  return findings.length ? 1 : 0;
}

const isEntry = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isEntry) process.exitCode = main(process.argv.slice(2));
