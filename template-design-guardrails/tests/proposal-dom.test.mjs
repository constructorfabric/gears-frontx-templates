/**
 * A whole worked example page run on a DOM (jsdom), its two scripts (frame-js
 * and answer-js) run as the page runs them, inline and in page order. The
 * other tests read the scripts through extracted functions and patterns; this
 * one catches a script that throws on the page as written, or a Copy answer
 * text with "undefined" in it.
 *
 * jsdom has no layout: every box is 0 px. A small stand-in gives each element
 * one fixed size, so the frame script places its pins and fills its
 * thumbnails; it says nothing about where they land. jsdom 26.1.0 also has no
 * window.CSS and no HTMLDialogElement.prototype.showModal: the test gives the
 * page a stand-in for CSS.escape (the CSSOM's serialize-an-identifier steps)
 * and a showModal and close that only set and clear the open attribute, so
 * hot() and the enlarge handler run; neither stand-in is the browser's own.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';
import './replace-or-fail.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);
const read = (rev) => readFileSync(path.join(skill, 'assets/proposals', rev, 'proposal.html'), 'utf8');

/** A stand-in for CSS.escape, which jsdom lacks: the CSSOM spec's steps to serialize an identifier. */
function cssEscape(value) {
  const s = String(value);
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    const digit = c >= 0x30 && c <= 0x39;
    if (c === 0) out += '\uFFFD';
    else if ((c >= 0x01 && c <= 0x1f) || c === 0x7f || (i === 0 && digit) || (i === 1 && digit && s.charCodeAt(0) === 0x2d)) out += `\\${c.toString(16)} `;
    else if (i === 0 && c === 0x2d && s.length === 1) out += `\\${s[i]}`;
    else if (c >= 0x80 || c === 0x2d || c === 0x5f || digit || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) out += s[i];
    else out += `\\${s[i]}`;
  }
  return out;
}

/** The page loaded with its scripts run: { window, errors }, errors being what the scripts threw. */
function load(html) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e));
  const box = { x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 };
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      for (const [key, value] of [['offsetWidth', 400], ['offsetHeight', 300], ['clientWidth', 400], ['clientHeight', 300]]) {
        Object.defineProperty(window.HTMLElement.prototype, key, { configurable: true, get: () => value });
      }
      window.Element.prototype.getBoundingClientRect = () => ({ ...box });
      window.Range.prototype.getBoundingClientRect = () => ({ ...box });
      window.Range.prototype.getClientRects = () => [];
      window.CSS = { escape: cssEscape };
      window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
      window.HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
      // The frame script keeps a drawing's active phone link in view by scrolling the link's row
      // itself: no scrollIntoView and no window scroll restore, so no stand-in for either here, and
      // a script that reaches for them throws on this DOM and fails the test.
    },
  });
  return { window: dom.window, errors };
}
const answerOf = (window) => window.document.getElementById('answer-text').textContent;

describe('a worked example page run whole on a DOM', () => {
  // The answer each page writes first; invite-teammate is the page with a flow.
  const FIRST = {
    'account-settings/r1': /^For the Account settings proposal \(page account-settings, revision r1\) I answer: build it as drawn\./,
    'team-tasks/r1': /^For the Team tasks proposal \(page team-tasks, revision r1\) I choose option A, "Table"\./,
    'invite-teammate/r1': /^For the Invite a teammate proposal \(page invite-teammate, revision r1\) I answer: build it as drawn\./,
  };
  it.each(Object.keys(FIRST))('%s runs both scripts without an error, places pins, fills thumbnails and writes a full answer', (rev) => {
    const { window, errors } = load(read(rev));
    expect(errors.map((e) => String(e.message))).toEqual([]);
    const { document } = window;
    expect(document.querySelectorAll('main .canvas > .pins .pin').length).toBeGreaterThan(0);
    const minis = [...document.querySelectorAll('.mini[data-mini-of]')];
    expect(minis.length).toBeGreaterThan(0);
    for (const mini of minis) expect(mini.querySelector(':scope > .d-app'), mini.dataset.miniOf).not.toBeNull();
    expect(typeof window.checkProposalLayout).toBe('function');
    const answer = answerOf(window);
    expect(answer).toMatch(FIRST[rev]);
    expect(answer).not.toContain('undefined');
    window.close();
  });

  it('runs the frame script to its end without the zoom dialog: pins placed, checkProposalLayout defined', () => {
    const page = read('account-settings/r1').replaceOrFail(/<dialog id="zoom"[\s\S]*?<\/dialog>\n/, '');
    expect(check.checkPage(page).findings).toContain('[frame] no zoom dialog (dialog#zoom) with its #zoom-body: the frame script enlarges a drawing into it; keep it as templates/proposal.html has it, only Close in the page\'s language');
    const { window, errors } = load(page);
    expect(errors.map((e) => String(e.message))).toEqual([]);
    expect(window.document.querySelectorAll('main .canvas > .pins .pin').length).toBeGreaterThan(0);
    expect(typeof window.checkProposalLayout).toBe('function');
    window.close();
  });

  it('marks the pin and its note when a pin is hovered', () => {
    const { window, errors } = load(read('account-settings/r1'));
    const pin = window.document.querySelector('main .drawing .canvas > .pins .pin');
    const figure = pin.closest('.drawing');
    pin.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
    expect(errors.map((e) => String(e.message))).toEqual([]);
    expect(pin.classList.contains('is-hot')).toBe(true);
    const note = window.document.querySelector(`.notes[data-for="${figure.id}"] li[data-n="${pin.dataset.n}"]`);
    expect(note.classList.contains('is-hot')).toBe(true);
    window.close();
  });

  it('enlarges a drawing into #zoom-body when it is clicked', () => {
    const { window, errors } = load(read('account-settings/r1'));
    const { document } = window;
    expect(document.getElementById('zoom-body').children).toHaveLength(0);
    document.querySelector('main .drawing').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(errors.map((e) => String(e.message))).toEqual([]);
    expect(document.querySelector('#zoom-body > .canvas')).not.toBeNull();
    expect(document.getElementById('zoom').hasAttribute('open')).toBe(true);
    window.close();
  });

  it('centres the enlarged phone drawing\u2019s link row on its active link, which the clone alone does not keep', () => {
    const { window, errors } = load(read('account-settings/r1'));
    const { document } = window;
    // The clone keeps no scrollLeft, so the enlarged row starts at 0 and only
    // markToplinks over the zoom body can put its active link in view. The
    // stand-in boxes put the active link 300 px into its row of 400 px: the
    // centring scroll is 300 less half the free room (400 - 60), 130 px, and
    // the room to scroll (the stand-in's 500 less the 400 visible) clamps it
    // to 100 px.
    Object.defineProperty(window.HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get() { return this.classList?.contains('d-toplinks') ? 500 : 0; },
    });
    window.Element.prototype.getBoundingClientRect = function boundingRect() {
      return this.classList?.contains('d-navlink--active')
        ? { left: 300, top: 0, right: 360, bottom: 300, width: 60, height: 300 }
        : { left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 };
    };
    document.getElementById('draw-design-phone').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(errors.map((e) => String(e.message))).toEqual([]);
    expect(document.querySelector('#zoom-body .d-toplinks')?.scrollLeft).toBe(100);
    window.close();
  });

  // :checked matches a checked box too: the answer script asks for the radios of the group alone.
  it('writes the checked radio\'s data-say, not that of a checked box of the same name before it', () => {
    const pick = '<label class="pick"><input type="radio" name="q1" value="Anyone on the team"';
    const { window, errors } = load(read('team-tasks/r1').replaceOrFail(pick, `<input type="checkbox" name="q1" value="decoy" data-say="DECOY" checked hidden>${pick}`));
    expect(errors.map((e) => String(e.message))).toEqual([]);
    const answer = answerOf(window);
    expect(answer).toContain('\n1. Anyone on the team may change a task\'s status, not only its assignee.\n');
    expect(answer).not.toContain('DECOY');
    window.close();
  });

  // The answer script writes the checked card's data-say as it finds it; it is the check that keeps a card without
  // one off the page, and the test proves the refusal.
  it('refuses a one-design page whose build card has no data-say, which would make Copy answer say "undefined"', () => {
    const page = read('account-settings/r1').replaceOrFail(' value="build" data-say="build it as drawn"', ' value="build"');
    expect(check.checkPage(page).findings.filter((f) => f.startsWith('[answer] the options of the answer block'))).toHaveLength(1);
  });
});

describe('the class lookups of the check', () => {
  const survey = JSON.parse(readFileSync(path.join(skill, 'assets/proposals/team-tasks/r1/survey.json'), 'utf8'));
  const anchor = '<span class="d-muted">10 tasks across the team</span>';

  // Each element's class list is read once and kept: a page dense with elements of kit classes (a repeated name and a
  // double space included) gives the same result as the page without them, and a class repeated on one element is
  // still named once per time it is written.
  it('gives a page dense with kit-class elements the result of the page without them', () => {
    const page = read('team-tasks/r1');
    const dense = page.replaceOrFail(anchor, `${anchor}${'<span class="d-muted  d-muted">x</span>'.repeat(20000)}`);
    expect(check.checkPage(dense, { survey })).toEqual(check.checkPage(page, { survey }));
  });

  it('names a class outside the kit once per time an element writes it', () => {
    const page = read('team-tasks/r1').replaceOrFail(anchor, `${anchor}<span class="d-muted zz  zz">x</span>`);
    expect(check.checkPage(page, { survey }).findings).toEqual(['[drawing] #draw-place: class "zz" is not in the drawing kit', '[drawing] #draw-place: class "zz" is not in the drawing kit']);
  });
});
