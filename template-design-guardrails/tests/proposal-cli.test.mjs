/**
 * The command lines of the frontx-design-proposal skill's scripts, run as they are run from a shell: each script
 * is started as a child process (process.execPath and the script's path, the working folder a project made for the
 * test), never called in-process, so a fault that only shows when the file is the entry point (an import cycle while
 * the module is still being evaluated, a CLI guard) fails here.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { writeTopApp } from './proposal-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');

const TARGET_ONLY = '--out writes only a file named survey.json in a revision folder (r1, r2, ...) of a page folder that sits directly in .frontx/proposals';

const temps = [];
const tempDir = () => {
  // The real path: --out and the check refuse a path through a link, and on macOS the temp folder lies under one (/var).
  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), 'fx-proposal-cli-'));
  temps.push(dir);
  return dir;
};
afterAll(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
/** Whether the temp folder's volume folds case: a folder made as Case is then also reached as case. */
const foldsCase = (() => {
  const dir = tempDir();
  mkdirSync(path.join(dir, 'Case'));
  return existsSync(path.join(dir, 'case'));
})();
const OFFERED = '# Offered\n\n- Date: 2026-12-08\n- Offer: "Want to see the Notes page drawn before it is built?"\n- Request: "Add a Notes page."\n';

/** Runs `node <script> ...args` in `cwd`, as the shell would: the status, the first line of stdout and of stderr. */
const run = (script, args, cwd) => {
  const r = spawnSync(process.execPath, [path.join(skill, 'scripts', script), ...args], { cwd, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PWD: cwd } });
  return { status: r.status, signal: r.signal, out: r.stdout.split('\n')[0], err: r.stderr.split('\n')[0], stdout: r.stdout, stderr: r.stderr };
};

describe('survey-app.mjs --out from the command line', () => {
  it('writes r1/survey.json into a page folder with no record and exits 0 or 1', () => {
    const root = writeTopApp(tempDir());
    mkdirSync(path.join(root, '.frontx/proposals/p/r1'), { recursive: true });
    const r = run('survey-app.mjs', ['--out', '.frontx/proposals/p/r1/survey.json'], root);
    expect(r.signal).toBe(null);
    expect(r.stderr).toBe('');
    expect([0, 1]).toContain(r.status);
    expect(r.out).toMatch(/^App: /);
    expect(r.stdout).toContain('Saved the JSON to .frontx/proposals/p/r1/survey.json');
    expect(JSON.parse(readFileSync(path.join(root, '.frontx/proposals/p/r1/survey.json'), 'utf8')).project).toBe('.');
  });

  it('refuses a written revision, exits 2 and leaves its survey.json as it was', () => {
    const root = writeTopApp(tempDir());
    const page = path.join(root, '.frontx/proposals/team-tasks');
    cpSync(path.join(skill, 'assets/proposals/team-tasks'), page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    const kept = readFileSync(path.join(page, 'r2/survey.json'));
    const r = run('survey-app.mjs', ['--out', '.frontx/proposals/team-tasks/r2/survey.json'], root);
    expect([r.status, r.out]).toEqual([2, '']);
    expect(r.err).toBe('cannot write .frontx/proposals/team-tasks/r2/survey.json: the page folder\'s entry state is awaiting; --out writes survey.json only into a page folder with no revision yet or into its unfinished highest revision');
    expect(readFileSync(path.join(page, 'r2/survey.json')).equals(kept)).toBe(true);
    expect(existsSync(path.join(page, 'r3'))).toBe(false);
  });

  it('refuses a mark as the target, exits 2 and leaves the mark as it was', () => {
    const root = writeTopApp(tempDir());
    const mark = path.join(root, '.frontx/proposals/p/declined.md');
    mkdirSync(path.dirname(mark), { recursive: true });
    writeFileSync(mark, 'kept\n');
    const r = run('survey-app.mjs', ['--out', '.frontx/proposals/p/declined.md'], root);
    expect([r.status, r.out]).toEqual([2, '']);
    expect(r.err).toBe(`cannot write .frontx/proposals/p/declined.md: its file name is declined.md, not survey.json; ${TARGET_ONLY}`);
    expect(readFileSync(mark, 'utf8')).toBe('kept\n');
  });

  // The working folder may lie under a link (its parents are exempt from the link rule), so the target rule reads the
  // real path: a link spelled .frontx/proposals that leads to another folder is no proposals folder.
  it.skipIf(process.platform === 'win32')('reads the target rule on the real path when the working folder lies under a link', () => {
    const root = writeTopApp(tempDir());
    mkdirSync(path.join(root, 'other/p/r1'), { recursive: true });
    mkdirSync(path.join(root, 'fake/.frontx'), { recursive: true });
    symlinkSync(path.join(root, 'other'), path.join(root, 'fake/.frontx/proposals'));
    const spelled = path.join(root, 'fake/.frontx/proposals/p/r1');
    const r = run('survey-app.mjs', ['--project', root, '--out', path.join(spelled, 'survey.json')], spelled);
    expect([r.status, r.out]).toEqual([2, '']);
    expect(r.err).toBe(`cannot write ${path.join(spelled, 'survey.json')}: its page folder p is not in .frontx/proposals; ${TARGET_ONLY}`);
    expect(readdirSync(path.join(root, 'other/p/r1'))).toEqual([]);
  });

  // A volume that folds case (the default on macOS and Windows) lets another spelling reach an existing folder: the
  // target rule reads the folder's name as it is on disk. On a case-sensitive volume the other spelling is another
  // folder, so the case does not arise there and the test is skipped.
  it.skipIf(!foldsCase)('reads an existing folder by its name on disk: Upper reached as upper is no page id, and nothing is written', () => {
    const root = writeTopApp(tempDir());
    const page = path.join(root, '.frontx/proposals/Upper');
    mkdirSync(page, { recursive: true });
    const r = run('survey-app.mjs', ['--out', '.frontx/proposals/upper/r1/survey.json'], root);
    expect([r.status, r.out]).toEqual([2, '']);
    expect(r.err).toBe(`cannot write .frontx/proposals/upper/r1/survey.json: its page folder Upper is no page id (lower-case letters, digits and single hyphens, never a revision name); ${TARGET_ONLY}`);
    expect(readdirSync(path.join(root, '.frontx/proposals'))).toEqual(['Upper']);
    expect(readdirSync(page)).toEqual([]);
  });

  // --out writes only into the .frontx/proposals folder of the project it surveys (--project), compared on real paths.
  const OUT_FILE = '.frontx/proposals/p/r1/survey.json';
  const tree = (dir) => readdirSync(dir, { recursive: true }).sort();
  const elsewhere = (file, at, own) => `cannot write ${file}: its page folder lies in ${at}, not in ${own}, the .frontx/proposals folder of the project surveyed (--project); --out writes only into the project it surveys`;

  it('refuses another project\'s proposals folder, exits 2 and writes nothing there', () => {
    const [mine, other] = [writeTopApp(tempDir()), writeTopApp(tempDir())];
    mkdirSync(path.join(other, '.frontx/proposals/p/r1'), { recursive: true });
    const before = tree(other);
    const file = path.join(other, OUT_FILE);
    const r = run('survey-app.mjs', ['--project', '.', '--out', file], mine);
    expect([r.status, r.out]).toEqual([2, '']);
    expect(r.err).toBe(elsewhere(file, path.join(other, '.frontx/proposals'), path.join(mine, '.frontx/proposals')));
    expect(tree(other)).toEqual(before);
    expect(existsSync(path.join(mine, '.frontx'))).toBe(false);
  });

  it('writes into the project named by --project, not the working folder\'s, and refuses the working folder\'s', () => {
    const [named, cwd] = [writeTopApp(tempDir()), writeTopApp(tempDir())];
    const file = path.join(named, OUT_FILE);
    let r = run('survey-app.mjs', ['--project', named, '--out', file], cwd);
    expect([0, 1]).toContain(r.status);
    expect(r.stderr).toBe('');
    expect(JSON.parse(readFileSync(file, 'utf8')).project).toBe('.');
    r = run('survey-app.mjs', ['--project', named, '--out', OUT_FILE], cwd);
    expect([r.status, r.out]).toEqual([2, '']);
    expect(r.err).toBe(elsewhere(OUT_FILE, path.join(cwd, '.frontx/proposals'), path.join(named, '.frontx/proposals')));
    expect(existsSync(path.join(cwd, '.frontx'))).toBe(false);
  });

  // The link rule exempts only the working folder and its parents: a shell working in the link's folder reaches the
  // project through it, and the real paths decide that it is the project surveyed.
  it.skipIf(process.platform === 'win32')('takes the project reached through a symbolic link under another name as the same project', () => {
    const [root, other] = [writeTopApp(tempDir()), writeTopApp(tempDir())];
    const alias = path.join(tempDir(), 'alias');
    symlinkSync(root, alias);
    let r = run('survey-app.mjs', ['--project', alias, '--out', path.join(alias, OUT_FILE)], alias);
    expect([0, 1]).toContain(r.status);
    expect(r.stderr).toBe('');
    expect(JSON.parse(readFileSync(path.join(root, OUT_FILE), 'utf8')).project).toBe('.');
    r = run('survey-app.mjs', ['--project', alias, '--out', path.join(other, OUT_FILE)], alias);
    expect([r.status, r.err]).toEqual([2, elsewhere(path.join(other, OUT_FILE), path.join(other, '.frontx/proposals'), path.join(root, '.frontx/proposals'))]);
    expect(existsSync(path.join(other, '.frontx'))).toBe(false);
  });

  // A symbolic link in the project at .frontx or .frontx/proposals would lead the project's own proposals folder into
  // another project: --out refuses it, also when typed with that project's real path.
  it.skipIf(process.platform === 'win32')('refuses a project whose .frontx or .frontx/proposals is a symbolic link, exits 2 and leaves the other project as it was', () => {
    for (const [level, to] of [['.frontx', '../B/.frontx'], ['.frontx/proposals', '../../B/.frontx/proposals']]) {
      const dir = tempDir();
      const [mine, other] = [writeTopApp(path.join(dir, 'A')), writeTopApp(path.join(dir, 'B'))];
      mkdirSync(path.join(other, '.frontx/proposals/p/r1'), { recursive: true });
      mkdirSync(path.dirname(path.join(mine, level)), { recursive: true });
      symlinkSync(to, path.join(mine, level));
      const before = tree(other);
      const file = path.join(other, OUT_FILE);
      const r = run('survey-app.mjs', ['--project', '.', '--out', file], mine);
      expect([r.status, r.out, r.err], level).toEqual([2, '', `cannot write ${file}: the project's ${level} is a symbolic link, which --out does not follow; --out writes only into the project it surveys`]);
      expect(tree(other), level).toEqual(before);
    }
  });
});

describe('check-proposal.mjs publish check from the command line', () => {
  // As above: the case arises only on a volume that folds case.
  it.skipIf(!foldsCase)('reads the destination by its name on disk: a mark checked in Upper as upper is refused, no page folder', () => {
    const root = writeTopApp(tempDir());
    const page = path.join(root, '.frontx/proposals/Upper');
    mkdirSync(page, { recursive: true });
    writeFileSync(path.join(page, '.offered.md.tmp'), OFFERED);
    const r = run('check-proposal.mjs', ['.frontx/proposals/upper/.offered.md.tmp'], root);
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'offered.md: [record] Upper: no page folder; a mark is published only into its page folder, whose name is a page id (lower-case letters, digits and single hyphens)\n1 finding(s)\n', '']);
    expect(readdirSync(page)).toEqual(['.offered.md.tmp']);
  });
});

// As above, each existing folder on the way is read by its name on disk, whatever spelling reached it, so the check
// gives the answer the folder's own name gives; the cases arise only on a volume that folds case.
describe.skipIf(!foldsCase)('check-proposal.mjs reads the folders on the path by their names on disk', () => {
  const example = (root, as) => {
    const page = path.join(root, '.frontx/proposals', as);
    cpSync(path.join(skill, 'assets/proposals/team-tasks'), page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    return page;
  };

  it('a page folder Upper reached as upper is no page folder', () => {
    const root = writeTopApp(tempDir());
    mkdirSync(path.join(root, '.frontx/proposals/Upper'), { recursive: true });
    const r = run('check-proposal.mjs', ['.frontx/proposals/upper'], root);
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'Upper: [record] not a page folder: its name is no page id (lower-case letters, digits and single hyphens); give the check a page folder (.frontx/proposals/<page-id>), a revision folder or a page\n1 finding(s)\n', '']);
  });

  it('a revision folder in Team-Tasks reached as team-tasks/r2 names the page id Team-Tasks', () => {
    const root = writeTopApp(tempDir());
    example(root, 'Team-Tasks');
    const r = run('check-proposal.mjs', ['.frontx/proposals/team-tasks/r2'], root);
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'Team-Tasks: [record] the page id is lower-case letters, digits and single hyphens, and never a revision name (r1, r2, ...)\nCHOICE.md: [choice] Page id "team-tasks" is not the folder\'s "Team-Tasks"\n2 finding(s)\n', '']);
  });

  it('a revision folder R2 reached as r2 is no revision folder', () => {
    const root = writeTopApp(tempDir());
    renameSync(path.join(example(root, 'team-tasks'), 'r2'), path.join(root, '.frontx/proposals/team-tasks/R2'));
    const r = run('check-proposal.mjs', ['.frontx/proposals/team-tasks/r2'], root);
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'R2: [record] a revision folder is r1, r2, and so on\nCHOICE.md: [choice] Revision "r2" is not the folder\'s "R2"\n2 finding(s)\n', '']);
  });

  it('a page id not made yet under .Frontx/proposals, reached as .frontx/proposals, is no page folder there', () => {
    const root = writeTopApp(tempDir());
    mkdirSync(path.join(root, '.Frontx/proposals'), { recursive: true });
    const r = run('check-proposal.mjs', ['.frontx/proposals/notes'], root);
    expect([r.status, r.stdout, r.err]).toEqual([2, '', 'no such file or folder: .frontx/proposals/notes']);
  });
});

// Every documented command line of the skill, read from the document that gives it, so a change to the script or to the
// document that breaks the command fails here: the line is run by /bin/sh in a project that holds the skill where the
// references put it, with S set by the document's own "S=" line (references/propose.md's where a document sets none),
// and only its placeholders filled in (<page-id>, <revision>, r<n+1>). `node` is the node running the tests.
const SKILL_IN_PROJECT = '.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal';
const docText = (doc) => readFileSync(path.join(skill, doc), 'utf8').split('\n');
/** The one line of `doc` that holds `needle`, as written. */
const documented = (doc, needle) => {
  const hits = docText(doc).filter((l) => l.includes(needle));
  expect(hits, `${doc}: one line holds ${needle}`).toHaveLength(1);
  return hits[0];
};
/** The command written in backticks inside a prose line of `doc` that holds `needle`. */
const inline = (doc, needle) => documented(doc, needle).match(/`(node "\$S\/scripts\/[^`]+)`/)[1];
const setS = (doc) => docText(doc).find((l) => l.startsWith('S=')) ?? documented('references/propose.md', 'S=.frontx/');
const fill = (command, { page = 'tasks', revision = 'r1', next = 'r2' } = {}) => command.replaceAll('<page-id>', page).replaceAll('<revision>', revision).replaceAll('r<n+1>', next);
/** A project for the documented commands: the top header app, with the skill copied in where the references put it. */
const project = () => {
  const root = writeTopApp(tempDir());
  cpSync(skill, path.join(root, SKILL_IN_PROJECT), { recursive: true });
  return root;
};
const sh = (root, doc, command) => {
  const r = spawnSync('/bin/sh', ['-c', `${setS(doc)}\n${command}`], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PWD: root, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}` } });
  expect(r.signal, command).toBe(null);
  return { status: r.status, first: r.stdout.split('\n')[0], last: r.stdout.trimEnd().split('\n').at(-1), stdout: r.stdout, stderr: r.stderr };
};
const copyExample = (root, name) => {
  const page = path.join(root, '.frontx/proposals', name);
  cpSync(path.join(skill, 'assets/proposals', name), page, { recursive: true });
  rmSync(path.join(page, 'CHOICE.selected.md'), { force: true });
  return page;
};

describe.skipIf(process.platform === 'win32')('the documented command lines, run as the documents write them', () => {
  it('references/propose.md: the page folder check, the survey with --out, --json, --frame-look and the page and revision checks', () => {
    const root = project();
    const doc = 'references/propose.md';
    expect(setS(doc)).toBe(`S=${SKILL_IN_PROJECT}`);
    let r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>"')));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'state: no-record', 'clean: 0 findings', '']);
    const surveyLine = documented(doc, 'node "$S/scripts/survey-app.mjs" --project . --out');
    r = sh(root, doc, fill(surveyLine));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'App: Example App, navigation: top header (src-app/app/layout/Layout.tsx)', 'Saved the JSON to .frontx/proposals/tasks/r1/survey.json', '']);
    expect(JSON.parse(readFileSync(path.join(root, '.frontx/proposals/tasks/r1/survey.json'), 'utf8')).project).toBe('.');
    // "--json prints only the JSON instead": the same line with --json in place of --out and its file.
    expect(documented(doc, '`--json` prints only the JSON instead')).toBeTruthy();
    r = sh(root, doc, surveyLine.replace(/--out "[^"]+"/, '--json'));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, '{', '}', '']);
    expect(JSON.parse(r.stdout).project).toBe('.');
    r = sh(root, doc, fill(inline(doc, 'node "$S/scripts/check-proposal.mjs" --frame-look')));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, ':root {', '}', '']);
    const page = copyExample(root, 'team-tasks');
    r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/r1/proposal.html"'), { page: 'team-tasks' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/r1"'), { page: 'team-tasks' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    expect(existsSync(path.join(page, 'r1/CHOICE.md'))).toBe(true);
  });

  it('references/drawing-kit.md: --frame-look on a revision folder', () => {
    const root = project();
    const doc = 'references/drawing-kit.md';
    copyExample(root, 'team-tasks');
    const r = sh(root, doc, fill(inline(doc, 'node "$S/scripts/check-proposal.mjs" --frame-look'), { page: 'team-tasks', revision: 'r2' }));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, ':root {', '}', '']);
  });

  it('references/record.md: the page folder check, the checks of a record and of a mark before they are published, and the revision check', () => {
    const root = project();
    const doc = 'references/record.md';
    copyExample(root, 'team-tasks');
    let r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>"'), { page: 'team-tasks' }));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'state: awaiting', 'clean: 0 findings', '']);
    // A revision whose record is not published yet: its CHOICE.md stands as .CHOICE.md.tmp.
    const page = copyExample(root, 'account-settings');
    writeFileSync(path.join(page, 'r1/.CHOICE.md.tmp'), readFileSync(path.join(page, 'r1/CHOICE.md')));
    rmSync(path.join(page, 'r1/CHOICE.md'));
    r = sh(root, doc, fill(documented(doc, '/.CHOICE.md.tmp"'), { page: 'account-settings' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    writeFileSync(path.join(page, 'r1/CHOICE.md'), readFileSync(path.join(page, 'r1/.CHOICE.md.tmp')));
    rmSync(path.join(page, 'r1/.CHOICE.md.tmp'));
    r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/<revision>"'), { page: 'account-settings' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    // A decline after an offer, before any revision.
    const notes = path.join(root, '.frontx/proposals/notes');
    mkdirSync(notes);
    writeFileSync(path.join(notes, 'offered.md'), '# Offered\n\n- Date: 2026-12-08\n- Offer: "Want to see the Notes page drawn before it is built?"\n- Request: "Add a Notes page."\n');
    writeFileSync(path.join(notes, '.declined.md.tmp'), '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n');
    r = sh(root, doc, fill(documented(doc, '/.declined.md.tmp"'), { page: 'notes' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('references/record.md: "Data fields" is "none" once selected, but the page has a Data section', () => {
    const root = project();
    const doc = 'references/record.md';
    // The selected record as the choice published it: Data fields names every field the page's Data section lists.
    const selected = readFileSync(path.join(skill, 'assets/proposals/team-tasks/CHOICE.selected.md'), 'utf8');
    const page = copyExample(root, 'team-tasks');
    writeFileSync(path.join(page, 'r2/CHOICE.md'), selected);
    const check = () => sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>"'), { page: 'team-tasks' }));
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
    expect(setS(doc)).toBe(`S=${SKILL_IN_PROJECT}`);
    copyExample(root, 'team-tasks');
    const r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>/r<n+1>"'), { page: 'team-tasks', next: 'r2' }));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('references/build.md: the page folder check that finds the record', () => {
    const root = project();
    const doc = 'references/build.md';
    expect(setS(doc)).toBe(`S=${SKILL_IN_PROJECT}`);
    copyExample(root, 'team-tasks');
    const r = sh(root, doc, fill(documented(doc, 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/<page-id>"'), { page: 'team-tasks' }));
    expect([r.status, r.first, r.last, r.stderr]).toEqual([0, 'state: awaiting', 'clean: 0 findings', '']);
  });

  it('templates/CHOICE.md and every worked record: the checks of the record before and after the rename', () => {
    const root = project();
    const doc = 'templates/CHOICE.md';
    const sentence = documented(doc, 'Check it with `node "$S/scripts/check-proposal.mjs"').match(/Check it with .*? its `S=` line\./)[0];
    const records = ['team-tasks/CHOICE.selected.md', ...readdirSync(path.join(skill, 'assets/proposals')).flatMap((p) => readdirSync(path.join(skill, 'assets/proposals', p)).filter((n) => /^r\d+$/.test(n)).map((n) => `${p}/${n}/CHOICE.md`))];
    for (const rec of records) expect(readFileSync(path.join(skill, 'assets/proposals', rec), 'utf8'), rec).toContain(sentence);
    const [before, after] = [...sentence.matchAll(/`(node "\$S\/scripts\/check-proposal\.mjs" [^`]+)`/g)].map((m) => m[1]);
    expect([before, after]).toEqual(['node "$S/scripts/check-proposal.mjs" <revision-dir>/.CHOICE.md.tmp', 'node "$S/scripts/check-proposal.mjs" <revision-dir>']);
    const page = copyExample(root, 'invite-teammate');
    const record = readFileSync(path.join(page, 'r1/CHOICE.md'));
    rmSync(path.join(page, 'r1/CHOICE.md'));
    writeFileSync(path.join(page, 'r1/.CHOICE.md.tmp'), record);
    const dir = '".frontx/proposals/invite-teammate/r1"';
    let r = sh(root, doc, before.replace('<revision-dir>', dir));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
    expect(existsSync(path.join(page, 'r1/CHOICE.md'))).toBe(false);
    writeFileSync(path.join(page, 'r1/CHOICE.md'), record);
    rmSync(path.join(page, 'r1/.CHOICE.md.tmp'));
    r = sh(root, doc, after.replace('<revision-dir>', dir));
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });

  it('SKILL.md: --help of both scripts prints the usage', () => {
    const root = project();
    expect(documented('SKILL.md', '`scripts/survey-app.mjs` -')).toContain('`--help` prints the flags');
    let r = sh(root, 'SKILL.md', 'node "$S/scripts/survey-app.mjs" --help');
    expect([r.status, r.first, r.stderr]).toEqual([0, 'usage: node survey-app.mjs [--project <root>] [--json] [--out <file>] [--request <text>]', '']);
    expect(readFileSync(path.join(skill, 'scripts/check-proposal.mjs'), 'utf8')).toContain('  --help            Print this message');
    r = sh(root, 'SKILL.md', 'node "$S/scripts/check-proposal.mjs" --help');
    expect([r.status, r.first, r.stderr]).toEqual([0, 'usage: node check-proposal.mjs <proposal.html | revision-dir | page-dir | record file>', '']);
  });

  // The one mode only the usage text names: a published mark, checked on its own.
  it('check-proposal.mjs usage: a published mark file', () => {
    const root = project();
    expect(readFileSync(path.join(skill, 'scripts/check-proposal.mjs'), 'utf8')).toContain('<page-dir>/offered.md, declined.md or skipped.md, or its .<name>.tmp: checks the mark');
    const notes = path.join(root, '.frontx/proposals/notes');
    mkdirSync(notes, { recursive: true });
    writeFileSync(path.join(notes, 'offered.md'), '# Offered\n\n- Date: 2026-12-08\n- Offer: "Want to see the Notes page drawn before it is built?"\n- Request: "Add a Notes page."\n');
    const r = sh(root, 'SKILL.md', 'node "$S/scripts/check-proposal.mjs" ".frontx/proposals/notes/offered.md"');
    expect([r.status, r.first, r.stderr]).toEqual([0, 'clean: 0 findings', '']);
  });
});

// For the name-case block below: the record folder, a project, and the check run as a child process.
const REC = '.frontx/proposals';
const caseProject = () => writeTopApp(tempDir());
const check = (root, arg) => run('check-proposal.mjs', [arg], root);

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
    expect(graph).toEqual({ 'check-proposal.mjs': ['link-guard.mjs', 'page-values.mjs'], 'link-guard.mjs': [], 'page-values.mjs': [], 'survey-app.mjs': ['check-proposal.mjs', 'link-guard.mjs', 'page-values.mjs'] });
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
