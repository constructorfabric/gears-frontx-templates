/**
 * The symbolic link rule for a path a record script reads or publishes, in one place.
 *
 * A symbolic link at any level of the path is a refusal: the target itself, the temporary file published over a record
 * file, the folders that hold them, and every folder above. The only exception is the working folder and its parent
 * folders, so a working folder that lies under a system link (macOS /tmp and /var) still works.
 *
 * The path is walked as given, one component at a time with lstat, before any "..": the kernel follows a link before
 * it goes up out of it, so "link/../r2/CHOICE.md" is refused at "link". The exemption is decided by components, never by
 * comparing strings: a component is exempt only when the walked path so far is exactly the first components of the
 * working folder, at the same depth (so a neighbour folder "work2" is never taken for "work"), under the same root (so on
 * Windows D:\work or \\srv\share\work is never taken for C:\work).
 *
 * Limit: the check and the write that follows it are not atomic; a link swapped in between them is not caught.
 *
 * Plain node, no dependency on the rest of the skill.
 */
import { lstatSync, statSync } from 'node:fs';
import path from 'node:path';

// lstat of a missing level, of a level under a file, of a name too long, or under a folder with no search permission:
// nothing on the path from here on exists for the caller, and nothing can be read or written through it either.
const GONE = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'EACCES']);

// The separators of the platform the check runs on: on POSIX a backslash is a character of a name ("safe\alias" is one
// component, which may be a link), so only "/" splits; Windows takes both.
const SEPARATORS = path.sep === '\\' ? /[\\/]/ : /\//;
const componentsOf = (abs) => abs.slice(path.parse(abs).root.length).split(SEPARATORS).filter((c) => c !== '' && c !== '.');
const sameFolder = (a, b) => { try { const x = statSync(a, { bigint: true }); const y = statSync(b, { bigint: true }); return x.dev === y.dev && x.ino === y.ino; } catch { return false; } };

/**
 * Whether the folder `at` is the working folder `home` or a folder above it: the same root (the drive, or the server
 * and share; a Windows root is read in either case and with either slash) and then, component by component, the first
 * components of `home`. Both paths are absolute; `p` is the path module of the platform, path.win32 or path.posix in a
 * test, so the comparison is read on the strings alone. A Windows path with no drive or share ("\work") stands on the
 * drive of `home`, as it stands on the working folder's drive for the walk.
 */
export function withinHome(home, at, p = path) {
  const win = p.sep === '\\';
  const seps = win ? /[\\/]/ : /\//;
  const rootOf = (x) => { const r = p.parse(x).root.split(seps).join(p.sep); return win ? r.toLowerCase() : r; };
  const parts = (x) => x.slice(p.parse(x).root.length).split(seps).filter((c) => c !== '' && c !== '.');
  const full = win && /^[\\/]$/.test(p.parse(at).root) ? p.resolve(home, at) : at;
  if (rootOf(home) !== rootOf(full)) return false;
  const h = parts(home);
  const a = parts(full);
  return a.length <= h.length && a.every((c, i) => c === h[i]);
}

/**
 * The spellings of the working folder whose components are exempt: process.cwd() (the real path), and the shell's
 * PWD when it names the same folder (compared by device and inode, never by text), so a shell working in /tmp/work
 * may pass /tmp/work/... too.
 */
function workingFolders() {
  const cwd = process.cwd();
  const pwd = process.env.PWD;
  return pwd && path.isAbsolute(pwd) && path.resolve(pwd) !== cwd && sameFolder(pwd, cwd) ? [cwd, path.resolve(pwd)] : [cwd];
}

/**
 * Walks `given` (absolute, or relative to the working folder) and returns:
 * - `refusal`: null when the path passes, else `{ why, at, spelled }`:
 *   - why `link`: the component `at` is a symbolic link (`at` is the target itself when it equals `path`);
 *   - why `up`: a ".." goes up out of `at`, a symbolic link or a level that is no folder, where the kernel and the
 *     lexical path would part;
 *   - why `not-a-file`: `file` was asked and the target exists but is no regular file;
 *   `at` is the absolute path of that component as walked, `spelled` the argument as given up to it;
 * - `path`: the absolute path the walk ends at ("." and ".." applied), the path to read once it passes;
 * - `stat`: the lstat of the target, or null when it (or a level above it) is missing.
 * `cwd` names the working folder instead of process.cwd() and PWD.
 */
export function guardPath(given, { cwd, file = false } = {}) {
  const raw = String(given);
  const homes = cwd === undefined ? workingFolders() : [path.resolve(cwd)];
  const base = cwd === undefined ? process.cwd() : path.resolve(cwd);
  const absolute = path.isAbsolute(raw);
  // The root as the argument spells it, and the root the walk starts at: on Windows an absolute path with no drive or
  // share ("\work\r2", root "\") stands on the working folder's drive, so the walk takes the root of the resolved path.
  const spelledRoot = absolute ? path.parse(raw).root : '';
  const root = path.parse(path.resolve(base, raw)).root;
  // The walk starts at the root: a relative argument is first walked through the working folder's components.
  const tokens = [...(absolute ? [] : componentsOf(base).map((c) => ({ c, mine: false }))), ...raw.slice(spelledRoot.length).split(SEPARATORS).map((c) => ({ c, mine: true }))];
  const stack = []; // { name, link, dir, missing }
  let spelled = '';
  let gone = false;
  const here = () => path.join(root, ...stack.map((s) => s.name));
  const exempt = () => homes.some((home) => withinHome(home, here()));
  const refuse = (why, at) => ({ refusal: { why, at, spelled }, path: path.resolve(base, raw), stat: null });
  for (const { c, mine } of tokens) {
    // A ".." out of a link or of a level that is no folder: the kernel would go up from elsewhere, or fail.
    const top = stack.at(-1);
    if (c === '..' && top && (top.link || top.missing || !top.dir)) return refuse('up', here());
    // As the argument spells it: nothing joined lexically, so a ".." in it stays.
    if (mine) spelled = spelled === '' ? (absolute ? spelledRoot + c : c) : `${spelled}${path.sep}${c}`;
    if (c === '' || c === '.') continue;
    if (c === '..') { stack.pop(); continue; }
    const level = { name: c, link: false, dir: false, missing: gone };
    stack.push(level);
    if (gone) continue;
    let stat;
    try { stat = lstatSync(here()); } catch (err) { if (!GONE.has(err.code)) throw err; level.missing = true; gone = true; continue; }
    level.link = stat.isSymbolicLink();
    level.dir = stat.isDirectory();
    level.stat = stat;
    if (level.link && !exempt()) return refuse('link', here());
  }
  const end = here();
  const last = stack.at(-1);
  const stat = !last ? lstatSync(end) : last.missing ? null : last.stat;
  if (file && stat && !stat.isFile()) return { refusal: { why: 'not-a-file', at: end, spelled }, path: end, stat };
  return { refusal: null, path: end, stat };
}
