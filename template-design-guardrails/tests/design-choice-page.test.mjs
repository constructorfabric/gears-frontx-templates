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
 * - the restored page styles: the skeleton's style blocks and draw.css equal
 *   the original skill's, the examples' style blocks, inline styles and SVG
 *   paint equal the original skill's examples', the app-look block is one
 *   .d-app rule of --d-* values, and the skeleton's draw block is draw.css
 *   unchanged;
 * - the shape of the skill folder, installed beside the template's own
 *   skills, and its independence from the sibling skills and the FrontX
 *   bundle.
 */
import { readdirSync, readFileSync, statSync, symlinkSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
const ownFiles = (dir = skill) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return e.name === 'assets' ? [] : ownFiles(path.join(dir, e.name));
  return [path.relative(skill, path.join(dir, e.name)).split(path.sep).join('/')];
});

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

describe('the restored page styles', () => {
  const page = readText(path.join(skill, 'templates/proposal.html'));
  // The original skill the page's look was restored from: its style blocks and draw.css are the
  // truth for every CSS value; only text lines may differ (a comment naming this skill or the
  // look file, the look placeholder, and the top bar mark markup without the host's wordmark),
  // so the comparison strips comments from both sides first.
  const original = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
  expect(existsSync(original), `the original skill is missing at ${original}; this comparison reads the vendored .frontx copy`).toBe(true);
  const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const styleBlocks = (page) => [...page.matchAll(/<style id="([\w-]+)">\n([\s\S]*?)\n<\/style>/g)]
    // The app-look block of the skeleton is the {{APP_LOOK}} placeholder, an allowed text line, not CSS.
    .filter(([_, id, css]) => !css.includes('{{'))
    .map(([_, id, css]) => [id, withoutComments(css)]);

  it('keeps the skeleton\'s style blocks and draw.css equal to the original\'s', () => {
    // Fail loudly if the regex or the '{{' filter above matched nothing or the wrong blocks,
    // so the equality below cannot pass vacuously.
    expect(styleBlocks(page).map(([id]) => id)).toEqual(['frame', 'draw']);
    expect(styleBlocks(page)).toEqual(styleBlocks(readText(path.join(original, 'templates/proposal.html'))));
    expect(withoutComments(readText(path.join(skill, 'templates/draw/draw.css'))))
      .toBe(withoutComments(readText(path.join(original, 'templates/draw/draw.css'))));
  });

  it('carries draw.css unchanged in the skeleton', () => {
    const draw = page.match(/<style id="draw">\n([\s\S]*?)\n<\/style>/)?.[1];
    expect(draw).toBe(readText(path.join(skill, 'templates/draw/draw.css')).trimEnd());
  });

  it('keeps every example\'s style blocks, inline styles and SVG paint equal to the original\'s', () => {
    // A changed but valid value (say --w: 50% turned into 51%) renders differently and is
    // still a finding-free page for the checker, so the examples are held to the original
    // skill's examples exactly: every style block with its comments stripped, every inline
    // style attribute value and every SVG fill or stroke attribute with its name kept
    // (for example `fill=currentColor`), in document order. Each list is checked non-empty,
    // so a broken extraction cannot pass vacuously.
    const rel = (folder) => path.relative(path.join(skill, 'assets/proposals'), folder);
    const blocks = (page) => [...page.matchAll(/<style id="([\w-]+)">\n([\s\S]*?)\n<\/style>/g)]
      .map(([_, id, css]) => [id, withoutComments(css)]);
    const markup = (page) => page.replace(/<style id="[\w-]+">[\s\S]*?<\/style>/g, ' ');
    const inlineStyles = (page) => [...markup(page).matchAll(/\sstyle="([^"]*)"/g)].map((m) => m[1]);
    const paint = (page) => [...markup(page).matchAll(/\b(fill|stroke)=(["'])([^"']*)\2/g)].map((m) => `${m[1]}=${m[3]}`);
    const folders = examples();
    const originalFolders = readdirSync(path.join(original, 'assets/proposals')).flatMap((name) => readdirSync(path.join(original, 'assets/proposals', name))
      .filter((rev) => /^r\d+$/.test(rev) && statSync(path.join(original, 'assets/proposals', name, rev)).isDirectory())
      .map((rev) => `${name}/${rev}`));
    expect(folders.map(rel).sort(), 'the example folders the two skills hold').toEqual(originalFolders.sort());
    expect(folders.length, 'the example folders compared').toBe(5);
    for (const folder of folders) {
      const mine = readText(path.join(folder, 'proposal.html'));
      const theirs = readText(path.join(original, 'assets/proposals', rel(folder), 'proposal.html'));
      expect(blocks(mine).length, `${rel(folder)}: style blocks found`).toBeGreaterThan(0);
      expect(blocks(mine), `${rel(folder)}: style blocks`).toEqual(blocks(theirs));
      expect(inlineStyles(mine).length, `${rel(folder)}: inline style attributes found`).toBeGreaterThan(0);
      expect(inlineStyles(mine), `${rel(folder)}: inline style attribute values`).toEqual(inlineStyles(theirs));
      expect(paint(mine).length, `${rel(folder)}: SVG paint attributes found`).toBeGreaterThan(0);
      expect(paint(mine), `${rel(folder)}: SVG fill and stroke attributes`).toEqual(paint(theirs));
    }
  });

  it('keeps the top bar mark of the skeleton and of every example equal to the original\'s, the host\'s word aside', () => {
    // The styles and the paint checks above pass a changed path `d` (the geometry is not paint and
    // not CSS), so the whole `<svg ...>...</svg>` inside `.topbar-logo` is held to the original
    // skill's exactly. The wordmark beside it (the original's "FrontX") is not part of the mark.
    const mark = (page, label) => {
      const span = /class="topbar-logo">([\s\S]*?)<\/span>/.exec(page)?.[1];
      expect(span, `${label}: the top bar holds a .topbar-logo span`).toBeTruthy();
      const svg = /^(<svg[\s\S]*<\/svg>)(?:FrontX)?$/.exec(span.trim())?.[1];
      expect(svg, `${label}: the .topbar-logo span holds one whole <svg> element`).toBeTruthy();
      return svg;
    };
    const originalMark = mark(readText(path.join(original, 'templates/proposal.html')), 'the original skill\'s template');
    expect(mark(page, 'the skeleton'), 'the skeleton\'s top bar mark').toBe(originalMark);
    for (const folder of examples()) {
      const label = path.relative(path.join(skill, 'assets/proposals'), folder);
      expect(mark(readText(path.join(folder, 'proposal.html')), label), `${label}: top bar mark`).toBe(originalMark);
    }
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
    for (const rel of [...ownFiles().filter((f) => f.endsWith('.md')), ...examples().map((d) => path.join(path.relative(skill, d), 'CHOICE.md')), ...examples().map((d) => path.join(path.relative(skill, d), 'CHOICE.md').replace(/r\d+/, 'CHOICE.selected.md'))].filter((v, i, a) => a.indexOf(v) === i)) {
      const file = path.join(skill, rel);
      if (!existsSync(file)) continue;
      for (const target of readText(file).matchAll(/`([^`\n]*\/[^`\n]+)`/g)) {
        const t = target[1];
        if (/^[\w.]+@|^https?:|^\{\{|^r\d|^[A-Z][\w-]*\.md$|^DESIGN-PATTERNS\.md$/.test(t)) continue;
        if (!/\.(md|mjs|css|html|json)$/.test(t)) continue;
        const resolved = path.resolve(path.dirname(file), t);
        expect(resolved.startsWith(skill + path.sep), `${rel} points at ${t}, outside the skill`).toBe(true);
      }
    }
  });

  it('keeps its front matter values parseable by a strict YAML reader', () => {
    const front = readText(path.join(skill, 'SKILL.md')).match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    expect(front, 'SKILL.md has no front matter').not.toBe('');
    for (const line of front.split('\n')) {
      const [, key, value] = line.match(/^([\w-]+): (.*)$/) ?? [];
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
    const forbidden = /frontx|ui-kit|survey-app|tailwind|\bdemo\b/i;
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
