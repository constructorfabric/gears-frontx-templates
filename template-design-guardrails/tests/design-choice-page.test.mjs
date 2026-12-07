/**
 * The design-choice-page skill as a self-contained skill beside the others:
 * - its own checker (scripts/check-proposal.mjs) and its own files only; no
 *   import and no path out of the skill folder;
 * - every worked example under assets/proposals checks clean, and the page
 *   skeleton with its placeholders filled minimally passes the frame
 *   comparison;
 * - the look file loader: look.json first, survey.json only for records made
 *   before the look file, no fallback over a broken look.json, no link read;
 * - the skeleton's runtime helpers (stripFit, answerText) at their edge
 *   cases, lifted out of the skeleton's own script blocks;
 * - the restored page styles, read from this skill alone: the skeleton's
 *   frame and draw style blocks and draw.css pinned by sha256, the examples'
 *   frame and draw blocks equal to the skeleton's, each example's app-look
 *   block, inline styles and SVG paint pinned per example by sha256, the
 *   app-look block one .d-app rule of --d-* values, the skeleton's draw
 *   block draw.css unchanged, and no product mark in the frame;
 * - the shape of the skill folder, installed beside the template's own
 *   skills, and its independence from the sibling skills and the FrontX
 *   bundle.
 */
import { readdirSync, readFileSync, statSync, symlinkSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../skills/design-choice-page');
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);

const readText = (p) => readFileSync(p, 'utf8');
const examples = () => readdirSync(path.join(skill, 'assets/proposals')).flatMap((page) => {
  const dir = path.join(skill, 'assets/proposals', page);
  return readdirSync(dir).filter((name) => /^r\d+$/.test(name) && statSync(path.join(dir, name)).isDirectory())
    .map((rev) => path.join(dir, rev));
});
// One traversal over the whole skill folder, assets included, deduplicated: the examples
// are part of what this skill ships, so every scan below reads them like any other file.
const ownFiles = (dir = skill) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return ownFiles(path.join(dir, e.name));
  return [path.relative(skill, path.join(dir, e.name)).split(path.sep).join('/')];
}).filter((rel, i, all) => all.indexOf(rel) === i);

describe('the design-choice-page skill checks its own examples and skeleton', () => {
  it('checks every worked example revision folder clean', () => {
    const folders = examples();
    expect(folders.length).toBeGreaterThan(0);
    for (const folder of folders) {
      const findings = check.checkTarget(folder);
      expect(findings.map((f) => `${path.relative(skill, folder)}: ${f}`)).toEqual([]);
    }
  });

  it('accepts the page skeleton with its placeholders filled minimally', () => {
    const tpl = readText(path.join(skill, 'templates/proposal.html'));
    const filled = tpl
      .replace('{{PAGE_TITLE}}', 'Notes')
      .replace('{{PAGE_ID}}', 'notes')
      .replace('{{REVISION}}', 'r1')
      .replace('{{DATE}}', '2026-01-01')
      .replace('{{ONE_SENTENCE_TAKEAWAY}}', 'A page that lists the notes of the team.')
      .replace(/\{\{THE_ASK[^}]*\}\}/, 'Build it as drawn, or say what to change: <a href="#answer">your answer</a>.')
      .replace('{{ONE_SENTENCE: what the request asks for and the one assumption the drawings rest on most.}}', 'The person asked for a page that lists the notes.')
      .replace('{{REQUEST_IN_THE_PERSONS_WORDS}}', 'Give the team a page that lists the notes.')
      .replace('{{ASSUMPTION}}', 'The notes already exist in the app.')
      .replace('{{NON_GOAL}}', 'Editing notes is not part of this page.')
      .replace(/\{\{APP_LOOK[^}]*\}\}/, '.d-app {}');
    // The skeleton's sections carry placeholders of their own; the frame comparison runs on the
    // head and body blocks, so check the frame finding only: it is the finding the skeleton must
    // never have, whatever the sections hold.
    const findings = check.checkPage(filled).findings.filter((f) => f.startsWith('[frame] '));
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
});

describe('the look file loader of checkTarget', () => {
  const tpl = readText(path.join(skill, 'templates/proposal.html'));
  const page = tpl
    .replace('{{PAGE_TITLE}}', 'Notes')
    .replace('{{PAGE_ID}}', 'notes')
    .replace('{{REVISION}}', 'r1')
    .replace('{{DATE}}', '2026-01-01')
    .replace('{{ONE_SENTENCE_TAKEAWAY}}', 'A page that lists the notes of the team.')
    .replace(/\{\{THE_ASK[^}]*\}\}/, 'Build it as drawn, or say what to change: <a href="#answer">your answer</a>.')
    .replace('{{ONE_SENTENCE: what the request asks for and the one assumption the drawings rest on most.}}', 'The person asked for a page that lists the notes.')
    .replace('{{REQUEST_IN_THE_PERSONS_WORDS}}', 'Give the team a page that lists the notes.')
    .replace('{{ASSUMPTION}}', 'The notes already exist in the app.')
    .replace('{{NON_GOAL}}', 'Editing notes is not part of this page.')
    .replace(/\{\{APP_LOOK[^}]*\}\}/, '.d-app { --d-line: #0a0a0a; }');
  const LOOK = JSON.stringify({
    look: { line: '#123456', bg: '#010101' },
    variants: { window: 'd-app', nav: 'd-side', phone: 'd-top--rows', brand: 'd-brand' },
    brandDefs: null,
    brandMark: null,
  });
  let root;
  const made = [];
  const make = (files, { link = null } = {}) => {
    const dir = path.join(os.tmpdir(), `dcp-look-${Math.random().toString(36).slice(2)}`);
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
    expect(findings.join('\n')).toContain('--d-line is #0a0a0a but the look file gives #123456');
  });

  it('uses survey.json when only it lies beside the page (older records)', () => {
    const findings = check.checkTarget(make({ 'survey.json': LOOK }));
    expect(findings.join('\n')).toContain('--d-line is #0a0a0a but the look file gives #123456');
  });

  it('checks without a look file when the folder holds none', () => {
    const findings = check.checkTarget(make({}));
    expect(findings.join('\n')).not.toContain('--d-line');
  });

  it('lets look.json win over survey.json when both lie beside the page', () => {
    const findings = check.checkTarget(make({
      'look.json': LOOK,
      'survey.json': LOOK.replace('#123456', '#654321'),
    }));
    expect(findings.join('\n')).toContain('--d-line is #0a0a0a but the look file gives #123456');
    expect(findings.join('\n')).not.toContain('#654321');
  });

  it('errors on a broken look.json instead of falling back to survey.json', () => {
    const findings = check.checkTarget(make({ 'look.json': '{not json', 'survey.json': LOOK }));
    expect(findings.join('\n')).toContain('look.json: [record] not valid JSON');
    expect(findings.join('\n')).not.toContain('#123456');
  });

  it('refuses a look.json that is a symbolic link', () => {
    const outside = path.join(os.tmpdir(), `dcp-look-src-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(outside, LOOK);
    const dir = make({}, { link: { name: 'look.json', target: outside } });
    const findings = check.checkTarget(dir);
    expect(findings.join('\n')).toContain('look.json: [record] a symbolic link');
    rmSync(outside);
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

  it('refuses a proposal.html that is a symbolic link when the revision folder is checked', () => {
    const dir = path.join(os.tmpdir(), `dcp-page-link-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(path.join(dir, 'notes/r1'), { recursive: true });
    writeFileSync(path.join(dir, 'real-page.html'), example);
    writeFileSync(path.join(dir, 'notes/r1/CHOICE.md'), '');
    symlinkSync(path.join(dir, 'real-page.html'), path.join(dir, 'notes/r1/proposal.html'));
    const findings = check.checkTarget(path.join(dir, 'notes/r1'));
    expect(findings.join('\n')).toContain('proposal.html: [record] a symbolic link');
  });
});

describe('the scripts and the Content-Security-Policy of the pages', () => {
  // A browser honours the policy, so every page's CSP must carry the sha256 of each inline
  // script's exact text: one changed byte in a script makes the browser refuse to run it.
  const pages = [['the skeleton', readText(path.join(skill, 'templates/proposal.html'))],
    ...examples().map((folder) => [path.relative(path.join(skill, 'assets/proposals'), folder).split(path.sep).join('/'), readText(path.join(folder, 'proposal.html'))])];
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

  it('allows both inline scripts of every page by the hashes in its CSP', () => {
    for (const [label, text] of pages) {
      const hashes = scriptHashes(text);
      for (const hash of hashes) expect(hash, `${label}: a script is missing`).toBeTruthy();
      const allowed = cspHashes(text);
      expect(allowed.length, `${label}: the CSP carries no script hashes`).toBeGreaterThan(0);
      for (const hash of hashes) expect(allowed, `${label}: the CSP does not allow ${hash}`).toContain(hash);
    }
  });

  it('stops allowing a script after one byte of it changes in a copy', () => {
    // The bite: the same hash check over a temp copy with one byte of the frame script
    // changed must no longer find that script allowed, so the test above cannot pass
    // on both the real pages and a broken one.
    const [label, text] = pages.find(([l]) => l === 'the skeleton');
    const broken = text.replace('(() => {\n  const PIN = 20;', '(() => {\n  const PIN = 21;');
    expect(broken, 'the byte change did not apply').not.toBe(text);
    const [frameHash] = scriptHashes(broken);
    expect(cspHashes(broken), `${label}: a changed script is still allowed by the CSP`).not.toContain(frameHash);
  });
});

describe('the restored page styles', () => {
  const page = readText(path.join(skill, 'templates/proposal.html'));
  // The frame and draw style blocks and draw.css were copied from the frontx-design-proposal
  // bundle's templates/proposal.html and templates/draw/draw.css at commit a7f02664, with the
  // product mark's two .topbar-logo rules removed from the skeleton and from every example,
  // and the title divider (the .topbar-title left padding and border) gone with the mark.
  // Nothing reads the bundle any more: the bytes this skill ships are pinned here by sha256
  // instead. Comments are stripped before hashing, as the comparison they replaced did; the
  // frame pin covers every colour value of the page frame.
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
  const FRAME_PIN = 'b109e2679bcdf7666fa2f26b7bc2ce9aab5b8f910d7b5796f2c1b14293bb7e06';
  const DRAW_PIN = 'c11d3767fd4fde1f41888c7815af0b31e044f9d3df4b0f43d3a4796d28dc74e1';
  const DRAW_CSS_PIN = 'c11d3767fd4fde1f41888c7815af0b31e044f9d3df4b0f43d3a4796d28dc74e1';

  it('keeps the skeleton\'s frame and draw style blocks and draw.css at their pinned bytes', () => {
    // Fail loudly if the regex or the '{{' filter above matched nothing or the wrong blocks,
    // so the pins below cannot pass vacuously.
    expect(styleBlocks(page).map(([id]) => id)).toEqual(['frame', 'draw']);
    expect(sha256(blockCss(page, 'frame', 'the skeleton')), 'the skeleton\'s frame block').toBe(FRAME_PIN);
    expect(sha256(blockCss(page, 'draw', 'the skeleton')), 'the skeleton\'s draw block').toBe(DRAW_PIN);
    expect(sha256(withoutComments(readText(path.join(skill, 'templates/draw/draw.css'))).trimEnd()), 'templates/draw/draw.css').toBe(DRAW_CSS_PIN);
  });

  it('carries draw.css unchanged in the skeleton', () => {
    const draw = page.match(/<style id="draw">\n([\s\S]*?)\n<\/style>/)?.[1];
    expect(draw).toBe(readText(path.join(skill, 'templates/draw/draw.css')).trimEnd());
  });

  it('keeps every example\'s frame and draw blocks equal to the skeleton\'s', () => {
    const rel = (folder) => path.relative(path.join(skill, 'assets/proposals'), folder).split(path.sep).join('/');
    const folders = examples();
    expect(folders.map(rel).sort(), 'the example folders').toEqual(['account-settings/r1', 'docs-redesign/r1', 'invite-teammate/r1', 'team-tasks/r1', 'team-tasks/r2']);
    expect(folders.length, 'the example folders compared').toBe(5);
    for (const folder of folders) {
      const label = rel(folder);
      const mine = readText(path.join(folder, 'proposal.html'));
      expect(styleBlocks(mine).map(([id]) => id), `${label}: style blocks found`).toEqual(['frame', 'draw', 'app-look']);
      expect(blockCss(mine, 'frame', label), `${label}: frame block`).toBe(blockCss(page, 'frame', 'the skeleton'));
      expect(blockCss(mine, 'draw', label), `${label}: draw block`).toBe(blockCss(page, 'draw', 'the skeleton'));
    }
  });

  it('keeps each example\'s app-look block, inline styles and SVG paint at their pinned bytes', () => {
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
    const folders = examples();
    expect(folders.length, 'the example folders pinned').toBe(5);
    for (const folder of folders) {
      const label = path.relative(path.join(skill, 'assets/proposals'), folder).split(path.sep).join('/');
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
    const withMark = example.replace(
      '<div class="topbar"><div class="topbar-in"><h1 class="topbar-title">',
      '<div class="topbar"><div class="topbar-in"><span class="topbar-logo"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h24v24H4z"/></svg></span><h1 class="topbar-title">',
    );
    expect(withMark, `${rel}: the mark insertion did not apply`).not.toBe(example);
    const findings = check.checkPage(withMark).findings;
    expect(findings.some((f) => f.includes('product mark')), `no mark finding among: ${findings.join(' | ')}`).toBe(true);
  });
});

describe('the look keys and values of the drawing kit', () => {
  const tpl = readText(path.join(skill, 'templates/proposal.html'));
  const fill = (appLook) => tpl
    .replace('{{PAGE_TITLE}}', 'Notes')
    .replace('{{PAGE_ID}}', 'notes')
    .replace('{{REVISION}}', 'r1')
    .replace('{{DATE}}', '2026-01-01')
    .replace('{{ONE_SENTENCE_TAKEAWAY}}', 'A page that lists the notes of the team.')
    .replace(/\{\{THE_ASK[^}]*\}\}/, 'Build it as drawn, or say what to change: <a href="#answer">your answer</a>.')
    .replace('{{ONE_SENTENCE: what the request asks for and the one assumption the drawings rest on most.}}', 'The person asked for a page that lists the notes.')
    .replace('{{REQUEST_IN_THE_PERSONS_WORDS}}', 'Give the team a page that lists the notes.')
    .replace('{{ASSUMPTION}}', 'The notes already exist in the app.')
    .replace('{{NON_GOAL}}', 'Editing notes is not part of this page.')
    .replace(/\{\{APP_LOOK[^}]*\}\}/, appLook);
  const made = [];
  const make = (appLook, record = null, recordName = 'look.json') => {
    const dir = path.join(os.tmpdir(), `dcp-lookkeys-${Math.random().toString(36).slice(2)}`);
    made.push(dir);
    mkdirSync(path.join(dir, 'notes/r1'), { recursive: true });
    writeFileSync(path.join(dir, 'notes/r1/proposal.html'), fill(appLook));
    writeFileSync(path.join(dir, 'notes/r1/CHOICE.md'), '');
    if (record !== null) writeFileSync(path.join(dir, 'notes/r1', recordName), record);
    return path.join(dir, 'notes/r1');
  };
  afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  });

  it('names a look.json key the drawing kit does not define', () => {
    const dir = make('.d-app { --d-line: #123456; }', JSON.stringify({ look: { line: '#123456', 'heading-size': '30px' } }));
    expect(check.checkTarget(dir).join('\n')).toContain('look.json: [record] look.heading-size is not a property the drawing kit defines');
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
    // Shape level: the record findings are the shape check's, so a documented kind passes and
    // only the record is judged here, not the drawn brands (the svg and initials kinds are the
    // worked examples' own marks, checked clean by the example runs).
    const svg = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 4h24v24H4z"/></svg>';
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const shapes = [
      null,
      { kind: 'svg', file: 'the app logo component', why: 'the logo component of the app header, inlined without class', svg },
      { kind: 'raster', file: 'the app logo image', why: 'an image file of the app chrome, embedded', src: png },
      { kind: 'initials', file: null, why: 'no logo in the app layout and chrome: drawn as initials' },
    ];
    for (const brandMark of shapes) {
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

  it('names a colour the drawing cannot take in the record', () => {
    const dir = make(
      '.d-app { --d-bg: rgb(1); --d-accent: color-mix(red); --d-line: notacolour; }',
      JSON.stringify({ look: { bg: 'rgb(1)', accent: 'color-mix(red)', line: 'notacolour' } }),
    );
    const text = check.checkTarget(dir).join('\n');
    expect(text).toContain('look.json: [record] look.bg is not a colour');
    expect(text).toContain('look.json: [record] look.accent is not a colour');
    expect(text).toContain('look.json: [record] look.line is not a colour');
  });

  it('names a size the drawing cannot take in the record', () => {
    const dir = make(
      '.d-app { --d-h1: 40; --d-body: -4px; --d-lead: 40px (52px in the app); }',
      JSON.stringify({ look: { h1: '40', body: '-4px', lead: '40px (52px in the app)' } }),
    );
    const text = check.checkTarget(dir).join('\n');
    expect(text).toContain('look.json: [record] look.h1 is not a length');
    expect(text).toContain('look.json: [record] look.body is not a length');
    expect(text).toContain('look.json: [record] look.lead is not a length');
  });

  it('names a bad size on the page even when a why comment stands beside it', () => {
    const dir = make('.d-app {\n  --d-h1: 40; /* why: the app sets the page heading at 52 pixels */\n  --d-body: -4px; /* why: the app draws the body text one size smaller */\n  --d-lead: 40px (52px in the app); /* why: the app sets the lead at 52 pixels, drawn by the scale rule */\n}');
    const text = check.checkTarget(dir).join('\n');
    expect(text).toContain('--d-h1 is not a length');
    expect(text).toContain('--d-body is not a length');
    expect(text).toContain('--d-lead is not a length');
  });

  it('takes the valid values of every kind and refuses the loose ones', () => {
    const fits = check.lookValueFits;
    expect(typeof fits, 'the checker exports the value check').toBe('function');
    // sizes and spacings: a unit, or a bare zero
    expect(fits('h1', '40px')).toBe(true);
    expect(fits('h1', '0')).toBe(true);
    expect(fits('h1', '0px')).toBe(true);
    expect(fits('h1', '40')).toBe(false);
    expect(fits('h1', '-4px')).toBe(false);
    expect(fits('h1', '40px (52px in the app)')).toBe(false);
    expect(fits('gutter', '50px')).toBe(true);
    expect(fits('gutter', '0')).toBe(true);
    expect(fits('radius', '12.5px')).toBe(true);
    // the letter spacing may go below zero, or read normal
    expect(fits('h1-track', '-0.02em')).toBe(true);
    expect(fits('h1-track', '0.02em')).toBe(true);
    expect(fits('h1-track', 'normal')).toBe(true);
    expect(fits('h1-track', '40')).toBe(false);
    // the content column's width may be none
    expect(fits('max', 'none')).toBe(true);
    expect(fits('max', '865px')).toBe(true);
    expect(fits('max', '-4px')).toBe(false);
    // colours: hex, the named colours, and the colour functions with their argument counts
    expect(fits('bg', '#f1f5f9')).toBe(true);
    expect(fits('bg', '#fff')).toBe(true);
    expect(fits('bg', 'white')).toBe(true);
    expect(fits('bg', 'rgb(240, 245, 249)')).toBe(true);
    expect(fits('bg', 'rgba(240, 245, 249, 0.5)')).toBe(true);
    expect(fits('bg', 'rgb(240 245 249 / 50%)')).toBe(true);
    expect(fits('bg', 'hsl(210deg, 50%, 50%)')).toBe(true);
    expect(fits('bg', 'oklch(0.5 0.1 250)')).toBe(true);
    expect(fits('bg', 'color-mix(in oklab, #f1f5f9 70%, #0f172a)')).toBe(true);
    expect(fits('bg', 'rgb(1)')).toBe(false);
    expect(fits('bg', 'rgb(1, 2)')).toBe(false);
    expect(fits('bg', 'color-mix(red)')).toBe(false);
    expect(fits('bg', 'notacolour')).toBe(false);
    expect(fits('bg', '#12345')).toBe(false);
    // the other kinds
    expect(fits('font', "'Inter', ui-sans-serif, system-ui, sans-serif")).toBe(true);
    expect(fits('h1-weight', '600')).toBe(true);
    expect(fits('h1-weight', 'normal')).toBe(true);
    expect(fits('h1-weight', '450')).toBe(false);
    expect(fits('th-case', 'uppercase')).toBe(true);
    expect(fits('th-case', 'none')).toBe(true);
    expect(fits('th-case', 'lowercase')).toBe(false);
    // a key with no kind fits nothing
    expect(fits('heading-size', '30px')).toBe(false);
    expect(fits('constructor', '30px')).toBe(false);
    expect(fits('__proto__', '30px')).toBe(false);
  });

  it('holds one kind per property, the set the drawing kit defines', () => {
    expect(check.LOOK_KINDS.size, 'the properties the drawing kit defines').toBe(60);
    const kinds = ['colour', 'length', 'weight', 'text case', 'font family list'];
    const kit = [...check.LOOK_KINDS.keys()].sort();
    // The property table of references/drawing-kit.md ("Custom properties") names the same set.
    const table = readText(path.join(skill, 'references/drawing-kit.md'))
      .split('### The scale rule')[0]
      .split('\n')
      .filter((line) => line.startsWith('| `--d-'))
      .flatMap((line) => [...line.matchAll(/`(--d-[\w-]+)`/g)].map((m) => m[1].slice(4)))
      .sort();
    expect(table, 'the properties the drawing-kit table defines').toEqual(kit);
    // draw.css reads two derived properties it sets itself (--d-bleed, --d-main-w); every other
    // --d-* name it reads is a look property, and every look property is read somewhere.
    const derived = ['bleed', 'main-w'];
    for (const [label, css] of [
      ['templates/draw/draw.css', readText(path.join(skill, 'templates/draw/draw.css'))],
      ['the skeleton', tpl],
    ]) {
      const used = new Set([...css.matchAll(/var\((--d-[\w-]+)/g)].map((m) => m[1].slice(4)));
      expect([...used].filter((k) => !check.LOOK_KINDS.has(k)).sort(), `${label} reads beyond the look properties`).toEqual(derived);
      expect(kit.filter((k) => !used.has(k)), `${label} never reads`).toEqual([]);
    }
    for (const kind of check.LOOK_KINDS.values()) expect(kinds, `the kind ${kind}`).toContain(kind);
  });

  it('draws a page whose values all fit their kinds clean, with the record and without', () => {
    expect(check.LOOK_KINDS.size, 'the value check is in place').toBe(60);
    const appLook = '.d-app { --d-bg: #f1f5f9; --d-h1: 40px; --d-h1-track: -0.02em; --d-max: none; --d-font: Inter, sans-serif; --d-h1-weight: 600; --d-th-case: uppercase; }';
    const record = JSON.stringify({ look: { bg: '#f1f5f9', h1: '40px', 'h1-track': '-0.02em', max: 'none', font: 'Inter, sans-serif', 'h1-weight': '600', 'th-case': 'uppercase' } });
    for (const withRecord of [true, false]) {
      const dir = make(appLook, withRecord ? record : null);
      const rest = check.checkTarget(dir).filter((f) => f.includes('[app-look]') || f.includes('[record] look.'));
      expect(rest.join('\n'), withRecord ? 'with the record' : 'without a record').toBe('');
    }
  });

  it('lets the letter spacing go below zero in the record and on the page', () => {
    expect(check.lookValueFits('h1-track', '-0.02em')).toBe(true);
    const dir = make('.d-app { --d-h1-track: -0.02em; }', JSON.stringify({ look: { 'h1-track': '-0.02em' } }));
    const rest = check.checkTarget(dir).filter((f) => f.includes('[app-look]') || f.includes('[record] look.'));
    expect(rest.join('\n')).toBe('');
  });

  it('lets a legacy unresolved value stand until the page fills it validly', () => {
    const dir = make(
      '.d-app {\n  --d-line: #123456;\n  --d-h1: 24px; /* why: the theme file sets the page heading, drawn at 24 pixels */\n}',
      JSON.stringify({ look: { line: '#123456', h1: 'unresolved' } }),
    );
    const text = check.checkTarget(dir).join('\n');
    expect(text).not.toContain('unresolved');
    // the sentinel itself is no value a page or a record may hold as one
    expect(check.lookValueFits('h1', 'unresolved')).toBe(false);
  });
});

describe('the shape of the skill folder', () => {
  it('holds only the declared folders and files', () => {
    expect(readdirSync(skill).sort()).toEqual(['README.md', 'SKILL.md', 'assets', 'references', 'scripts', 'templates']);
    expect(readdirSync(path.join(skill, 'templates')).sort()).toEqual(['CHOICE.md', 'draw', 'proposal.html']);
    expect(readdirSync(path.join(skill, 'templates/draw')).sort()).toEqual(['blocks.html', 'draw.css']);
    expect(readdirSync(path.join(skill, 'scripts')).sort()).toEqual(['check-proposal.mjs', 'svg-safe.mjs']);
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
      const file = path.join(skill, rel);
      if (!existsSync(file)) continue;
      for (const target of readText(file).matchAll(/`([^`\n]*\/[^`\n]+)`/g)) {
        const t = target[1];
        if (/^[\w.]+@|^https?:|^\{\{|^r\d|^[A-Z][\w-]*\.md$|^DESIGN-PATTERNS\.md$/.test(t)) continue;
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
    expect(section).toContain(`grep -rl --include=extension.json 'before-build' . 2>/dev/null`);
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

  it('imports no script outside the skill', () => {
    for (const rel of ownFiles(path.join(skill, 'scripts'))) {
      for (const source of readText(path.join(skill, rel)).matchAll(/from\s+'([^']+)'/g)) {
        const spec = source[1];
        if (spec.startsWith('node:')) continue;
        const resolved = path.resolve(path.join(skill, 'scripts'), spec);
        expect(resolved.startsWith(skill + path.sep), `${rel} imports ${spec}, outside the skill`).toBe(true);
      }
    }
  });
});
