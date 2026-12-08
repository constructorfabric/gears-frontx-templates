/**
 * Tests for `scripts/publish-release.mjs`, the publish step that lays a new
 * release of a built site OVER the folder a static host serves and keeps the
 * earlier releases' files, and the prune step that removes the files of the
 * releases past the keep window (issue 134, item A1).
 *
 * Each case builds a release folder on disk the way the build leaves it (the
 * same file kinds the deployed site mixes: hashed chunks under `assets/` and
 * `shared/`, fixed-name pointers such as `index.html`, the package list and
 * each package's bare manifest), then publishes releases over each other, prunes them, and
 * checks what the published folder, its state file and the summary counts
 * look like. The one exception is the order-of-writing case, which wraps the
 * real file-system facade so the final `index.html` rename fails and the run
 * stops midway.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The publish step is a plain `.mjs` run by bare node, so it carries JSDoc
// types instead of a `.d.ts`, and no declaration resolves for the import: a
// literal module specifier would be refused (TS7016) with no types to name.
// The specifier goes through a constant, and the module object is typed here
// against the shape the script exports (the two step functions, the facade,
// the name constants), the way the other suites under `__tests__` import
// their `.ts` scripts.
const publishModulePath = '../scripts/publish-release.mjs';
interface PublishReleaseModule {
  PACKAGE_LIST_FILE: string;
  INDEX_FILE: string;
  computeReleaseId(files: Array<{ path: string; sha256: string }>): string;
  inHashedFolderPath(relativePath: string): boolean;
  isHashedName(relativePath: string): boolean;
  nodeFs: {
    exists(path: string): boolean;
    isFile(path: string): boolean;
    readFile(path: string): Uint8Array;
    writeFile(path: string, data: Uint8Array): void;
    writeFileExclusive(path: string, data: Uint8Array): void;
    rename(from: string, to: string): void;
    mkdirRecursive(path: string): void;
    listDir(path: string): Array<{ name: string; kind: 'file' | 'directory' | 'symlink' | 'other' }>;
    removeFile(path: string): void;
    removeEmptyDir(path: string): void;
    realpath(path: string): string;
  };
  pruneReleases(options: Record<string, unknown>): PruneResult;
  publishRelease(options: Record<string, unknown>): PublishResult;
  LockRemovalError: new (lockPath: string, removalError: unknown, result: PublishResult | PruneResult) => LockRemovalFailure;
}

/** The structured error the steps throw when only the lock removal failed. */
interface LockRemovalFailure extends Error {
  lockVanished: boolean;
  lockPath: string;
  removalError: unknown;
  result: PublishResult | PruneResult;
}

const {
  PACKAGE_LIST_FILE,
  INDEX_FILE,
  computeReleaseId,
  inHashedFolderPath,
  isHashedName,
  nodeFs,
  pruneReleases,
  publishRelease,
  LockRemovalError,
} = (await import(publishModulePath)) as PublishReleaseModule;

const SCRIPT = fileURLToPath(new URL('../scripts/publish-release.mjs', import.meta.url));

/** A 64-hex run as the unit producer puts it into a shared unit's name. */
const HEX64 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const SHARED_UNIT = `shared/react@19.2.4/index.${HEX64}.js`;

const T1 = '2026-01-01T00:00:00.000Z';
const T2 = '2026-01-02T00:00:00.000Z';
const T3 = '2026-02-02T00:00:00.000Z';
/** Fifteen days after T3, for the prune cases. */
const T4 = '2026-02-17T00:00:00.000Z';

let root: string;
let site: string;
let stateFile: string;

function writeTree(dir: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
}

/** Release A: a complete built site, its hashed names taken from real builds. */
function distA(dir: string): void {
  writeTree(dir, {
    [INDEX_FILE]: '<!doctype html><title>release A</title>',
    [PACKAGE_LIST_FILE]: '{ "release": "A" }',
    'assets/index-oFrN8pMp.js': 'A entry',
    'assets/frontx-shell-fill-BFSHwnBf.js': 'A fill',
    [SHARED_UNIT]: 'react unit',
    'mfe/x/remoteEntry.js': 'A remote',
    'mfe/x/assets/lifecycle-aw4bhpiR.js': 'A lifecycle',
    'frontx-mark.svg': '<svg />',
  });
}

/**
 * Release B: the page, the package list and every hashed chunk changed, while
 * the shared unit keeps its path and its bytes, as a dependency that did not
 * move between two builds does.
 */
function distB(dir: string): void {
  writeTree(dir, {
    [INDEX_FILE]: '<!doctype html><title>release B</title>',
    [PACKAGE_LIST_FILE]: '{ "release": "B" }',
    'assets/index-Q9xY2bWv.js': 'B entry',
    'assets/frontx-shell-fill-BFSHwnBf.js': 'A fill',
    [SHARED_UNIT]: 'react unit',
    'mfe/x/remoteEntry.js': 'B remote',
    'mfe/x/assets/lifecycle-Zz81kq9L.js': 'B lifecycle',
    'frontx-mark.svg': '<svg />',
  });
}

/** Release C: only the pointers and one new chunk, so nothing shields A or B. */
function distC(dir: string): void {
  writeTree(dir, {
    [INDEX_FILE]: '<!doctype html><title>release C</title>',
    [PACKAGE_LIST_FILE]: '{ "release": "C" }',
    'assets/index-4kRm1sTd.js': 'C entry',
    [SHARED_UNIT]: 'react unit',
  });
}

function read(rel: string): string {
  return readFileSync(join(site, rel), 'utf-8');
}

function readState(): { releases: Array<{ id: string; publishedAt: string; supersededAt: string | null; files: Array<{ path: string; sha256: string }> }> } {
  return JSON.parse(readFileSync(stateFile, 'utf-8'));
}

interface PublishResult {
  releaseId: string;
  written: number;
  unchanged: number;
  kept: number;
  prunable: number;
  unknown: number;
  dryRun: boolean;
  statePath: string;
}

interface PruneResult {
  pruned: number;
  releasesDropped: number;
  kept: number;
  unknown: number;
  dryRun: boolean;
  statePath: string;
}

function publish(options: Record<string, unknown>): PublishResult {
  return publishRelease({ ...options, to: site }) as PublishResult;
}

function prune(options: Record<string, unknown>): PruneResult {
  return pruneReleases({ ...options, to: site }) as PruneResult;
}

/** The real facade with one injected failure: the final rename onto the page never lands. */
function facadeFailingOnIndexHtml(): Record<string, unknown> {
  return {
    ...nodeFs,
    rename(from: string, to: string) {
      if (to.endsWith(`/${INDEX_FILE}`)) {
        throw new Error(`injected: the rename onto ${to} failed`);
      }
      nodeFs.rename(from, to);
    },
  };
}

/** The real facade whose lock removal fails: other paths still go through `nodeFs`. */
function facadeFailingOnLockRemoval(): Record<string, unknown> {
  return {
    ...nodeFs,
    removeFile(path: string) {
      if (path.endsWith('.lock')) {
        throw new Error('injected: the lock removal failed');
      }
      nodeFs.removeFile(path);
    },
  };
}

/** The real facade whose lock is gone at removal: another process took it down during the run. */
function facadeWhoseLockVanishes(): Record<string, unknown> {
  return {
    ...nodeFs,
    removeFile(path: string) {
      if (path.endsWith('.lock')) nodeFs.removeFile(path);
      nodeFs.removeFile(path);
    },
  };
}

/**
 * Runs one step and hands back the structured error it must raise when only
 * the lock removal failed: the run's own result and the removal error.
 */
function catchLockRemovalError(run: () => unknown): LockRemovalFailure {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(LockRemovalError);
    return error as LockRemovalFailure;
  }
  throw new Error('expected the run to throw');
}

/**
 * The real facade with a recorder on the renames: every write lands through a
 * temporary name and a same-folder rename, so the destinations of the renames
 * are the write order the release files went out in.
 */
function facadeRecordingWriteOrder(): { fs: Record<string, unknown>; order: string[] } {
  const order: string[] = [];
  // The script resolves the published folder through its real path, so the
  // destinations carry the folder's real spelling, not the test's own `site`
  // (a temp root can sit behind a symlink, and its path can hold a `/site/`
  // segment of its own). The release-relative path is therefore taken with
  // `path.relative` against the published folder's real root, with the
  // separators normalised to `/`; a path outside it leaves `undefined`. The
  // state file lives outside the published folder, so its own write never
  // enters the order.
  let realSite: string | undefined;
  const relOf = (path: string): string | undefined => {
    realSite ??= realpathSync(site);
    const rel = relative(realSite, path);
    if (rel.startsWith('..') || isAbsolute(rel)) return undefined;
    return rel.split(sep).join('/');
  };
  return {
    order,
    fs: {
      ...nodeFs,
      rename(from: string, to: string) {
        const rel = relOf(to);
        if (rel !== undefined) order.push(rel);
        nodeFs.rename(from, to);
      },
    },
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'publish-release-'));
  site = join(root, 'site');
  stateFile = join(root, 'site.releases.json');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('publishRelease', () => {
  it('keeps the earlier release after the next one is laid over it, and names both in the state', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T2 });

    expect(read(INDEX_FILE)).toContain('release B');
    expect(read(PACKAGE_LIST_FILE)).toContain('"B"');
    expect(read('assets/index-oFrN8pMp.js')).toBe('A entry');
    expect(read('assets/index-Q9xY2bWv.js')).toBe('B entry');
    expect(read('mfe/x/assets/lifecycle-aw4bhpiR.js')).toBe('A lifecycle');
    expect(read('mfe/x/assets/lifecycle-Zz81kq9L.js')).toBe('B lifecycle');
    expect(read(SHARED_UNIT)).toBe('react unit');
    expect(read('mfe/x/remoteEntry.js')).toBe('B remote');
    expect(read('frontx-mark.svg')).toBe('<svg />');

    const state = readState();
    expect(state.releases).toHaveLength(2);
    expect(state.releases[0].publishedAt).toBe(T1);
    expect(state.releases[0].supersededAt).toBe(T2);
    expect(state.releases[1].supersededAt).toBeNull();
    for (const record of state.releases) {
      expect(record.id).toBe(computeReleaseId(record.files));
    }
    // The state sits next to the published folder, never inside it.
    expect(stateFile).toBe(join(root, 'site.releases.json'));
    expect(existsSync(join(site, 'site.releases.json'))).toBe(false);
  });

  it('never rewrites a file the published folder already holds with the same bytes', () => {
    distA(join(root, 'dist-a'));
    const first = publish({ from: join(root, 'dist-a'), now: T1 });
    const before = readFileSync(join(site, 'assets/index-oFrN8pMp.js'));
    const second = publish({ from: join(root, 'dist-a'), now: T2 });

    expect(first.written).toBe(8);
    expect(first.unchanged).toBe(0);
    expect(second.written).toBe(0);
    expect(second.unchanged).toBe(8);
    // A same-bytes file is neither rewritten nor deleted, so the bytes stay.
    expect(before.equals(readFileSync(join(site, 'assets/index-oFrN8pMp.js')))).toBe(true);
  });

  it('deletes nothing, even past the keep window, and reports what a prune would remove', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    distC(join(root, 'dist-c'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T2 });
    const third = publish({ from: join(root, 'dist-c'), now: T3, keepDays: 30 });

    // A was superseded 31 days before T3, B at T3. A publish run deletes
    // nothing: every release file stays, and the releases past the window
    // stay in the state for the prune step to drop.
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(true);
    expect(existsSync(join(site, 'mfe/x/assets/lifecycle-aw4bhpiR.js'))).toBe(true);
    expect(existsSync(join(site, 'assets/index-Q9xY2bWv.js'))).toBe(true);
    expect(existsSync(join(site, 'mfe/x/assets/lifecycle-Zz81kq9L.js'))).toBe(true);
    expect(existsSync(join(site, 'frontx-mark.svg'))).toBe(true);
    expect(readState().releases).toHaveLength(3);
    // Only A's two own files wait for a prune; B's files and the files B and
    // C share (the fill chunk, the shared unit, `frontx-mark.svg`) stay covered.
    expect(third.prunable).toBe(2);
    expect(third.kept).toBe(5);
  });

  it('deletes nothing even with --keep-days 0', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    const second = publish({ from: join(root, 'dist-b'), now: T2, keepDays: 0 });

    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(true);
    expect(existsSync(join(site, 'mfe/x/assets/lifecycle-aw4bhpiR.js'))).toBe(true);
    expect(readState().releases).toHaveLength(2);
    expect(second.prunable).toBe(2);
  });

  it('writes the hashed files before the fixed-name pointers they name, the package list after them, the page last', () => {
    writeTree(join(root, 'dist'), {
      [INDEX_FILE]: '<!doctype html><title>order</title>',
      [PACKAGE_LIST_FILE]: '{}',
      'assets/index-oFrN8pMp.js': 'entry',
      'mfe/x/remoteEntry.js': 'remote',
      'mfe/x/mf-manifest.json': '{}',
      [`mfe/x/shared/react@19.2.5/index.${HEX64}.js`]: 'unit',
    });
    const { fs, order } = facadeRecordingWriteOrder();
    publishRelease({ from: join(root, 'dist'), to: site, now: T1, fs });

    const at = (rel: string) => order.indexOf(rel);
    const pointers = ['mfe/x/mf-manifest.json', 'mfe/x/remoteEntry.js'];
    const hashed = ['assets/index-oFrN8pMp.js', `mfe/x/shared/react@19.2.5/index.${HEX64}.js`];
    // Both hashed files are written before both fixed-name pointers: the
    // pointers name them, so a reader must never see one before its target.
    for (const pointer of pointers) {
      for (const chunk of hashed) {
        expect(at(chunk), `${chunk} before ${pointer}`).toBeLessThan(at(pointer));
        expect(at(chunk), `${chunk} written`).toBeGreaterThanOrEqual(0);
      }
    }
    // The package list goes after every file of the release but the page.
    expect(at(PACKAGE_LIST_FILE)).toBeGreaterThan(at(pointers[1]));
    // The page is the last release file written.
    expect(at(INDEX_FILE)).toBe(order.length - 1);
  });

  it('writes every file under a hashed folder before the pointers, even when the name carries no recognisable hash', () => {
    // A real Rollup hash may be all lowercase with no digit, which the name
    // rule does not pick up; the folder the file sits in still decides the
    // order, so the root pointer that sorts before it by path goes last of
    // the two.
    writeTree(join(root, 'dist'), {
      [INDEX_FILE]: '<!doctype html><title>order</title>',
      [PACKAGE_LIST_FILE]: '{}',
      'assets/index-abcdefgh.js': 'entry',
      'a-pointer.json': '{ "pointer": true }',
    });
    const { fs, order } = facadeRecordingWriteOrder();
    publishRelease({ from: join(root, 'dist'), to: site, now: T1, fs });

    const at = (rel: string) => order.indexOf(rel);
    expect(at('assets/index-abcdefgh.js')).toBeGreaterThanOrEqual(0);
    expect(at('assets/index-abcdefgh.js'), 'assets file written before the root pointer').toBeLessThan(
      at('a-pointer.json'),
    );
  });

  it('still replaces a fixed-name file an app ships through public assets', () => {
    writeTree(site, { 'assets/logo.svg': '<svg old />' });
    writeTree(join(root, 'dist'), {
      [INDEX_FILE]: '<!doctype html><title>logo</title>',
      [PACKAGE_LIST_FILE]: '{}',
      'assets/logo.svg': '<svg new />',
    });

    publish({ from: join(root, 'dist'), now: T1 });

    expect(read('assets/logo.svg')).toBe('<svg new />');
  });

  it('writes the pointers last: a run that fails midway leaves the earlier index.html in place', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });

    expect(() =>
      publishRelease({ from: join(root, 'dist-b'), to: site, now: T2, fs: facadeFailingOnIndexHtml() }),
    ).toThrow(/index\.html/);

    expect(read(INDEX_FILE)).toContain('release A');
    // The package list went before the page, so it is already B's.
    expect(read(PACKAGE_LIST_FILE)).toContain('"B"');
    expect(read('assets/index-Q9xY2bWv.js')).toBe('B entry');
    // The state is written after everything, so the half-applied release is not in it.
    const state = readState();
    expect(state.releases).toHaveLength(1);
    expect(state.releases[0].files.map((file) => file.path)).not.toContain('assets/index-Q9xY2bWv.js');
  });

  it('leaves a file the state knows nothing about alone, on every run', () => {
    writeTree(site, { 'robots.txt': 'User-agent: *\n', 'notes/old.txt': 'kept' });
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    const first = publish({ from: join(root, 'dist-a'), now: T1 });
    const second = publish({ from: join(root, 'dist-b'), now: T2 });

    expect(first.unknown).toBe(2);
    expect(first.prunable).toBe(0);
    expect(second.unknown).toBe(2);
    expect(second.prunable).toBe(0);
    expect(read('robots.txt')).toContain('User-agent');
    expect(read('notes/old.txt')).toBe('kept');
    for (const record of readState().releases) {
      expect(record.files.map((file) => file.path)).not.toContain('robots.txt');
    }
  });

  it('hashes only the files the new release carries, and every file on an adopt run', () => {
    distA(join(root, 'dist-a'));
    const outside = ['robots.txt', 'notes/old.txt', 'a-pointer.json'];
    writeTree(site, { 'robots.txt': 'User-agent: *\n', 'notes/old.txt': 'kept', 'a-pointer.json': '{}' });
    const reads: string[] = [];
    const fs: Record<string, unknown> = {
      ...nodeFs,
      readFile(path: string) {
        reads.push(path);
        return nodeFs.readFile(path);
      },
    };
    const readsUnder = (folder: RegExp): string[] => reads.filter((path) => folder.test(path));

    publishRelease({ from: join(root, 'dist-a'), to: site, now: T1, fs });

    // The published folder holds three files the release does not carry: the
    // run compares nothing against them, so it reads none of the three.
    for (const rel of outside) {
      expect(readsUnder(new RegExp(`/site/${rel}$`)), rel).toEqual([]);
    }

    // An adopt run records every file already in the folder as one earlier
    // release, so its record needs every file's hash: there all are read.
    reads.length = 0;
    const site2 = join(root, 'site2');
    writeTree(site2, { 'robots.txt': 'User-agent: *\n', 'notes/old.txt': 'kept', 'a-pointer.json': '{}' });

    publishRelease({ from: join(root, 'dist-a'), to: site2, now: T1, adoptExisting: true, fs });

    for (const rel of outside) {
      expect(readsUnder(new RegExp(`/site2/${rel}$`)).length, rel).toBeGreaterThan(0);
    }
  });

  it('refuses a state file inside the built dist, without writing anything', () => {
    distA(join(root, 'dist-a'));
    const fromState = join(root, 'dist-a', 'releases.json');

    expect(() => publish({ from: join(root, 'dist-a'), now: T1, statePath: fromState })).toThrow(/state file/);

    expect(existsSync(fromState)).toBe(false);
    expect(existsSync(site)).toBe(false);
    expect(existsSync(stateFile)).toBe(false);
  });

  it('refuses and writes nothing when a hashed name would change content', () => {
    distA(join(root, 'dist-a'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    writeTree(join(root, 'dist-b'), {
      [INDEX_FILE]: '<!doctype html><title>release B</title>',
      [PACKAGE_LIST_FILE]: '{ "release": "B" }',
      'assets/index-oFrN8pMp.js': 'B entry, different bytes',
    });

    expect(() => publish({ from: join(root, 'dist-b'), now: T2 })).toThrow(/assets\/index-oFrN8pMp\.js/);

    expect(read(INDEX_FILE)).toContain('release A');
    expect(read('assets/index-oFrN8pMp.js')).toBe('A entry');
    expect(readState().releases).toHaveLength(1);
  });

  it('refuses to write through a symlink standing where a folder should be', () => {
    distA(join(root, 'dist-a'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    const outside = join(root, 'outside');
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, join(site, 'mfe', 'steal'), 'dir');
    writeTree(join(root, 'dist-b'), {
      [INDEX_FILE]: '<!doctype html><title>release B</title>',
      [PACKAGE_LIST_FILE]: '{ "release": "B" }',
      'mfe/steal/inside.js': 'B must not land here',
    });

    expect(() => publish({ from: join(root, 'dist-b'), now: T2 })).toThrow(/not a plain directory/);

    expect(existsSync(join(outside, 'inside.js'))).toBe(false);
    expect(read(INDEX_FILE)).toContain('release A');
  });

  it('refuses a --from whose mandatory file is only a symlink, and leaves the target untouched', () => {
    const real = join(root, 'real-file.txt');
    writeFileSync(real, '<!doctype html><title>elsewhere</title>');
    for (const name of [INDEX_FILE, PACKAGE_LIST_FILE]) {
      const dist = join(root, `dist-link-${name}`);
      mkdirSync(dist, { recursive: true });
      symlinkSync(real, join(dist, name));
      writeTree(dist, { [name === INDEX_FILE ? PACKAGE_LIST_FILE : INDEX_FILE]: '{}' });

      expect(() => publish({ from: dist, now: T1 }), name).toThrow(name);
      expect(() => publish({ from: dist, now: T1 }), name).toThrow(/symlink/);
    }

    // The symlink's target was never read into the release, and nothing was
    // written: no published folder, no state file, the target as it was.
    expect(readFileSync(real, 'utf-8')).toContain('elsewhere');
    expect(existsSync(site)).toBe(false);
    expect(existsSync(stateFile)).toBe(false);
  });

  it('writes remoteEntry.js before mf-manifest.json, and mf-manifest.json before the package list', () => {
    // Both files are fixed-name pointers of one package folder, so they change
    // together; the manifest names the remote entry, so it must go after it.
    writeTree(join(root, 'dist'), {
      [INDEX_FILE]: '<!doctype html><title>order</title>',
      [PACKAGE_LIST_FILE]: '{}',
      'mfe/x/remoteEntry.js': 'remote',
      'mfe/x/mf-manifest.json': '{}',
    });
    const { fs, order } = facadeRecordingWriteOrder();
    publishRelease({ from: join(root, 'dist'), to: site, now: T1, fs });

    const at = (rel: string) => order.indexOf(rel);
    expect(at('mfe/x/remoteEntry.js'), 'remoteEntry.js written').toBeGreaterThanOrEqual(0);
    expect(at('mfe/x/mf-manifest.json'), 'mf-manifest.json written').toBeGreaterThanOrEqual(0);
    expect(at('mfe/x/remoteEntry.js'), 'remoteEntry.js before mf-manifest.json').toBeLessThan(
      at('mfe/x/mf-manifest.json'),
    );
    expect(at(PACKAGE_LIST_FILE), 'mf-manifest.json before the package list').toBeGreaterThan(
      at('mfe/x/mf-manifest.json'),
    );
  });

  it('writes each package\'s bare manifest after the files it addresses and before the package list', () => {
    // `mfe/<name>/mfe-manifest.<hash>.json` is the file the package list
    // addresses by `manifestUrl`: it goes after every hashed file and pointer
    // of its package, and the list that names it goes after it.
    writeTree(join(root, 'dist'), {
      [INDEX_FILE]: '<!doctype html><title>order</title>',
      [PACKAGE_LIST_FILE]: '[]',
      'mfe/x/mfe-manifest.1a2b3c4d.json': '{ "id": "x" }',
      'mfe/x/remoteEntry.js': 'remote',
      'mfe/x/assets/lifecycle-aw4bhpiR.js': 'lifecycle',
    });
    const { fs, order } = facadeRecordingWriteOrder();
    publishRelease({ from: join(root, 'dist'), to: site, now: T1, fs });

    const at = (rel: string) => order.indexOf(rel);
    expect(at('mfe/x/mfe-manifest.1a2b3c4d.json'), 'bare manifest written').toBeGreaterThanOrEqual(0);
    expect(at('mfe/x/assets/lifecycle-aw4bhpiR.js')).toBeLessThan(at('mfe/x/mfe-manifest.1a2b3c4d.json'));
    expect(at('mfe/x/remoteEntry.js')).toBeLessThan(at('mfe/x/mfe-manifest.1a2b3c4d.json'));
    expect(at(PACKAGE_LIST_FILE), 'bare manifest before the package list').toBeGreaterThan(at('mfe/x/mfe-manifest.1a2b3c4d.json'));
  });

  it('keeps the bare manifest of an earlier release next to the next release\'s, and replaces the package list', () => {
    writeTree(join(root, 'dist-a'), {
      [INDEX_FILE]: '<!doctype html><title>A</title>',
      [PACKAGE_LIST_FILE]: '[{ "release": "A" }]',
      'mfe/x/mfe-manifest.aaaaaaaa.json': '{ "release": "A" }',
    });
    writeTree(join(root, 'dist-b'), {
      [INDEX_FILE]: '<!doctype html><title>B</title>',
      [PACKAGE_LIST_FILE]: '[{ "release": "B" }]',
      'mfe/x/mfe-manifest.bbbbbbbb.json': '{ "release": "B" }',
    });
    publish({ from: join(root, 'dist-a'), now: T1 });

    expect(() => publish({ from: join(root, 'dist-b'), now: T2 })).not.toThrow();

    expect(read('mfe/x/mfe-manifest.aaaaaaaa.json')).toContain('"A"');
    expect(read('mfe/x/mfe-manifest.bbbbbbbb.json')).toContain('"B"');
    expect(read(PACKAGE_LIST_FILE)).toContain('"B"');
  });

  it('reads a state file that comes back from the facade as a plain byte array', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });

    // The facade type allows any Uint8Array, not only a Buffer, and a plain
    // one has no utf-8 decoding: the second publish must still read the state.
    const fs: Record<string, unknown> = {
      ...nodeFs,
      readFile: (path: string) => new Uint8Array(nodeFs.readFile(path)),
    };
    publish({ from: join(root, 'dist-b'), now: T2, fs });

    expect(read(INDEX_FILE)).toContain('release B');
    const state = readState();
    expect(state.releases).toHaveLength(2);
    expect(state.releases[0].supersededAt).toBe(T2);
  });

  it('reports a dry run and writes nothing, state included', () => {
    distA(join(root, 'dist-a'));
    const result = publish({ from: join(root, 'dist-a'), dryRun: true, now: T1 });

    expect(result.dryRun).toBe(true);
    expect(result.written).toBe(8);
    expect(existsSync(site)).toBe(false);
    expect(existsSync(stateFile)).toBe(false);
  });
});

describe('pruneReleases', () => {
  it('prunes a release superseded 15 days ago at keep-days 14, and drops it from the state', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    const second = publish({ from: join(root, 'dist-b'), now: T3 });
    const result = prune({ now: T4, keepDays: 14 });

    // T4 is 15 days after T3, past the 14-day window: A's own files go, and
    // A leaves the state.
    expect(result.pruned).toBe(2);
    expect(result.releasesDropped).toBe(1);
    expect(result.kept).toBe(8);
    expect(result.unknown).toBe(0);
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(false);
    expect(existsSync(join(site, 'mfe/x/assets/lifecycle-aw4bhpiR.js'))).toBe(false);
    // A file the current release also names stays.
    expect(read(SHARED_UNIT)).toBe('react unit');
    expect(read('assets/frontx-shell-fill-BFSHwnBf.js')).toBe('A fill');
    expect(read('frontx-mark.svg')).toBe('<svg />');
    expect(readState().releases.map((record) => record.id)).toEqual([second.releaseId]);
    expect(readState().releases).toHaveLength(1);
  });

  it('keeps a release superseded 15 days ago when keep-days is 20', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T3 });
    const result = prune({ now: T4, keepDays: 20 });

    expect(result.pruned).toBe(0);
    expect(result.releasesDropped).toBe(0);
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(true);
    expect(readState().releases).toHaveLength(2);
  });

  it('removes the folders the prune empties, and keeps a folder that was already empty', () => {
    distA(join(root, 'dist-a'));
    distC(join(root, 'dist-c'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-c'), now: T2 });
    mkdirSync(join(site, 'kept-empty'), { recursive: true });
    const result = prune({ now: T2, keepDays: 0 });

    // A's five own files go, and `mfe/` is left with nothing.
    expect(result.pruned).toBe(5);
    expect(existsSync(join(site, 'mfe'))).toBe(false);
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(false);
    expect(read('assets/index-4kRm1sTd.js')).toBe('C entry');
    expect(read(SHARED_UNIT)).toBe('react unit');
    // The prune only removes folders it emptied, so this one stays.
    expect(existsSync(join(site, 'kept-empty'))).toBe(true);
    expect(readState().releases).toHaveLength(1);
  });

  it('leaves a file the state knows nothing about alone, and counts it as unknown', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T2 });
    writeTree(site, { 'robots.txt': 'User-agent: *\n' });
    const result = prune({ now: T2, keepDays: 0 });

    expect(result.pruned).toBe(2);
    expect(result.unknown).toBe(1);
    expect(read('robots.txt')).toContain('User-agent');
  });

  it('keeps a file whose bytes no dropped release recorded at its path, and counts it as unknown', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T3 });
    // A's own path now holds other bytes, put by hand after the publish: they
    // are not the bytes the dropped release recorded, so the prune must not
    // judge them ours to delete.
    writeTree(site, { 'assets/index-oFrN8pMp.js': 'someone else was here' });
    const result = prune({ now: T4, keepDays: 14 });

    // The sibling file still carries the recorded bytes, so it goes; the
    // replaced one stays, out of `pruned` and into `unknown`.
    expect(result.pruned).toBe(1);
    expect(result.unknown).toBe(1);
    expect(read('assets/index-oFrN8pMp.js')).toBe('someone else was here');
    expect(existsSync(join(site, 'mfe/x/assets/lifecycle-aw4bhpiR.js'))).toBe(false);
    expect(readState().releases).toHaveLength(1);
  });

  it('reports a dry run and writes nothing, state included', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T2 });
    const result = prune({ now: T2, keepDays: 0, dryRun: true });

    expect(result.dryRun).toBe(true);
    expect(result.pruned).toBe(2);
    expect(result.releasesDropped).toBe(1);
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(true);
    expect(readState().releases).toHaveLength(2);
  });

  it('refuses when the state file is missing, because nothing was published by this script', () => {
    distA(join(root, 'dist-a'));
    mkdirSync(site, { recursive: true });

    expect(() => prune({ now: T1 })).toThrow(/does not exist/);

    expect(existsSync(stateFile)).toBe(false);
  });

  it('drops every superseded release at once with --keep-days 0 and keeps all three releases at 40 days', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    distC(join(root, 'dist-c'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T2 });
    publish({ from: join(root, 'dist-c'), now: T3 });

    const wide = prune({ now: T3, keepDays: 40 });
    expect(wide.pruned).toBe(0);
    expect(wide.releasesDropped).toBe(0);
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(true);
    expect(readState().releases).toHaveLength(3);

    const zero = prune({ now: T3, keepDays: 0 });
    expect(zero.releasesDropped).toBe(2);
    expect(readState().releases).toHaveLength(1);
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(false);
  });
});

describe('the release lock', () => {
  /** The lock file of the default state file, beside it. */
  const lockFile = (): string => `${stateFile}.lock`;

  it('takes a lock holding the process id and the run time, and removes it after the run', () => {
    distA(join(root, 'dist-a'));
    const writes: Array<{ path: string; data: Uint8Array }> = [];
    const fs: Record<string, unknown> = {
      ...nodeFs,
      writeFileExclusive(path: string, data: Uint8Array) {
        writes.push({ path, data });
        return nodeFs.writeFileExclusive(path, data);
      },
    };

    publishRelease({ from: join(root, 'dist-a'), to: site, now: T1, fs });

    // The lock is the one exclusive create of the run, beside the state file.
    expect(writes).toHaveLength(1);
    // The run resolves every path through the file system's real spelling,
    // so the expectation is taken against the temp root's real path too.
    expect(writes[0].path).toBe(join(realpathSync(root), 'site.releases.json.lock'));
    const [pid, time] = new TextDecoder().decode(writes[0].data).trim().split(' ');
    expect(pid).toBe(String(process.pid));
    expect(time).toBe(T1);
    // And it is gone once the run is done.
    expect(existsSync(lockFile())).toBe(false);
    expect(existsSync(stateFile)).toBe(true);
  });

  it('refuses a second publish while the lock is there, and writes nothing', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    // A run that died left its lock behind; the script never removes it.
    writeFileSync(lockFile(), `${process.pid + 1} ${T2}\n`);

    let message = '';
    try {
      publish({ from: join(root, 'dist-b'), now: T2 });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain(lockFile());
    expect(message).toContain(`${process.pid + 1} ${T2}`);
    expect(message).toContain('another publish or prune is running');
    expect(message).toContain('remove the file by hand');

    // The refused run wrote nothing: the folder and the state are as they were.
    expect(read(INDEX_FILE)).toContain('release A');
    expect(readState().releases).toHaveLength(1);
    expect(existsSync(lockFile())).toBe(true);
  });

  it('refuses a prune while the lock is there, and deletes nothing', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T3 });
    writeFileSync(lockFile(), `${process.pid + 1} ${T3}\n`);

    expect(() => prune({ now: T4, keepDays: 14 })).toThrow(/another publish or prune is running/);

    // The refused prune deleted nothing: A's own files are all still there.
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(true);
    expect(existsSync(join(site, 'mfe/x/assets/lifecycle-aw4bhpiR.js'))).toBe(true);
    expect(readState().releases).toHaveLength(2);
    expect(existsSync(lockFile())).toBe(true);
  });

  it('removes the lock after a run that throws midway', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });

    expect(() =>
      publishRelease({ from: join(root, 'dist-b'), to: site, now: T2, fs: facadeFailingOnIndexHtml() }),
    ).toThrow(/index\.html/);

    expect(existsSync(lockFile())).toBe(false);
    // The next run over the folder is not blocked by the failed one.
    publish({ from: join(root, 'dist-b'), now: T2 });
    expect(read(INDEX_FILE)).toContain('release B');
  });

  it('throws when the run throws undefined, and still removes the lock', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });

    // The run's own failure carries no error value: a facade method that
    // throws undefined. The run still counts as failed, so its failure is
    // reported and the lock still comes down.
    const fs: Record<string, unknown> = {
      ...nodeFs,
      rename(from: string, to: string) {
        if (to.endsWith(`/${INDEX_FILE}`)) {
          throw undefined;
        }
        nodeFs.rename(from, to);
      },
    };

    expect(() => publishRelease({ from: join(root, 'dist-b'), to: site, now: T2, fs })).toThrow();
    expect(existsSync(lockFile())).toBe(false);
  });

  it('takes no lock and writes nothing on a dry run, even with a lock already there', () => {
    distA(join(root, 'dist-a'));
    writeFileSync(lockFile(), '424242 2026-01-01T00:00:00.000Z\n');

    const result = publish({ from: join(root, 'dist-a'), dryRun: true, now: T1 });

    expect(result.dryRun).toBe(true);
    expect(result.written).toBe(8);
    expect(existsSync(site)).toBe(false);
    expect(existsSync(stateFile)).toBe(false);
    // The dry run leaves the lock it found exactly as it was.
    expect(readFileSync(lockFile(), 'utf-8')).toBe('424242 2026-01-01T00:00:00.000Z\n');
  });

  it('never counts the lock among the unknown files', () => {
    distA(join(root, 'dist-a'));
    writeTree(site, { 'robots.txt': 'User-agent: *\n' });

    const result = publish({ from: join(root, 'dist-a'), now: T1 });

    expect(result.unknown).toBe(1);
    expect(readState().releases[0].files.map((file) => file.path)).not.toContain(lockFile());
    expect(existsSync(lockFile())).toBe(false);
  });

  it('never adopts the lock on --adopt-existing', () => {
    distA(join(root, 'dist-a'));
    writeTree(site, { 'robots.txt': 'User-agent: *\n' });

    const first = publish({ from: join(root, 'dist-a'), now: T1, adoptExisting: true });

    expect(first.unknown).toBe(0);
    // The adopted record is the published folder's files alone: the lock
    // sits beside the folder, outside every walk.
    expect(readState().releases[0].files.map((file) => file.path)).toEqual(['robots.txt']);
    expect(existsSync(lockFile())).toBe(false);
  });

  it('releases the lock after a successful prune', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T3 });

    const result = prune({ now: T4, keepDays: 14 });

    expect(result.pruned).toBe(2);
    expect(existsSync(lockFile())).toBe(false);
  });

  it('publishes into a folder whose parent does not exist yet', () => {
    distA(join(root, 'dist-a'));

    publishRelease({ from: join(root, 'dist-a'), to: join(root, 'new', 'site'), now: T1 });

    expect(existsSync(join(root, 'new', 'site', INDEX_FILE))).toBe(true);
    expect(existsSync(join(root, 'new', 'site.releases.json'))).toBe(true);
    expect(existsSync(join(root, 'new', 'site.releases.json.lock'))).toBe(false);
  });

  it('publishes with a state file in a folder that does not exist yet', () => {
    distA(join(root, 'dist-a'));
    const records = join(root, 'records', 'state.json');

    publishRelease({ from: join(root, 'dist-a'), to: site, statePath: records, now: T1 });

    expect(existsSync(records)).toBe(true);
    expect(existsSync(`${records}.lock`)).toBe(false);
  });

  it('refuses a prune whose state file folder does not exist with the missing-state message, and creates no folder', () => {
    distA(join(root, 'dist-a'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    const records = join(root, 'records', 'state.json');

    let message = '';
    try {
      pruneReleases({ to: site, statePath: records, now: T3 });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/does not exist, so nothing was published/);
    expect(message).not.toContain('ENOENT');
    expect(existsSync(join(root, 'records'))).toBe(false);
  });

  it('refuses a prune at once when the state folder is missing, even if a publish creates it right after the check', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    const statePath = join(root, 'records', 'state.json');
    publishRelease({ from: join(root, 'dist-a'), to: site, statePath, now: T1 });
    publishRelease({ from: join(root, 'dist-b'), to: site, statePath, now: T2 });
    const stateBefore = readFileSync(statePath);
    // The script resolves every path through the file system's real spelling,
    // so the stub answers for the records folder's real path. The folder is
    // there, but its first existence check comes back false: that is what a
    // publish creating the folder right after the check looks like to the
    // prune, which must then refuse at once and never touch the state.
    const records = join(realpathSync(root), 'records');
    let recordsChecks = 0;
    const fs: Record<string, unknown> = {
      ...nodeFs,
      exists(path: string): boolean {
        if (path === records) {
          recordsChecks += 1;
          if (recordsChecks === 1) return false;
        }
        return nodeFs.exists(path);
      },
    };

    expect(() => pruneReleases({ to: site, statePath, now: T2, keepDays: 0, fs })).toThrow(
      /does not exist, so nothing was published/,
    );

    expect(readFileSync(statePath)).toEqual(stateBefore);
  });

  it('keeps the error of the run when removing the lock fails too', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    const fs: Record<string, unknown> = {
      ...facadeFailingOnLockRemoval(),
      rename(from: string, to: string) {
        if (to.endsWith(`/${INDEX_FILE}`)) {
          throw new Error(`injected: the rename onto ${to} failed`);
        }
        nodeFs.rename(from, to);
      },
    };

    expect(() => publishRelease({ from: join(root, 'dist-b'), to: site, now: T2, fs })).toThrow(/index\.html/);
  });

  it('carries the run result and the removal error when only the lock removal fails', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));

    const publishFailure = catchLockRemovalError(() =>
      publishRelease({ from: join(root, 'dist-a'), to: site, now: T1, fs: facadeFailingOnLockRemoval() }),
    );
    expect(publishFailure.message).toContain('could not be removed');
    expect(publishFailure.message).toContain('injected: the lock removal failed');
    expect(publishFailure.message).toContain('The next publish or prune is blocked until it is removed');
    // The error names the lock and keeps both halves of the outcome: the
    // result the run returned and the error the removal threw.
    expect(publishFailure.lockPath).toBe(join(realpathSync(root), 'site.releases.json.lock'));
    expect((publishFailure.removalError as Error).message).toBe('injected: the lock removal failed');
    expect(publishFailure.result.dryRun).toBe(false);
    expect(publishFailure.result.statePath).toBe(join(realpathSync(root), 'site.releases.json'));
    expect((publishFailure.result as PublishResult).written).toBe(8);
    // And the release itself landed.
    expect(read(INDEX_FILE)).toContain('release A');

    // The failed removal left the lock behind; take it down so the normal
    // publish below is not refused for a lock that is not a run's own.
    rmSync(lockFile(), { force: true });
    publish({ from: join(root, 'dist-b'), now: T3 });

    const pruneFailure = catchLockRemovalError(() => prune({ now: T4, keepDays: 14, fs: facadeFailingOnLockRemoval() }));
    expect(pruneFailure.lockPath).toBe(join(realpathSync(root), 'site.releases.json.lock'));
    expect((pruneFailure.result as PruneResult).pruned).toBe(2);
    expect((pruneFailure.result as PruneResult).releasesDropped).toBe(1);
    // And the prune itself landed: A's own files are gone.
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(false);
  });

  it('reports a lock that vanished during the run as a folder to check, not as a block', () => {
    distA(join(root, 'dist-a'));

    const failure = catchLockRemovalError(() =>
      publishRelease({ from: join(root, 'dist-a'), to: site, now: T1, fs: facadeWhoseLockVanishes() }),
    );
    expect(failure.lockVanished).toBe(true);
    expect((failure.removalError as NodeJS.ErrnoException).code).toBe('ENOENT');
    expect(failure.message).toContain('vanished during the run');
    expect(failure.message).toContain('check the release folder and its state file');
    expect(failure.message).not.toContain('blocked');
    expect((failure.result as PublishResult).written).toBe(8);
    expect(existsSync(lockFile())).toBe(false);
  });
});

describe('publishRelease with --adopt-existing', () => {
  it('records the earlier build as one release on a first run, so a later prune removes its own files', () => {
    writeTree(site, {
      [INDEX_FILE]: '<!doctype html><title>earlier build</title>',
      'assets/old-entry-QqWw9rTt.js': 'old entry',
      'robots.txt': 'User-agent: *\n',
    });
    distA(join(root, 'dist-a'));
    const first = publish({ from: join(root, 'dist-a'), now: T1, adoptExisting: true });

    expect(first.unknown).toBe(0);
    const state = readState();
    expect(state.releases).toHaveLength(2);
    const adopted = state.releases[0];
    expect(adopted.publishedAt).toBe(T1);
    expect(adopted.supersededAt).toBe(T1);
    expect(adopted.id).toBe(computeReleaseId(adopted.files));
    expect(adopted.files.map((file) => file.path)).toEqual(['assets/old-entry-QqWw9rTt.js', INDEX_FILE, 'robots.txt']);
    expect(state.releases[1].supersededAt).toBeNull();

    // Once the window has passed, the prune removes the files the newer
    // releases do not name and keeps the ones they share.
    const result = prune({ now: T4, keepDays: 14 });
    expect(result.pruned).toBe(2);
    expect(existsSync(join(site, 'assets/old-entry-QqWw9rTt.js'))).toBe(false);
    expect(existsSync(join(site, 'robots.txt'))).toBe(false);
    expect(read(INDEX_FILE)).toContain('release A');
    expect(read('assets/index-oFrN8pMp.js')).toBe('A entry');
    expect(readState().releases).toHaveLength(1);
  });

  it('refuses --adopt-existing when a state file is already there', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });

    expect(() => publish({ from: join(root, 'dist-b'), now: T2, adoptExisting: true })).toThrow(/already exists/);

    expect(read(INDEX_FILE)).toContain('release A');
    expect(readState().releases).toHaveLength(1);
  });

  it('refuses a hashed-name conflict before adopting or writing anything', () => {
    writeTree(site, { 'assets/index-oFrN8pMp.js': 'different bytes' });
    distA(join(root, 'dist-a'));

    expect(() => publish({ from: join(root, 'dist-a'), now: T1, adoptExisting: true })).toThrow(
      /assets\/index-oFrN8pMp\.js/,
    );

    expect(existsSync(stateFile)).toBe(false);
    expect(read('assets/index-oFrN8pMp.js')).toBe('different bytes');
  });
});

describe('isHashedName', () => {
  it('sorts real-looking names into hashed and fixed-name files', () => {
    const cases: Array<[string, boolean]> = [
      ['assets/index-oFrN8pMp.js', true],
      ['assets/frontx-shell-fill-BFSHwnBf.js', true],
      [`shared/react@19.2.4/index.${HEX64}.js`, true],
      ['mfe/x/assets/lifecycle-aw4bhpiR.js', true],
      ['mfe/x/remoteEntry.js', false],
      ['generated-packages.json', false],
      ['mfe/x/mfe-manifest.1a2b3c4d.json', false],
      ['index.html', false],
      ['frontx-mark.svg', false],
      ['mfe/x/labels/en.json', false],
      ['assets/logo.svg', false],
    ];
    for (const [rel, expected] of cases) {
      expect(isHashedName(rel), rel).toBe(expected);
    }
  });

  it('keeps missing the all-lowercase hash with no digit: the write order does not lean on the name rule', () => {
    // The known miss, kept visible on purpose: the folder rule
    // (`inHashedFolderPath`) is what puts such a file before the pointers.
    expect(isHashedName('assets/index-abcdefgh.js')).toBe(false);
    expect(inHashedFolderPath('assets/index-abcdefgh.js')).toBe(true);
    expect(inHashedFolderPath('index.html')).toBe(false);
  });
});

describe('command line', () => {
  interface RunOptions {
    cwd?: string;
  }

  function run(...args: Array<string | RunOptions>): { status: number | null; stdout: string; stderr: string } {
    const options = args.length > 0 && typeof args[args.length - 1] === 'object' ? (args.pop() as RunOptions) : {};
    const result = spawnSync(process.execPath, [SCRIPT, ...(args as string[])], { encoding: 'utf-8', ...options });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  }

  it('publishes and prints one summary line', () => {
    distA(join(root, 'dist-a'));
    const result = run('--from', join(root, 'dist-a'), '--to', site, '--now', T1);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim().split('\n')).toHaveLength(1);
    expect(result.stdout).toContain('written 8');
    expect(existsSync(stateFile)).toBe(true);
  });

  it('refuses a dist without the page, without writing anything', () => {
    writeTree(join(root, 'dist'), { [PACKAGE_LIST_FILE]: '{}' });
    const result = run('--from', join(root, 'dist'), '--to', site);

    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toContain(INDEX_FILE);
    expect(existsSync(site)).toBe(false);
    expect(existsSync(stateFile)).toBe(false);
  });

  it('refuses a dist without the package list', () => {
    writeTree(join(root, 'dist'), { [INDEX_FILE]: '<!doctype html>' });
    const result = run('--from', join(root, 'dist'), '--to', site);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(PACKAGE_LIST_FILE);
    expect(existsSync(stateFile)).toBe(false);
  });

  it('refuses the same folder and a folder inside the other', () => {
    distA(join(root, 'dist'));
    const same = run('--from', join(root, 'dist'), '--to', join(root, 'dist'));
    const inside = run('--from', join(root, 'dist'), '--to', join(root, 'dist', 'nested'));

    expect(same.status).toBe(1);
    expect(same.stderr).toContain('different folders');
    expect(inside.status).toBe(1);
    expect(existsSync(join(root, 'dist', 'nested'))).toBe(false);
  });

  it('refuses a keep-days that is not a non-negative integer', () => {
    distA(join(root, 'dist'));
    for (const keepDays of ['-1', '2.5', 'abc', '']) {
      const result = run('--from', join(root, 'dist'), '--to', site, '--keep-days', keepDays);
      expect(result.status, keepDays).toBe(1);
      expect(result.stderr).toContain('--keep-days');
      expect(existsSync(stateFile)).toBe(false);
    }
  });

  it('refuses a state file it did not write', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    writeFileSync(stateFile, '{ "releases": "someone else wrote this" }');

    const result = run('--from', join(root, 'dist-b'), '--to', site, '--now', T2);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('not written by this script');
    expect(read(INDEX_FILE)).toContain('release A');
  });

  it('refuses a now that is not an ISO time', () => {
    distA(join(root, 'dist'));
    const result = run('--from', join(root, 'dist'), '--to', site, '--now', 'not-a-time');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--now');
    expect(existsSync(stateFile)).toBe(false);
  });

  it('refuses an unknown flag and a missing value', () => {
    distA(join(root, 'dist'));
    expect(run('--from', join(root, 'dist'), '--to', site, '--force').status).toBe(1);
    expect(run('--from', join(root, 'dist'), '--to', site, '--keep-days').status).toBe(1);
  });

  it('refuses a flag token in a value position, for every option that takes a value', () => {
    distA(join(root, 'dist-a'));
    // A real file whose name starts with "--" stays reachable through a "./"
    // prefix: the guard refuses only a token that looks like another option.
    const dotted = run('--from', join(root, 'dist-a'), '--to', site, '--state', './--state-file', { cwd: root });
    expect(dotted.status).toBe(0);
    expect(existsSync(join(root, '--state-file'))).toBe(true);

    // A forgotten value must never turn the next flag into a file name: the
    // option that lacks its value is named, and nothing is written.
    for (const flag of ['--from', '--to', '--state', '--keep-days', '--now']) {
      const result = run('--from', join(root, 'dist-a'), '--to', site, flag, '--dry-run', { cwd: root });
      expect(result.status, flag).toBe(1);
      expect(result.stderr, flag).toContain(flag);
      expect(existsSync(stateFile), flag).toBe(false);
      expect(existsSync(join(root, '--dry-run')), flag).toBe(false);
    }
  });

  it('runs dry from the command line and leaves the folder absent', () => {
    distA(join(root, 'dist-a'));
    const result = run('--from', join(root, 'dist-a'), '--to', site, '--dry-run', '--now', T1);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('dry run');
    expect(existsSync(site)).toBe(false);
    expect(existsSync(stateFile)).toBe(false);
  });

  it('prunes from the command line and prints one summary line', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    publish({ from: join(root, 'dist-a'), now: T1 });
    publish({ from: join(root, 'dist-b'), now: T2 });
    const result = run('--prune', '--to', site, '--keep-days', '0', '--now', T2);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim().split('\n')).toHaveLength(1);
    expect(result.stdout).toContain('pruned release files 2');
    expect(result.stdout).toContain('releases dropped 1');
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(false);
    expect(existsSync(join(site, SHARED_UNIT))).toBe(true);
  });

  it('refuses --prune together with --from', () => {
    distA(join(root, 'dist-a'));
    mkdirSync(site, { recursive: true });
    const result = run('--prune', '--to', site, '--from', join(root, 'dist-a'));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--prune');
    expect(existsSync(stateFile)).toBe(false);
  });

  it('refuses --prune without a state file, without deleting anything', () => {
    distA(join(root, 'dist-a'));
    writeTree(site, { [INDEX_FILE]: '<!doctype html><title>hand made</title>' });
    const result = run('--prune', '--to', site);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('does not exist');
    expect(read(INDEX_FILE)).toContain('hand made');
    expect(existsSync(stateFile)).toBe(false);
  });

  /**
   * Runs the script as the CLI with one injected failure: the lock file
   * cannot be removed. The injection is a preload module, because the
   * facade cannot be handed to a spawned process: it patches
   * `fs.unlinkSync` for `.lock` paths only, so every other removal the run
   * makes still lands. The preload also records the order the CLI printed
   * to stdout and stderr, so a test can check the summary precedes the
   * warning.
   */
  function runWithFailingLockRemoval(...args: string[]): { status: number | null; stdout: string; stderr: string; printedOrder: string } {
    return runWithLockRemoval("    throw new Error('injected: the lock removal failed');", args);
  }

  /** The CLI run whose lock is gone at removal: the preload removes it once before the real removal. */
  function runWithVanishingLock(...args: string[]): { status: number | null; stdout: string; stderr: string; printedOrder: string } {
    return runWithLockRemoval('    unlink(path);', args);
  }

  function runWithLockRemoval(
    onLock: string,
    args: string[],
  ): { status: number | null; stdout: string; stderr: string; printedOrder: string } {
    const preload = join(root, 'fail-lock-removal.preload.cjs');
    const printedOrder = join(root, 'print-order.log');
    writeFileSync(
      preload,
      [
        "const fs = require('node:fs');",
        'const mark = (stream) => fs.appendFileSync(process.env.LOCK_REMOVAL_PRINT_ORDER, stream + "\\n");',
        'const log = console.log.bind(console);',
        'const error = console.error.bind(console);',
        'console.log = (...a) => { mark("log"); log(...a); };',
        'console.error = (...a) => { mark("error"); error(...a); };',
        'const unlink = fs.unlinkSync;',
        'fs.unlinkSync = (path, ...rest) => {',
        '  if (String(path).endsWith(".lock")) {',
        onLock,
        '  }',
        '  return unlink(path, ...rest);',
        '};',
        '',
      ].join('\n'),
    );
    const result = spawnSync(process.execPath, ['--require', preload, SCRIPT, ...args], {
      encoding: 'utf-8',
      env: { ...process.env, LOCK_REMOVAL_PRINT_ORDER: printedOrder },
    });
    return {
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      printedOrder: readFileSync(printedOrder, 'utf-8'),
    };
  }

  it('prints the publish summary, then the lock warning, and exits non-zero when only the lock removal fails', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    expect(run('--from', join(root, 'dist-a'), '--to', site, '--now', T1).status).toBe(0);

    const result = runWithFailingLockRemoval('--from', join(root, 'dist-b'), '--to', site, '--now', T2);

    expect(result.status).toBe(1);
    // The operation's summary comes out first, so the operator sees the
    // release landed, and the warning about the lock follows it.
    expect(result.stdout).toContain('published release');
    expect(result.printedOrder).toBe('log\nerror\n');
    expect(result.stderr).toContain(join(realpathSync(root), 'site.releases.json.lock'));
    expect(result.stderr).toContain('could not be removed');
    expect(result.stderr).toContain('injected: the lock removal failed');
    expect(result.stderr).toContain('The next publish or prune is blocked until it is removed');
    // The release itself landed, and the lock that could not be removed is still there.
    expect(read(INDEX_FILE)).toContain('release B');
    expect(existsSync(`${stateFile}.lock`)).toBe(true);
  });

  it('prints the summary, then says the lock vanished and the folder needs checking, and exits non-zero', () => {
    distA(join(root, 'dist-a'));

    const result = runWithVanishingLock('--from', join(root, 'dist-a'), '--to', site, '--now', T1);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('published release');
    expect(result.printedOrder).toBe('log\nerror\n');
    expect(result.stderr).toContain('vanished during the run');
    expect(result.stderr).toContain('check the release folder and its state file');
    expect(result.stderr).not.toContain('blocked');
    expect(existsSync(`${stateFile}.lock`)).toBe(false);
  });

  it('prints the prune summary, then the lock warning, and exits non-zero when only the lock removal fails', () => {
    distA(join(root, 'dist-a'));
    distB(join(root, 'dist-b'));
    expect(run('--from', join(root, 'dist-a'), '--to', site, '--now', T1).status).toBe(0);
    expect(run('--from', join(root, 'dist-b'), '--to', site, '--now', T2).status).toBe(0);

    const result = runWithFailingLockRemoval('--prune', '--to', site, '--keep-days', '0', '--now', T3);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('pruned release files 2');
    expect(result.stdout).toContain('releases dropped 1');
    expect(result.printedOrder).toBe('log\nerror\n');
    expect(result.stderr).toContain(join(realpathSync(root), 'site.releases.json.lock'));
    expect(result.stderr).toContain('could not be removed');
    expect(result.stderr).toContain('injected: the lock removal failed');
    expect(result.stderr).toContain('The next publish or prune is blocked until it is removed');
    // The prune itself landed: A's own files are gone, and the lock that
    // could not be removed is still there.
    expect(existsSync(join(site, 'assets/index-oFrN8pMp.js'))).toBe(false);
    expect(existsSync(`${stateFile}.lock`)).toBe(true);
  });
});
