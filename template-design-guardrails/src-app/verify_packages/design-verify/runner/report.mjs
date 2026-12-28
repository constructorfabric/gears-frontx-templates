/**
 * Pure reporting layer for the design-verify runner: aggregate per-state
 * sweep results into the findings.json shape and decide the exit code.
 *
 * Exit-code contract:
 *   0 - the matrix ran; findings (if any) are advisory
 *   1 - findings present AND --fail-on-findings was passed (entries the
 *       checker could not decide - needsReview - are not findings and
 *       never gate)
 *   2 - environment failure: some state could not produce evidence (checker
 *       absent, page unreachable, sweep threw), or a screenshot the run was
 *       asked for (--screenshots) could not be captured or written. Never
 *       masked by 0/1 - an unverified state is not a pass, and the closing
 *       visual review the design skill requires cannot happen over
 *       a PNG that was never produced.
 *
 * Waived findings (runner/waivers.mjs) sit in each state's `waived` list:
 * counted and printed, never findings, so they neither gate nor enter the
 * baseline diff.
 */
import { cutAddresses, withoutAddressSecrets, withoutLogins } from './cdp.mjs';
import { cutMark, routeLabel } from './config.mjs';
import { CONTRAST_CHECK } from './contrast.mjs';
import { diffFindings, findingsExitCode } from './gate.mjs';
import { themeMismatch } from './theme.mjs';
import { applyWaivers, waiverLines } from './waivers.mjs';

/**
 * What findings.json says in its `routeForm` field: every route in it, in the
 * states, the waivers and the comparison, is the label runner/config.mjs
 * routeLabel built, or the name of a `--menu` item.
 */
const ROUTE_FORM = 'label';

/**
 * A baseline whose routes are labels. A report that says so is compared as
 * it stands. A report without the field was written before it: each of its
 * routes stands as `--routes` gave it and is labelled here, once. Such a
 * report does not say whether it is a menu run's, whose names are no routes:
 * it is when it shares a name with the menu of this run. A state with a
 * `check` (the DESIGN.md contrast) has no route either.
 *
 * @param {any} baseline the parsed findings.json
 * @param {string[]} menus the `--menu` names of this run
 * @returns {any}
 * @throws {Error} on a form this runner does not know
 */
export function labelledBaseline(baseline, menus) {
  const form = baseline?.routeForm;
  if (form === ROUTE_FORM) return baseline;
  if (form !== undefined) {
    throw new Error(`"routeForm" is ${JSON.stringify(form)}, and this runner reads only "${ROUTE_FORM}"`);
  }
  if (!Array.isArray(baseline?.states)) return baseline;
  const isRoute = (state) => !state.check && typeof state.route === 'string';
  if (baseline.states.some((state) => isRoute(state) && menus.includes(state.route))) return baseline;
  return {
    ...baseline,
    states: baseline.states.map((state) => (isRoute(state) ? { ...state, route: routeLabel(state.route) } : state)),
  };
}

/** An entry with its target in the shown form. A missing target stays missing. */
const shownEntry = (entry) =>
  typeof entry?.target === 'string' ? { ...entry, target: shownSelector(entry.target) } : entry;

/**
 * A baseline whose selectors are in the form this run shows its own in, so an
 * address in one neither reads as new nor reaches the comparison. It holds for
 * every baseline: `routeForm` speaks of the routes alone. The targets of a
 * state with a `check` are names from DESIGN.md and no selectors.
 *
 * @param {any} baseline the parsed findings.json
 * @returns {any}
 */
export function withShownTargets(baseline) {
  if (!Array.isArray(baseline?.states)) return baseline;
  const shownState = (state) => {
    if (state.check) return state;
    const lists = ['findings', 'needsReview', 'waived'].filter((name) => Array.isArray(state[name]));
    return { ...state, ...Object.fromEntries(lists.map((name) => [name, state[name].map(shownEntry)])) };
  };
  return { ...baseline, states: baseline.states.map(shownState) };
}

/**
 * @typedef {{route: string, theme: string, width?: number, probedWidth?: number, check?: string,
 *   findings?: Array<{id?: string, detail?: string, target?: string}>,
 *   needsReview?: Array<{id?: string, detail?: string, target?: string}>,
 *   waived?: Array<{id?: string, gate?: string, target?: string, waiver: {index: number, reason: string}}>,
 *   environmentError?: string, appliedTheme?: string | null, screenshot?: string, screenshotError?: string,
 *   consoleLines?: string[]}} StateResult
 */

/**
 * The gate a checker rule id reports under, from the skill's
 * rules/render-check.json; an id with no row gets its `unmappedGate`.
 *
 * @param {{unmappedGate: string, ruleGates: Array<{gate: string, rules: string[]}>}} renderCheck
 * @returns {(id: string | undefined) => string}
 */
export function gateLookup(renderCheck) {
  const gates = new Map();
  for (const row of renderCheck.ruleGates) for (const id of row.rules) gates.set(id, row.gate);
  return (id) => gates.get(id ?? '') ?? renderCheck.unmappedGate;
}

/**
 * Splits a sweep's resolved entries into findings and the checks the checker
 * could not decide (kind 'needs-review', such as contrast axe left
 * incomplete). Only findings feed --fail-on-findings and the baseline diff;
 * the others keep their state from counting as clean. With a gate lookup,
 * every entry carries its gate.
 *
 * @param {Array<{id?: string, detail?: string, target?: string, kind?: string}>} entries
 * @param {(id: string | undefined) => string} [gateFor]
 */
export function splitSweep(entries, gateFor) {
  const findings = [];
  const needsReview = [];
  for (const raw of entries) {
    const entry = gateFor ? { ...raw, gate: gateFor(raw.id) } : raw;
    (entry.kind === 'needs-review' ? needsReview : findings).push(entry);
  }
  return { findings, needsReview };
}

/**
 * Fills one sweep state from what the page gave back. A page that is not in
 * the requested theme (runner/theme.mjs) is an environment failure: its
 * sweep measured another theme, so it is never clean. So is a sweep that
 * threw or returned no list. Otherwise every target gets its shown form, and
 * the findings are split, gated and waived. Changes `record` in place and
 * returns it.
 *
 * @param {StateResult} record route, theme and width of the state
 * @param {{applied: Parameters<typeof themeMismatch>[1], themeKey: string,
 *   sweep: {value?: any, error?: string}, gateFor: (id: string | undefined) => string,
 *   waivers: import('./waivers.mjs').Waiver[],
 *   coversState: (waiver: import('./waivers.mjs').Waiver, state: StateResult) => boolean}} input
 *   `applied`: the page's appliedThemeExpression result, read around the sweep
 */
export function sweepState(record, { applied, themeKey, sweep, gateFor, waivers, coversState }) {
  if (applied.value) record.appliedTheme = applied.value.id ?? null;
  const mismatch = themeMismatch(record.theme, applied, themeKey);
  if (mismatch) {
    record.environmentError = mismatch;
  } else if (sweep.error !== undefined) {
    record.environmentError = /is not a function|undefined/.test(sweep.error)
      ? `window.__frontxDesignDefects is unavailable - is the design-verify package installed and the app in dev mode? (${sweep.error})`
      : `sweep threw: ${sweep.error}`;
  } else if (!Array.isArray(sweep.value)) {
    record.environmentError = `sweep returned a non-array: ${JSON.stringify(sweep.value)}`;
  } else {
    Object.assign(record, splitSweep(sweep.value.map(shownEntry), gateFor));
    waiveStates([record], waivers, coversState);
  }
  return record;
}

/**
 * Moves the findings a live waiver covers into each state's `waived` list.
 * States are changed in place.
 *
 * @param {StateResult[]} states
 * @param {import('./waivers.mjs').Waiver[]} waivers
 * @param {(waiver: import('./waivers.mjs').Waiver, state: StateResult) => boolean} coversState
 */
export function waiveStates(states, waivers, coversState) {
  if (waivers.length === 0) return;
  for (const state of states) {
    if (!state.findings?.length) continue;
    const { findings, waived } = applyWaivers(state.findings, waivers, (waiver) => coversState(waiver, state));
    state.findings = findings;
    if (waived.length > 0) state.waived = waived;
  }
}

/**
 * The routes or menu labels with at least one measured sweep: the screens a
 * waiver can be judged against. A state with an environment failure and the
 * DESIGN.md contrast states measure no screen.
 *
 * @param {StateResult[]} states
 * @returns {string[]}
 */
export function measuredScreens(states) {
  return [...new Set(states.filter((s) => !s.check && Array.isArray(s.findings)).map((s) => s.route))];
}

/**
 * @param {{baseUrl: string, themeKey: string, waivers?: object}} meta
 *   `waivers`: the waiver file section (runner/waivers.mjs waiverReport)
 * @param {StateResult[]} states
 */
export function buildReport(meta, states) {
  const byRule = {};
  const byGate = {};
  let totalFindings = 0;
  let needsReview = 0;
  let waived = 0;
  let statesClean = 0;
  let environmentFailures = 0;
  let screenshotFailures = 0;
  for (const state of states) {
    if (state.environmentError) {
      environmentFailures += 1;
      continue;
    }
    // The sweep ran, so its findings count; but a state whose requested
    // screenshot is missing is not "clean" - part of its evidence is absent.
    const screenshotMissing = Boolean(state.screenshotError);
    if (screenshotMissing) screenshotFailures += 1;
    const findings = state.findings ?? [];
    totalFindings += findings.length;
    // A check the sweep could not decide is not a pass either.
    const undecided = state.needsReview ?? [];
    needsReview += undecided.length;
    if (findings.length === 0 && undecided.length === 0 && !screenshotMissing) statesClean += 1;
    waived += state.waived?.length ?? 0;
    for (const finding of findings) {
      const rule = finding.id ?? 'unknown-rule';
      byRule[rule] = (byRule[rule] ?? 0) + 1;
      if (finding.gate) byGate[finding.gate] = (byGate[finding.gate] ?? 0) + 1;
    }
  }
  return {
    tool: 'design-verify runner',
    generatedAt: new Date().toISOString(),
    baseUrl: meta.baseUrl,
    themeKey: meta.themeKey,
    routeForm: ROUTE_FORM,
    summary: {
      statesRun: states.length,
      statesClean,
      environmentFailures,
      screenshotFailures,
      totalFindings,
      needsReview,
      waived,
      byRule,
      byGate,
    },
    ...(meta.waivers ? { waivers: meta.waivers } : {}),
    states,
  };
}

/**
 * The width that is part of a state's identity: a sweep's width, none for
 * the DESIGN.md contrast probe, whose token colours do not depend on the
 * page width (a baseline from a run with other --widths still matches it;
 * an older report that wrote a width there is read the same way).
 *
 * @param {{check?: string, width?: number}} state
 */
function keyWidth(state) {
  return state.check === CONTRAST_CHECK ? null : (state.width ?? null);
}

/** `route theme widthpx`, or `route theme` for a state with no key width. @param {StateResult} state */
function stateLabel(state) {
  const width = keyWidth(state);
  return `${state.route} ${state.theme}` + (width === null ? '' : ` ${width}px`);
}

const BASE_32 = '[0-9a-v]+';
/** @param {string} gap what stands between the letter and the number */
const reactId = (gap) => `(?:r${gap}${BASE_32}|R${gap}${BASE_32}(?:H${BASE_32})?)`;

/**
 * The ids React's useId generates: `r` and a base-32 counter, or, for one made
 * on the server, `R`, a base-32 tree place and sometimes `H` and a base-32
 * number, written `_r_1_`, `:r1:` (`\:r1\:` in a selector) or `«r1»`. They
 * change on every run and name nothing a person can act on, so the diff
 * replaces each with one placeholder; the report keeps the id as seen. The
 * underscore form never follows a letter or digit: `user_r_12_row` is an id a
 * person chose, and one with a React `identifierPrefix` (`_app-R_0_`) reads as
 * such too, unless the prefix itself ends in `_` behind another mark. The colon
 * form has no such anchor, so `:root:` reads as generated.
 * src/designDefects.ts carries the same definition, held equal by a test: the
 * page bundle it runs in cannot import this module.
 */
export const GENERATED_ID_PATTERN = new RegExp(
  [`(?<![A-Za-z0-9])_${reactId('_')}_`, `\\\\:${reactId('')}\\\\:`, `:${reactId('')}:`, `«${reactId('')}»`].join('|'),
);

const GENERATED_ID_PATTERN_GLOBAL = new RegExp(GENERATED_ID_PATTERN.source, 'g');
const GENERATED_ID_PLACEHOLDER = '<generated-id>';
// The whole `#id` part goes only in the form describeElement
// (src/designDefects.ts) writes: a tag name directly before the `#`. A
// selector whose `#id` has no tag name before it is a target of the page's
// own checker (an axe selector); it keeps its prefix and suffix around the
// placeholder, so two ids that differ outside the generated token stay two
// different targets and a violation moved from one element to the other is
// not read as carried over. A part ends at a selector boundary, a comma
// included, so every part of a comma-joined selector list is judged by the
// same rule. The part is matched first and tested after, so
// the scan stays linear in the length of the target.
const HASH_ID_PART = /#(?:[\w:«»-]|\\:)+(?=[.\s>+~[:,]|$)/g;
const ID_NAME_CHARACTER = /[A-Za-z0-9_-]/;
/** A tag name starts at the target's start or after one of these. */
const TAG_BOUNDARY = /[\s>+~,]/;

/**
 * Whether a tag name stands directly before the `#` at `index`: a name of id
 * characters runs back from it and ends at the target's start or at a
 * selector boundary. A name that ends at `.`, `#` or `:` is a class, another
 * id or a pseudo, not a tag.
 *
 * @param {string} target
 * @param {number} index position of the `#`
 */
function hasTagNameBefore(target, index) {
  let start = index;
  while (start > 0 && ID_NAME_CHARACTER.test(target[start - 1])) start -= 1;
  return start < index && (start === 0 || TAG_BOUNDARY.test(target[start - 1]));
}

/**
 * The target with every generated id replaced by one placeholder, so two
 * runs that differ only in what React named an element compare equal. The
 * first replace only decides whether a whole `#id` part is dropped; the
 * second one sets the placeholder in every part that stays.
 *
 * @param {string} target
 */
export function normalizeGeneratedIds(target) {
  return target
    .replace(HASH_ID_PART, (part, index, whole) =>
      GENERATED_ID_PATTERN.test(part) && hasTagNameBefore(whole, index) ? '' : part,
    )
    .replace(GENERATED_ID_PATTERN_GLOBAL, GENERATED_ID_PLACEHOLDER);
}

/**
 * An attribute selector up to its opening quote, or an escape outside one. What
 * follows the quote is read ahead: the value and the quote that closes it.
 */
const ATTRIBUTE_VALUE = /\\.|\[((?:[^\\"=[\]]|\\.)+)="(?=((?:[^"\\]|\\.|\\$)*)("?))/gs;
/** The attributes that hold an address, by a part of the name or by the whole of it. */
const ADDRESS_ATTRIBUTE = /href|src|url|uri|^(?:action|formaction|poster|cite|data)$/i;
/**
 * An in-page link: axe writes one as `[href$="#main"]`, and nothing else in the
 * selector would name it. A bare `#` has nothing behind it to hide.
 */
const IN_PAGE_NAME = /^#[\p{L}\p{N}_.:-]*$/u;
/** What can stand before the login of an address: its scheme and any slashes. */
const BEFORE_LOGIN = /^[\0- ]*(?:[a-z][a-z0-9+.\t\n\r-]*:)?[\\/\t\n\r]*/i;
/**
 * The end of an address whose `@` ends no login: a mail address, a name that
 * starts with its `@` (`@scope/x`), or a picture for a dense screen
 * (`logo@2x.png`), which a mark may follow already.
 */
const NO_LOGIN_END =
  /^(?:mailto:|@[^@/]*(?:\/|$)|[^/]*@\d+(?:\.\d+)?x\.(?:apng|avif|bmp|gif|ico|jpe?g|jxl|png|svg|webp)(?: \[[0-9a-f]{8}\])*$)/i;

/** Parts the removed pieces in a digest: a piece can hold any character, but no text in UTF-8 holds this byte. */
const PIECE_SEPARATOR = Buffer.from([0xff]);

/** The text of a quoted value; axe writes `"`, `\` and control characters escaped. @param {string} value */
const unescaped = (value) =>
  value.replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gis, (_, hex, character) =>
    hex === undefined ? character : String.fromCodePoint(Math.min(Number.parseInt(hex, 16), 0x10ffff)),
  );

/** The text as axe writes it into a quoted value. @param {string} text */
const escaped = (text) =>
  text.replace(/["\\]/g, '\\$&').replace(/[^ -~\u0080-\uffff]/g, (character) => `\\${character.charCodeAt(0).toString(16)} `);

/**
 * Whether `new URL()` reads a login in the address. A base makes one without a
 * scheme readable (`///user:password@h/`).
 *
 * @param {string} address
 */
function hasReadLogin(address) {
  const base = URL.canParse(address) ? undefined : 'http://h/';
  if (!URL.canParse(address, base)) return false;
  const { username, password } = new URL(address, base);
  return username !== '' || password !== '';
}

/**
 * The address without the login `new URL()` reads in it, whatever slashes stand
 * before it: up to the last `@` before the path. Where a `\` ends no host (a
 * scheme `new URL()` does not know) a login can still be read behind that cut;
 * then everything up to the last `@` of the address goes instead.
 *
 * @param {string} address
 * @param {string[]} removed receives the login that was removed
 * @returns {string}
 */
function withoutReadLogin(address, removed) {
  if (!hasReadLogin(address)) return address;
  const [start] = BEFORE_LOGIN.exec(address) ?? [''];
  const rest = address.slice(start.length);
  const [host] = rest.split(/[\\/]/, 1);
  let end = host.lastIndexOf('@') + 1;
  if (hasReadLogin(start + rest.slice(end))) end = rest.lastIndexOf('@') + 1;
  removed.push(rest.slice(0, end));
  return start + rest.slice(end);
}

/**
 * The value of an address attribute without its logins and without everything
 * from its first `?` or `#`: the whole value is an address, so its look does
 * not have to say so. axe writes the end of an address without its scheme and
 * its `//`, so such an end is read as if the `//` stood before it. The last part
 * of an ordinary path with an `@` in it (`me@h.co`) looks the same and loses
 * what stands before the `@`.
 *
 * @param {string} value
 * @param {boolean} isEnd whether the value is the end of an address (`$=`)
 * @param {string[]} removed receives each piece that was removed
 * @returns {string}
 */
function cutAddress(value, isEnd, removed) {
  if (IN_PAGE_NAME.test(value)) return value;
  const [head] = value.split(/[?#]/, 1);
  const kept = isEnd && !NO_LOGIN_END.test(head) ? withoutLogins(`//${head}`, removed).slice(2) : withoutLogins(head, removed);
  const shown = withoutReadLogin(kept, removed);
  removed.push(value.slice(head.length));
  return shown;
}

/**
 * One quoted value of an attribute selector in its shown form. A value whose
 * quote never closes is all mark, and is closed here.
 *
 * @param {string} name the attribute with the operator before its `=`
 * @param {string} value as it stands between the quotes
 * @param {boolean} closed
 * @returns {string}
 */
function shownValue(name, value, closed) {
  const removed = [];
  let kept = '';
  if (!closed) removed.push(value);
  else if (ADDRESS_ATTRIBUTE.test(name.replace(/[~|^$*]$/, ''))) kept = cutAddress(unescaped(value), name.endsWith('$'), removed);
  else kept = cutAddresses(unescaped(value), '', removed);
  const pieces = removed.filter((piece) => piece !== '');
  if (pieces.length === 0) return value;
  // Piece by piece: an id is told by the character before it, which is not the end of another piece.
  const digested = pieces.flatMap((piece) => [
    PIECE_SEPARATOR,
    Buffer.from(piece.replace(GENERATED_ID_PATTERN_GLOBAL, GENERATED_ID_PLACEHOLDER)),
  ]);
  return escaped(kept) + cutMark(Buffer.concat(digested.slice(1))) + (closed ? '' : '"');
}

/**
 * The text with the quoted values of its attribute selectors in their shown
 * form, and the rest of it as it stands. In a selector a value holds no
 * selector of its own. With `everyOpening` an opening inside a value opens one
 * too: its quote is the one that closes the value around it, so the values
 * never overlap and one pass reads them all.
 *
 * @param {string} text
 * @param {boolean} everyOpening
 * @returns {string}
 */
function withShownValues(text, everyOpening) {
  let shown = '';
  let from = 0;
  for (const { 0: opening, 1: name, 2: value, 3: end, index } of text.matchAll(ATTRIBUTE_VALUE)) {
    if (name === undefined || (index < from && !everyOpening)) continue;
    const start = index + opening.length;
    shown += text.slice(from, start) + shownValue(name, value, end !== '');
    from = start + value.length;
  }
  return shown + text.slice(from);
}

/**
 * The form a finding's selector is printed, stored and compared in. axe writes
 * the short attributes of an element into its selector, so a quoted value can
 * hold an address of the page with a login or a token in it. Such a value
 * loses what outside text loses (runner/cdp.mjs), and the mark a route's label
 * carries (cutMark) stands at its end for all of it, so two elements that
 * differ only there stay two. Generated ids in the removed text give way to
 * their placeholder first: they change on every run.
 *
 * Only quoted values change; the rest of the selector stays as it is. Behind
 * a quote that never closes nothing can be told apart, so the mark stands for
 * all of it, in a value that is closed. A value ends in its mark and holds
 * nothing more to cut, so the shown form of a shown form is the same text.
 *
 * @param {string} selector
 * @returns {string}
 */
export const shownSelector = (selector) => withShownValues(selector, false);

/** What the page's checker starts each of its console lines with (src/designDefects.ts). */
const CHECKER_TAG = '[design-defects]';

/**
 * A console line of the page, or a piece of one, as it may be printed or
 * stored. A line of the page's checker ends in the selector of a finding
 * (`[design-defects] <id>: <detail> \u2014 <target>`), whose values take their
 * shown form before the line is cut as any text from outside; every other line
 * is only cut.
 *
 * Where the selector starts cannot be told: the detail and an attribute of the
 * page can both hold the separator, and an open quote in the detail would pair
 * with the first one of the selector. So nothing is split off. Whatever stands
 * before it, a value of the selector stands between its `[name="` and the next
 * quote, and each such stretch of the line is taken for a value, one that
 * starts inside another included. What one reading of the line would show and
 * another would cut is cut.
 *
 * @param {string} line the line as the page printed it: it says whose it is
 * @param {string} [piece] the piece of it to show, the whole line by default
 * @returns {string}
 */
export const shownLine = (line, piece = line) =>
  withoutAddressSecrets(line.includes(CHECKER_TAG) ? withShownValues(piece, true) : piece);

/**
 * Identity of a finding across runs: the render state plus rule id plus
 * target locator. The detail string is deliberately excluded - it carries
 * measured pixels that jitter between runs and would make every finding
 * look new - and so is the console text, which any run prints its own way.
 *
 * @param {StateResult} state
 * @param {{id?: string, target?: string}} finding
 */
function findingKey(state, finding) {
  return JSON.stringify([
    state.check ?? 'sweep',
    state.route,
    state.theme,
    keyWidth(state),
    finding.id ?? 'unknown-rule',
    normalizeGeneratedIds(finding.target ?? ''),
  ]);
}

/**
 * A state's identity: the check (a route sweep, or the DESIGN.md contrast
 * probe) plus its render state.
 *
 * @param {{check?: string, route: string, theme: string, width?: number}} state
 */
function stateKey(state) {
  return JSON.stringify([state.check ?? 'sweep', state.route, state.theme, keyWidth(state)]);
}

/**
 * Every finding of a report with the state it was found in. Two instances of
 * the same defect on the same generated target (two identical cards, say)
 * stay two findings in the diff.
 *
 * @param {{states?: StateResult[]}} report
 */
function stateFindings(report) {
  return (report.states ?? []).flatMap((state) => (state.findings ?? []).map((finding) => ({ state, finding })));
}

/**
 * What a diff entry reports about a finding.
 *
 * @param {{state: StateResult, finding: {id?: string, target?: string, detail?: string}}} item
 */
function diffEntry({ state, finding }) {
  const width = keyWidth(state);
  return {
    ...(state.check ? { check: state.check } : {}),
    route: state.route,
    theme: state.theme,
    ...(width === null ? {} : { width }),
    id: finding.id ?? 'unknown-rule',
    target: finding.target,
    detail: finding.detail,
  };
}

/**
 * The states a report actually swept to completion. A state with an
 * environmentError produced no evidence, so nothing can be said about the
 * findings it would have had.
 *
 * @param {{states?: StateResult[]}} report
 */
function completedStates(report) {
  const keys = new Set();
  for (const state of report.states ?? []) {
    if (!state.environmentError) keys.add(stateKey(state));
  }
  return keys;
}

/**
 * Regression diff against a prior findings.json, as a multiset comparison:
 *
 *   new         - absent from the baseline, or present with a lower count
 *                 (the entry's `count` is the number of additional instances);
 *   resolved    - the baseline had it and the SAME state ran to completion
 *                 now and no longer shows it (or shows fewer);
 *   unverified  - the baseline had it but the current run has no completed
 *                 sweep of that state (environment error, or a narrower
 *                 matrix left it out), so its absence is not evidence;
 *   carriedOver - instances present in both.
 *
 * States the baseline never swept produce "new" findings - evidence the
 * baseline lacked is not a pass to inherit - and a state the current run did
 * not complete can resolve nothing: a finding is only gone once the state it
 * lived in was re-observed without it.
 *
 * @param {{states?: StateResult[]}} baseline a prior buildReport() result
 *   (labelledBaseline, withShownTargets)
 * @param {{states?: StateResult[]}} current
 */
export function diffReports(baseline, current) {
  const completed = completedStates(current);
  return diffFindings(stateFindings(baseline), stateFindings(current), {
    key: ({ state, finding }) => findingKey(state, finding),
    entry: diffEntry,
    rechecked: (entry) => completed.has(stateKey(entry)),
  });
}

/**
 * @param {ReturnType<typeof buildReport>} report
 * @param {{failOnFindings: boolean}} config
 * @param {ReturnType<typeof diffReports>} [diff] baseline comparison; when
 *   given, --fail-on-findings gates on new findings only. Unverified findings
 *   do not gate here: the environment-error case already exits 2 above, and a
 *   deliberately narrower matrix is the caller's choice - the summary names
 *   what it left unconfirmed.
 */
export function exitCode(report, config, diff) {
  if (report.summary.environmentFailures > 0) return 2;
  if (report.summary.screenshotFailures > 0) return 2;
  return findingsExitCode(report.summary.totalFindings, config, diff);
}

/**
 * The console lines that carry what the page itself reported as broken: an
 * uncaught exception (`exception: ...`, runner/cdp.mjs) and a console error
 * (`error: ...` from the console API, `log.error: ...` from the browser log).
 */
const ERROR_LINE = /^(?:exception|error|log\.error): /;

/** The characters a printed line cannot carry raw: control characters, and the ones that turn a line around or split it. */
const CONTROL_CHARACTER = /[\p{Cc}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu;

/** One printable form of a control character. @param {string} character */
function escapeControl(character) {
  if (character === '\n') return '\\n';
  if (character === '\t') return '\\t';
  if (character === '\r') return '\\r';
  return `\\u${character.codePointAt(0).toString(16).padStart(4, '0')}`;
}

/**
 * The one printable form of a line the runner prints about a state or in the
 * summary: a page can put escape sequences in an error it reports and the
 * terminal would obey them, so every printed line passes through here once,
 * at the print point. The stored record keeps such characters - the
 * runner escapes the characters JSON.stringify leaves raw (U+007F to U+009F)
 * when it writes findings.json (runner/cli.mjs), and every character this
 * function escapes is escaped only in the printed line.
 *
 * @param {string} text one printed line
 * @returns {string}
 */
export const printable = (text) => text.replace(CONTROL_CHARACTER, escapeControl);

/** How many characters of one console line an evidence entry keeps. */
const EVIDENCE_LINE_MAX = 300;

/** How many console lines an environment failure reports. */
const EVIDENCE_LINE_COUNT = 3;

/**
 * The uncaught exceptions and console errors of one state's console window,
 * in the order the page printed them, at most 3 lines and 300 characters
 * each, in the form lines of the page are shown in (shownLine). The
 * last ones are kept: a width that reuses its page carries the load's errors
 * in its window too, and the error that just happened at this state is the
 * one an environment failure is about. The lines are printed through
 * printable at the print point, so no control character of the page survives
 * into the terminal. Evidence for an environment failure: its message names
 * what the run could not do, these lines say what the page itself reported
 * while it failed.
 *
 * @param {string[]} consoleLines the lines as the page printed them
 * @returns {string[]}
 */
export function errorEvidence(consoleLines) {
  return consoleLines
    .filter((line) => ERROR_LINE.test(line))
    .slice(-EVIDENCE_LINE_COUNT)
    .map((line) => shownLine(line).slice(0, EVIDENCE_LINE_MAX));
}

/**
 * The " - page errors: ..." part of a state's printed line: what the page
 * itself reported while an environment failure happened, and only that. A
 * console window without a single error or uncaught exception (the sweep
 * line and ordinary output are none) carries no part at all, so no empty
 * "page errors:" is printed.
 *
 * @param {{environmentError?: string, consoleLines?: string[]}} record
 * @returns {string}
 */
export function pageErrorsSuffix(record) {
  if (!record.environmentError) return '';
  const errors = errorEvidence(record.consoleLines ?? []);
  return errors.length > 0 ? ` - page errors: ${errors.join(' | ')}` : '';
}

/**
 * One-paragraph terminal summary; the JSON is the full result.
 * @param {ReturnType<typeof buildReport>} report
 * @param {ReturnType<typeof diffReports>} [diff]
 */
export function summaryLines(report, diff) {
  const s = report.summary;
  const lines = [
    `design-verify: ${s.statesRun} state(s) swept - ${s.statesClean} clean, ` +
      `${s.totalFindings} finding(s), ${s.needsReview} needing review, ${s.waived ?? 0} waived, ` +
      `${s.environmentFailures} environment failure(s), ` +
      `${s.screenshotFailures} screenshot failure(s)`,
  ];
  if (diff) {
    const total = (/** @type {Array<{count: number}>} */ entries) =>
      entries.reduce((sum, entry) => sum + entry.count, 0);
    lines.push(
      `  vs baseline: ${total(diff.new)} new, ${total(diff.resolved)} resolved, ` +
        `${total(diff.unverified)} unverified, ${diff.carriedOver} carried over`,
    );
    const describe = (/** @type {{check?: string, route: string, theme: string, width?: number, id: string, target?: string, count: number}} */ f) =>
      `${stateLabel(f)}: ${f.id}${f.target ? ` @ ${f.target}` : ''}` +
      (f.count > 1 ? ` (x${f.count})` : '');
    for (const f of diff.new) lines.push(`  NEW ${describe(f)}`);
    for (const f of diff.resolved) lines.push(`  RESOLVED ${describe(f)}`);
    // Not a fix: the state this finding lived in was not re-observed.
    for (const f of diff.unverified) lines.push(`  UNVERIFIED ${describe(f)}`);
  }
  for (const [rule, count] of Object.entries(s.byRule)) {
    lines.push(`  ${rule}: ${count}`);
  }
  for (const [gate, count] of Object.entries(s.byGate ?? {})) {
    lines.push(`  gate ${gate}: ${count}`);
  }
  lines.push(...waiverLines(report.waivers));
  for (const state of report.states) {
    if (state.environmentError) {
      lines.push(`  ENVIRONMENT ${stateLabel(state)}: ${state.environmentError}`);
    } else if (state.screenshotError) {
      lines.push(`  SCREENSHOT ${stateLabel(state)}: ${state.screenshotError}`);
    }
    if (state.check === CONTRAST_CHECK) {
      for (const entry of state.findings ?? []) {
        lines.push(`  CONTRAST ${state.theme}: ${entry.gate} ${entry.target} ${entry.detail}`);
      }
    }
    for (const entry of state.waived ?? []) {
      lines.push(
        `  WAIVED ${stateLabel(state)}: ${entry.gate} ${entry.id ?? 'unknown-rule'}` +
          (entry.target ? ` @ ${entry.target}` : '') +
          ` - waiver #${entry.waiver.index}: ${entry.waiver.reason}`,
      );
    }
    for (const entry of state.needsReview ?? []) {
      lines.push(
        `  NEEDS REVIEW ${stateLabel(state)}: ${entry.id ?? 'unknown-rule'}` +
          (entry.target ? ` @ ${entry.target}` : ''),
      );
    }
  }
  // One printable pass over everything that goes to the terminal.
  return lines.map(printable);
}
