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
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

// The index of an anchor a slice starts or ends at, asserted to exist first: a
// missing anchor gives an indexOf of -1 (or 0 after the +1 some slices add),
// and a slice over that covers almost the whole file, so the assertions would
// pass whatever happened to the heading.
const anchored = (text, anchor) => {
  const at = text.indexOf(anchor);
  expect(at, `missing anchor: ${anchor}`).toBeGreaterThan(-1);
  return at;
};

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

describe('who writes a waiver accepted in a review', () => {
  const review = readText(path.join(skill, 'references/review.md')).replaceAll(/\s+/g, ' ');
  const verify = readText(path.join(skill, 'references/verify.md')).replaceAll(/\s+/g, ' ');

  // The review changes no files: its output for an accepted deviation is the
  // proposed entry, and the builder's hand puts it in the file.
  it('review.md says in both places that the review returns the entry and the builder writes it', () => {
    const report = anchored(review, '## Report');
    expect(review.indexOf('The review changes no files')).toBeGreaterThan(-1);
    const head = review.slice(0, report);
    expect(head).toContain('it returns the proposed entry for `design-waivers.json`');
    expect(head).toContain('the one who builds the change writes it into the file');
    expect(review.slice(report)).toContain(
      'is returned as the proposed entry for `design-waivers.json` (gate, screen and reason), ' +
        'and the one who builds the change writes it into the file',
    );
    expect(review).not.toContain('goes into that file');
  });

  it('verify.md says the same where it speaks of adding an entry', () => {
    const waivers = verify.slice(anchored(verify, '## Waivers'));
    expect(waivers).toContain('The review writes no file: a review that ends in an accepted deviation');
    expect(waivers).toContain('returns the proposed entry in the form above');
    expect(waivers).toContain('the one who builds the change writes it into the file');
  });
});

describe('one place for a SHOULD deviation', () => {
  const design = readText(path.join(template, 'DESIGN.md')).replaceAll(/\s+/g, ' ');
  const handoff = readText(path.join(skill, 'templates/handoff.md'));

  // A reason nothing reads back is no record: the SHOULD paragraph names the
  // two places a deviation reaches (the waiver file a gate reads, the closing
  // handoff otherwise, repeated in the commit message) and says the handoff
  // line waives nothing.
  it('the SHOULD paragraph names design-waivers.json, the handoff and the commit message, and the handoff line waives no gate', () => {
    expect(design).toContain('**SHOULD** deviations need a recorded reason');
    expect(design).toContain('`design-waivers.json`');
    expect(design).toContain('`templates/handoff.md`');
    expect(design).toContain('message of the commit');
    expect(design).toContain('That line never waives a gate');
  });

  it('the handoff template holds the SHOULD deviation line', () => {
    expect(handoff).toContain('- SHOULD deviation:');
    expect(handoff).toContain('only if no `with-reason` gate covers the deviation');
  });

  // foundations.md routes the meaning of the requirement words to this
  // definition, so the SHOULD entry cannot leave the place of the reason
  // unstated.
  it('the normative SHOULD definition names both records of a reason', () => {
    const should = readJson('rules/design-contract.json').normativeLanguage.SHOULD;
    expect(should).toContain('design-waivers.json');
    expect(should).toContain('handoff');
  });
});

describe('DESIGN.md names its release', () => {
  const designRaw = readText(path.join(template, 'DESIGN.md'));
  const manifest = JSON.parse(readText(path.join(template, 'frontx-template.json')));

  // DESIGN.md is the entry point people and agents read first, so the release
  // line at its head must move with the manifest that ships it.
  it('the Template version line names the version frontx-template.json carries', () => {
    expect(designRaw).toContain(`Template version: \`${manifest.version}\``);
  });
});

describe('DESIGN.md is written by hand and checked', () => {
  const designRaw = readText(path.join(template, 'DESIGN.md'));
  const design = designRaw.slice(anchored(designRaw, '---\n\n#') + 1).replaceAll(/\s+/g, ' ');
  const designMdRaw = readText(path.join(skill, 'references/design-md.md'));
  const designMd = designMdRaw.replaceAll(/\s+/g, ' ');

  // A reader of either file should learn up front that no step generates it
  // and that a machine check keeps its names against the installed kit, run
  // by the template's own repository in CI and by a project itself.
  it('DESIGN.md says near its head that it is hand-written, checked, and not generated', () => {
    const head = design.slice(0, anchored(design, '## The design skill'));
    expect(head).toContain(
      'The file is written by hand: `scripts/check-design-md.mjs` compares its token names and kit version ' +
        'with the installed kit',
    );
    expect(head).toContain(
      "The template's own repository runs that check in CI, and a project that installs the template " +
        'runs the command above itself, or adds the same command to its own CI',
    );
    expect(head).toContain('there is no generator, because the choice of components and the rules are decisions, not data of the kit');
  });

  it('design-md.md says the same where it introduces the file', () => {
    const head = designMd.slice(0, anchored(designMd, '## Format'));
    expect(head).toContain('`DESIGN.md` is written by hand');
    expect(head).toContain('compares its token names and kit version with the installed kit');
    expect(head).toContain("The template's own repository runs the check in CI");
    expect(head).toContain('a project that installs the template runs the command of "Check it" itself, or adds it to its own CI');
    expect(head).toContain('There is no generator, because the choice of components and the rules are decisions, not data of the kit');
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

  // The ordered table of "Entering again": a numbered row opens each state, and the rows under it with no number are
  // the same state's other requests (references/record.md, "Entering again").
  const table = recordMd.slice(recordMd.indexOf('## Entering again'), recordMd.indexOf('### Every task ends with'));
  const rows = table.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| # ') && !line.startsWith('|---'));
  const cells = (row) => row.split('|').slice(1, -1).map((c) => c.trim());
  // The action of one request of a state: the request cell that starts with `request`, in that state's own rows only,
  // so a pin fails when its text moves to another request's row. The numbering and the full pairing of the table are
  // proven in proposal-record.test.mjs.
  const actionFor = (name, request) => {
    const at = rows.findIndex((row) => cells(row)[1] === `\`${name}\``);
    expect(at, name).toBeGreaterThanOrEqual(0);
    const own = [rows[at]];
    for (let i = at + 1; i < rows.length && cells(rows[i])[0] === ''; i += 1) own.push(rows[i]);
    const hit = own.map(cells).filter((c) => c[3].startsWith(request));
    expect(hit, `${name}: ${request}`).toHaveLength(1);
    return hit[0][4];
  };

  // The pin that the table is a decision list: the sentence in "Entering again" the rows below prove, word for word.
  it('keeps the sentence that the rows are matched in order', () => {
    expect(recordMd).toContain('The rows below are taken in order and the first that matches applies');
  });

  it('an awaiting-selection record records an answer that carries a choice, else asks and waits, as build.md says', () => {
    const answer = actionFor('awaiting', 'a reply that carries a choice');
    const ask = actionFor('awaiting', 'a reply that is not a choice');
    expect(answer).toContain('"Record the answer"');
    expect(answer).toContain('Status reads `selected`');
    expect(ask).toContain('absolute path of that revision\'s `proposal.html`');
    expect(ask).toContain('A recommendation is not a choice');
    expect(ask).toContain('and wait');
    for (const pin of ['"Record the answer"', 'Status reads `selected`', 'absolute path of that revision\'s `proposal.html`', 'A recommendation is not a choice', 'reply that is not a choice is answered there, not built']) expect(buildMd, pin).toContain(pin);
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
    const row = actionFor('replaced', 'any');
    expect(row).toContain('Do not build');
    expect(row).toContain('`references/revise.md` from step 2');
    expect(row).toContain('or ask the person');
    expect(buildMd).toContain('continue with `references/revise.md` from its step 2, or ask the person');
  });

  // Marks only: each mark has its own row, in the order a decline, a skip, an offer. The pins that proposal-record.test.mjs
  // already holds for these rows (the decline's hand-back, a request to draw starting r1) are not repeated here.
  it('marks only: a skip governs only its own request, a distinct one is judged again, an offer stays outstanding', () => {
    expect(actionFor('skipped', 'anything else')).toContain('A distinct request, judged by `references/offer.md` again');
    expect(actionFor('offered', 'silence, or an unrelated request')).toContain('The offer stays outstanding and the build stays paused');
  });

  it('a selected page: an interrupted build resumes, a small change follows No offer, a substantial request writes no offer mark', () => {
    expect(actionFor('selected', 'the build was started on the choice and stopped before it finished')).toContain('return the choice at once');
    expect(actionFor('selected', 'a small change to the page already built')).toContain('"No offer" rules apply and the choice is not reopened');
    const substantial = actionFor('selected', 'a substantial new design request');
    expect(substantial).toContain('Judged by `references/offer.md`, "After a choice"');
    expect(substantial).toContain('no `offered.md` or `declined.md` is written after a choice');
    expect(substantial).toContain('makes a new revision');
    expect(substantial).toContain('publish `skipped.md` for that request, Reason `refused` with the person\'s words');
    // offer.md says the same, and says plainly what the record no longer holds.
    expect(offerMd).toContain('- **After a choice.**');
    expect(offerMd).toContain('is not written to disk until there is an answer');
    expect(offerMd).toContain('after an interrupted session, one repeated suggestion is possible');
    expect(offerMd).not.toContain('an offer is outstanding while its `offered.md` lies in the page folder');
    expect(recordMd).not.toContain('an outstanding offer is an `offered.md` with no `declined.md` beside it');
    expect(recordMd).toContain('the words of an earlier refusal are gone');
  });

  // The model changed this claim: an unfinished revision is no longer resumed in place but removed whole and done again,
  // from the row of what remains, and only the highest one (references/record.md, "Entering again", invariant 3).
  it('an unfinished revision, r1 or a later one, is removed whole and done again, never resumed or built on', () => {
    const row = actionFor('uncommitted', 'any');
    expect(row).toContain('Remove that whole folder and check again: the row of what remains decides the redo');
    expect(reviseMd).toContain('a stopped copy is an unfinished revision, removed and done again');
    expect(offerMd).toContain('an unfinished revision is removed and done again, never built on');
  });

  it.skipIf(process.platform === 'win32')('revise.md step 2 copies r<n> into r<n+1> without its CHOICE.md', () => {
    const start = reviseMd.indexOf('## 2. Copy and edit by sections');
    const open = reviseMd.indexOf('```bash\n', start) + '```bash\n'.length;
    const script = reviseMd.slice(open, reviseMd.indexOf('```', open)).replaceAll('<page-id>', 'some-page').replaceAll('r<n+1>', 'r2').replaceAll('r<n>', 'r1');
    const root = mkdtempSync(path.join(tmpdir(), 'revise-copy-'));
    try {
      const r1 = path.join(root, '.frontx/proposals/some-page/r1');
      mkdirSync(r1, { recursive: true });
      for (const name of ['proposal.html', 'CHOICE.md', 'survey.json', '.CHOICE.md.tmp']) writeFileSync(path.join(r1, name), name);
      execFileSync('sh', ['-c', script], { cwd: root });
      const r2 = path.join(root, '.frontx/proposals/some-page/r2');
      expect(readdirSync(r2).sort()).toEqual(['proposal.html', 'survey.json']);
      expect(existsSync(path.join(r1, 'CHOICE.md'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // The model changed this claim: CHOICE.md is never copied, so there is no copied record to delete (revise.md's
  // wording is pinned with the table in proposal-record.test.mjs).
  it('record.md says CHOICE.md is never copied into the new revision folder', () => {
    expect(recordMd).toContain('copies every file of `r<n>` into `r<n+1>` but CHOICE.md');
  });

  it('a shown or selected record whose proposal.html is gone is a damaged record, reported and never redrawn', () => {
    const row = actionFor('page-missing', 'any');
    expect(row).toContain('Damaged: report it with the folder\'s absolute path and ask the person what to do');
    expect(row).toContain('never draw it again');
    expect(reviseMd).toContain('damaged record, reported and asked about, never redrawn');
  });

  it('r2 versus r10: revisions compare by number, never as text', () => {
    expect(recordMd).toContain('compared by number (`r10` comes after `r9`)');
    expect(buildMd).toContain('`r10` after `r9`, never the text order');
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
});
