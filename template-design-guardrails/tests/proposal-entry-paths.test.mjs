/**
 * Paths through the record of the frontx-design-proposal skill that span more than one entry, each run the way an agent
 * runs it: every command a child process (node on the skill's scripts, sh on the commands the references give), the
 * state read from the `state:` line the check prints.
 *
 * - `surveyed` (references/record.md, "Entering again", row 6): the survey written and the framing questions asked,
 *   kept for the next entry, in r1 and in a later revision.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../.frontx/ai/@gears-frontx/template-design-guardrails/skills/frontx-design-proposal');
const CHECK = path.join(skill, 'scripts/check-proposal.mjs');
const SURVEY = path.join(skill, 'scripts/survey-app.mjs');
const example = path.join(skill, 'assets/proposals/team-tasks');
const readText = (p) => readFileSync(p, 'utf8');
// The real temp folder: a path through a system link (macOS /var) is refused by the check.
const tmpRoot = realpathSync(os.tmpdir());
const made = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); }, 60_000);
const canLink = process.platform !== 'win32';

/** A project folder with a package.json and an empty .frontx/proposals. */
function project() {
  const root = mkdtempSync(path.join(tmpRoot, 'fx-paths-'));
  made.push(root);
  writeFileSync(path.join(root, 'package.json'), '{ "name": "paths" }\n');
  mkdirSync(path.join(root, '.frontx/proposals'), { recursive: true });
  return root;
}
const node = (root, script, args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
/** The check run from the project root: exit code and output lines. */
const check = (root, target) => {
  const r = node(root, CHECK, [target]);
  return { code: r.status, lines: `${r.stdout}${r.stderr}`.trimEnd().split('\n') };
};
const stateOf = (root, page) => {
  const { lines } = check(root, page);
  const line = lines.at(-2) ?? '';
  return line.startsWith('state: ') ? line.slice('state: '.length) : `no state line: ${lines.join(' | ')}`;
};

describe('surveyed: the framing questions asked after the survey, kept for the next entry', () => {
  const OFFERED = '# Offered\n\n- Date: 2026-12-08\n- Offer: "Want to see the Tasks page drawn before it is built?"\n- Request: "Add a Tasks page."\n';

  it('the offer accepted, the survey written, the questions asked: the next entry reads surveyed and keeps r1', () => {
    const root = project();
    const page = '.frontx/proposals/tasks';
    mkdirSync(path.join(root, page));
    writeFileSync(path.join(root, page, 'offered.md'), OFFERED);
    expect(stateOf(root, page)).toBe('offered');
    // The step taken: the survey of references/propose.md, step 1, with the request kept beside it.
    const survey = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`, '--request', 'Add a Tasks page.']);
    expect(survey.status, survey.stderr).not.toBe(2);
    expect(JSON.parse(readText(path.join(root, page, 'r1/survey.json'))).request).toBe('Add a Tasks page.');
    // The questions asked, the turn over. The next entry: the folder is kept, the marks beside it decide nothing.
    expect(check(root, page)).toEqual({ code: 1, lines: ['r1: [record] survey.json alone: the framing questions were asked; kept, the next entry continues at references/propose.md, step 2, the survey not run again', 'state: surveyed', '1 finding(s)'] });
    expect(readdirSync(path.join(root, page, 'r1'))).toEqual(['survey.json']);
    // The survey is not run again over it.
    const again = node(root, SURVEY, ['--project', '.', '--out', `${page}/r1/survey.json`]);
    expect(again.status).toBe(2);
    expect(again.stderr).toContain("the page folder's entry state is surveyed");
    expect(JSON.parse(readText(path.join(root, page, 'r1/survey.json'))).request).toBe('Add a Tasks page.');
  });

  it('a survey.json beside a page, a link or not a regular file is no surveyed folder: uncommitted, removed', () => {
    const root = project();
    const page = '.frontx/proposals/tasks';
    const r1 = path.join(root, page, 'r1');
    mkdirSync(r1, { recursive: true });
    cpSync(path.join(example, 'r1/survey.json'), path.join(r1, 'survey.json'));
    expect(stateOf(root, page)).toBe('surveyed');
    writeFileSync(path.join(r1, 'proposal.html'), readText(path.join(example, 'r1/proposal.html')));
    expect(stateOf(root, page)).toBe('uncommitted');
    rmSync(r1, { recursive: true });
    mkdirSync(path.join(r1, 'survey.json'), { recursive: true });
    expect(stateOf(root, page)).toBe('uncommitted');
    if (!canLink) return;
    rmSync(r1, { recursive: true });
    mkdirSync(r1);
    writeFileSync(path.join(root, 'elsewhere.json'), readText(path.join(example, 'r1/survey.json')));
    symlinkSync(path.join(root, 'elsewhere.json'), path.join(r1, 'survey.json'));
    expect(stateOf(root, page)).toBe('uncommitted');
  });

  it('a later revision: the survey run again into r<n+1> before the copy, kept there, and the copy of revise.md after it', () => {
    const root = project();
    const page = '.frontx/proposals/team-tasks';
    cpSync(example, path.join(root, page), { recursive: true });
    rmSync(path.join(root, page, 'CHOICE.selected.md'));
    // r2 selected, then a substantial new request: references/revise.md, step 2, the survey first.
    cpSync(path.join(example, 'CHOICE.selected.md'), path.join(root, page, 'r2/CHOICE.md'));
    expect(stateOf(root, page)).toBe('selected');
    mkdirSync(path.join(root, page, 'r3'));
    const survey = node(root, SURVEY, ['--project', '.', '--out', `${page}/r3/survey.json`, '--request', 'Show the list as cards.']);
    expect(survey.status, survey.stderr).not.toBe(2);
    expect(check(root, page)).toEqual({ code: 1, lines: ['r3: [record] survey.json alone: the framing questions were asked; kept, the next entry continues at references/revise.md, step 2, after the survey; Replaces names r2, the survey not run again', 'state: surveyed', '1 finding(s)'] });
    // The next entry: the copy of revise.md, step 2, keeps the survey written into r3.
    const step = readText(path.join(skill, 'references/revise.md')).split('\n## 2. ')[1].split('\n## ')[0];
    const block = /```bash\n([\s\S]*?)```/.exec(step)[1].replaceAll('r<n+1>', 'r3').replaceAll('r<n>', 'r2').replaceAll('<page-id>', 'team-tasks');
    execFileSync('sh', ['-c', block], { cwd: root, stdio: 'pipe' });
    expect(readdirSync(path.join(root, page, 'r3')).sort()).toEqual(['proposal.html', 'survey.json']);
    expect(JSON.parse(readText(path.join(root, page, 'r3/survey.json'))).request).toBe('Show the list as cards.');
    expect(stateOf(root, page)).toBe('uncommitted');
    expect(existsSync(path.join(root, page, 'r2/CHOICE.md'))).toBe(true);
  });
});
