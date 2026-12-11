/**
 * The way out of a record whose Status is missing, unknown or mixed (references/record.md, "Entering again", row 8),
 * run end to end with check-proposal.mjs as a child process, as the documents give the steps: the refusal over the
 * record, the copy of references/revise.md, step 2, the new revision's record checked and renamed, and what the next
 * entry does with the person's answer (a choice, a refusal, a wish to build now) or with no answer yet.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../skills/design-choice-page');
const CHECK = path.join(skill, 'scripts/check-proposal.mjs');
const example = path.join(skill, 'assets/proposals/team-tasks');
const readText = (p) => readFileSync(p, 'utf8');
// The real temp folder: a path through a system link (macOS /var) is refused by the check.
const tmpRoot = realpathSync(os.tmpdir());
const made = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); }, 60_000);

const page = 'proposals/team-tasks';
/** A project whose record folder holds the worked example, r2 awaiting selection, without the selected record beside it. */
function project() {
  const root = mkdtempSync(path.join(tmpRoot, 'design-choice-paths-'));
  made.push(root);
  mkdirSync(path.join(root, 'proposals'));
  cpSync(example, path.join(root, page), { recursive: true });
  rmSync(path.join(root, page, 'CHOICE.selected.md'));
  return root;
}
/** The check run from the project root: exit code and output lines. */
const check = (root, target) => {
  const r = spawnSync(process.execPath, [CHECK, target], { cwd: root, encoding: 'utf8' });
  return { code: r.status, lines: `${r.stdout}${r.stderr}`.trimEnd().split('\n') };
};
const stateOf = (root) => {
  const line = check(root, page).lines.find((l) => l.startsWith('state: ')) ?? '';
  return line.slice('state: '.length);
};
const set = (text, label, value) => text.replace(new RegExp(`^- ${label}:.*$`, 'm'), `- ${label}: ${value}`);
const KINDS = {
  missing: (t) => t.replace(/^- Status:.*\n/m, ''),
  unknown: (t) => set(t, 'Status', 'pending'),
  mixed: (t) => set(t, 'Chosen', 'a'),
};
const WORDS = { missing: 'missing', unknown: 'unknown', mixed: 'mixed with its decision fields' };
/** Publishes `text` as `rev`'s CHOICE.md as record.md, invariant 1, says: the temporary file, its check, mv -f. */
const publish = (root, rev, text) => {
  const tmp = `${page}/${rev}/.CHOICE.md.tmp`;
  writeFileSync(path.join(root, tmp), text);
  const checked = check(root, tmp);
  if (checked.code === 0) execFileSync('mv', ['-f', tmp, `${page}/${rev}/CHOICE.md`], { cwd: root });
  else rmSync(path.join(root, tmp));
  return checked;
};
const awaiting = readText(path.join(example, 'r2/CHOICE.md'));
const r3Awaiting = set(set(awaiting, 'Revision', 'r3'), 'Replaces', 'r2');
/** A refusal recorded after the page was shown (references/record.md, "Record a refusal"), in r3. */
const refusal = (words) => set(set(set(r3Awaiting, 'Status', 'declined'), "Person's words", `"${words}"`), 'Selected on', '2026-12-11');

/** r2's record made undecided, the publication over it refused, then the copy of references/revise.md, step 2. */
function stuck(kind) {
  const root = project();
  const damaged = KINDS[kind](awaiting);
  writeFileSync(path.join(root, page, 'r2/CHOICE.md'), damaged);
  return { root, damaged };
}
function copyStep(root) {
  const step = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
  const block = /```bash\n([\s\S]*?)```/.exec(step)[1].replaceAll('r<n+1>', 'r3').replaceAll('r<n>', 'r2').replaceAll('<page-id>', 'team-tasks');
  execFileSync('sh', ['-c', `R=proposals\n${block}`], { cwd: root, stdio: 'pipe' });
  // The page names its own folder (references/revise.md, step 2).
  const html = path.join(root, page, 'r3/proposal.html');
  writeFileSync(html, readText(html).replaceAll('<code>r2</code>', '<code>r3</code>').replaceAll('revision r2)', 'revision r3)').replace('Changed since r1:', 'Changed since r2:'));
}
const history = (kind) => `r2/CHOICE.md: [history] its Status is ${WORDS[kind]}; kept as it is, damaged history that r3 replaces`;

describe('a record whose Status is missing, unknown or mixed: the answer goes into the next revision', () => {
  it.each(Object.keys(KINDS))('Status %s: r3 replaces r2, which stays as it is; the next choice is recorded in r3', (kind) => {
    const { root, damaged } = stuck(kind);
    expect(stateOf(root)).toBe('record-findings');
    // Publishing over r2 is refused, naming the way out.
    const over = publish(root, 'r2', awaiting);
    expect(over.code).toBe(1);
    expect(over.lines[0]).toContain('nothing is published over it: ask the person; the answer goes into a new revision r3 with Replaces r2');
    copyStep(root);
    expect(stateOf(root)).toBe('uncommitted');
    expect(publish(root, 'r3', r3Awaiting)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    expect(check(root, page)).toEqual({ code: 0, lines: [history(kind), 'state: awaiting', 'clean: 0 findings'] });
    expect(readText(path.join(root, page, 'r2/CHOICE.md'))).toBe(damaged);
    // r2 takes the same bytes only: never a refusal by the state, its own findings still reported by the content check.
    expect(publish(root, 'r2', awaiting).lines[0]).toContain('r2 is below the highest revision r3');
    const same = publish(root, 'r2', damaged);
    expect(same.lines.filter((l) => l.startsWith('CHOICE.md: [record] team-tasks/r2: '))).toEqual([]);
    expect(same.code).toBe(1);
    // A second entry: the person chooses, recorded in r3.
    const chosen = set(set(readText(path.join(example, 'CHOICE.selected.md')), 'Revision', 'r3'), 'Replaces', 'r2');
    expect(publish(root, 'r3', chosen)).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    expect(check(root, page)).toEqual({ code: 0, lines: [history(kind), 'state: selected', 'clean: 0 findings'] });
    expect(readText(path.join(root, page, 'r2/CHOICE.md'))).toBe(damaged);
  });

  // The neighbouring answers: each ends in a state whose row does what the person asked, never back in row 8.
  /** Row n of the table with its sub-rows, the lines up to the next numbered row. */
  const row = (n) => {
    const lines = readText(path.join(skill, 'references/record.md')).split('\n');
    const at = lines.findIndex((l) => l.startsWith(`| ${n} |`));
    const end = lines.findIndex((l, i) => i > at && !l.startsWith('| |'));
    return lines.slice(at, end).join('\n');
  };
  it.each(Object.keys(KINDS).flatMap((kind) => [[kind, 'none of these'], [kind, 'none of these, just build it']]))('Status %s, the person answers "%s": r3 records the refusal, revision-declined, nothing chosen', (kind, words) => {
    const { root, damaged } = stuck(kind);
    copyStep(root);
    expect(publish(root, 'r3', r3Awaiting).code).toBe(0);
    expect(publish(root, 'r3', refusal(words))).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    expect(check(root, page)).toEqual({ code: 0, lines: [history(kind), 'state: revision-declined', 'clean: 0 findings'] });
    expect(readText(path.join(root, page, 'r2/CHOICE.md'))).toBe(damaged);
    // Row 9 hands back no chosen design with the words; "just build it" goes back to the project's build flow, and
    // this skill builds nothing ("Record a refusal").
    expect(row(9)).toContain('Hand back no chosen design, the revision folder and the recorded refusal');
    expect(readText(path.join(skill, 'references/record.md'))).toContain('"None of these, just build it" goes back to the project\'s build flow');
    // The refusal is final: nothing more is published into r3 but the same bytes.
    expect(publish(root, 'r3', r3Awaiting).code).toBe(1);
  });

  it.each(Object.keys(KINDS))('Status %s, no answer yet: nothing is published, the next entry asks again; a copy left unfinished is removed', (kind) => {
    const { root, damaged } = stuck(kind);
    expect(row(8)).toContain('With no answer yet, nothing is published: the task ends with the question.');
    const first = check(root, page);
    expect(first.code).toBe(1);
    expect(first.lines.at(-2)).toBe('state: record-findings');
    // The way out stopped after the copy: row 3 removes r3, and row 8 asks again.
    copyStep(root);
    expect(stateOf(root)).toBe('uncommitted');
    rmSync(path.join(root, page, 'r3'), { recursive: true });
    expect(existsSync(path.join(root, page, 'r3'))).toBe(false);
    expect(stateOf(root)).toBe('record-findings');
    expect(readText(path.join(root, page, 'r2/CHOICE.md'))).toBe(damaged);
  });
});

describe('references/revise.md, step 3: the look file is settled before the record is published', () => {
  it('the look file is filled again before r<n+1>/CHOICE.md is published, as record.md asks the page and the look file clean first', () => {
    const step = readText(path.join(skill, 'references/revise.md')).split('\n## 3. ')[1].split('\n## ')[0];
    const refill = step.indexOf('fill the look file again');
    expect(refill).toBeGreaterThan(-1);
    expect(refill).toBeLessThan(step.indexOf('Publish `r<n+1>/CHOICE.md`'));
    expect(readText(path.join(skill, 'references/record.md'))).toContain('so the page and the look file are clean before the revision exists');
  });
});

describe('references/revise.md, step 3: the new page passes the checks of references/propose.md, step 6, before the publication', () => {
  it('runs the rendered check at 1280 and 390 px and the fresh reader before r<n+1>/CHOICE.md is published, as propose.md orders step 6 before step 7, and keeps the fallback without them', () => {
    const revise = readText(path.join(skill, 'references/revise.md'));
    const step = revise.split('\n## 3. ')[1].split('\n## ')[0];
    const publish = step.indexOf('Publish `r<n+1>/CHOICE.md`');
    expect(publish).toBeGreaterThan(-1);
    for (const part of ['`references/propose.md`, step 6', 'at 1280 and at 390 px', '`checkProposalLayout()`', 'fresh reader']) {
      expect(step.indexOf(part), part).toBeGreaterThan(-1);
      expect(step.indexOf(part), part).toBeLessThan(publish);
    }
    expect(step).toContain('When the session has no browser, or the host cannot start a fresh reader, skip that part and say so when you hand the page over');
    // Nothing of the rendered check is left after the publication, where a session stopped between the steps would never run it.
    const after = revise.split('\n## 4. ')[1];
    for (const part of ['at 1280 and at 390 px', '`checkProposalLayout()`', 'one fresh reader']) expect(after, part).not.toContain(part);
    const propose = readText(path.join(skill, 'references/propose.md'));
    expect(propose.indexOf('\n## 6. Check')).toBeLessThan(propose.indexOf('\n## 7. Record'));
    // Step 6 itself asks for the fresh reader on a revision that adds, moves or merges a section.
    expect(readText(path.join(skill, 'references/propose.md'))).toContain('on a revision that adds, moves or merges a section');
  });
});

describe('a folder shaped like a revision with no revision name', () => {
  it('r0 and r03 beside real revisions are named, never read as revisions: the row stays the one of r2', () => {
    const root = project();
    mkdirSync(path.join(root, page, 'r0'));
    mkdirSync(path.join(root, page, 'r03'));
    mkdirSync(path.join(root, page, 'r3x'));
    const misnamed = (n) => `${n}: [record] shaped like a revision but no revision name (r1, r2, ..., no leading zero, never r0): it is not read as a revision, and nothing in it is checked`;
    expect(check(root, page)).toEqual({ code: 1, lines: [misnamed('r0'), misnamed('r03'), 'state: awaiting', '2 finding(s)'] });
    rmSync(path.join(root, page, 'r0'), { recursive: true });
    rmSync(path.join(root, page, 'r03'), { recursive: true });
    expect(check(root, page)).toEqual({ code: 0, lines: ['state: awaiting', 'clean: 0 findings'] });
  });

  it('record.md keeps the row the state line names; a selected folder with r0 is acted on as row selected', () => {
    const doc = readText(path.join(skill, 'references/record.md'));
    expect(doc).toContain('Such a finding (a misnamed revision) concerns that entry only: the row the `state:` line names still applies, and the entry is reported to the person to remove or rename by hand.');
    for (const row of ['| 11 | `selected` | clean but for misnamed revisions,', '| 12 | `awaiting` | clean but for misnamed revisions,', '| 13 | `replaced` | clean but for misnamed revisions,']) expect(doc).toContain(row);
    const root = project();
    writeFileSync(path.join(root, page, 'r2/CHOICE.md'), readText(path.join(example, 'CHOICE.selected.md')));
    mkdirSync(path.join(root, page, 'r0'));
    const misnamed = 'r0: [record] shaped like a revision but no revision name (r1, r2, ..., no leading zero, never r0): it is not read as a revision, and nothing in it is checked';
    expect(check(root, page)).toEqual({ code: 1, lines: [misnamed, 'state: selected', '1 finding(s)'] });
  });

  it('a folder holding only r0 is no page folder and prints no state', () => {
    const root = project();
    mkdirSync(path.join(root, 'proposals/only-r0/r0'), { recursive: true });
    const { code, lines } = check(root, 'proposals/only-r0');
    expect(code).toBe(1);
    expect(lines[0]).toContain('only-r0: [record] not a page folder');
    expect(lines.some((l) => l.startsWith('state: '))).toBe(false);
  });
});

describe('the look file holds only what references/look.md defines', () => {
  const docs = ['SKILL.md', 'README.md', 'references/propose.md', 'references/drawing-kit.md', 'references/page-parts.md', 'references/record.md', 'references/revise.md', 'templates/CHOICE.md'];
  const revisions = ['account-settings/r1', 'docs-redesign/r1', 'invite-teammate/r1', 'team-tasks/r1', 'team-tasks/r2'];
  const keys = ['look', 'lookFrom', 'colorScheme', 'frameFallback', 'variants', 'brandDefs', 'brandMark', 'appLookCss', 'brandHtml'];

  it('look.md names every key the worked examples carry, and the examples carry no other', () => {
    const look = readText(path.join(skill, 'references/look.md'));
    for (const key of keys) expect(look, key).toContain(`\`${key}\``);
    for (const name of revisions) {
      const extra = Object.keys(JSON.parse(readText(path.join(skill, 'assets/proposals', name, 'look.json')))).filter((k) => !keys.includes(k));
      expect(extra, name).toEqual([]);
    }
  });

  it('no document gives the look file screens, addresses, design files or a printed Brand line', () => {
    const promises = ['screenLooks', 'the look file lists', 'the addresses the look file listed', "the look file's links", 'the values the look file keeps for that screen', "the look file's values for that screen", 'prints it on the Brand line', 'full output in look.json', 'Survey, a one-line summary of `look.json`', '; from the look file>'];
    const texts = [...docs.map((d) => [d, readText(path.join(skill, d))]),
      ...revisions.map((n) => [n, readText(path.join(skill, 'assets/proposals', n, 'CHOICE.md'))]),
      ['CHOICE.selected.md', readText(path.join(example, 'CHOICE.selected.md'))]];
    for (const [name, text] of texts) for (const p of promises) expect(text, `${name}: ${p}`).not.toContain(p);
  });
});

describe("a framework's files are named only where the project has them", () => {
  it('every sentence of the skill that names DESIGN-PATTERNS.md or extension.json makes it conditional on the project having one', () => {
    const files = ['SKILL.md', 'README.md', 'references/look.md', 'references/propose.md', 'references/drawing-kit.md', 'references/page-parts.md', 'references/record.md', 'references/revise.md', 'templates/CHOICE.md'];
    for (const file of files) {
      const sentences = readText(path.join(skill, file)).split(/(?<=[.:])\s+(?=[A-Z`])|\n/);
      for (const s of sentences.filter((x) => /DESIGN-PATTERNS\.md|extension\.json/.test(x))) expect(s, file).toMatch(/when the project has (one|`extension\.json` files)/i);
    }
  });
});

describe('a first run, before the record folder is made', () => {
  const fresh = () => { const root = mkdtempSync(path.join(tmpRoot, 'design-choice-first-')); made.push(root); return root; };

  it('a page folder in the default record folder, proposals/, not made yet, has no record: state no-record, exit 0', () => {
    const root = fresh();
    expect(check(root, 'proposals/team-tasks')).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
    expect(existsSync(path.join(root, 'proposals'))).toBe(false);
    mkdirSync(path.join(root, 'proposals'));
    expect(check(root, 'proposals/team-tasks')).toEqual({ code: 0, lines: ['state: no-record', 'clean: 0 findings'] });
  });

  it('a missing path anywhere else stays an input error', () => {
    const root = fresh();
    expect(check(root, 'docs/proposals/team-tasks')).toEqual({ code: 2, lines: ['no such file or folder: docs/proposals/team-tasks'] });
    expect(check(root, 'records/team-tasks')).toEqual({ code: 2, lines: ['no such file or folder: records/team-tasks'] });
    expect(check(root, 'proposals/team-tasks/r1')).toEqual({ code: 2, lines: ['no such file or folder: proposals/team-tasks/r1'] });
    mkdirSync(path.join(root, 'docs'));
    expect(check(root, 'docs/proposals/team-tasks')).toEqual({ code: 2, lines: ['no such file or folder: docs/proposals/team-tasks'] });
    mkdirSync(path.join(root, 'proposals', 'foo'), { recursive: true });
    expect(check(root, 'proposals/foo/proposals/bar')).toEqual({ code: 2, lines: ['no such file or folder: proposals/foo/proposals/bar'] });
    rmSync(path.join(root, 'proposals'), { recursive: true });
    writeFileSync(path.join(root, 'proposals'), '');
    expect(check(root, 'proposals/team-tasks').code).not.toBe(0);
  });

  it('record.md, row 1 and "Entering again", say the same', () => {
    const doc = readText(path.join(skill, 'references/record.md'));
    expect(doc).toContain('| 1 | `no-record` | no page folder (also when the default record folder, `proposals/`, is not made yet),');
    expect(doc).toContain('when the folder is named as the page id and the record folder exists, or is the default `proposals/` at the project root, not made yet (a first run)');
  });
});

describe('references/look.md counts the keys the check reads', () => {
  it('colorScheme and frameFallback, which the check reads too, are counted with the four the page is drawn from', () => {
    const look = readText(path.join(skill, 'references/look.md'));
    const check = readText(path.join(skill, 'scripts/check-proposal.mjs'));
    for (const key of ['colorScheme', 'frameFallback']) expect(check).toContain(`survey.${key}`);
    const line = look.split('\n').find((l) => l.includes('keys the check reads'));
    expect(line).toMatch(/^Six keys the check reads/);
    for (const key of ['colorScheme', 'frameFallback']) expect(line).toContain(`\`${key}\``);
    expect(readText(path.join(skill, 'SKILL.md'))).toContain('the six keys the check reads');
  });
});

describe('references/record.md, row 8: a filled Chosen that names no option', () => {
  it('is refused on every publication, and the row ends it as damage to report', () => {
    const root = project();
    const selected = readText(path.join(example, 'CHOICE.selected.md'));
    writeFileSync(path.join(root, page, 'r2/CHOICE.md'), selected.replace(/^- Chosen: .*$/m, '- Chosen: d'));
    expect(check(root, page)).toEqual({ code: 1, lines: ['r2/CHOICE.md: [choice] Chosen "d" is not one of design', 'state: record-findings', '1 finding(s)'] });
    writeFileSync(path.join(root, page, 'r2/.CHOICE.md.tmp'), selected);
    const { code, lines } = check(root, `${page}/r2/.CHOICE.md.tmp`);
    expect(code).toBe(1);
    expect(lines[0]).toContain('Chosen is "d" there and would change: a filled decision field never changes');
    const row = readText(path.join(skill, 'references/record.md')).split('\n').find((l) => l.startsWith('| 8 | `record-findings` | the check finds'));
    expect(row).toContain('a value only the person can give (Person\'s words, Chosen) is asked again when it is empty');
    expect(row).toContain('a filled one that is invalid (`Chosen: d` where the page has no option d) is never published over, since a filled decision field never changes ("Publishing"): it ends as damage to report');
  });
});

describe('README.md counts the worked examples', () => {
  it('names as many examples and revisions as assets/proposals holds', () => {
    const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    const root = path.join(skill, 'assets/proposals');
    const examples = readdirSync(root);
    const revisions = examples.flatMap((e) => readdirSync(path.join(root, e)).filter((n) => /^r\d+$/.test(n)));
    const line = readText(path.join(skill, 'README.md')).split('\n').find((l) => l.startsWith('- `assets/`'));
    expect(line).toContain(`${words[examples.length]} worked examples in ${words[revisions.length]} revisions`);
  });
});
