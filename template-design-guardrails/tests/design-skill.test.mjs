/**
 * Whole-skill check for the design-guardrails bundle's design skill,
 * `skills/frontx-design/`. The SKILL.md map is the index of the skill (it
 * replaced the generated guideline index), so this test keeps it honest: the
 * rule registry has a valid shape, every gate id the prose cites exists, the
 * map names exactly the files on disk, and the bundle declares its two skills
 * whose maps stay short enough to load. The sibling skill
 * `skills/frontx-design-proposal/` gets the same map, path and gate checks
 * against its own files and the frontx-design registry, plus the checks that
 * keep its drawing kit and page skeleton in step.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const template = path.join(here, '..');
const bundle = path.join(template, '.frontx/ai/@gears-frontx/template-design-guardrails');
const skill = path.join(bundle, 'skills/frontx-design');
const SKILL_DIRS = ['references', 'rules', 'templates', 'scripts'];

const readText = (file) => readFileSync(file, 'utf8');
const readJson = (rel) => JSON.parse(readText(path.join(skill, rel)));
// Deliberate guard: subfolders are not collected, so the skill stays flat and the SKILL.md map lists every file.
const filesIn = (dir) =>
  readdirSync(path.join(skill, dir))
    .filter((name) => statSync(path.join(skill, dir, name)).isFile())
    .map((name) => `${dir}/${name}`);
const skillFiles = SKILL_DIRS.flatMap(filesIn);
const skillMd = readText(path.join(skill, 'SKILL.md'));

// Gate ids look like SYS-001 or A11Y-003.
const GATE_ID = /\b[A-Z][A-Z0-9]{1,4}-\d{3}\b/g;
// A path into the skill, as the markdown writes it; a path into the sibling proposal skill keeps its
// `../frontx-design-proposal/` prefix, so it resolves from this skill's root.
const SKILL_PATH = /(?:\.\.\/frontx-design-proposal\/)?\b(?:references|rules|templates|scripts)\/[\w.-]+\.(?:md|json|mjs|ts|tsx|css)\b/g;

describe('rules/quality-gates.json', () => {
  const registry = readJson('rules/quality-gates.json');
  const waivers = Object.keys(registry.waiver);

  it('declares exactly the never, with-reason and finish waiver levels', () => {
    expect([...waivers].sort()).toEqual(['finish', 'never', 'with-reason']);
  });

  it('gives every gate a unique id, a known severity and a known waiver level', () => {
    const ids = registry.gates.map((g) => g.id);
    // A missing id would pass the uniqueness check below (undefined is unique).
    expect(ids.filter((id) => typeof id !== 'string' || !/^[A-Z][A-Z0-9]{1,4}-\d{3}$/.test(id))).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const gate of registry.gates) {
      expect(Object.keys(registry.severity)).toContain(gate.level);
      expect(waivers).toContain(gate.waiver);
      for (const field of ['rule', 'evidence', 'fix']) expect(gate[field]).toBeTruthy();
    }
  });

  it('never lets a blocker gate be waived', () => {
    const waivable = registry.gates.filter((g) => g.level === 'blocker' && g.waiver !== 'never');
    expect(waivable.map((g) => g.id)).toEqual([]);
  });

  it('matches the review rubric blocker list', () => {
    const blockers = registry.gates.filter((g) => g.level === 'blocker').map((g) => g.id);
    expect([...readJson('rules/review-rubric.json').blockerRuleIds].sort()).toEqual(blockers.sort());
  });
});

describe('rules/static-check.json', () => {
  const rules = readJson('rules/static-check.json');
  const gates = new Map(readJson('rules/quality-gates.json').gates.map((g) => [g.id, g]));

  it('names gates the registry holds', () => {
    expect(gates.get(rules.elements.gate)?.rule).toMatch(/UI-kit components/);
    expect(gates.get(rules.literals.gate)?.rule).toMatch(/semantic tokens/);
  });

  it('keys native tags and roles in lowercase and names components in PascalCase', () => {
    const { tags, inputTypes, roles, anchorAsButton } = rules.elements;
    for (const key of [...Object.keys(tags), ...Object.keys(inputTypes), ...Object.keys(roles)]) {
      expect(key).toMatch(/^[a-z]+$/);
    }
    const names = [...Object.values(tags), ...Object.values(inputTypes), ...Object.values(roles), anchorAsButton].flat();
    expect(names.filter((name) => !/^[A-Z][A-Za-z]+$/.test(name))).toEqual([]);
  });

  // The installed kit's export names are checked by design-verify's own suite,
  // which runs with the kit installed.
  it('gives every literal kind a DESIGN.md group that names at least one token for it', async () => {
    const { readDesignMd } = await import(path.join(skill, 'scripts/check-design-md.mjs'));
    const { front } = readDesignMd(path.join(template, 'DESIGN.md'));
    for (const [kind, spec] of Object.entries(rules.literals.kinds)) {
      const pattern = new RegExp(spec.keyPattern ?? '');
      const tokens = Object.entries(front[spec.group] ?? {})
        .filter(([key]) => pattern.test(key))
        .map(([, value]) => (spec.field ? value[spec.field] : value));
      expect(tokens.length, kind).toBeGreaterThan(0);
      expect(tokens.filter((t) => !/^var\(--[\w-]+\)$/.test(t)), kind).toEqual([]);
    }
  });
});

describe('rules/render-check.json', () => {
  const data = readJson('rules/render-check.json');
  const gates = new Set(readJson('rules/quality-gates.json').gates.map((g) => g.id));

  it('maps each checker rule id once, to a gate the registry holds', () => {
    const ids = data.ruleGates.flatMap((row) => row.rules);
    expect(ids.length).toBeGreaterThan(40);
    expect(new Set(ids).size).toBe(ids.length);
    expect(data.ruleGates.filter((row) => !gates.has(row.gate))).toEqual([]);
    expect(data.ruleGates.filter((row) => !row.note)).toEqual([]);
  });

  it('reports unmapped ids under a gate name no registry gate has', () => {
    expect(gates.has(data.unmappedGate)).toBe(false);
  });
});

describe('rules/design-contract.json', () => {
  // Entries are found by their stable ids, so rewording a source changes nothing here.
  it('ranks the project DESIGN.md below the installed kit documentation and above the rule files in sourcePrecedence', () => {
    const order = readJson('rules/design-contract.json').sourcePrecedence;
    const ids = order.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(order.filter((entry) => typeof entry.source !== 'string' || entry.source.trim() === '')).toEqual([]);
    const at = (id) => ids.indexOf(id);
    expect(at('design-md')).toBeGreaterThan(-1);
    expect(at('kit-docs')).toBeGreaterThan(-1);
    expect(at('skill-rules')).toBeGreaterThan(-1);
    expect(at('kit-docs')).toBeLessThan(at('design-md'));
    expect(at('design-md')).toBeLessThan(at('skill-rules'));
  });
});

describe('gate ids cited in prose', () => {
  const known = new Set(readJson('rules/quality-gates.json').gates.map((g) => g.id));
  const prose = [
    ['SKILL.md', skillMd],
    ['DESIGN.md', readText(path.join(template, 'DESIGN.md'))],
    ...skillFiles.filter((f) => f.endsWith('.md')).map((f) => [f, readText(path.join(skill, f))]),
  ];

  it('finds gate ids to check', () => {
    expect(prose.some(([, text]) => (text.match(GATE_ID) ?? []).length > 0)).toBe(true);
  });

  it.each(prose)('%s cites only gates the registry defines', (_name, text) => {
    const unknown = [...new Set(text.match(GATE_ID) ?? [])].filter((id) => !known.has(id));
    expect(unknown).toEqual([]);
  });
});

describe('the SKILL.md map', () => {
  const named = new Set(skillMd.match(SKILL_PATH) ?? []);

  it('names only files that exist', () => {
    expect([...named].filter((rel) => !existsSync(path.join(skill, rel)))).toEqual([]);
  });

  it('names every file under references/, rules/, templates/ and scripts/', () => {
    expect(skillFiles.length).toBeGreaterThan(0);
    expect(skillFiles.filter((rel) => !named.has(rel))).toEqual([]);
  });

  it('reports a .ts, .tsx or .css skill file the map leaves out', () => {
    const missingFrom = (text) => {
      const names = new Set(text.match(SKILL_PATH) ?? []);
      return skillFiles.filter((rel) => !names.has(rel));
    };
    for (const rel of ['templates/iso.ts', 'templates/iso-scene.tsx', 'templates/iso.module.css']) {
      expect(missingFrom(skillMd.replaceAll(rel, 'PLACEHOLDER')), rel).toContain(rel);
    }
    // The extension list itself must cover .ts, .tsx and .css, or the two checks above go blind.
    for (const rel of ['templates/iso.ts', 'templates/iso-scene.tsx', 'templates/iso.module.css']) {
      expect(`see ${rel} here`.match(SKILL_PATH) ?? [], rel).toContain(rel);
    }
  });

  it('points only at skill files that exist from any skill markdown', () => {
    const missing = skillFiles
      .filter((f) => f.endsWith('.md'))
      .flatMap((f) => (readText(path.join(skill, f)).match(SKILL_PATH) ?? []).map((rel) => [f, rel]))
      .filter(([, rel]) => !existsSync(path.join(skill, rel)));
    expect(missing).toEqual([]);
  });

  it('names the outside files that exist: DESIGN.md and the design-verify package', () => {
    for (const rel of ['DESIGN.md', 'src-app/verify_packages/design-verify/']) {
      expect(skillMd).toContain(`\`${rel}\``);
      expect(existsSync(path.join(template, rel))).toBe(true);
    }
  });
});

describe('paths other templates cite into the skill', () => {
  // Other templates name a skill file in full (`skills/frontx-design/references/generate.md`) or, in a
  // paragraph that names a bundle skill, relative to it ("that skill's `references/generate.md`"). A
  // paragraph may cite both skills of the bundle, so a relative path is held when either skill holds it.
  const repo = path.join(template, '..');
  const FULL_PATH = /skills\/frontx-design\/((?:[\w.-]+\/)*[\w.-]+\.\w+)/g;
  const cited = (text) =>
    text.split(/\n[ \t]*\n/).flatMap((paragraph) => [
      ...[...paragraph.matchAll(FULL_PATH)].map((m) => m[1]),
      ...(paragraph.includes('frontx-design') ? (paragraph.match(SKILL_PATH) ?? []) : []),
      ...(paragraph.includes('frontx-design') ? (paragraph.match(/\bSKILL\.md\b/g) ?? []) : []),
    ]);
  const citations = readdirSync(repo)
    .filter((name) => name.startsWith('template-') && name !== path.basename(template))
    .map((name) => path.join(repo, name, '.frontx/ai'))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) =>
      readdirSync(dir, { recursive: true })
        .filter((rel) => rel.endsWith('.md'))
        .map((rel) => path.join(dir, rel)),
    )
    .flatMap((file) => [...new Set(cited(readText(file)))].map((rel) => [path.relative(repo, file), rel]));
  const skillDirs = [skill, path.join(bundle, 'skills/frontx-design-proposal')];

  it('finds the citations other templates make today', () => {
    expect(citations).toContainEqual([
      'template-mfe/.frontx/ai/@gears-frontx/frontx-template-mfe/skills/add-mfe-package/SKILL.md',
      'references/generate.md',
    ]);
  });

  it.each(citations)('%s cites %s, which the skill holds', (_file, rel) => {
    expect(skillDirs.some((dir) => existsSync(path.join(dir, rel)))).toBe(true);
  });
});

describe('the bundle declares two compact skills', () => {
  const extension = JSON.parse(readText(path.join(bundle, 'extension.json')));

  it('has exactly the frontx-design and frontx-design-proposal entries, each a dir with SKILL.md', () => {
    expect(extension.entries.map((entry) => entry.id)).toEqual(['frontx-design', 'frontx-design-proposal']);
    for (const entry of extension.entries) {
      expect(entry.category).toBe('skills');
      expect(entry.path).toBe(`skills/${entry.id}`);
      expect(existsSync(path.join(bundle, entry.path, 'SKILL.md'))).toBe(true);
    }
  });

  it('declares only the proposal skill as a step that runs before a page is built', () => {
    const byId = Object.fromEntries(extension.entries.map((entry) => [entry.id, entry]));
    expect(byId['frontx-design-proposal'].stage).toBe('before-build');
    expect('stage' in byId['frontx-design']).toBe(false);
  });

  it('keeps only skills/ at the bundle root, and only the declared skills under it', () => {
    const dirs = readdirSync(bundle).filter((name) => statSync(path.join(bundle, name)).isDirectory());
    expect(dirs).toEqual(['skills']);
    expect(readdirSync(path.join(bundle, 'skills')).sort()).toEqual(extension.entries.map((entry) => entry.id).sort());
  });

  it.each(extension.entries.map((entry) => entry.id))('keeps the %s SKILL.md name matching and its description to at most 300 characters', (id) => {
    const text = readText(path.join(bundle, 'skills', id, 'SKILL.md'));
    expect(text.match(/^name: (.+)$/m)?.[1]).toBe(id);
    const description = text.match(/^description: (.+)$/m)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(300);
  });
});

describe('the frontx-design-proposal skill', () => {
  const proposal = path.join(bundle, 'skills/frontx-design-proposal');
  const proposalMd = readText(path.join(proposal, 'SKILL.md'));
  // templates/draw/ is the drawing kit's one subfolder; nothing else nests.
  const DIRS = ['references', 'templates', 'templates/draw', 'scripts'];
  const filesOf = (dir) =>
    readdirSync(path.join(proposal, dir))
      .filter((name) => statSync(path.join(proposal, dir, name)).isFile())
      .map((name) => `${dir}/${name}`);
  const ownFiles = DIRS.flatMap(filesOf);
  const assetFiles = readdirSync(path.join(proposal, 'assets'), { recursive: true })
    .map((rel) => `assets/${rel.split(path.sep).join('/')}`)
    .filter((rel) => statSync(path.join(proposal, rel)).isFile());
  // An own path is not preceded by a path segment, so `../frontx-design/references/x.md` is not one.
  const OWN_PATH = /(?<![\w./-])(?:references|templates|scripts)\/(?:draw\/)?[\w.-]+\.(?:md|json|mjs|ts|tsx|css|html)\b/g;
  const SIBLING_PATH = /\.\.\/frontx-design\/((?:references|rules|templates|scripts)\/[\w.-]+\.\w+)/g;
  const prose = [['SKILL.md', proposalMd], ...ownFiles.filter((f) => f.endsWith('.md')).map((f) => [f, readText(path.join(proposal, f))])];

  it('nests only templates/draw/, and keeps nothing beside references/, templates/, scripts/ and assets/ but SKILL.md', () => {
    for (const dir of ['references', 'scripts', 'templates/draw']) {
      expect(readdirSync(path.join(proposal, dir)).filter((name) => !statSync(path.join(proposal, dir, name)).isFile())).toEqual([]);
    }
    expect(readdirSync(path.join(proposal, 'templates')).filter((name) => !statSync(path.join(proposal, 'templates', name)).isFile())).toEqual(['draw']);
    expect(readdirSync(proposal).sort()).toEqual(['SKILL.md', 'assets', 'references', 'scripts', 'templates']);
  });

  it('names every file under references/, templates/ and scripts/ in its SKILL.md map, and only files that exist', () => {
    const named = new Set(proposalMd.match(OWN_PATH) ?? []);
    expect(ownFiles.filter((rel) => !named.has(rel))).toEqual([]);
    expect([...named].filter((rel) => !existsSync(path.join(proposal, rel)))).toEqual([]);
  });

  it('names the folder of every asset file in its SKILL.md map', () => {
    expect(assetFiles.length).toBeGreaterThan(0);
    const folders = [...proposalMd.matchAll(/`(assets\/[\w./-]+\/)`/g)].map((m) => m[1]);
    expect(assetFiles.filter((rel) => !folders.some((folder) => rel.startsWith(folder)))).toEqual([]);
  });

  it.each(prose)('%s points only at its own files and sibling files that exist', (_name, text) => {
    expect((text.match(OWN_PATH) ?? []).filter((rel) => !existsSync(path.join(proposal, rel)))).toEqual([]);
    const sibling = [...text.matchAll(SIBLING_PATH)].map((m) => m[1]);
    expect(sibling.filter((rel) => !existsSync(path.join(skill, rel)))).toEqual([]);
  });

  it.each(prose)('%s cites only gates the frontx-design registry defines', (_name, text) => {
    const known = new Set(readJson('rules/quality-gates.json').gates.map((g) => g.id));
    expect([...new Set(text.match(GATE_ID) ?? [])].filter((id) => !known.has(id))).toEqual([]);
  });

  it('keeps its SKILL.md at most 80 lines, and its fast path at most 250 lines', () => {
    expect(proposalMd.split('\n').length).toBeLessThanOrEqual(80);
    expect(readText(path.join(proposal, 'references/propose.md')).split('\n').length).toBeLessThanOrEqual(250);
  });

  it('is routed to from one row of the frontx-design task table', () => {
    const rows = skillMd.split('\n').filter((line) => line.startsWith('|') && line.includes('frontx-design-proposal'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('`../frontx-design-proposal/SKILL.md`');
  });

  it('draws every block from draw.css classes, and every draw.css class appears in a block and in the drawing-kit reference', () => {
    const css = readText(path.join(proposal, 'templates/draw/draw.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    const defined = new Set([...css.matchAll(/\.(d-[\w-]+)/g)].map((m) => m[1]));
    const blocks = readText(path.join(proposal, 'templates/draw/blocks.html')).replace(/<!--[\s\S]*?-->/g, '');
    const used = new Set([...blocks.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
    expect([...used].filter((c) => !defined.has(c))).toEqual([]);
    expect([...defined].filter((c) => !used.has(c))).toEqual([]);
    const reference = readText(path.join(proposal, 'references/drawing-kit.md'));
    // A class is documented by its full name in a code span, or a modifier by its backticked suffix in the row of its block.
    const rows = reference.split('\n').filter((line) => line.startsWith('|'));
    const named = new Set([...reference.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1].split(/\s+/)));
    const documented = (c) => named.has(c) || (/^d-[\w]+--[\w-]+$/.test(c)
      && rows.some((row) => row.includes(`\`${c.replace(/^d-[\w]+(--[\w-]+)$/, '$1')}\``) && row.includes(`\`${c.replace(/--[\w-]+$/, '')}\``)));
    expect([...defined].filter((c) => !documented(c))).toEqual([]);
  });

  it('carries draw.css unchanged in the proposal.html skeleton', () => {
    const page = readText(path.join(proposal, 'templates/proposal.html'));
    const draw = page.match(/<style id="draw">\n([\s\S]*?)\n<\/style>/)?.[1];
    expect(draw).toBe(readText(path.join(proposal, 'templates/draw/draw.css')).trimEnd());
  });

  it('writes no long dash in any of its text files', () => {
    const texts = [['SKILL.md', proposalMd], ...[...ownFiles, ...assetFiles].map((f) => [f, readText(path.join(proposal, f))])];
    expect(texts.filter(([, text]) => /[\u2013\u2014]/.test(text)).map(([f]) => f)).toEqual([]);
  });
});

describe('the proposal step\'s record states (finding 10)', () => {
  const proposal = path.join(bundle, 'skills/frontx-design-proposal');
  const ref = (name) => readText(path.join(proposal, 'references', name));
  const offerMd = ref('offer.md');
  const buildMd = ref('build.md');
  const proposeMd = ref('propose.md');
  const recordMd = ref('record.md');
  const reviseMd = ref('revise.md');
  const skillMd = readText(path.join(proposal, 'SKILL.md'));

  const table = recordMd.slice(recordMd.indexOf('## Entering again'), recordMd.indexOf('## Revisions'));
  const rows = table.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| The record') && !line.startsWith('|---'));
  const rowBy = (needle) => {
    const hit = rows.filter((row) => row.includes(needle));
    expect(hit, needle).toHaveLength(1);
    return hit[0];
  };

  it('keeps the entry table in record.md to the twelve agreed scenarios', () => {
    expect(rows).toHaveLength(12);
  });

  it('an awaiting-selection record records an answer that carries a choice, else asks and waits, as build.md says', () => {
    const row = rowBy('The highest revision is `awaiting selection`');
    for (const [name, text] of [['record.md', row], ['build.md', buildMd]]) {
      expect(text, name).toContain('"Record the answer"');
      expect(text, name).toContain('Status reads `selected`');
      expect(text, name).toContain('reply that is not a choice is answered there, not built');
      expect(text, name).toContain('absolute path of that revision\'s `proposal.html`');
      expect(text, name).toContain('A recommendation is not a choice');
    }
    expect(row).toContain('ask for the answer and wait');
  });

  it('the direct build route reads the record first: generate.md applies build.md "Find the record" before coding', () => {
    const generateMd = readText(path.join(skill, 'references/generate.md'));
    const before = generateMd.slice(generateMd.indexOf('## Before coding'), generateMd.indexOf('Then state a short plan:'));
    const first = before.slice(before.indexOf('1. '), before.indexOf('\n2. '));
    expect(first).toContain('`.frontx/proposals/<page-id>/`');
    expect(first).toContain('"Find the record" in\n   `../frontx-design-proposal/references/build.md` before anything else');
    expect(first).toContain('Never build from an `awaiting selection` record');
    expect(first).toContain('build from a `selected`\n   one as "Building from a proposal record" below says');
    expect(buildMd).toContain('## 1. Find the record');
    expect(generateMd).toContain('## Building from a proposal record');
  });

  it('a replaced highest revision is not built: revise.md continues from step 2, or the person is asked, as build.md says', () => {
    const row = rowBy('The highest revision is `replaced`');
    for (const [name, text] of [['record.md', row], ['build.md', buildMd]]) {
      expect(text, name).toContain('continue with `references/revise.md` from its step 2, or ask the person');
    }
    expect(row).toContain('Do not build');
  });

  it('marks only: the offer bullets decide, a decline hands back with no new offer, and a skip governs only its own request', () => {
    const row = rowBy('Marks only');
    expect(row).toContain('a decline mark hands back with no new offer');
    expect(row).toContain('a skip mark governs only the request it records');
    expect(row).not.toContain('a decline or a skip mark governs');
  });

  it('an explicit request to draw after a skip or a decline always starts a proposal', () => {
    const row = rowBy('an explicit request to see the page drawn');
    expect(row).toContain('Always starts a proposal');
    expect(row).toContain('`references/propose.md` from step 1, as `r1`');
  });

  it('the same pending build after the hand-off is handed back at once, asking nothing', () => {
    expect(rowBy('also right after the hand-off')).toContain('hand that revision folder back at once');
  });

  it('an interrupted implementation continues the same pending build with no new proposal and no redraw', () => {
    const row = rowBy('stopped before it finished');
    expect(row).toContain('return the choice at once');
    expect(row).toContain('no new proposal, no redraw');
  });

  it('a small change after a finished build follows the No offer rules without reopening the choice', () => {
    expect(rowBy('a small change to the page already built')).toContain('"No offer" rules apply and the choice is not reopened');
  });

  it('a substantial new design request is judged by offer.md again and makes a new revision when a proposal follows', () => {
    const row = rowBy('a substantial new design request');
    expect(row).toContain('Judged by `references/offer.md` again');
    expect(row).toContain('makes a new revision');
  });

  it('an incomplete r1 is resumed into the same folder at its earliest incomplete step, keeping finished parts', () => {
    const row = rowBy('The highest revision is unfinished');
    expect(row).toContain('no `proposal.html`; or `proposal.html` without `CHOICE.md`; or a missing or unreadable `survey.json`');
    expect(row).toContain('An interrupted run, not a broken record');
    expect(row).toContain('resume `references/propose.md` into the same folder');
    expect(row).toContain('earliest incomplete step');
    expect(row).not.toContain('no `CHOICE.md`: step 7');
    expect(row).toContain('`proposal.html` without `CHOICE.md`: run `check-proposal.mjs` on the folder');
    expect(row).toContain('a page whose only finding is `CHOICE.md: [record] missing` resumes at step 7');
    expect(row).toContain('never copy the skeleton over an existing `proposal.html`');
    expect(row).toContain('re-run the survey only when `survey.json` is missing or invalid');
  });

  it('an incomplete r2 over a replaced r1 resumes revise.md in the same folder, never re-copying r1', () => {
    const row = rowBy('unfinished feedback round over a replaced one');
    expect(row).toContain('Resume `references/revise.md` in the same `r2`');
    expect(row).toContain('never re-copy `r1`');
    for (const [name, text] of [['record.md', row], ['revise.md', reviseMd]]) {
      expect(text, name).not.toContain('no `CHOICE.md`: step 3');
      expect(text, name).toContain('a page whose only finding is `CHOICE.md: [record] missing` resumes at step 3');
    }
  });

  it.skipIf(process.platform === 'win32')('revise.md step 2 copies r1 into r2 without r1\'s CHOICE.md, so an interrupted round has no record of its own', () => {
    const start = reviseMd.indexOf('## 2. Copy and edit by sections');
    const open = reviseMd.indexOf('```bash\n', start) + '```bash\n'.length;
    const script = reviseMd.slice(open, reviseMd.indexOf('```', open)).replaceAll('<page-id>', 'some-page');
    const root = mkdtempSync(path.join(tmpdir(), 'revise-copy-'));
    try {
      const r1 = path.join(root, '.frontx/proposals/some-page/r1');
      mkdirSync(r1, { recursive: true });
      for (const name of ['proposal.html', 'CHOICE.md', 'survey.json']) writeFileSync(path.join(r1, name), name);
      execFileSync('bash', ['-e', '-c', script], { cwd: root });
      const r2 = path.join(root, '.frontx/proposals/some-page/r2');
      expect(readdirSync(r2).sort()).toEqual(['proposal.html', 'survey.json']);
      expect(existsSync(path.join(r1, 'CHOICE.md'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('record.md and revise.md both say to delete a CHOICE.md found in the new revision folder', () => {
    for (const [name, text] of [['record.md', rowBy('unfinished feedback round over a replaced one')], ['revise.md', reviseMd]]) {
      expect(text, name).toMatch(/CHOICE\.md in (the new folder|`r2`) whose Revision (names the replaced folder|is `r1`)[^.]*: delete it/);
    }
  });

  it('a shown or selected record whose proposal.html is gone is a damaged record, reported and never redrawn', () => {
    const row = rowBy('while its `proposal.html` is gone or unreadable');
    expect(row).toContain('A damaged record: report it and ask the person');
    expect(row).toContain('never redraw');
  });

  it('r2 versus r10: revisions compare by number, never as text', () => {
    const row = rowBy('Revisions `r2` and `r10` both exist');
    expect(row).toContain('compare by number, never as text');
    expect(row).toContain('`r10` is the highest');
  });

  it('records a skip as a mark with date, request and reason, scoped to its own pending request', () => {
    const marks = recordMd.slice(recordMd.indexOf('## Marks'));
    expect(marks).toContain('`skipped.md`');
    expect(marks).toContain('`# Skipped`');
    expect(marks).toContain('- Date: <YYYY-MM-DD>');
    expect(marks).toContain('- Request: "<the pending request');
    expect(marks).toContain('- Reason:');
    expect(marks).toContain('suppresses a new offer for that same pending request only');
    expect(marks).toContain('a later distinct request is judged by `references/offer.md` again');
    expect(marks).toContain('an explicit request to see the page drawn always starts a proposal');
  });

  it('states the precedence of marks and revisions', () => {
    const marks = recordMd.slice(recordMd.indexOf('## Marks'));
    expect(marks).toContain('A revision folder, once made, decides over the marks');
    expect(marks).toContain('applies only to its own request');
    expect(marks).toContain('does not reopen, retire or override the chosen revision');
  });

  it('writes the offer mark and the decline mark of a line that covered several pages into each page folder, with the same text', () => {
    const marks = recordMd.slice(recordMd.indexOf('## Marks'));
    expect(marks).toContain('`offered.md`, written when the offer is made, into each page folder the offer line covers, with the same text in each');
    expect(marks).toContain('`declined.md`, written when the person refuses or asks to build at once, into each page folder the declined offer line covered, with the same text in each');
    expect(offerMd).toContain('a line that covers several pages writes the same mark, with the same text, into each page\'s folder');
    expect(offerMd).toContain('the decline of a line that covered several pages writes the same mark, with the same text, into each page\'s folder');
  });

  it('routes every entry through the record.md entry table', () => {
    for (const [name, text] of [['offer.md', offerMd], ['build.md', buildMd], ['propose.md', proposeMd], ['SKILL.md', skillMd]]) {
      expect(text.includes('references/record.md`, "Entering again"'), name).toBe(true);
    }
  });

  it('has the no-record branch judge the offer before handing back, with no loop back into the procedure', () => {
    expect(buildMd).not.toContain('or propose first');
    expect(buildMd).toContain('"Offered once" and "No offer" bullets');
    expect(buildMd).toContain('not by restarting this record-first procedure');
    expect(buildMd).toContain('"Asked for" takes the step at once (`references/propose.md`)');
    expect(buildMd).toContain('an offer writes the offer line and `offered.md` and ends the turn');
    expect(buildMd).toContain('a "No offer" case writes `skipped.md` (`references/record.md`, "Marks") and hands the build back');
    expect(buildMd).not.toContain('a "No offer" case takes the step at once');
  });

  it('keeps the old unconditional selected short-circuit sentences out', () => {
    for (const [name, text] of [['offer.md', offerMd], ['build.md', buildMd], ['record.md', recordMd], ['propose.md', proposeMd], ['revise.md', reviseMd], ['SKILL.md', skillMd]]) {
      const old = text.includes('drawing nothing and asking nothing') || text.includes('draws nothing and asks nothing');
      expect(old, name).toBe(false);
    }
  });

  it('names the skip mark wherever the entry states are listed', () => {
    expect(buildMd).toContain('only `skipped.md`');
    expect(offerMd).toContain('skip mark');
    expect(proposeMd).toContain('skip mark');
    expect(skillMd).toContain('skip mark');
    expect(reviseMd).toContain('damaged record');
  });

  it('says handed to build is not built, and adds no completion date', () => {
    expect(recordMd).toContain('"Handed to build" is not "built"');
    expect(recordMd).not.toMatch(/- Built on:/);
    expect(readText(path.join(proposal, 'templates/CHOICE.md'))).not.toMatch(/- Built on:/);
  });

  it.skipIf(process.platform === 'win32')('finds the highest revision with the build.md one-liner on temp folders', () => {
    const block = buildMd.slice(buildMd.indexOf('```bash'), buildMd.indexOf('```', buildMd.indexOf('```bash') + 7));
    const line = block.split('\n').find((l) => l.trim().startsWith("node -e '"));
    expect(line, 'build.md must carry the node -e highest-revision one-liner').toBeTruthy();
    const js = line.trim().slice("node -e '".length, -1).replaceAll('<page-id>', 'some-page');
    const runNew = (setup) => {
      const root = mkdtempSync(path.join(tmpdir(), 'highest-rev-'));
      try {
        const page = path.join(root, '.frontx/proposals/some-page');
        mkdirSync(page, { recursive: true });
        setup(page);
        return execFileSync(process.execPath, ['-e', js], { cwd: root, encoding: 'utf8' });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };
    const rev = (page, name) => mkdirSync(path.join(page, name), { recursive: true });
    const file = (page, name, body = 'x') => writeFileSync(path.join(page, name), body);

    expect(runNew((page) => {
      rev(page, 'r1');
      rev(page, 'r2');
      rev(page, 'r10');
      file(page, 'offered.md');
      file(page, 'declined.md');
      file(page, 'skipped.md');
      file(page, 'CHOICE.selected.md');
    })).toBe('r10\n');

    expect(runNew((page) => {
      file(page, 'offered.md');
      file(page, 'skipped.md');
      file(page, 'declined.md');
    })).toBe('');

    expect(runNew((page) => {
      rev(page, 'r1');
      file(page, 'r3');
    })).toBe('r1\n');
    expect(runNew((page) => file(page, 'r3'))).toBe('');

    expect(runNew((page) => {
      rev(page, 'r2');
      symlinkSync(path.join(page, 'r2'), path.join(page, 'r9'), 'dir');
    })).toBe('r2\n');
    expect(runNew((page) => {
      rev(page, 'r1');
      symlinkSync(path.join(page, 'r1'), path.join(page, 'r9'), 'dir');
    })).toBe('r1\n');

    expect(runNew((page) => {
      rev(page, 'r01');
      rev(page, 'r2');
    })).toBe('r2\n');
    expect(runNew((page) => rev(page, 'r01'))).toBe('');
  });
});
