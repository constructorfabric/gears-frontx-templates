/**
 * The design-choice-page skill as a self-contained skill beside the others:
 * - its own checker (scripts/check-proposal.mjs) and its own files only; no
 *   import and no path out of the skill folder;
 * - every worked example under assets/proposals checks clean, and the page
 *   skeleton with its placeholders filled minimally passes the frame
 *   comparison;
 * - the look file loader: look.json only (a survey.json beside it is not read),
 *   no link read;
 * - the skeleton's runtime helpers (stripFit, answerText) at their edge
 *   cases, lifted out of the skeleton's own script blocks;
 * - the restored page styles, read from this skill alone: the skeleton's
 *   frame and draw style blocks and draw.css pinned by sha256, each
 *   example's app-look block, inline styles and SVG paint pinned per example
 *   by sha256, the skeleton's draw block draw.css unchanged, and no product
 *   mark in the frame (the checker holds every example's frame and draw
 *   blocks, scripts and CSP to the skeleton's);
 * - the look values the drawing kit takes, read through the checker on the
 *   page and in the record;
 * - the shape of the skill folder, installed beside the template's own
 *   skills, and its independence from the sibling skills and the FrontX
 *   bundle.
 */
import { readdirSync, readFileSync, realpathSync, statSync, lstatSync, symlinkSync, linkSync, mkdirSync, mkdtempSync, writeFileSync, rmSync, existsSync, cpSync, chmodSync, renameSync, unlinkSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectLinear } from './linear-time.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../skills/design-choice-page');
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);
const pageValues = await import(pathToFileURL(path.join(skill, 'scripts/page-values.mjs')).href);

const readText = (p) => readFileSync(p, 'utf8');
// The check refuses a path through a symbolic link, and the system temp folder may be reached through one (/var on macOS).
const tmp = realpathSync(os.tmpdir());
// A link refusal names the link as the argument spells it, in the first 20 and the last 20 characters of a long path.
const ends = (s) => (s.length > 40 ? `${s.slice(0, 20)}...${s.slice(-20)}` : s);
const examples = () => readdirSync(path.join(skill, 'assets/proposals')).flatMap((page) => {
  const dir = path.join(skill, 'assets/proposals', page);
  return readdirSync(dir).filter((name) => /^r\d+$/.test(name) && statSync(path.join(dir, name)).isDirectory())
    .map((rev) => path.join(dir, rev));
});
// One traversal over the whole skill folder, assets included: the examples are part of what
// this skill ships, so every scan below reads them like any other file.
const ownFiles = (dir = skill) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return ownFiles(path.join(dir, e.name));
  return [path.relative(skill, path.join(dir, e.name)).split(path.sep).join('/')];
});
const skeleton = readText(path.join(skill, 'templates/proposal.html'));
/** The skeleton with its head placeholders filled minimally and the given app-look rule. */
const fillSkeleton = (appLook) => skeleton
  .replaceAll('{{PAGE_TITLE}}', 'Notes')
  .replaceAll('{{PAGE_ID}}', 'notes')
  .replaceAll('{{REVISION}}', 'r1')
  .replace('{{DATE}}', '2026-01-01')
  .replace('{{ONE_SENTENCE_TAKEAWAY}}', 'A page that lists the notes of the team.')
  .replace(/\{\{THE_ASK[^}]*\}\}/, 'Build it as drawn, or say what to change: <a href="#answer">your answer</a>.')
  .replace('{{ONE_SENTENCE: what the request asks for and the one assumption the drawings rest on most.}}', 'The person asked for a page that lists the notes.')
  .replace('{{REQUEST_IN_THE_PERSONS_WORDS}}', 'Give the team a page that lists the notes.')
  .replace('{{ASSUMPTION}}', 'The notes already exist in the app.')
  .replace('{{NON_GOAL}}', 'Editing notes is not part of this page.')
  .replace(/\{\{APP_LOOK[^}]*\}\}/, appLook);

describe('the design-choice-page skill checks its own examples and skeleton', () => {
  it('checks every worked example revision folder clean', () => {
    const folders = examples();
    expect(folders.length).toBeGreaterThan(0);
    for (const folder of folders) {
      const findings = check.checkTarget(folder);
      expect(findings.map((f) => `${path.relative(skill, folder)}: ${f}`)).toEqual([]);
      // The samples were captured in the app's light theme: without the record's colorScheme the frame keeps light dark,
      // and in the system's dark mode the browser renders its parts dark on the light page.
      expect(JSON.parse(readText(path.join(folder, 'look.json'))).colorScheme, path.relative(skill, folder)).toBe('light');
    }
  });

  it('gives every look value of every worked example one source note in lookFrom, as references/look.md asks', () => {
    for (const folder of examples()) {
      const record = JSON.parse(readText(path.join(folder, 'look.json')));
      const from = record.lookFrom ?? {};
      expect(Object.keys(from).sort(), path.relative(skill, folder)).toEqual(Object.keys(record.look).sort());
      for (const [key, note] of Object.entries(from)) expect(typeof note === 'string' && note.trim().length > 0, `${path.relative(skill, folder)} ${key}`).toBe(true);
    }
  });

  it('keeps the skeleton\'s app-look shape, zoom dialog and block set when its placeholders are filled', () => {
    // The sections keep placeholders of their own; the frame findings are the ones the skeleton
    // must never have, whatever the sections hold.
    const findings = check.checkPage(fillSkeleton('.d-app {}')).findings.filter((f) => f.startsWith('[frame] '));
    expect(findings).toEqual([]);
  });
});

describe('the runtime helpers of the skeleton', () => {
  const tpl = readText(path.join(skill, 'templates/proposal.html'));
  // The helpers are read out of the skeleton's own script blocks and evaluated here, so the
  // shipped code is what the tests exercise and no copy of it lives in this file.
  const lift = (name, head = '') => {
    const source = tpl.match(new RegExp(`${head}function ${name}\\([\\s\\S]*?\\n  \\}`))?.[0] ?? '';
    expect(source, `${name} is not in the skeleton`).not.toBe('');
    return new Function(`${source}; return ${name};`)();
  };

  it('stacks strip cells only when fitting them into one row drops below the min scale', () => {
    const stripFit = lift('stripFit', 'const STRIP_MIN_SCALE = [\\s\\S]*?');
    expect(stripFit(800, 8, 2, [200, 200, 200, 200])).toEqual({ stacked: false, scale: 0.96, cell: 192 });
    // at exactly the min scale the row still fits
    expect(stripFit(132, 8, 2, [100, 100])).toEqual({ stacked: false, scale: 0.6, cell: 60 });
    expect(stripFit(130, 8, 2, [100, 100])).toEqual({ stacked: true, scale: 1, cell: 128 });
  });

  it('keeps a single cell strip unstacked at any width', () => {
    const stripFit = lift('stripFit', 'const STRIP_MIN_SCALE = [\\s\\S]*?');
    expect(stripFit(50, 8, 2, [200]).stacked).toBe(false);
  });

  it('answers with the option letter and reads an empty changes field as none', () => {
    const answerText = lift('answerText');
    expect(answerText('notes', { value: 'A', say: 'Split the list' }, [], '  ')).toBe(
      'For notes I choose option A, "Split the list".\n\nChanges: none',
    );
    expect(answerText('notes', { value: 'keep', say: 'Keep the list as it is' }, [{ n: 1, say: 'Where do the notes live?' }], 'Rename the tab')).toBe(
      'For notes I answer: Keep the list as it is.\n\nMy answers to the open questions:\n1. Where do the notes live?\n\nChanges: Rename the tab',
    );
  });

  it('answers in the page\'s words and leaves a placeholder it does not know as written', () => {
    const answerText = lift('answerText');
    const words = { phraseChoose: 'Pour {subject} je choisis {letter} ({name}) {unknown}.', phraseChanges: 'Modifications : {changes}', phraseNone: 'aucune' };
    expect(answerText('notes', { value: 'B', say: 'Une liste' }, [], '', words)).toBe(
      'Pour notes je choisis B (Une liste) {unknown}.\n\nModifications : aucune',
    );
  });
});

describe('the look file loader of checkTarget', () => {
  const page = fillSkeleton('.d-app { --d-line: #0a0a0a; }');
  const LOOK = JSON.stringify({
    look: { line: '#123456', bg: '#010101', text: '#fefefe' },
    variants: { window: 'd-app', nav: 'd-side', phone: 'd-top--rows', brand: 'd-brand' },
    brandDefs: null,
    brandMark: null,
  });
  let root;
  const made = [];
  const make = (files, { link = null } = {}) => {
    const dir = path.join(tmp, `dcp-look-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(path.join(dir, 'notes/r1'), { recursive: true });
    writeFileSync(path.join(dir, 'notes/r1/proposal.html'), page);
    writeFileSync(path.join(dir, 'notes/r1/CHOICE.md'), '');
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, 'notes/r1', name), text);
    if (link) symlinkSync(link.target, path.join(dir, 'notes/r1', link.name));
    return path.join(dir, 'notes/r1');
  };

  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });

  it('uses a look.json when only it lies beside the page', () => {
    const findings = check.checkTarget(make({ 'look.json': LOOK }));
    expect(findings.join('\n')).toContain('--d-line is "#0a0a0a" but the look file gives #123456');
  });

  it('reads no survey.json: a folder holding only it is a folder with no look file', () => {
    const findings = check.checkTarget(make({ 'survey.json': LOOK })).join('\n');
    expect(findings).not.toContain('#123456');
    expect(findings).toContain('look.json');
  });

  it('reads no look file from outside the revision folder', () => {
    const dir = make({});
    writeFileSync(path.join(path.dirname(dir), 'look.json'), LOOK);
    const findings = check.checkTarget(dir);
    expect(findings.join('\n')).not.toContain('#123456');
  });

  it('errors on a broken look.json', () => {
    const findings = check.checkTarget(make({ 'look.json': '{not json' }));
    expect(findings.join('\n')).toContain('look.json: [record] not valid JSON');
  });

  it('refuses a look.json that is a symbolic link, without reading through it', () => {
    const outside = path.join(tmp, `dcp-look-src-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(outside, LOOK);
    const dir = make({}, { link: { name: 'look.json', target: outside } });
    const text = check.checkTarget(dir).join('\n');
    expect(text).toContain('look.json: [record] a symbolic link');
    expect(text).not.toContain('#123456');
    rmSync(outside);
  });

  it('--frame-look reads no survey.json', () => {
    const dir = make({ 'survey.json': LOOK });
    const lines = [];
    expect(check.main(['--frame-look', dir], { log: (s) => lines.push(s), error: (s) => lines.push(s) })).toBe(2);
    expect(lines).toEqual(['--frame-look: look.json is missing']);
  });

  it('refuses a look.json over its byte cap', () => {
    const big = JSON.stringify({ look: { bg: 'x'.repeat(3 * 1024 * 1024) } });
    const findings = check.checkTarget(make({ 'look.json': big }));
    expect(findings.join('\n')).toContain('bytes, over the 2097152 byte cap');
  });
});

describe('the brand definition and the page link checks', () => {
  const example = readText(path.join(skill, 'assets/proposals/docs-redesign/r1/proposal.html'));
  const made = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });

  it('counts the <use> elements of the whole brand definition svg, a nested group included', () => {
    // The definition is checked over svg.brand-defs, not over the symbol's parent: with the
    // symbol nested in a <g>, a sibling group full of <use> elements used to escape the cap.
    const nested = '<svg class="brand-defs" aria-hidden="true"><g><symbol id="brand-mark" viewBox="0 0 32 32" fill="currentColor"><path d="M4 4h24v24H4z" opacity="0.3"/><path d="M10 10h12v12H10z"/></symbol></g>'
      + `<g>${'<use href="#brand-mark"/>'.repeat(40)}</g></svg>`;
    const page = example.replace(/<svg class="brand-defs"[\s\S]*?<\/symbol><\/svg>/, nested);
    expect(page, 'the brand definition was replaced').not.toBe(example);
    const findings = check.checkPage(page, { survey: null }).findings.filter((f) => f.includes('brand-defs'));
    expect(findings.some((f) => f.includes('holds 40 <use> elements, more than the 16 allowed')), `no use-cap finding among: ${findings.join(' | ')}`).toBe(true);
  });

  it('refuses a nested chain of symbols and uses in an svg outside the brand definition', () => {
    // Ten uses per level across three levels already draw a thousand shapes; the cap of the brand
    // definition does not reach an svg in main, so a use there may only refer to #brand-mark.
    const level = (i) => `<symbol id="s${i}">${`<use href="#s${i - 1}"/>`.repeat(10)}</symbol>`;
    const chain = `<svg aria-hidden="true"><symbol id="s0"><path d="M0 0h1v1H0z"/></symbol>${[1, 2, 3].map(level).join('')}<use href="#s3"/></svg>`;
    const page = example.replace('<main>', `<main>${chain}`);
    expect(page, 'the chain was not inserted').not.toBe(example);
    const findings = check.checkPage(page, { survey: null }).findings;
    expect(findings).toContain('[mark] a <use> refers to "#s3"; a use on the page refers only to the logo defined once (href="#brand-mark")');
  });

  it('lets the logo definition use its own parts, and refuses a use there of a symbol outside it', () => {
    // A real logo may draw a part twice with an internal <use>; every link of such a chain lies in
    // the definition, under its cap of 16 uses. A use there of a symbol outside it escapes the cap.
    const own = '<svg class="brand-defs" aria-hidden="true"><symbol id="brand-mark" viewBox="0 0 32 32" fill="currentColor"><circle id="dot" cx="8" cy="8" r="4"/><use href="#dot" x="16"/></symbol></svg>';
    const ownPage = example.replace(/<svg class="brand-defs"[\s\S]*?<\/symbol><\/svg>/, own);
    expect(ownPage, 'the brand definition was replaced').not.toBe(example);
    const ownFindings = check.checkPage(ownPage, { survey: null }).findings.filter((f) => f.includes('<use>'));
    expect(ownFindings).toEqual([]);
    const away = '<svg class="brand-defs" aria-hidden="true"><symbol id="brand-mark" viewBox="0 0 32 32" fill="currentColor"><use href="#far"/></symbol></svg>';
    const awayPage = example.replace(/<svg class="brand-defs"[\s\S]*?<\/symbol><\/svg>/, away)
      .replace('<main>', '<main><svg aria-hidden="true"><symbol id="far"><path d="M0 0h1v1H0z"/></symbol></svg>');
    expect(awayPage, 'the outside symbol was not inserted').toContain('id="far"');
    expect(check.checkPage(awayPage, { survey: null }).findings).toContain('[mark] a <use> in the logo definition (svg.brand-defs) refers to "#far"; a use there refers only to an id defined in that same definition');
  });

  it('refuses a proposal.html that is a symbolic link when the revision folder is checked', () => {
    const dir = path.join(tmp, `dcp-page-link-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(path.join(dir, 'notes/r1'), { recursive: true });
    writeFileSync(path.join(dir, 'real-page.html'), example);
    writeFileSync(path.join(dir, 'notes/r1/CHOICE.md'), '');
    symlinkSync(path.join(dir, 'real-page.html'), path.join(dir, 'notes/r1/proposal.html'));
    const findings = check.checkTarget(path.join(dir, 'notes/r1'));
    expect(findings.join('\n')).toContain('proposal.html: [record] a symbolic link');
  });

  it('prints a control character of a record escaped, never raw to the terminal', () => {
    const src = path.join(skill, 'assets/proposals/docs-redesign/r1');
    const dir = path.join(tmp, `dcp-ctl-${Math.random().toString(36).slice(2)}`, 'docs-redesign/r1');
    made.push(path.dirname(path.dirname(dir)));
    mkdirSync(dir, { recursive: true });
    for (const name of ['proposal.html', 'look.json']) writeFileSync(path.join(dir, name), readText(path.join(src, name)));
    const choice = readText(path.join(src, 'CHOICE.md'));
    const crafted = choice.replace('- Status: awaiting selection', '- Status: \u001b]8;;x\u0007red\u001b[0m');
    expect(crafted, 'the Status line was not replaced').not.toBe(choice);
    writeFileSync(path.join(dir, 'CHOICE.md'), crafted);
    const lines = [];
    check.main([dir], { log: (s) => lines.push(s), error: (s) => lines.push(s) });
    const out = lines.join('\n');
    expect(out).toContain('unknown Status "\\u001b]8;;x\\u0007red\\u001b[0m"');
    expect(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(out), 'a raw control character reached the output').toBe(false);
  });

  it('prints a bidi control of a record escaped, never raw to the terminal', () => {
    const src = path.join(skill, 'assets/proposals/docs-redesign/r1');
    const dir = path.join(tmp, `dcp-bidi-${Math.random().toString(36).slice(2)}`, 'docs-redesign/r1');
    made.push(path.dirname(path.dirname(dir)));
    mkdirSync(dir, { recursive: true });
    for (const name of ['proposal.html', 'look.json']) writeFileSync(path.join(dir, name), readText(path.join(src, name)));
    const choice = readText(path.join(src, 'CHOICE.md'));
    const crafted = choice.replace('- Status: awaiting selection', '- Status: done\u061c\u202egnp.exe');
    expect(crafted, 'the Status line was not replaced').not.toBe(choice);
    writeFileSync(path.join(dir, 'CHOICE.md'), crafted);
    const lines = [];
    check.main([dir], { log: (s) => lines.push(s), error: (s) => lines.push(s) });
    const out = lines.join('\n');
    expect(out).toContain('unknown Status "done\\u061c\\u202egnp.exe"');
    expect(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(out), 'a raw bidi control reached the output').toBe(false);
  });
});

describe('the scripts and the Content-Security-Policy of the skeleton', () => {
  // A browser honours the policy, so the skeleton's CSP must carry the sha256 of each inline
  // script's exact text: one changed byte in a script makes the browser refuse to run it. The
  // checker holds every page to the skeleton's scripts and CSP byte for byte, so the skeleton is
  // the one page checked here.
  const scriptIds = ['frame-js', 'answer-js'];
  const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('base64');
  const scriptHashes = (pageText) => scriptIds.map((id) => {
    const m = pageText.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`));
    return m ? sha256(m[1]) : null;
  });
  const cspHashes = (pageText) => {
    const csp = pageText.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? '';
    return [...csp.match(/script-src ([^;]*)/)?.[1].matchAll(/'sha256-([A-Za-z0-9+/=]+)'/g) ?? []].map((m) => m[1]);
  };

  /** What keeps a browser from running a script of the page: a script missing or not allowed by the CSP. */
  const cspProblems = (pageText) => {
    const allowed = cspHashes(pageText);
    if (!allowed.length) return ['the CSP carries no script hashes'];
    // A browser reads script-src-elem in place of script-src for script elements, so the hashes above would not apply.
    if (/(?:^|;)\s*script-src-elem\b/.test(pageText.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? '')) return ['the CSP sets script-src-elem, which a browser reads instead of the script-src hashes'];
    return scriptHashes(pageText).flatMap((hash, i) => (hash === null ? [`${scriptIds[i]} is missing`] : allowed.includes(hash) ? [] : [`${scriptIds[i]} is not allowed by the CSP`]));
  };

  it('allows both inline scripts of the skeleton by the hashes in its CSP', () => {
    expect(cspProblems(skeleton)).toEqual([]);
  });

  it('stops allowing a script after one byte of it changes in a copy', () => {
    // The same check over a copy with one byte of the frame script changed must fail, so the
    // test above cannot pass on both the real skeleton and a broken one.
    const broken = skeleton.replace('(() => {\n  const PIN = 20;', '(() => {\n  const PIN = 21;');
    expect(broken, 'the byte change did not apply').not.toBe(skeleton);
    expect(cspProblems(broken)).toEqual(['frame-js is not allowed by the CSP']);
  });

  it('sets no script-src-elem, which would replace the script hashes for the inline scripts', () => {
    expect(skeleton).not.toMatch(/script-src-elem/);
    const overridden = skeleton.replace("script-src 'sha256-", "script-src-elem 'none'; script-src 'sha256-");
    expect(overridden, 'the directive was not added').not.toBe(skeleton);
    expect(cspProblems(overridden)).toEqual(['the CSP sets script-src-elem, which a browser reads instead of the script-src hashes']);
  });
});

describe('the restored page styles', () => {
  const page = readText(path.join(skill, 'templates/proposal.html'));
  // The frame and draw style blocks and draw.css were copied from the frontx-design-proposal
  // bundle's templates/proposal.html and templates/draw/draw.css at commit a7f02664, with the
  // product mark's two .topbar-logo rules removed from the skeleton and from every example,
  // and the title divider (the .topbar-title left padding and border) gone with the mark,
  // and `overflow-wrap: anywhere` added to the answer preview (.ans-out pre), so a long
  // unbroken answer wraps inside its box instead of widening the page past a phone screen.
  // Nothing reads the bundle any more: the bytes this skill ships are pinned here by sha256
  // instead. Comments are stripped before hashing, as the comparison they replaced did; the
  // frame pin covers every colour value of the page frame. The pins moved when the frame's
  // own light palette and the drawing kit's fixed defaults were replaced by system colour
  // fallbacks; the palette test below parses the declarations themselves, so a changed hash
  // alone does not carry the "no colour of its own" rule. They moved again when the status
  // colours and the drawing kit's dependents were set to derive from the base pair, and the
  // kept line, the note halo and the decision rim took their fixed color-mix and --bg forms.
  // They moved once more when the note halo came out altogether (the note keeps its own
  // outline ring, the pin and the leader line keep their --bg box-shadows), and
  // --d-nav-active and --d-nav-active-text began to derive from the accent pair, and
  // --raise and --raise-2 took their derived color-mix defaults and the picked card its
  // 2px inset accent ring. The surfaces keep those derived defaults: the block paints a
  // contrast-fallen-back surfaces group with the background, so no default re-derives the
  // failing mix and the derived defaults never have to repaint it.
  const sha256 = (text) => createHash('sha256').update(text).digest('hex');
  const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const styleBlocks = (pageText) => [...pageText.matchAll(/<style id="([\w-]+)">\n([\s\S]*?)\n<\/style>/g)]
    // The app-look block of the skeleton is the {{APP_LOOK}} placeholder, an allowed text line, not CSS.
    .filter(([_, id, css]) => !css.includes('{{'))
    .map(([_, id, css]) => [id, withoutComments(css)]);
  const blockCss = (pageText, id, label) => {
    const css = styleBlocks(pageText).find(([blockId]) => blockId === id)?.[1];
    expect(css, `${label}: no <style id="${id}"> block found`).toBeTruthy();
    return css;
  };
  // The pin moved when the surfaces fallback gained its separating edge: the frame block draws a 1px edge
  // in var(--surface-edge, transparent) on the step cells, the change marks, the thumbnails and the strip
  // cells and outlines the picked card with it (b09052ee..., from 481ee883...). It moved again when the frame took the
  // FrontX skill's text: the .mini comment and the declaration order of .paths-tbl td.step (4c4dcc04..., from b09052ee...).
  // It moved again when the line defaults changed: --line the 45% mix of the text into the background, --line-strong
  // the 70% one (1abc5ef4..., from 4c4dcc04...). It moved again when the top bar's height became --bar-h, which the bar,
  // the sticky cue and the jump offsets read, summed on a phone from the parts the bar's rules read (ab569970..., from 1abc5ef4...).
  // It moved again when the room between the bar and a jumped-to target became --jump-gap, which every jump offset and
  // the page script's position cue read (74d83af0..., from ab569970...).
  const FRAME_PIN = '74d83af08143970fc06a692f95cb5c26814b2eeb714e580e025973a8c21970c6';
  // The draw pin moved when --d-surface took var(--d-bg) as its default (62c508c1..., from 67ff31bb...). It moved
  // again when the base pair came whole from the look or whole from the defaults (dfbf07a5..., from 62c508c1...).
  const DRAW_CSS_PIN = 'dfbf07a5efbc829d96c9808ce267799d60fe2bb597fc53d0b15af7cf9af81842';

  it('keeps the skeleton\'s frame and draw style blocks and draw.css at their pinned rules (comments aside)', () => {
    // Fail loudly if the regex or the '{{' filter above matched nothing or the wrong blocks,
    // so the pins below cannot pass vacuously.
    expect(styleBlocks(page).map(([id]) => id)).toEqual(['frame', 'draw']);
    expect(sha256(blockCss(page, 'frame', 'the skeleton')), 'the skeleton\'s frame block').toBe(FRAME_PIN);
    expect(sha256(blockCss(page, 'draw', 'the skeleton')), 'the skeleton\'s draw block').toBe(DRAW_CSS_PIN);
    expect(sha256(withoutComments(readText(path.join(skill, 'templates/draw/draw.css'))).trimEnd()), 'templates/draw/draw.css').toBe(DRAW_CSS_PIN);
  });

  // The frame and the drawing kit carry no colour of their own: every colour-bearing
  // declaration resolves to a frame or --d-* variable, a system colour, currentColor,
  // transparent, or one of the fixed color-mix(in srgb, var(--text) N%, ...) recipes (the
  // window shadow and the dialog backdrop mix with transparent; the kept line and the
  // drawing kit's quiet fill and line mix one variable into another). Stripping those
  // allowed forms from every declaration must leave nothing that names a colour: no hex,
  // no rgb(), hsl() or other colour function, no named colour. GrayText is held to disabled
  // controls only; the frame has none, so it must not appear there at all.
  const SYSTEM_COLOURS = ['Canvas', 'CanvasText', 'Highlight', 'HighlightText', 'ButtonFace', 'ButtonText', 'LinkText'];
  const NAMED_COLOURS = ['aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque', 'black', 'blanchedalmond', 'blue', 'blueviolet', 'brown', 'burlywood', 'cadetblue', 'chartreuse', 'chocolate', 'coral', 'cornflowerblue', 'cornsilk', 'crimson', 'cyan', 'darkblue', 'darkcyan', 'darkgoldenrod', 'darkgray', 'darkgreen', 'darkgrey', 'darkkhaki', 'darkmagenta', 'darkolivegreen', 'darkorange', 'darkorchid', 'darkred', 'darksalmon', 'darkseagreen', 'darkslateblue', 'darkslategray', 'darkslategrey', 'darkturquoise', 'darkviolet', 'deeppink', 'deepskyblue', 'dimgray', 'dimgrey', 'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen', 'fuchsia', 'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow', 'grey', 'honeydew', 'hotpink', 'indianred', 'indigo', 'ivory', 'khaki', 'lavender', 'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue', 'lightcoral', 'lightcyan', 'lightgoldenrodyellow', 'lightgray', 'lightgreen', 'lightgrey', 'lightpink', 'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey', 'lightsteelblue', 'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon', 'mediumaquamarine', 'mediumblue', 'mediumorchid', 'mediumpurple', 'mediumseagreen', 'mediumslateblue', 'mediumspringgreen', 'mediumturquoise', 'mediumvioletred', 'midnightblue', 'mintcream', 'mistyrose', 'moccasin', 'navajowhite', 'navy', 'oldlace', 'olive', 'olivedrab', 'orange', 'orangered', 'orchid', 'palegoldenrod', 'palegreen', 'paleturquoise', 'palevioletred', 'papayawhip', 'peachpuff', 'peru', 'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple', 'red', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell', 'sienna', 'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen', 'steelblue', 'tan', 'teal', 'thistle', 'tomato', 'turquoise', 'violet', 'wheat', 'white', 'whitesmoke', 'yellow', 'yellowgreen'];
  const stripAllowed = (value) => value
    .replace(/color-mix\(\s*in\s+srgb\s*,\s*var\(--[\w-]+\)\s+[\d.]+%\s*,\s*(?:transparent|var\(--[\w-]+\))\s*\)/gi, ' ')
    // A var() fallback is scanned: var(--bg, #ffffff) paints a colour literal when --bg is not set, so the
    // fallback text stays in the value (only the var() wrapper itself is taken off).
    .replace(/var\(--[\w-]+(?:\s*,\s*)?/g, ' ')
    .replace(new RegExp(`\\b(?:${SYSTEM_COLOURS.join('|')})\\b`, 'gi'), ' ')
    .replace(/\b(?:currentcolor|transparent)\b/gi, ' ');
  const colourBearer = (prop) => prop.startsWith('--')
    || ['color', 'box-shadow', 'text-shadow', 'fill', 'stroke', 'text-decoration', 'filter', 'column-rule', 'mask'].includes(prop)
    || prop.endsWith('-color')
    || ['background', 'border', 'outline', 'mask'].some((p) => prop.startsWith(p));
  const colourLiterals = (css, label) => {
    const bad = [];
    // One rule at a time, so a finding names its selector and GrayText can be held to
    // a disabled control's rules; rules inside at-rules match on their own selectors.
    for (const rule of css.match(/[^{}]+\{[^{}]*\}/g) ?? []) {
      const selector = rule.slice(0, rule.indexOf('{')).trim().replace(/\s+/g, ' ');
      for (const decl of rule.slice(rule.indexOf('{') + 1, rule.lastIndexOf('}')).split(';')) {
        const m = decl.trim().match(/^([-\w]+)\s*:\s*([\s\S]*)$/);
        if (!m || !colourBearer(m[1])) continue;
        const [, prop, value] = m;
        const rest = stripAllowed(value);
        if (/\bGrayText\b/i.test(rest) && !/disabled/i.test(selector)) {
          bad.push(`${label}: GrayText outside a disabled control in "${prop}: ${value.trim()}" (${selector})`);
        }
        const found = [
          ...(rest.match(/#[0-9a-f]{3,8}\b/gi) ?? []),
          ...(rest.match(/\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|device-cmyk)\s*\(/gi) ?? []),
          ...(rest.match(new RegExp(`\\b(?:${NAMED_COLOURS.join('|')})\\b`, 'gi')) ?? []),
        ];
        for (const literal of [...new Set(found)]) {
          bad.push(`${label}: colour literal ${literal} in "${prop}: ${value.trim()}" (${selector})`);
        }
      }
    }
    return bad;
  };

  it('reads the top bar\'s height from --bar-h wherever a jump offset or the sticky cue depends on it', () => {
    // A jumped-to target lands under the sticky bar when its offset is a number of its own: on a phone the bar wraps
    // to two rows and grows past any fixed offset. The bar is drawn at --bar-h, and on a phone --bar-h is the sum of
    // the variables the bar's own padding, gaps and line heights read, so a change to one of them moves the offsets too.
    const css = blockCss(page, 'frame', 'the skeleton').replace(/\s+/g, ' ');
    expect(css).toContain('.topbar { position: sticky; top: 0; z-index: 10; background: var(--bg); border-bottom: 1px solid var(--line); }');
    expect(css).toMatch(/\.topbar-in \{[^}]*min-height: calc\(var\(--bar-h\) - 1px\);/);
    expect(css).toMatch(/\.cue \{ position: sticky; top: var\(--bar-h\);/);
    // One jump offset, the bar's height plus --jump-gap; the gap is 15px, and 75px under a sticky cue, which sits in it.
    const offsets = [...css.matchAll(/scroll-margin-top: ([^;}]+)/g)].map((m) => m[1].trim());
    expect(offsets).toEqual(['calc(var(--bar-h) + var(--jump-gap))']);
    expect(css).toMatch(/:root \{ --bar-h: 57px;[^}]* --jump-gap: 15px; \}/);
    expect(css).toContain('main:has(> .cue) { --jump-gap: 75px; }');
    expect(css).toContain('main:has(> .cue) { --jump-gap: 15px; } }');
    // The position cue marks the section a jump lands on: its edge is the bar's real bottom plus the same --jump-gap,
    // not a number of its own (a fixed 72 + 24 left the previous section marked after a jump on a phone).
    const script = /<script id="frame-js">([\s\S]*?)<\/script>/.exec(page)[1];
    expect(script).toContain("const edge = (bar ? bar.getBoundingClientRect().bottom : 0) + (parseFloat(getComputedStyle(cue).getPropertyValue('--jump-gap')) || 0) + 1;");
    expect(script).toContain("const bar = document.querySelector('.topbar');");
    const phone = css.match(/@media \(max-width: 760px\) \{ :root \{ ([^}]*)\} (\.topbar-in \{[^}]*\}) (\.topbar-meta \{[^}]*\}) (\.topbar-meta > span \{[^}]*\}) \}/);
    expect(phone, 'the phone rules of the top bar').toBeTruthy();
    expect(phone[1]).toContain('--bar-h: calc(2 * var(--bar-pad) + var(--bar-row) + var(--bar-row-gap) + 2 * var(--bar-line) + var(--bar-gap) + 1px);');
    expect(phone[2]).toContain('padding: var(--bar-pad) 14px; gap: var(--bar-row-gap) 12px;');
    expect(phone[3]).toContain('line-height: var(--bar-line);');
    expect(phone[4]).toContain('white-space: nowrap;');
    expect(css).toMatch(/\.topbar-title \{[^}]*line-height: var\(--bar-row\);/);
    expect(css).toMatch(/\.topbar-meta \{[^}]*gap: var\(--bar-gap\);/);
  });

  it('carries no colour literal in the frame rules or the drawing kit defaults', () => {
    expect([
      ...colourLiterals(blockCss(page, 'frame', 'the skeleton frame block'), 'the skeleton frame block'),
      ...colourLiterals(blockCss(page, 'draw', 'the skeleton draw block'), 'the skeleton draw block'),
      ...colourLiterals(withoutComments(readText(path.join(skill, 'templates/draw/draw.css'))), 'templates/draw/draw.css'),
    ]).toEqual([]);
  });

  it('derives the status colours and the kept line from the base pair, in the frame block', () => {
    // On the defaults the frame renders as one scheme: a status colour is the text colour on the page
    // background, and the kept line sits between them. A system colour here (CanvasText on Canvas) would
    // read one way on the page and another in the system's dark mode, and a partial look would mix the
    // app's colours with the system's.
    const root = blockCss(page, 'frame', 'the skeleton frame block').match(/:root \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const variable = (name) => {
      const m = new RegExp(`(?:^|;)\\s*\\${name}: ([^;]+);`).exec(root);
      expect(m, `${name} in the frame block`).not.toBeNull();
      return m[1].trim();
    };
    for (const status of ['--ok', '--warn', '--info', '--danger']) expect(variable(status), status).toBe('var(--text)');
    for (const soft of ['--ok-soft', '--warn-soft', '--info-soft', '--danger-soft']) expect(variable(soft), soft).toBe('var(--bg)');
    // With no look the strong line has more contrast against the background than the line: measured in Chromium
    // on Canvas and CanvasText, --line 3.35:1 and --line-strong 8.52:1 in the light scheme, 4.53:1 and 9.43:1 in the dark.
    expect(variable('--line')).toBe('color-mix(in srgb, var(--text) 45%, var(--bg))');
    expect(variable('--line-strong')).toBe('color-mix(in srgb, var(--text) 70%, var(--bg))');
  });

  it('takes the drawing\'s base pair whole from the look or whole from the defaults, in draw.css', () => {
    // An app-look that set one half of the base pair alone painted it beside the other half's system colour
    // (a black background with CanvasText, 1:1). Each gate reads both halves, so it is valid only when the look
    // sets both; the system colours sit only in the var() fallbacks, and the inputs carry no default.
    const css = withoutComments(readText(path.join(skill, 'templates/draw/draw.css')));
    const root = css.match(/\.d-app \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const variable = (name) => {
      const m = new RegExp(`(?:^|;)\\s*\\${name}: ([^;]+);`).exec(root);
      expect(m, `${name} in draw.css`).not.toBeNull();
      return m[1].trim();
    };
    expect(variable('--d-pair-bg')).toBe('color-mix(in srgb, var(--d-bg) 100%, var(--d-text))');
    expect(variable('--d-pair-text')).toBe('color-mix(in srgb, var(--d-text) 100%, var(--d-bg))');
    expect(variable('--d-base-bg')).toBe('var(--d-pair-bg, Canvas)');
    expect(variable('--d-base-text')).toBe('var(--d-pair-text, CanvasText)');
    // An explicit surface counts only when the pair is the look's (the gate reads the resolved text's gate),
    // else it follows the resolved background.
    expect(variable('--d-pair-surface')).toBe('color-mix(in srgb, var(--d-surface) 100%, var(--d-pair-text))');
    expect(variable('--d-base-surface')).toBe('var(--d-pair-surface, var(--d-base-bg))');
    expect(css, 'a default on an input of the base pair').not.toMatch(/--d-(?:bg|text|surface):/);
    expect([...css.matchAll(/\bCanvas(?:Text)?\b/g)].length, 'Canvas or CanvasText outside the two fallbacks').toBe(2);
    // Every other reader takes the resolved pair: the inputs appear only inside the three gates.
    const inputs = [...css.matchAll(/var\(--d-(?:bg|text|surface)\)/g)].length;
    expect(inputs).toBe(5);
  });

  it('derives the drawing kit dependents from the kit base pair, in draw.css', () => {
    // --d-line is a fill too (the off switch, the loading line): raw CanvasText drew them solid black,
    // stronger than the states beside them. A dependent of the base pair, never a system colour of its own.
    const css = withoutComments(readText(path.join(skill, 'templates/draw/draw.css')));
    const root = css.match(/\.d-app \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const variable = (name) => {
      const m = new RegExp(`(?:^|;)\\s*\\${name}: ([^;]+);`).exec(root);
      expect(m, `${name} in draw.css`).not.toBeNull();
      return m[1].trim();
    };
    // The card surface follows the kit background, so a dark look that gives only the base pair never draws white
    // cards on a light system. The dependents read the resolved pair (--d-base-*), which comes whole from the look
    // or whole from the defaults.
    expect(variable('--d-base-surface')).toBe('var(--d-pair-surface, var(--d-base-bg))');
    expect(variable('--d-muted')).toBe('var(--d-base-text)');
    expect(variable('--d-subtle')).toBe('color-mix(in srgb, var(--d-base-text) 8%, var(--d-base-surface))');
    expect(variable('--d-line')).toBe('color-mix(in srgb, var(--d-base-text) 20%, var(--d-base-surface))');
    for (const status of ['--d-ok', '--d-warn', '--d-danger', '--d-info']) expect(variable(status), status).toBe('var(--d-base-text)');
    for (const soft of ['--d-ok-soft', '--d-warn-soft', '--d-danger-soft', '--d-info-soft']) expect(variable(soft), soft).toBe('var(--d-base-bg)');
    for (const [name, want] of [['--d-nav-bg', 'var(--d-base-bg)'], ['--d-nav-text', 'var(--d-base-text)'], ['--d-toplink', 'var(--d-base-text)'], ['--d-toplink-active', 'var(--d-base-text)'], ['--d-tab-active', 'var(--d-base-text)'],
      // The active nav mark follows the accent pair, never a system colour of its own: a look that sets
      // only the accent must not find its active link mixed with the browser's Highlight.
      ['--d-nav-active', 'var(--d-accent)'], ['--d-nav-active-text', 'var(--d-accent-text)']]) {
      expect(variable(name), name).toBe(want);
    }
    // The active top-nav link keeps a cue beyond colour: with no look its background and colour equal the
    // idle link's, and the weight is what still marks it.
    const active = /\.d-top \.d-navlink--active \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(active).toMatch(/font-weight: 600/);
    // The note keeps its own outline ring with no halo around it, and the decision hexagon a rim
    // in --line-strong: each read where the note colour or --raise-2 fills the surface behind it.
    // The pin and the leader line keep their --bg box-shadows, the only set-off the note
    // furniture still draws.
    const frame = blockCss(page, 'frame', 'the skeleton frame block');
    expect(frame).toMatch(/\[data-note\] \{ outline: 1px dashed var\(--note\); outline-offset: 2px; \}/);
    expect(frame).toMatch(/\[data-note\]\.is-hot \{ outline: 2px solid var\(--note\); \}/);
    expect(frame).toMatch(/\.pin \{[^}]*box-shadow: 0 0 0 2px var\(--bg\);/);
    expect(frame).toMatch(/\.lead \{[^}]*box-shadow: 0 0 0 1px var\(--bg\);/);
    expect(frame).toMatch(/\.flow-decision::before \{ inset: 0; background: var\(--line-strong\); \}/);
    expect(frame).toMatch(/\.flow-decision::after \{ inset: 1px; background: var\(--raise-2\); \}/);
  });

  it('defaults the surfaces to the derived base step and cues the picked card beyond its fill, in the frame block', () => {
    // The surfaces derive from the base pair (4% and 8% of the text mixed into the background), so they
    // stay distinct from the background on a page with no look or a complete look and the path steps,
    // changed marks and thumbnails painted on them stay visible. A group the look record's contrast
    // leaves out is painted by the frame-look block itself, with the background the passed base pair
    // wrote, so no default ever re-derives the failing mix either.
    // The picked card keeps a cue that does not lean on its fill, which vanishes where --raise-2 equals
    // --bg: its accent border and a 2px inset accent ring.
    const frame = blockCss(page, 'frame', 'the skeleton frame block');
    const root = frame.match(/:root \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const variable = (name) => {
      const m = new RegExp(`(?:^|;)\\s*\\${name}: ([^;]+);`).exec(root);
      expect(m, `${name} in the frame block`).not.toBeNull();
      return m[1].trim();
    };
    expect(variable('--raise')).toBe('color-mix(in srgb, var(--text) 4%, var(--bg))');
    expect(variable('--raise-2')).toBe('color-mix(in srgb, var(--text) 8%, var(--bg))');
    const picked = /\.pick:has\(input:checked\) \{([^}]*)\}/.exec(frame)?.[1] ?? '';
    expect(picked, 'the picked card').toContain('border-color: var(--accent)');
    expect(picked, 'the picked card').toContain('box-shadow: inset 0 0 0 2px var(--accent)');
  });

  it('paints every status foreground its text carries on the soft fill its pair is scored on', () => {
    // The mark for a new data request and the removed-row heading read their status colour with no soft fill
    // behind them, on whatever background the parent paints - a background no pair of the group table scores.
    // Each carries the scored soft fill, so what the page paints is what the look's contrast checked.
    const frame = blockCss(page, 'frame', 'the skeleton frame block');
    expect(frame).toMatch(/\.mark--new \{ background: var\(--warn-soft\); box-shadow: inset 0 0 0 1px var\(--warn\); color: var\(--warn\); \}/);
    expect(frame).toMatch(/\.mapping tr\[data-change="removed"\] > th \{ background: var\(--danger-soft\); color: var\(--danger\);/);
  });

  it('scans a var() fallback and the filter, column-rule and mask values for colour literals', () => {
    // A var() fallback paints its literal when the variable is not set, so the fallback text stays in the
    // scan; filter, column-rule and mask carry colours the way box-shadow does.
    expect(colourLiterals('.x { color: var(--bg, #ffffff); filter: drop-shadow(0 0 2px red); }', 'test')).toEqual([
      'test: colour literal #ffffff in "color: var(--bg, #ffffff)" (.x)',
      'test: colour literal red in "filter: drop-shadow(0 0 2px red)" (.x)',
    ]);
    expect(colourLiterals('.x { column-rule: 1px solid var(--line, blue); mask: var(--m); }', 'test')).toEqual([
      'test: colour literal blue in "column-rule: 1px solid var(--line, blue)" (.x)',
    ]);
  });

  it('keeps the drawing kit\'s box-shadow marks on a noted element, and draws no halo around it', () => {
    // The halo began as a box-shadow of the noted element itself at a specificity of 0,2,0, so a
    // noted selected or new element lost its mark to it, moved on to a band the page script drew
    // in the pins layer, and then came out altogether: the note keeps its own outline ring, and
    // the element's box-shadow stays the drawing kit's. Read from the computed rule set of the
    // skeleton's own blocks, as the tests around here do.
    const frame = blockCss(page, 'frame', 'the skeleton frame block');
    const draw = blockCss(page, 'draw', 'the skeleton draw block');
    const rule = (css, selector) => new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1]?.trim() ?? '';
    for (const [selector, mark] of [
      ['.d-card--selected, .d-stat--selected', 'box-shadow: inset 0 0 0 1px var(--d-accent)'],
      ['.d-navlink--new', 'box-shadow: inset 0 0 0 1.5px var(--d-nav-active)'],
      ['.d-stats--plain .d-stat--selected', 'box-shadow: inset 0 -2px 0 var(--d-accent)'],
    ]) {
      expect(rule(draw, selector), `${selector} keeps its mark`).toContain(mark);
    }
    // No rule that selects a noted element declares a box-shadow, so no halo can take the mark's place;
    // the resets of the mini and the strip touch the outline the note marks draw, nothing else.
    for (const m of frame.matchAll(/(?:^|\n)([^\n{}]*data-note[^\n{}]*) \{([^}]*)\}/g)) {
      expect(m[2], m[1]).not.toMatch(/box-shadow/);
    }
    expect(rule(frame, '.mini [data-note]')).toBe('outline: none;');
    expect(rule(frame, '.strip-clip [data-note]')).toBe('outline: none;');
    // No halo rule and no halo drawing remain in the frame block or the page script.
    expect(frame).not.toMatch(/\.halo/);
    const js = page.match(/<script id="frame-js">([\s\S]*?)<\/script>/)?.[1] ?? '';
    // The negative read below must run over real script text: if the extraction above ever
    // misses, `js` falls back to '' and `not.toMatch(/halo/i)` would pass vacuously.
    expect(js, 'the frame-js block of the page was found').toContain('function placePins');
    expect(js, 'the frame-js block holds the hot drawing script').toContain('function hot');
    expect(js).not.toMatch(/halo/i);
  });

  it('wraps a long unbroken answer in the answer preview of the skeleton and every example', () => {
    // Without overflow-wrap a 300-character word or a long link in Changes widens the preview,
    // and the body's hidden horizontal overflow cuts it off on a phone.
    const pages = [['the skeleton', page], ...examples().map((folder) => [path.relative(path.join(skill, 'assets/proposals'), folder), readText(path.join(folder, 'proposal.html'))])];
    expect(pages).toHaveLength(6);
    for (const [label, text] of pages) {
      const rule = blockCss(text, 'frame', label).match(/\.ans-out pre \{([^}]*)\}/)?.[1];
      expect(rule, `${label}: no .ans-out pre rule in the frame block`).toBeTruthy();
      expect(rule, `${label}: .ans-out pre`).toMatch(/(?:^|;)\s*white-space: pre-wrap;/);
      expect(rule, `${label}: .ans-out pre`).toMatch(/(?:^|;)\s*overflow-wrap: anywhere;/);
    }
  });

  it('carries draw.css unchanged in the skeleton', () => {
    const draw = page.match(/<style id="draw">\n([\s\S]*?)\n<\/style>/)?.[1];
    expect(draw).toBe(readText(path.join(skill, 'templates/draw/draw.css')).trimEnd());
  });

  it('keeps each example\'s app-look block, inline styles and SVG paint at their pinned rules (comments aside)', () => {
    // A changed but valid value (say --w: 50% turned into 51%) renders differently and is
    // still a finding-free page for the checker, so each example's values are pinned by the
    // sha256 of the extraction the comparison they replaced used: the app-look block with
    // its comments stripped, every inline style attribute value and every SVG fill or stroke
    // attribute with its name kept (for example `fill=currentColor`), in document order.
    // Three examples draw their brands as initials and carry no fill or stroke since the
    // product mark left the frame: their paint pin is the empty list, so an svg with paint
    // added anywhere in them fails.
    const markup = (pageText) => pageText.replace(/<style id="[\w-]+">[\s\S]*?<\/style>/g, ' ');
    const inlineStyles = (pageText) => [...markup(pageText).matchAll(/\sstyle="([^"]*)"/g)].map((m) => m[1]);
    const paint = (pageText) => [...markup(pageText).matchAll(/\b(fill|stroke)=(["'])([^"']*)\2/g)].map((m) => `${m[1]}=${m[3]}`);
    const appLook = (pageText) => withoutComments(pageText.match(/<style id="app-look">\n([\s\S]*?)\n<\/style>/)?.[1] ?? '');
    const pins = {
      'account-settings/r1': {
        appLook: '895b027f5c9bf738ef76bca4509373435240234a28f363d49a29ad517094fdfd',
        inline: 'd41c2494e1112210be27aa139dd23514bd8ea9315a96f985561843460d0ba4df',
        paint: 'bad616720d3514c2d3d04170196cc700f1a6989474e5f66ab8c06dc2e650ca94',
        paintCount: 1,
      },
      'docs-redesign/r1': {
        appLook: '895b027f5c9bf738ef76bca4509373435240234a28f363d49a29ad517094fdfd',
        inline: '89f09d3af3ff8172ff116a4631ee590eee23d4893179b7e92b4bca2658feaabf',
        paint: 'bad616720d3514c2d3d04170196cc700f1a6989474e5f66ab8c06dc2e650ca94',
        paintCount: 1,
      },
      'invite-teammate/r1': {
        appLook: '559c36f532f07df6dd4cf8d9035217f586818bb604b5efdf88f322b8cc094ebf',
        inline: '0feda2feabd4246d7b28d2b64486b58c1a240266958fd4f0f757164614357716',
        paint: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
        paintCount: 0,
      },
      'team-tasks/r1': {
        appLook: '559c36f532f07df6dd4cf8d9035217f586818bb604b5efdf88f322b8cc094ebf',
        inline: 'e497c5841b5fd780a405c45f4a0056d4f4e8b9e035f811e7a414c23cc07aa6e5',
        paint: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
        paintCount: 0,
      },
      'team-tasks/r2': {
        appLook: '559c36f532f07df6dd4cf8d9035217f586818bb604b5efdf88f322b8cc094ebf',
        inline: 'c9c350bfcffb527c717aa49b5193d235b6bc4e52b5017c7acafcdf07ec40524f',
        paint: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
        paintCount: 0,
      },
    };
    const rel = (folder) => path.relative(path.join(skill, 'assets/proposals'), folder).split(path.sep).join('/');
    const folders = examples();
    expect(folders.map(rel).sort(), 'the example folders').toEqual(Object.keys(pins).sort());
    for (const folder of folders) {
      const label = rel(folder);
      const pin = pins[label];
      expect(pin, `${label}: no pins recorded`).toBeTruthy();
      const mine = readText(path.join(folder, 'proposal.html'));
      const appLookCss = appLook(mine);
      expect(appLookCss.length, `${label}: app-look block found`).toBeGreaterThan(0);
      expect(sha256(JSON.stringify(appLookCss)), `${label}: app-look block`).toBe(pin.appLook);
      const inline = inlineStyles(mine);
      expect(inline.length, `${label}: inline style attributes found`).toBeGreaterThan(0);
      expect(sha256(JSON.stringify(inline)), `${label}: inline style attribute values`).toBe(pin.inline);
      const strokes = paint(mine);
      expect(strokes.length, `${label}: SVG paint attributes found`).toBe(pin.paintCount);
      expect(sha256(JSON.stringify(strokes)), `${label}: SVG fill and stroke attributes`).toBe(pin.paint);
    }
  });

  it('carries no product mark in the skeleton or in any example', () => {
    // The frame's top bar opens with its title: nothing sits in the mark position before it,
    // and no .topbar-logo element survives anywhere. The app's own logo inside a drawing
    // (svg.brand-defs, d-brand) is not a product mark and stays.
    const pages = [['the skeleton', page], ...examples().map((folder) => [path.relative(path.join(skill, 'assets/proposals'), folder).split(path.sep).join('/'), readText(path.join(folder, 'proposal.html'))])];
    for (const [label, text] of pages) {
      expect(text.includes('topbar-logo'), `${label}: a .topbar-logo element survives`).toBe(false);
      expect(/<div class="topbar"><div class="topbar-in"><h1 class="topbar-title">/.test(text), `${label}: the top bar does not open with its title`).toBe(true);
    }
  });

  it('fails a page that puts an svg mark back into the top bar', () => {
    // The checker's rule: a page passes with no mark and fails when a product mark (a
    // .topbar-logo element, or an svg or img in the top bar) is present.
    const rel = 'assets/proposals/team-tasks/r2/proposal.html';
    const example = readText(path.join(skill, rel));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h24v24H4z"/></svg>';
    const byClass = '[head] the top bar carries a product mark (a .topbar-logo element); the proposal frame has no mark: remove it';
    const byTag = '[head] the top bar carries a mark (an svg or img in the top bar); the proposal frame has no product mark: remove it';
    for (const [mark, want] of [[`<span class="topbar-logo">${svg}</span>`, byClass], [svg, byTag], ['<img alt="">', byTag]]) {
      const withMark = example.replace(
        '<div class="topbar"><div class="topbar-in"><h1 class="topbar-title">',
        `<div class="topbar"><div class="topbar-in">${mark}<h1 class="topbar-title">`,
      );
      expect(withMark, `${rel}: the mark insertion did not apply`).not.toBe(example);
      expect(check.checkPage(withMark).findings, mark).toContain(want);
    }
  });
});

describe('the look keys and values of the drawing kit', () => {
  const made = [];
  const make = (appLook, record = null, recordName = 'look.json') => {
    const dir = path.join(tmp, `dcp-lookkeys-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(path.join(dir, 'notes/r1'), { recursive: true });
    writeFileSync(path.join(dir, 'notes/r1/proposal.html'), fillSkeleton(appLook));
    writeFileSync(path.join(dir, 'notes/r1/CHOICE.md'), '');
    if (record !== null) writeFileSync(path.join(dir, 'notes/r1', recordName), record);
    return path.join(dir, 'notes/r1');
  };
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });
  /** The app-look findings of the skeleton whose app-look block declares the given properties, with no look file. */
  const appLookFindings = (declarations) => {
    const appLook = `.d-app {\n${[...declarations].map(([key, value]) => `  --d-${key}: ${value};`).join('\n')}\n}`;
    return check.checkPage(fillSkeleton(appLook), { survey: null }).findings.filter((f) => f.startsWith('[app-look] '));
  };

  it('names a look.json key the drawing kit does not define', () => {
    const dir = make('.d-app { --d-line: #123456; }', JSON.stringify({ look: { line: '#123456', 'heading-size': '30px' } }));
    expect(check.checkTarget(dir).join('\n')).toContain('look.json: [record] look.heading-size is not a property the drawing kit defines');
  });

  it('names a look that holds one of bg and text without the other: the drawing would mix the app\'s colour with the system one', () => {
    // A look of { bg: #000000 } alone paints the drawing's background black under the system CanvasText, black on
    // black where the system text is black; the same for text alone over the system Canvas.
    const pair = (look) => check.checkTarget(make(`.d-app { ${Object.entries(look).map(([k, v]) => `--d-${k}: ${v};`).join(' ')} }`, JSON.stringify({ look, colorScheme: 'light' }))).join('\n');
    expect(pair({ bg: '#000000' })).toContain('look.json: [record] look holds bg without text; the drawing would paint the app\'s colour beside the system\'s, black on black at worst: record both, or neither');
    expect(pair({ text: '#ffffff', line: '#dfe3ea' })).toContain('look.json: [record] look holds text without bg; the drawing would paint the app\'s colour beside the system\'s, black on black at worst: record both, or neither');
    expect(pair({ bg: '#ffffff', text: '#1d2433' })).not.toContain('look holds');
    expect(pair({ line: '#dfe3ea' })).not.toContain('look holds');
  });

  it('takes the appLookCss example of references/look.md clean, as a look record beside a worked example page', () => {
    // The document's own example cannot disagree with the check again: its look and its appLookCss, taken from the
    // text, become the look record of a copy of invite-teammate r1, whose app-look block carries that rule and whose
    // frame-look block is the one the check generates from the record.
    const doc = readText(path.join(skill, 'references/look.md'));
    const m = /Example: with `"look": (\{[^`]*\})`, `"appLookCss": "([^"`]*)"`/.exec(doc);
    expect(m, 'the appLookCss example in references/look.md').not.toBeNull();
    const [look, appLookCss] = [JSON.parse(m[1]), m[2]];
    const dir = path.join(tmp, `dcp-lookdoc-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    const folder = path.join(dir, 'invite-teammate/r1');
    cpSync(path.join(skill, 'assets/proposals/invite-teammate/r1'), folder, { recursive: true });
    const record = JSON.parse(readText(path.join(folder, 'look.json')));
    writeFileSync(path.join(folder, 'look.json'), JSON.stringify({ ...record, look, lookFrom: {}, appLookCss }, null, 2));
    expect(check.checkTarget(folder).filter((f) => f.startsWith('look.json: ')), 'the look record').toEqual([]);
    const printed = [];
    expect(check.main(['--frame-look', folder], { log: (l) => printed.push(l), error: (l) => printed.push(l) })).toBe(0);
    const page = readText(path.join(folder, 'proposal.html'));
    const withBlocks = page
      .replace(/<style id="frame-look">\n[\s\S]*?\n<\/style>/, () => `<style id="frame-look">\n${printed.join('\n')}\n</style>`)
      .replace(/<style id="app-look">\n[\s\S]*?\n<\/style>/, () => `<style id="app-look">\n${appLookCss}\n</style>`);
    expect(withBlocks).toContain(appLookCss);
    writeFileSync(path.join(folder, 'proposal.html'), withBlocks);
    expect(check.checkTarget(folder)).toEqual([]);
  });

  it('names an app-look key the drawing kit does not define, with no look file', () => {
    const dir = make('.d-app { --d-heading-size: 30px; }');
    const text = check.checkTarget(dir).join('\n');
    expect(text).toContain('--d-heading-size is not a property the drawing kit defines');
    expect(text).not.toContain('unexpected error');
  });

  it('reads constructor and __proto__ as plain names, not as inherited keys', () => {
    // "__proto__" is written into the JSON text itself: both an object literal and JSON.stringify
    // turn an unquoted or nested one into the object's prototype instead of a key.
    const dir = make('.d-app { --d-line: #123456; }', '{"look": {"line": "#123456", "constructor": "#010101", "__proto__": "#020202"}}');
    const text = check.checkTarget(dir).join('\n');
    expect(text).toContain('look.constructor is not a property the drawing kit defines');
    expect(text).toContain('look.__proto__ is not a property the drawing kit defines');
    expect(text).not.toContain('unexpected error');
  });

  it('takes every brandMark shape references/look.md documents', () => {
    // The shapes and their kinds are read from the list under "The brandMark shapes"; the
    // documented placeholders ("<svg ...>", "data:image/png;base64,...") are filled with a real
    // mark of that kind. Only the record is judged here, not the drawn brands.
    const section = readText(path.join(skill, 'references/look.md')).split('## The brandMark shapes')[1].split('\n## ')[0];
    const documented = [...section.matchAll(/^- `(null|\{[^`]*\})`/gm)].map((m) => JSON.parse(m[1]));
    expect(documented.length, 'no shape read from references/look.md').toBeGreaterThan(0);
    const filled = {
      svg: { file: 'the app logo component', why: 'the logo component of the app header, inlined without class', svg: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h24v24H4z"/></svg>' },
      raster: { file: 'the app logo image', why: 'an image file of the app chrome, embedded', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' },
      initials: {},
    };
    for (const shape of documented) {
      if (shape !== null) expect(filled[shape.kind], `no filled mark for the documented kind ${shape.kind}`).toBeTruthy();
      const brandMark = shape === null ? null : { ...shape, ...filled[shape.kind] };
      const dir = make('.d-app { --d-line: #123456; }', JSON.stringify({ brandMark }));
      const findings = check.checkTarget(dir).filter((f) => /^look\.json: \[record\]/.test(f));
      expect(findings, `brandMark ${JSON.stringify(brandMark).slice(0, 60)}`).toEqual([]);
    }
  });

  it('refuses a brandMark kind references/look.md does not document', () => {
    const dir = make('.d-app { --d-line: #123456; }', JSON.stringify({ brandMark: { kind: 'logo', svg: '<svg/>' } }));
    const text = check.checkTarget(dir).join('\n');
    expect(text).toContain('look.json: [record] brandMark kind "logo" is not a mark shape of "The brandMark shapes"');
    expect(text).toContain('write it again as references/look.md shows');
  });

  it('refuses a brandMark raster whose src is a relative or external address', () => {
    for (const src of ['app/logo.png', 'https://example.com/logo.png']) {
      const dir = make('.d-app { --d-line: #123456; }', JSON.stringify({ brandMark: { kind: 'raster', src } }));
      expect(check.checkTarget(dir).join('\n')).toContain('look.json: [record] brandMark of kind raster holds no data: png, jpeg, gif or webp image in src');
    }
  });

  it('refuses a brandMark raster over the 16384 decoded byte cap', () => {
    const dir = make('.d-app { --d-line: #123456; }', JSON.stringify({ brandMark: { kind: 'raster', src: 'data:image/png;base64,' + 'A'.repeat(30000) } }));
    expect(check.checkTarget(dir).join('\n')).toContain('look.json: [record] brandMark of kind raster holds an image over the 16384 byte cap');
  });

  it('names a value the drawing cannot take in the record', () => {
    const dir = make('.d-app { --d-bg: #f1f5f9; }', JSON.stringify({ look: { bg: 'notacolour' } }));
    expect(check.checkTarget(dir).join('\n')).toContain('look.json: [record] look.bg is not a colour');
    const font = make('.d-app { --d-bg: #f1f5f9; }', JSON.stringify({ look: { font: '2Font, sans-serif' } }));
    expect(check.checkTarget(font).join('\n')).toContain("look.json: [record] look.font is not a font family list (a name that starts with a digit or a hyphen goes in single quotes: '2Font')");
  });

  it('names a bad size on the page even when a why comment stands beside it', () => {
    const dir = make('.d-app {\n  --d-h1: 40; /* why: the app sets the page heading at 52 pixels */\n}');
    expect(check.checkTarget(dir).join('\n')).toContain('--d-h1 is not a length');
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
      // An angle unit reads only in a hue position: the hue of hsl and hsla, of oklch and of lch.
      ['ok', 'hsl(0.5turn, 100%, 50%)', true], ['ok', 'oklch(0.7 0.1 200deg)', true], ['ok', 'lch(52.2% 72.2 50deg)', true],
      ['ok', 'rgb(10deg 0 0)', false], ['ok', 'hsl(10 20deg 30deg)', false], ['ok', 'oklch(0.7deg 0.1 200)', false], ['ok', 'color-mix(in srgb, red 10deg, blue)', false],
      ['ok', 'lab(50% 10deg 20)', false], ['ok', 'color(srgb 10deg 0 0)', false],
      // Lab, LCH, Oklab and OkLCh take the modern space form only (no legacy comma form), and color()
      // takes the predefined spaces the frame reads.
      ['ok', 'lab(52.2% 40.1 59.5)', true], ['ok', 'lch(52.2% 72.2 50)', true], ['ok', 'oklab(0.5 0.1 0.1)', true],
      ['ok', 'color(display-p3 1 0 0)', true], ['ok', 'color(srgb 1 0 0 / 50%)', true],
      ['ok', 'lab(52.2%, 40.1, 59.5)', false], ['ok', 'color(a98-rgb 1 0 0)', false], ['ok', 'color(srgb 1 0)', false],
      // The legacy comma form takes its three channels of one shape (all percentages or all numbers), and no none.
      ['ok', 'rgb(100%, 0, 0)', false], ['ok', 'hsl(none, 0%, 50%)', false], ['ok', 'rgb(0, 0, 0 / 1)', false], ['ok', 'hsl(210, 50, 50)', false],
      // White space is trimmed at the ASCII ends only: a trailing no-break space is invalid CSS a browser drops.
      ['surface', '#f1f5f9 ', true], ['subtle', '#f1f5f9\u00a0', false],
      ['ok-soft', 'rgb(1)', false], ['warn', 'rgb(1, 2)', false], ['warn-soft', 'color-mix(red)', false], ['danger', 'notacolour', false], ['danger-soft', '#12345', false],
      // the other kinds
      ['font', "'Inter', ui-sans-serif, system-ui, sans-serif", true],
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
    const refused = rounds.flatMap((round) => appLookFindings(round).map((f) => {
      const key = f.match(/^\[app-look\] --d-([\w-]+) is not a /)?.[1];
      expect(key, `not a value finding: ${f}`).toBeTruthy();
      return `${key}=${round.get(key)}`;
    }));
    expect(refused.sort()).toEqual(rows.filter(([, , fits]) => !fits).map(([key, value]) => `${key}=${value}`).sort());
  });

  it('takes every property the drawing-kit table lists, the set draw.css reads', () => {
    // The property table of references/drawing-kit.md ("Custom properties").
    const table = readText(path.join(skill, 'references/drawing-kit.md'))
      .split('### The scale rule')[0]
      .split('\n')
      .filter((line) => line.startsWith('| `--d-'))
      .flatMap((line) => [...line.matchAll(/`(--d-[\w-]+)`/g)].map((m) => m[1].slice(4)));
    expect(table.length, 'no property read from the drawing-kit table').toBeGreaterThan(0);
    expect(new Set(table).size, 'a property the table lists twice').toBe(table.length);
    expect(appLookFindings(table.map((key) => [key, '0'])).filter((f) => f.includes('is not a property'))).toEqual([]);
    // draw.css reads derived properties it sets itself (--d-bleed, --d-main-w, and the gates and the resolved
    // base pair, --d-pair-* and --d-base-*); every other --d-* name it reads is in the table, and every property
    // of the table is read somewhere.
    const derived = ['base-bg', 'base-surface', 'base-text', 'bleed', 'main-w', 'pair-bg', 'pair-surface', 'pair-text'];
    for (const [label, css] of [
      ['templates/draw/draw.css', readText(path.join(skill, 'templates/draw/draw.css'))],
      ['the skeleton', skeleton],
    ]) {
      const used = new Set([...css.matchAll(/var\((--d-[\w-]+)/g)].map((m) => m[1].slice(4)));
      expect([...used].filter((k) => !table.includes(k)).sort(), `${label} reads beyond the look properties`).toEqual(derived);
      expect(table.filter((k) => !used.has(k)), `${label} never reads`).toEqual([]);
    }
  });

  it('draws a page whose values all fit their kinds clean, with the record and without', () => {
    const appLook = '.d-app { --d-bg: #f1f5f9; --d-h1: 40px; --d-h1-track: -0.02em; --d-max: 865px; --d-font: Inter, sans-serif; --d-h1-weight: 600; --d-th-case: uppercase; }';
    const record = JSON.stringify({ look: { bg: '#f1f5f9', h1: '40px', 'h1-track': '-0.02em', max: '865px', font: 'Inter, sans-serif', 'h1-weight': '600', 'th-case': 'uppercase' } });
    for (const withRecord of [true, false]) {
      const dir = make(appLook, withRecord ? record : null);
      const rest = check.checkTarget(dir).filter((f) => f.includes('[app-look]') || f.includes('[record] look.'));
      expect(rest.join('\n'), withRecord ? 'with the record' : 'without a record').toBe('');
    }
  });

  it('lets a legacy unresolved value stand until the page fills it validly', () => {
    const record = JSON.stringify({ look: { line: '#123456', h1: 'unresolved' } });
    const about = (dir) => check.checkTarget(dir).filter((f) => /\[(record|app-look)\] .*(look\.h1|--d-h1) /.test(f));
    expect(about(make('.d-app {\n  --d-line: #123456;\n  --d-h1: 24px; /* why: the theme file sets the page heading, drawn at 24 pixels */\n}', record))).toEqual([]);
    expect(about(make('.d-app { --d-line: #123456; }', record))).toEqual([
      'proposal.html: [app-look] the look file left --d-h1 unresolved; fill it from the files it names, with a reason comment (/* why: ... */)',
    ]);
    expect(about(make('.d-app { --d-line: #123456; --d-h1: 24px; }', record))).toEqual([
      'proposal.html: [app-look] --d-h1 fills a value the look file left unresolved; say where it was read in a comment beside it (/* why: ... */)',
    ]);
  });

  it('counts a why reason on a page written without spaces as the other minimums do', () => {
    const record = JSON.stringify({ look: { line: '#123456', h1: 'unresolved' } });
    const about = (why) => {
      const dir = make(`.d-app {\n  --d-line: #123456;\n  --d-h1: 24px; /* why: ${why} */\n}`, record);
      const file = path.join(dir, 'proposal.html');
      writeFileSync(file, readText(file).replace('<html lang="en">', '<html lang="ja">'));
      return check.checkTarget(dir).filter((f) => f.includes('[app-look] --d-h1 '));
    };
    expect(about('テーマファイルが見出しを二十四ピクセルに設定する')).toEqual([]);
    expect(about('テーマ')).toEqual([
      'proposal.html: [app-look] --d-h1 fills a value the look file left unresolved; say where it was read in a comment beside it (/* why: ... */)',
    ]);
  });
});

// A look whose every frame-look group is complete and whose every pair reaches 4.5:1 (the ratios are read
// with the same WCAG 2.2 formula the checker uses; each is far over the minimum).
const FULL = { bg: '#ffffff', surface: '#f5f5f5', subtle: '#ededed', text: '#171717', muted: '#595959', line: '#d4d4d4', ok: '#047857', 'ok-soft': '#ecfdf5', warn: '#92400e', 'warn-soft': '#fef3c7', info: '#1d4ed8', 'info-soft': '#eff6ff', danger: '#b91c1c', 'danger-soft': '#fef2f2', accent: '#7c3aed', 'accent-text': '#ffffff' };
const FULL_CSS = ':root {\n  --bg: #ffffff; --text: #171717;\n  --raise: #f5f5f5; --raise-2: #ededed;\n  --muted: #595959; --line: #d4d4d4;\n  --ok: #047857; --ok-soft: #ecfdf5;\n  --warn: #92400e; --warn-soft: #fef3c7;\n  --info: #1d4ed8; --info-soft: #eff6ff;\n  --danger: #b91c1c; --danger-soft: #fef2f2;\n  --accent: #7c3aed; --on-accent: #ffffff;\n}';
/** The filled skeleton with one frame-look block (or one with extra attributes) after the frame block. */
const withBlock = (css, attrs = '') => fillSkeleton('.d-app {}')
  .replace(/(<style id="frame">[\s\S]*?<\/style>)/, `$1\n<style id="frame-look"${attrs}>\n${css}\n</style>`);
// The frame findings of a page: the frame-look findings, and the frame findings that cover the block set, so
// a page whose block is not welcome is not read as clean through a hole in the filter.
const blockFindings = (page, survey = null) => check.checkPage(page, { survey, html: page }).findings.filter((f) => /^\[(?:frame-look|frame)\] /.test(f));

describe('the generated frame-look block', () => {
  // The differs finding never prints the block (every printed finding escapes its newlines); it names the
  // --frame-look flag, which prints the block alone.
  const PRINT_BLOCK = 'print the block the record generates with node "$S/scripts/check-proposal.mjs" --frame-look "$R/<page-id>/<revision>" and copy its output into the page as it stands';
  const DIFFERS = `[frame-look] the frame-look block differs from the one the look record generates; write every value, every group the record fills and the color-scheme line as the #rrggbb colours the record's look values compute to, with no comment of its own; ${PRINT_BLOCK}`;

  let root;
  const made = [];
  const make = (lookJson) => {
    const dir = path.join(tmp, `dcp-framelook-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(path.join(dir, 'notes/r1'), { recursive: true });
    writeFileSync(path.join(dir, 'notes/r1/proposal.html'), withBlock(FULL_CSS));
    writeFileSync(path.join(dir, 'notes/r1/CHOICE.md'), '');
    writeFileSync(path.join(dir, 'notes/r1/look.json'), lookJson);
    return path.join(dir, 'notes/r1');
  };
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });

  it('gives the expected block for a complete look, right after the frame block', () => {
    expect(check.frameLookPlan({ look: FULL }).css).toBe(FULL_CSS);
    expect(check.frameLookPlan({ look: FULL })).toMatchObject({ included: ['base', 'secondary-surfaces', 'secondary-text', 'status-ok', 'status-warn', 'status-info', 'status-danger', 'action'], fallback: [], colorScheme: null });
    expect(blockFindings(withBlock(FULL_CSS), { look: FULL })).toEqual([]);
  });

  it('is missing when the look fills groups, and unwelcome when the look fills none', () => {
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: FULL })).toEqual([
      `[frame-look] the frame-look block is missing; write the one the look record generates right after the frame block: one :root rule setting --bg, --text, --raise, --raise-2, --muted, --line, --ok, --ok-soft, --warn, --warn-soft, --info, --info-soft, --danger, --danger-soft, --accent, --on-accent, each value the opaque #rrggbb colour the record's look value computes to; ${PRINT_BLOCK}`,
    ]);
    // With no look values at all the page has no frame-look block.
    expect(blockFindings(fillSkeleton('.d-app {}'), null)).toEqual([]);
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: {} })).toEqual([]);
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: { 'nav-bg': '#1d2433' } })).toEqual([]);
    expect(blockFindings(withBlock(FULL_CSS), null)).toEqual([
      '[frame-look] the page carries a frame-look block, but the look record fills no frame-look group and carries no colorScheme; a frame-look block is written only from the look record',
    ]);
  });

  it('leaves an incomplete group out whole, and records nothing for it', () => {
    const look = { ...FULL };
    delete look.subtle; // secondary surfaces incomplete: --raise-2 and --raise with it
    delete look['accent-text']; // the action pair incomplete
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual(['base', 'secondary-text', 'status-ok', 'status-warn', 'status-info', 'status-danger']);
    expect(plan.css).toBe(':root {\n  --bg: #ffffff; --text: #171717;\n  --muted: #595959; --line: #d4d4d4;\n  --ok: #047857; --ok-soft: #ecfdf5;\n  --warn: #92400e; --warn-soft: #fef3c7;\n  --info: #1d4ed8; --info-soft: #eff6ff;\n  --danger: #b91c1c; --danger-soft: #fef2f2;\n}');
    expect(plan.fallback).toEqual([]);
    expect(blockFindings(withBlock(plan.css), { look })).toEqual([]);
    // A legacy unresolved value leaves its group out too.
    const unresolved = check.frameLookPlan({ look: { ...FULL, 'ok-soft': 'unresolved' } });
    expect(unresolved.included).not.toContain('status-ok');
    expect(unresolved.fallback).toEqual([]);
    // A value the checker cannot resolve to an opaque colour does the same: alpha, currentColor,
    // transparent, color-mix, var().
    for (const value of ['rgb(4 120 87 / 0.5)', 'currentColor', 'transparent', 'color-mix(in srgb, red, blue)', 'var(--brand)']) {
      expect(check.frameLookPlan({ look: { ...FULL, ok: value } }).included).not.toContain('status-ok');
    }
    // A page that fills the incomplete groups anyway differs from what the record generates.
    expect(blockFindings(withBlock(FULL_CSS), { look })).toEqual([DIFFERS]);
  });

  it('reads a colour with alpha as no opaque colour, for rgb and hsl alike', () => {
    // The opaque colour an alpha'd value would paint over is beside the point: the frame would paint it
    // over nothing, so the group it stands in is left out whole, never written with the translucent value.
    for (const value of ['rgb(4 120 87 / 0.5)', 'rgba(4, 120, 87, 50%)', 'hsl(158 64% 25% / 0.5)', 'hsla(158, 64%, 25%, 50%)', 'hsl(0 0% 0% / 0)']) {
      const plan = check.frameLookPlan({ look: { ...FULL, ok: value } });
      expect(plan.included, value).not.toContain('status-ok');
      expect(plan.css, value).not.toContain('ok:');
    }
  });

  it('reads a hue by its unit, and clamps saturation and lightness to what the browser paints', () => {
    // 0.5turn, 200grad and pi rad are 180 degrees: each lands on the colour 180deg names, here the very bg
    // the text is read against, so the pair fails at 1:1. Read as bare degrees, 0.5turn would be a red half
    // a degree from 0, the pair would sit at 3.1:1, and the record would say so instead.
    for (const turn of ['hsl(0.5turn 100% 50%)', 'hsl(200grad 100% 50%)', `hsl(${Math.PI}rad 100% 50%)`]) {
      const plan = check.frameLookPlan({ look: { bg: 'hsl(180deg 100% 50%)', text: turn } });
      expect(plan.fallback, turn).toEqual([{ group: 'base', ratio: 1, why: 'text on bg is 1.0:1; the 4.5:1 minimum is not met' }]);
    }
    // Saturation and lightness are clamped to the 0..1 window the browser paints before the contrast is
    // read: the browser paints hsl(0 0% 200%) as white, so on white the pair is 1:1, not the over-one
    // luminance the raw value would read past the minimum the other way; and hsl(0 0% -20%) as black,
    // 1.0:1 on a near-black bg, not a negative channel that reads as a colour nobody sees.
    const over = check.frameLookPlan({ look: { bg: '#ffffff', text: 'hsl(0 0% 200%)' } });
    expect(over.fallback).toEqual([{ group: 'base', ratio: 1, why: 'text on bg is 1.0:1; the 4.5:1 minimum is not met' }]);
    const under = check.frameLookPlan({ look: { bg: '#0a0a0a', text: 'hsl(0 0% -20%)' } });
    expect(under.fallback).toEqual([{ group: 'base', ratio: 1, why: 'text on bg is 1.0:1; the 4.5:1 minimum is not met' }]);
  });

  it('rounds a failing ratio down, so the finding never reads 4.5:1 over "not met"', () => {
    // #ffffff on #777776 is 4.477:1: rounded to one decimal it would read 4.5:1 beside "not met".
    const plan = check.frameLookPlan({ look: { bg: '#777776', text: '#ffffff' } });
    expect(plan.fallback).toEqual([{ group: 'base', ratio: 4.4, why: 'text on bg is 4.4:1; the 4.5:1 minimum is not met' }]);
  });

  it('compares the block with ASCII white space folded only', () => {
    // A no-break space or an ideographic space between the selector and the brace is not white space to a
    // browser: it drops the rule. The comparison must drop the block, not fold the character away.
    for (const space of ['\u00a0', '\u3000']) {
      const page = withBlock(FULL_CSS.replace(':root {', `:root${space}{`));
      expect(blockFindings(page, { look: FULL }), JSON.stringify(space)).toEqual([DIFFERS]);
    }
    // ASCII white space still folds: the same block with a line joined onto the one above it is the block.
    expect(blockFindings(withBlock(FULL_CSS.replace('\n  --ok', ' --ok')), { look: FULL })).toEqual([]);
    // The ends are trimmed as ASCII white space only, never with trim(): a no-break space right after the
    // opening tag or right before the closing tag joins the rule and drops it in a browser, so the block
    // differs; a trim() would fold it away and read the page as clean.
    expect(blockFindings(withBlock(`\u00a0${FULL_CSS}`), { look: FULL })).toEqual([DIFFERS]);
    expect(blockFindings(withBlock(`${FULL_CSS}\u00a0`), { look: FULL })).toEqual([DIFFERS]);
  });

  it('leaves a group whose contrast fails out, and the record names it in frameFallback', () => {
    // #ffffff on #3b82f6 is 3.6:1: the whole action pair falls back to Highlight and HighlightText.
    const look = { ...FULL, accent: '#3b82f6' };
    const FALLBACK = [{ group: 'action', ratio: 3.6, why: 'accent-text on accent is 3.6:1; the 4.5:1 minimum is not met' }];
    const plan = check.frameLookPlan({ look });
    expect(plan.included).not.toContain('action');
    expect(plan.fallback).toEqual(FALLBACK);
    // Without the record entry the page is a finding; with it the page checks clean.
    const without = blockFindings(withBlock(plan.css), { look });
    expect(without).toHaveLength(1);
    expect(without[0]).toContain('the look record\'s frameFallback must name the groups the look\'s contrast leaves out');
    expect(without[0]).toContain('{"group":"action","ratio":3.6,"why":"accent-text on accent is 3.6:1; the 4.5:1 minimum is not met"}');
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: FALLBACK })).toEqual([]);
    // A stale entry, and an entry when nothing fails, are findings of their own.
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: [{ group: 'base', ratio: 2, why: 'stale' }] })).toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: [{"group":"action","ratio":3.6,"why":"accent-text on accent is 3.6:1; the 4.5:1 minimum is not met"}]`]);
    expect(blockFindings(withBlock(FULL_CSS), { look: FULL, frameFallback: FALLBACK })).toEqual([`[frame-look] the look record's frameFallback [{"group":"action","ratio":3.6,"why":"ac... names a group the look's contrast does not leave out; the record carries no frameFallback when every group reaches 4.5:1`]);
    // A page that fills the failing pair anyway differs from what the record generates.
    expect(blockFindings(withBlock(FULL_CSS), { look, frameFallback: FALLBACK })).toEqual([DIFFERS]);
    // A muted that fails on any panel leaves the secondary text out with the ratio of its worst panel.
    const dim = { ...FULL, muted: '#8c8c8c' };
    const textPlan = check.frameLookPlan({ look: dim });
    expect(textPlan.included).not.toContain('secondary-text');
    expect(textPlan.fallback).toEqual([{ group: 'secondary-text', ratio: 2.8, why: 'muted on bg is 3.3:1, muted on surface is 3.0:1, muted on subtle is 2.8:1; the 4.5:1 minimum is not met' }]);
  });

  it('is a finding when a value is hand-edited, and a why comment does not waive it', () => {
    const page = withBlock(FULL_CSS.replace('--raise: #f5f5f5;', '--raise: #fefefe;'));
    expect(blockFindings(page, { look: FULL })).toEqual([DIFFERS]);
    // The reason comment beside the changed value changes nothing: the block is read whole, comments included.
    const why = withBlock(FULL_CSS.replace('--raise: #f5f5f5;', '--raise: #fefefe; /* why: the app paints its panels this colour, read from the theme file */'));
    expect(blockFindings(why, { look: FULL })).toEqual([DIFFERS]);
    // Neither do !important, an at-rule or a second rule pass: the block is one :root rule and nothing else.
    expect(blockFindings(withBlock(FULL_CSS.replace('--raise: #f5f5f5;', '--raise: #f5f5f5 !important;')), { look: FULL })).toEqual([DIFFERS]);
    expect(blockFindings(withBlock(`@media print {\n${FULL_CSS.replace(/\n/g, '\n  ')}\n}`), { look: FULL })).toEqual([DIFFERS]);
  });

  it('sets color-scheme from colorScheme, one mode of the captured theme', () => {
    const dark = check.frameLookPlan({ look: FULL, colorScheme: 'dark' });
    expect(dark.colorScheme).toBe('dark');
    expect(dark.css.startsWith(':root {\n  color-scheme: dark;\n')).toBe(true);
    expect(blockFindings(withBlock(dark.css), { look: FULL, colorScheme: 'dark' })).toEqual([]);
    expect(check.frameLookPlan({ look: FULL, colorScheme: 'light' }).css).toContain('color-scheme: light;');
    // Without colorScheme the block carries no scheme line, and the template's light dark stays.
    expect(check.frameLookPlan({ look: FULL }).css).not.toContain('color-scheme');
  });

  it('validates colorScheme with the other look checks', () => {
    expect(check.checkTarget(make(JSON.stringify({ look: FULL, colorScheme: 'system' }))).join('\n'))
      .toContain('look.json: [record] colorScheme is neither "light" nor "dark"');
    // The scheme stands only beside look values the frame reads, never beside drawing-kit values alone.
    expect(check.checkTarget(make(JSON.stringify({ look: { 'nav-bg': '#1d2433' }, colorScheme: 'dark' }))).join('\n'))
      .toContain('look.json: [record] colorScheme stands without a look value the frame reads; record it with the app\'s captured look values, or leave it out');
    // And the frameFallback entries are shaped: a group of the table, a number or null, a why.
    expect(check.checkTarget(make(JSON.stringify({ look: FULL, frameFallback: [{ group: 'elsewhere', ratio: 3 }] }))).join('\n'))
      .toContain('look.json: [record] frameFallback group elsewhere is not a frame-look group');
  });

  it('is one block, standing right after the frame block, with the id alone', () => {
    // After the draw block it is misplaced even when its text is the one the record generates.
    const moved = fillSkeleton('.d-app {}').replace('<style id="app-look">', `<style id="frame-look">\n${FULL_CSS}\n</style>\n<style id="app-look">`);
    expect(blockFindings(moved, { look: FULL })).toEqual([
      '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block',
    ]);
    // Two blocks: at most one.
    expect(blockFindings(withBlock(FULL_CSS).replace('<style id="draw">', `<style id="frame-look">\n${FULL_CSS}\n</style>\n<style id="draw">`), { look: FULL }))
      .toEqual(['[frame-look] the page carries 2 frame-look blocks; at most one, right after the frame block']);
    // An attribute beside the id changes how a browser reads the block.
    expect(blockFindings(withBlock(FULL_CSS, ' media="print"'), { look: FULL })).toEqual([
      '[frame-look] the frame-look block has the attributes id="frame-look" media="print"; the id alone, as an attribute changes how a browser reads the block',
    ]);
  });

  it('lets no style attribute set a frame colour beside the block', () => {
    const page = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--bg: #ffffff">');
    expect(blockFindings(page, { look: FULL })).toEqual([
      '[frame-look] --bg: #ffffff sets --bg in a style attribute; the frame-look block is the only place the frame\'s colours are set',
    ]);
    // color-scheme is set by the block too, and the drawing kit's --d-* names are not frame colours.
    const scheme = withBlock(FULL_CSS).replace('<body>', '<body>\n<p style="color-scheme: dark">x</p>');
    expect(blockFindings(scheme, { look: FULL })).toEqual([`[frame-look] color-scheme: dark sets color-scheme in a style attribute; the frame-look block is the only place the frame's colours are set`]);
    const drawing = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--d-bg: #ffffff">');
    expect(blockFindings(drawing, { look: FULL })).toEqual([]);
    // A browser reads the property name of a standard property case-insensitively. Custom property names are
    // the exception: --Bg names another variable, so it is no finding.
    const upper = withBlock(FULL_CSS).replace('<body>', '<body>\n<p style="COLOR-SCHEME:dark">x</p>');
    expect(blockFindings(upper, { look: FULL })).toEqual([
      '[frame-look] COLOR-SCHEME:dark sets color-scheme in a style attribute; the frame-look block is the only place the frame\'s colours are set',
    ]);
    const other = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--Bg: red; --LINE: red">');
    expect(blockFindings(other, { look: FULL })).toEqual([]);
    // A browser reads the attribute as CSS, with comments gone and escapes resolved, and each value below once set
    // --bg past a guard that parsed it. A backslash or "/*" anywhere in the attribute is a finding on its own.
    const banned = (style) => `[frame-look] ${style} holds a backslash or "/*" in a style attribute; a style attribute carries no CSS escape and no comment`;
    const styled = (style) => withBlock(FULL_CSS).replace('<div class="topbar">', style.includes('"') ? `<div class="topbar" style='${style}'>` : `<div class="topbar" style="${style}">`);
    // The ban reads the decoded value: a character reference that spells a backslash or "/*" is a finding too.
    for (const style of ['/**/--bg: red', '--x:\\/*; --bg: red; */', '--x: "/*"; --bg: red; --y: "*/"', '--x: "\\/*"; --bg: red; --y: "*/"', '--bg: red; /* never closed', '--x: 1; /* --bg: red', '--b&#92;67: red', '&#47;&#42;*/--bg: red', '--b&bsol;67: red']) {
      expect(blockFindings(styled(style), { look: FULL }), style).toEqual([banned(style)]);
    }
    // An ordinary value, with no backslash and no "/*", is read as before: a slash or "*/" alone is no comment.
    for (const style of ['font: 12px/1.5 serif; --d-bg: #ffffff', '--x: "*/"; width: calc(10px / 2)']) {
      expect(blockFindings(styled(style), { look: FULL }), style).toEqual([]);
    }
    // A browser reads the attribute with the character references decoded (a CSS escape is refused outright), so
    // every derived alias of the frame block is protected too: the numbered pins read --note and --note-text
    // directly, so an override there paints white on white while the block still reads as the inverse base pair.
    for (const name of ['--note', '--note-text', '--line-strong', '--link', '--backdrop', '--window-shadow', '--surface-edge']) {
      const page = withBlock(FULL_CSS).replace('<div class="topbar">', `<div class="topbar" style="${name}: #ffffff">`);
      expect(blockFindings(page, { look: FULL }), name).toEqual([
        `[frame-look] ${name}: #ffffff sets ${name} in a style attribute; the frame-look block is the only place the frame's colours are set`,
      ]);
    }
    for (const [style, name] of [
      ['--b&#103;: red', '--bg'],
      ['--bg&#58; red', '--bg'],
      ['color-sch&#101;me: dark', 'color-scheme'],
    ]) {
      const page = withBlock(FULL_CSS).replace('<div class="topbar">', `<div class="topbar" style="${style}">`);
      expect(blockFindings(page, { look: FULL }), style).toEqual([
        `[frame-look] ${style} sets ${name} in a style attribute; the frame-look block is the only place the frame's colours are set`,
      ]);
    }
  });

  it('reads a comma-form colour only as a browser paints it, and trims ASCII white space only', () => {
    // The legacy comma form with mixed percentage and number channels, with a "none", and the comma form
    // with a slash alpha are invalid in CSS Color 4 and dropped by the browser: no contrast is claimed for
    // them, and the group they stand in is left out whole with no frameFallback entry of its own.
    for (const value of ['rgb(100%, 0, 0)', 'rgb(100%, 100%, 0)', 'hsl(none, 0%, 50%)', 'rgb(0, 0, 0 / 1)', 'rgb(10deg 0 0)', 'hsl(10 20deg 30deg)']) {
      const plan = check.frameLookPlan({ look: { ...FULL, ok: value } });
      expect(plan.included, value).not.toContain('status-ok');
      expect(plan.fallback.find((e) => e.group === 'status-ok'), value).toBeUndefined();
    }
    // The same shapes that a browser paints stay: an angle in the hue, comma or space form alike.
    for (const value of ['hsl(10deg 20% 30%)', 'hsl(210deg, 50%, 30%)', 'hsl(0.5turn, 100%, 20%)', 'rgb(4, 120, 87)', 'rgba(4, 120, 87, 1)', 'rgb(50% 25% 10)']) {
      expect(check.frameLookPlan({ look: { ...FULL, ok: value } }).included, value).toContain('status-ok');
    }
    // ASCII white space at the ends is trimmed, nothing wider: the record's "#047857 " is the colour, and a
    // trailing no-break space is invalid CSS the browser drops, so no colour is read from it.
    expect(check.frameLookPlan({ look: { ...FULL, ok: '#047857 ' } }).css).toContain('--ok: #047857;');
    const nbsp = check.frameLookPlan({ look: { ...FULL, ok: '#047857\u00a0' } });
    expect(nbsp.included).not.toContain('status-ok');
    expect(nbsp.fallback.find((e) => e.group === 'status-ok')).toBeUndefined();
    // The look validation and the frame colour read one grammar: a value the look check accepts is one the
    // frame reads as a browser paints it, or to no colour at all, never to a different one.
    for (const [value, fits] of [['rgb(100%, 0, 0)', false], ['rgb(0, 0, 0 / 1)', false], ['rgb(10deg 0 0)', false], ['hsl(0.5turn, 100%, 50%)', true], ['#04785780', true]]) {
      const appLook = `.d-app { --d-ok: ${value}; }`;
      const refused = check.checkPage(fillSkeleton(appLook), { survey: null }).findings.some((f) => f.startsWith('[app-look] --d-ok is not a colour'));
      expect(refused, value).toBe(!fits);
    }
  });

  it('writes a surface or a subtle equal to bg as the derived step, decided on the computed triples', () => {
    // The block is data: what the pair is scored on is what the block writes. A surface whose computed
    // triple equals the background's is written as the frame's derived step itself, 4% of the text mixed
    // into the bg for --raise and 8% for --raise-2, as the #rrggbb that computes to.
    const same = check.frameLookPlan({ look: { ...FULL, surface: '#ffffff' } });
    expect(same.included).toContain('secondary-surfaces');
    expect(same.css).toContain('--raise: #f6f6f6;');
    expect(same.css).toContain('--raise-2: #ededed;');
    expect(blockFindings(withBlock(same.css), { look: { ...FULL, surface: '#ffffff' } })).toEqual([]);
    const subtleSame = check.frameLookPlan({ look: { ...FULL, subtle: '#ffffff' } });
    expect(subtleSame.css).toContain('--raise-2: #ececec;');
    expect(subtleSame.css).toContain('--raise: #f5f5f5;');
    // Equal is read as the computed triples read equal: the same colour in another notation is equal too.
    const notation = check.frameLookPlan({ look: { ...FULL, surface: '#FFFFFF' } });
    expect(notation.css).toContain('--raise: #f6f6f6;');
    const spaced = check.frameLookPlan({ look: { ...FULL, surface: 'hsl(0 0% 100%)' } });
    expect(spaced.css).toContain('--raise: #f6f6f6;');
    // Both surfaces at the background: both carry the derived step.
    const both = check.frameLookPlan({ look: { ...FULL, surface: '#ffffff', subtle: '#ffffff' } });
    expect(both.included).toContain('secondary-surfaces');
    expect(both.css).toBe(':root {\n  --bg: #ffffff; --text: #171717;\n  --raise: #f6f6f6; --raise-2: #ececec;\n  --muted: #595959; --line: #d4d4d4;\n  --ok: #047857; --ok-soft: #ecfdf5;\n  --warn: #92400e; --warn-soft: #fef3c7;\n  --info: #1d4ed8; --info-soft: #eff6ff;\n  --danger: #b91c1c; --danger-soft: #fef2f2;\n  --accent: #7c3aed; --on-accent: #ffffff;\n}');
  });

  it('scores every pair on exactly the colour the block writes', () => {
    // text #727272 on white is 4.8:1, on the derived step it writes (4% of the text into the bg) it is
    // under the minimum: the pair is scored on the written colour, not on the record's own value, and the
    // group falls back with that ratio. Scored on the record's surface text (the bg itself, 4.8:1) the
    // group would be included and nothing written.
    const look = { ...FULL, text: '#727272', surface: '#ffffff', subtle: '#ffffff' };
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toContain('base');
    expect(plan.included).toContain('secondary-surfaces');
    expect(plan.css).toContain('--raise: #ffffff; --raise-2: #ffffff;');
    expect(plan.fallback).toEqual([
      { group: 'secondary-surfaces', ratio: 4.3, why: 'text on subtle is 4.3:1; the 4.5:1 minimum is not met' },
      { group: 'status-info', ratio: 4.4, why: 'text on info-soft is 4.4:1; the 4.5:1 minimum is not met' },
    ]);
    const record = { look, frameFallback: plan.fallback };
    expect(blockFindings(withBlock(plan.css), record)).toEqual([]);
  });

  it('paints a fallen-back surface group with the background the passed base pair wrote, and sets the edge', () => {
    // bg white, text #767676: the base pair passes, and a surface equal to the background is written as the
    // derived step, which fails. The group falls back and the record says so, but the block still paints the
    // two surfaces: the base pair passed, so the text reads on the background, and the background is what
    // the block writes for --raise and --raise-2. The frame's derived defaults stay what a page with no look
    // or a complete look paints, so its path steps, changed marks and thumbnails stay visible. Painting the
    // surfaces with the background merges them with the page, so the same fallback writes --surface-edge:
    // the look's line when the block writes it (the secondary text group is included) and it reaches 3:1 on
    // the background, the text colour otherwise. No other look writes it.
    const look = { bg: '#ffffff', text: '#767676', surface: '#ffffff', subtle: '#ffffff' };
    const plan = check.frameLookPlan({ look });
    expect(plan.included).toEqual(['base', 'secondary-surfaces']);
    expect(plan.fallback).toEqual([
      { group: 'secondary-surfaces', ratio: 4.1, why: 'text on surface is 4.3:1, text on subtle is 4.1:1; the 4.5:1 minimum is not met' },
    ]);
    expect(plan.css).toBe(':root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #767676;\n}');
    expect(blockFindings(withBlock(plan.css), { look, frameFallback: plan.fallback })).toEqual([]);
    // The line is the edge when the block writes it (muted is in, so the secondary text group is included)
    // and it reaches 3:1 on the background: #8c8c8c is 3.4:1, #949494 is 3.03:1.
    for (const line of ['#8c8c8c', '#949494']) {
      const lined = check.frameLookPlan({ look: { ...look, muted: '#595959', line } });
      expect(lined.fallback, line).toEqual(plan.fallback);
      expect(lined.css, line).toBe(`:root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --muted: #595959; --line: ${line};\n  --surface-edge: ${line};\n}`);
      expect(blockFindings(withBlock(lined.css), { look: { ...look, muted: '#595959', line }, frameFallback: lined.fallback }), line).toEqual([]);
    }
    // Otherwise the text colour stands in: a line equal to the background would draw an edge nobody sees, a
    // line under 3:1 (#959595, 2.99:1) is too faint, and a line whose group is left out (no muted) or that the
    // record leaves unresolved is not what the block writes.
    for (const extra of [{ muted: '#595959', line: '#ffffff' }, { muted: '#595959', line: '#959595' }, { line: '#8c8c8c' }, { line: '#ffffff' }, { line: 'unresolved' }]) {
      const edged = check.frameLookPlan({ look: { ...look, ...extra } });
      expect(edged.css, JSON.stringify(extra)).toContain('--surface-edge: #767676;');
      expect(blockFindings(withBlock(edged.css), { look: { ...look, ...extra }, frameFallback: edged.fallback }), JSON.stringify(extra)).toEqual([]);
    }
    const frame = skeleton.match(/<style id="frame">\n([\s\S]*?)\n<\/style>/)?.[1] ?? '';
    const root = frame.match(/:root \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(root, 'the frame block defaults for the surfaces').toContain('--raise: color-mix(in srgb, var(--text) 4%, var(--bg)); --raise-2: color-mix(in srgb, var(--text) 8%, var(--bg));');
  });

  it('separates the fallen-back surfaces from the page with a 1px edge, in the frame block', () => {
    // The edge rides the surfaces fallback alone: the block of a complete look sets no --surface-edge, and
    // every rule that draws with it falls back to transparent, so nothing changes off the fallback. Each
    // element keeps the outline and box-shadow it already carried, and none of the four rules changes the
    // layout: an inset shadow on the element's own fill (the step cells, the change marks), an outline
    // where a scaled drawing copy or the accent ring covers the element's inside (the thumbnails, the
    // strip cells, the picked card).
    const frame = skeleton.match(/<style id="frame">\n([\s\S]*?)\n<\/style>/)?.[1] ?? '';
    expect(frame).toContain('.changed { background: var(--raise); box-shadow: inset 0 0 0 1px var(--surface-edge, transparent);');
    expect(frame).toMatch(/\.paths-tbl td\.step \{[^}]*box-shadow: inset 0 0 0 1px var\(--surface-edge, transparent\);/);
    expect(frame).toMatch(/\.mini \{[^}]*outline: 1px solid var\(--surface-edge, transparent\); \}/);
    expect(frame).toMatch(/\.strip-clip \{[^}]*outline: 1px solid var\(--surface-edge, transparent\);[^}]*box-shadow: 0 0 0 12px var\(--raise\), 0 0 0 13px var\(--line\);/);
    expect(frame).toMatch(/\.pick:has\(input:checked\) \{[^}]*box-shadow: inset 0 0 0 2px var\(--accent\);[^}]*outline: 1px solid var\(--surface-edge, transparent\); \}/);
    // The block of a complete look carries no --surface-edge: the fallback is the only writer.
    expect(FULL_CSS).not.toContain('--surface-edge');
    expect(check.frameLookPlan({ look: FULL }).css).not.toContain('--surface-edge');
    // And the style-attribute guard reads the edge as the frame colour it is.
    const guarded = withBlock(FULL_CSS).replace('<div class="topbar">', '<div class="topbar" style="--surface-edge: #8c8c8c">');
    expect(blockFindings(guarded, { look: FULL })).toEqual([
      '[frame-look] --surface-edge: #8c8c8c sets --surface-edge in a style attribute; the frame-look block is the only place the frame\'s colours are set',
    ]);
  });

  it('checks every computed number finite before it is compared or written: an overflow goes to the fallback', () => {
    // A value that parses can still overflow in the conversion: oklab(0.5 1e200 0) reads Infinity and NaN
    // through the matrices and 1e999 is an Infinity the parse keeps, so the channel serialised as
    // #NaNNaNNaN and its ratio read NaN, which no comparison catches. Every computed triple and ratio is
    // checked finite first: the group is never written and goes to the fallback, recorded like any failing
    // one.
    for (const value of ['oklab(0.5 1e200 0)', 'oklab(0.5 1e999 0)', 'oklch(0.5 1e200 0)', 'lab(50% 1e200 0)']) {
      const plan = check.frameLookPlan({ look: { bg: '#ffffff', text: value } });
      expect(plan.included, value).toEqual([]);
      expect(plan.css, value).toBe('');
      expect(plan.fallback, value).toEqual([{ group: 'base', ratio: null, why: 'text resolves to no finite colour; the 4.5:1 minimum is not met' }]);
      expect(blockFindings(fillSkeleton('.d-app {}'), { look: { bg: '#ffffff', text: value }, frameFallback: plan.fallback })).toEqual([]);
    }
  });

  it('scores the default surfaces of an incomplete surfaces group, and falls back when they fail', () => {
    // bg white, text #767676: the base passes (4.5:1), but with no surface and no subtle the frame paints its
    // defaults, 4% and 8% of the text into the background, at 4.3:1 and 4.1:1. Those mixes are scored, and
    // failing they take the same fallback as a filled group that fails: surfaces written as the background,
    // a frameFallback entry, and the edge. A lone surface, or a subtle left unresolved, is the same case.
    const FALLBACK = [{ group: 'secondary-surfaces', ratio: 4.1, why: 'text on surface is 4.3:1, text on subtle is 4.1:1; the 4.5:1 minimum is not met' }];
    const CSS = ':root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #767676;\n}';
    for (const look of [{ bg: '#ffffff', text: '#767676' }, { bg: '#ffffff', text: '#767676', surface: '#fafafa' }, { bg: '#ffffff', text: '#767676', surface: '#fafafa', subtle: 'unresolved' }]) {
      const plan = check.frameLookPlan({ look });
      expect(plan.included, JSON.stringify(look)).toEqual(['base', 'secondary-surfaces']);
      expect(plan.fallback, JSON.stringify(look)).toEqual(FALLBACK);
      expect(plan.css, JSON.stringify(look)).toBe(CSS);
      expect(blockFindings(withBlock(CSS), { look, frameFallback: FALLBACK }), JSON.stringify(look)).toEqual([]);
      const without = blockFindings(withBlock(CSS), { look });
      expect(without, JSON.stringify(look)).toHaveLength(1);
      expect(without[0]).toContain('the look record\'s frameFallback must name the groups the look\'s contrast leaves out');
    }
    // Default mixes that pass leave the group out with nothing recorded, and with no base there is nothing to mix.
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: '#171717' } })).toMatchObject({ css: ':root {\n  --bg: #ffffff; --text: #171717;\n}', included: ['base'], fallback: [] });
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: '#ffffff' } }).fallback.map((f) => f.group)).toEqual(['base']);
  });

  it('scores the muted text on the default surfaces that pass, as on filled ones', () => {
    // bg white, text #171717, no surface and no subtle: the default mixes (#f6f6f6 and #ececec) pass with the
    // text, so the block does not write them, but the page paints them. Muted #757575 is 4.6:1 on white and
    // under 4.5:1 on both mixes, so the secondary-text group falls back as any failing group does.
    const look = { bg: '#ffffff', text: '#171717', muted: '#757575', line: '#d4d4d4' };
    const FALLBACK = [{ group: 'secondary-text', ratio: 3.9, why: 'muted on surface is 4.2:1, muted on subtle is 3.9:1; the 4.5:1 minimum is not met' }];
    const CSS = ':root {\n  --bg: #ffffff; --text: #171717;\n}';
    const plan = check.frameLookPlan({ look });
    expect(plan).toMatchObject({ css: CSS, included: ['base'], fallback: FALLBACK });
    expect(blockFindings(withBlock(CSS), { look, frameFallback: FALLBACK })).toEqual([]);
    const without = blockFindings(withBlock(CSS), { look });
    expect(without).toHaveLength(1);
    expect(without[0]).toContain('the look record\'s frameFallback must name the groups the look\'s contrast leaves out');
    // A muted that passes on the defaults too is written with nothing recorded, and the surfaces stay unwritten.
    const passing = { ...look, muted: '#595959' };
    const CSS_PASS = ':root {\n  --bg: #ffffff; --text: #171717;\n  --muted: #595959; --line: #d4d4d4;\n}';
    expect(check.frameLookPlan({ look: passing })).toMatchObject({ css: CSS_PASS, included: ['base', 'secondary-text'], fallback: [] });
    expect(blockFindings(withBlock(CSS_PASS), { look: passing })).toEqual([]);
  });

  it('prints the expected block only with --frame-look, so copying that output into the page passes the recheck', () => {
    // references/propose.md, step 6: the block is copied from the --frame-look output. Every printed finding
    // escapes its newlines, so a finding never carries the block; the flag prints the block alone.
    const dir = path.join(tmp, `dcp-framelook-copy-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    const rev = path.join(dir, 'account-settings/r1');
    mkdirSync(rev, { recursive: true });
    const source = path.join(skill, 'assets/proposals/account-settings/r1');
    for (const name of ['proposal.html', 'look.json', 'CHOICE.md']) writeFileSync(path.join(rev, name), readText(path.join(source, name)));
    const page = path.join(rev, 'proposal.html');
    const without = readText(page).replace(/<style id="frame-look">[\s\S]*?<\/style>/, '');
    writeFileSync(page, without);
    const run = (argv) => {
      const out = [];
      const err = [];
      const code = check.main(argv, { log: (l) => out.push(l), error: (l) => err.push(l) });
      return { code, out, err };
    };
    const first = run([rev]);
    expect(first.code).toBe(1);
    expect(first.out.every((l) => !l.includes('\n')), 'every printed finding is one line').toBe(true);
    const missing = first.out.find((l) => l.startsWith('proposal.html: [frame-look] the frame-look block is missing'));
    expect(missing).toContain(PRINT_BLOCK);
    expect(missing).not.toContain(':root {');
    const plan = check.frameLookPlan(JSON.parse(readText(path.join(rev, 'look.json'))));
    const printed = run(['--frame-look', rev]);
    expect(printed).toEqual({ code: 0, out: [plan.css], err: [] });
    expect(plan.css.includes('\n')).toBe(true);
    writeFileSync(page, without.replace(/(<style id="frame">[\s\S]*?<\/style>)/, `$1\n<style id="frame-look">\n${printed.out[0]}\n</style>`));
    const again = run([rev]);
    expect(again.code).toBe(0);
    expect(again.out.at(-1)).toBe('clean: 0 findings');
    // A missing, invalid or blockless record is an input error with one short message and no block.
    const bad = (look, want) => {
      if (look === null) rmSync(path.join(rev, 'look.json'), { force: true });
      else writeFileSync(path.join(rev, 'look.json'), look);
      const r = run(['--frame-look', rev]);
      expect(r, String(look)).toEqual({ code: 2, out: [], err: [want] });
    };
    bad('{', '--frame-look: look.json is not valid JSON');
    bad(JSON.stringify({ look: [] }), '--frame-look: look.json is not a valid look record; check the revision folder for its findings');
    bad(JSON.stringify({ look: { 'nav-bg': '#1d2433' } }), '--frame-look: the look record generates no frame-look block; the page carries none');
    bad(null, '--frame-look: look.json is missing');
    expect(run(['--frame-look']).code).toBe(2);
    expect(run(['--frame-look', rev, rev]).code).toBe(2);
  });

  it('refuses an alpha past the range that is parsed in look.json, on the page beside it and for --frame-look', () => {
    // This skill's own record name: the record finding, the page finding and the --frame-look refusal of one revision
    // folder that holds look.json. The other values past the range are the shared test's below.
    const value = 'rgb(0 0 0 / 1e999)';
    const why = 'its alpha number is outside the range of numbers that is parsed';
    const dir = path.join(tmp, `dcp-unread-alpha-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    const rev = path.join(dir, 'notes/r1');
    mkdirSync(rev, { recursive: true });
    writeFileSync(path.join(rev, 'look.json'), JSON.stringify({ look: { bg: '#ffffff', text: value } }));
    writeFileSync(path.join(rev, 'proposal.html'), fillSkeleton(`.d-app { --d-bg: ${value}; }`));
    const lines = [];
    const code = check.main([rev], { log: (s) => lines.push(s), error: (s) => lines.push(s) });
    expect(lines, value).toContain(`proposal.html: [app-look] --d-bg is not a colour: ${why}`);
    expect(lines.join('\n'), value).toContain(`look.json: [record] look.text is not a colour: ${why};`);
    expect(code, value).toBe(1);
    const frame = [];
    expect(check.main(['--frame-look', rev], { log: (s) => frame.push(s), error: (s) => frame.push(s) }), value).toBe(2);
    expect(frame, value).toEqual(['--frame-look: look.json is not a valid look record; check the revision folder for its findings']);
  });

  it('never lets page text print a line that reads as the state or the summary', () => {
    // Every printed finding escapes its control characters, newlines included, so page text with newlines
    // (and the marker characters an earlier output honoured) quoted in a finding stays on its own line.
    const dir = path.join(tmp, `dcp-forge-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    const pageFolder = path.join(dir, 'account-settings');
    const rev = path.join(pageFolder, 'r1');
    mkdirSync(rev, { recursive: true });
    const source = path.join(skill, 'assets/proposals/account-settings/r1');
    for (const name of ['proposal.html', 'look.json', 'CHOICE.md']) writeFileSync(path.join(rev, name), readText(path.join(source, name)));
    const page = path.join(rev, 'proposal.html');
    const shown = readText(page);
    const forged = ['\u0002\nstate: awaiting\n\u0003', '\nclean: 0 findings\n', '\u0002\nclean: 0 findings\n\u0003', '\r\nstate: selected\r\n'];
    for (const text of forged) {
      const html = shown
        .replace('<h1', `<p>{{${text}}}</p><h1`)
        .replace('<div class="topbar">', `<div class="topbar" style="--bg: #fff${text}">`)
        .replace(/(<style id="frame-look">)/, `$1/* ${text} */`);
      writeFileSync(page, html);
      for (const target of [rev, page, pageFolder]) {
        const lines = [];
        check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
        const all = lines.join('\n').split(/\r\n|\r|\n/);
        // The check's own last lines: the state of a page folder, and the summary.
        const own = target === pageFolder ? 2 : 1;
        expect(all.length, `${JSON.stringify(text)} ${target}`).toBe(lines.length);
        expect(all.slice(0, -own).filter((l) => /^(state|clean):/.test(l)), `${JSON.stringify(text)} ${target}`).toEqual([]);
        expect(all.at(-1), `${JSON.stringify(text)} ${target}`).toMatch(/^\d+ finding\(s\)$/);
      }
    }
  });

  it('falls back with the base group, and the record names every group it takes with it', () => {
    // A failing base pair takes every other group with it: each is read against the base, so each is left
    // out with a null ratio, the frame draws in the system colours, and the record names them all.
    const dim = { ...FULL, bg: '#777776' };
    const plan = check.frameLookPlan({ look: dim });
    expect(plan.included).toEqual([]);
    expect(plan.css).toBe('');
    expect(plan.fallback).toEqual([
      { group: 'base', ratio: 3.9, why: 'text on bg is 3.9:1; the 4.5:1 minimum is not met' },
      { group: 'secondary-surfaces', ratio: null, why: 'left out with the base group, whose colour it is read against' },
      { group: 'secondary-text', ratio: null, why: 'left out with the base group, whose colour it is read against' },
      { group: 'status-ok', ratio: null, why: 'left out with the base group, whose colour it is read against' },
      { group: 'status-warn', ratio: null, why: 'left out with the base group, whose colour it is read against' },
      { group: 'status-info', ratio: null, why: 'left out with the base group, whose colour it is read against' },
      { group: 'status-danger', ratio: null, why: 'left out with the base group, whose colour it is read against' },
      { group: 'action', ratio: null, why: 'left out with the base group, whose colour it is read against' },
    ]);
    // With the full frameFallback list the page is clean (no block is welcome: nothing is included);
    // without it, the record disagrees and the page is a finding.
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: dim, frameFallback: plan.fallback })).toEqual([]);
    expect(blockFindings(fillSkeleton('.d-app {}'), { look: dim })).toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: ${JSON.stringify(plan.fallback)}`]);
  });

  it('reads a hex alpha as no colour, and a fully opaque 8 digit hex as one', () => {
    // 4 and 8 digit hex carry alpha: #04785780 paints over nothing, and #0788 is the 4 digit shape of the
    // same translucent colour. #047857ff is fully opaque and stays - written as the opaque #rrggbb the
    // block carries, never the record's text.
    for (const value of ['#04785780', '#0788']) {
      const plan = check.frameLookPlan({ look: { ...FULL, ok: value } });
      expect(plan.included, value).not.toContain('status-ok');
      expect(plan.css, value).not.toContain('ok:');
    }
    const opaque = check.frameLookPlan({ look: { ...FULL, ok: '#047857ff' } });
    expect(opaque.included).toContain('status-ok');
    expect(opaque.css).toContain('--ok: #047857;');
  });

  it('resolves the CSS Color 4 forms to the sRGB colour the spec gives, and writes it as #rrggbb', () => {
    // The leaf colour of the spec's own worked example (CSS Color 4, section 2, "Color Terminology"):
    // one colour stated in four notations, so every path of the resolver must land on one triple, the
    // conversion run by the formulas of section 19 (XYZ_to_lin_sRGB, lin_P3_to_XYZ, D50_to_D65,
    // Lab_to_XYZ, OKLab_to_XYZ) and each channel clipped into the sRGB gamut.
    const leaf = ['lch(51.2345% 21.2 130)', 'lab(51.2345% -13.6271 16.2401)', 'color(srgb 0.41587 0.503670 0.36664)', 'color(display-p3 0.43313 0.50108 0.37950)'];
    for (const value of leaf) {
      const plan = check.frameLookPlan({ look: { bg: value, text: '#000000' } });
      // Black on this green passes (4.8:1), but the frame's default surfaces, 4% and 8% of the text into the
      // background, do not: the surfaces fall back to the background with the text colour as their edge.
      expect(plan.css, value).toBe(':root {\n  --bg: #6a805d; --text: #000000;\n  --raise: #6a805d; --raise-2: #6a805d;\n  --surface-edge: #000000;\n}');
    }
    // hsl with the saturation and lightness as bare numbers is the modern form of section 7: "100% or
    // 100 is a fully-saturated, bright color", so hsl(120 100 50) is the lime the section's example
    // hsl(120deg 100% 50%) names.
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(120 100 50)' } }).css).toContain('--text: #00ff00;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(120deg 100% 50%)' } }).css).toContain('--text: #00ff00;');
    // The OkLCh values of sRGB blue and yellow that section 7 states, the hue standing where a hue
    // belongs, as the third channel. The section's triples are rounded to three decimals, so the
    // nearest sRGB colour the resolver computes from them is a byte off the pure hue.
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'oklch(0.452 0.313 264.1)' } }).css).toContain('--text: #0100ff;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'oklch(0.968 0.211 109.8)' } }).css).toContain('--text: #ffff01;');
    // A lab() colour of the section 9.3 examples, and a color(srgb-linear) red: linear light with no
    // gamma to undo (section 10.3).
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'lab(52.2345% 40.1645 59.9971)' } }).css).toContain('--text: #c65d06;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'color(srgb-linear 1 0 0)' } }).css).toContain('--text: #ff0000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'color(srgb 0.41587 0.503670 0.36664)' } }).css).toContain('--text: #6a805d;');
  });

  it('clips an out-of-sRGB colour channel by channel into the gamut the frame paints', () => {
    // The stated mapping, no gamut mapping: convert by the CSS Color 4 formulas, then clip each channel
    // to 0..1. color(display-p3 1.0844 0.43 0.1) is the out-of-gamut colour of the spec's own example
    // (section 2: it is out of gamut for a display that covers display-p3 and no more); oklch(1 0.4 30)
    // leaves the sRGB gamut in every direction but red.
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'color(display-p3 1.0844 0.43 0.1)' } }).css).toContain('--text: #ff5e00;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'oklch(1 0.4 30)' } }).css).toContain('--text: #ff3306;');
    // Parse-time clamps the spec states: Lab lightness over 100 clamps to white (section 9.3), a
    // negative chroma clamps to 0 and the colour reads as the grey its lightness names (section 9.4).
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'lab(150% 0 0)' } }).css).toContain('--text: #ffffff;');
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'oklch(0.5 -0.1 100)' } }).css).toContain('--text: #636363;');
  });

  it('rounds the rgb channels the way Chrome paints them', () => {
    // Half channels are real look values (rgb(100% 50% 0%) holds 127.5), and the block carries bytes,
    // so the rounding is the browser's, read off a headless Chromium canvas probe (the value painted
    // into an sRGB canvas and read back with getImageData; fillStyle and getComputedStyle agree):
    // 127.5 paints 128, 10.5 paints 11, 0.5 paints 1, 254.5 clips to 255. Round half up on the
    // clamped channel, and the hex is never a broken fraction like #ff7f.800.
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'rgb(100% 50% 0%)' } }).css).toContain('--text: #ff8000;');
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'rgb(10.5 0 0)' } }).css).toContain('--text: #0b0000;');
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'rgb(10.5, 0, 0)' } }).css).toContain('--text: #0b0000;');
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'rgb(0.5 0 0)' } }).css).toContain('--text: #010000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'rgb(254.5 0 0)' } }).css).toContain('--text: #ff0000;');
  });

  it('clamps the hsl saturation where Chrome clamps it, and clips the channels it leaves open', () => {
    // Read off headless Chromium (canvas fillStyle, getComputedStyle agreeing): a call whose
    // saturation and lightness are both percentages clamps the saturation at 100%, so hsl(15 150% 50%)
    // paints the #ff4000 of hsl(15 100% 50%); with a bare-number saturation or lightness the browser
    // does not clamp it and paints the over-running channels clipped: hsl(15 150 50) is #ff2000 (the
    // unclamped colour of hsl(15 150% 50%) with its blue channel clipped to 0), hsl(15 200 50) is
    // #ff0000, and an out-of-range lightness still paints black or white (hsl(15 150 150) is white).
    // A negative saturation clamps to 0 in every form (section 7), so hsl(15 -30 50) and hsl(15 -30% 50)
    // paint the grey #808080 of hsl(15 0 50), never the inverted hue a negative saturation carries; the
    // rgb row is the same clamp on a channel rgb always floors, read on white so the pair stands.
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 150% 50%)' } }).css).toContain('--text: #ff4000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15, 150%, 50%)' } }).css).toContain('--text: #ff4000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 150 50)' } }).css).toContain('--text: #ff2000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 150% 50)' } }).css).toContain('--text: #ff2000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 150 50%)' } }).css).toContain('--text: #ff2000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 200 50)' } }).css).toContain('--text: #ff0000;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 150 150)' } }).css).toContain('--text: #ffffff;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 -30 50)' } }).css).toContain('--text: #808080;');
    expect(check.frameLookPlan({ look: { bg: '#000000', text: 'hsl(15 -30% 50)' } }).css).toContain('--text: #808080;');
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'rgb(-0.5 0 0)' } }).css).toContain('--text: #000000;');
  });

  it('keeps the sign of a channel below zero through the sRGB transfer functions', () => {
    // lin_sRGB of section 19 reads the threshold and the curve on |c| and keeps the sign: a display-p3
    // channel of -0.5 linearizes to about -0.214, where a negative falling into the c / 12.92 branch
    // would give -0.0387. The probe paints color(display-p3 -0.5 0.2 0.1) as #003b1d, which is the
    // signed conversion followed by the channel clip into the sRGB gamut (the same #003b1d the fixed
    // formulas give, so the probe and the spec agree); with the sign dropped the block carried #003518.
    expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'color(display-p3 -0.5 0.2 0.1)' } }).css).toContain('--text: #003b1d;');
  });

  it('sends a translucent value of the new forms to the system colours with its group', () => {
    // An alpha below 1 (or 100%) resolves to no colour, whatever the form: the frame would paint it over
    // nothing, so the group it stands in falls back whole, with no frameFallback entry of its own.
    for (const value of ['oklch(0.7 0.1 200 / 0.5)', 'lab(50% 40 59 / 50%)', 'color(srgb 1 0 0 / 0.5)', 'color(display-p3 1 0 0 / 50%)']) {
      const plan = check.frameLookPlan({ look: { ...FULL, ok: value } });
      expect(plan.included, value).not.toContain('status-ok');
      expect(plan.fallback.find((e) => e.group === 'status-ok'), value).toBeUndefined();
    }
  });

  // The look values of the two design skills live in one file, scripts/page-values.mjs, the same byte for byte in
  // both: the same tests stand in both test sets and hold each declaration whose two copies used to differ.
  describe('the look values both design skills share', () => {
    const findings = (page, survey = null) => check.checkPage(page, { survey }).findings;
    const appLook = (key, value) => findings(fillSkeleton(`.d-app { --d-${key}: ${value}; }`)).filter((f) => f.startsWith(`[app-look] --d-${key} `));
    const notAColour = (key, value) => appLook(key, value).some((f) => f.startsWith(`[app-look] --d-${key} is not a colour`));
    const shared = () => import(pathToFileURL(path.join(skill, 'scripts/page-values.mjs')).href);

    it('reads the look kinds by their own keys alone (LOOK_KINDS)', async () => {
      const { LOOK_KINDS, lookValueFits } = await shared();
      expect([LOOK_KINDS.bg, LOOK_KINDS['mark-color'], LOOK_KINDS['h1-track'], LOOK_KINDS.font, LOOK_KINDS['h1-weight'], LOOK_KINDS['th-case']]).toEqual(['colour', 'colour', 'length', 'font family list', 'weight', 'text case']);
      // An inherited name names no kind, in the table and on the page.
      for (const key of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
        expect(lookValueFits(key, '#000000'), key).toBe(false);
        expect(appLook(key, '#000000'), key).toEqual([`[app-look] --d-${key} is not a property the drawing kit defines`]);
      }
    });

    it('refuses a colour number split from its unit, and a color() space word anywhere but first and alone', () => {
      for (const value of ['rgb(1 50 % 3)', 'hsl(30 deg 50% 50%)']) expect(notAColour('bg', value), value).toBe(true);
      expect(notAColour('bg', 'color(srgb 0.5 0 1e2)')).toBe(false);
      for (const value of ['color(0.5 srgb 0 0)', 'color(0.5 0 0 srgb)', 'color(srgb srgb 0 0 0)', 'color(srgb 0.5 srgb 0)']) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      expect(notAColour('bg', 'color(srgb 0.5 0 0)')).toBe(false);
    });

    it('holds an angle to the place of the hue, and a percentage out of the hue', () => {
      for (const value of ['oklch(50deg 0.1 30)', 'oklch(50% 10deg 30)', 'lch(50 20deg 30)', 'lab(50 20deg 30)', 'oklab(0.5deg 0.1 0)', 'rgb(10deg 0 0)', 'hsl(30 50deg 50%)', 'hsl(30 50% 50% / 10deg)', 'hsl(30% 50% 50%)', 'oklch(50% 0.1 30%)', 'lch(50% 20 30%)']) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      for (const value of ['hsl(30deg 50% 50%)', 'hsl(0.5turn 50% 50%)', 'oklch(50% 0.1 30rad)', 'lch(50% 20 30deg)', 'oklch(50% 0.1 30)', 'rgb(1 2 3 / 50%)']) {
        expect(notAColour('bg', value), value).toBe(false);
      }
    });

    it('takes a percentage alone beside a color-mix() colour', () => {
      for (const value of ['color-mix(in srgb, red 40, blue)', 'color-mix(in srgb, red none, blue)', 'color-mix(in srgb, red 40deg, blue)', 'color-mix(in srgb, 40% red, blue)']) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      for (const value of ['color-mix(in srgb, red 40%, blue)', 'color-mix(in srgb, #f00 40%, blue 60%)', 'color-mix(in srgb, rgb(1 2 3) 10%, blue)']) {
        expect(notAColour('bg', value), value).toBe(false);
      }
    });

    it('reads the legacy comma form and the color() form by their own rules', () => {
      const refused = [
        'rgb(10%, 20, 30)', 'rgb(10deg, 0, 0)', 'rgba(1, 2, 3, 10deg)', 'rgba(1, 2, 3, none)', 'hsl(30, 50, 50)', 'hsl(30, 50%, 50)', 'hsl(30%, 50%, 50%)',
        'hsl(none, 50%, 50%)', 'rgb(none, 0, 0)', 'lab(50, 20, 30)', 'oklch(0.5, 0.1, 30)', 'hsl(30, 50%, 50%, 1, 1)', 'hsl(30, 50% 50%)',
        'color(srgb, 0.5, 0, 0)', 'color(display-p3 0.5 0)', 'color(srgb 0.5 0 0 0)', 'color(srgb 0.5deg 0 0)', 'color(xyz 0.5 0 0)', 'color(srgb 0.5 0 0 / srgb)',
      ];
      const taken = ['rgb(10, 20, 30)', 'rgb(10%, 20%, 30%)', 'rgba(1, 2, 3, 0.5)', 'rgba(1, 2, 3, 100%)', 'hsl(30, 50%, 50%)', 'hsl(30deg, 50%, 50%)', 'hsla(30, 50%, 50%, 1)', 'color(srgb 50% none 0)', 'color(srgb-linear 0.5 0 0 / 50%)', 'color(display-p3 0.5 0 0)'];
      for (const value of refused) {
        expect(notAColour('bg', value), value).toBe(true);
      }
      for (const value of taken) {
        expect(notAColour('bg', value), value).toBe(false);
      }
    });

    it('reads every look kind through one table of shapes (lookValueFits)', async () => {
      const { lookValueFits } = await shared();
      expect(lookValueFits('bg', 'RGB(1 2 3)')).toBe(true);
      expect(lookValueFits('bg', 'CurrentColor')).toBe(true);
      expect(lookValueFits('bg', '#fff ')).toBe(false);
      expect(lookValueFits('bg', ' \t#fff\n')).toBe(true);
      expect(lookValueFits('h1-track', 'normal')).toBe(true);
      expect(lookValueFits('h1', 'normal')).toBe(false);
      expect(lookValueFits('font', "Inter, 'Segoe UI', sans-serif")).toBe(true);
      expect(lookValueFits('h1-weight', '700')).toBe(true);
      expect(lookValueFits('th-case', 'lowercase')).toBe(false);
    });

    it('refuses a number past the range that is parsed in the look record, on the page and in the frame plan alike', async () => {
      // The resolver reads an alpha, a hue, or an hsl() saturation or lightness past the largest number that is
      // parsed as no number at all, so the value is no colour in the record, on the page and in the frame plan,
      // each finding naming the place. A finite alpha over 1 and an infinite channel the resolver clamps or
      // records stay colours.
      const { lookValueFits, lookValueWhy } = await shared();
      const { tmpdir } = await import('node:os');
      const { realpathSync } = await import('node:fs');
      const cases = [
        ['rgb(0 0 0 / 1e999)', 'alpha'], ['rgb(0 0 0 / 1e999%)', 'alpha'], ['rgb(0 0 0 / -1e999)', 'alpha'], ['rgba(30, 0, 0, 1e999)', 'alpha'],
        ['hsl(0, 30%, 10%, 1e999)', 'alpha'], ['oklch(0.2 0.1 30 / 1e999)', 'alpha'], ['lab(10 0 0 / 1E999)', 'alpha'], ['color(srgb 0 0 0 / 1e309)', 'alpha'],
        ['hsl(1e999 50% 50%)', 'hue'], ['hsl(1e308turn 50% 50%)', 'hue'], ['oklch(0.5 0.1 1e309)', 'hue'], ['lch(50 20 1e999deg)', 'hue'],
        ['hsl(0 1e999 50)', 'saturation'], ['hsl(0 50% 1e999%)', 'lightness'],
      ];
      const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'unread-number-'));
      try {
        for (const [value, place] of cases) {
          const why = `its ${place} number is outside the range of numbers that is parsed`;
          expect(appLook('bg', value), value).toEqual([`[app-look] --d-bg is not a colour: ${why}`]);
          const dir = path.join(root, String(cases.findIndex((c) => c[0] === value)), 'notes', 'r1');
          mkdirSync(dir, { recursive: true });
          writeFileSync(path.join(dir, 'look.json'), JSON.stringify({ look: { bg: '#ffffff', text: value } }));
          const lines = [];
          check.main([dir], { log: (s) => lines.push(s), error: (s) => lines.push(s) });
          expect(lines.join('\n'), value).toContain(`look.json: [record] look.text is not a colour: ${why};`);
          const frame = [];
          expect(check.main(['--frame-look', dir], { log: (s) => frame.push(s), error: (s) => frame.push(s) }), value).toBe(2);
          expect(frame, value).toEqual(['--frame-look: look.json is not a valid look record; check the revision folder for its findings']);
          expect(check.frameLookPlan({ look: { bg: '#ffffff', text: value } }), value).toMatchObject({ css: '', included: [], fallback: [] });
          expect([lookValueFits('text', value), lookValueWhy('text', value)], value).toEqual([false, why]);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
      for (const value of ['rgb(0 0 0 / 1e200)', 'rgb(0 0 0 / 1e308)', 'hsl(1e300 50% 50%)', 'rgb(1e999 0 0)', 'color(srgb 1e999 0 0)', 'oklab(0.5 1e999 0)', 'color-mix(in srgb, red, blue)']) {
        expect([lookValueFits('text', value), lookValueWhy('text', value)], value).toEqual([true, null]);
        expect(appLook('bg', value), value).toEqual([]);
      }
      // In the frame plan a finite alpha over 1 is clamped to 1, an opaque colour, and a surface past the range names
      // no colour, which leaves the surfaces to the frame's default mixes (they pass here).
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'rgb(0 0 0 / 1e200)' } }).css).toBe(':root {\n  --bg: #ffffff; --text: #000000;\n}');
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: 'rgb(255 255 255 / 1e999)', subtle: '#eeeeee' } })).toMatchObject({ css: ':root {\n  --bg: #ffffff; --text: #111111;\n}', included: ['base'], fallback: [] });
      // A value refused for another reason names none.
      expect(lookValueWhy('text', 'hsl(30% 50% 50%)')).toBeNull();
      expect(lookValueWhy('h1', 'rgb(0 0 0 / 1e999)')).toBeNull();
    });

    it('returns the surface edge it writes beside the block (frameLookPlan)', () => {
      const faint = check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: '#fefefe', subtle: '#000000', muted: '#595959', line: '#eeeeee' } });
      expect(faint.surfaceEdge).toBe('#111111');
      expect(faint.css).toBe(':root {\n  --bg: #ffffff; --text: #111111;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --muted: #595959; --line: #eeeeee;\n  --surface-edge: #111111;\n}');
      const shown = check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: '#111111', subtle: '#111111', muted: '#595959', line: '#333333' } });
      expect(shown.surfaceEdge).toBe('#333333');
      expect(shown.css.endsWith('\n  --surface-edge: #333333;\n}')).toBe(true);
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: '#111111', surface: '#f5f5f5', subtle: '#ececec' } }).surfaceEdge).toBeNull();
      expect(check.frameLookPlan({ look: {} }).surfaceEdge).toBeNull();
    });
  });

  // The colour alignment of the two design skills (frontx-design-proposal and design-choice-page): the same
  // tests stand in both test sets, so the two checkers read every input below the same way.
  describe('the colour reading both design skills share', () => {
    const findings = (page, survey = null) => check.checkPage(page, { survey }).findings;
    const notAColour = (key, value) => findings(fillSkeleton(`.d-app { --d-${key}: ${value}; }`)).some((f) => f.startsWith(`[app-look] --d-${key} is not a colour`));

    it('records a group whose conversion overflows in frameFallback, with a null ratio, never silently', () => {
      // A value that parses but whose conversion overflows has no finite channel: the group is never written,
      // and the record names it like a failing group, with the key that resolves to no finite colour.
      for (const value of ['oklab(0.5 1e200 0)', 'oklch(0.5 1e200 0)', 'lab(50% 1e200 0)']) {
        const base = check.frameLookPlan({ look: { bg: '#ffffff', text: value } });
        expect(base, value).toMatchObject({ css: '', included: [], fallback: [{ group: 'base', ratio: null, why: 'text resolves to no finite colour; the 4.5:1 minimum is not met' }] });
        // In the surfaces the fallback paints them with the background and draws the edge, as for a failing pair.
        const look = { bg: '#ffffff', text: '#171717', surface: value, subtle: '#ededed' };
        const surfaces = check.frameLookPlan({ look });
        expect(surfaces.fallback, value).toEqual([{ group: 'secondary-surfaces', ratio: null, why: 'surface resolves to no finite colour; the 4.5:1 minimum is not met' }]);
        expect(surfaces.css, value).toBe(':root {\n  --bg: #ffffff; --text: #171717;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #171717;\n}');
        expect(blockFindings(withBlock(surfaces.css), { look, frameFallback: surfaces.fallback }), value).toEqual([]);
        expect(blockFindings(withBlock(surfaces.css), { look }), value).toEqual([`[frame-look] the look record's frameFallback must name the groups the look's contrast leaves out: [{"group":"secondary-surfaces","ratio":null,"why":"surface resolves to no finite colour; the 4.5:1 minimum is not met"}]`]);
      }
      // An infinite channel the conversion clips is a colour, and a hue or a saturation that is no finite
      // number names none: neither is an overflow of the conversion.
      expect(check.frameLookPlan({ look: { bg: '#000000', text: 'color(srgb-linear 1e999 0 0)' } }).css).toContain('--text: #ff0000;');
      expect(check.frameLookPlan({ look: { bg: '#000000', text: 'rgb(1e999 0 0)' } }).css).toContain('--text: #ff0000;');
      for (const value of ['hsl(0 1e999 50)', 'hsl(0 50% 1e999%)', 'hsl(1e999 50% 50%)']) {
        expect(check.frameLookPlan({ look: { bg: '#ffffff', text: value } }), value).toMatchObject({ css: '', included: [], fallback: [] });
      }
    });

    it('refuses a percentage in the hue, in the look check and in the frame alike', () => {
      // A hue is a number or an angle (CSS Color 4, 7, 9.3, 9.4), never a percentage.
      for (const value of ['hsl(30% 50% 50%)', 'hsla(30% 50% 50% / 1)', 'hsl(30%, 50%, 50%)', 'oklch(50% 0.1 30%)', 'lch(50% 20 30%)']) {
        expect(notAColour('bg', value), value).toBe(true);
        expect(check.frameLookPlan({ look: { bg: '#ffffff', text: value } }), value).toMatchObject({ css: '', included: [], fallback: [] });
      }
      // The same hue as a number or an angle stays a colour.
      for (const value of ['hsl(30 50% 50%)', 'hsl(30deg 50% 50%)', 'oklch(50% 0.1 30)', 'oklch(50% 0.1 30deg)', 'lch(50% 20 30deg)']) {
        expect(notAColour('bg', value), value).toBe(false);
      }
      expect(check.frameLookPlan({ look: { bg: '#ffffff', text: 'oklch(50% 0.1 30deg)' } }).css).toContain('--text: #944b40;');
    });

    it('reads the color-mix() interpolation method as CSS Color 4 and 5 write it', () => {
      // in <rectangular space> | in <polar space> [shorter | longer | increasing | decreasing] hue: the hue
      // method only after one of the four polar spaces (hsl, hwb, lch, oklch), and "hue" after the method.
      const valid = [
        'color-mix(in srgb, red, blue)', 'color-mix(in oklab, red 40%, blue)', 'color-mix(in oklch, red, blue)',
        'color-mix(in oklch longer hue, red 40%, blue)', 'color-mix(in oklch longer hue, red, blue)', 'color-mix(in hsl shorter hue, red, blue)',
        'color-mix(in lch increasing hue, red, blue)', 'color-mix(in hwb decreasing hue, red, blue)',
      ];
      const invalid = [
        'color-mix(in longer, red, blue)', 'color-mix(in hue, red, blue)', 'color-mix(in shorter hue, red, blue)', 'color-mix(in, red, blue)',
        'color-mix(in srgb longer hue, red, blue)', 'color-mix(in oklab longer hue, red, blue)', 'color-mix(in display-p3 increasing hue, red, blue)',
        'color-mix(in oklch longer, red, blue)', 'color-mix(in oklch hue, red, blue)', 'color-mix(in oklch hue longer, red, blue)',
        'color-mix(in oklch longer hue hue, red, blue)', 'color-mix(in oklch longer longer hue, red, blue)', 'color-mix(oklch longer hue, red, blue)',
        'color-mix(in srgb, longer, blue)', 'color-mix(in srgb, red, hue)',
      ];
      for (const value of valid) expect(notAColour('ok', value), value).toBe(false);
      for (const value of invalid) expect(notAColour('ok', value), value).toBe(true);
      // A mix is no colour the frame paints: its group is left out whole, with nothing recorded.
      expect(check.frameLookPlan({ look: { ...FULL, ok: 'color-mix(in oklch longer hue, red, blue)' } })).toMatchObject({ fallback: [] });
      expect(check.frameLookPlan({ look: { ...FULL, ok: 'color-mix(in oklch longer hue, red, blue)' } }).included).not.toContain('status-ok');
    });

    it('takes only a percentage beside a color-mix() colour', () => {
      // CSS Color 5, 3.1: a mix part is a colour with an optional <percentage>; a bare number or "none"
      // there is no mix a browser paints.
      for (const value of ['color-mix(in srgb, red 40%, blue)', 'color-mix(in srgb, red, blue 60%)', 'color-mix(in srgb, red 40%, blue 60%)', 'color-mix(in srgb, red 0%, blue)']) {
        expect(notAColour('ok', value), value).toBe(false);
      }
      for (const value of ['color-mix(in srgb, red 40, blue)', 'color-mix(in srgb, red none, blue)', 'color-mix(in srgb, red, blue 60)', 'color-mix(in srgb, red, blue none)', 'color-mix(in srgb, red 40deg, blue)']) {
        expect(notAColour('ok', value), value).toBe(true);
      }
    });

    it('refuses a CSS escape in a style attribute, whatever it spells', () => {
      // A browser resolves the escape before it reads the declaration, so the guard does not decode it: a
      // backslash anywhere in the attribute is the finding, in a property name or a value alike.
      const styled = (style) => blockFindings(withBlock(FULL_CSS).replace('<div class="topbar">', `<div class="topbar" style="${style}">`), { look: FULL });
      for (const style of ['--b\\67: blue', '--note-te\\78t: red', 'color-sch\\65me: dark', 'font-family: a\\62 c', '--d-b\\67: red']) {
        expect(styled(style), style).toEqual([`[frame-look] ${style} holds a backslash or "/*" in a style attribute; a style attribute carries no CSS escape and no comment`]);
      }
    });

    it('counts a why reason on a page written without spaces as the other minimums do', () => {
      // A why comment of a language written without spaces is counted by its characters, as every other
      // minimum of such a page is: ten characters are enough, four are not.
      const page = (why) => fillSkeleton(`.d-app { --d-bg: #ffffff; /* why: ${why} */ }`).replace('<html lang="en">', '<html lang="ja">');
      const about = (why) => findings(page(why), { look: { bg: '#fefefe' } }).filter((f) => f.startsWith('[app-look] --d-bg '));
      expect(about('仕様書の配色ファイルを読んだ値')).toEqual([]);
      expect(about('仕様書の')).toHaveLength(1);
      expect(about('read from the theme file')).toEqual([]);
      expect(about('the theme')).toHaveLength(1);
      // On a page written with spaces the same unspaced reason is one word.
      expect(findings(fillSkeleton('.d-app { --d-bg: #ffffff; /* why: 仕様書の配色ファイルを読んだ値 */ }'), { look: { bg: '#fefefe' } }).filter((f) => f.startsWith('[app-look] --d-bg '))).toHaveLength(1);
    });

    it('trims the app-look block of ASCII white space alone at its boundary', () => {
      // A no-break space before the selector or after the closing brace is part of the rule to a browser,
      // which then drops it: the block is no .d-app rule. ASCII white space folds away.
      const shape = (appLook) => findings(fillSkeleton(appLook)).filter((f) => f.startsWith('[frame] the app-look block must be one .d-app'));
      expect(shape('\u00a0.d-app { --d-bg: #ffffff; }')).toHaveLength(1);
      expect(shape('.d-app { --d-bg: #ffffff; }\u00a0')).toHaveLength(1);
      expect(shape(' \t.d-app { --d-bg: #ffffff; }\n ')).toEqual([]);
    });

    it('reads each single-quoted string of the app-look block as written: on one line, letters, digits, space, "-", "_" and "." alone', () => {
      // The comment cut does not know strings: a "/*" inside a font name hid from the check CSS a browser applies.
      // X1 sets --bg on .d-app; X2 closes the rule, paints :root red and hides the page. The string is not read
      // further: whatever it holds beyond the allowed characters is a finding.
      const quoteFindings = (appLook) => findings(fillSkeleton(appLook)).filter((f) => f.startsWith('[frame] app-look opens a single quote') || f.startsWith('[frame] app-look quotes '));
      const quotes = (s) => `[frame] app-look quotes ${JSON.stringify(s)}; between single quotes write only a font name of letters, digits, spaces, "-", "_" and "."`;
      const opens = (s) => `[frame] app-look opens a single quote it does not close on the same line: ${JSON.stringify(s)}; write a font name as 'Inter', both quotes on one line`;
      const rest = 'ui-sans-serif, system-ui, sans-serif';
      const x1 = `.d-app {\n  --d-font: 'Inter/*', x; --bg: red; --d-font: '*/', ${rest};\n}`;
      const x2 = `.d-app {\n  --d-font: 'Inter/*', x; } :root { --bg: red; } body { display: none; } .d-app { --d-font: '*/', ${rest};\n}`;
      expect(quoteFindings(x1)).toEqual([quotes("'Inter/*'"), quotes("'*/'")]);
      expect(quoteFindings(x2)).toEqual([quotes("'Inter/*'"), quotes("'*/'")]);
      // A quote left open ends at the line break, as in CSS; the next line is read afresh.
      expect(quoteFindings(`.d-app {\n  --d-font: 'Inter, ${rest};\n  --d-bg: #ffffff;\n}`)).toEqual([opens(`'Inter, ${rest};\n  --d-bg: #ffffff;`.slice(0, 40))]);
      for (const [name, css] of [[';', "'In;ter'"], ['{ and }', "'In{ter}'"], ['/* and */', "'In/*ter*/'"]]) {
        expect(quoteFindings(`.d-app {\n  --d-font: ${css}, ${rest};\n  --d-bg: #ffffff;\n}`), name).toEqual([quotes(css)]);
      }
      // Every font name the templates, the worked examples and the tests of both skills write passes the [frame]
      // rules, and so do a name in letters of another script and one with a dot (the font list kind is a check of its own).
      for (const font of ['Inter', "'Inter'", "'Segoe UI'", "'SF Pro Text'", "'JetBrains Mono'", "'SF Mono'", "'Kitlinksecret'", "'Fitting Font'", "'メイリオ'", "'Font_2.1-x'"]) {
        expect(findings(fillSkeleton(`.d-app {\n  --d-font: ${font}, ${rest};\n}`)).filter((f) => f.startsWith('[frame]')), font).toEqual([]);
      }
    });

    it('reads the whole --d-font value as one font family list: names split by commas, unquoted or in single quotes', () => {
      // One rule for the value (fontFamilyList): each name unquoted or in single quotes, of letters, digits, spaces,
      // "-" and "_", and a "." inside quotes only; no empty name, no name of spaces alone, no two commas in a row.
      // The quote scan above guards the block as written; this rule guards the value, in the [frame] declaration
      // check and in the font list kind alike. Combining marks are no letters here, so a name that needs one is a finding.
      // An unquoted name starts as a CSS identifier does (not a digit, a hyphen and a digit, or a lone hyphen); quoted, it may.
      const fontFindings = (value) => findings(fillSkeleton(`.d-app {\n  --d-font: ${value};\n}`)).filter((f) => f.startsWith('[frame]') || f.startsWith('[app-look] --d-font'));
      const NOT_A_LIST = "[app-look] --d-font is not a font family list (a name that starts with a digit or a hyphen goes in single quotes: '2Font')";
      for (const value of ["'Inter', ui-sans-serif, system-ui, sans-serif", "'メイリオ', sans-serif", "'Font_2.1-x', sans-serif", "'Segoe UI', 'SF Pro Text', sans-serif", "'JetBrains Mono', 'SF Mono', monospace", "'Kitlinksecret', 'Fitting Font'", 'Segoe UI, sans-serif', 'Inter', "'2Font', sans-serif", "'-1x', sans-serif", '-x, sans-serif', 'Font2, sans-serif']) {
        expect(fontFindings(value), value).toEqual([]);
      }
      for (const value of ["'', sans-serif", "'Inter', , sans-serif", 'Inter,, sans-serif', "'   ', sans-serif", '   , sans-serif', 'Font.1, sans-serif', "'Cafe\u0301', sans-serif", 'Inter,', '2Font, sans-serif', '-1x, sans-serif', '-, sans-serif']) {
        expect(fontFindings(value), JSON.stringify(value)).toContain(NOT_A_LIST);
      }
      // With a quote in the value the [frame] declaration check reads the same rule.
      for (const value of ["'', sans-serif", "'Inter', , sans-serif", "'   ', sans-serif", "'Cafe\u0301', sans-serif", "'Inter', Font.1"]) {
        expect(fontFindings(value).some((f) => f.startsWith('[frame] app-look declares ')), JSON.stringify(value)).toBe(true);
      }
    });

    it('writes --surface-edge on its own last line of the block', () => {
      const look = { bg: '#ffffff', text: '#767676', surface: '#fafafa', subtle: '#f4f4f4' };
      const plan = check.frameLookPlan({ look, colorScheme: 'light' });
      expect(plan.css).toBe(':root {\n  color-scheme: light;\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --surface-edge: #767676;\n}');
      expect(blockFindings(withBlock(plan.css), { look, colorScheme: 'light', frameFallback: plan.fallback })).toEqual([]);
      const lined = check.frameLookPlan({ look: { ...look, muted: '#595959', line: '#8c8c8c' } });
      expect(lined.css).toBe(':root {\n  --bg: #ffffff; --text: #767676;\n  --raise: #ffffff; --raise-2: #ffffff;\n  --muted: #595959; --line: #8c8c8c;\n  --surface-edge: #8c8c8c;\n}');
    });
  });

  // A name read from a page, a record or a logo is looked up in a table with no prototype, or by its own keys alone:
  // the inherited names constructor, toString, __proto__ and hasOwnProperty answer as a name the table does not hold,
  // never as a value of Object.prototype and never with a throw. The same tests stand in both test sets.
  describe('the names both design skills look up by their own keys', () => {
    const INHERITED = ['constructor', 'toString', '__proto__', 'hasOwnProperty'];
    const values = () => import(pathToFileURL(path.join(skill, 'scripts/page-values.mjs')).href);
    const findings = (page, survey = null) => check.checkPage(page, { survey }).findings;
    const dirs = [];
    afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

    it('gives an svg element name and an svg attribute name the answer of a name the tables do not hold', async () => {
      const { svgName, safeSvgValue } = await values();
      expect(svgName('lineargradient')).toBe('linearGradient');
      for (const name of INHERITED) {
        expect(svgName(name), name).toBe(name);
        for (const value of ['x(1)', 'url(#a)', 'rgb(0 0 0)', '#000']) {
          expect(safeSvgValue(name, value), `${name}=${value}`).toBe(safeSvgValue('no-such-attribute', value));
        }
      }
    });

    it('names an svg element called constructor in the finding of an end tag that does not close it, run as a command', () => {
      // Its real path: the check does not follow a link on the way, and the system's temporary folder may be one.
      const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'fx-names-')));
      dirs.push(dir);
      const page = path.join(dir, 'page.html');
      writeFileSync(page, '<svg><constructor></b></svg>');
      const run = spawnSync(process.execPath, [path.join(skill, 'scripts/check-proposal.mjs'), page], { encoding: 'utf8' });
      const out = `${run.stdout}${run.stderr}`;
      expect(out).toContain('the end tag </b> inside <constructor> does not close it; close <constructor> with /> or </constructor> before </b>');
      expect(out).not.toContain('native code');
    });

    it('checks an attribute of an inlined logo named by an inherited name like any other name', () => {
      const page = readFileSync(path.join(skill, 'assets/proposals/docs-redesign/r1/proposal.html'), 'utf8');
      const marks = (attr) => {
        const after = page.replace('<path d="M10 10h12v12H10z"/></symbol>', `<path d="M10 10h12v12H10z" ${attr}="x"/></symbol>`);
        expect(after, attr).not.toBe(page);
        return findings(after).filter((f) => f.startsWith('[mark]'));
      };
      const unknown = (name) => [`[mark] the logo definition (svg.brand-defs) carries the attribute ${name}, which an inlined mark may not`];
      expect(marks('nosuchname')).toEqual(unknown('nosuchname'));
      // Attribute names are read in lower case, as a browser reads them.
      for (const name of INHERITED) expect(marks(name), name).toEqual(unknown(name.toLowerCase()));
    });

    it('reads a --d- name of the page against the look record by the record\'s own keys alone', () => {
      const own = (key) => findings(fillSkeleton(`.d-app { --d-${key}: #000000; }`), { look: { bg: '#ffffff' } }).filter((f) => f.includes(`--d-${key} `));
      expect(own('nosuchname').some((f) => /^\[app-look\] --d-nosuchname is not in /.test(f))).toBe(true);
      for (const name of INHERITED) expect(own(name), name).toEqual(own('nosuchname').map((f) => f.replaceAll('nosuchname', name)));
    });
  });
});

describe('the placement check on a hostile page', () => {
  // The placement check reads the parsed nodes: the frame-look block's own opening tag must start where the
  // frame block's closing tag ends, with only white space between, so neither a decoy tag in an attribute value or
  // a comment nor the spelling of the real opening tag changes the answer. A page that repeats the frame block's
  // opening tag with no closing tag in reach (in a comment, say) made the unanchored regex of the first reading
  // backtrack over every repeat, and the work grew with the square of the page's size; the read is one slice now.
  it('takes a correctly placed block whatever the spelling of its opening tag', () => {
    // A browser reads <STYLE id='frame-look'> and <style id=frame-look> as the same block; the regex of the
    // earlier reading took only <style id="frame-look" and gave a placement finding for a block in its place.
    const folder = path.join(skill, 'assets/proposals/account-settings/r1');
    const base = readFileSync(path.join(folder, 'proposal.html'), 'utf8');
    const survey = JSON.parse(readFileSync(path.join(folder, 'look.json'), 'utf8'));
    const findings = (page) => check.checkPage(page, { survey, html: page }).findings;
    expect(findings(base)).toEqual([]);
    const MISPLACED = '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block';
    for (const tag of ["<STYLE id='frame-look'>", '<style id=frame-look>', '<style\n  id = "frame-look" >']) {
      expect(base.split('<style id="frame-look">')).toHaveLength(2);
      const page = base.replace('<style id="frame-look">', tag);
      expect(findings(page), tag).toEqual([]);
      // The same block moved after the draw block is still out of place.
      const block = /<style id="frame-look">[^<]*<\/style>\n?/.exec(base)[0];
      const moved = base.replace(block, '').replace('</head>', `${block.replace('<style id="frame-look">', tag)}</head>`);
      expect(findings(moved), tag).toContain(MISPLACED);
    }
  });

  it('checks the placement in time linear in the page size, with a page of repeated frame openers', { timeout: 30_000 }, () => {
    const base = readText(path.join(skill, 'assets/proposals/account-settings/r1/proposal.html'));
    expect(base.includes('<style id="frame-look">')).toBe(true);
    const hostile = base.replace('<style id="frame-look">', `<!--${'<style id="frame">'.repeat(100000)}--><style id="frame-look">`);
    // A look with the base pair: the block is read against a record that fills groups, so the placement check runs.
    const survey = { look: { bg: '#ffffff', text: '#171717' } };
    const started = Date.now();
    const found = check.checkPage(hostile, { survey, html: hostile }).findings;
    const taken = Date.now() - started;
    expect(found).toContain('[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block');
    // The page (about 1.7 MB, a hundred thousand openers) checks in seconds; the quadratic reading took minutes.
    expect(taken, `${taken} ms for ${hostile.length} bytes of page`).toBeLessThan(10_000);
  });

  it('is not fooled by a decoy frame block inside an attribute value', () => {
    // The decoy satisfies an indexOf of the opening tag and an indexOf of the closing tag, so the old
    // read placed the block right after a frame block that is not there; the real frame-look block sits
    // at the end of the body, and the placement finding must name it. The page is built by replacing the
    // real block with its own full text, never by a lazy regex over the whole page: the lazy
    // `/<style id="frame-look">[\s\S]*?<\/style>/` started its match at the decoy inside the attribute
    // value and ran to the real block's closing tag, deleting the real block and leaving the page
    // malformed, so the finding came from the mangled page and not from the decoy (item 11 of
    // ocr-palette-149-r2).
    const decoy = `<html lang="en" data-x='<style id="frame"></style><style id="frame-look">'>`;
    const realBlock = `<style id="frame-look">\n${FULL_CSS}\n</style>`;
    // A correctly placed block beside the decoy: the decoy changes nothing, no finding (the case the old
    // test never had).
    expect(blockFindings(withBlock(FULL_CSS).replace('<html lang="en">', decoy), { look: FULL })).toEqual([]);
    // The real block moved to the end of the body: the placement finding, with the decoy and without it.
    const moveBlockToEnd = (page) => page.replace(realBlock, '').replace('</body>', `${realBlock}\n</body>`);
    const withDecoy = moveBlockToEnd(withBlock(FULL_CSS).replace('<html lang="en">', decoy));
    expect(blockFindings(withDecoy, { look: FULL })).toEqual([
      '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block',
    ]);
    const plain = moveBlockToEnd(withBlock(FULL_CSS));
    expect(blockFindings(plain, { look: FULL })).toEqual([
      '[frame-look] the frame-look block does not stand right after the frame block; place it between the frame and the draw block',
    ]);
    // Both pages are whole: each still carries exactly one frame-look block, and the moved block is
    // found by its full text where the move put it.
    expect((withDecoy.match(new RegExp(realBlock.replaceAll(/[$()*+.?[\\\]^{|]/g, '\\$&'), 'g')) ?? []).length).toBe(1);
    expect((plain.match(new RegExp(realBlock.replaceAll(/[$()*+.?[\\\]^{|]/g, '\\$&'), 'g')) ?? []).length).toBe(1);
  });
});

describe('the shape of the skill folder', () => {
  it('holds only the declared folders and files', () => {
    expect(readdirSync(skill).sort()).toEqual(['README.md', 'SKILL.md', 'assets', 'references', 'scripts', 'templates']);
    expect(readdirSync(path.join(skill, 'templates')).sort()).toEqual(['CHOICE.md', 'draw', 'proposal.html']);
    expect(readdirSync(path.join(skill, 'templates/draw')).sort()).toEqual(['blocks.html', 'draw.css']);
    expect(readdirSync(path.join(skill, 'scripts')).sort()).toEqual(['check-proposal.mjs', 'link-guard.mjs', 'page-values.mjs']);
    expect(readdirSync(path.join(skill, 'references')).sort()).toEqual(['drawing-kit.md', 'look.md', 'page-parts.md', 'propose.md', 'record.md', 'revise.md']);
  });

  it('names every references, templates and scripts file in the SKILL.md map', () => {
    const skillMd = readText(path.join(skill, 'SKILL.md'));
    for (const rel of ownFiles()) {
      if (rel.startsWith('references/') || rel.startsWith('templates/') || rel.startsWith('scripts/')) {
        expect(skillMd.includes(`\`${rel}\``), `${rel} is not in the SKILL.md map`).toBe(true);
      }
    }
  });

  it('resolves every path in its md files inside the skill', () => {
    // One traversal, assets included: the records under assets/proposals are md files of the
    // skill like the references are, and the selected record beside the revisions is one of them.
    const mdFiles = ownFiles().filter((f) => f.endsWith('.md'));
    expect(mdFiles).toContain('assets/proposals/team-tasks/CHOICE.selected.md');
    for (const rel of mdFiles) {
      for (const target of readText(path.join(skill, rel)).matchAll(/`([^`\n]*\/[^`\n]+)`/g)) {
        const t = target[1];
        // A revision folder (r2/CHOICE.md, r<n+1>/proposal.html) lies in the project's record, not in the skill.
        if (/^[\w.]+@|^https?:|^\{\{|^r(?:\d|<n)|^[A-Z][\w-]*\.md$|^DESIGN-PATTERNS\.md$/.test(t)) continue;
        if (!/\.(md|mjs|css|html|json)$/.test(t)) continue;
        // Paths in the skill's md files are relative to the skill folder (SKILL.md: paths are
        // relative to this skill's directory), so the target is resolved there and must be shipped.
        const resolved = path.resolve(skill, t);
        expect(resolved.startsWith(skill + path.sep), `${rel} points at ${t}, outside the skill`).toBe(true);
        expect(existsSync(resolved), `${rel} points at ${t}, which the skill does not ship`).toBe(true);
      }
    }
  });

  it('keeps its front matter values parseable by a strict YAML reader', () => {
    const front = readText(path.join(skill, 'SKILL.md')).match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    expect(front, 'SKILL.md has no front matter').not.toBe('');
    // The version sits under metadata: as the agent-skills spec reads it, and a key with no
    // value opens that nested mapping; its indented keys are checked like top-level ones.
    expect(front, 'the version does not sit under metadata:').toMatch(/(^|\n)metadata:\n  version: \S/);
    for (const line of front.split('\n')) {
      if (/^[\w-]+:$/.test(line)) continue;
      const [, key, value] = line.trim().match(/^([\w-]+): (.*)$/) ?? [];
      expect(key, `front matter line is not of the form key: value: ${line}`).toBeTruthy();
      if (/^(['"]).*\1$/.test(value)) continue;
      expect(value.includes(': '), `${key}: a plain value may not contain ": " (wrap it in quotes): ${value}`).toBe(false);
      expect(/^[&*!|>%@\[{`]/.test(value), `${key}: a plain value may not start with a YAML indicator: ${value}`).toBe(false);
    }
  });

  it('keeps the SKILL.md at 60 lines or fewer', () => {
    expect(readText(path.join(skill, 'SKILL.md')).split('\n').length).toBeLessThanOrEqual(60);
  });

  it('sends the agent to a project pre-build design step before using the skill', () => {
    const section = readText(path.join(skill, 'SKILL.md')).split('## When to use')[1]?.split(/\n## /)[0] ?? '';
    expect(section).toContain(`grep -rl --include=extension.json --exclude-dir=node_modules --exclude-dir=.git 'before-build' . 2>/dev/null`);
    expect(section).toContain("a project's own pre-build design step, if it declares one");
    expect(section).toContain('confirm the stage entry');
    expect(section).toContain('stop and follow that step instead');
  });

  it('writes no long dash in any of its text files', () => {
    const texts = [...ownFiles().filter((f) => /\.(md|mjs|css|html|json)$/.test(f))].map((f) => [f, readText(path.join(skill, f))]);
    expect(texts.filter(([, text]) => /[\u2013\u2014]/.test(text)).map(([f]) => f)).toEqual([]);
  });
});

describe('the independence of the skill', () => {
  it('names no sibling skill, bundle or FrontX package in any of its files', () => {
    const forbidden = /frontx|ui-kit|survey-app|tailwind|\bdemo\b|src-app|mfe\.json|screen extension|fxm-|team-mfe|left-menu|globals\.css|Screen\.module\.css/i;
    const repoUrl = 'https://github.com/constructorfabric/gears-frontx-templates';
    const texts = [...ownFiles().filter((f) => /\.(md|mjs|css|html|json)$/.test(f))].map((f) => [f, readText(path.join(skill, f))]);
    for (const [rel, text] of texts) {
      // README.md's install section may name the repository, on its URL lines only.
      const body = rel === 'README.md' ? text.split('\n').filter((line) => !line.includes(repoUrl)).join('\n') : text;
      expect(forbidden.test(body), `${rel} names what lies outside the skill`).toBe(false);
    }
  });

  /**
   * Every module a script loads: static, side-effect, re-export, dynamic and require, in source order. A light tokenizer
   * steps over comments, strings, regular expressions and template text, so text that only names an import is not read
   * as one; a load named by anything but a plain string is null.
   */
  const loadsOf = (source) => {
    const tokens = [];
    const KEYWORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
    const WORD = /[\p{L}\p{N}_$]+/uy;
    const regexMayStart = () => {
      const t = tokens.at(-1);
      return !t || (t.type === 'punct' && !')]'.includes(t.value)) || (t.type === 'word' && KEYWORDS.has(t.value));
    };
    let i = 0;
    const lex = (inTemplate) => {
      let depth = 0;
      while (i < source.length) {
        const c = source[i];
        if (/\s/.test(c)) i++;
        else if (source.startsWith('//', i)) i = source.includes('\n', i) ? source.indexOf('\n', i) : source.length;
        else if (source.startsWith('/*', i)) i = source.includes('*/', i + 2) ? source.indexOf('*/', i + 2) + 2 : source.length;
        else if (c === '"' || c === "'") {
          let j = i + 1;
          while (j < source.length && source[j] !== c && source[j] !== '\n') j += source[j] === '\\' ? 2 : 1;
          tokens.push({ type: 'str', value: source.slice(i + 1, j) });
          i = j + 1;
        } else if (c === '`') {
          i++;
          while (i < source.length && source[i] !== '`') {
            if (source[i] === '\\') i += 2;
            else if (source.startsWith('${', i)) { i += 2; lex(true); i++; }
            else i++;
          }
          i++;
          tokens.push({ type: 'template' });
        } else if (c === '/' && regexMayStart()) {
          let j = i + 1;
          let inClass = false;
          while (j < source.length && source[j] !== '\n' && (source[j] !== '/' || inClass)) {
            if (source[j] === '\\') j++;
            else if (source[j] === '[') inClass = true;
            else if (source[j] === ']') inClass = false;
            j++;
          }
          for (j++; /[a-z]/i.test(source[j] ?? ''); j++);
          tokens.push({ type: 'regex' });
          i = j;
        } else {
          WORD.lastIndex = i;
          const word = WORD.exec(source)?.[0];
          if (word) { tokens.push({ type: 'word', value: word }); i += word.length; continue; }
          if (c === '{') depth++;
          if (c === '}' && depth-- === 0 && inTemplate) return;
          tokens.push({ type: 'punct', value: c });
          i++;
        }
      }
    };
    lex(false);
    const out = [];
    const at = (k) => tokens[k] ?? {};
    // A call takes one plain string and nothing else: import('./a.mjs'), require("./b.mjs").
    const call = (k) => out.push(at(k + 2).type === 'str' && at(k + 3).value === ')' ? at(k + 2).value : null);
    // The clause of a static import or a re-export: names, braces, commas and stars up to `from` and its string.
    const fromClause = (k) => {
      for (let j = k + 1; j < tokens.length; j++) {
        const t = tokens[j];
        if (t.type === 'word' && t.value === 'from' && at(j + 1).type === 'str') return out.push(at(j + 1).value);
        if (!(t.type === 'word' && t.value !== 'import' && t.value !== 'export') && !(t.type === 'punct' && '{},*'.includes(t.value))) return;
      }
    };
    tokens.forEach((t, k) => {
      if (t.type !== 'word' || at(k - 1).value === '.') return;
      const next = at(k + 1);
      if ((t.value === 'require' || t.value === 'import') && next.value === '(') call(k);
      else if (t.value === 'import' && next.type === 'str') out.push(next.value);
      else if (t.value === 'import' && next.value !== '.') fromClause(k);
      else if (t.value === 'export') fromClause(k);
    });
    return out;
  };

  it('reads every import form of a script, quoted either way, and skips what only names one', () => {
    const fixture = [
      'import a from "./a.mjs"; import b2 from \'./a2.mjs\';',
      'import \'./b.mjs\'; import "./b2.mjs";',
      'import x, {',
      '  y as z,',
      '} from "./m.mjs";',
      'import * as ns from \'./n.mjs\';',
      'export * from "./c.mjs"; export { d } from \'./d.mjs\';',
      'export const e = 1; export function f(g) { return g / 2; }',
      'await import("./e.mjs"); await import(\'./e2.mjs\'); import(name); import(`./t.mjs`);',
      'require(\'./f.mjs\'); require("./f2.mjs"); require(name);',
      '// import("./comment.mjs") require(\'./comment.mjs\')',
      '/* import "./block.mjs"; */',
      'const s = "import(\'./string.mjs\')"; const r = /import\\(\'.\\/regex.mjs\'\\)[/"]/g;',
      'const t = `require("./template.mjs") ${await import(\'./inside.mjs\')} ${`${n}`}`;',
      'const u = import.meta.url; obj.require(\'./member.mjs\'); const important = 2;',
    ].join('\n');
    expect(loadsOf(fixture)).toEqual([
      './a.mjs', './a2.mjs', './b.mjs', './b2.mjs', './m.mjs', './n.mjs', './c.mjs', './d.mjs',
      './e.mjs', './e2.mjs', null, null, './f.mjs', './f2.mjs', null, './inside.mjs',
    ]);
  });

  it('loads, in this test file, only node: builtins, the declared test runner and the shared scaling check', () => {
    const root = JSON.parse(readText(path.join(here, '../../package.json')));
    const declared = Object.keys({ ...root.dependencies, ...root.devDependencies });
    const loads = loadsOf(readText(fileURLToPath(import.meta.url))).filter((spec) => spec !== null && !spec.startsWith('node:'));
    const bare = loads.filter((spec) => !spec.startsWith('./'));
    for (const spec of bare) expect(declared, `this file imports ${spec}, which package.json does not declare`).toContain(spec);
    expect(bare).toEqual(['vitest']);
    expect(loads.filter((spec) => spec.startsWith('./'))).toEqual(['./linear-time.mjs']);
  });

  it('imports no script outside the skill', () => {
    const scripts = ownFiles().filter((f) => /\.m?js$/.test(f));
    expect(scripts.length, 'no script found in the skill').toBeGreaterThan(0);
    for (const rel of scripts) {
      for (const spec of loadsOf(readText(path.join(skill, rel)))) {
        expect(spec, `${rel} loads a module named by an expression, which cannot be checked`).not.toBe(null);
        if (spec.startsWith('node:')) continue;
        expect(/^\.\.?\//.test(spec), `${rel} imports ${spec}, neither a node: builtin nor a relative path`).toBe(true);
        const resolved = path.resolve(path.dirname(path.join(skill, rel)), spec);
        expect(resolved.startsWith(skill + path.sep), `${rel} imports ${spec}, outside the skill`).toBe(true);
        expect(existsSync(resolved), `${rel} imports ${spec}, which the skill does not ship`).toBe(true);
      }
    }
  });
});

describe('the checks of the target, the record against its page, and the transform values', () => {
  const proposals = path.join(skill, 'assets/proposals');
  const made = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });
  /** A copy of an example revision folder under a fresh temporary root, as <root>/<page-id>/<revision>. */
  const copyOf = (rel) => {
    const root = path.join(tmp, `dcp-s8-${Math.random().toString(36).slice(2)}`);
    made.push(root);
    const dir = path.join(root, rel);
    cpSync(path.join(proposals, rel), dir, { recursive: true });
    return dir;
  };
  /** The findings of the copy after one replacement in its CHOICE.md, which must change the file. */
  const withChoice = (rel, from, to) => {
    const dir = copyOf(rel);
    const file = path.join(dir, 'CHOICE.md');
    const before = readText(file);
    const after = before.replace(from, to);
    expect(after, `the replacement of ${from} changed nothing`).not.toBe(before);
    writeFileSync(file, after);
    return check.checkTarget(dir);
  };

  it('refuses a revision folder that is a symbolic link, reading nothing through it', () => {
    const real = copyOf('team-tasks/r1');
    const linked = path.join(path.dirname(path.dirname(real)), 'other/r1');
    mkdirSync(path.dirname(linked), { recursive: true });
    symlinkSync(real, linked);
    expect(check.checkTarget(linked)).toEqual(['r1: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder']);
    expect(check.checkTarget(`${linked}/`)).toEqual(['r1: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder']);
  });

  it('refuses a page given directly that is a symbolic link', () => {
    const real = copyOf('team-tasks/r1');
    const linked = path.join(path.dirname(real), 'linked.html');
    symlinkSync(path.join(real, 'proposal.html'), linked);
    expect(check.checkTarget(linked)).toEqual(['linked.html: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder']);
  });

  it('names an option line whose name differs from the page', () => {
    expect(withChoice('team-tasks/r1', '- Option b: Cards.', '- Option b: Tiles.')).toContain('CHOICE.md: [choice] Option b does not start with the page\'s name for it, "Cards"');
  });

  it('names a Recommended that is not the page\'s recommended option', () => {
    expect(withChoice('team-tasks/r1', '- Recommended: a,', '- Recommended: b,').join('\n')).toContain('does not start with the page\'s recommended option, a');
  });

  it('names an Open questions list that differs from the page\'s questions', () => {
    expect(withChoice('team-tasks/r1', /^ {2}- q-2: Should Done tasks.*\n/m, '')).toContain('CHOICE.md: [choice] Open questions lists q-1, q-3; the page asks q-1, q-2, q-3');
  });

  it('names Ready answers numbered differently from the answer block', () => {
    expect(withChoice('team-tasks/r1', '  - q-3: mock data', '  - q-4: mock data')).toContain('CHOICE.md: [choice] Ready answers list q-1, q-2, q-4; the answer block of the page asks q-1, q-2, q-3');
  });

  it('names an open question whose text differs from the page\'s, and a ready answer that moves the suggested mark', () => {
    expect(withChoice('team-tasks/r1', 'Should Done tasks show under All, or only on request?', 'Should Done tasks show at all?')).toEqual(['CHOICE.md: [choice] Open questions q-2 is not the page\'s question "Should Done tasks show under All, or onl" (with the part it touches in brackets after it)']);
    expect(withChoice('team-tasks/r1', 'only on request (suggested), under All, with the rest', 'only on request, under All, with the rest (suggested)')).toEqual(['CHOICE.md: [choice] Ready answers q-2 does not mark the page\'s suggested answer "Only on request" as "(suggested)"']);
  });

  it('names a ready answer list that differs from the answer block beside the suggested one', () => {
    const want = ['CHOICE.md: [choice] Ready answers q-2 is not the page\'s answers "Only on request (suggested), Under All, "'];
    // A changed answer, a part of an answer that holds ", " dropped, and an answer the page does not offer.
    expect(withChoice('team-tasks/r1', 'only on request (suggested), under All, with the rest', 'only on request (suggested), always')).toEqual(want);
    expect(withChoice('team-tasks/r1', 'only on request (suggested), under All, with the rest', 'only on request (suggested), under All')).toEqual(want);
    expect(withChoice('team-tasks/r1', 'only on request (suggested), under All, with the rest', 'only on request (suggested), under All, with the rest, never')).toEqual(want);
  });

  it('names an open question whose note on the part it touches differs from the page\'s, or is gone', () => {
    const want = ['CHOICE.md: [choice] Open questions q-3 does not end with the page\'s note on the part it touches, "(Data it needs)", word for word'];
    expect(withChoice('team-tasks/r1', 'agreed now? (Data it needs)', 'agreed now? (data)')).toEqual(want);
    expect(withChoice('team-tasks/r1', 'agreed now? (Data it needs)', 'agreed now?')).toEqual(want);
  });

  /** The findings of the copy after one replacement in its page and, when given, one in its CHOICE.md, each of which must change the file. */
  const withPageAndChoice = (rel, page, choice) => {
    const dir = copyOf(rel);
    for (const [name, [from, to]] of [['proposal.html', page], ...(choice ? [['CHOICE.md', choice]] : [])]) {
      const file = path.join(dir, name);
      const before = readText(file);
      const after = before.replace(from, to);
      expect(after, `the replacement of ${from} changed nothing`).not.toBe(before);
      writeFileSync(file, after);
    }
    return check.checkTarget(dir);
  };

  it('compares the note on the part a question touches under the page\'s own label, as on a page in another language', () => {
    const page = ['<span class="small">Touches: Data it needs</span>', '<span class="small">Betrifft: Daten</span>'];
    expect(withPageAndChoice('team-tasks/r1', page, ['agreed now? (Data it needs)', 'agreed now? (Daten)'])).toEqual([]);
    expect(withPageAndChoice('team-tasks/r1', page, ['agreed now? (Data it needs)', 'agreed now? (Data)'])).toEqual(['CHOICE.md: [choice] Open questions q-3 does not end with the page\'s note on the part it touches, "(Daten)", word for word']);
  });

  it('names a note in brackets on an open question whose page gives it none', () => {
    expect(withPageAndChoice('team-tasks/r1', ['<span class="small">Touches: Data it needs</span>', '']))
      .toEqual(['CHOICE.md: [choice] Open questions q-3 ends with a note in brackets, but the page gives q-3 no note on the part it touches']);
  });

  it('asks for the "Label: text" form of a note without a colon, and does not call the page note missing', () => {
    expect(withPageAndChoice('team-tasks/r1', ['<span class="small">Touches: Data it needs</span>', '<span class="small">Data it needs</span>']))
      .toEqual(['proposal.html: [questions] open question 3 has a note on the part it touches without a "Label: text" form; write it as "Touches: ..." (the label in the page\'s language)']);
  });

  it('names a page note with nothing after its label, and empty brackets in the record', () => {
    expect(withPageAndChoice('team-tasks/r1', ['<span class="small">Touches: Data it needs</span>', '<span class="small">Touches:</span>'], ['agreed now? (Data it needs)', 'agreed now? ()']))
      .toEqual([
        'proposal.html: [questions] open question 3 has a note on the part it touches with nothing after its label; name the part it touches after "Touches:" (the label in the page\'s language)',
        'CHOICE.md: [choice] Open questions q-3 ends with empty brackets; name the part the question touches in them, or drop them when the page gives no note',
      ]);
    expect(withChoice('team-tasks/r1', 'agreed now? (Data it needs)', 'agreed now? ()'))
      .toEqual(['CHOICE.md: [choice] Open questions q-3 ends with empty brackets; name the part the question touches in them, or drop them when the page gives no note']);
  });

  it('accepts a suggested answer whose label ends in punctuation, marked with that punctuation kept', () => {
    expect(['Yes!', 'Not now.'].map((label) => withPageAndChoice('team-tasks/r1', [/Only on request/g, label], ['only on request (suggested), under All', `${label.toLowerCase()} (suggested), under All`])))
      .toEqual([[], []]);
  });

  it('names a page note on the part a question touches that holds round brackets, which the record cannot carry', () => {
    expect(withPageAndChoice('team-tasks/r1', ['Touches: Data it needs', 'Touches: Data it needs (mock)'], ['agreed now? (Data it needs)', 'agreed now? (Data it needs mock)']))
      .toEqual(['proposal.html: [questions] open question 3 has round brackets in its note on the part it touches, which CHOICE.md cannot record; reword the note without them']);
  });

  it('reads a question with a ";" in it as one question', () => {
    const dir = copyOf('team-tasks/r1');
    for (const name of ['proposal.html', 'CHOICE.md']) {
      const file = path.join(dir, name);
      const before = readText(file);
      const after = before.replaceAll('Should Done tasks show under All, or only on request?', 'Should Done tasks show under All; or only on request?');
      expect(after, `${name} kept the question`).not.toBe(before);
      writeFileSync(file, after);
    }
    expect(check.checkTarget(dir)).toEqual([]);
  });

  it('names a q-N that Decisions cite but neither this page nor the replaced one asks', () => {
    expect(withChoice('team-tasks/r1', 'open q-2', 'open q-9')).toEqual(['CHOICE.md: [choice] Decisions leave q-9 open, which is no open question of this page; an open decision waits on a question the page asks']);
    expect(withChoice('team-tasks/r1', '(the look file found none)', '(your answer to q-9)')).toEqual(['CHOICE.md: [choice] Decisions cite q-9, which is no open question of this page']);
    // r2 replaces r1: a question of r1 may be cited while r1 lies beside it, and not once it is gone.
    const root = copyOf('team-tasks');
    const file = path.join(root, 'r2/CHOICE.md');
    const before = readText(file);
    writeFileSync(file, before.replace('your answer to q-2 on r1', 'your answer to q-3 on r1'));
    expect(readText(file)).not.toBe(before);
    expect(check.checkTarget(path.join(root, 'r2'))).toEqual([]);
    rmSync(path.join(root, 'r1'), { recursive: true });
    expect(check.checkTarget(path.join(root, 'r2'))).toEqual(['CHOICE.md: [choice] Decisions cite q-3, which is no open question of this page']);
  });

  it('names a decision left open on a question only the replaced revision asks', () => {
    const root = copyOf('team-tasks');
    const file = path.join(root, 'r2/CHOICE.md');
    const before = readText(file);
    // q-3 is a question of r1 only; r1 lies beside r2, so an answered citation of it passes and an open one does not.
    writeFileSync(file, before.replace('your answer to q-2 on r1', 'your answer to q-3 on r1').replace('open q-2', 'open q-3'));
    expect(readText(file)).not.toBe(before);
    expect(check.checkTarget(path.join(root, 'r2'))).toEqual(['CHOICE.md: [choice] Decisions leave q-3 open, which is no open question of this page; an open decision waits on a question the page asks']);
  });

  it('refuses a revision folder reached through a symbolic link in a folder above it', () => {
    const real = copyOf('team-tasks/r1');
    const linkedPage = path.join(path.dirname(path.dirname(real)), 'alias');
    symlinkSync(path.dirname(real), linkedPage);
    // The refusal names the link on the way, the page folder alias, as the argument spells it.
    expect(check.checkTarget(path.join(linkedPage, 'r1'))).toEqual([`r1: [record] the path to it passes through a symbolic link (${ends(linkedPage)}), which the check does not follow; give its real path`]);
    expect(check.checkTarget(path.join(linkedPage, 'r1/proposal.html'))).toEqual([`proposal.html: [record] the path to it passes through a symbolic link (${ends(linkedPage)}), which the check does not follow; give its real path`]);
  });

  it('refuses none for Route, Regions and Blocks once selected, keeps it for Kit gaps, and names the States section on a none for States to build', () => {
    // r2 with its selected record (CHOICE.selected.md) checks clean; then the fields say none.
    const dir = copyOf('team-tasks/r2');
    const selected = readText(path.join(proposals, 'team-tasks/CHOICE.selected.md'));
    writeFileSync(path.join(dir, 'CHOICE.md'), selected);
    expect(check.checkTarget(dir)).toEqual([]);
    let text = selected;
    for (const label of ['Route', 'Regions', 'Blocks']) text = text.replace(new RegExp(`^- ${label}: .*$`, 'm'), `- ${label}: none`);
    expect(text).toContain('- Kit gaps: none');
    writeFileSync(path.join(dir, 'CHOICE.md'), text);
    expect(check.checkTarget(dir)).toEqual(['Route', 'Regions', 'Blocks'].map((label) => `CHOICE.md: [choice] "${label}" cannot be "none" once selected: the build of the chosen page needs it`));
    writeFileSync(path.join(dir, 'CHOICE.md'), setField(selected, 'States to build', 'none'));
    expect(check.checkTarget(dir)).toEqual(['CHOICE.md: [choice] "States to build" is "none" once selected, but the page has a States section; list every state it draws (a state the data cannot produce stays out)']);
  });

  it('refuses a transform whose arguments are not its count of numbers, and takes valid ones', () => {
    for (const bad of ['translate(garbage)', 'translate(1 2 3)', 'matrix(1,0,0,1,0)', 'rotate(1 2)', 'scale()', 'skewX(1px)', 'rotate(90']) {
      expect(pageValues.safeSvgValue('transform', bad), bad).toBe(false);
    }
    for (const good of ['rotate(90)', 'rotate(45 5 5)', 'translate(1 2) scale(0.5) skewX(3)', 'matrix(1,0,0,1,-2.5,1e1)', 'translate(-.5,.5)']) {
      expect(pageValues.safeSvgValue('transform', good), good).toBe(true);
    }
    expect(pageValues.safeSvgValue('gradienttransform', 'rotate(evil)')).toBe(false);
  });

  it('reads a transform as a whole list of calls, refusing a stray separator or text around them', () => {
    for (const bad of ['translate(1,,2)', 'translate(1) junk', 'junk translate(1)', 'translate(1,)', 'translate(1),,scale(2)']) {
      expect(pageValues.safeSvgValue('transform', bad), bad).toBe(false);
    }
    for (const good of ['translate(1, 2),scale(2)', 'translate(1 , 2)  rotate(3)', 'translate(1)scale(2)', ' rotate(1) ']) {
      expect(pageValues.safeSvgValue('transform', good), good).toBe(true);
    }
    expect(pageValues.safeSvgValue('gradienttransform', 'rotate(1) junk')).toBe(false);
  });

  it('names a note number listed twice in one drawing\'s notes list', () => {
    const example = readText(path.join(proposals, 'docs-redesign/r1/proposal.html'));
    const twice = '<li data-n="2"><b>Section select</b> The same filter as on a desktop, as one select.</li>\n';
    const page = example.replace(twice, twice + twice);
    expect(page, 'the note was not repeated').not.toBe(example);
    expect(check.checkPage(page, { survey: null }).findings).toContain('[pins] #draw-list-phone: note 2 listed twice in its notes list');
  });

  /** The text with one field's line set to the value. */
  const setField = (text, label, value) => text.replace(new RegExp(`^- ${label}: .*$`, 'm'), `- ${label}: ${value}`);
  /** A copy of the team-tasks page folder (r1 replaced, r2 awaiting) whose r2 holds the selected record with Status replaced, and an r3 written after it. */
  const replacedAfterChoice = () => {
    const page = copyOf('team-tasks');
    writeFileSync(path.join(page, 'r2/CHOICE.md'), setField(readText(path.join(proposals, 'team-tasks/CHOICE.selected.md')), 'Status', 'replaced'));
    mkdirSync(path.join(page, 'r3'));
    writeFileSync(path.join(page, 'r3/CHOICE.md'), setField(setField(readText(path.join(proposals, 'team-tasks/r2/CHOICE.md')), 'Revision', 'r3'), 'Replaces', 'r2'));
    return page;
  };

  it('keeps the choice and the build hand-off of a selected revision a later request replaced, once the revision that replaces it is written', () => {
    const page = replacedAfterChoice();
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual([]);
    rmSync(path.join(page, 'r3'), { recursive: true });
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual(['CHOICE.md: [record] a selected revision becomes replaced only after the revision that replaces it is written; no written r3 beside it replaces r2']);
  });

  it('holds a selected revision a later request replaced to the rules of a selected one, a damaged date included', () => {
    const page = replacedAfterChoice();
    const file = path.join(page, 'r2/CHOICE.md');
    const replaced = readText(file);
    const when = 'in a selected revision a later request replaced';
    for (const [label, value, want] of [
      ['Selected on', 'soon', `"Selected on" must be a date, YYYY-MM-DD, ${when}`],
      ['Route', 'none', `"Route" cannot be "none" ${when}: the build of the chosen page needs it`],
      ['States to build', 'none', `"States to build" is "none" ${when}, but the page has a States section; list every state it draws (a state the data cannot produce stays out)`],
      ["Person's words", 'ok', `"Person's words" must be the person's reply quoted word for word, in double quotes, ${when}`],
      ['Chosen', 'none yet', `"Chosen" must be filled ${when}`],
      ['Chosen', 'z', 'Chosen "z" is not one of design'],
      ['Kit gaps', 'none', null],
      ['Requested changes', 'none', null],
    ]) {
      const text = setField(replaced, label, value);
      writeFileSync(file, text);
      expect(check.checkTarget(path.join(page, 'r2')), `${label}: ${value}`).toEqual(want ? [`CHOICE.md: [choice] ${want}`] : []);
    }
    // A date gone from a record that keeps its hand-off is one mixed record, not "never selected" with seven findings.
    writeFileSync(file, setField(replaced, 'Selected on', 'none yet'));
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual(['CHOICE.md: [choice] Status "replaced" does not fit its Selection and Build hand-off fields: "none yet" in Selected on; filled in Person\'s words, Chosen, Answers, Requested changes, Route, Navigation place, Regions, Blocks, Data fields, States to build, Kit gaps; Selected on and the build hand-off are all "none yet" (replaced after feedback), all filled (a selected revision a later request replaced), or Selected on alone filled with Chosen, Answers and Requested changes "none yet" (a declined revision a later request replaced)']);
  });

  it('derives the record state from Status and the field groups, a mix of the groups being "mixed"', () => {
    const selection = ["Person's words", 'Chosen', 'Answers', 'Requested changes', 'Selected on', 'Route', 'Navigation place', 'Regions', 'Blocks', 'Data fields', 'States to build', 'Kit gaps'];
    const late = selection.slice(4);
    const all = (text, labels) => labels.reduce((t, l) => setField(t, l, 'none yet'), text);
    const filled = readText(path.join(proposals, 'team-tasks/CHOICE.selected.md'));
    const empty = all(filled, selection);
    // A refusal: the words and the answer date filled, every other selection and hand-off field "none yet".
    const refusal = setField(setField(empty, "Person's words", '"Forget it."'), 'Selected on', '2026-12-08');
    const groups = { filled, empty, lateEmpty: all(filled, late), half: setField(filled, 'Route', 'none yet'), refusal };
    const want = {
      'awaiting selection': { filled: 'mixed', empty: 'awaiting', lateEmpty: 'mixed', half: 'mixed', refusal: 'mixed' },
      selected: { filled: 'selected', empty: 'mixed', lateEmpty: 'mixed', half: 'mixed', refusal: 'mixed' },
      declined: { filled: 'mixed', empty: 'mixed', lateEmpty: 'mixed', half: 'mixed', refusal: 'declined' },
      replaced: { filled: 'replaced-from-selected', empty: 'replaced-from-feedback', lateEmpty: 'replaced-from-feedback', half: 'mixed', refusal: 'replaced-from-declined' },
      pending: { filled: 'unknown', empty: 'unknown', lateEmpty: 'unknown', half: 'unknown', refusal: 'unknown' },
    };
    for (const [status, byGroup] of Object.entries(want)) {
      for (const [group, state] of Object.entries(byGroup)) expect(check.recordState(setField(groups[group], 'Status', status)), `${status}, ${group}`).toBe(state);
    }
    expect(check.recordState(filled.replace(/^- Status: .*\n/m, ''))).toBe('unknown');
    // A missing or empty field counts on neither side: it is a finding of its own, never "filled".
    const awaiting = setField(empty, 'Status', 'awaiting selection');
    expect(check.recordState(setField(awaiting, 'Route', ''))).toBe('awaiting');
    expect(check.recordState(awaiting.replace(/^- Route: .*\n/m, ''))).toBe('awaiting');
    expect(check.recordState(setField(setField(refusal, 'Status', 'declined'), 'Kit gaps', ''))).toBe('declined');
    expect(check.RECORD_STATES).toEqual(['awaiting', 'selected', 'declined', 'replaced-from-feedback', 'replaced-from-selected', 'replaced-from-declined']);
  });

  it('holds each field to the requirement table of its record state', () => {
    // selected: r2 with its selected record; replaced after feedback: r2 replaced with the feedback quoted; awaiting: r2 as shipped.
    const page = copyOf('team-tasks');
    const file = path.join(page, 'r2/CHOICE.md');
    const selected = readText(path.join(proposals, 'team-tasks/CHOICE.selected.md'));
    const awaiting = readText(path.join(proposals, 'team-tasks/r2/CHOICE.md'));
    const feedback = setField(setField(awaiting, 'Status', 'replaced'), "Person's words", '"Show the cards too."');
    const rows = [
      [selected, "Person's words", '"ok"', null],
      [selected, "Person's words", 'ok', `"Person's words" must be the person's reply quoted word for word, in double quotes, once selected`],
      [selected, 'Chosen', 'design', null],
      [selected, 'Chosen', 'b', 'Chosen "b" is not one of design'],
      [selected, 'Answers', 'none', null],
      [selected, 'Selected on', '21.11.2026', '"Selected on" must be a date, YYYY-MM-DD, once selected'],
      [selected, 'Regions', 'none', '"Regions" cannot be "none" once selected: the build of the chosen page needs it'],
      [selected, 'Blocks', 'none', '"Blocks" cannot be "none" once selected: the build of the chosen page needs it'],
      [selected, 'Navigation place', 'none', null],
      [selected, 'Data fields', 'none', '"Data fields" is "none" once selected, but the page has a Data section; name every field it lists'],
      [feedback, "Person's words", 'none yet', `"Person's words" must be the person's reply quoted word for word, in double quotes, in a revision replaced after feedback`],
      [feedback, 'Chosen', 'design', null],
      [feedback, 'Answers', '1 answered', null],
      [awaiting, 'Chosen', 'design', 'Status "awaiting selection" does not fit its Selection and Build hand-off fields: "none yet" in Person\'s words, Answers, Requested changes, Selected on, Route, Navigation place, Regions, Blocks, Data fields, States to build, Kit gaps; filled in Chosen; every one stays "none yet" until the person answers'],
    ];
    for (const [base, label, value, want] of rows) {
      const text = setField(base, label, value);
      writeFileSync(file, text);
      expect(check.checkTarget(path.join(page, 'r2')), `${label}: ${value}`).toEqual(want ? [`CHOICE.md: [choice] ${want}`] : []);
    }
  });

  // States to build and Data fields say where their content comes from: the page's States and Data sections. A
  // selected record is held against the page; a record not selected yet keeps its rules (references/record.md,
  // "Record the answer").
  describe('the States to build and Data fields of a selected record against the page', () => {
    const selected = readText(path.join(proposals, 'team-tasks/CHOICE.selected.md'));
    const NONE_REASON = 'none: the page has no loading, empty or error state';
    /** A copy of the r2 revision folder whose page has lost the section of the given id, its cue entry with it. */
    const withoutSection = (id) => {
      const dir = copyOf('team-tasks/r2');
      const file = path.join(dir, 'proposal.html');
      writeFileSync(file, readText(file)
        .replace(new RegExp(`\\n<section class="sec" id="${id}">[\\s\\S]*?\\n</section>`), '')
        .replace(`<li><a href="#${id}">`, '<li data-gone>'));
      return dir;
    };
    const recordFindings = (dir) => check.checkTarget(dir).filter((l) => l.includes('States to build') || l.includes('Data fields'));

    it('holds a filled States to build against the page: with no States section on it the list comes from nowhere', () => {
      const dir = copyOf('team-tasks/r2');
      writeFileSync(path.join(dir, 'CHOICE.md'), selected);
      expect(recordFindings(dir)).toEqual([]);
      const gone = withoutSection('states');
      writeFileSync(path.join(gone, 'CHOICE.md'), selected);
      expect(recordFindings(gone)).toEqual(['CHOICE.md: [choice] "States to build" lists states, but the page has no States section they could come from; add the section to the page or correct the field']);
    });

    it('asks for the reason on a bare none, and takes "none: <reason>" when the page has no States section', () => {
      const gone = withoutSection('states');
      writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'States to build', 'none'));
      expect(recordFindings(gone)).toEqual(['CHOICE.md: [choice] "States to build" is "none"; when the page has no States section write "none: <reason>", why it has none']);
      writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'States to build', NONE_REASON));
      expect(recordFindings(gone)).toEqual([]);
    });

    it('holds "none", with or without a reason, against a page that has a States section', () => {
      const dir = copyOf('team-tasks/r2');
      const finding = 'CHOICE.md: [choice] "States to build" is "none" once selected, but the page has a States section; list every state it draws (a state the data cannot produce stays out)';
      for (const value of ['none', NONE_REASON]) {
        writeFileSync(path.join(dir, 'CHOICE.md'), setField(selected, 'States to build', value));
        expect(recordFindings(dir), value).toEqual([finding]);
      }
    });

    // A state can be named with the word ("None selected"): the list it opens is no "none".
    it('holds States to build whose first state starts with none as the states it names, not as none', () => {
      const value = 'None selected (toolbar hidden), loading, empty';
      const dir = copyOf('team-tasks/r2');
      writeFileSync(path.join(dir, 'CHOICE.md'), setField(selected, 'States to build', value));
      expect(recordFindings(dir)).toEqual([]);
      const gone = withoutSection('states');
      writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'States to build', value));
      expect(recordFindings(gone)).toEqual(['CHOICE.md: [choice] "States to build" lists states, but the page has no States section they could come from; add the section to the page or correct the field']);
      for (const none of ['none', 'None.', 'none - static page']) {
        writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'States to build', none));
        expect(recordFindings(gone), none).toEqual(['CHOICE.md: [choice] "States to build" is "none"; when the page has no States section write "none: <reason>", why it has none']);
      }
    });

    it('holds "none: <reason>" against no page at all too: a chosen page needs its states, reason or not', () => {
      const dir = copyOf('team-tasks/r2');
      writeFileSync(path.join(dir, 'CHOICE.md'), setField(selected, 'States to build', NONE_REASON));
      rmSync(path.join(dir, 'proposal.html'));
      expect(recordFindings(dir)).toEqual(['CHOICE.md: [choice] "States to build" cannot be "none" once selected: the build of the chosen page needs it']);
    });

    it('holds Data fields against the page the same way: no Data section, no fields the list could come from', () => {
      const gone = withoutSection('data');
      writeFileSync(path.join(gone, 'CHOICE.md'), selected);
      expect(recordFindings(gone)).toEqual(['CHOICE.md: [choice] "Data fields" lists fields, but the page has no Data section they could come from; add the section to the page or correct the field']);
      writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'Data fields', 'none'));
      expect(recordFindings(gone)).toEqual([]);
    });

    // An answer that only starts with "none" names fields ("None of these exist today: title, owner; ..."), so it is
    // a filled list, never "none": held against the page both ways, and "none: <reason>" stays the none it is.
    it('holds a Data fields answer that only starts with none as the fields it names, not as none', () => {
      const value = 'None of these exist today: title, owner; needs a new data request, to be agreed';
      const dir = copyOf('team-tasks/r2');
      writeFileSync(path.join(dir, 'CHOICE.md'), setField(selected, 'Data fields', value));
      expect(recordFindings(dir)).toEqual([]);
      const gone = withoutSection('data');
      writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'Data fields', value));
      expect(recordFindings(gone)).toEqual(['CHOICE.md: [choice] "Data fields" lists fields, but the page has no Data section they could come from; add the section to the page or correct the field']);
      writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'Data fields', 'none: the page shows no data'));
      expect(recordFindings(gone)).toEqual([]);
    });

    // A none is the word at the start that no other word follows: the text ends, or white space and then punctuation.
    // "None of these exist today: ..." stays the filled list it names.
    it('takes a none answer with punctuation as none', () => {
      const gone = withoutSection('data');
      for (const value of ['None.', 'none (static page)', 'none - static page']) {
        writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'Data fields', value));
        expect(recordFindings(gone), value).toEqual([]);
      }
      const value = 'None of these exist today: title, owner';
      writeFileSync(path.join(gone, 'CHOICE.md'), setField(selected, 'Data fields', value));
      expect(recordFindings(gone)).toEqual(['CHOICE.md: [choice] "Data fields" lists fields, but the page has no Data section they could come from; add the section to the page or correct the field']);
    });

    it('keeps the rules of a record not selected yet: the awaiting record is clean without both sections', () => {
      const gone = withoutSection('states');
      writeFileSync(path.join(gone, 'proposal.html'), readText(path.join(gone, 'proposal.html')).replace(new RegExp(`\\n<section class="sec" id="data">[\\s\\S]*?\\n</section>`), '').replace('<li><a href="#data">', '<li data-gone>'));
      expect(recordFindings(gone)).toEqual([]);
    });
  });

  it('names a revision before this one that is not replaced, except while it is still selected and this one awaits selection', () => {
    const page = copyOf('team-tasks');
    const r1 = path.join(page, 'r1/CHOICE.md');
    const record = readText(r1);
    const say = (what) => [`CHOICE.md: [record] r1 beside it is ${what}, not replaced: a revision replaces the one before it (references/record.md, "Entering again")`];
    // r1 awaiting selection, its decision fields empty: not replaced.
    writeFileSync(r1, setField(setField(readText(path.join(page, 'r2/CHOICE.md')), 'Revision', 'r1'), 'Replaces', 'none'));
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual(say('"awaiting selection"'));
    // r1 awaiting selection with its feedback still filled, a Status mixed with its decision fields: r2 naming it is
    // the way out of row 8, r1 kept as damaged history.
    writeFileSync(r1, setField(record, 'Status', 'awaiting selection'));
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual([]);
    writeFileSync(r1, setField(record, 'Status', 'selected'));
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual([]);
    rmSync(r1);
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual(say('no written revision'));
  });

  it('names a revision folder with neither look file', () => {
    const dir = copyOf('team-tasks/r1');
    rmSync(path.join(dir, 'look.json'));
    // The copied page carries the frame-look block its look file generated; with no look record
    // beside it the block is unwelcome, a finding of its own beside the missing record.
    expect(check.checkTarget(dir)).toEqual([
      'look.json: [record] missing',
      'proposal.html: [frame-look] the page carries a frame-look block, but the look record fills no frame-look group and carries no colorScheme; a frame-look block is written only from the look record',
    ]);
  });

  it('ends the check of a page folder with its entry state, before the summary', () => {
    const page = copyOf('team-tasks');
    const run = () => {
      const lines = [];
      const code = check.main([page], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
      return { code, lines };
    };
    expect(run()).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
    // A copy as references/revise.md makes it: every file of r2 but its CHOICE.md.
    cpSync(path.join(page, 'r2'), path.join(page, 'r3'), { recursive: true });
    rmSync(path.join(page, 'r3/CHOICE.md'));
    expect(run()).toEqual({ code: 1, lines: ['r3: [record] no CHOICE.md: an unfinished revision, removed before the record is read again', 'state: uncommitted', '1 finding(s)'] });
  });

  it('names an overview thumbnail that shows another option\'s drawing', () => {
    const page = readText(path.join(proposals, 'team-tasks/r1/proposal.html'));
    const swapped = page
      .replace('href="#option-a"><span class="mini" data-mini-of="draw-a">', 'href="#option-a"><span class="mini" data-mini-of="draw-x">')
      .replace('href="#option-b"><span class="mini" data-mini-of="draw-b">', 'href="#option-b"><span class="mini" data-mini-of="draw-a">')
      .replace('href="#option-a"><span class="mini" data-mini-of="draw-x">', 'href="#option-a"><span class="mini" data-mini-of="draw-b">');
    expect(swapped.match(/data-mini-of="draw-[ab]"/g)?.length).toBe(page.match(/data-mini-of="draw-[ab]"/g)?.length);
    expect(swapped).not.toBe(page);
    expect(check.checkPage(swapped, { survey: null }).findings.filter((f) => f.startsWith('[overview]'))).toEqual([
      '[overview] the thumbnail of #option-a shows "draw-b", which is not a drawing of #option-a',
      '[overview] the thumbnail of #option-b shows "draw-a", which is not a drawing of #option-b',
    ]);
    // One design: the thumbnail of #design shows a drawing inside #design.
    expect(check.checkTarget(copyOf('account-settings/r1'))).toEqual([]);
  });

  it('names a one-design thumbnail that shows a drawing outside #design', () => {
    const page = readText(path.join(proposals, 'account-settings/r1/proposal.html'));
    const moved = page.replace('href="#design"><span class="mini" data-mini-of="draw-design">', 'href="#design"><span class="mini" data-mini-of="draw-place">');
    expect(moved).not.toBe(page);
    expect(check.checkPage(moved, { survey: null }).findings.filter((f) => f.startsWith('[overview]'))).toEqual([
      '[overview] the thumbnail of #design shows "draw-place", which is not a drawing of #design',
    ]);
  });

  it('keeps the person\'s quoted words with angle brackets, and still names a template placeholder', () => {
    const request = '"I need a page where the team sees all our tasks: who has what, what is late, and what is done."';
    expect(withChoice('team-tasks/r1', request, '"Show <Admin> settings."')).toEqual([]);
    expect(withChoice('team-tasks/r1', request, '"<Admin>"')).toEqual([]);
    expect(withChoice('team-tasks/r1', request, '"<the request in the person\'s own words>"')).toEqual(["CHOICE.md: [choice] placeholder <the request in the person's own words> left"]);
    expect(withChoice('team-tasks/r1', '- Purpose: ', '- Purpose: <what the page is for> ')).toEqual(['CHOICE.md: [choice] placeholder <what the page is for> left']);
  });

  it('shows the address the invite path sends as the pinned Invited row of both team drawings', () => {
    const page = readText(path.join(proposals, 'invite-teammate/r1/proposal.html'));
    const row = /<tr><th scope="row">A team lead: invite a teammate<\/th>(.*?)<\/tr>/.exec(page)?.[1] ?? '';
    const steps = [...row.matchAll(/<a class="pinref" href="#([\w-]+)" data-n="(\d+)">\d+<\/a><span class="step-what">([^<]*)<\/span>/g)];
    expect(steps).toHaveLength(4);
    const sent = steps[1][3];
    expect(page).toContain(`<div class="d-alert d-alert--ok">Invitation sent to ${sent}</div>`);
    expect(steps[3].slice(1, 3)).toEqual(['draw-team', '2']);
    for (const id of ['draw-team', 'draw-team-phone']) {
      const figure = new RegExp(`<figure class="drawing" id="${id}">([\\s\\S]*?)</figure>`).exec(page)?.[1] ?? '';
      const pinned = new RegExp(`<div class="d-listrow" data-note="${steps[3][2]}">(.*?)</div>\\n`).exec(figure)?.[1] ?? '';
      expect(pinned, id).toContain(`>${sent}<`);
      expect(pinned, id).toContain('<span class="d-avatar">KM</span>');
      expect(pinned, id).toContain('<span class="d-badge d-badge--info">Invited</span>');
    }
  });

  it('takes a flow\'s grid numbers only as plain positive integers', () => {
    const page = readText(path.join(proposals, 'invite-teammate/r1/proposal.html'));
    const flowFindings = (from, to) => {
      const changed = page.replace(from, to);
      expect(changed, `the replacement of ${from} changed nothing`).not.toBe(page);
      return check.checkPage(changed, { survey: null }).findings.filter((f) => f.startsWith('[flow]'));
    };
    expect(flowFindings('<div class="flow" data-cols="3">', '<div class="flow" data-cols="03">')).toEqual(['[flow] data-cols="03"; a flow has 2, 3 or 4 columns']);
    for (const bad of ['data-row="01" data-col="2"', 'data-row="1" data-col="02"', 'data-row="1.0" data-col="2"']) {
      const got = flowFindings('data-row="1" data-col="2"', bad);
      expect(got.length, bad).toBe(1);
      expect(got[0], bad).toMatch(/^\[flow\] the box ".+" is off the grid: data-row 1 to 10, data-col 1 to 3$/);
    }
  });

  it('escapes control and bidi characters of an argument in the error messages, and clips a long one', () => {
    const errors = [];
    const run = (argv) => check.main(argv, { log: () => {}, error: (m) => errors.push(m) });
    expect(run(['--x\u001b[31m'])).toBe(2);
    expect(run(['no-such-\u202e-\u0007'])).toBe(2);
    expect(errors[0].split('\n')[0]).toBe('unknown argument: --x\\u001b[31m');
    expect(errors[1]).toBe('no such file or folder: no-such-\\u202e-\\u0007');
    expect(errors.join('').match(/[\u0000-\u0009\u000b-\u001f\u202e]/)).toBe(null);
    // An argument of any length is echoed in its first and last 20 characters, so a long path still shows its end.
    expect(run([`--${'y'.repeat(5000)}z-tail`])).toBe(2);
    const long = path.join(tmp, 'Z'.repeat(200), 'my-page-id/r3/proposal.html');
    expect(run([long])).toBe(2);
    expect(errors[2].split('\n')[0]).toBe(`unknown argument: --${'y'.repeat(18)}...${'y'.repeat(14)}z-tail`);
    expect(errors[3]).toBe(`no such file or folder: ${long.slice(0, 20)}...-id/r3/proposal.html`);
    // Up to 40 characters an argument is echoed whole.
    expect(run([`--${'w'.repeat(38)}`])).toBe(2);
    expect(errors[4].split('\n')[0]).toBe(`unknown argument: --${'w'.repeat(38)}`);
  });

  it('names a record whose Proposal is not the page of its revision folder', () => {
    expect(withChoice('team-tasks/r1', '- Proposal: proposal.html', '- Proposal: page.html')).toEqual(['CHOICE.md: [choice] Proposal "page.html" is not "proposal.html", the page of this revision folder']);
  });

  it('reads an option name with a character reference as a browser shows it, in the answer block and the record', () => {
    for (const [page, record] of [['Board &amp; status', 'Board & status'], ['Board &amp;amp; status', 'Board &amp; status']]) {
      const dir = copyOf('team-tasks/r1');
      for (const [name, to] of [['proposal.html', page], ['CHOICE.md', record]]) {
        const file = path.join(dir, name);
        const before = readText(file);
        const after = before.replaceAll('Board by status', to);
        expect(after, `${name} kept the name`).not.toBe(before);
        writeFileSync(file, after);
      }
      expect(check.checkTarget(dir), page).toEqual([]);
    }
  });

  it('reads a no-break space in an option name as the space a browser shows, in the answer block and the record', () => {
    for (const page of ['Board&nbsp;by status', 'Board &nbsp;by status']) {
      const dir = copyOf('team-tasks/r1');
      const file = path.join(dir, 'proposal.html');
      const before = readText(file);
      const after = before.replaceAll('Board by status', page);
      expect(after, page).not.toBe(before);
      writeFileSync(file, after);
      expect(check.checkTarget(dir), page).toEqual([]);
    }
  });
});

describe('the entry state of a page folder, over every state of the record folder', () => {
  const example = path.join(skill, 'assets/proposals/team-tasks');
  const root = path.join(tmp, `dcp-entry-${Math.random().toString(36).slice(2)}`);
  afterAll(() => rmSync(root, { recursive: true, force: true }), 60_000);
  const NONE = 'none yet';
  const SELECTION = ["Person's words", 'Chosen', 'Answers', 'Requested changes', 'Selected on', 'Route', 'Navigation place', 'Regions', 'Blocks', 'Data fields', 'States to build', 'Kit gaps'];
  const set = (text, label, value) => text.replace(new RegExp(`^- ${label}: .*$`, 'm'), `- ${label}: ${value}`);
  const donor = readText(path.join(example, 'CHOICE.selected.md'));
  const fromDonor = (text) => SELECTION.reduce((t, l) => set(t, l, new RegExp(`^- ${l}: (.*)$`, 'm').exec(donor)[1]), text);
  /** The record of revision rN in a record state, made from the worked example's record of rN. */
  const recordIn = (n, state) => {
    const base = SELECTION.reduce((t, l) => set(t, l, NONE), readText(path.join(example, `r${n}/CHOICE.md`)));
    const chosen = n === 1 ? 'a' : 'design';
    const full = set(fromDonor(base), 'Chosen', chosen);
    return {
      awaiting: set(base, 'Status', 'awaiting selection'),
      selected: set(full, 'Status', 'selected'),
      'replaced-from-feedback': set(set(set(base, 'Status', 'replaced'), "Person's words", '"Show me the cards too."'), 'Chosen', chosen),
      'replaced-from-selected': set(full, 'Status', 'replaced'),
      declined: refusal(base, 'declined'),
      'replaced-from-declined': refusal(base, 'replaced'),
      mixed: set(set(full, 'Status', 'selected'), 'Route', NONE),
      unknown: set(full, 'Status', 'pending'),
    }[state];
  };
  /** A refusal recorded in a revision: the words and the answer date, every other selection and hand-off field "none yet". */
  const refusal = (base, status) => set(set(set(base, 'Status', status), "Person's words", '"None of these, just build it."'), 'Selected on', '2026-12-08');
  // The dimensions of the record folder (the design of "Entering again"): D1 page folder, D2 declined.md, D3 highest
  // revision, D4 its CHOICE.md, D5 its page, D6 the revision before it and Replaces, D7 its record state, D8 its check.
  // D2 counts only without a revision (a written revision decides over the mark), so its broken marks are crossed with
  // no revision, and a whole mark with every state of a single revision r1 (the time of the full product is in the disk).
  const D2 = ['absent', 'whole', 'empty', 'no-heading', 'bad-date', 'unquoted'];
  const D4 = ['absent', 'names-it', 'names-another', 'placeholder', 'placeholder-edited', 'not-a-file', 'over-cap'];
  const D6 = ['replaced', 'selected', 'declined', 'selected-invalid', 'declined-invalid', 'awaiting', 'unwritten', 'missing', 'damaged'];
  const D7 = ['awaiting', 'selected', 'declined', 'replaced-from-feedback', 'replaced-from-selected', 'replaced-from-declined', 'mixed', 'unknown'];
  const D8 = ['clean', 'record', 'page', 'both'];
  const cases = [{ folder: false }, ...D2.map((declined) => ({ folder: true, top: 0, declined }))];
  for (const [declined, top] of [['absent', 1], ['whole', 1], ['absent', 2]]) for (const d4 of D4) for (const page of [true, false]) {
    for (const prev of top === 2 ? D6 : [null]) for (const named of top === 2 ? [true, false] : [true]) for (const d7 of D7) for (const d8 of D8) {
      cases.push({ folder: true, declined, top, d4, page, prev, named, d7, d8 });
    }
  }
  /** The test's own reference table: the rows of "Entering again" as ordered predicates over the dimensions. */
  const expected = (c) => {
    if (!c.folder || (!c.top && c.declined === 'absent')) return 'no-record';
    if (!c.top) return c.declined === 'whole' ? 'declined' : 'damaged';
    // Only no CHOICE.md or the template unchanged is unfinished, and it is removed only above a written revision or none;
    // any other CHOICE.md (another revision named, the placeholder Revision in an edited file) is damaged and kept.
    if (['absent', 'placeholder'].includes(c.d4)) return c.top === 2 && ['unwritten', 'damaged'].includes(c.prev) ? 'damaged' : 'uncommitted';
    if (c.d4 !== 'names-it') return 'damaged';
    const pair = c.top === 2 && c.named && ['selected', 'declined', 'selected-invalid', 'declined-invalid'].includes(c.prev) && c.d7 === 'awaiting';
    if (pair && c.prev.endsWith('-invalid')) return 'damaged';
    // A revision before the highest that cannot be read is damage, never a broken lineage.
    if (c.prev === 'damaged') return 'damaged';
    if (!c.page) return 'page-missing';
    const recordFinding = ['record', 'both'].includes(c.d8) || ['mixed', 'unknown'].includes(c.d7);
    if (pair) return recordFinding ? 'record-findings' : 'replace-pending';
    if ((c.top === 2 && (!c.named || c.prev !== 'replaced')) || ['replaced-from-selected', 'replaced-from-declined'].includes(c.d7)) return 'lineage-broken';
    if (recordFinding) return 'record-findings';
    if (c.d7 === 'declined') return 'revision-declined';
    if (c.d8 !== 'clean') return 'page-findings';
    return { awaiting: 'awaiting', selected: 'selected', 'replaced-from-feedback': 'replaced' }[c.d7];
  };
  const MARKS = {
    whole: '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n',
    empty: '',
    'no-heading': '- Date: 2026-12-08\n- Person\'s words: "Forget it."\n',
    'bad-date': '# Declined\n\n- Date: today\n- Person\'s words: "Forget it."\n',
    unquoted: '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: Forget it.\n',
  };
  // One page folder is changed from each combination to the next, only in the files that differ (the combinations
  // vary their last dimensions fastest), and every file is written once into a store and hard-linked from there.
  const DIR = '\u0000folder';
  const store = new Map();
  const stored = (text) => {
    if (!store.has(text)) {
      const kept = path.join(root, 'store', String(store.size));
      writeFileSync(kept, text);
      store.set(text, kept);
    }
    return store.get(text);
  };
  const memo = new Map();
  const once = (key, make) => (memo.has(key) ? memo.get(key) : memo.set(key, make()).get(key));
  const pageOf = (n, bad) => once(`page ${n} ${bad}`, () => {
    const html = readText(path.join(example, `r${n}/proposal.html`));
    // A page finding: the answer form names another revision than its folder.
    return bad ? html.replace(`revision r${n})"`, 'revision r9)"') : html;
  });
  const lookOf = (n) => once(`look ${n}`, () => readText(path.join(example, `r${n}/look.json`)));
  /** The files and folders of the page folder for a combination, by path inside it. */
  const layout = (c) => {
    const want = new Map();
    if (c.declined !== 'absent') want.set('declined.md', MARKS[c.declined]);
    if (!c.top) return want;
    if (c.top === 2 && c.prev !== 'missing') {
      want.set('r1', DIR).set('r1/proposal.html', pageOf(1, false)).set('r1/look.json', lookOf(1));
      // An invalid predecessor: its record has a field left empty, a finding of its own CHOICE.md. A damaged one names
      // another revision under Revision.
      const r1 = () => (c.prev === 'replaced' ? readText(path.join(example, 'r1/CHOICE.md')) : c.prev === 'damaged' ? set(recordIn(1, 'selected'), 'Revision', 'r2') : c.prev.endsWith('-invalid') ? set(recordIn(1, c.prev.replace('-invalid', '')), 'Purpose', '') : recordIn(1, c.prev));
      if (c.prev !== 'unwritten') want.set('r1/CHOICE.md', once(`r1 ${c.prev}`, r1));
    }
    const top = `r${c.top}`;
    want.set(top, DIR).set(`${top}/look.json`, lookOf(c.top));
    if (c.page) want.set(`${top}/proposal.html`, pageOf(c.top, ['page', 'both'].includes(c.d8)));
    const text = once(`text ${c.top} ${c.d7} ${c.d8} ${c.named}`, () => {
      let t = recordIn(c.top, c.d7);
      if (['record', 'both'].includes(c.d8)) t = set(t, 'Purpose', '');
      // Not named: Replaces names another revision than the one before (row 7); "none" is a record finding (row 8).
      return c.named ? t : set(t, 'Replaces', 'r3');
    });
    const choice = {
      'names-it': text,
      'names-another': once(`another ${text}`, () => set(text, 'Revision', c.top === 2 ? 'r1' : 'r2')),
      placeholder: once('placeholder', () => readText(path.join(skill, 'templates/CHOICE.md'))),
      // The template with one field filled: its Revision is still the placeholder, but someone wrote in it.
      'placeholder-edited': once('placeholder-edited', () => set(readText(path.join(skill, 'templates/CHOICE.md')), 'Purpose', 'Plan the team\'s tasks.')),
      'not-a-file': DIR,
      'over-cap': once(`over ${text}`, () => `${text}\n${'x'.repeat(256 * 1024)}\n`),
    }[c.d4];
    if (choice !== undefined) want.set(`${top}/CHOICE.md`, choice);
    return want;
  };
  const page = path.join(root, 'team-tasks');
  const onDisk = new Map();
  const apply = (want) => {
    for (const rel of [...onDisk.keys()].sort((a, b) => b.length - a.length)) {
      if (want.get(rel) === onDisk.get(rel)) continue;
      rmSync(path.join(page, rel), { recursive: true, force: true });
      for (const k of [...onDisk.keys()]) if (k === rel || k.startsWith(`${rel}/`)) onDisk.delete(k);
    }
    for (const [rel, value] of [...want].sort((a, b) => a[0].length - b[0].length)) {
      if (onDisk.has(rel)) continue;
      if (value === DIR) mkdirSync(path.join(page, rel));
      else linkSync(stored(value), path.join(page, rel));
      onDisk.set(rel, value);
    }
  };
  /** A revision folder holding a regular CHOICE.md under the cap that names it under Revision, read from the disk. */
  const written = (rev) => {
    const file = path.join(page, rev, 'CHOICE.md');
    if (!existsSync(file)) return false;
    const stat = lstatSync(file);
    return stat.isFile() && stat.size <= 256 * 1024 && new RegExp(`^- Revision: ${rev}$`, 'm').test(readText(file));
  };
  const TEMPLATE_BYTES = readFileSync(path.join(skill, 'templates/CHOICE.md'));
  /** The CHOICE.md of a revision folder as a regular file under the cap, its bytes; null when it is not one. */
  const recordBytes = (rev) => {
    const file = path.join(page, rev, 'CHOICE.md');
    let stat;
    try { stat = lstatSync(file); } catch { return null; }
    return stat.isFile() && stat.size <= 256 * 1024 ? readFileSync(file) : null;
  };
  /** A revision folder whose CHOICE.md reads and is anything but templates/CHOICE.md unchanged, read from the disk. */
  const readableRecord = (rev) => recordBytes(rev)?.equals(TEMPLATE_BYTES) === false;
  /** A revision folder with no CHOICE.md, or with templates/CHOICE.md unchanged, byte for byte: the only kind removed. */
  const unfinished = (rev) => {
    try { lstatSync(path.join(page, rev, 'CHOICE.md')); } catch { return true; }
    return recordBytes(rev)?.equals(TEMPLATE_BYTES) === true;
  };
  /** The revision folders on the disk below the highest one, each with whether it is written. */
  const lower = (top) => readdirSync(page).filter((n) => /^r[1-9]\d*$/.test(n) && n !== top).map((rev) => ({ rev, written: written(rev) }));
  /** The state a page folder check prints on its state line, as the person and the agent read it. */
  const printed = (target) => {
    const lines = [];
    check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    return { state: /^state: (.*)$/.exec(lines.at(-2) ?? '')?.[1] ?? null, lines };
  };
  let results;
  beforeAll(() => {
    mkdirSync(path.join(root, 'store'), { recursive: true });
    results = cases.map((c) => {
      if (!c.folder) return { c, ...printed(path.join(root, 'no-such-page')) };
      if (!existsSync(page)) mkdirSync(page);
      apply(layout(c));
      const top = c.top ? `r${c.top}` : null;
      // What the safety properties need, read from the disk while this combination lies there.
      const facts = top ? {
        written: written(top),
        unfinished: unfinished(top),
        readable: readableRecord(top),
        page: existsSync(path.join(page, top, 'proposal.html')),
        beforeAnswered: existsSync(path.join(page, 'r1/CHOICE.md')) && lstatSync(path.join(page, 'r1/CHOICE.md')).isFile() && /^- Status: (?:selected|declined)$/m.test(readText(path.join(page, 'r1/CHOICE.md'))),
        lower: lower(top),
      } : null;
      return { c, facts, ...printed(page) };
    });
  }, 120_000);

  it('builds every record state it means to: the variants read as their record state', () => {
    for (const n of [1, 2]) for (const state of D7) expect(check.recordState(recordIn(n, state)), `r${n} ${state}`).toBe(state);
  });

  it('names exactly the row its reference table gives, for every combination, and reaches every row', () => {
    expect(results.length).toBe(cases.length);
    const wrong = results.filter((r) => r.state !== expected(r.c)).map((r) => `${JSON.stringify(r.c)}: ${r.state}, expected ${expected(r.c)}`);
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(wrong.length).toBe(0);
    for (const r of results) expect(check.ENTRY_STATES).toContain(r.state);
    expect([...new Set(results.map((r) => r.state))].sort()).toEqual([...check.ENTRY_STATES].sort());
  });

  it('keeps its safety properties over every combination', () => {
    for (const { c, facts, state } of results) {
      const at = JSON.stringify(c);
      // The folder is returned (selected, or a selected page with page findings) only from a written revision whose page is there.
      if (state === 'selected' || state === 'revision-declined' || (state === 'page-findings' && c.d7 === 'selected')) expect(facts.written && facts.page, at).toBe(true);
      // Only an unfinished highest revision above written ones is removed: never a written one, never one whose record
      // cannot be read, never one whose removal would leave an unwritten revision the highest.
      if (facts) expect(facts.unfinished && facts.lower.every((r) => r.written), at).toBe(state === 'uncommitted');
      if (facts?.written) expect(state, at).not.toBe('uncommitted');
      // The transition is finished only over a revision before it that is still selected or declined, with a record that checks.
      if (state === 'replace-pending') expect(facts.beforeAnswered && !c.prev.endsWith('-invalid'), at).toBe(true);
      // A broken refusal mark is never read as a refusal, and never as no record.
      if (!c.top && c.folder && !['absent', 'whole'].includes(c.declined)) expect(state, at).toBe('damaged');
    }
  });

  /** The rows of the table in references/record.md, "Entering again": [number, name, action], continuation lines joined to their row. */
  const proseRows = () => {
    const section = readText(path.join(skill, 'references/record.md')).split('\n## Entering again\n')[1].split('\n## ')[0];
    const rows = [];
    for (const line of section.split('\n').filter((l) => /^\| *\d* *\| /.test(l))) {
      const cells = line.split('|').slice(1, -1).map((x) => x.trim());
      if (cells[0]) rows.push({ number: cells[0], name: /^`([a-z-]+)`$/.exec(cells[1])?.[1], actions: [cells[4]] });
      else rows.at(-1).actions.push(cells[4]);
    }
    return rows;
  };

  it('has the rows of references/record.md, "Entering again", in order, as its list of entry states', () => {
    const rows = proseRows();
    expect(rows.map((r) => r.number)).toEqual(check.ENTRY_STATES.map((_, i) => String(i + 1)));
    expect(rows.map((r) => r.name)).toEqual(check.ENTRY_STATES);
  });

  // What an action does: its text without what it rules out ("never draw it again" is no action).
  const doesOf = (action) => action.replace(/\bnever [^;.]*/gi, '');
  /** The rows of the table whose action removes anything. */
  const removingRows = () => proseRows().filter((r) => r.actions.some((a) => /\bremove/i.test(doesOf(a)))).map((r) => r.name);

  it('removes a folder only in the uncommitted row, and never changes a page in any row', () => {
    expect(removingRows()).toEqual(['uncommitted']);
    for (const { name, actions } of proseRows()) {
      for (const action of actions) expect(doesOf(action), name).not.toMatch(/\b(?:redraw|draw it again|edit (?:the|its|this) page|change (?:the|its|this) page)\b/i);
    }
  });

  it('never prints a removing row for a highest revision whose CHOICE.md reads and is not the template unchanged', () => {
    const removing = removingRows();
    expect(removing).toEqual(['uncommitted']);
    const readable = results.filter((r) => r.facts?.readable);
    // The set holds the records a looser rule would remove: another revision named, the placeholder Revision in an edited file.
    for (const d4 of ['names-another', 'placeholder-edited']) expect(readable.filter((r) => r.c.d4 === d4).length, d4).toBeGreaterThan(0);
    const wrong = readable.filter((r) => removing.includes(r.state)).map((r) => `${JSON.stringify(r.c)}: ${r.state}`);
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(wrong.length).toBe(0);
  });

  it('never names a folder other than the highest revision for removal, in any state', () => {
    const removing = removingRows();
    const named = results.filter((r) => removing.includes(r.state));
    expect(named.length).toBeGreaterThan(0);
    // The removal the row asks for is the folder its finding names; every finding names the highest revision. That
    // removing it leaves only written revisions follows from the invariant above (uncommitted exactly when unfinished
    // with every lower revision written).
    const wrong = [];
    for (const { c, lines } of named) {
      const top = `r${c.top}`;
      const findings = lines.slice(0, -2);
      if (!findings.length || findings.some((f) => !f.startsWith(`${top}: `))) wrong.push(`${JSON.stringify(c)}: ${findings.join(' | ')}`);
    }
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(wrong.length).toBe(0);
  });

  /** A page folder with the given revision folders, each 'written' (a record naming it), 'absent' (no CHOICE.md),
   * 'template' (templates/CHOICE.md unchanged) or 'damaged' (a record naming another revision). */
  const gapped = (name, revs) => {
    const at = path.join(root, name);
    for (const [rev, kind] of Object.entries(revs)) {
      mkdirSync(path.join(at, rev), { recursive: true });
      const text = {
        written: () => set(recordIn(2, 'awaiting'), 'Revision', rev),
        template: () => readText(path.join(skill, 'templates/CHOICE.md')),
        damaged: () => set(recordIn(2, 'awaiting'), 'Revision', 'r99'),
      }[kind]?.();
      if (text !== undefined) writeFileSync(path.join(at, rev, 'CHOICE.md'), text);
    }
    return at;
  };

  it('names an unfinished r3 above an unwritten r1, with no r2, damaged, and removes nothing', () => {
    const at = gapped('gap-13', { r1: 'absent', r3: 'absent' });
    const { state, lines } = printed(at);
    expect(state).toBe('damaged');
    expect(lines[0]).toBe('r3: [record] no CHOICE.md, an unfinished revision, above r1, which is not written either; both are kept and reported, never removed');
    expect(readdirSync(at).sort()).toEqual(['r1', 'r3']);
  });

  it('names an unfinished r4 above an unwritten r2 with a page, with no r3, damaged, and removes nothing', () => {
    const at = gapped('gap-124', { r1: 'written', r2: 'absent', r4: 'absent' });
    writeFileSync(path.join(at, 'r2/proposal.html'), pageOf(2, false));
    const { state, lines } = printed(at);
    expect(state).toBe('damaged');
    expect(lines[0]).toBe('r4: [record] no CHOICE.md, an unfinished revision, above r2, which is not written either; both are kept and reported, never removed');
    expect(readdirSync(at).sort()).toEqual(['r1', 'r2', 'r4']);
  });

  it('removes an unfinished r3 above a written r1 with no r2, naming only r3', () => {
    const at = gapped('gap-13w', { r1: 'written', r3: 'absent' });
    expect(printed(at).lines).toEqual(['r3: [record] no CHOICE.md: an unfinished revision, removed before the record is read again', 'state: uncommitted', '1 finding(s)']);
  });

  it('over gapped revision numbers, names only the highest folder for removal, and the check after that removal removes nothing more', () => {
    const KINDS = ['written', 'absent', 'template', 'damaged'];
    const layouts = [];
    for (const n of [3, 4]) for (let mask = 0; mask < 2 ** (n - 1); mask++) {
      const lowerRevs = Array.from({ length: n - 1 }, (_, i) => `r${i + 1}`).filter((_, i) => mask & (2 ** i));
      for (let k = 0; k < KINDS.length ** lowerRevs.length; k++) for (const topKind of ['absent', 'template']) {
        const revs = Object.fromEntries(lowerRevs.map((rev, i) => [rev, KINDS[Math.floor(k / KINDS.length ** i) % KINDS.length]]));
        layouts.push({ ...revs, [`r${n}`]: topKind });
      }
    }
    // The set holds gaps under an unwritten folder, the layouts a lookup of r<n-1> by name would pass.
    expect(layouts.filter((l) => Object.keys(l).length < Number(Object.keys(l).at(-1).slice(1)) && Object.values(l).slice(0, -1).some((v) => v !== 'written')).length).toBeGreaterThan(0);
    const removing = removingRows();
    const wrong = [];
    layouts.forEach((revs, i) => {
      const at = gapped(`gaps-${i}`, revs);
      const names = Object.keys(revs);
      const top = names.at(-1);
      const next = names.at(-2);
      const { state, lines } = printed(at);
      const what = `${JSON.stringify(revs)}: ${lines.join(' | ')}`;
      // Removal only when the next lower folder that exists is written, or there is none.
      if ((state === 'uncommitted') !== (!next || revs[next] === 'written')) wrong.push(`row ${what}`);
      if (!removing.includes(state)) {
        if (readdirSync(at).sort().join() !== [...names].sort().join()) wrong.push(`changed ${what}`);
        return;
      }
      if (lines.slice(0, -2).some((f) => !f.startsWith(`${top}: `))) wrong.push(`named ${what}`);
      rmSync(path.join(at, top), { recursive: true });
      const after = printed(at);
      if (removing.includes(after.state)) wrong.push(`after ${what} -> ${after.lines.join(' | ')}`);
    });
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(wrong.length).toBe(0);
  });

  it('compares revision numbers exactly: the folder with the more digits is the highest, and no lower folder is named for removal', () => {
    // Past 2**53 two suffixes round to the same Number (r9999999999999999 and r10000000000000000 both read
    // 10000000000000000), so a Number sort read the lower, unwritten folder as the highest unfinished one
    // and directed its removal. The comparison and the predecessor arithmetic run on the digits.
    const at = path.join(root, 'big-revision');
    const hi = path.join(at, 'r10000000000000000');
    mkdirSync(path.join(at, 'r9999999999999999'), { recursive: true });
    mkdirSync(hi, { recursive: true });
    const source = path.join(skill, 'assets/proposals/account-settings/r1');
    for (const name of ['proposal.html', 'look.json']) writeFileSync(path.join(hi, name), readText(path.join(source, name)));
    const choice = readText(path.join(source, 'CHOICE.md')).replace(/^- Revision: .*$/m, '- Revision: r10000000000000000');
    writeFileSync(path.join(hi, 'CHOICE.md'), choice);
    const { state, lines } = printed(at);
    expect(state, lines.join(' | ')).not.toBe('uncommitted');
    expect(lines.some((l) => l.includes('removed before the record is read again')), lines.join(' | ')).toBe(false);
    expect(lines.some((l) => l.startsWith('r9999999999999999:')), lines.join(' | ')).toBe(false);
    expect(lines.join('\n'), 'the check reads the highest one, the folder with the more digits').toContain('r10000000000000000');
  });
});

describe('the publication of a record, a refusal, and a record folder the check cannot read', () => {
  const proposals = path.join(skill, 'assets/proposals');
  const example = path.join(proposals, 'team-tasks');
  const made = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });
  /** A copy of the team-tasks page folder (r1 replaced after feedback, r2 awaiting selection), or of a part of it. */
  const copyOf = (rel = '') => {
    const root = path.join(tmp, `dcp-s21-${Math.random().toString(36).slice(2)}`);
    made.push(root);
    const dir = path.join(root, 'team-tasks', rel);
    cpSync(path.join(example, rel), dir, { recursive: true });
    return path.join(root, 'team-tasks');
  };
  const NONE = 'none yet';
  const SELECTION = ["Person's words", 'Chosen', 'Answers', 'Requested changes', 'Selected on', 'Route', 'Navigation place', 'Regions', 'Blocks', 'Data fields', 'States to build', 'Kit gaps'];
  const set = (text, label, value) => text.replace(new RegExp(`^- ${label}: .*$`, 'm'), `- ${label}: ${value}`);
  const donor = readText(path.join(example, 'CHOICE.selected.md'));
  /** The record of the worked example's rN in a record state. */
  const recordOf = (n, state) => {
    const base = SELECTION.reduce((t, l) => set(t, l, NONE), readText(path.join(example, `r${n}/CHOICE.md`)));
    const full = set(SELECTION.reduce((t, l) => set(t, l, new RegExp(`^- ${l}: (.*)$`, 'm').exec(donor)[1]), base), 'Chosen', n === 1 ? 'a' : 'design');
    const refusal = (status) => set(set(set(base, 'Status', status), "Person's words", '"None of these, just build it."'), 'Selected on', '2026-12-08');
    return {
      awaiting: set(base, 'Status', 'awaiting selection'),
      selected: set(full, 'Status', 'selected'),
      declined: refusal('declined'),
      'replaced-from-feedback': readText(path.join(example, 'r1/CHOICE.md')),
      'replaced-from-selected': set(full, 'Status', 'replaced'),
      'replaced-from-declined': refusal('replaced'),
    }[state];
  };
  const run = (target) => {
    const lines = [];
    const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    return { code, lines };
  };
  const choice = (page, rev) => path.join(page, rev, 'CHOICE.md');

  it('ignores a temporary record file on entry and in a folder check, and checks one when it is named', () => {
    const page = copyOf();
    const half = (text) => text.slice(0, Math.floor(text.length / 2));
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), half(recordOf(2, 'selected')));
    writeFileSync(path.join(page, '.declined.md.tmp'), '# Decl');
    expect(check.entryState(page)).toBe('awaiting');
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual([]);
    // Named, an unfinished record is checked as the folder's CHOICE.md and is not clean; a whole one is.
    const partial = run(path.join(page, 'r2/.CHOICE.md.tmp'));
    expect(partial.code).toBe(1);
    expect(partial.lines.slice(0, -1).every((l) => l.startsWith('CHOICE.md: '))).toBe(true);
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), recordOf(2, 'selected'));
    expect(run(path.join(page, 'r2/.CHOICE.md.tmp'))).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    // A refusal is weighed by the state of its page folder first: beside a revision awaiting selection it is not published.
    expect(run(path.join(page, '.declined.md.tmp')).lines[0]).toMatch(/^declined\.md: \[record\] team-tasks: the record is awaiting; /);
    // With no revision it is checked when named: half of one is refused, the whole one is clean.
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    expect(run(path.join(page, '.declined.md.tmp')).code).toBe(1);
    writeFileSync(path.join(page, '.declined.md.tmp'), '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n');
    expect(run(path.join(page, '.declined.md.tmp'))).toEqual({ code: 0, lines: ['clean: 0 findings'] });
  });

  it('names a refusal mark that is not whole: its heading, its date, its quoted words', () => {
    const page = copyOf();
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    const mark = path.join(page, 'declined.md');
    for (const [text, want] of [
      ['# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n', []],
      ['', ['declined.md: [record] does not start with the heading "# Declined"', 'declined.md: [record] "- Date: <YYYY-MM-DD>" is missing or not a date', 'declined.md: [record] "- Person\'s words:" is missing or not the refusal quoted word for word, in double quotes']],
      ['# Declined\n\n- Date: 8.12.2026\n- Person\'s words: "Forget it."\n', ['declined.md: [record] "- Date: <YYYY-MM-DD>" is missing or not a date']],
      ['# Declined\n\n- Date: 2026-12-08\n- Person\'s words: " "\n', ['declined.md: [record] "- Person\'s words:" is missing or not the refusal quoted word for word, in double quotes']],
    ]) {
      writeFileSync(mark, text);
      expect(run(mark).lines.slice(0, -1), JSON.stringify(text)).toEqual(want);
      expect(check.entryState(page), JSON.stringify(text)).toBe(want.length ? 'damaged' : 'declined');
    }
    // The page folder check: the findings, then the state line, then the summary as the last line.
    writeFileSync(mark, '# Declined\n');
    expect(run(page)).toEqual({ code: 1, lines: ['declined.md: [record] "- Date: <YYYY-MM-DD>" is missing or not a date', 'declined.md: [record] "- Person\'s words:" is missing or not the refusal quoted word for word, in double quotes', 'state: damaged', '2 finding(s)'] });
    rmSync(mark);
    mkdirSync(mark);
    expect(check.entryState(page)).toBe('damaged');
  });

  it('reads a look.json finding as a look file finding, and repairs any CHOICE.md finding first', () => {
    const page = copyOf();
    writeFileSync(path.join(page, 'r2/look.json'), '{');
    expect(check.entryState(page)).toBe('page-findings');
    writeFileSync(choice(page, 'r2'), set(readText(choice(page, 'r2')), 'Purpose', ''));
    expect(check.entryState(page)).toBe('record-findings');
    // A selected record whose look file broke afterwards: its choice is returned with the finding.
    writeFileSync(choice(page, 'r2'), recordOf(2, 'selected'));
    expect(check.entryState(page)).toBe('page-findings');
  });

  // A file with no read permission still reads for root, and Windows has no such mode: the case runs only where it holds.
  const canDenyRead = process.platform !== 'win32' && process.getuid?.() !== 0;
  it.skipIf(!canDenyRead)('names the folder damaged when a file of its highest revision has no read permission', () => {
    const page = copyOf();
    const file = choice(page, 'r2');
    chmodSync(file, 0o000);
    try {
      expect(check.entryState(page)).toBe('damaged');
    } finally {
      chmodSync(file, 0o644);
    }
    const html = path.join(page, 'r2/proposal.html');
    chmodSync(html, 0o000);
    try {
      expect(check.entryState(page)).toBe('damaged');
      expect(run(page).lines.slice(-2)).toEqual(['state: damaged', '1 finding(s)']);
    } finally {
      chmodSync(html, 0o644);
    }
  });

  it.skipIf(!canDenyRead)('names the folder damaged when its highest revision folder cannot be searched, and never reads it unfinished', () => {
    // r2 lists its entries but lets no lookup through: CHOICE.md there cannot be told from no CHOICE.md, so it is no absence.
    const page = copyOf();
    const r2 = path.join(page, 'r2');
    chmodSync(r2, 0o000);
    try {
      expect(check.entryState(page)).toBe('damaged');
      expect(run(page)).toEqual({ code: 1, lines: ['r2/CHOICE.md: [record] cannot be looked up (EACCES); the record is kept and reported, never removed', 'state: damaged', '1 finding(s)'] });
    } finally {
      chmodSync(r2, 0o755);
    }
    expect(readText(choice(page, 'r2'))).toBe(readText(path.join(example, 'r2/CHOICE.md')));
    // The revision before it, behind the same denial, is no unwritten revision either: the check stops, never reads it absent.
    const r1 = path.join(page, 'r1');
    chmodSync(r1, 0o000);
    try {
      expect(check.entryState(page)).toBe('damaged');
    } finally {
      chmodSync(r1, 0o755);
    }
  });

  it('names the folder damaged when a file of its highest revision cannot be read, and never removes it', () => {
    const page = copyOf();
    const file = choice(page, 'r2');
    renameSync(path.join(page, 'r2/look.json'), path.join(page, 'look.json.away'));
    mkdirSync(path.join(page, 'r2/look.json'));
    expect(check.entryState(page)).toBe('damaged');
    rmSync(path.join(page, 'r2/look.json'), { recursive: true });
    renameSync(path.join(page, 'look.json.away'), path.join(page, 'r2/look.json'));
    symlinkSync(path.join(example, 'r2/CHOICE.md'), path.join(page, 'r2/CHOICE.link'));
    rmSync(file);
    renameSync(path.join(page, 'r2/CHOICE.link'), file);
    expect(check.entryState(page)).toBe('damaged');
    expect(existsSync(path.join(page, 'r2'))).toBe(true);
    // A page folder that is a file is no record folder: damaged, never "no-record".
    const plain = path.join(path.dirname(page), 'plain-file');
    writeFileSync(plain, 'x');
    expect(check.entryState(plain)).toBe('damaged');
  });

  it('repairs a missing or empty field before anything else, a pair a stopped revise left included', () => {
    const page = copyOf();
    const file = choice(page, 'r2');
    const awaiting = readText(file);
    writeFileSync(file, awaiting.replace(/^- Purpose: .*\n/m, ''));
    expect(check.entryState(page)).toBe('record-findings');
    // An empty hand-off field of a record awaiting selection is its own finding, not a mixed record.
    writeFileSync(file, set(awaiting, 'Route', ''));
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual(['CHOICE.md: [choice] field "Route" is empty; write "none" when there is nothing']);
    // r1 still selected, r2 written and awaiting selection with its Request gone: r2 is repaired, r1 is not touched.
    writeFileSync(choice(page, 'r1'), recordOf(1, 'selected'));
    writeFileSync(file, awaiting.replace(/^- Request: .*\n/m, ''));
    expect(check.entryState(page)).toBe('record-findings');
    expect(readText(choice(page, 'r1'))).toBe(recordOf(1, 'selected'));
    writeFileSync(file, awaiting);
    expect(check.entryState(page)).toBe('replace-pending');
  });

  it('finishes a stopped revise only over two records that check, and calls every other lineage broken', () => {
    const page = copyOf();
    const r1 = choice(page, 'r1');
    const r2 = choice(page, 'r2');
    const awaiting = readText(r2);
    for (const [first, second, want] of [
      [recordOf(1, 'selected'), awaiting, 'replace-pending'],
      [recordOf(1, 'declined'), awaiting, 'replace-pending'],
      // A selected or declined r1 mixed with its decision fields is no pair: r2 naming it is the way out of row 8, r1
      // kept as damaged history, r2 deciding.
      [set(recordOf(1, 'selected'), 'Route', NONE), awaiting, 'awaiting'],
      [set(recordOf(1, 'declined'), 'Chosen', 'a'), awaiting, 'awaiting'],
      // Two selected in a row, a declined one before a selected one, a selected one before a declined one.
      [recordOf(1, 'selected'), recordOf(2, 'selected'), 'lineage-broken'],
      [recordOf(1, 'declined'), recordOf(2, 'selected'), 'lineage-broken'],
      [recordOf(1, 'selected'), recordOf(2, 'declined'), 'lineage-broken'],
      [recordOf(1, 'replaced-from-feedback'), recordOf(2, 'declined'), 'revision-declined'],
      [recordOf(1, 'replaced-from-feedback'), recordOf(2, 'replaced-from-declined'), 'lineage-broken'],
    ]) {
      writeFileSync(r1, first);
      writeFileSync(r2, second);
      expect(check.entryState(page), `${/Status: (.*)/.exec(first)[1]} then ${/Status: (.*)/.exec(second)[1]}`).toBe(want);
      expect(readText(r1)).toBe(first);
    }
    // The page of the revision before is gone: the pair is damaged, never finished, and its record is still checked.
    writeFileSync(r2, awaiting);
    rmSync(path.join(page, 'r1/proposal.html'));
    writeFileSync(r1, recordOf(1, 'selected'));
    expect(run(page)).toEqual({ code: 1, lines: ['r1/proposal.html: [record] missing', 'state: damaged', '1 finding(s)'] });
    writeFileSync(r1, recordOf(1, 'selected').replace(/^- Purpose: .*\n/m, ''));
    expect(run(page)).toEqual({ code: 1, lines: ['r1/proposal.html: [record] missing', 'r1/CHOICE.md: [choice] field "Purpose" is missing', 'state: damaged', '2 finding(s)'] });
    expect(readText(r1)).toBe(recordOf(1, 'selected').replace(/^- Purpose: .*\n/m, ''));
  });

  it('holds a refusal in a revision to its exact fields, and keeps it once a later revision replaces it', () => {
    const page = copyOf();
    const r2 = choice(page, 'r2');
    const declined = recordOf(2, 'declined');
    const when = 'in a declined revision';
    for (const [label, value, want] of [
      [null, null, null],
      ['Selected on', 'soon', `"Selected on" must be a date, YYYY-MM-DD, ${when}`],
      ["Person's words", 'no', `"Person's words" must be the person's reply quoted word for word, in double quotes, ${when}`],
      ["Person's words", '""', `"Person's words" must be the person's reply quoted word for word, in double quotes, ${when}`],
      ['Chosen', 'design', 'Status "declined" does not fit its Selection and Build hand-off fields: "none yet" in Answers, Requested changes, Route, Navigation place, Regions, Blocks, Data fields, States to build, Kit gaps; filled in Person\'s words, Chosen, Selected on; a refusal fills Person\'s words and Selected on at once and leaves every other one "none yet"'],
      ['Route', '/tasks', 'Status "declined" does not fit its Selection and Build hand-off fields: "none yet" in Chosen, Answers, Requested changes, Navigation place, Regions, Blocks, Data fields, States to build, Kit gaps; filled in Person\'s words, Selected on, Route; a refusal fills Person\'s words and Selected on at once and leaves every other one "none yet"'],
    ]) {
      writeFileSync(r2, label ? set(declined, label, value) : declined);
      expect(check.checkTarget(path.join(page, 'r2')), `${label}: ${value}`).toEqual(want ? [`CHOICE.md: [choice] ${want}`] : []);
    }
    writeFileSync(r2, declined);
    expect(run(page)).toEqual({ code: 0, lines: ['state: revision-declined', 'clean: 0 findings'] });
    // A refusal stands with a finding of its frozen page beside it, which is named with it.
    const html = path.join(page, 'r2/proposal.html');
    writeFileSync(html, readText(html).replace('revision r2)"', 'revision r9)"'));
    const out = run(page);
    expect(out.code).toBe(1);
    expect(out.lines.slice(-2)).toEqual(['state: revision-declined', `${out.lines.length - 2} finding(s)`]);
    expect(out.lines.slice(0, -2).every((l) => l.startsWith('r2/proposal.html: '))).toBe(true);
    // A declined revision a later request replaced keeps its words and date, and needs the revision that replaces it.
    writeFileSync(html, readText(path.join(example, 'r2/proposal.html')));
    writeFileSync(r2, recordOf(2, 'replaced-from-declined'));
    expect(check.checkTarget(path.join(page, 'r2'))).toEqual(['CHOICE.md: [record] a declined revision becomes replaced only after the revision that replaces it is written; no written r3 beside it replaces r2']);
    expect(check.recordState(readText(r2))).toBe('replaced-from-declined');
  });

  /**
   * The transitions of the record, each stopped at every publication boundary: nothing written yet, half a temporary
   * file, a whole temporary file, the file renamed. Recovery is what the rows do on their own: temporary files are
   * removed on entry, an uncommitted folder is removed, a pending pair is finished. It must end, and end where it should.
   */
  const BOUNDARIES = ['partial', 'temp', 'renamed'];
  const publish = (file, text, at) => {
    const temp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
    writeFileSync(temp, at === 'partial' ? text.slice(0, Math.floor(text.length / 2)) : text);
    if (at === 'renamed') renameSync(temp, file);
  };
  const recover = (page) => {
    for (let steps = 0; steps < 6; steps += 1) {
      for (const dir of [page, ...readdirSync(page).filter((n) => /^r\d+$/.test(n)).map((n) => path.join(page, n))]) {
        if (lstatSync(dir).isDirectory()) for (const n of readdirSync(dir)) if (/^\..+\.tmp$/.test(n)) rmSync(path.join(dir, n));
      }
      const state = check.entryState(page);
      const revisions = readdirSync(page).filter((n) => /^r\d+$/.test(n)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
      const top = revisions.at(-1);
      if (state === 'uncommitted') rmSync(path.join(page, top), { recursive: true });
      else if (state === 'replace-pending') {
        const before = choice(page, `r${Number(top.slice(1)) - 1}`);
        publish(before, set(readText(before), 'Status', 'replaced'), 'renamed');
      } else return { state, steps };
    }
    return { state: 'no end', steps: 6 };
  };
  /**
   * A page folder with r1 in a record state, and r2 copied from r1 as references/revise.md, step 2, copies it (every file
   * but CHOICE.md), then given the worked example's r2 page, when asked.
   */
  const stage = ({ r1, r2 = 'none' }) => {
    const page = copyOf();
    rmSync(path.join(page, 'r2'), { recursive: true });
    if (r1 === 'unwritten') rmSync(choice(page, 'r1'));
    else if (r1 === 'none') rmSync(path.join(page, 'r1'), { recursive: true });
    else writeFileSync(choice(page, 'r1'), recordOf(1, r1));
    if (r2 !== 'none') {
      cpSync(path.join(page, 'r1'), path.join(page, 'r2'), { recursive: true, filter: (src) => path.basename(src) !== 'CHOICE.md' });
      if (r2 === 'edited') for (const f of ['proposal.html', 'look.json']) writeFileSync(path.join(page, 'r2', f), readText(path.join(example, 'r2', f)));
    }
    return page;
  };

  // Read when a test runs, not when the file is collected.
  const r2Record = () => readText(path.join(example, 'r2/CHOICE.md'));
  // One test per transition: a failure names its trace, and each stays far inside the time limit.
  it.each([
    // [name, staged folder, the file published, its text, the row at each boundary, the row recovery ends in]
    ['make r1', { r1: 'unwritten' }, 'r1', () => recordOf(1, 'awaiting'), ['uncommitted', 'uncommitted', 'awaiting'], ['no-record', 'no-record', 'awaiting']],
    ['answer r1', { r1: 'awaiting' }, 'r1', () => recordOf(1, 'selected'), ['awaiting', 'awaiting', 'selected'], ['awaiting', 'awaiting', 'selected']],
    ['refuse after r1 was shown', { r1: 'awaiting' }, 'r1', () => recordOf(1, 'declined'), ['awaiting', 'awaiting', 'revision-declined'], ['awaiting', 'awaiting', 'revision-declined']],
    ['feedback on r1', { r1: 'awaiting' }, 'r1', () => recordOf(1, 'replaced-from-feedback'), ['awaiting', 'awaiting', 'replaced'], ['awaiting', 'awaiting', 'replaced']],
    ['make r2 after feedback', { r1: 'replaced-from-feedback', r2: 'edited' }, 'r2', () => r2Record(), ['uncommitted', 'uncommitted', 'awaiting'], ['replaced', 'replaced', 'awaiting']],
    ['make r2 over a selected r1', { r1: 'selected', r2: 'edited' }, 'r2', () => set(r2Record(), 'Request', '"Show the list as cards."'), ['uncommitted', 'uncommitted', 'replace-pending'], ['selected', 'selected', 'awaiting']],
    ['make r2 over a declined r1', { r1: 'declined', r2: 'edited' }, 'r2', () => set(r2Record(), 'Request', '"Show me a design after all."'), ['uncommitted', 'uncommitted', 'replace-pending'], ['revision-declined', 'revision-declined', 'awaiting']],
  ])('reaches the expected row at every publication boundary of the transition "%s", and its recovery ends', (name, staged, rev, text, rows, ends) => {
    BOUNDARIES.forEach((at, i) => {
      const page = stage(staged);
      publish(choice(page, rev), text(), at);
      expect(check.entryState(page), `${name}, ${at}`).toBe(rows[i]);
      const first = recover(page);
      expect(first.state, `${name}, ${at}, recovered`).toBe(ends[i]);
      expect(first.steps, `${name}, ${at}, steps`).toBeLessThanOrEqual(2);
      // Recovery again changes nothing: it has ended.
      expect(recover(page), `${name}, ${at}, again`).toEqual({ state: ends[i], steps: 0 });
    });
  });

  // The second half of a revise over an answered revision: r1 retired, stopped at each boundary.
  it.each(['selected', 'declined'])('reaches the expected row at every publication boundary of retiring a %s r1 in a revise, and its recovery ends', (answer) => {
    BOUNDARIES.forEach((at) => {
      const page = stage({ r1: answer, r2: 'edited' });
      writeFileSync(choice(page, 'r2'), r2Record());
      publish(choice(page, 'r1'), set(recordOf(1, answer), 'Status', 'replaced'), at);
      expect(check.entryState(page), `retire ${answer} r1, ${at}`).toBe(at === 'renamed' ? 'awaiting' : 'replace-pending');
      expect(recover(page)).toEqual({ state: 'awaiting', steps: at === 'renamed' ? 0 : 1 });
      // The retired revision keeps its answer: the choice and hand-off, or the refusal and its date.
      expect(readText(choice(page, 'r1'))).toBe(set(recordOf(1, answer), 'Status', 'replaced'));
    });
  });

  it('reaches the expected row at every publication boundary of a refusal before any revision, and of a revision started after it', () => {
    BOUNDARIES.forEach((at) => {
      const page = stage({ r1: 'none' });
      publish(path.join(page, 'declined.md'), '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n', at);
      expect(check.entryState(page), `decline, ${at}`).toBe(at === 'renamed' ? 'declined' : 'no-record');
      expect(recover(page).state).toBe(at === 'renamed' ? 'declined' : 'no-record');
    });
    const later = stage({ r1: 'unwritten' });
    writeFileSync(path.join(later, 'declined.md'), '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n');
    expect(check.entryState(later)).toBe('uncommitted');
    expect(recover(later)).toEqual({ state: 'declined', steps: 1 });
    cpSync(path.join(example, 'r1'), path.join(later, 'r1'), { recursive: true });
    writeFileSync(choice(later, 'r1'), recordOf(1, 'awaiting'));
    expect(check.entryState(later)).toBe('awaiting');
  });

  it.skipIf(process.platform === 'win32')('copies a revision as references/revise.md, step 2, says: never its CHOICE.md, so a copy stopped anywhere is unfinished', () => {
    const step = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    const script = /```bash\n([\s\S]*?)```/.exec(step)[1].replaceAll('r<n+1>', 'r2').replaceAll('r<n>', 'r1').replaceAll('<page-id>', 'team-tasks');
    const page = stage({ r1: 'selected' });
    const copy = () => execFileSync('sh', ['-c', script], { env: { ...process.env, R: path.dirname(page) }, stdio: 'pipe' });
    writeFileSync(path.join(page, 'r1/.CHOICE.md.tmp'), 'half a record');
    copy();
    // Every file but CHOICE.md, as it is; no hidden temporary file.
    const files = readdirSync(path.join(page, 'r1')).filter((n) => n !== 'CHOICE.md' && !n.startsWith('.')).sort();
    expect(readdirSync(path.join(page, 'r2')).sort()).toEqual(files);
    for (const f of files) expect(readText(path.join(page, 'r2', f)), f).toBe(readText(path.join(page, 'r1', f)));
    expect(check.entryState(page)).toBe('uncommitted');
    // An r2 there already stops the copy before it writes anything into it.
    writeFileSync(path.join(page, 'r2/marker'), '');
    expect(copy).toThrow();
    expect(readdirSync(path.join(page, 'r2')).sort()).toEqual([...files, 'marker'].sort());
    // Stopped at any point: the files before copied, the next one half written. The folder holds no record, never half of
    // one, so it is unfinished, and its removal returns to the revision before.
    for (let i = 0; i <= files.length; i += 1) {
      rmSync(path.join(page, 'r2'), { recursive: true, force: true });
      mkdirSync(path.join(page, 'r2'));
      files.slice(0, i).forEach((f) => cpSync(path.join(page, 'r1', f), path.join(page, 'r2', f)));
      if (i < files.length) writeFileSync(path.join(page, 'r2', files[i]), readText(path.join(page, 'r1', files[i])).slice(0, 100));
      expect(check.entryState(page), `stopped after ${i} file(s)`).toBe('uncommitted');
      expect(recover(page), `stopped after ${i} file(s)`).toEqual({ state: 'selected', steps: 1 });
    }
    // A file that fails to copy stops the copy there and fails the block, though a later file would copy: the first file
    // (look.json) cannot be read, the next (proposal.html) can. Root reads it anyway, so the case runs only where it holds.
    if (!canDenyRead) return;
    rmSync(path.join(page, 'r2'), { recursive: true, force: true });
    const [first, ...rest] = files;
    expect(rest.length).toBeGreaterThan(0);
    chmodSync(path.join(page, 'r1', first), 0o000);
    try {
      expect(copy).toThrow();
    } finally {
      chmodSync(path.join(page, 'r1', first), 0o644);
    }
    for (const f of rest) expect(existsSync(path.join(page, 'r2', f)), f).toBe(false);
  });

  /** The rows of the table in references/record.md, "Entering again", with each row's [request, action] pairs. */
  const pairsByRow = () => {
    const section = readText(path.join(skill, 'references/record.md')).split('\n## Entering again\n')[1].split('\n## ')[0];
    const rows = new Map();
    let name = null;
    for (const line of section.split('\n').filter((l) => /^\| *\d* *\| /.test(l))) {
      const cells = line.split('|').slice(1, -1).map((x) => x.trim());
      if (cells[0]) name = /^`([a-z-]+)`$/.exec(cells[1])?.[1];
      rows.set(name, [...(rows.get(name) ?? []), [cells[3], cells[4]]]);
    }
    return rows;
  };
  const requestsByRow = () => new Map([...pairsByRow()].map(([name, pairs]) => [name, pairs.map(([request]) => request)]));

  it('names one action for every reply at hand (D9) in each row it matters to, and "any" elsewhere', () => {
    const D9 = ['none, or the same pending request', 'a reply that carries a choice', 'an explicit refusal', 'a reply that is not a choice, or none', 'a request to see changes before choosing', 'a request that changes the chosen page', 'the person asks to see the page drawn', 'a request to see a design again', 'keep this page'];
    const want = {
      'no-record': ['an explicit refusal', 'anything else'],
      declined: ['the person asks to see the page drawn', 'anything else'],
      'revision-declined': ['a request to see a design again', 'anything else'],
      'page-findings': ['Status selected: none, or the same pending request', 'Status selected: a request that changes the chosen page', 'Status replaced: any', 'a reply that carries a choice', 'an explicit refusal', 'keep this page', 'a request to see changes before choosing', 'a reply that is not a choice, or none'],
      selected: ['none, or the same pending request', 'a request that changes the chosen page'],
      awaiting: ['a reply that carries a choice', 'an explicit refusal', 'a request to see changes before choosing', 'a reply that is not a choice, or none'],
    };
    const rows = requestsByRow();
    expect([...rows.keys()]).toEqual(check.ENTRY_STATES);
    for (const [name, cells] of rows) {
      expect(cells, name).toEqual(want[name] ?? ['any']);
      // Every cell is a reply of D9, "any" or "anything else", for one record Status or for all.
      for (const cell of cells) expect(['any', 'anything else', ...D9], `${name}: ${cell}`).toContain(cell.replace(/^Status [a-z ]+: /, ''));
    }
    // Each reply of D9 has its row: refusal before a page and after one, choice, keep, both kinds of new revision.
    const all = [...rows.values()].flat().map((c) => c.replace(/^Status [a-z ]+: /, ''));
    for (const reply of D9) expect(all, reply).toContain(reply);
  });

  it('pairs each reply (D9) with its own action: refusal, choice, feedback first, new revision first, keep this page', () => {
    const REFUSE = '"Record a refusal" below';
    const ANSWER = '"Record the answer" below';
    const FEEDBACK_FIRST = '`references/revise.md`, the feedback recorded first.';
    const NEW_FIRST = '`references/revise.md`, the new revision published first';
    const ASK = 'ask one short question that settles the choice';
    // Each request cell of a row it matters to, with a part of its action that only that action holds.
    const want = {
      'no-record': { 'an explicit refusal': `${REFUSE}, before any revision.`, 'anything else': 'Start: `references/propose.md`, `r1`.' },
      declined: { 'the person asks to see the page drawn': 'Start `r1`: `references/propose.md`.', 'anything else': 'Hand back no chosen design with the recorded refusal' },
      'revision-declined': { 'a request to see a design again': NEW_FIRST, 'anything else': 'Hand back no chosen design, the revision folder and the recorded refusal' },
      'page-findings': {
        'Status selected: none, or the same pending request': 'Return the revision folder and name the findings; ask nothing.',
        'Status selected: a request that changes the chosen page': 'As row 11.',
        'Status replaced: any': 'As row 13, and name the findings.',
        'a reply that carries a choice': ANSWER,
        'an explicit refusal': `${REFUSE}; check again.`,
        'keep this page': `Ask the one short question that settles the choice, as row 12 does.`,
        'a request to see changes before choosing': FEEDBACK_FIRST,
        'a reply that is not a choice, or none': 'keep this page and choose, or draw the next revision',
      },
      selected: { 'none, or the same pending request': 'draw nothing, ask nothing', 'a request that changes the chosen page': NEW_FIRST },
      awaiting: {
        'a reply that carries a choice': ANSWER,
        'an explicit refusal': `${REFUSE}; check again.`,
        'a request to see changes before choosing': FEEDBACK_FIRST,
        'a reply that is not a choice, or none': ASK,
      },
    };
    const others = { [REFUSE]: 'a refusal', [ANSWER]: 'an answer', [FEEDBACK_FIRST]: 'feedback first', [NEW_FIRST]: 'new revision first' };
    for (const [name, pairs] of pairsByRow()) {
      if (!want[name]) continue;
      expect(pairs.map(([request]) => request), name).toEqual(Object.keys(want[name]));
      for (const [request, action] of pairs) {
        const part = want[name][request];
        expect(action, `${name}: ${request}`).toContain(part);
        // No action holds the mark of another kind of action: a refusal never records an answer, and so on.
        for (const [mark, kind] of Object.entries(others)) if (!part.includes(mark)) expect(action, `${name}: ${request} is not ${kind}`).not.toContain(mark);
      }
    }
  });
});

describe('the bounds of a hostile page: uses of uses, echoed values, the number of findings', () => {
  const base = readText(path.join(skill, 'assets/proposals/account-settings/r1/proposal.html'));
  const before = (html, at, body) => html.slice(0, html.indexOf(at)) + body + html.slice(html.indexOf(at));
  const marks = (html) => check.checkPage(html, { survey: null }).findings.filter((f) => f.startsWith('[mark]'));
  const OUTSIDE = '[mark] a <use> stands outside a logo (.d-logo) and the logo definition (svg.brand-defs); a use draws only the logo, inside a .d-logo';

  it('counts the uses of the whole page and refuses a chain of uses outside the logo definition', () => {
    expect(marks(base)).toEqual([]);
    // A use chain outside svg.brand-defs: level i holds two uses of level i+1, 30 levels deep (2^30 shapes drawn).
    const levels = 30;
    for (const [tag, id] of [['g', 'u'], ['symbol', 's']]) {
      let defs = '';
      for (let i = 0; i < levels; i += 1) defs += `<${tag} id="${id}${i}"><use href="#${id}${i + 1}"/><use href="#${id}${i + 1}"/></${tag}>`;
      defs += `<${tag} id="${id}${levels}"><path d="M0 0h1v1z"/></${tag}>`;
      const page = before(base, '<main', `<svg aria-hidden="true" width="0" height="0"><defs>${defs}</defs><use href="#${id}0"/></svg>`);
      const found = marks(page);
      expect(found.filter((f) => /^\[mark\] the page holds \d+ <use> elements, more than the \d+ its logos/.test(f)), tag).toHaveLength(1);
      expect(found.filter((f) => f.includes('that holds another <use>')).length, tag).toBe(2 * (levels - 1) + 1);
    }
  });

  it('refuses a use of the logo outside a .d-logo, and a logo id that leads to another use first', () => {
    const loose = before(base, '<main', '<svg aria-hidden="true"><use href="#brand-mark"/></svg>');
    expect(marks(loose)).toEqual([OUTSIDE]);
    // An element with the logo's id ahead of the definition is what every logo draws: it holds a use, so it is refused.
    const body = base.indexOf('<body>') + '<body>'.length;
    const first = `${base.slice(0, body)}<svg aria-hidden="true" width="0" height="0"><g id="brand-mark"><use href="#brand-mark"/></g></svg>${base.slice(body)}`;
    const found = marks(first);
    expect(found).toContain(OUTSIDE);
    expect(found.filter((f) => f.startsWith('[mark] a <use> refers to "#brand-mark", an element outside the logo definition (svg.brand-defs) that holds another <use>')).length).toBeGreaterThan(1);
  });

  it('echoes a page value in a finding through snippet, never whole', () => {
    const long = 'x'.repeat(5000);
    const page = before(base, '</head>', `<meta http-equiv="refresh" content="0"><meta http-equiv="${long}">`)
      .replace('<main', `<main data-x="1"><a href="javascript:${long}">a</a><a href="https://${long}">b</a><i style="background:url(https://${long})"></i`);
    const findings = check.checkPage(page, { survey: null }).findings;
    const echoes = findings.filter((f) => f.includes('xxxx'));
    expect(echoes.length).toBeGreaterThanOrEqual(4);
    for (const f of echoes) {
      expect(f.length, f.slice(0, 80)).toBeLessThan(400);
      expect(f).not.toContain('x'.repeat(41));
    }
    expect(echoes).toContain(`[external] <meta http-equiv=${JSON.stringify(long.slice(0, 40))}> is not allowed; the page keeps only the skeleton's meta`);
  });

  it('lists at most ten page values in one finding, then how many more, however many short values the page holds', () => {
    const dir = path.join(tmp, `dcp-list-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir);
    try {
      const file = path.join(dir, 'proposal.html');
      const tasks = readText(path.join(skill, 'assets/proposals/team-tasks/r2/proposal.html'));
      const at = tasks.indexOf('</fieldset>', tasks.indexOf('data-q="option"'));
      // Five thousand more option cards in the answer block, each value and data-say short enough to be echoed whole.
      const cards = Array.from({ length: 5000 }, (_, i) => `<label><input type="radio" name="option" value="Z${i}" data-say="${'y'.repeat(40)}"> <b>N</b></label>`).join('');
      writeFileSync(file, tasks.slice(0, at) + cards + tasks.slice(at));
      const lines = [];
      expect(check.main([file], { log: (l) => lines.push(l), error: (l) => lines.push(l) })).toBe(1);
      const differ = lines.filter((l) => l.includes('the options of the answer block'));
      expect(differ).toHaveLength(1);
      expect(differ[0]).toContain(', and 4992 more)');
      expect(differ[0].split(' say ').length - 1).toBeLessThanOrEqual(20);
      for (const l of lines) expect(l.length, l.slice(0, 80)).toBeLessThan(2000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // 300 external links, 5 section findings, 1 options finding, 1 answer finding and the example's
  // frame-look block, which without the look file beside it is one finding; the lines that fit in 16 KB, then
  // the line for the rest and the summary.
  const BOUNDS_TOTAL = '308 finding(s)';
  const BOUNDS_LINES = 200;
  it('stops the output before the line that would pass 16 KB, then one line for the rest, and counts them all', () => {
    const dir = path.join(tmp, `dcp-bounds-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir);
    try {
      const file = path.join(dir, 'proposal.html');
      // Three hundred links that point outside the page, a finding each.
      writeFileSync(file, base.replace('<main', `<main data-x="1">${Array.from({ length: 300 }, (_, i) => `<a href="https://x.invalid/${i}">a</a>`).join('')}</main><main`));
      const lines = [];
      const code = check.main([file], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
      const total = Number(/^(\d+) finding\(s\)$/.exec(lines.at(-1))[1]);
      expect(code).toBe(1);
      // 300 external links, and the page's own findings beside them, every one counted.
      expect(lines.at(-1)).toBe(BOUNDS_TOTAL);
      expect(lines).toHaveLength(BOUNDS_LINES);
      expect(lines.at(-2)).toBe(`... and ${total - (BOUNDS_LINES - 2)} more finding(s), not shown; fix these and check again`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints at most 200 findings when they fit in 16 KB, then one line for the rest, and counts them all', () => {
    const dir = path.join(tmp, `dcp-cap-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir);
    try {
      const file = path.join(dir, 'proposal.html');
      // 250 elements the page may not hold, a finding of under 60 bytes each, and the page's own 8 findings beside them:
      // 258 findings in about 13 KB, so the 200 cap stops the output before the byte budget does. An applet has one
      // finding; an object would add the longer one of an embedding element.
      writeFileSync(file, base.replace('<main', `<main data-x="1">${'<applet></applet>'.repeat(250)}</main><main`));
      const lines = [];
      expect(check.main([file], { log: (l) => lines.push(l), error: (l) => lines.push(l) })).toBe(1);
      const shown = lines.slice(0, -2);
      expect(shown).toHaveLength(200);
      for (const l of shown) expect(Buffer.byteLength(l), l).toBeLessThan(60);
      expect(lines.at(-2)).toBe('... and 58 more finding(s), not shown; fix these and check again');
      expect(lines.at(-1)).toBe('258 finding(s)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the target of a page folder check, the Revision marker, the mixed finding, and long page values', () => {
  const example = path.join(skill, 'assets/proposals/team-tasks');
  const made = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });
  /** A fresh record folder holding a copy of the team-tasks page folder (r1 replaced after feedback, r2 awaiting selection). */
  const recordFolder = () => {
    const root = path.join(tmp, `dcp-s22-${Math.random().toString(36).slice(2)}`);
    made.push(root);
    cpSync(example, path.join(root, 'team-tasks'), { recursive: true });
    return root;
  };
  const run = (target) => {
    const lines = [];
    const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    return { code, lines };
  };
  const set = (text, label, value) => text.replace(new RegExp(`^- ${label}:.*$`, 'm'), `- ${label}: ${value}`);
  const canDenyRead = process.platform !== 'win32' && process.getuid?.() !== 0;

  it('reads a folder as a page folder only by its page id and a revision or declined.md in it, else names it', () => {
    const root = recordFolder();
    const notPage = (name, why) => [`${name}: [record] not a page folder: ${why}; give the check a page folder ($R/<page-id>), a revision folder or a page`, '1 finding(s)'];
    const other = 'it holds no revision folder (r1, r2, ...) and no declined.md, but other entries';
    // The record folder itself, a typo for its page folder.
    expect(run(root)).toEqual({ code: 1, lines: notPage(path.basename(root), other) });
    mkdirSync(path.join(root, 'notes'));
    writeFileSync(path.join(root, 'notes/todo.txt'), 'x');
    expect(run(path.join(root, 'notes'))).toEqual({ code: 1, lines: notPage('notes', other) });
    mkdirSync(path.join(root, 'Team_Tasks/r1'), { recursive: true });
    expect(run(path.join(root, 'Team_Tasks'))).toEqual({ code: 1, lines: notPage('Team_Tasks', 'its name is no page id (lower-case letters, digits and single hyphens)') });
    // A page folder made before r1, with nothing in it but hidden files, has no record yet.
    mkdirSync(path.join(root, 'new-page'));
    writeFileSync(path.join(root, 'new-page/.DS_Store'), '');
    expect(run(path.join(root, 'new-page'))).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
    expect(run(path.join(root, 'team-tasks'))).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
  });

  it('refuses a page that is a link leading nowhere, and reads Replaces none or missing on r2 as a record finding', () => {
    const root = recordFolder();
    const page = path.join(root, 'team-tasks');
    const html = path.join(page, 'r2/proposal.html');
    rmSync(html);
    symlinkSync(path.join(root, 'nowhere.html'), html);
    const refusal = 'r2/proposal.html: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder';
    expect(run(page).lines).toEqual([refusal, 'state: damaged', '1 finding(s)']);
    expect(run(path.join(page, 'r2')).lines[0]).toBe(refusal.replace('r2/', ''));
    unlinkSync(html);
    cpSync(path.join(example, 'r2/proposal.html'), html);
    const r2 = path.join(page, 'r2/CHOICE.md');
    const text = readText(path.join(example, 'r2/CHOICE.md'));
    writeFileSync(r2, set(text, 'Replaces', 'none'));
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [choice] Replaces is "none"; revision r2 replaces r1', 'state: record-findings', '1 finding(s)']);
    writeFileSync(r2, text.replace(/^- Replaces:.*\n/m, ''));
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [choice] field "Replaces" is missing', 'state: record-findings', '1 finding(s)']);
    // With r1 not replaced, the lineage is broken whatever Replaces holds.
    const r1 = path.join(page, 'r1/CHOICE.md');
    writeFileSync(r1, set(readText(r1), 'Status', 'awaiting selection'));
    writeFileSync(r2, set(text, 'Replaces', 'none'));
    expect(run(page).lines.slice(-2)).toEqual(['state: lineage-broken', '1 finding(s)']);
  });

  it('reserves page ids shaped like a revision: a page folder r1 is named in a finding, and a missing one is no page', () => {
    const root = recordFolder();
    const page = path.join(root, 'r1');
    cpSync(path.join(skill, 'assets/proposals/account-settings/r1'), path.join(page, 'r1'), { recursive: true });
    writeFileSync(path.join(page, 'r1/CHOICE.md'), set(readText(path.join(page, 'r1/CHOICE.md')), 'Page id', 'r1'));
    const finding = 'r1: [record] the page id is lower-case letters, digits and single hyphens, and never a revision name (r1, r2, ...)';
    expect(check.checkTarget(path.join(page, 'r1'))).toEqual([finding]);
    expect(check.entryState(page)).toBe('page-findings');
    expect(run(path.join(page, 'r1'))).toEqual({ code: 1, lines: [finding, '1 finding(s)'] });
    // A page id shaped like a revision, with no folder yet, is an input error, never state no-record.
    const fresh = recordFolder();
    expect(run(path.join(fresh, 'r7')).code).toBe(2);
    for (const id of ['r', 'r0', 'r01', 'rr1', 'r1-list']) expect(run(path.join(fresh, id)), id).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
  });

  it('prints state no-record for a page id with no folder yet, and an input error when its record folder is missing', () => {
    const root = recordFolder();
    expect(run(path.join(root, 'next-page'))).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
    expect(run(path.join(root, 'no-such-folder/next-page')).code).toBe(2);
    expect(run(path.join(root, 'team-tasks/r9')).code).toBe(2);
  });

  it('reads a missing target as a page folder only inside a record folder, else as an input error', () => {
    const root = recordFolder();
    const missing = (target) => ({ code: 2, lines: [`no such file or folder: ${target.length > 40 ? `${target.slice(0, 20)}...${target.slice(-20)}` : target}`] });
    // A page named without .html inside a revision folder, and a page id inside a page folder.
    for (const rel of ['team-tasks/r2/proposal', 'team-tasks/proposal']) expect(run(path.join(root, rel))).toEqual(missing(path.join(root, rel)));
    // A mistyped page id in the record folder cannot be told from a new page.
    expect(run(path.join(root, 'team-taks'))).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
  });

  it('prints state damaged when a page folder check is refused or cannot read the folder', () => {
    const root = recordFolder();
    symlinkSync(path.join(root, 'team-tasks'), path.join(root, 'linked-page'));
    expect(run(path.join(root, 'linked-page'))).toEqual({ code: 1, lines: ['linked-page: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder', 'state: damaged', '1 finding(s)'] });
    symlinkSync(root, path.join(tmp, path.basename(root) + '-link'));
    made.push(path.join(tmp, path.basename(root) + '-link'));
    const through = run(path.join(tmp, path.basename(root) + '-link', 'next-page'));
    expect(through.code).toBe(1);
    expect(through.lines.slice(-2)).toEqual(['state: damaged', '1 finding(s)']);
    if (!canDenyRead) return;
    chmodSync(root, 0o000);
    try {
      expect(run(path.join(root, 'team-tasks'))).toEqual({ code: 1, lines: ['team-tasks: [record] the page folder cannot be read', 'state: damaged', '1 finding(s)'] });
    } finally {
      chmodSync(root, 0o755);
    }
  });

  it('removes only the template unchanged: a Revision missing, empty, naming another revision or no revision name, or the placeholder in a written file, is damaged and kept', () => {
    const root = recordFolder();
    const page = path.join(root, 'team-tasks');
    const file = path.join(page, 'r2/CHOICE.md');
    const written = readText(file);
    const placeholder = /^- Revision: (.*)$/m.exec(readText(path.join(skill, 'templates/CHOICE.md')))[1];
    for (const [revision, want] of [['r1', 'damaged'], ['r3', 'damaged'], [placeholder, 'damaged'], ['', 'damaged'], ['R2', 'damaged'], ['r2 (draft)', 'damaged'], [null, 'damaged']]) {
      writeFileSync(file, revision === null ? written.replace(/^- Revision:.*\n/m, '') : set(written, 'Revision', revision));
      expect(check.entryState(page), String(revision)).toBe(want);
    }
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [record] has no "- Revision:" line; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    // The placeholder Revision in a file someone wrote is no unfinished record, and its finding names the file it found.
    writeFileSync(file, set(written, 'Revision', placeholder));
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [record] keeps the template\'s placeholder Revision but differs from templates/CHOICE.md; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    // Only the template unchanged, byte for byte, is unfinished.
    writeFileSync(file, readFileSync(path.join(skill, 'templates/CHOICE.md')));
    expect(run(page).lines).toEqual(['r2: [record] a CHOICE.md that is templates/CHOICE.md unchanged: an unfinished revision, removed before the record is read again', 'state: uncommitted', '1 finding(s)']);
    writeFileSync(file, set(written, 'Revision', 'R2'));
    expect(run(page).lines[0]).toBe('r2/CHOICE.md: [record] names Revision "R2", no revision folder name; the record is kept and reported, never removed');
    // A Revision naming another revision is no copy (references/revise.md never copies CHOICE.md): kept and reported.
    writeFileSync(file, set(written, 'Revision', 'r1'));
    expect(run(page).lines).toEqual(['r2/CHOICE.md: [record] names Revision "r1", another revision; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)']);
    expect(readText(file)).toBe(set(written, 'Revision', 'r1'));
  });

  it('names every selection and hand-off field in the mixed finding of a replaced record', () => {
    const NONE = 'none yet';
    const SELECTION = ["Person's words", 'Chosen', 'Answers', 'Requested changes', 'Selected on', 'Route', 'Navigation place', 'Regions', 'Blocks', 'Data fields', 'States to build', 'Kit gaps'];
    // A refusal a later request replaced, but with Chosen filled: Chosen is what breaks the shape.
    let text = SELECTION.reduce((t, l) => set(t, l, NONE), readText(path.join(example, 'r1/CHOICE.md')));
    text = set(set(set(set(text, 'Status', 'replaced'), "Person's words", '"Forget it."'), 'Selected on', '2026-12-08'), 'Chosen', 'a');
    expect(check.recordState(text)).toBe('mixed');
    const root = recordFolder();
    writeFileSync(path.join(root, 'team-tasks/r1/CHOICE.md'), text);
    const mixed = check.checkTarget(path.join(root, 'team-tasks/r1')).find((f) => f.includes('does not fit'));
    expect(mixed).toContain('"none yet" in Answers, Requested changes, Route, Navigation place, Regions, Blocks, Data fields, States to build, Kit gaps; filled in Person\'s words, Chosen, Selected on;');
  });

  it('walks the subtree a <use> refers to once, however many uses refer to it', () => {
    const base = readText(path.join(skill, 'assets/proposals/account-settings/r1/proposal.html'));
    // One element outside the logo definition holding a use and 30000 shapes, referred to by 30000 uses: walked once
    // per use, it is 900 million steps; walked once, it is a fraction of a second.
    const n = 30000;
    const big = `<svg aria-hidden="true" width="0" height="0"><g id="t"><use href="#t"/>${'<path d="M0 0"/>'.repeat(n)}</g>${'<use href="#t"/>'.repeat(n)}</svg>`;
    const page = base.replace('<main', `${big}<main`);
    const started = performance.now();
    const { findings } = check.checkPage(page, { survey: null });
    expect(performance.now() - started).toBeLessThan(5000);
    expect(findings.filter((f) => f.includes('that holds another <use>'))).toHaveLength(n + 1);
  });

  it('cuts every unquoted page or record value it echoes to 40 characters, a long id included', () => {
    const long = 'y'.repeat(5000);
    const flowPage = readText(path.join(skill, 'assets/proposals/invite-teammate/r1/proposal.html'));
    // Two flow boxes on one cell, the second with a long label; a section and a drawing with a long id.
    const page = flowPage
      .replace('data-row="3" data-col="2">Already in the team?', `data-row="3" data-col="2">${long}`)
      .replace('data-end="stop" data-row="4" data-col="1">', 'data-end="stop" data-row="3" data-col="2">')
      .replace(/<main[^>]*>/, (m) => `${m}<section class="sec" id="${long}"></section>`);
    const echoes = check.checkPage(page, { survey: null }).findings.filter((f) => f.includes('yyyy'));
    expect(echoes.length).toBeGreaterThanOrEqual(2);
    for (const f of echoes) {
      expect(f.length, f.slice(0, 80)).toBeLessThan(400);
      expect(f).not.toContain('y'.repeat(41));
    }
    expect(echoes).toContain(`[sections] unknown section #${'y'.repeat(40)}...`);
    expect(echoes.some((f) => f.includes(`and ${JSON.stringify('y'.repeat(40))} sit on one cell`))).toBe(true);
    // The record: a long Replaces and a long Status of the revision before are echoed cut as well.
    const root = recordFolder();
    const r2 = path.join(root, 'team-tasks/r2/CHOICE.md');
    writeFileSync(r2, set(readText(r2), 'Replaces', long));
    const wrong = run(path.join(root, 'team-tasks')).lines;
    expect(wrong.slice(-2)).toEqual(['state: record-findings', '1 finding(s)']);
    expect(wrong[0]).toBe(`r2/CHOICE.md: [choice] Replaces is ${JSON.stringify('y'.repeat(40))}; revision r2 replaces r1`);
    const far = `r${'9'.repeat(5000)}`;
    writeFileSync(r2, set(readText(r2), 'Replaces', far));
    const broken = run(path.join(root, 'team-tasks')).lines;
    expect(broken.slice(-2)).toEqual(['state: lineage-broken', '1 finding(s)']);
    expect(broken[0]).toBe(`r2/CHOICE.md: [record] Replaces ${JSON.stringify(far.slice(0, 40))}, and r1 beside it is "replaced" (replaced-from-feedback): r2 does not follow from r1`);
    writeFileSync(r2, readText(path.join(example, 'r2/CHOICE.md')));
    const r1 = path.join(root, 'team-tasks/r1/CHOICE.md');
    writeFileSync(r1, set(readText(r1), 'Status', long));
    for (const line of run(path.join(root, 'team-tasks')).lines) expect(line).not.toContain('y'.repeat(41));
  });

  it('keeps the record prose on the rules the check follows', () => {
    const record = readText(path.join(skill, 'references/record.md'));
    const revise = readText(path.join(skill, 'references/revise.md'));
    // The copy itself runs in the test of references/revise.md, step 2; the record says what it leaves out.
    expect(record).toContain('`references/revise.md` copies every file of `r<n>` into `r<n+1>` but CHOICE.md');
    for (const text of [record, revise]) expect(text).toContain('the new request when a selected or declined page is replaced');
    expect(record).toContain('only the highest revision folder is removed this way');
    expect(record).toContain('a lower revision is never removed');
    // The check line runs from the project root, as every command of references/propose.md does, with S and R set there.
    const line = '`node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>/.CHOICE.md.tmp"` before the rename and `node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"` after it; `S` is the skill\'s folder and `R` the record folder, set by the `S=` and `R=` lines in references/propose.md, and `<page-id>` and `<revision>` name the record\'s page and revision.';
    for (const rec of ['templates/CHOICE.md', 'assets/proposals/team-tasks/CHOICE.selected.md', ...examples().map((rev) => path.relative(skill, path.join(rev, 'CHOICE.md')))]) expect(readText(path.join(skill, rec)), rec).toContain(line);
    expect(readText(path.join(skill, 'references/propose.md'))).toMatch(/^S=/m);
    // SKILL.md points at the list of hand-backs instead of restating it.
    const ending = readText(path.join(skill, 'SKILL.md')).split('## Every task ends with')[1];
    expect(ending).toContain('`references/record.md`, "Every task ends with"');
    expect(ending).not.toContain('state:');
  });
});

describe('the read status of each file, calendar dates, publication over a link, bounded reads and output', () => {
  const example = path.join(skill, 'assets/proposals/team-tasks');
  const made = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });
  /** A fresh folder holding a record folder, proposals, with a copy of the team-tasks page folder; returns the page folder. */
  const pageFolder = () => {
    const root = path.join(tmp, `dcp-s27-${Math.random().toString(36).slice(2)}`);
    made.push(root);
    cpSync(example, path.join(root, 'proposals/team-tasks'), { recursive: true });
    return path.join(root, 'proposals/team-tasks');
  };
  const run = (target) => {
    const lines = [];
    const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    return { code, lines };
  };
  const stateOf = (page) => /^state: (.*)$/.exec(run(page).lines.at(-2) ?? '')?.[1];
  const set = (text, label, value) => text.replace(new RegExp(`^- ${label}:.*$`, 'm'), `- ${label}: ${value}`);
  const selected = readText(path.join(example, 'CHOICE.selected.md'));
  const whole = (date) => `# Declined\n\n- Date: ${date}\n- Person's words: "Forget it."\n`;
  const canDenyRead = process.platform !== 'win32' && process.getuid?.() !== 0;
  const canLink = process.platform !== 'win32';
  // The CHOICE.md lines of a three-line record, checked without its page.
  const CHOICE_TMP_LINES = 32;

  it('takes readability from the read status of each file, never from the words of a finding', () => {
    const page = pageFolder();
    const file = path.join(page, 'r2/CHOICE.md');
    // Each Status is short enough to be echoed whole (40 characters).
    for (const quote of ['not a regular file', '9 bytes, over the 1 byte cap', 'a symbolic link']) {
      writeFileSync(file, set(selected, 'Status', `x: [record] ${quote}`));
      const { lines } = run(page);
      expect(lines.slice(-2, -1), quote).toEqual(['state: record-findings']);
      expect(lines[0], quote).toBe(`r2/CHOICE.md: [choice] unknown Status "x: [record] ${quote}"; one of awaiting selection, selected, declined, replaced`);
    }
    // The status itself: every file the check reads, by name; not an enumerable part of the list of findings.
    const found = check.checkTarget(path.join(example, 'r2'));
    expect(found).toEqual([]);
    expect(found.fileStatus).toEqual({ 'proposal.html': 'read', 'look.json': 'read', 'CHOICE.md': 'read', 'r1/proposal.html': 'read' });
    expect(Object.keys(found)).toEqual([]);
  });

  it.skipIf(!canLink)('checks the record beside a page it cannot read, so a record not yet published is never let through unchecked', () => {
    const page = pageFolder();
    const rev = path.join(page, 'r2');
    writeFileSync(path.join(rev, '.CHOICE.md.tmp'), '# Proposal record\n\n- Page id: team-tasks\n- Revision: r2\n');
    for (const make of [() => mkdirSync(path.join(rev, 'proposal.html')), () => symlinkSync(path.join(example, 'r2/proposal.html'), path.join(rev, 'proposal.html'))]) {
      rmSync(path.join(rev, 'proposal.html'), { recursive: true, force: true });
      make();
      // The command refuses the publication first: the page folder is damaged by the unreadable page.
      expect(run(path.join(rev, '.CHOICE.md.tmp'))).toEqual({ code: 1, lines: ['CHOICE.md: [record] team-tasks/r2: the record is damaged; nothing is published over it: report the findings with the folder\'s absolute path and ask the person what to do', '1 finding(s)'] });
      const found = check.checkTarget(rev, { choice: '.CHOICE.md.tmp' });
      expect(found[0]).toMatch(/^proposal\.html: \[record\] (?:not a regular file|a symbolic link)/);
      expect(found).toContain('CHOICE.md: [choice] field "Status" is missing');
      expect(found.filter((l) => l.startsWith('CHOICE.md: '))).toHaveLength(CHOICE_TMP_LINES);
      expect(found.fileStatus['proposal.html']).toBe('unreadable');
      expect(found.fileStatus['CHOICE.md']).toBe('read');
      expect(stateOf(page)).toBe('damaged');
    }
  });

  it.skipIf(!canDenyRead)('names a page or a refusal it has no permission to read, and still checks the record beside the page', () => {
    const page = pageFolder();
    const html = path.join(page, 'r2/proposal.html');
    chmodSync(html, 0o000);
    try {
      const found = check.checkTarget(path.join(page, 'r2'));
      expect(found[0]).toBe('proposal.html: [record] cannot be read (EACCES)');
      expect(found.fileStatus).toMatchObject({ 'proposal.html': 'unreadable', 'CHOICE.md': 'read' });
      expect(run(page).lines).toEqual(['r2/proposal.html: [record] cannot be read (EACCES)', 'state: damaged', '1 finding(s)']);
    } finally {
      chmodSync(html, 0o644);
    }
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    const mark = path.join(page, 'declined.md');
    writeFileSync(mark, whole('2026-12-08'));
    chmodSync(mark, 0o000);
    try {
      expect(run(mark)).toEqual({ code: 1, lines: ['declined.md: [record] cannot be read (EACCES)', '1 finding(s)'] });
      expect(run(page).lines.slice(-2)).toEqual(['state: damaged', '1 finding(s)']);
    } finally {
      chmodSync(mark, 0o644);
    }
  });

  it('reads every date it checks as a real calendar day: Selected on and the date of a refusal', () => {
    const page = pageFolder();
    const file = path.join(page, 'r2/CHOICE.md');
    for (const [date, ok] of [['2026-02-29', false], ['2026-13-45', false], ['2026-04-31', false], ['2026-00-10', false], ['1900-02-29', false], ['2028-02-29', true], ['2000-02-29', true], ['2026-12-31', true]]) {
      writeFileSync(file, set(selected, 'Selected on', date));
      const dated = check.checkTarget(path.join(page, 'r2')).filter((f) => f.includes('Selected on'));
      expect(dated, date).toEqual(ok ? [] : ['CHOICE.md: [choice] "Selected on" must be a date, YYYY-MM-DD, once selected']);
    }
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    const mark = path.join(page, 'declined.md');
    for (const [date, state] of [['2026-02-29', 'damaged'], ['2026-13-45', 'damaged'], ['2028-02-29', 'declined']]) {
      writeFileSync(mark, whole(date));
      expect(stateOf(page), date).toBe(state);
      expect(run(mark).code, date).toBe(state === 'declined' ? 0 : 1);
    }
  });

  it('reads an unclosed 250 KB quote in linear time, in CHOICE.md and in a refusal', () => {
    const page = pageFolder();
    const quote = `"${'a '.repeat(125_000)}`;
    writeFileSync(path.join(page, 'r2/CHOICE.md'), set(selected, "Person's words", quote));
    let started = performance.now();
    const found = check.checkTarget(path.join(page, 'r2'));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(found).toContain('CHOICE.md: [choice] "Person\'s words" must be the person\'s reply quoted word for word, in double quotes, once selected');
    // A refusal before any revision: the page folder holds no revision.
    rmSync(path.join(page, 'r1'), { recursive: true });
    rmSync(path.join(page, 'r2'), { recursive: true });
    const mark = path.join(page, '.declined.md.tmp');
    writeFileSync(mark, `# Declined\n\n- Date: 2026-12-08\n- Person's words: ${quote}\n`);
    started = performance.now();
    // Published, the broken refusal would leave the page folder damaged: refused, with the finding that makes it so.
    expect(run(mark).lines).toEqual(['declined.md: [record] team-tasks: the record is no-record; published, it would leave the record damaged: a drawing starts r1 (references/propose.md); a refusal before it is a whole declined.md ("Record a refusal")', '.declined.md.tmp: [record] "- Person\'s words:" is missing or not the refusal quoted word for word, in double quotes', '2 finding(s)']);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it.skipIf(!canLink)('refuses to publish a record or a refusal over a link or a folder, and names a linked declined.md damaged beside a revision', () => {
    const page = pageFolder();
    const elsewhere = path.join(path.dirname(path.dirname(page)), 'elsewhere.md');
    writeFileSync(elsewhere, 'x');
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), readText(path.join(page, 'r2/CHOICE.md')));
    rmSync(path.join(page, 'r2/CHOICE.md'));
    symlinkSync(elsewhere, path.join(page, 'r2/CHOICE.md'));
    expect(run(path.join(page, 'r2/.CHOICE.md.tmp'))).toEqual({ code: 1, lines: ['CHOICE.md: [record] a symbolic link; renaming .CHOICE.md.tmp over a link to a file would replace the link itself, and mv -f onto a link to a folder would move the file into that folder, so it is refused and the file is not published', '1 finding(s)'] });
    writeFileSync(path.join(page, '.declined.md.tmp'), whole('2026-12-08'));
    symlinkSync(elsewhere, path.join(page, 'declined.md'));
    expect(run(path.join(page, '.declined.md.tmp'))).toEqual({ code: 1, lines: ['declined.md: [record] a symbolic link; renaming .declined.md.tmp over a link to a file would replace the link itself, and mv -f onto a link to a folder would move the file into that folder, so it is refused and the file is not published', '1 finding(s)'] });
    rmSync(path.join(page, 'declined.md'));
    mkdirSync(path.join(page, 'declined.md'));
    expect(run(path.join(page, '.declined.md.tmp')).lines[0]).toBe('declined.md: [record] not a regular file; renaming .declined.md.tmp over it would not put the file in its place, so the file is not published');
    // Beside a written revision a declined.md decides nothing, but a link or a folder there is still damage.
    rmSync(path.join(page, 'r2/CHOICE.md'));
    renameSync(path.join(page, 'r2/.CHOICE.md.tmp'), path.join(page, 'r2/CHOICE.md'));
    expect(run(page).lines).toEqual(['declined.md: [record] not a regular file', 'state: damaged', '1 finding(s)']);
    rmSync(path.join(page, 'declined.md'), { recursive: true });
    symlinkSync(elsewhere, path.join(page, 'declined.md'));
    expect(stateOf(page)).toBe('damaged');
    rmSync(path.join(page, 'declined.md'));
    writeFileSync(path.join(page, 'declined.md'), whole('2026-12-08'));
    expect(stateOf(page)).toBe('awaiting');
  });

  it.skipIf(!canLink)('names a linked declined.md as its own finding beside a damaged highest record', () => {
    const page = pageFolder();
    const elsewhere = path.join(path.dirname(path.dirname(page)), 'elsewhere.md');
    writeFileSync(elsewhere, 'x');
    const kept = readFileSync(path.join(page, 'r2/CHOICE.md'));
    const mark = 'declined.md: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder';
    symlinkSync(elsewhere, path.join(page, 'declined.md'));
    // r3 is a link to r2: the highest record is damaged, and the linked mark beside it is still reported.
    symlinkSync('r2', path.join(page, 'r3'));
    expect(run(page)).toEqual({ code: 1, lines: ['r3: [record] a symbolic link, not a revision folder', mark, 'state: damaged', '2 finding(s)'] });
    unlinkSync(path.join(page, 'r3'));
    // A highest record that cannot be read: CHOICE.md is a folder.
    mkdirSync(path.join(page, 'r3'));
    mkdirSync(path.join(page, 'r3/CHOICE.md'));
    expect(run(page)).toEqual({ code: 1, lines: ['r3/CHOICE.md: [record] not a regular file; the record cannot be read', mark, 'state: damaged', '2 finding(s)'] });
    expect(readFileSync(path.join(page, 'r2/CHOICE.md')).equals(kept), 'r2/CHOICE.md is byte for byte the same').toBe(true);
  });

  it.skipIf(!canLink)('never publishes through a linked revision or page folder, nor a temporary entry that is no file', () => {
    // The documented publication: check .<name>.tmp, and only when the check passes, mv -f it over its name.
    const publish = (tmpFile) => {
      const result = run(tmpFile);
      if (result.code === 0) execFileSync('mv', ['-f', tmpFile, path.join(path.dirname(tmpFile), path.basename(tmpFile).slice(1, -'.tmp'.length))]);
      return result;
    };
    const page = pageFolder();
    const kept = readFileSync(path.join(page, 'r2/CHOICE.md'));
    // r3 is a symbolic link to r2: r3/.CHOICE.md.tmp lands in r2, and mv -f onto r3/CHOICE.md would overwrite r2's record.
    symlinkSync('r2', path.join(page, 'r3'));
    writeFileSync(path.join(page, 'r3/.CHOICE.md.tmp'), set(readText(path.join(page, 'r2/CHOICE.md')), 'Revision', 'r3'));
    expect(publish(path.join(page, 'r3/.CHOICE.md.tmp'))).toEqual({ code: 1, lines: [`.CHOICE.md.tmp: [record] the path to it passes through a symbolic link (${ends(path.join(page, 'r3'))}), which the check does not follow; give its real path`, '1 finding(s)'] });
    expect(readFileSync(path.join(page, 'r2/CHOICE.md')).equals(kept), 'r2/CHOICE.md is byte for byte the same').toBe(true);
    unlinkSync(path.join(page, 'r3'));
    rmSync(path.join(page, 'r2/.CHOICE.md.tmp'));
    // A page folder reached through a link is refused the same way, for a record and for a refusal.
    const linked = path.join(path.dirname(page), 'tasks-link');
    symlinkSync('team-tasks', linked);
    writeFileSync(path.join(linked, 'r2/.CHOICE.md.tmp'), readText(path.join(page, 'r2/CHOICE.md')));
    expect(publish(path.join(linked, 'r2/.CHOICE.md.tmp')).code).toBe(1);
    writeFileSync(path.join(linked, '.declined.md.tmp'), whole('2026-12-08'));
    expect(publish(path.join(linked, '.declined.md.tmp')).lines[0]).toBe(`.declined.md.tmp: [record] the path to it passes through a symbolic link (${ends(linked)}), which the check does not follow; give its real path`);
    expect(readFileSync(path.join(page, 'r2/CHOICE.md')).equals(kept)).toBe(true);
    expect(lstatSync(path.join(page, 'declined.md'), { throwIfNoEntry: false })).toBeUndefined();
    rmSync(path.join(page, 'r2/.CHOICE.md.tmp'));
    rmSync(path.join(page, '.declined.md.tmp'));
    // A temporary entry that is no regular file is never published: mv -f would put a folder in the record's place.
    mkdirSync(path.join(page, 'r2/.CHOICE.md.tmp'));
    expect(publish(path.join(page, 'r2/.CHOICE.md.tmp'))).toEqual({ code: 1, lines: ['.CHOICE.md.tmp: [record] not a regular file, so it is not published', '1 finding(s)'] });
    mkdirSync(path.join(page, '.declined.md.tmp'));
    expect(publish(path.join(page, '.declined.md.tmp'))).toEqual({ code: 1, lines: ['.declined.md.tmp: [record] not a regular file, so it is not published', '1 finding(s)'] });
    expect(readFileSync(path.join(page, 'r2/CHOICE.md')).equals(kept)).toBe(true);
  });

  it.skipIf(!canLink)('refuses a link above the record folder and at it, outside the working folder', () => {
    const page = pageFolder();
    const project = path.dirname(path.dirname(page));
    // A link above the record folder that is no parent of the working folder is refused: a page folder is then damaged.
    const above = `${project}-above`;
    made.push(above);
    symlinkSync(project, above);
    const through = path.join(above, 'proposals/team-tasks');
    const refusal = (name) => `${name}: [record] the path to it passes through a symbolic link (${ends(above)}), which the check does not follow; give its real path`;
    expect(run(through)).toEqual({ code: 1, lines: [refusal('team-tasks'), 'state: damaged', '1 finding(s)'] });
    expect(run(path.join(through, 'r2')).lines).toEqual([refusal('r2'), '1 finding(s)']);
    expect(run(path.join(above, 'proposals/next-page')).lines).toEqual([refusal('next-page'), 'state: damaged', '1 finding(s)']);
    // A link at the record folder is refused the same way, for every target, the page file included.
    const linkedRoot = path.join(project, 'linked-proposals');
    symlinkSync(path.join(project, 'proposals'), linkedRoot);
    for (const rel of ['team-tasks', 'team-tasks/r2', 'team-tasks/r2/proposal.html', 'team-tasks/r2/.CHOICE.md.tmp', 'next-page']) {
      if (rel.endsWith('.tmp')) writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), readText(path.join(page, 'r2/CHOICE.md')));
      const { code, lines } = run(path.join(linkedRoot, rel));
      expect(code, rel).toBe(1);
      expect(lines[0], rel).toBe(`${path.basename(rel)}: [record] the path to it passes through a symbolic link (${ends(linkedRoot)}), which the check does not follow; give its real path`);
    }
  });

  it.skipIf(!canLink)('refuses a page id under a linked parent with the same output whatever lies behind the link, and touches nothing there', () => {
    // Behind the link: a page folder holding r1, and a page-id folder holding only another file. Read through the link,
    // the first is a page folder and the second is none; refused, both are named as page folders by their name alone.
    const real = path.join(tmp, `dcp-behind-${Math.random().toString(36).slice(2)}`);
    made.push(real);
    mkdirSync(path.join(real, 'with-revision/r1'), { recursive: true });
    mkdirSync(path.join(real, 'other-file'));
    writeFileSync(path.join(real, 'other-file/notes.txt'), 'notes');
    const ids = ['with-revision', 'other-file'];
    const listing = () => ids.map((id) => readdirSync(path.join(real, id)).sort().join(','));
    const before = listing();
    const lnk = `${real}-lnk`;
    symlinkSync(real, lnk);
    try {
      for (const id of ids) {
        const through = `${id}: [record] the path to it passes through a symbolic link (${ends(lnk)}), which the check does not follow; give its real path`;
        expect(run(path.join(lnk, id)), id).toEqual({ code: 1, lines: [through, 'state: damaged', '1 finding(s)'] });
      }
    } finally {
      unlinkSync(lnk);
    }
    expect(listing()).toEqual(before);
  });

  it('resolves each <use> against the logo definitions in one walk up its ancestors, not one walk per definition', () => {
    const base = readText(path.join(example, 'r2/proposal.html'));
    // n definitions and n uses: a walk per use and per definition grows with their product.
    const pageWith = (n) => base.replace('<main', `${'<svg class="brand-defs" aria-hidden="true" width="0" height="0"></svg>'.repeat(n)}<svg aria-hidden="true" width="0" height="0">${'<use href="#brand-mark"/>'.repeat(n)}</svg><main`);
    // The CPU time of n and of 8n, the fastest of three runs each: linear work takes about eight times as long, the
    // product of uses and definitions sixty-four times; the bound is 24 times, plus 40 ms for timer noise.
    const cpu = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000; };
    const fastest = (html) => Math.min(...[0, 1, 2].map(() => { const t = cpu(); check.checkPage(html, { survey: null }); return cpu() - t; }));
    const small = fastest(pageWith(2000));
    const big = fastest(pageWith(16000));
    expect(big, `${small.toFixed(1)} ms at 2000, ${big.toFixed(1)} ms at 16000`).toBeLessThan(24 * small + 40);
  });

  it('ties each map node\'s thumbnail to the screen it links', () => {
    const html = readText(path.join(example, 'r2/proposal.html'));
    const swapped = html.replace('data-mini-of="draw-list"', 'data-mini-of="SWAP"').replace('data-mini-of="draw-details"', 'data-mini-of="draw-list"').replace('data-mini-of="SWAP"', 'data-mini-of="draw-details"');
    expect(swapped).not.toBe(html);
    expect(check.checkPage(html, { survey: null }).findings.filter((f) => f.startsWith('[map]'))).toEqual([]);
    expect(check.checkPage(swapped, { survey: null }).findings.filter((f) => f.startsWith('[map]'))).toEqual([
      '[map] map node #screen-list shows "draw-details", a drawing outside that screen; its thumbnail shows the screen it links',
      '[map] map node #screen-details shows "draw-list", a drawing outside that screen; its thumbnail shows the screen it links',
    ]);
  });

  it('keeps the printed findings under 16 KB and prints the long svg rule once', () => {
    const dir = path.join(tmp, `dcp-s27-out-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(dir);
    const file = path.join(dir, 'proposal.html');
    const base = readText(path.join(example, 'r2/proposal.html'));
    writeFileSync(file, base.replace('<main', `<svg aria-hidden="true">${'<g><blink></blink></g>'.repeat(2000)}</svg><main`));
    const { code, lines } = run(file);
    expect(code).toBe(1);
    const shown = lines.slice(0, -2);
    expect(Buffer.byteLength(shown.map((l) => `${l}\n`).join(''))).toBeLessThanOrEqual(16 * 1024);
    expect(lines.at(-2)).toMatch(/^\.\.\. and \d+ more finding\(s\), not shown; fix these and check again$/);
    expect(shown.filter((l) => l.includes('each closed by its own end tag'))).toHaveLength(1);
    expect(shown.filter((l) => l.includes('(the full rule is in the first svg finding above)')).length).toBeGreaterThan(0);
    expect([shown.length, lines.at(-1)]).toEqual([82, '2001 finding(s)']);
  });
});

describe('the record folder of a path whose page folder is no page id, and a damaged revision before the highest', () => {
  const example = path.join(skill, 'assets/proposals/team-tasks');
  const script = path.join(skill, 'scripts/check-proposal.mjs');
  const made = [];
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });
  const fresh = () => {
    const root = path.join(tmp, `dcp-s28-${Math.random().toString(36).slice(2)}`);
    made.push(root);
    return root;
  };
  const run = (target) => {
    const lines = [];
    const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    return { code, lines };
  };
  /** The check as a person runs it, from a folder, with the target as given. */
  const runIn = (cwd, target) => {
    const r = spawnSync(process.execPath, [script, target], { cwd, encoding: 'utf8' });
    return { code: r.status, lines: `${r.stdout}${r.stderr}`.split('\n').filter(Boolean) };
  };
  const canLink = process.platform !== 'win32';
  const canDenyRead = process.platform !== 'win32' && process.getuid?.() !== 0;
  const through = (target, link) => `${path.basename(target)}: [record] the path to it passes through a symbolic link (${link}), which the check does not follow; give its real path`;

  it.skipIf(!canLink)('refuses a revision folder or a page whose page folder, named as no page id, is a link out of the project', () => {
    const root = fresh();
    const outside = path.join(root, 'outside');
    cpSync(example, outside, { recursive: true });
    const project = path.join(root, 'proj');
    mkdirSync(path.join(project, 'proposals'), { recursive: true });
    symlinkSync(outside, path.join(project, 'proposals/Bad_Name'));
    for (const rel of ['r2', 'r2/proposal.html']) {
      const target = path.join(project, 'proposals/Bad_Name', rel);
      const found = check.checkTarget(target);
      expect([...found], rel).toEqual([through(target, ends(path.join(project, 'proposals/Bad_Name')))]);
      // Nothing outside the project is read: no file of the linked folder is marked read.
      expect(Object.values(found.fileStatus), rel).not.toContain('read');
      expect(run(target), rel).toEqual({ code: 1, lines: [through(target, ends(path.join(project, 'proposals/Bad_Name'))), '1 finding(s)'] });
    }
  });

  it.skipIf(!canLink)('with no record folder in the path, refuses a link inside the working folder and one above it that is no parent of it', () => {
    const root = fresh();
    const outside = path.join(root, 'outside');
    mkdirSync(outside, { recursive: true });
    cpSync(path.join(example, 'r2/proposal.html'), path.join(outside, 'proposal.html'));
    const project = path.join(root, 'proj');
    mkdirSync(path.join(project, 'drafts'), { recursive: true });
    symlinkSync(outside, path.join(project, 'drafts/linked'));
    const refused = runIn(project, 'drafts/linked/proposal.html');
    expect(refused.code).toBe(1);
    expect(refused.lines[0]).toBe(through('proposal.html', 'drafts/linked'));
    expect(runIn(project, path.join(project, 'drafts/linked/proposal.html')).lines[0]).toBe(through('proposal.html', ends(path.join(project, 'drafts/linked'))));
    // The same page in a real folder of the project: read by its real path, refused through a link above the project.
    mkdirSync(path.join(project, 'loose'));
    cpSync(path.join(outside, 'proposal.html'), path.join(project, 'loose/proposal.html'));
    const above = `${project}-above`;
    symlinkSync(project, above);
    expect(runIn(project, path.join(above, 'loose/proposal.html')).lines[0]).toBe(through('proposal.html', ends(above)));
    expect(runIn(project, 'loose/proposal.html').lines.join('\n')).not.toMatch(/symbolic link/);
  });

  /** A project whose proposals/alias links out of it; ".." after the link reaches outside/team-tasks, beside the folder it leads into. */
  const upThroughLink = () => {
    const root = fresh();
    const project = path.join(root, 'proj');
    mkdirSync(path.join(project, 'proposals'), { recursive: true });
    cpSync(example, path.join(project, 'proposals/team-tasks'), { recursive: true });
    cpSync(path.join(example, 'r2/CHOICE.md'), path.join(project, 'proposals/team-tasks/r2/.CHOICE.md.tmp'));
    // A target is looked up as resolved, so each temporary file exists in the project too.
    writeFileSync(path.join(project, 'proposals/team-tasks/.declined.md.tmp'), 'inside');
    const outside = path.join(root, 'outside');
    mkdirSync(path.join(outside, 'x'), { recursive: true });
    mkdirSync(path.join(outside, 'team-tasks/r2'), { recursive: true });
    writeFileSync(path.join(outside, 'team-tasks/r2/proposal.html'), '<html>outside</html>');
    writeFileSync(path.join(outside, 'team-tasks/r2/.CHOICE.md.tmp'), 'outside');
    writeFileSync(path.join(outside, 'team-tasks/.declined.md.tmp'), 'outside');
    symlinkSync(path.join(outside, 'x'), path.join(project, 'proposals/alias'));
    return project;
  };

  it.skipIf(!canLink)('refuses a page, a revision folder or a page folder given with ".." after a link, which the system takes outside', () => {
    const project = upThroughLink();
    // The system takes ".." after the link: the raw path leads outside.
    expect(spawnSync('cat', ['proposals/alias/../team-tasks/r2/proposal.html'], { cwd: project, encoding: 'utf8' }).stdout).toBe('<html>outside</html>');
    const refusal = (name) => through(name, 'proposals/alias');
    for (const rel of ['proposals/alias/../team-tasks/r2/proposal.html', 'proposals/alias/../team-tasks/r2']) {
      expect(runIn(project, rel), rel).toEqual({ code: 1, lines: [refusal(path.basename(rel)), '1 finding(s)'] });
    }
    expect(runIn(project, 'proposals/alias/../team-tasks')).toEqual({ code: 1, lines: [refusal('team-tasks'), 'state: damaged', '1 finding(s)'] });
  });

  it.skipIf(!canLink)('refuses a target missing as resolved when its raw path goes up out of a link', () => {
    const project = upThroughLink();
    mkdirSync(path.join(project, '../outside/only-outside/r1'), { recursive: true });
    writeFileSync(path.join(project, '../outside/only-outside/r1/proposal.html'), '<html>outside</html>');
    const rel = 'proposals/alias/../only-outside/r1/proposal.html';
    // Resolved, the path names proposals/only-outside, which does not exist.
    expect(existsSync(path.join(project, 'proposals/only-outside'))).toBe(false);
    expect(spawnSync('cat', [rel], { cwd: project, encoding: 'utf8' }).stdout).toBe('<html>outside</html>');
    expect(runIn(project, rel)).toEqual({ code: 1, lines: [through('proposal.html', 'proposals/alias'), '1 finding(s)'] });
  });

  it.skipIf(!canLink)('refuses a temporary record file given with ".." after a link, and never a plain ".."', () => {
    const project = upThroughLink();
    // Checked in one folder and renamed by mv -f in another: refused.
    for (const rel of ['proposals/alias/../team-tasks/r2/.CHOICE.md.tmp', 'proposals/alias/../team-tasks/.declined.md.tmp']) {
      expect(runIn(project, rel), rel).toEqual({ code: 1, lines: [through(rel, 'proposals/alias'), '1 finding(s)'] });
    }
    const plain = runIn(project, 'proposals/team-tasks/../team-tasks/r2/.CHOICE.md.tmp');
    expect(plain.lines.join('\n')).not.toMatch(/symbolic link/);
    expect(plain).toEqual(runIn(project, 'proposals/team-tasks/r2/.CHOICE.md.tmp'));
    const above = `${project}-above`;
    symlinkSync(project, above);
    // A string, not path.join, which would drop the "..": a link above the project, no parent of the working folder.
    expect(runIn(project, `${above}/proposals/team-tasks/../team-tasks/r2/.CHOICE.md.tmp`).lines[0]).toBe(through('.CHOICE.md.tmp', ends(above)));
  });

  it.skipIf(!canLink)('with no record folder and outside the working folder, refuses a refusal or a record reached through a linked folder named as no page id', () => {
    // The documented publication: check .<name>.tmp, and only when the check passes, mv -f it over its name.
    const publish = (tmpFile) => {
      const result = run(tmpFile);
      if (result.code === 0) execFileSync('mv', ['-f', tmpFile, path.join(path.dirname(tmpFile), path.basename(tmpFile).slice(1, -'.tmp'.length))]);
      return result;
    };
    // No record folder above and the working folder elsewhere: the walk still takes in the folder that holds the record
    // file (and, for CHOICE.md, the page folder above its revision folder).
    const root = fresh();
    const page = path.join(root, 'team-tasks');
    cpSync(example, page, { recursive: true });
    const selected = readText(path.join(page, 'CHOICE.selected.md'));
    rmSync(path.join(page, 'CHOICE.selected.md'));
    expect(root.startsWith(`${process.cwd()}${path.sep}`)).toBe(false);
    const kept = readFileSync(path.join(page, 'r2/CHOICE.md'));
    const linked = path.join(root, 'Tasks_Link');
    symlinkSync('team-tasks', linked);
    writeFileSync(path.join(linked, '.declined.md.tmp'), '# Declined\n\n- Date: 2026-12-09\n- Person\'s words: "Forget it."\n');
    expect(publish(path.join(linked, '.declined.md.tmp'))).toEqual({ code: 1, lines: [through('.declined.md.tmp', ends(linked)), '1 finding(s)'] });
    expect(lstatSync(path.join(page, 'declined.md'), { throwIfNoEntry: false })).toBeUndefined();
    rmSync(path.join(page, '.declined.md.tmp'));
    writeFileSync(path.join(linked, 'r2/.CHOICE.md.tmp'), selected);
    expect(publish(path.join(linked, 'r2/.CHOICE.md.tmp'))).toEqual({ code: 1, lines: [through('.CHOICE.md.tmp', ends(linked)), '1 finding(s)'] });
    expect(readFileSync(path.join(page, 'r2/CHOICE.md')).equals(kept), 'r2/CHOICE.md is byte for byte the same').toBe(true);
    // A revision folder linked under a name that is no revision name: its pending record is refused the same way.
    const rev = path.join(root, 'Rev_Link');
    symlinkSync(path.join('team-tasks', 'r2'), rev);
    expect(publish(path.join(rev, '.CHOICE.md.tmp'))).toEqual({ code: 1, lines: [through('.CHOICE.md.tmp', ends(rev)), '1 finding(s)'] });
    expect(readFileSync(path.join(page, 'r2/CHOICE.md')).equals(kept), 'r2/CHOICE.md is byte for byte the same').toBe(true);
    rmSync(path.join(page, 'r2/.CHOICE.md.tmp'));
    unlinkSync(rev);
    unlinkSync(linked);
    expect(run(page).code).toBe(0);
  });

  it.skipIf(!canLink)('lists a linked declined.md beside an unfinished revision above a damaged or unwritten one', () => {
    // r3 has no CHOICE.md (unfinished); r2 below it is damaged (a Revision naming another folder) or not written. The
    // damaged return of the unfinished branch still lists the linked declined.md beside them.
    const markLine = 'declined.md: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder';
    for (const below of ['damaged', 'unwritten']) {
      const root = fresh();
      const page = path.join(root, 'proposals/team-tasks');
      cpSync(example, page, { recursive: true });
      writeFileSync(path.join(root, 'outside.md'), 'kept');
      cpSync(path.join(page, 'r2'), path.join(page, 'r3'), { recursive: true });
      rmSync(path.join(page, 'r3/CHOICE.md'));
      if (below === 'damaged') writeFileSync(path.join(page, 'r2/CHOICE.md'), readText(path.join(page, 'r2/CHOICE.md')).replace(/^- Revision: r2$/m, '- Revision: r7'));
      else rmSync(path.join(page, 'r2/CHOICE.md'));
      symlinkSync(path.join(root, 'outside.md'), path.join(page, 'declined.md'));
      const { code, lines } = run(page);
      expect(code, below).toBe(1);
      expect(lines, below).toHaveLength(4);
      if (below === 'damaged') expect(lines[0], below).toBe('r2/CHOICE.md: [record] names Revision "r7", another revision; the record is kept and reported, never removed');
      else expect(lines[0], below).toMatch(/^r3: \[record\] .+, an unfinished revision, above r2, which is not written either; both are kept and reported, never removed$/);
      expect(lines.slice(1), below).toEqual([markLine, 'state: damaged', '2 finding(s)']);
      expect(readText(path.join(root, 'outside.md'))).toBe('kept');
    }
  });

  it('names the page folder damaged, not lineage-broken, when the revision before the highest cannot be read', () => {
    const cases = [
      ['names another revision', (r1) => writeFileSync(path.join(r1, 'CHOICE.md'), readText(path.join(r1, 'CHOICE.md')).replace(/^- Revision: r1$/m, '- Revision: r2')), 'r1/CHOICE.md: [record] names Revision "r2", another revision; the record is kept and reported, never removed'],
      ['a malformed Revision', (r1) => writeFileSync(path.join(r1, 'CHOICE.md'), readText(path.join(r1, 'CHOICE.md')).replace(/^- Revision: r1$/m, '- Revision: first')), 'r1/CHOICE.md: [record] names Revision "first", no revision folder name; the record is kept and reported, never removed'],
      ['not a regular file', (r1) => { rmSync(path.join(r1, 'CHOICE.md')); mkdirSync(path.join(r1, 'CHOICE.md')); }, 'r1/CHOICE.md: [record] not a regular file; the record cannot be read'],
      ['over the cap', (r1) => writeFileSync(path.join(r1, 'CHOICE.md'), `${readText(path.join(r1, 'CHOICE.md'))}${'x'.repeat(256 * 1024)}`), null],
      ...(canDenyRead ? [
        ['unreadable', (r1) => chmodSync(path.join(r1, 'CHOICE.md'), 0o000), 'r1/CHOICE.md: [record] cannot be read (EACCES)'],
        ['denied', (r1) => chmodSync(r1, 0o000), 'r1/CHOICE.md: [record] cannot be looked up (EACCES); the record is kept and reported, never removed'],
      ] : []),
    ];
    for (const [what, damage, line] of cases) {
      const page = path.join(fresh(), 'proposals/team-tasks');
      cpSync(example, page, { recursive: true });
      const r1 = path.join(page, 'r1');
      damage(r1);
      try {
        const { code, lines } = run(page);
        expect(code, what).toBe(1);
        expect(lines.slice(-2), what).toEqual(['state: damaged', '1 finding(s)']);
        if (line) expect(lines[0], what).toBe(line);
        else expect(lines[0], what).toMatch(/^r1\/CHOICE\.md: \[record\] \d+ bytes, over the \d+ byte cap; the record cannot be read$/);
      } finally {
        chmodSync(r1, 0o755);
        if (existsSync(path.join(r1, 'CHOICE.md'))) chmodSync(path.join(r1, 'CHOICE.md'), 0o755);
      }
    }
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

  // Every check reads an attribute value with its character references decoded, as a browser does:
  // a reference hides no declaration, control character or template text from the check.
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

  // Every pattern that reads page text runs in linear time: a run of one character, of spaces or of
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

  // One escape for every line the check prints: a line or paragraph separator, U+FEFF or U+0085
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

  // The colour rule outside drawings: the frame and the drawing kit give every colour on the page.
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
  const recordOf = (rel) => JSON.parse(readFileSync(path.join(skill, 'assets/proposals', rel, 'look.json'), 'utf8'));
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
    // A page with a red gradient beside the symbol in the definition, painted from main.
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

  // Text is scanned for control characters decoded too, as a browser shows it: a control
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

// The record checks both design skills share (alignment part 3): the same block stands in the FrontX skill's
// tests/proposal-record.test.mjs and the standalone skill's tests/design-choice-page.test.mjs, each run on its own
// worked example team-tasks (r1 replaced after feedback, r2 awaiting selection, the same questions in both).
describe('the record checks both design skills share', () => {
  const team = path.join(skill, 'assets/proposals/team-tasks');
  const made = [];
  afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });
  // A fresh folder under the real temporary folder (no link on the way, so the link rule passes).
  const freshRoot = () => {
    const root = path.join(realpathSync(os.tmpdir()), `record-shared-${process.pid}-${made.length}-${Date.now()}`);
    mkdirSync(root, { recursive: true });
    made.push(root);
    return root;
  };
  const pageCopy = () => {
    const page = path.join(freshRoot(), 'team-tasks');
    for (const r of ['r1', 'r2']) cpSync(path.join(team, r), path.join(page, r), { recursive: true });
    return page;
  };
  const cli = (target) => {
    const lines = [];
    const code = check.main([target], { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    return { code, lines };
  };
  const edit = (file, from, to) => {
    const text = readFileSync(file, 'utf8');
    const next = text.replace(from, to);
    expect(next, String(from)).not.toBe(text);
    writeFileSync(file, next);
  };
  const choiceOf = (page, rev = 'r2') => path.join(page, rev, 'CHOICE.md');
  const recordFindings = (page) => check.checkTarget(path.join(page, 'r2')).filter((f) => f.startsWith('CHOICE.md: '));
  const OPEN = /^- Open questions:\n(?:[ \t]+- .*\n)*/m;

  // A mark is published only into a page folder: never into a revision folder or a folder whose
  // name is no page id, where no entry state reads it.
  it('refuses to publish a mark into a revision folder or a folder whose name is no page id', () => {
    const page = pageCopy();
    for (const folder of [path.join(page, 'r2'), path.join(path.dirname(page), 'Not_A_Page')]) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, '.declined.md.tmp'), '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n');
      expect(cli(path.join(folder, '.declined.md.tmp')), folder).toEqual({ code: 1, lines: [
        `declined.md: [record] ${path.basename(folder)}: no page folder; a mark is published only into its page folder, whose name is a page id (lower-case letters, digits and single hyphens)`,
        '1 finding(s)',
      ] });
    }
  });

  // Every pattern that reads record text runs in linear time: a run at the end of a question line,
  // which plain() compares with the page, and in a refusal's words costs about eight times as much at 200 KB as at
  // 25 KB, not sixty-four (expectLinear). Each file stays under its 256 KB cap, so it is read.
  it.each([[' '], ['.'], ['ab'], [' .']])('reads a run of %j in the record text in linear time', { timeout: 120_000 }, (unit) => {
    const folders = new Map();
    const withRun = (n) => {
      if (!folders.has(n)) {
        const run = unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
        const page = pageCopy();
        edit(choiceOf(page), /^(- Open questions:\n[ \t]+- q-\d+: )(.*)$/m, `$1$2${run}x`);
        const declined = path.join(freshRoot(), 'declined.md');
        writeFileSync(declined, `# Declined\n\n- Date: 2026-12-08\n- Person's words: "${run}x"\n`);
        folders.set(n, [path.join(page, 'r2'), declined]);
      }
      return folders.get(n);
    };
    expectLinear((n) => { const [rev, declined] = withRun(n); check.checkTarget(rev); cli(declined); }, 25_000, `record text, a run of ${JSON.stringify(unit)}`);
    expect(check.checkTarget(withRun(200_000)[0]).some((f) => f.startsWith('CHOICE.md: [choice] Open questions q-'))).toBe(true);
    expect(cli(withRun(200_000)[1])).toEqual({ code: 0, lines: ['clean: 0 findings'] });
  });

  // A field label on more than one line is a finding: the check reads the first line, a reader may
  // take another.
  it('names a field label that stands on more than one line, in CHOICE.md and in declined.md', () => {
    const page = pageCopy();
    edit(choiceOf(page), /^- Status: awaiting selection$/m, '- Status: awaiting selection\n- Status: selected');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] field "- Status:" stands on more than one line; write it once']);
    const declined = path.join(freshRoot(), 'declined.md');
    writeFileSync(declined, '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "no"\n- Person\'s words: "yes, draw it"\n');
    expect(cli(declined)).toEqual({ code: 1, lines: ['declined.md: [record] "- Person\'s words:" stands on more than one line; write it once', '1 finding(s)'] });
  });

  it('reads each question list as "- q-N: <text>" lines and compares them with the page, its note in brackets (items 19, 20, 25)', () => {
    const page = pageCopy();
    const original = readFileSync(choiceOf(page), 'utf8');
    expect(recordFindings(page)).toEqual([]);
    const cases = [
      [OPEN, '- Open questions: who may change a status; is a data service planned\n', 'CHOICE.md: [choice] field "Open questions" is "none" with no lines under it, or empty with one "- q-N: <text>" line per question under it'],
      [OPEN, '- Open questions:\n', 'CHOICE.md: [choice] field "Open questions" is empty; write "none", or one "- q-N: <text>" line per question under it'],
      ['- Ready answers:\n', '- Ready answers: none\n', 'CHOICE.md: [choice] field "Ready answers" is "none" with no lines under it, or empty with one "- q-N: <text>" line per question under it'],
      ['  - q-1: anyone on the team', '  - 1. anyone on the team', 'CHOICE.md: [choice] Ready answers: the line "1. anyone on the team (suggested), only " is not "- q-N: <text>"'],
      [/^  - q-2: Is a tasks data service .*\n/m, '', 'CHOICE.md: [choice] Open questions lists q-1; the page asks q-1, q-2'],
      ["Who may change a task's status: anyone, or only the assignee?", 'Who may edit a task?', 'CHOICE.md: [choice] Open questions q-1 is not the page\'s question "Who may change a task\'s status: anyone, " (with the part it touches in brackets after it)'],
      [' (the Status select on Task details)', '', 'CHOICE.md: [choice] Open questions q-1 does not end with the page\'s note on the part it touches, "(the Status select on Task details)", word for word'],
      ['(the Status select on Task details)', '()', 'CHOICE.md: [choice] Open questions q-1 ends with empty brackets; name the part the question touches in them, or drop them when the page gives no note'],
      ['anyone on the team (suggested)', 'anyone on the team', 'CHOICE.md: [choice] Ready answers q-1 marks 0 answers "(suggested)"; exactly one'],
      ['anyone on the team (suggested), only the assignee', 'anyone on the team (suggested), only the lead', 'CHOICE.md: [choice] Ready answers q-1 is not the page\'s answers "Anyone on the team (suggested), Only the"'],
    ];
    for (const [from, to, finding] of cases) {
      writeFileSync(choiceOf(page), original);
      edit(choiceOf(page), from, to);
      const found = recordFindings(page);
      expect(found, String(from)).toContain(finding);
    }
  });

  it('checks the Proposal field and leaves the person\'s quoted words out of the placeholder scan (item 20)', () => {
    const page = pageCopy();
    const original = readFileSync(choiceOf(page), 'utf8');
    edit(choiceOf(page), /^- Proposal: .*$/m, '- Proposal: page.html');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] Proposal "page.html" is not "proposal.html", the page of this revision folder']);
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^- Request: ".*"$/m, '- Request: "Show <Admin> settings."');
    expect(recordFindings(page)).toEqual([]);
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^- Request: ".*"$/m, '- Request: "<the request in the person\'s own words>"');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] placeholder <the request in the person\'s own words> left']);
  });

  it('checks the questions Decisions cite against this page and, beside it, the revision it replaces (item 19)', () => {
    const page = pageCopy();
    const original = readFileSync(choiceOf(page), 'utf8');
    edit(choiceOf(page), 'open q-2', 'open q-3');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] Decisions leave q-3 open, which is no open question of this page; an open decision waits on a question the page asks']);
    writeFileSync(choiceOf(page), original);
    // q-3 is a question of r1, the revision r2 replaces, which lies beside it.
    edit(choiceOf(page), /^(- Decisions: .*)$/m, '$1; the Done column (your answer to q-3 on r1): accepted');
    const target = check.checkTarget(path.join(page, 'r2'));
    expect(target.filter((f) => f.startsWith('CHOICE.md: '))).toEqual([]);
    expect(target.fileStatus['r1/proposal.html']).toBe('read');
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^(- Decisions: .*)$/m, '$1; the Done column (your answer to q-4 on r1): accepted');
    expect(recordFindings(page)).toEqual(['CHOICE.md: [choice] Decisions cite q-4, which is no open question of this page or of r1']);
    // Without r1 beside it, only the questions of this page count.
    writeFileSync(choiceOf(page), original);
    edit(choiceOf(page), /^(- Decisions: .*)$/m, '$1; the Done column (your answer to q-3 on r1): accepted');
    rmSync(path.join(page, 'r1'), { recursive: true });
    expect(recordFindings(page)).toContain('CHOICE.md: [choice] Decisions cite q-3, which is no open question of this page');
  });

  it('compares each option line with the page\'s option name and Recommended with its recommended letter', () => {
    const page = pageCopy();
    const findingsOf = (rev) => check.checkTarget(path.join(page, rev)).filter((f) => f.startsWith('CHOICE.md: '));
    const original = readFileSync(choiceOf(page, 'r1'), 'utf8');
    // The right ones: r1 names each option as its heading does and recommends the page's recommended option.
    expect(findingsOf('r1')).toEqual([]);
    const cases = [
      ['- Option b: Cards.', '- Option b: Tiles.', ['CHOICE.md: [choice] Option b does not start with the page\'s name for it, "Cards"']],
      ['- Option b: Cards.', '- Option b: Cardstock.', ['CHOICE.md: [choice] Option b does not start with the page\'s name for it, "Cards"']],
      ['- Option c: Board by status.', '- Option c: board by status.', []],
      ['- Recommended: a,', '- Recommended: b,', ['CHOICE.md: [choice] Recommended "b, for the task list, because the reques" does not start with the page\'s recommended option, a']],
    ];
    for (const [from, to, want] of cases) {
      writeFileSync(choiceOf(page, 'r1'), original);
      edit(choiceOf(page, 'r1'), from, to);
      expect(findingsOf('r1'), to).toEqual(want);
    }
    // One design: Recommended is "none", the page recommending no option.
    expect(findingsOf('r2')).toEqual([]);
    edit(choiceOf(page), /^- Recommended: .*$/m, '- Recommended: a, the table');
    expect(findingsOf('r2')).toEqual(['CHOICE.md: [choice] Recommended is "none" with one design: the page recommends no option']);
  });

  it('names a page lying in the page folder itself and still prints the row of the folder (item 21)', () => {
    const page = pageCopy();
    cpSync(path.join(page, 'r2/proposal.html'), path.join(page, 'proposal.html'));
    expect(cli(page)).toEqual({ code: 1, lines: ['proposal.html: [record] a page in the page folder itself, outside any revision folder; a page lies only in its revision folder (r1, r2, ...)', 'state: awaiting', '1 finding(s)'] });
  });

  it('reports an unfinished highest revision above an unwritten or damaged one, the damaged one by its own line (item 22)', () => {
    const page = pageCopy();
    cpSync(path.join(page, 'r2'), path.join(page, 'r3'), { recursive: true });
    rmSync(choiceOf(page, 'r3'));
    const kept = readFileSync(choiceOf(page), 'utf8');
    rmSync(choiceOf(page));
    expect(cli(page)).toEqual({ code: 1, lines: ['r3: [record] no CHOICE.md, an unfinished revision, above r2, which is not written either; both are kept and reported, never removed', 'state: damaged', '1 finding(s)'] });
    writeFileSync(choiceOf(page), kept);
    edit(choiceOf(page), /^- Revision: r2$/m, '- Revision: r7');
    expect(cli(page)).toEqual({ code: 1, lines: ['r2/CHOICE.md: [record] names Revision "r7", another revision; the record is kept and reported, never removed', 'state: damaged', '1 finding(s)'] });
  });

  it.skipIf(process.platform === 'win32')('refuses a link named as a page id wherever it leads, nowhere or to a file, as a damaged page folder (item 23)', () => {
    const root = freshRoot();
    writeFileSync(path.join(root, 'file.md'), 'kept');
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'ghost-page'));
    symlinkSync(path.join(root, 'file.md'), path.join(root, 'file-page'));
    for (const name of ['ghost-page', 'file-page']) {
      expect(cli(path.join(root, name)), name).toEqual({ code: 1, lines: [`${name}: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder`, 'state: damaged', '1 finding(s)'] });
    }
  });

  it('words the shared messages the same: Changed since and the answer cards (item 26)', () => {
    // (a) the revision digits clipped in the "Changed since" message.
    const digits = '9'.repeat(45);
    const r2 = readFileSync(path.join(team, 'r2/proposal.html'), 'utf8');
    const long = r2.replace('revision <code>r2</code>', `revision <code>r${digits}</code>`);
    expect(long).not.toBe(r2);
    expect(check.checkPage(long).findings).toContain(`[revision] revision r${digits.slice(0, 40)}... needs the line "Changed since r${'9'.repeat(39)}...: ..." (.changed) in the head`);
    // (b) each card's data-say cut like any value.
    const account = readFileSync(path.join(skill, 'assets/proposals/account-settings/r1/proposal.html'), 'utf8');
    const later = account.replace('data-say="change it first, as written under Changes"', 'data-say="change it later"');
    expect(later).not.toBe(account);
    expect(check.checkPage(later).findings.some((f) => f.includes('(build "Build it as drawn" say "build it as drawn", change "Change it first" say "change it first, as written under Change")'))).toBe(true);
  });

  // The worked examples themselves are checked clean by the examples tests; this one adds the selected record.
  it('keeps the worked example\'s selected record clean, its questions one per line with the page\'s notes (item 25)', () => {
    const page = pageCopy();
    cpSync(path.join(team, 'CHOICE.selected.md'), choiceOf(page));
    expect(cli(page)).toEqual({ code: 0, lines: ['state: selected', 'clean: 0 findings'] });
  });
});
