/**
 * The command lines of the frontx-design-proposal skill's scripts, run as they are run from a shell: each script
 * is started as a child process (process.execPath and the script's path, the working folder a project made for the
 * test), never called in-process, so a fault that only shows when the file is the entry point (an import cycle while
 * the module is still being evaluated, a CLI guard) fails here.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
});
