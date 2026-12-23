/**
 * Every documented command line of the design-choice-page skill, run as a shell runs it: the line is read from the
 * document that gives it at run time (exactly one line holds the needle, or the test fails), and /bin/sh runs it in a
 * project made for the test, after the document's own S= and R= lines with only their placeholders filled in: S is a
 * copy of the skill at a path with a space in it, R the record folder's default (proposals). A document that sets no
 * S or R uses references/propose.md's lines, as record.md and README.md say. `node` is the node running the tests.
 * The script is the entry point here, never called in-process, so a fault that only shows from the command line (an
 * import cycle while the module is still being evaluated, the entry guard) fails here.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../skills/design-choice-page');
const SKILL_IN_PROJECT = 'my skills/design-choice-page';
const RECORD = 'proposals';
const S_PLACEHOLDER = "<path to this skill's folder>";
const R_PLACEHOLDER = "<the project's record folder for proposals; its default is stated in references/record.md>";

const temps = [];
afterAll(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
/** A project that holds the skill at SKILL_IN_PROJECT; its real path, since the check refuses a path through a link. */
const project = () => {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'design-choice-page-cli-'));
  temps.push(root);
  cpSync(skill, path.join(root, SKILL_IN_PROJECT), { recursive: true });
  return root;
};

const docText = (doc) => readFileSync(path.join(skill, doc), 'utf8').split('\n');
/** The one line of `doc` that holds `needle`, as written. */
const documented = (doc, needle) => {
  const hits = docText(doc).filter((l) => l.includes(needle));
  expect(hits, `${doc}: one line holds ${needle}`).toHaveLength(1);
  return hits[0];
};
/** The command written in backticks inside a prose line of `doc` that holds `needle`. */
const inline = (doc, needle) => documented(doc, needle).match(/`(node "\$S\/scripts\/[^`]+)`/)[1];
/** The document's own S= and R= lines (propose.md's where it sets none), the placeholders filled in. */
const setSR = (doc, record = RECORD) => {
  const own = docText(doc).filter((l) => l.startsWith('S=') || l.startsWith('R='));
  const lines = own.length ? own : [documented('references/propose.md', `S=${S_PLACEHOLDER}`), documented('references/propose.md', `R=${R_PLACEHOLDER}`)];
  for (const l of lines) expect(l.includes(S_PLACEHOLDER) || l.includes(R_PLACEHOLDER), `${doc}: ${l}`).toBe(true);
  return lines.map((l) => l.replaceAll(S_PLACEHOLDER, `'${SKILL_IN_PROJECT}'`).replaceAll(R_PLACEHOLDER, /\s/.test(record) ? `'${record}'` : record)).join('\n');
};
const fill = (command, { page = 'tasks', revision = 'r1', next = 'r2' } = {}) => command.replaceAll('<page-id>', page).replaceAll('<revision>', revision).replaceAll('r<n+1>', next);
/** Runs the document's S and R lines (R set to `record`), then `command`, with /bin/sh in `root`. */
const sh = (root, doc, command, record = RECORD) => {
  const r = spawnSync('/bin/sh', ['-c', `${setSR(doc, record)}\n${command}`], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PWD: root, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}` } });
  expect(r.signal, command).toBe(null);
  return { status: r.status, first: r.stdout.split('\n')[0], last: r.stdout.trimEnd().split('\n').at(-1), stdout: r.stdout, stderr: r.stderr };
};
/** A worked example copied into the record folder, without the selected record kept beside it. */
const copyExample = (root, name, record = RECORD) => {
  const page = path.join(root, record, name);
  cpSync(path.join(skill, 'assets/proposals', name), page, { recursive: true });
  rmSync(path.join(page, 'CHOICE.selected.md'), { force: true });
  return page;
};
const DECLINED = '# Declined\n\n- Date: 2026-12-10\n- Person\'s words: "Forget it."\n';
/** Whether the temp folder's volume folds case: a folder made as Case is then also reached as case. */
const foldsCase = (() => {
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), 'design-choice-page-case-'));
  temps.push(dir);
  mkdirSync(path.join(dir, 'Case'));
  return existsSync(path.join(dir, 'case'));
})();

describe.skipIf(process.platform === 'win32')('the documented command lines, run as the documents write them', () => {
  it('references/propose.md: the record folder listing, the revision folder and the skeleton copy, the page and revision checks', () => {
    const root = project();
    const doc = 'references/propose.md';
    let r = sh(root, doc, documented(doc, 'ls "$R" 2>/dev/null'));
    // No record folder yet: ls fails (1 on macOS, 2 on Linux) and prints nothing.
    expect([r.status === 0, r.stdout, r.stderr]).toEqual([false, '', '']);
    expect(docText(doc).filter((l) => l === 'mkdir -p "$R/<page-id>/r1"')).toHaveLength(2);
    r = sh(root, doc, fill('mkdir -p "$R/<page-id>/r1"'));
    expect([r.status, r.stderr]).toEqual([0, '']);
    r = sh(root, doc, fill(documented(doc, 'cp "$S/templates/proposal.html"')));
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(readFileSync(path.join(root, RECORD, 'tasks/r1/proposal.html')).equals(readFileSync(path.join(skill, 'templates/proposal.html')))).toBe(true);
    copyExample(root, 'team-tasks');
    r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>/r1/proposal.html"'), { page: 'team-tasks' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>/r1"'), { page: 'team-tasks' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('--frame-look, as references/propose.md, references/look.md and the check\'s own finding write it, and its exit 2 without a look file', () => {
    const root = project();
    copyExample(root, 'team-tasks');
    const commands = [
      ['references/propose.md', fill(inline('references/propose.md', 'node "$S/scripts/check-proposal.mjs" --frame-look'), { page: 'team-tasks' })],
      ['references/look.md', fill(inline('references/look.md', 'node "$S/scripts/check-proposal.mjs" --frame-look'), { page: 'team-tasks', revision: 'r2' })],
      ['references/propose.md', fill(readFileSync(path.join(skill, 'scripts/check-proposal.mjs'), 'utf8').match(/with (node "\$S\/scripts\/check-proposal\.mjs" --frame-look "[^"]+")/)[1], { page: 'team-tasks', revision: 'r2' })],
    ];
    for (const [doc, command] of commands) {
      const r = sh(root, doc, command);
      expect([r.status, r.first, r.last, r.stderr], command).toEqual([0, ':root {', '}', '']);
    }
    mkdirSync(path.join(root, RECORD, 'tasks/r1'), { recursive: true });
    const r = sh(root, 'references/propose.md', fill(inline('references/propose.md', 'node "$S/scripts/check-proposal.mjs" --frame-look')));
    expect([r.status, r.stdout, r.stderr]).toEqual([2, '', '--frame-look: look.json is missing\n']);
  });

  it('references/record.md: the page folder check, with no record, before any revision and with one', () => {
    const root = project();
    const doc = 'references/record.md';
    const line = documented(doc, 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>"');
    mkdirSync(path.join(root, RECORD));
    let r = sh(root, doc, fill(line));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'state: no-record', 'clean: 0 findings', '']);
    mkdirSync(path.join(root, RECORD, 'tasks/r1'), { recursive: true });
    r = sh(root, doc, fill(line));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([1, 'r1: [record] no CHOICE.md: an unfinished revision, removed before the record is read again', '1 finding(s)', '']);
    copyExample(root, 'team-tasks');
    r = sh(root, doc, fill(line, { page: 'team-tasks' }));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'state: awaiting', 'clean: 0 findings', '']);
  });

  it('references/record.md: the check of CHOICE.md before it is renamed, the rename, and the revision check', () => {
    const root = project();
    const doc = 'references/record.md';
    const page = copyExample(root, 'account-settings');
    const record = readFileSync(path.join(page, 'r1/CHOICE.md'));
    rmSync(path.join(page, 'r1/CHOICE.md'));
    writeFileSync(path.join(page, 'r1/.CHOICE.md.tmp'), record);
    let r = sh(root, doc, fill(documented(doc, '/.CHOICE.md.tmp"'), { page: 'account-settings' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    // Invariant 1: a clean record file is renamed over its name with mv -f.
    expect(documented(doc, '1. Every change to a record file')).toContain('renamed over the file (`mv -f`)');
    r = sh(root, doc, fill('mv -f "$R/<page-id>/<revision>/.CHOICE.md.tmp" "$R/<page-id>/<revision>/CHOICE.md"', { page: 'account-settings' }));
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(readFileSync(path.join(page, 'r1/CHOICE.md')).equals(record)).toBe(true);
    r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"'), { page: 'account-settings' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('references/record.md: a refusal before any revision, made, checked, renamed and checked as published', () => {
    const root = project();
    const doc = 'references/record.md';
    const mkdir = documented(doc, '(`mkdir -p "$R/<page-id>"`)').match(/`(mkdir -p "\$R\/<page-id>")`/)[1];
    let r = sh(root, doc, fill(mkdir, { page: 'notes' }));
    expect([r.status, r.stderr]).toEqual([0, '']);
    writeFileSync(path.join(root, RECORD, 'notes/.declined.md.tmp'), DECLINED);
    r = sh(root, doc, fill(documented(doc, '/.declined.md.tmp"'), { page: 'notes' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    r = sh(root, doc, fill('mv -f "$R/<page-id>/.declined.md.tmp" "$R/<page-id>/declined.md"', { page: 'notes' }));
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(readdirSync(path.join(root, RECORD, 'notes'))).toEqual(['declined.md']);
    // The usage's record file mode: a published declined.md, checked on its own.
    expect(readFileSync(path.join(skill, 'scripts/check-proposal.mjs'), 'utf8')).toContain('<page-dir>/declined.md or <page-dir>/.declined.md.tmp: checks the refusal before any revision');
    r = sh(root, doc, fill('node "$S/scripts/check-proposal.mjs" "$R/<page-id>/declined.md"', { page: 'notes' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>"'), { page: 'notes' }));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'state: declined', 'clean: 0 findings', '']);
  });

  it('references/record.md: "Data fields" is "none" once selected, but the page has a Data section', () => {
    const root = project();
    const doc = 'references/record.md';
    // The selected record as the choice published it: Data fields names every field the page's Data section lists.
    const selected = readFileSync(path.join(skill, 'assets/proposals/team-tasks/CHOICE.selected.md'), 'utf8');
    const page = copyExample(root, 'team-tasks');
    writeFileSync(path.join(page, 'r2/CHOICE.md'), selected);
    const check = () => sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>"'), { page: 'team-tasks' }));
    // The shipped sample, its selected record published, stays clean.
    let r = check();
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'state: selected', 'clean: 0 findings', '']);
    // The page has the Data section (r2/proposal.html, section id="data"), so "none" says there is nothing to name
    // where the page names data, with or without a reason.
    const record = path.join(page, 'r2/CHOICE.md');
    const withDataFields = (value) => selected.replace(/^- Data fields: .*$/m, `- Data fields: ${value}`);
    writeFileSync(record, withDataFields('none'));
    r = check();
    expect([r.status, r.first, r.stderr]).toEqual([1, 'r2/CHOICE.md: [choice] "Data fields" is "none" once selected, but the page has a Data section; name every field it lists', '']);
    expect(r.last).toBe('1 finding(s)');
    writeFileSync(record, withDataFields('none: the screen reads data the app has today'));
    r = check();
    expect([r.status, r.first, r.stderr]).toEqual([1, 'r2/CHOICE.md: [choice] "Data fields" is "none" once selected, but the page has a Data section; name every field it lists', '']);
    // Without the page the record is checked alone, with no comparison to it: the field is not held against a
    // section the check cannot see.
    rmSync(path.join(page, 'r2/proposal.html'));
    r = check();
    expect([r.status, r.first, r.stderr]).toEqual([1, 'r2/proposal.html: [record] missing from a written revision; it is never drawn again', '']);
    expect(r.stdout).not.toContain('"Data fields" is "none"');
  });

  it('references/revise.md: the check of the next revision folder', () => {
    const root = project();
    const doc = 'references/revise.md';
    expect(setSR(doc)).toBe(`S='${SKILL_IN_PROJECT}'; R=${RECORD}`);
    copyExample(root, 'team-tasks');
    const r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>/r<n+1>"'), { page: 'team-tasks', next: 'r2' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('README.md: the check of a revision folder', () => {
    const root = project();
    const doc = 'README.md';
    expect(documented(doc, '`S` is the skill\'s folder, set by the `S=` line in `references/propose.md`')).toBeTruthy();
    copyExample(root, 'team-tasks');
    const r = sh(root, doc, documented(doc, 'node "$S/scripts/check-proposal.mjs" <revision folder>').replace('<revision folder>', `"${RECORD}/team-tasks/r2"`));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('templates/CHOICE.md and every worked record: the checks of the record before and after the rename', () => {
    const root = project();
    const doc = 'templates/CHOICE.md';
    const sentence = documented(doc, 'Check it with `node "$S/scripts/check-proposal.mjs"').match(/Check it with .*? name the record's page and revision\./)?.[0];
    expect(sentence, 'the check sentence of the record').toBeTruthy();
    const records = ['team-tasks/CHOICE.selected.md', ...readdirSync(path.join(skill, 'assets/proposals')).flatMap((p) => readdirSync(path.join(skill, 'assets/proposals', p)).filter((n) => /^r\d+$/.test(n)).map((n) => `${p}/${n}/CHOICE.md`))];
    for (const rec of records) expect(readFileSync(path.join(skill, 'assets/proposals', rec), 'utf8'), rec).toContain(sentence);
    const [before, after] = [...sentence.matchAll(/`(node "\$S\/scripts\/check-proposal\.mjs" [^`]+)`/g)].map((m) => m[1]);
    expect([before, after]).toEqual(['node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>/.CHOICE.md.tmp"', 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"']);
    // Each command runs exactly as the record writes it, its placeholders filled and no quotes added, in a record
    // folder whose name holds a space, as the skill's own folder does.
    const spaced = 'my proposals';
    const page = copyExample(root, 'invite-teammate', spaced);
    const record = readFileSync(path.join(page, 'r1/CHOICE.md'));
    rmSync(path.join(page, 'r1/CHOICE.md'));
    writeFileSync(path.join(page, 'r1/.CHOICE.md.tmp'), record);
    let r = sh(root, doc, fill(before, { page: 'invite-teammate' }), spaced);
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    expect(existsSync(path.join(page, 'r1/CHOICE.md'))).toBe(false);
    writeFileSync(path.join(page, 'r1/CHOICE.md'), record);
    rmSync(path.join(page, 'r1/.CHOICE.md.tmp'));
    r = sh(root, doc, fill(after, { page: 'invite-teammate' }), spaced);
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('SKILL.md and the usage: --help prints the usage, and a wrong argument exits 2', () => {
    const root = project();
    expect(documented('SKILL.md', '- `scripts/check-proposal.mjs` -')).toContain('exit 0 clean, 1 findings, 2 input error');
    expect(readFileSync(path.join(skill, 'scripts/check-proposal.mjs'), 'utf8')).toContain('  --help            Print this message');
    let r = sh(root, 'SKILL.md', 'node "$S/scripts/check-proposal.mjs" --help');
    expect([r.status, r.first, r.stderr]).toEqual([0, 'usage: node check-proposal.mjs <proposal.html | revision-dir | page-dir | record file>', '']);
    r = sh(root, 'SKILL.md', 'node "$S/scripts/check-proposal.mjs" --nothing');
    expect([r.status, r.stdout, r.stderr.split('\n')[0]]).toEqual([2, '', 'unknown argument: --nothing']);
  });

  // A volume that folds case (the default on macOS and Windows) lets another spelling reach an existing folder: the
  // publish check reads the destination by its name on disk. On a case-sensitive volume the other spelling is another
  // folder, so the case does not arise there and the test is skipped.
  it.skipIf(!foldsCase)('references/record.md: a refusal checked in Upper as upper is refused, no page folder', () => {
    const root = project();
    const page = path.join(root, RECORD, 'Upper');
    mkdirSync(page, { recursive: true });
    writeFileSync(path.join(page, '.declined.md.tmp'), DECLINED);
    const r = sh(root, 'references/record.md', fill(documented('references/record.md', '/.declined.md.tmp"'), { page: 'upper' }));
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'declined.md: [record] Upper: no page folder; a mark is published only into its page folder, whose name is a page id (lower-case letters, digits and single hyphens)\n1 finding(s)\n', '']);
    expect(readdirSync(page)).toEqual(['.declined.md.tmp']);
  });

  // As above, each existing folder on the way is read by its name on disk, so the check gives the answer the folder's
  // own name gives.
  it.skipIf(!foldsCase)('references/record.md: the page folder check of Upper reached as upper names no page folder', () => {
    const root = project();
    mkdirSync(path.join(root, RECORD, 'Upper'), { recursive: true });
    const r = sh(root, 'references/record.md', fill(documented('references/record.md', 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>"'), { page: 'upper' }));
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'Upper: [record] not a page folder: its name is no page id (lower-case letters, digits and single hyphens); give the check a page folder ($R/<page-id>), a revision folder or a page\n1 finding(s)\n', '']);
  });

  it.skipIf(!foldsCase)('references/record.md: the revision check in Team-Tasks reached as team-tasks names the page id Team-Tasks', () => {
    const root = project();
    copyExample(root, 'team-tasks');
    renameSync(path.join(root, RECORD, 'team-tasks'), path.join(root, RECORD, 'Team-Tasks'));
    const r = sh(root, 'references/record.md', fill(documented('references/record.md', 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"'), { page: 'team-tasks', revision: 'r2' }));
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'Team-Tasks: [record] the page id is lower-case letters, digits and single hyphens, and never a revision name (r1, r2, ...)\nCHOICE.md: [choice] Page id "team-tasks" is not the folder\'s "Team-Tasks"\n2 finding(s)\n', '']);
  });

  it.skipIf(!foldsCase)('references/record.md: the revision check of R2 reached as r2 names no revision folder', () => {
    const root = project();
    const page = copyExample(root, 'team-tasks');
    renameSync(path.join(page, 'r2'), path.join(page, 'R2'));
    const r = sh(root, 'references/record.md', fill(documented('references/record.md', 'node "$S/scripts/check-proposal.mjs" "$R/<page-id>/<revision>"'), { page: 'team-tasks', revision: 'r2' }));
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'R2: [record] a revision folder is r1, r2, and so on\nCHOICE.md: [choice] Revision "r2" is not the folder\'s "R2"\n2 finding(s)\n', '']);
  });

  // A page id not made yet is a page folder with no record only in a folder not named as a revision: R1 reached as r1
  // is such a folder by its name on disk.
  it.skipIf(!foldsCase)('a page id not made yet in a folder R1 reached as r1 is a page folder with no record', () => {
    const root = project();
    mkdirSync(path.join(root, 'R1'));
    const r = sh(root, 'SKILL.md', 'node "$S/scripts/check-proposal.mjs" r1/notes');
    expect([r.status, r.stdout, r.stderr]).toEqual([0, 'state: no-record\nclean: 0 findings\n', '']);
  });
});

// For the name-case block below: the record folder, a project, and the check run as a child process.
const REC = RECORD;
const caseProject = project;
const check = (root, arg) => {
  const r = spawnSync(process.execPath, [path.join(skill, 'scripts/check-proposal.mjs'), arg], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PWD: root } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

// Every mark and temporary file name in the wrong case (this block is the same text in both skills' command-line tests).
// On a volume that folds case another spelling reaches the same file, and the check takes the name by its name on disk:
// the answer for any spelling is the answer for the name on disk, so a mark or a temporary record file is read as one
// whatever its spelling, and a file whose name on disk is no such name is never read as one (`clean: false`: never
// clean; the tag is on mark and temporary file names only). A name not made yet has no name on disk: it keeps the
// spelling typed and is held to the exact names, so a temporary file or a page id not made yet, typed in another case,
// is no such file. The folder names on the path are held by the folder tests above. `only` names the one skill a row
// holds for. Each row lays out `disk` under the record folder: a mark (`mark`, the text of its record name), a record of
// a worked example's r1 moved to that name (`record`), or only the folder above it (`missing`, where `disk` is the name
// typed).
const NAME_CASE_ROWS = [
  { lay: 'mark', right: 'p/declined.md', disk: 'p/declined.md', typed: 'p/DECLINED.md' },
  { lay: 'mark', right: 'p/declined.md', disk: 'p/Declined.md', typed: 'p/declined.md', clean: false },
  { lay: 'mark', right: 'p/.declined.md.tmp', disk: 'p/.declined.md.tmp', typed: 'p/.Declined.md.tmp' },
  { lay: 'mark', right: 'p/.declined.md.tmp', disk: 'p/.DECLINED.md.tmp', typed: 'p/.declined.md.tmp', clean: false },
  { lay: 'missing', right: 'p/.declined.md.tmp', disk: 'p/.Declined.md.tmp', typed: 'p/.Declined.md.tmp' },
  { lay: 'mark', right: 'p/offered.md', disk: 'p/offered.md', typed: 'p/Offered.md', only: 'frontx-design-proposal' },
  { lay: 'mark', right: 'p/offered.md', disk: 'p/OFFERED.md', typed: 'p/offered.md', clean: false, only: 'frontx-design-proposal' },
  { lay: 'mark', right: 'p/.offered.md.tmp', disk: 'p/.offered.md.tmp', typed: 'p/.OFFERED.md.tmp', only: 'frontx-design-proposal' },
  { lay: 'mark', right: 'p/skipped.md', disk: 'p/skipped.md', typed: 'p/SKIPPED.md', only: 'frontx-design-proposal' },
  { lay: 'mark', right: 'p/skipped.md', disk: 'p/Skipped.md', typed: 'p/skipped.md', clean: false, only: 'frontx-design-proposal' },
  { lay: 'mark', right: 'p/.skipped.md.tmp', disk: 'p/.Skipped.md.tmp', typed: 'p/.skipped.md.tmp', clean: false, only: 'frontx-design-proposal' },
  { lay: 'record', right: 'invite-teammate/r1/.CHOICE.md.tmp', disk: 'invite-teammate/r1/.CHOICE.md.tmp', typed: 'invite-teammate/r1/.choice.md.tmp' },
  { lay: 'record', right: 'invite-teammate/r1/.CHOICE.md.tmp', disk: 'invite-teammate/r1/.choice.md.tmp', typed: 'invite-teammate/r1/.CHOICE.md.tmp', clean: false },
  { lay: 'missing', right: 'invite-teammate/r1/.CHOICE.md.tmp', disk: 'invite-teammate/r1/.Choice.md.tmp', typed: 'invite-teammate/r1/.Choice.md.tmp' },
  // Any other file given is named in the findings by its name on disk, whatever its spelling.
  { lay: 'record', right: 'invite-teammate/r1/CHOICE.md', disk: 'invite-teammate/r1/CHOICE.md', typed: 'invite-teammate/r1/choice.md' },
  { lay: 'missing', right: 'notes', disk: 'Notes', typed: 'Notes' },
];
const MARK_TEXT = {
  'declined.md': '# Declined\n\n- Date: 2026-12-10\n- Person\'s words: "Forget it."\n',
  'offered.md': '# Offered\n\n- Date: 2026-12-10\n- Offer: "Want to see the Notes page drawn before it is built?"\n- Request: "Add a Notes page."\n',
  'skipped.md': '# Skipped\n\n- Date: 2026-12-10\n- Request: "Rename the Docs button."\n- Reason: "the change is small"\n',
};
describe.skipIf(!foldsCase || process.platform === 'win32')('the check takes a mark or temporary file name by its name on disk, in any case', () => {
  const lay = (root, row) => {
    const at = (rel) => path.join(root, REC, rel);
    mkdirSync(path.dirname(at(row.disk)), { recursive: true });
    if (row.lay === 'mark') writeFileSync(at(row.disk), MARK_TEXT[path.basename(row.right).replace(/^\.(.*)\.tmp$/, '$1')]);
    if (row.lay === 'record') {
      cpSync(path.join(skill, 'assets/proposals/invite-teammate'), at('invite-teammate'), { recursive: true });
      rmSync(at('invite-teammate/CHOICE.selected.md'), { force: true });
      const text = readFileSync(at('invite-teammate/r1/CHOICE.md'));
      rmSync(at('invite-teammate/r1/CHOICE.md'));
      writeFileSync(at(row.disk), text);
    }
  };
  const answer = (r) => [r.status, r.stdout, r.stderr];

  it.each(NAME_CASE_ROWS.filter((row) => !row.only || row.only === path.basename(skill)))('$typed, with $disk on disk', (row) => {
    const root = caseProject();
    lay(root, row);
    const typed = check(root, `${REC}/${row.typed}`);
    if (row.lay === 'missing') {
      // The message quotes the argument, shortened in the middle when long.
      expect([typed.status, typed.stdout, typed.stderr.split('\n').length, typed.stderr.startsWith('no such file or folder: ')]).toEqual([2, '', 2, true]);
      return;
    }
    expect(answer(typed)).toEqual(answer(check(root, `${REC}/${row.disk}`)));
    if (row.clean === false) expect(typed.stdout).not.toContain('clean: 0 findings');
  });
});

// The skill's scripts import one another only without a cycle: a cycle can leave a binding uninitialised while the
// entry point is still being evaluated, which no in-process test sees. Every form that loads a module by a written
// specifier is an edge: a static import, a re-export (export ... from), a bare import, an indented one, a dynamic
// import(, require( and createRequire(...)(, the specifier quoted or a template literal. A specifier computed at run
// time is not read.
const EDGE = /(?:^[ \t]*(?:import|export)\b[^;'"`]*?\bfrom\s*|^[ \t]*import\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bcreateRequire\s*\([^)]*\)\s*\(\s*)['"`](\.{1,2}\/[^'"`]+)['"`]/gm;
describe('the import graph of the skill\'s scripts', () => {
  it('holds every edge, static, re-export, bare, dynamic and through createRequire, as the stated layout of the scripts, and has no cycle', () => {
    const dir = path.join(skill, 'scripts');
    const graph = Object.fromEntries(readdirSync(dir).filter((n) => n.endsWith('.mjs')).map((n) => {
      const text = readFileSync(path.join(dir, n), 'utf8');
      const to = [...new Set([...text.matchAll(EDGE)].map((m) => path.basename(m[1])))].sort();
      return [n, to];
    }));
    // The layout as an inventory, each file's edges sorted and once each: a new script or import is added here.
    expect(graph).toEqual({ 'check-proposal.mjs': ['link-guard.mjs', 'page-values.mjs'], 'link-guard.mjs': [], 'page-values.mjs': [] });
    const seen = new Set();
    const visit = (n, stack) => {
      expect(stack, `cycle through ${n}`).not.toContain(n);
      if (seen.has(n)) return;
      for (const m of graph[n]) visit(m, [...stack, n]);
      seen.add(n);
    };
    for (const n of Object.keys(graph)) visit(n, []);
  });
});
