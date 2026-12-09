/**
 * check-proposal.mjs on the page parts of references/page-parts.md: broken
 * copies of the worked example's r1 and r2 pages, one per finding, and the
 * revision fields of CHOICE.md.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import './replace-or-fail.mjs';
import { expectLinear } from './linear-time.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const example = path.join(skill, 'assets/proposals/team-tasks');
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);

const r1 = readFileSync(path.join(example, 'r1/proposal.html'), 'utf8');
const r2 = readFileSync(path.join(example, 'r2/proposal.html'), 'utf8');
// The record the page was drawn from: the frame-look block the page carries is read against it, as a
// revision folder check reads the record beside the page.
const record = JSON.parse(readFileSync(path.join(example, 'r1/survey.json'), 'utf8'));
const edit = (page, from, to) => {
  expect(page.includes(from), from).toBe(true);
  return page.replaceOrFail(from, to);
};
const AFTER_A = '  </section>\n\n  <section class="option" id="option-b"';
const zoom = (cls, of = 'draw-a') => `<figure class="drawing" id="draw-a-zoom" data-zoom-of="${of}"><div class="scroll"><div class="canvas"><div class="${cls}"><span class="d-select">Assignee: Me</span></div></div></div><figcaption>The assignee filter, open.</figcaption></figure>\n${AFTER_A}`;
const withZoom = (cls, of) => edit(r1, AFTER_A, zoom(cls, of));
const NAV = '<nav class="d-side d-active--filled"><span class="d-brand d-brand--initials"><span class="d-mark">TH</span>Team Hub</span><span class="d-navlink">Home</span><span class="d-navlink">Docs</span><span class="d-navlink d-navlink--active">Tasks</span></nav><div class="d-main">\n<div class="d-row"><span class="d-btn d-btn--ghost d-btn--sm" data-note="1">Back to tasks</span>';
// Option A's phone view, the pair of its drawing and notes, and its headings
const A_PHONE = /    <h4 class="view-name">On a phone<\/h4>\n    <div class="pair">\n<figure class="drawing" id="draw-a-phone">[\s\S]*?<\/ol>\n    <\/div>\n/;
const aPhone = () => r1.match(A_PHONE)[0];
const phoneInDisclosure = () => r1.replaceOrFail(A_PHONE, (m) => `    <details class="more"><summary>Option A on a phone, full size</summary>\n${m}    </details>\n`);
const DISCLOSE = '    <p class="reads">Reads: <span class="mark">exists today</span> people\'s names, from AccountsApiService; <span class="mark mark--new">needs a new data request</span> one task';
const disclosure = (summary, inner = '') => edit(r1, DISCLOSE, `    <details class="more"><summary>${summary}</summary>${inner}<span>The activity of the last year.</span></details>\n${DISCLOSE}`);

describe('check-proposal.mjs on broken copies of the page parts', () => {
  it.each([
    ['thumbnail', 'a thumbnail of "draw-nope", which is not a full drawing', edit(r1, 'data-mini-of="draw-details"', 'data-mini-of="draw-nope"')],
    ['thumbnail', 'a thumbnail of "draw-a-zoom"', edit(withZoom('d-app d-app--zoom'), 'data-mini-of="draw-details"', 'data-mini-of="draw-a-zoom"')],
    ['thumbnail', 'shows a drawing inside a disclosure', edit(phoneInDisclosure(), 'data-mini-of="draw-details"', 'data-mini-of="draw-a-phone"')],
    ['map', 'map node #screen-nope is not a screen', edit(r1, '<a class="map-node" href="#screen-details">', '<a class="map-node" href="#screen-nope">')],
    ['map', 'screen #screen-details has 0 map nodes', edit(r1, '<a class="map-node" href="#screen-details">', '<a class="map-node" href="#screen-nope">')],
    ['map', 'no line saying what the arrows mean', edit(r1, 'class="small map-key"', 'class="small"')],
    ['map', '2 screens and no map', r1.replaceOrFail(/<section class="sec" id="map">[\s\S]*?<\/section>\n/, '')],
    ['drawing', '#draw-details: an app window without its navigation', edit(r1, NAV, NAV.replaceOrFail(/<nav class="d-side[^"]*">.*<\/nav>/, ''))],
    ['drawing', 'a zoom holds only .d-app--zoom windows', withZoom('d-app')],
    ['drawing', 'zoom of "draw-x", which is not a full drawing', withZoom('d-app d-app--zoom', 'draw-x')],
    ['chips', 'a chip with state "agreed"', edit(r1, '<span class="chip" data-state="accepted">accepted</span>', '<span class="chip" data-state="agreed">agreed</span>')],
    ['chips', 'reads "done" but its state is accepted', edit(r1, '<span class="chip" data-state="accepted">accepted</span>', '<span class="chip" data-state="accepted">done</span>')],
    ['chips', 'repeats "proposed"', edit(r1, '<span class="chip" data-state="accepted">accepted</span>', '<span class="chip" data-state="proposed">proposed</span>')],
    ['chips', 'repeats "accepted"', edit(r2, '<b>Show done</b> Off by default', '<b>Show done</b> <span class="chip" data-state="accepted">accepted</span> Off by default')],
    ['chips', 'an open chip links to its open question', edit(r1, 'href="#q-2">open</a>', 'href="#q-9">open</a>')],
    ['disclosure', 'does not say what it hides', disclosure('Older')],
    ['disclosure', 'a disclosure inside a disclosure', disclosure('The older activity, full', '<details class="more"><summary>One more level down</summary></details>')],
    ['views', 'option #option-a has no phone drawing', r1.replaceOrFail(A_PHONE, '')],
    ['views', 'options differ in which views they show (#option-a: desktop, #option-b: desktop+phone, #option-c: desktop+phone)', r1.replaceOrFail(A_PHONE, '')],
    ['views', 'screen #screen-details has no phone drawing', r1.replaceOrFail(/(<section class="screen" id="screen-details">[\s\S]*?)    <h4 class="view-name">On a phone<\/h4>[\s\S]*?    <h4 class="view-name">On a desktop<\/h4>\n/, '$1')],
    ['views', 'option #option-a: the phone drawing comes after the desktop one', r1.replaceOrFail(A_PHONE, '').replaceOrFail('<ol class="notes" data-for="draw-a">', () => `${aPhone()}<ol class="notes" data-for="draw-a">`)],
    ['views', 'option #option-a: the phone drawing #draw-a-phone is inside a disclosure', phoneInDisclosure()],
    ['views', 'option #option-b has no desktop drawing', r1.replaceOrFail(/<section class="option" id="option-b"[\s\S]*?<figure class="drawing" id="draw-b">[\s\S]*?<\/figure>\n<ol class="notes" data-for="draw-b">[\s\S]*?<\/ol>\n/, (m) => m.replaceOrFail(/<figure class="drawing" id="draw-b">[\s\S]*?<\/ol>\n$/, ''))],
    ['head', 'no top bar (.topbar)', r1.replaceOrFail(/<div class="topbar">[\s\S]*?<\/div><\/div>\n/, '')],
    ['head', 'the title must read "Proposal: <page title>"', edit(r1, '<h1 class="topbar-title">Proposal: Team tasks</h1>', '<h1 class="topbar-title">Team tasks</h1>')],
    ['head', '2 h1 elements', edit(r1, '<header class="sec head" id="head">', '<header class="sec head" id="head">\n  <h1>Proposal: Team tasks</h1>')],
    ['head', 'the top bar has no page facts', edit(r1, '<p class="topbar-meta">', '<p class="topbar-facts">')],
    ['frame', 'the top bar\'s FrontX mark (.topbar-logo) differs', edit(r1, '<span class="topbar-logo"><svg', '<span class="topbar-logo"><svg data-x="1"')],
    ['glossary', 'term "column" has no glossary entry', edit(r1, 'data-term="board">board</span>', 'data-term="column">board</span>')],
    ['glossary', 'entry "board" is used by no term', edit(r1, '<span class="term" data-term="board">board</span>', 'board')],
    ['glossary', 'term "counters" is marked twice in #how', edit(r1, '<span class="term" data-term="board">board</span>', '<span class="term" data-term="counters">board</span>')],
    ['glossary', 'entry "board" has no meaning', edit(r1, '<dd>Tasks as columns, one per status, moved from column to column. Like sticky notes on a wall. <a href="#option-c">Drawn in option C</a></dd>', '<dd> </dd>')],
    ['tips', 'a tip inside a takeaway', edit(r1, 'in one of three layouts;', 'in one of <span data-tip="see options">three layouts</span>;')],
    ['tips', 'an empty data-tip', edit(r1, 'data-tip="Our guess;', 'data-tip=" " data-x="Our guess;')],
    ['paths', 'pin 55 of #draw-details, which has no such pin', edit(r1, 'href="#draw-details" data-n="5">5</a>', 'href="#draw-details" data-n="55">55</a>')],
    ['paths', 'a pin reference to "draw-x", which is not a drawing', edit(r1, 'href="#draw-details" data-n="5">5</a>', 'href="#draw-x" data-n="5">5</a>')],
    ['paths', 'the task "See what is done" has fewer than two steps', r1.replaceOrFail(/(<th scope="row">See what is done<\/th><td class="step">.*?<\/td>)<td class="step">.*?<\/td>/, '$1<td></td>')],
    ['data', 'screen #screen-details has no data line', r1.replaceOrFail(/(<section class="screen" id="screen-details">[\s\S]*?)<p class="reads">.*?<\/p>\n/, '$1')],
    ['data', 'a data line without', r1.replaceOrFail(/(<section class="screen" id="screen-details">[\s\S]*?<p class="reads">)Reads:.*?<\/p>/, '$1Reads: one task.</p>')],
    ['revision', 'revision r2 needs the line "Changed since r1: ..."', r2.replaceOrFail(/ {2}<p class="changed">.*<\/p>\n/, '')],
    ['revision', 'links to #nowhere, which does not exist', edit(r2, '<a href="#paths">', '<a href="#nowhere">')],
    ['revision', 'r1 has no "Changed since" line', edit(r1, '  <p class="takeaway">', '  <p class="changed">Changed since r0: <a href="#how">all</a></p>\n  <p class="takeaway">')],
  ])('reports %s: %s', (kind, message, html) => {
    const found = check.checkPage(html).findings;
    expect(found.filter((f) => f.startsWith(`[${kind}]`) && f.includes(message)), found.join('\n')).toHaveLength(1);
  });

  it('keeps a zoom on a full drawing and a named disclosure clean', () => {
    expect(check.checkPage(withZoom('d-app d-app--zoom'), { survey: record }).findings).toEqual([]);
    expect(check.checkPage(disclosure('The older activity, full'), { survey: record }).findings).toEqual([]);
  });
});

describe('the revision fields of CHOICE.md', () => {
  const choice = readFileSync(path.join(example, 'r1/CHOICE.md'), 'utf8');

  it('reports a wrong Replaces and a replaced record without the feedback quoted', () => {
    const found = check.checkChoice(choice.replaceOrFail('- Replaces: none', '- Replaces: r0').replaceOrFail(/^- Person's words: .*$/m, "- Person's words: liked it"), { options: ['a', 'b', 'c'] });
    expect(found).toContain('[choice] Replaces is "r0"; revision r1 replaces none');
    // One requirement table per record state words every field rule the same way (references/record.md, "Entering again").
    expect(found).toContain("[choice] \"Person's words\" must be the person's reply quoted word for word, in double quotes, in a revision replaced after feedback");
  });

  it('takes the chosen option letter in either case', () => {
    const selected = readFileSync(path.join(example, 'CHOICE.selected.md'), 'utf8').replaceOrFail('- Design: one', '- Design: options\n- Option a: Table. Best for: x. Trade-off: y.\n- Option b: Cards. Best for: x. Trade-off: y.').replaceOrFail('- Chosen: design', '- Chosen: B');
    expect(check.checkChoice(selected, { options: ['a', 'b'] }).filter((f) => f.includes('Chosen'))).toEqual([]);
  });

  it('reports a field still holding its template text, an @ value included', () => {
    expect(check.checkChoice(choice.replaceOrFail(/^- Kit version: .*$/m, '- Kit version: <@gears-frontx/ui-kit version from its package.json>'))).toContain('[choice] placeholder <@gears-frontx/ui-kit version from its p... left'); // echoes are cut at 40 characters
  });

  it('takes an address written with a named part in the survey line as the address form, not a placeholder', () => {
    const survey = (line) => check.checkChoice(choice.replaceOrFail(/^(- Survey: .*)$/m, `$1 ${line}`)).filter((f) => f.includes('placeholder'));
    expect(survey('The menu builds its links as /?screen=<route>, and a task opens at /tasks/<id>.')).toEqual([]);
    expect(survey('The menu builds its links as <route>.')).toEqual(['[choice] placeholder <route> left']);
    expect(survey('The menu builds its links as /?screen=<the route name>.')).toEqual(['[choice] placeholder <the route name> left']);
  });

  it('takes the address form in a field only when it ends at a boundary, not a placeholder glued to it', () => {
    const survey = (line) => check.checkChoice(choice.replaceOrFail(/^(- Survey: .*)$/m, `$1 ${line}`)).filter((f) => f.includes('placeholder'));
    expect(survey('The menu builds its links as /?screen=<route><REPLACE>')).toEqual(['[choice] placeholder <route> left', '[choice] placeholder <REPLACE> left']);
    expect(survey('The menu builds its links as /?screen=<route>x.')).toEqual(['[choice] placeholder <route> left']);
    expect(survey('The menu builds its links as `/?screen=<route>`; a task opens at (/tasks/<id>/edit), see "/?screen=<route>".')).toEqual([]);
  });

  // A replaced record with one hand-off field filled fits no record state: replaced after feedback leaves the hand-off
  // "none yet", a replaced selection fills all of it. The mix is one finding that names both sides.
  it('reports a replaced record that fills the build hand-off', () => {
    expect(check.checkChoice(choice.replaceOrFail('- Route: none yet', '- Route: /tasks'), { options: ['a', 'b', 'c'] })).toContain('[choice] Status "replaced" does not fit its Selection and Build hand-off fields: "none yet" in Selected on, Menu place, Regions, Blocks, Data fields, States to build, Kit gaps; filled in Person\'s words, Chosen, Answers, Requested changes, Route; Selected on and the build hand-off are all "none yet" (replaced after feedback), all filled (a selected revision a later request replaced), or Selected on alone filled with Chosen, Answers and Requested changes "none yet" (a declined revision a later request replaced)');
  });
});

describe('the frame of templates/proposal.html', () => {
  const frame = readFileSync(path.join(skill, 'templates/proposal.html'), 'utf8').match(/<style id="frame">([\s\S]*?)<\/style>/)[1];
  // The frame owns no colour of its own: the defaults are system colours and references to the base pair,
  // read in the system scheme the color-scheme line sets. The palette-free rule and the derivations are
  // held by the no-literal and derivation tests of proposal-frame-look.test.mjs; this pins the two lines
  // the old light palette stood on.
  // The derived defaults and the absence of colour literals are proven by the frame pin and the literal scan of
  // proposal-frame-look.test.mjs.
  it('renders in the system scheme', () => {
    expect(frame).toMatch(/color-scheme: light dark;/);
  });
});

// The page alignment of the two design skills (frontx-design-proposal and design-choice-page): the same
// tests stand in both test sets, so the two checkers read every page below the same way. The pages are the
// skill's own worked examples, checked with no look record beside them.
describe('the page checks both design skills share', () => {
  const example = (rel) => readFileSync(path.join(skill, 'assets/proposals', rel, 'proposal.html'), 'utf8');
  /** The page with one replacement, which must change it. */
  const changed = (page, from, to) => {
    const after = page.replace(from, to);
    expect(after, `the replacement of ${from} changed nothing`).not.toBe(page);
    return after;
  };
  const found = (page, kind) => check.checkPage(page, { survey: null }).findings.filter((f) => f.startsWith(`[${kind}]`));

  // A glossary term is looked for in the prose before its home section word by word, with no pattern built from page
  // text: the same answers as the earlier pattern (white space as \s+, case-insensitive with Unicode case folding, no
  // letter or digit around it, an optional "s" or "es"), and no "Stack overflow" on a long term. A term over 60
  // characters is a finding of its own (references/page-parts.md, Glossary).
  it('finds a glossary term in the prose before its home section as the earlier pattern did, and takes a term of 60 characters at most', () => {
    const page = example('docs-redesign/r1');
    expect(found(page, 'glossary')).toEqual([]);
    const withTerm = (term) => (term === 'Outline' ? page : changed(page, '<dt id="term-outline">Outline</dt>', `<dt id="term-outline">${term}</dt>`));
    const glossary = (term, prose) => found(changed(withTerm(term), '<li>Writing or editing documents.</li>', `<li>${prose}</li>`), 'glossary');
    const before = (term) => [`[glossary] ${JSON.stringify(term.slice(0, 40))} appears in #asked, before #how, the section its entry links to; say it in plain words there`];
    const tooLong = (term) => [`[glossary] entry ${JSON.stringify(term.slice(0, 40))} is ${Array.from(term).length} characters long; a glossary term is a name of 60 characters at most`];
    for (const [term, prose, met] of [
      ['Outline', 'Writing an outline for documents.', true],
      ['Outline', 'Writing OUTLINES for documents.', true],
      ['Outline', 'Writing an outlinees.', true],
      ['Outline', 'Outlining documents.', false],
      ['Outline', 'Writing a sub-outline.', true],
      ['Outline', 'Writing outline2 drafts.', false],
      ['Section outline', 'Writing a section\n   OUTLINES list.', true],
      ['Section outline', 'Writing a section of outlines.', false],
      ['Section outline', 'Writing a subsection outline.', false],
      ['Section outline', 'Writing (section outline).', true],
      ['Straße', 'Writing die STRASSE.', false],
      ['Σελίδα', 'Writing μια ΣΕΛΊΔΑ.', true],
      ['Kelvin', 'Writing Kelvin scale.', true],
      ['a.b (c)', 'Writing a.b (c) here.', true],
      ['a.b', 'Writing axb.', false],
    ]) expect(glossary(term, prose), `${term} in ${prose}`).toEqual(met ? before(term) : []);
    // At the limit, in code points: a term is met or not as above, and the worst term for a word matcher stays fast.
    const sixty = 'x'.repeat(60);
    expect(glossary(sixty, `Writing ${sixty}.`)).toEqual(before(sixty));
    expect(glossary('\u{1F600}'.repeat(60), 'Writing documents.')).toEqual([]);
    expect(glossary('x'.repeat(61), 'Writing documents.')).toEqual(tooLong('x'.repeat(61)));
    const worst = `${'a '.repeat(29)}b`;
    let start = performance.now();
    expect(glossary(worst, 'a '.repeat(6000))).toEqual([]);
    expect(performance.now() - start, 'milliseconds for a term of 30 words against 6000 words').toBeLessThan(2000);
    // 4000 and 8000 words in the term and in the prose: the earlier pattern threw "Stack overflow" on the longer one.
    for (const n of [4000, 8000]) {
      const words = Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
      start = performance.now();
      expect(glossary(words, words)).toEqual(tooLong(words));
      expect(performance.now() - start, `milliseconds for a term of ${n} words`).toBeLessThan(2000);
    }
  });

  it('takes a transform in a logo only as a whole list of calls, each with its count of numbers', () => {
    const page = example('docs-redesign/r1');
    expect(found(page, 'mark')).toEqual([]);
    const withTransform = (value) => changed(page, '<path d="M10 10h12v12H10z"/></symbol>', `<path d="M10 10h12v12H10z" transform="${value}"/></symbol>`);
    for (const bad of ['translate(1,2,3)', 'translate(garbage)', 'translate(1 2 3)', 'matrix(1,0,0,1,0)', 'rotate(1 2)', 'scale()', 'skewX(1px)', 'rotate(90', 'translate(1,,2)', 'translate(1) junk', 'junk translate(1)', 'translate(1,)', 'translate(1),,scale(2)']) {
      expect(found(withTransform(bad), 'mark'), bad).toEqual([`[mark] the logo definition (svg.brand-defs) carries transform=${JSON.stringify(bad)}, which points outside the page or runs code`]);
    }
    for (const good of ['rotate(90)', 'rotate(45 5 5)', 'translate(1 2) scale(0.5) skewX(3)', 'matrix(1,0,0,1,-2.5,1e1)', 'translate(-.5,.5)', 'translate(1, 2),scale(2)', 'translate(1 , 2)  rotate(3)', 'translate(1)scale(2)', ' rotate(1) ']) {
      expect(found(withTransform(good), 'mark'), good).toEqual([]);
    }
    // The SVG grammar lets a sign or a second "." start the next number with no separator, as minified logos
    // write them. The count of numbers still holds, and a long value is read in linear time: a number pattern that
    // could also read 1.5 as 1 and .5 takes seconds on the refused one at the end.
    for (const good of ['translate(10-5)', 'scale(.5.5)', 'matrix(1 0 0 1-5-5)', 'rotate(1e-5-2-3)']) {
      expect(found(withTransform(good), 'mark'), good).toEqual([]);
    }
    for (const bad of ['translate(1-2-3)', 'scale(.5.5.5)']) {
      expect(found(withTransform(bad), 'mark'), bad).toEqual([`[mark] the logo definition (svg.brand-defs) carries transform=${JSON.stringify(bad)}, which points outside the page or runs code`]);
    }
    expect(found(withTransform(`translate(${'1.5 '.repeat(40)}x)`), 'mark')).toHaveLength(1);
    // A long value that is certainly bad is refused fast as well: 8000 numbers in every separator form, then a broken
    // separator at the end. An ambiguous number pattern would not finish it in practice; the linear one takes milliseconds.
    const long = `matrix(${'1.5, -.5 .5-1e-5 '.repeat(2000)}1.5,,1)`;
    const start = performance.now();
    const refused = found(withTransform(long), 'mark');
    expect(performance.now() - start, 'milliseconds to refuse the long value').toBeLessThan(1000);
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatch(/^\[mark\] the logo definition \(svg\.brand-defs\) carries transform="matrix\(1\.5, -\.5 /);
  });

  it('lets a use draw only the logo: #brand-mark inside a .d-logo, or an id of the logo definition inside it', () => {
    const page = example('docs-redesign/r1');
    const inMain = (svg) => changed(page, '<main>', `<main>${svg}`);
    expect(found(inMain('<svg aria-hidden="true"><symbol id="other"><path d="M0 0h1v1H0z"/></symbol><use href="#other"/></svg>'), 'mark'))
      .toEqual(['[mark] a <use> refers to "#other"; a use on the page refers only to the logo defined once (href="#brand-mark")']);
    expect(found(inMain('<svg aria-hidden="true"><use href="#brand-mark"/></svg>'), 'mark'))
      .toEqual(['[mark] a <use> stands outside a logo (.d-logo) and the logo definition (svg.brand-defs); a use draws only the logo, inside a .d-logo']);
    // Inside the definition a use refers to an id of that same definition, never to one outside it.
    const DEFS = /<svg class="brand-defs"[\s\S]*?<\/symbol><\/svg>/;
    const own = changed(page, DEFS, '<svg class="brand-defs" aria-hidden="true"><symbol id="brand-mark" viewBox="0 0 32 32" fill="currentColor"><circle id="dot" cx="8" cy="8" r="4"/><use href="#dot" x="16"/></symbol></svg>');
    expect(found(own, 'mark')).toEqual([]);
    const away = changed(changed(page, DEFS, '<svg class="brand-defs" aria-hidden="true"><symbol id="brand-mark" viewBox="0 0 32 32" fill="currentColor"><use href="#far"/></symbol></svg>'),
      '<main>', '<main><svg aria-hidden="true"><symbol id="far"><path d="M0 0h1v1H0z"/></symbol></svg>');
    expect(found(away, 'mark')).toEqual(['[mark] a <use> in the logo definition (svg.brand-defs) refers to "#far"; a use there refers only to an id defined in that same definition']);
    // An element with the logo's id ahead of the definition holds a use: what every logo draws would draw another use.
    const body = page.indexOf('<body>') + '<body>'.length;
    const first = `${page.slice(0, body)}<svg aria-hidden="true" width="0" height="0"><g id="brand-mark"><use href="#brand-mark"/></g></svg>${page.slice(body)}`;
    expect(found(first, 'mark').filter((f) => f.startsWith('[mark] a <use> refers to "#brand-mark", an element outside the logo definition (svg.brand-defs) that holds another <use>')).length).toBeGreaterThan(1);
  });

  it('counts the uses of the whole page, also when the logo definition is over its own cap', () => {
    const page = example('docs-redesign/r1');
    const logos = (page.match(/class="d-logo/g) ?? []).length;
    // Eight levels of symbols inside the logo's symbol, each drawing the next twice: 16 uses, then one more. With no
    // record the definition holds only symbol#brand-mark, so the levels stand inside it, not beside it.
    const levels = (extra) => Array.from({ length: 8 }, (_, k) => `<symbol id="s${k}">${`<use href="#s${k + 1}"/>`.repeat(k === 7 ? 2 + extra : 2)}</symbol>`).join('');
    const defs = (extra) => changed(page, '<path d="M10 10h12v12H10z"/></symbol>', `<use href="#s0"/>${levels(extra)}<symbol id="s8"><path d="M10 10h12v12H10z"/></symbol></symbol>`);
    expect(found(defs(-1), 'mark')).toEqual([]);
    const over = found(defs(0), 'mark');
    expect(over).toHaveLength(2);
    expect(over[0]).toMatch(/^\[mark\] the logo definition \(svg\.brand-defs\) holds 17 <use> elements, more than the 16 /);
    expect(over[1]).toBe(`[mark] the page holds ${logos + 17} <use> elements, more than the ${logos + 16} its logos and the logo definition need (one in each .d-logo, 16 in svg.brand-defs): a browser draws the target of each use`);
  });

  it('compares the option names decoded, as a browser shows them and as data-say is read', () => {
    const page = example('team-tasks/r1');
    expect(found(page, 'answer')).toEqual([]);
    for (const name of ['Board &amp; status', 'Board &amp;amp; status', 'Board &#38; status']) {
      const named = page.replaceAll('Board by status', name);
      expect(named, name).not.toBe(page);
      expect(found(named, 'answer'), name).toEqual([]);
    }
  });

  it('holds the note on the part an open question touches to the "Label: text" form, with no round brackets', () => {
    const page = example('team-tasks/r1');
    expect(found(page, 'questions')).toEqual([]);
    const note = (to) => found(changed(page, '<span class="small">Touches: Data it needs</span>', to), 'questions');
    expect(note('<span class="small">Data it needs</span>')).toEqual(['[questions] open question 3 has a note on the part it touches without a "Label: text" form; write it as "Touches: ..." (the label in the page\'s language)']);
    expect(note('<span class="small">Touches:</span>')).toEqual(['[questions] open question 3 has a note on the part it touches with nothing after its label; name the part it touches after "Touches:" (the label in the page\'s language)']);
    expect(note('<span class="small">Touches: Data it needs (mock)</span>')).toEqual(['[questions] open question 3 has round brackets in its note on the part it touches, which CHOICE.md cannot record; reword the note without them']);
    // The label is the page's own word in another language, and a question with no note has nothing to check.
    expect(note('<span class="small">Betrifft: Daten</span>')).toEqual([]);
    expect(note('')).toEqual([]);
  });

  it('names a note number listed twice in one drawing\'s notes list', () => {
    const page = example('docs-redesign/r1');
    const twice = '<li data-n="2"><b>Section select</b> The same filter as on a desktop, as one select.</li>\n';
    expect(found(page, 'pins')).toEqual([]);
    expect(found(changed(page, twice, twice + twice), 'pins')).toEqual(['[pins] #draw-list-phone: note 2 listed twice in its notes list']);
  });

  it('names an overview thumbnail that shows a drawing of another option, or one outside #design', () => {
    const page = example('team-tasks/r1');
    expect(found(page, 'overview')).toEqual([]);
    const swapped = changed(changed(changed(page,
      'href="#option-a"><span class="mini" data-mini-of="draw-a">', 'href="#option-a"><span class="mini" data-mini-of="draw-x">'),
    'href="#option-b"><span class="mini" data-mini-of="draw-b">', 'href="#option-b"><span class="mini" data-mini-of="draw-a">'),
    'href="#option-a"><span class="mini" data-mini-of="draw-x">', 'href="#option-a"><span class="mini" data-mini-of="draw-b">');
    expect(found(swapped, 'overview')).toEqual([
      '[overview] the thumbnail of #option-a shows "draw-b", which is not a drawing of #option-a',
      '[overview] the thumbnail of #option-b shows "draw-a", which is not a drawing of #option-b',
    ]);
    const one = example('account-settings/r1');
    expect(found(one, 'overview')).toEqual([]);
    expect(found(changed(one, 'href="#design"><span class="mini" data-mini-of="draw-design">', 'href="#design"><span class="mini" data-mini-of="draw-place">'), 'overview'))
      .toEqual(['[overview] the thumbnail of #design shows "draw-place", which is not a drawing of #design']);
  });

  it('takes a flow\'s grid numbers only as plain positive integers', () => {
    const page = example('invite-teammate/r1');
    expect(found(page, 'flow')).toEqual([]);
    expect(found(changed(page, '<div class="flow" data-cols="3">', '<div class="flow" data-cols="03">'), 'flow')).toEqual(['[flow] data-cols="03"; a flow has 2, 3 or 4 columns']);
    for (const bad of ['data-row="01" data-col="2"', 'data-row="1" data-col="02"', 'data-row="1.0" data-col="2"', 'data-row=" 1" data-col="2"', 'data-row="1e0" data-col="2"']) {
      const got = found(changed(page, 'data-row="1" data-col="2"', bad), 'flow');
      expect(got.length, bad).toBe(1);
      expect(got[0], bad).toMatch(/^\[flow\] the box ".+" is off the grid: data-row 1 to 10, data-col 1 to 3$/);
    }
  });

  it('lists at most ten page values in one finding, and cuts a joined list of values like one value', () => {
    const page = example('team-tasks/r2');
    const at = page.indexOf('</fieldset>', page.indexOf('data-q="option"'));
    // Five thousand more option cards in the answer block, each value and data-say short enough to be echoed whole.
    const cards = Array.from({ length: 5000 }, (_, i) => `<label><input type="radio" name="option" value="Z${i}" data-say="${'y'.repeat(40)}"> <b>N</b></label>`).join('');
    const differ = found(page.slice(0, at) + cards + page.slice(at), 'answer').filter((f) => f.includes('the options of the answer block'));
    expect(differ).toHaveLength(1);
    expect(differ[0]).toContain(', and 4992 more)');
    // Pins used twice in one drawing: the joined list is cut at 40 characters, as any echoed value is.
    const pins = Array.from({ length: 400 }, (_, i) => `<span data-note="${i + 100}"></span><span data-note="${i + 100}"></span>`).join('');
    const twice = found(page.replace(/(<figure class="drawing" id="draw-list"[^>]*>)/, `$1${pins}`), 'pins').filter((f) => f.endsWith('used twice'));
    expect(twice).toEqual([`[pins] #draw-list: pin ${Array.from({ length: 400 }, (_, i) => i + 100).join(', ').slice(0, 40)}... used twice`]);
  });

  it('prints the --frame-look error with its control characters escaped', () => {
    const at = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'page-shared-'));
    try {
      mkdirSync(path.join(at, 'real'));
      const link = path.join(at, 'r\u001b[31m1‮');
      symlinkSync(path.join(at, 'real'), link);
      const errors = [];
      expect(check.main(['--frame-look', link], { log: () => {}, error: (m) => errors.push(m) })).toBe(2);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('r\\u001b[31m1\\u202e');
      expect(errors[0].match(/[\u0000-\u001f\u007f-\u009f‮]/)).toBe(null);
    } finally {
      rmSync(at, { recursive: true, force: true });
    }
  });

  it('refuses a revision named r0 or with a leading zero, in the page facts and in CHOICE.md', () => {
    const page = example('team-tasks/r2');
    expect(found(page, 'revision')).toEqual([]);
    for (const name of ['r007', 'r0', 'r02']) {
      const facts = changed(page, 'revision <code>r2</code>', `revision <code>${name}</code>`);
      expect(found(facts, 'revision'), name).toEqual([`[revision] the page facts name revision ${name}; a revision is r1, r2, and so on, with no leading zero`]);
    }
    // In CHOICE.md the name is refused before Replaces is compared: r007 is no revision to name the one before.
    for (const name of ['r2', 'r007', 'r0', 'r02']) {
      const at = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'page-shared-'));
      try {
        cpSync(path.join(skill, 'assets/proposals/team-tasks'), path.join(at, 'team-tasks'), { recursive: true });
        const file = path.join(at, 'team-tasks/r2/CHOICE.md');
        if (name !== 'r2') writeFileSync(file, changed(readFileSync(file, 'utf8'), /^- Revision: r2$/m, `- Revision: ${name}`));
        expect(check.checkTarget(path.join(at, 'team-tasks/r2')), name).toEqual(name === 'r2' ? [] : [
          `CHOICE.md: [choice] Revision "${name}" is not the folder's "r2"`,
          `CHOICE.md: [choice] Revision "${name}" names no revision: a revision is r1, r2, and so on, with no leading zero`,
        ]);
      } finally {
        rmSync(at, { recursive: true, force: true });
      }
    }
  });

  // Every check reads an attribute value with its character references decoded, as a browser does (security audit
  // F8): a reference hides no declaration, control character or template text from the check.
  it('reads every attribute value it checks with its character references decoded', () => {
    const page = example('team-tasks/r1');
    for (const semi of ['&#59', '&#x3b', '&semi;']) {
      const styled = changed(page, 'style="--cols: 2"', `style="--cols: 2${semi} background: tomato"`);
      expect(found(styled, 'drawing'), semi).toEqual(['[drawing] #draw-a-phone: style sets "background"; only --cols, --w and --h']);
    }
    const control = changed(page, 'aria-label="On this page"', 'aria-label="On this page&#1;"');
    expect(found(control, 'text')).toEqual(['[text] the text holds the control character U+0001, which a reader cannot see; remove it']);
    const template = changed(page, 'aria-label="On this page"', 'aria-label="&#84;ODO"');
    expect(found(template, 'text')).toEqual(['[text] aria-label "&#84;ODO" still holds template text']);
  });

  // Every pattern that reads page text runs in linear time (security audit F2): a run of one character, of spaces or of
  // two characters in turn, in prose, an aria-label, a drawing's style, the app-look block and an answer's value and
  // label, costs about eight times as much at 200 KB as at 25 KB, not sixty-four (expectLinear).
  it.each([[' '], ['.'], ['ab'], [' .']])('reads a run of %j in the page text in linear time', { timeout: 120_000 }, (unit) => {
    const page = example('team-tasks/r1');
    const pages = new Map();
    const withRun = (n) => {
      if (!pages.has(n)) {
        const run = unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
        pages.set(n, changed(changed(changed(changed(changed(page,
          '</main>', `<p>${run}x</p></main>`),
          'aria-label="On this page"', `aria-label="${run}x"`),
          'style="--cols: 2"', `style="--cols: 2; --w: ${run}x"`),
          '--d-font: ui-sans-serif, system-ui, sans-serif;', `--d-font: ui-sans-serif,${run}x;`),
          '<input type="radio" name="q1" value="Anyone on the team"', `<input type="radio" name="q1" value="skip${run}x"`));
      }
      return pages.get(n);
    };
    expectLinear((n) => check.checkPage(withRun(n), { survey: null }), 25_000, `page text, a run of ${JSON.stringify(unit)}`);
  });

  // One escape for every line the check prints (security audit F6): a line or paragraph separator, U+FEFF or U+0085
  // in the page is printed as an escape, so no page text starts a line of its own such as "clean: 0 findings".
  it('prints the line and paragraph separators, U+FEFF and U+0085 of the page as escapes', () => {
    const at = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'page-shared-'));
    try {
      const file = path.join(at, 'proposal.html');
      writeFileSync(file, changed(example('team-tasks/r1'), '</main>', '<p><a href="#zz\u2028clean: 0 findings\u2029\ufeff\u0085">x</a></p></main>'));
      const lines = [];
      expect(check.main([file], { log: (l) => lines.push(l), error: (l) => lines.push(l) })).toBe(1);
      const printed = lines.join('\n');
      expect(printed).not.toMatch(/[\u0085\u2028\u2029\ufeff]/);
      expect(printed).toContain('#zz\\u2028clean: 0 findings\\u2029\\ufeff\\u0085');
    } finally {
      rmSync(at, { recursive: true, force: true });
    }
  });

  // The colour rule outside drawings (security audit F1): the frame and the drawing kit give every colour on the page.
  // <font> and the old HTML colour attributes are findings anywhere, inside a drawing too.
  it.each(['color', 'bgcolor', 'text', 'link', 'vlink', 'alink', 'bordercolor', 'background'])('names the HTML colour attribute %s on any element, outside a drawing and inside one', (k) => {
    const page = example('team-tasks/r1');
    expect(found(page, 'colour')).toEqual([]);
    const want = [`[colour] <span> carries ${k}="red", which paints a colour or a background of its own; remove it, the frame gives the page its colours`];
    expect(found(changed(page, '</main>', `<p><span ${k}="red">x</span></p></main>`), 'colour')).toEqual(want);
    expect(found(changed(page, '<div class="d-grid" style="--cols: 2">', `<div class="d-grid" style="--cols: 2"><span ${k}="red">x</span>`), 'colour')).toEqual(want);
  });

  it('names a <font> element anywhere, inside a drawing too', () => {
    const page = example('team-tasks/r1');
    const want = ['[colour] <font> sets a colour and type of its own; write the text without it, the frame gives the page its colours'];
    expect(found(changed(page, '</main>', '<p><font color="lime">x</font></p></main>'), 'colour')).toEqual(want);
    expect(found(changed(page, '<div class="d-grid" style="--cols: 2">', '<div class="d-grid" style="--cols: 2"><font>x</font>'), 'colour')).toEqual(want);
  });

  it.each(['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color'])('lets an svg outside a logo paint %s only with none, currentColor, url(#id) of the page or a frame colour', (k) => {
    const page = example('team-tasks/r1');
    const svg = (v) => changed(page, '</main>', `<p><svg aria-hidden="true" viewBox="0 0 2 2"><linearGradient id="f1-grad"><stop offset="0" stop-color="currentColor"/></linearGradient><rect width="2" height="2" ${k}="${v}"/></svg></p></main>`);
    for (const good of ['none', 'currentColor', 'CURRENTCOLOR', ' currentColor ', 'url(#f1-grad)', "url('#f1-grad')", 'var(--text)', 'var( --accent )', 'var(--note-text)']) {
      expect(found(svg(good), 'colour'), good).toEqual([]);
    }
    for (const bad of ['magenta', '#f0f', 'rgb(255, 0, 255)', 'url(#nowhere)', 'url(#f1-grad) red', 'url(https://example.com/a.svg#f1-grad)', 'var(--text, red)', 'var(--d-accent)', 'var(--Text)', 'inherit', '']) {
      expect(found(svg(bad), 'colour'), bad).toEqual([`[colour] <rect> paints ${k}=${JSON.stringify(bad)}; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))`]);
    }
    // The value is read decoded, as a browser reads it.
    expect(found(svg('&#109;agenta'), 'colour')).toEqual([`[colour] <rect> paints ${k}="&#109;agenta"; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))`]);
  });

  it('holds a style attribute outside a drawing to what one inside holds: --cols, --w and --h, with no raw colour', () => {
    const page = example('team-tasks/r1');
    const styled = (style) => found(changed(page, '</main>', `<p style="${style}">x</p></main>`), 'colour');
    expect(styled('--cols: 2; --w: 50%; --h: 10px')).toEqual([]);
    expect(styled('background: tomato')).toEqual(['[colour] <p> style sets "background" outside a drawing; a style attribute sets only --cols, --w and --h']);
    expect(styled('--w: red')).toEqual(['[colour] <p> raw colour in style "--w: red"']);
    expect(styled('--w: 1&#59 color: red')).toEqual(['[colour] <p> style sets "color" outside a drawing; a style attribute sets only --cols, --w and --h']);
    // An element outside every canvas the drawing checks read, here a caption, is read by this rule.
    expect(found(changed(page, '<figcaption', '<figcaption style="background: tomato"'), 'colour')).toEqual(['[colour] <figcaption> style sets "background" outside a drawing; a style attribute sets only --cols, --w and --h']);
    // Inside a drawing's canvas the drawing checks name it, once.
    const inside = changed(page, 'style="--cols: 2"', 'style="--cols: 2; background: tomato"');
    expect(found(inside, 'colour')).toEqual([]);
    expect(found(inside, 'drawing')).toEqual(['[drawing] #draw-a-phone: style sets "background"; only --cols, --w and --h']);
  });

  // Paint references into the logo definition, the definition as a whole, and embedded images and documents
  // (security review 2 of design-choice-page, below the bar 2). The logo definition paints its own colours, so a paint
  // server in it would give an svg outside the logo a colour of its own; the definition is the record's brandDefs as
  // a whole, or with no record only symbol#brand-mark; outside a logo and a drawing nothing embeds an image or a document.
  const recordOf = (rel) => {
    for (const name of ['look.json', 'survey.json']) {
      try {
        return JSON.parse(readFileSync(path.join(skill, 'assets/proposals', rel, name), 'utf8'));
      } catch {
        // The other skill names its look record the other way.
      }
    }
    throw new Error(`no look record in ${rel}`);
  };
  const PAINT = (tag, k, v) => `[colour] <${tag}> paints ${k}=${JSON.stringify(v)}; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))`;
  const EMBEDS = (tag) => `[external] <${tag}> embeds an image or another document outside a logo (.d-logo) and a drawing; the page draws its pictures, the app's own logo goes in .d-logo`;
  const RED = '<linearGradient id="g"><stop offset="0" stop-color="#ff0000"/></linearGradient>';
  const PNG_DATA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const inMain = (page, html) => changed(page, '</main>', `<p>${html}</p></main>`);
  const all = (page, survey = null) => check.checkPage(page, { survey }).findings;

  it('lets a paint url(#id) outside a logo point only at an element outside the logo definition', () => {
    const page = example('docs-redesign/r1');
    const record = recordOf('docs-redesign/r1');
    expect(all(page, record)).toEqual([]);
    const fill = '<svg aria-hidden="true"><rect width="5" height="5" fill="url(#g)"/></svg>';
    // The reviewer's page: a red gradient beside the symbol in the definition, painted from main.
    const beside = inMain(changed(page, '</symbol></svg>', `</symbol>${RED}</svg>`), fill);
    expect(found(beside, 'colour')).toEqual([PAINT('rect', 'fill', 'url(#g)')]);
    expect(all(beside, record).filter((f) => f.startsWith('[colour]'))).toEqual([PAINT('rect', 'fill', 'url(#g)')]);
    // Inside the symbol, and the symbol itself, the same.
    expect(found(inMain(changed(page, '</symbol>', `${RED}</symbol>`), fill), 'colour')).toEqual([PAINT('rect', 'fill', 'url(#g)')]);
    expect(found(inMain(page, '<svg aria-hidden="true"><rect width="5" height="5" stroke="url(#brand-mark)"/></svg>'), 'colour')).toEqual([PAINT('rect', 'stroke', 'url(#brand-mark)')]);
    // A gradient of the page with a frame colour may be painted with.
    expect(found(inMain(page, '<svg aria-hidden="true"><linearGradient id="g"><stop offset="0" stop-color="var(--accent)"/></linearGradient><rect width="5" height="5" fill="url(#g)"/></svg>'), 'colour')).toEqual([]);
  });

  // One set of exempt regions, the nodes of the logos the checks read and matched, answers both questions: a node in it
  // paints the app's own colours, and a paint url(#id) outside it points only at an element outside it.
  it.each([
    ['the logo definition (svg.brand-defs)', 'docs-redesign/r1', (page) => changed(page, '</symbol></svg>', `</symbol>${RED}</svg>`)],
    ['a drawing\'s .d-logo inline svg', 'team-tasks/r1', (page) => page.replace(/(class="canvas[^"]*"[^>]*>)/, `$1<span class="d-logo"><svg viewBox="0 0 1 1">${RED}<rect width="1" height="1" fill="url(#g)"/></svg></span>`)],
  ])('names a paint url(#id) from outside that reaches a paint server inside an exempt region: %s', (_, rel, withServer) => {
    const page = example(rel);
    const served = withServer(page);
    expect(served).not.toBe(page);
    // Inside the region the gradient paints the app's own colour: no colour finding.
    expect(found(served, 'colour')).toEqual([]);
    expect(found(inMain(served, '<svg aria-hidden="true"><rect width="5" height="5" fill="url(#g)"/></svg>'), 'colour')).toEqual([PAINT('rect', 'fill', 'url(#g)')]);
  });

  // A .d-logo outside a drawing is no logo the checks read, so it is no exempt region: a raw colour in it is a finding,
  // and a paint server in it is under the paint rule and may be referenced as any element outside the logos.
  it('holds a .d-logo outside a drawing to the colour rule like any svg of the page', () => {
    const page = example('docs-redesign/r1');
    const outside = (stop) => `<span class="d-logo"><svg aria-hidden="true"><linearGradient id="g"><stop offset="0" stop-color="${stop}"/></linearGradient></svg></span>`;
    const fill = '<svg aria-hidden="true"><rect width="5" height="5" fill="url(#g)"/></svg>';
    expect(found(inMain(inMain(page, outside('var(--accent)')), fill), 'colour')).toEqual([]);
    expect(found(inMain(inMain(page, outside('#ff0000')), fill), 'colour')).toEqual([PAINT('stop', 'stop-color', '#ff0000')]);
  });

  // A page with two svg.brand-defs defines its logo twice: that is the [mark] finding, and neither definition is a logo
  // the checks read, so no exempt region. A paint url(#id) from main may reach a gradient in the second, and the
  // gradient is held to the paint rule itself.
  it('holds a second svg.brand-defs to the colour rule like any svg of the page, beside its [mark] finding', () => {
    const page = example('docs-redesign/r1');
    const second = (stop) => changed(page, '</symbol></svg>', `</symbol></svg><svg class="brand-defs" aria-hidden="true"><linearGradient id="g"><stop offset="0" stop-color="${stop}"/></linearGradient></svg>`);
    const fill = '<svg aria-hidden="true"><rect width="5" height="5" fill="url(#g)"/></svg>';
    for (const stop of ['var(--accent)', '#ff0000']) {
      expect(found(inMain(second(stop), fill), 'mark'), stop).toContain('[mark] 2 brand definitions (svg.brand-defs); the logo is defined once');
    }
    expect(found(inMain(second('var(--accent)'), fill), 'colour')).toEqual([]);
    expect(found(inMain(second('#ff0000'), fill), 'colour')).toEqual([PAINT('stop', 'stop-color', '#ff0000')]);
  });

  // The drawing loop and the use check ask whether a node lies in a .d-logo: the answer comes from one set, made by one
  // walk, not from a walk up the ancestors of each node, which grew with the square of the nesting depth. The parser
  // goes down at most 512 levels, so the drawing nests as deep as that allows, with long class lists on the levels.
  it('reads a deeply nested drawing in time linear in its depth', { timeout: 120_000 }, () => {
    const page = example('docs-redesign/r1');
    const level = `<span class="${Array(100).fill('d-skel').join(' ')}">${'<i></i>'.repeat(20)}`;
    const deep = (depth) => page.replace(/(class="canvas[^"]*"[^>]*>)/, `$1${level.repeat(depth)}${'</span>'.repeat(depth)}`);
    expect(check.checkPage(deep(480), { survey: null }).findings.filter((f) => f.includes('nested deeper'))).toEqual([]);
    expectLinear((depth) => check.checkPage(deep(depth), { survey: null }), 60, 'a drawing nested 60 to 480 levels deep');
  });

  // A paint server defined in the body is itself under the paint rule, whatever wraps the paint: a gradient's stop, and
  // fill and stroke inside a pattern, a marker, a mask or a filter, with flood-color and lighting-color in a filter.
  it.each([
    ['a gradient', `<svg aria-hidden="true">${RED}<rect width="5" height="5" fill="url(#g)"/></svg>`, PAINT('stop', 'stop-color', '#ff0000')],
    ['a pattern', '<svg aria-hidden="true"><pattern id="p" width="2" height="2"><rect width="1" height="1" fill="#ff0000"/></pattern><rect width="5" height="5" fill="url(#p)"/></svg>', PAINT('rect', 'fill', '#ff0000')],
    ['a marker', '<svg aria-hidden="true"><marker id="m"><path d="M0 0L1 1" stroke="red"/></marker><path d="M0 0L5 5" marker-end="url(#m)"/></svg>', PAINT('path', 'stroke', 'red')],
    ['a mask', '<svg aria-hidden="true"><mask id="k"><rect width="5" height="5" fill="#00ff00"/></mask><rect width="5" height="5" mask="url(#k)"/></svg>', PAINT('rect', 'fill', '#00ff00')],
    ['a filter, flood-color', '<svg aria-hidden="true"><filter id="f"><feFlood flood-color="#ff0000"/></filter><rect width="5" height="5" filter="url(#f)"/></svg>', PAINT('feflood', 'flood-color', '#ff0000')],
    ['a filter, lighting-color', '<svg aria-hidden="true"><filter id="f"><feDiffuseLighting lighting-color="#ff0000"/></filter><rect width="5" height="5" filter="url(#f)"/></svg>', PAINT('fediffuselighting', 'lighting-color', '#ff0000')],
  ])('holds the paint inside %s defined in the body to the paint rule', (_, svg, finding) => {
    expect(found(inMain(example('docs-redesign/r1'), svg), 'colour')).toEqual([finding]);
  });

  it('takes the logo definition as a whole: the record\'s brandDefs, or with no record only symbol#brand-mark', () => {
    const page = example('docs-redesign/r1');
    const record = recordOf('docs-redesign/r1');
    const marks = (html, survey = null) => all(html, survey).filter((f) => f.startsWith('[mark]'));
    expect(marks(page, record)).toEqual([]);
    expect(marks(page)).toEqual([]);
    const beside = changed(page, '</symbol></svg>', `</symbol>${RED}</svg>`);
    expect(marks(beside, record)).toEqual([expect.stringMatching(/^\[mark\] the logo definition differs from (?:survey\.json|the look file's) brandDefs; paste it as it is$/)]);
    expect(marks(beside)).toEqual([expect.stringMatching(/^\[mark\] the logo definition \(svg\.brand-defs\) holds more than <symbol id="brand-mark">; with no (?:survey\.json|look file) beside the page it holds only the symbol$/)]);
    // An attribute of the definition svg is part of the whole too.
    expect(marks(changed(page, '<svg class="brand-defs" aria-hidden="true">', '<svg class="brand-defs" aria-hidden="true" fill="red">'), record))
      .toEqual([expect.stringMatching(/^\[mark\] the logo definition differs from (?:survey\.json|the look file's) brandDefs; paste it as it is$/)]);
    // A second definition, and a second symbol#brand-mark in the definition or anywhere else on the page.
    expect(marks(changed(page, '</symbol></svg>', '</symbol></svg><svg class="brand-defs" aria-hidden="true"></svg>'))).toContain('[mark] 2 brand definitions (svg.brand-defs); the logo is defined once');
    expect(marks(inMain(page, '<svg aria-hidden="true"><symbol id="brand-mark"><rect width="5" height="5"/></symbol></svg>'))).toEqual(['[mark] 2 <symbol id="brand-mark"> on the page; the logo is defined once, in svg.brand-defs']);
    expect(marks(changed(page, '</symbol></svg>', '</symbol><symbol id="brand-mark"/></svg>'))).toEqual([
      '[mark] 2 <symbol id="brand-mark"> on the page; the logo is defined once, in svg.brand-defs',
      expect.stringMatching(/^\[mark\] the logo definition \(svg\.brand-defs\) holds more than <symbol id="brand-mark">/),
    ]);
  });

  it.each([
    ['img, a data: image', `<img src="${PNG_DATA}" alt="">`, ['img']],
    ['picture', `<picture><img src="${PNG_DATA}" alt=""></picture>`, ['picture', 'img']],
    ['source', '<source>', ['source']],
    ['video', '<video></video>', ['video']],
    ['audio', '<audio></audio>', ['audio']],
    ['canvas', '<canvas width="10" height="10"></canvas>', ['canvas']],
    ['object', '<object></object>', ['object']],
    ['embed', '<embed>', ['embed']],
    ['iframe', '<iframe></iframe>', ['iframe']],
    ['svg image', `<svg aria-hidden="true"><image href="${PNG_DATA}" width="5" height="5"/></svg>`, ['image']],
    ['svg feImage', `<svg aria-hidden="true"><filter id="f"><feImage href="${PNG_DATA}"/></filter></svg>`, ['feimage']],
    ['use of another document', '<svg aria-hidden="true"><use href="data:image/svg+xml;base64,PHN2Zy8+#a"/></svg>', ['use']],
    ['img in a .d-logo outside a drawing', `<span class="d-logo"><img src="${PNG_DATA}" alt=""></span>`, ['img']],
  ])('names an element that embeds an image or a document outside a logo and a drawing: %s', (_, html, tags) => {
    expect(found(inMain(example('docs-redesign/r1'), html), 'external').filter((f) => f.includes(' embeds an image'))).toEqual(tags.map(EMBEDS));
  });

  it('leaves the embedding elements inside a drawing to the drawing checks, and a logo\'s own img to the logo check', () => {
    const page = example('docs-redesign/r1');
    const inCanvas = changed(page, '<div class="canvas">', `<div class="canvas"><img src="${PNG_DATA}" alt="">`);
    expect(found(inCanvas, 'external')).toEqual([]);
    expect(found(inCanvas, 'drawing')).toContain('[drawing] #draw-list-phone: <img> inside a drawing');
    // The worked examples, a drawn logo's use of #brand-mark included, embed nothing.
    expect(found(page, 'external')).toEqual([]);
  });

  // A transform list is trimmed of ASCII white space by a loop and matched with no outer white-space run: an anchored
  // run of white space given back one character at a time was quadratic (200 000 spaces then a letter took 15.7 s).
  it('reads a logo transform in time linear in a white space run, around and between its calls', { timeout: 120_000 }, () => {
    const page = example('docs-redesign/r1');
    const withTransform = (value) => changed(page, '<path d="M10 10h12v12H10z"/></symbol>', `<path d="M10 10h12v12H10z" transform="${value}"/></symbol>`);
    const marks = (value) => found(withTransform(value), 'mark');
    expect(marks(' \t rotate(1) \n')).toEqual([]);
    expect(marks(' rotate(1)')).toHaveLength(1);
    for (const [what, value] of [
      ['spaces, then a letter', (n) => `${' '.repeat(n)}x`],
      ['spaces only', (n) => ' '.repeat(n)],
      ['a call, spaces, then a letter', (n) => `rotate(1)${' '.repeat(n)}x`],
      ['an open call, spaces, then a letter', (n) => `rotate(1${' '.repeat(n)}x`],
      ['calls, then a letter', (n) => `${'rotate(1)'.repeat(Math.ceil(n / 9))}x`],
    ]) expectLinear((n) => check.checkPage(withTransform(value(n)), { survey: null }), 25_000, `a logo transform, ${what}`);
  });

  // SVG reads only ASCII white space in a transform (space, tab, LF, CR, FF), inside a call and between calls too.
  it('reads only ASCII white space inside a logo transform\'s calls and between them', () => {
    const page = example('docs-redesign/r1');
    const marks = (value) => found(changed(page, '<path d="M10 10h12v12H10z"/></symbol>', `<path d="M10 10h12v12H10z" transform="${value}"/></symbol>`), 'mark');
    for (const ws of [' ', '\t', '\n', '\r', '\f']) {
      expect(marks(`translate(1${ws}2)`), JSON.stringify(ws)).toEqual([]);
      expect(marks(`translate${ws}(${ws}1${ws},${ws}2${ws})${ws}scale(2)`), JSON.stringify(ws)).toEqual([]);
    }
    for (const value of ['translate(1\u00a02)', 'translate(1,\u00a02)', 'translate\u00a0(1)', 'translate(\u00a01)', 'translate(1\u00a0)', 'translate(1)\u00a0scale(2)', 'translate(1)\u2003scale(2)']) {
      expect(marks(value), JSON.stringify(value)).toHaveLength(1);
    }
  });

  it('leaves the logos to their own checks: the logo definition and a drawn .d-logo paint the app\'s colours', () => {
    const page = example('docs-redesign/r1');
    const painted = changed(page, '<path d="M10 10h12v12H10z"/></symbol>', '<path d="M10 10h12v12H10z" fill="#ff6a00"/></symbol>');
    expect(found(painted, 'colour')).toEqual([]);
    expect(found(painted, 'mark')).toEqual([]);
    // The same svg outside a logo is held to the rule.
    expect(found(changed(page, '</main>', '<p><svg aria-hidden="true"><path d="M10 10h12v12H10z" fill="#ff6a00"/></svg></p></main>'), 'colour'))
      .toEqual(['[colour] <path> paints fill="#ff6a00"; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))']);
    // A .d-logo outside a drawing is no logo the drawing checks read, so its svg is held to the rule as well.
    expect(found(changed(page, '</main>', '<p><span class="d-logo"><svg aria-hidden="true"><path d="M0 0h1v1H0z" fill="red"/></svg></span></p></main>'), 'colour'))
      .toEqual(['[colour] <path> paints fill="red"; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))']);
  });

  // Text is scanned for control characters decoded too, as a browser shows it (post-audit section 7, item 3): a control
  // character or a line separator written as a character reference is the character itself.
  it('names a control character or a line separator written in the text as a character reference', () => {
    const page = example('team-tasks/r1');
    const text = (s) => found(changed(page, '</main>', `<p>a${s}b</p></main>`), 'text');
    expect(found(page, 'text')).toEqual([]);
    expect(text('&#1;')).toEqual(['[text] the text holds the control character U+0001, which a reader cannot see; remove it']);
    expect(text('&#x2028;')).toEqual(['[text] the text holds the control character U+2028, which a reader cannot see; remove it']);
    expect(text(' ')).toEqual(['[text] the text holds the control character U+2029, which a reader cannot see; remove it']);
    expect(text('&#x9;&#10;&#x2027;')).toEqual([]);
  });
});

// The top bar's FrontX mark paints its own colours (security audit F1) only because its node is the part of the page
// compared with templates/proposal.html: the exemption is that comparison, never a class or a name.
describe('the FrontX mark of the top bar and the colour rule', () => {
  const page = readFileSync(path.join(skill, 'assets/proposals/team-tasks/r1/proposal.html'), 'utf8');
  const mark = /<span class="topbar-logo">[\s\S]*?<\/span>/.exec(page)[0];
  const raw = (mark.match(/ (?:fill|stop-color)="#/g) ?? []).length;
  const colour = (html) => check.checkPage(html, { survey: null }).findings.filter((f) => f.startsWith('[colour]'));
  const recoloured = mark.replace('fill="#0641AD"', 'fill="#FF0000"');

  it('takes the untouched template mark with no finding', () => {
    expect(raw).toBe(13);
    expect(colour(page)).toEqual([]);
  });

  it('names a copy of the mark with another colour in the body, and the same svg with one fill changed outside the compared part', () => {
    expect(recoloured).not.toBe(mark);
    // A copy also paints with url(#id) of the compared mark's gradients, the first with each id: paint outside a logo
    // reaches no element of a logo, so each of those is a finding too.
    const urls = (mark.match(/="url\(#/g) ?? []).length;
    expect(urls).toBe(16);
    const inBody = colour(page.replace('</main>', `<p>${recoloured}</p></main>`));
    expect(inBody).toHaveLength(raw + urls);
    expect(inBody).toContain('[colour] <path> paints fill="url(#fxm-cyan)"; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))');
    expect(inBody).toContain('[colour] <path> paints fill="#FF0000"; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))');
    // Beside the compared mark in the top bar, but not the node the comparison reads.
    const svg = /<svg[\s\S]*<\/svg>/.exec(recoloured)[0];
    const beside = colour(page.replace(mark, `${mark}<span>${svg}</span>`));
    expect(beside).toHaveLength(raw + urls);
    // An untouched copy outside the compared part is no exemption either.
    expect(colour(page.replace('</main>', `<p>${mark}</p></main>`))).toHaveLength(raw + urls);
  });

  // The compared mark is an exempt region as the logos of the shared checks are: a paint server inside it, reached by
  // url(#id) from outside, is a finding.
  it('names a paint url(#id) from outside that reaches a paint server inside the compared mark', () => {
    expect(mark).toContain('id="fxm-cyan"');
    expect(colour(page.replace('</main>', '<p><svg aria-hidden="true"><rect width="5" height="5" fill="url(#fxm-cyan)"/></svg></p></main>')))
      .toEqual(['[colour] <rect> paints fill="url(#fxm-cyan)"; outside the logos the checks read an svg paints only with none, currentColor, url(#id) of an element of this page outside the logos the checks read, or var() of a frame colour (var(--text))']);
  });

  it('loses the exemption when the comparison with the template fails', () => {
    const changed = page.replace(mark, recoloured);
    expect(changed).not.toBe(page);
    const findings = check.checkPage(changed, { survey: null }).findings;
    expect(findings).toContain('[frame] the top bar\'s FrontX mark (.topbar-logo) differs from templates/proposal.html; keep it as it is');
    expect(findings.filter((f) => f.startsWith('[colour]'))).toHaveLength(raw);
  });
});
