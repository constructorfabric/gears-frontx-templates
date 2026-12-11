/**
 * The symbolic link rule of scripts/link-guard.mjs: the table of link-guard-cases.mjs run against the module, then
 * through check-proposal.mjs main with the documented publication (check .<name>.tmp, and only on exit 0 mv -f it over
 * its name), and the r3 -> r2 case on a copy of the worked example.
 *
 * Temporary folders are made under os.tmpdir() and never resolved to their real path: on macOS they lie under /var, a
 * system link, which the rule must let pass while it is a parent of the working folder.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { CASES, LAYOUT } from './link-guard-cases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.join(here, '../skills/design-choice-page');
const { guardPath, withinHome } = await import(pathToFileURL(path.join(skill, 'scripts/link-guard.mjs')).href);
const check = await import(pathToFileURL(path.join(skill, 'scripts/check-proposal.mjs')).href);
const example = path.join(skill, 'assets/proposals/team-tasks');

// Symbolic links need a privilege on Windows: those cases run elsewhere.
const canLink = process.platform !== 'win32';
const RECORDS = 'proposals';
const fill = (p) => p.replaceAll('{records}', RECORDS);
const DECLINED = '# Declined\n\n- Date: 2026-12-08\n- Person\'s words: "Forget it."\n';

const made = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A fresh T with the table's layout and a row's links; T is spelled as os.tmpdir() gives it, never resolved. */
function lay(row) {
  const T = mkdtempSync(path.join(os.tmpdir(), 'fx-link-guard-'));
  made.push(T);
  for (const d of LAYOUT.dirs) mkdirSync(path.join(T, fill(d)), { recursive: true });
  for (const f of LAYOUT.files) writeFileSync(path.join(T, fill(f)), f.endsWith('.declined.md.tmp') ? DECLINED : `${f}\n`);
  for (const [where, to] of row.links ?? []) {
    mkdirSync(path.dirname(path.join(T, fill(where))), { recursive: true });
    symlinkSync(path.join(T, fill(to)), path.join(T, fill(where)));
  }
  return T;
}
/**
 * For a permitted temporary file, a page folder the documented publication accepts, with the file a valid record of
 * it: a refusal mark alone in its page folder, or the worked example's r2 record as r2's temporary file, CHOICE.md
 * taken out so the rename puts it back, in a copy of the example named for the row's page folder.
 */
function validRecord(target) {
  const name = path.basename(target);
  if (name === '.declined.md.tmp') {
    const page = path.dirname(target);
    for (const entry of readdirSync(page)) if (entry !== name) rmSync(path.join(page, entry), { recursive: true, force: true });
    writeFileSync(target, DECLINED);
    return;
  }
  const rev = path.dirname(target);
  const page = path.dirname(rev);
  const id = path.basename(page);
  expect([name, path.basename(rev)]).toEqual(['.CHOICE.md.tmp', 'r2']);
  rmSync(page, { recursive: true, force: true });
  cpSync(example, page, { recursive: true });
  rmSync(path.join(page, 'CHOICE.selected.md'));
  for (const rel of readdirSync(page, { recursive: true })) {
    const p = path.join(page, rel);
    if (/\.(html|md|json)$/.test(rel)) writeFileSync(p, readFileSync(p, 'utf8').replaceAll('team-tasks', id));
  }
  writeFileSync(target, readFileSync(path.join(rev, 'CHOICE.md')));
  rmSync(path.join(rev, 'CHOICE.md'));
}
/** The argument as the row spells it: never joined, so a ".." and a trailing slash stay. */
const argOf = (T, row) => (row.absolute ? `${T}${path.sep}${fill(row.target)}` : fill(row.target));
/** Every file under T with its bytes, links not followed: what a refused publication must leave as it was. */
function snapshot(T) {
  const out = {};
  for (const rel of readdirSync(T, { recursive: true })) {
    const p = path.join(T, rel);
    const s = lstatSync(p);
    out[rel] = s.isSymbolicLink() ? 'link' : s.isFile() ? readFileSync(p, 'utf8') : 'dir';
  }
  return out;
}
/** Runs main from `dir`, as a shell working there would: process.cwd() its real path, PWD as it is spelled. */
function mainIn(dir, args) {
  const before = { cwd: process.cwd(), pwd: process.env.PWD };
  const lines = [];
  process.chdir(dir);
  process.env.PWD = dir;
  try {
    return { code: check.main(args, { log: (l) => lines.push(l), error: (l) => lines.push(l) }), lines };
  } finally {
    process.chdir(before.cwd);
    if (before.pwd === undefined) delete process.env.PWD; else process.env.PWD = before.pwd;
  }
}
// The first 20 and the last 20 characters of a long name, as every echo of the check is bounded.
const ends = (s) => (s.length > 40 ? `${s.slice(0, 20)}...${s.slice(-20)}` : s);

describe.skipIf(!canLink)('the link rule, row by row against link-guard.mjs', () => {
  it.each(CASES.map((row) => [row.name, row]))('%s', (_, row) => {
    const T = lay(row);
    const got = guardPath(argOf(T, row), { cwd: path.join(T, row.cwd), file: Boolean(row.file) });
    if (!row.refused) {
      expect(got.refusal).toBe(null);
      expect(got.path).toBe(path.resolve(T, row.cwd, argOf(T, row)));
      return;
    }
    expect(got.refusal).toEqual({
      why: row.refused.why,
      at: path.join(T, fill(row.refused.at)),
      spelled: row.absolute ? `${T}${path.sep}${fill(row.refused.named)}` : fill(row.refused.named),
    });
  });

  it('never compares the working folder as a string: a neighbour "work2" under the same parent is no part of "work"', () => {
    const T = lay({ links: [['work2', 'outside']] });
    const at = path.join(T, 'work2');
    expect(guardPath(`${at}/app`, { cwd: path.join(T, 'work') }).refusal).toMatchObject({ why: 'link', at });
    // The same path with the neighbour as the working folder: its own link is exempt.
    expect(guardPath(`${at}/app`, { cwd: at }).refusal).toBe(null);
  });

  it('lets the temp folder itself pass as a parent of the working folder, spelled as os.tmpdir() gives it', () => {
    const T = lay({});
    expect(guardPath(path.join(T, 'work', fill('app/{records}/tasks/r2/CHOICE.md')), { cwd: path.join(T, 'work') }).refusal).toBe(null);
  });
});

describe.skipIf(!canLink)('the link rule through check-proposal.mjs main, with the documented publication', () => {
  // A relative argument is walked from the real working folder, as the kernel resolves it: a ".." out of a link the
  // working folder is spelled under (a module row with a linked cwd) does not exist for main, so that row stays above.
  const rows = CASES.filter((row) => !(row.refused?.why === 'up' && row.cwd !== 'work'));

  it.each(rows.map((row) => [row.name, row]))('%s', (_, row) => {
    const T = lay(row);
    const arg = argOf(T, row);
    const name = path.basename(path.resolve(T, row.cwd, arg));
    const target = path.resolve(T, row.cwd, arg);
    if (row.file && !row.refused) validRecord(target);
    const bytes = row.file && !row.refused ? readFileSync(target) : null;
    const before = snapshot(T);
    const { code, lines } = mainIn(path.join(T, row.cwd), [arg]);
    // The documented publication: mv -f only after the check passes.
    const published = Boolean(row.file) && code === 0;
    if (published) execFileSync('mv', ['-f', arg, path.join(path.dirname(arg), name.slice(1, -'.tmp'.length))], { cwd: path.join(T, row.cwd) });
    if (!row.refused) {
      expect(lines.filter((l) => /symbolic link|goes up \(\.\.\)|so it is not published/.test(l))).toEqual([]);
      if (row.file) {
        // A permitted temporary file is published: the check passes it clean, and mv -f puts its bytes under its name.
        expect([code, lines.at(-1)], lines.join('\n')).toEqual([0, 'clean: 0 findings']);
        expect(published).toBe(true);
        expect(existsSync(target)).toBe(false);
        expect(readFileSync(path.join(path.dirname(target), name.slice(1, -'.tmp'.length)))).toEqual(bytes);
      }
      return;
    }
    expect(code).toBe(1);
    expect(published).toBe(false);
    const { why, at, named } = row.refused;
    const spelled = row.absolute ? `${T}${path.sep}${fill(named)}` : fill(named);
    const self = why === 'link' && path.join(T, fill(at)) === path.resolve(T, row.cwd, arg);
    const want = {
      link: self
        ? `${name}: [record] a symbolic link, which the check does not follow; keep the file itself in the revision folder`
        : `${name}: [record] the path to it passes through a symbolic link (${ends(spelled)}), which the check does not follow; give its real path`,
      up: `${name}: [record] the path to it goes up (..) out of `,
      'not-a-file': `${name}: [record] not a regular file, so it is not published`,
    }[why];
    if (why === 'up') expect(lines[0].startsWith(want), lines[0]).toBe(true);
    else expect(lines[0]).toBe(want);
    // Nothing was written: every file under T, the one a link leads to included, is as it was.
    expect(snapshot(T)).toEqual(before);
  });

  it('refuses --frame-look on a revision folder reached through a link, naming the link', () => {
    const T = lay({ links: [['work/app/{records}/tasks-link', 'work/app/{records}/tasks']] });
    const { code, lines } = mainIn(path.join(T, 'work'), ['--frame-look', fill('app/{records}/tasks-link/r2')]);
    expect(code).toBe(2);
    expect(lines).toEqual([`--frame-look: r2: [record] the path to it passes through a symbolic link (${ends(fill('app/{records}/tasks-link'))}), which the check does not follow; give its real path`]);
  });

  it('publishes a mark by its real path, and refuses it through the linked folder that leads to the same file', () => {
    const T = lay({ links: [['work/Linked', 'work/real']] });
    const work = path.join(T, 'work');
    // A mark is published only into a page folder, named by a page id; not "notes", which a
    // case-insensitive file system reads as the Notes folder of the layout.
    const page = 'real/notes-page';
    mkdirSync(path.join(work, page));
    writeFileSync(path.join(work, page, '.declined.md.tmp'), DECLINED);
    const linked = mainIn(work, ['Linked/notes-page/.declined.md.tmp']);
    expect(linked.lines[0]).toBe('.declined.md.tmp: [record] the path to it passes through a symbolic link (Linked), which the check does not follow; give its real path');
    const real = mainIn(work, [`${page}/.declined.md.tmp`]);
    expect(real).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    execFileSync('mv', ['-f', `${page}/.declined.md.tmp`, `${page}/declined.md`], { cwd: work });
    expect(readFileSync(path.join(work, page, 'declined.md'), 'utf8')).toBe(DECLINED);
  });

  it('never lets r3, a link to r2, overwrite r2/CHOICE.md, and publishes the record by its real path', () => {
    const T = mkdtempSync(path.join(os.tmpdir(), 'fx-link-guard-'));
    made.push(T);
    const page = path.join(T, RECORDS, 'team-tasks');
    cpSync(example, page, { recursive: true });
    rmSync(path.join(page, 'CHOICE.selected.md'));
    const r2 = path.join(page, 'r2/CHOICE.md');
    const kept = readFileSync(r2);
    symlinkSync('r2', path.join(page, 'r3'));
    // Written through r3, the temporary file lands in r2; mv -f onto r3/CHOICE.md would overwrite r2's record.
    writeFileSync(path.join(page, 'r3/.CHOICE.md.tmp'), readFileSync(r2, 'utf8').replace('- Revision: r2', '- Revision: r3'));
    for (const arg of [`${RECORDS}/team-tasks/r3/.CHOICE.md.tmp`, `${RECORDS}/team-tasks/r1/../r3/.CHOICE.md.tmp`, `${T}/${RECORDS}/team-tasks/r3/.CHOICE.md.tmp`]) {
      const { code, lines } = mainIn(T, [arg]);
      expect(code, arg).toBe(1);
      expect(lines[0], arg).toMatch(/^\.CHOICE\.md\.tmp: \[record\] the path to it passes through a symbolic link \(.*r3\), which the check does not follow; give its real path$/);
      expect(readFileSync(r2).equals(kept), arg).toBe(true);
    }
    // By its real path the same record checks clean and is published.
    unlinkSync(path.join(page, 'r3'));
    rmSync(path.join(page, 'r2/.CHOICE.md.tmp'));
    writeFileSync(path.join(page, 'r2/.CHOICE.md.tmp'), kept);
    expect(mainIn(T, [`${RECORDS}/team-tasks/r2/.CHOICE.md.tmp`])).toEqual({ code: 0, lines: ['clean: 0 findings'] });
    execFileSync('mv', ['-f', `${RECORDS}/team-tasks/r2/.CHOICE.md.tmp`, `${RECORDS}/team-tasks/r2/CHOICE.md`], { cwd: T });
    expect(readFileSync(r2).equals(kept)).toBe(true);
    expect(readdirSync(path.join(page, 'r2')).sort()).toEqual(['CHOICE.md', 'look.json', 'proposal.html']);
  });
});

describe('the root of the working folder in the exemption', () => {
  // A path walked on another drive or share has the same components as the working folder but another root: on
  // Windows a link at D:\work or \\srv\share\work is no parent of C:\work. Read on path strings of both platforms, so it
  // runs here although the walk tests do not run on win32.
  it.each([
    ['C:\\work', 'C:\\work', true],
    ['C:\\work', 'C:\\', true],
    ['C:\\work', 'c:/work', true],
    ['C:\\work', 'D:\\work', false],
    ['C:\\work', '\\\\srv\\share\\work', false],
    ['C:\\work', 'C:\\work\\sub', false],
    ['C:\\work', 'C:\\work2', false],
    // A path with no drive or share stands on the working folder's drive.
    ['C:\\work', '\\work', true],
    ['C:\\work', '\\work2', false],
    ['\\\\srv\\share\\work', '\\\\srv\\share\\work', true],
    ['\\\\srv\\share\\work', '\\\\srv\\other\\work', false],
  ])('win32: home %s, walked %s: %s', (home, at, want) => {
    expect(withinHome(home, at, path.win32)).toBe(want);
  });

  it.each([
    ['/work', '/work', true],
    ['/work', '/', true],
    ['/work', '/work/sub', false],
    ['/work', '/work2', false],
    ['/tmp/work', '/tmp', true],
  ])('posix: home %s, walked %s: %s', (home, at, want) => {
    expect(withinHome(home, at, path.posix)).toBe(want);
  });
});
