#!/usr/bin/env node

/**
 * Publish and prune the releases of a built site over the folder a static
 * host serves, keeping the earlier releases' files (issue 134, item A1).
 *
 * Two steps, run in this order:
 *
 *   publish (`--from <built dist> --to <published folder>`) lays the new
 *   release OVER the published folder and deletes nothing. It writes only
 *   what the folder lacks or holds with different bytes, keeps every file of
 *   the earlier releases, and records what it published in a state file.
 *   Releases past the keep window stay in the state until the prune step
 *   drops them; the summary line reports how many files wait for it
 *   (`prunable N`), so the operator sees what a prune would remove.
 *
 *   prune (`--prune --to <published folder>`) deletes the files that belong
 *   only to releases superseded at least `--keep-days` ago, drops those
 *   releases from the state, and removes the folders the deletion emptied.
 *   It never touches the current release, never deletes a file the state
 *   does not know, and never deletes one whose bytes no dropped release
 *   recorded at its path.
 *
 * A built site is one folder holding two kinds of files: content-hashed files
 * (`assets/*`, `shared/**`, `mfe/<name>/assets/*`, `mfe/<name>/shared/**`) and
 * fixed-name files that point at them (`index.html`,
 * `generated-packages.json`, `mfe/<name>/remoteEntry.js`,
 * `mfe/<name>/mfe-manifest.<hash>.json`, named by the hash of its bytes, and
 * others).
 * Replacing the published folder deletes the earlier releases' hashed files,
 * so a tab opened before the release, or a stored `index.html` or manifest
 * list, asks for files that are gone. Laying the new release over the folder
 * instead keeps those files reachable.
 *
 * The order of writing matters: a reader must never see a pointer before its
 * target. Everything under a hashed folder goes first (the targets: the
 * content-hashed files and any fixed-name file an app ships through
 * `public/assets/` alike, with the folder rule, not the name rule, deciding),
 * then every other file of the release
 * (the fixed-name pointers `mfe/<name>/remoteEntry.js` and friends among
 * them), then every `mfe/<name>/mf-manifest.json` (each names its own
 * `remoteEntry.js`) and every `mfe/<name>/mfe-manifest.<hash>.json` (the bare
 * manifest the package list addresses), then `generated-packages.json`, then
 * `index.html` last. Each file is written to a temporary name in its
 * final folder and renamed into place, so a partial write is never served;
 * a file already present with the same bytes is not rewritten, so its mtime
 * (and with it every revalidation cache) stays untouched.
 *
 * The record of what the publish step published lives in a state file NEXT
 * TO the published folder (never inside it: a static server would serve it).
 * Only files the state knows about are ever deleted, so a folder that also
 * holds files put there by something else keeps them.
 *
 * One publish or prune runs over one folder at a time. Before the state is
 * read, a real run takes a lock file next to the state file
 * (`<state file>.lock`, one line: the process id and the ISO time it was
 * taken); after the run, successful or failed, the lock is removed. A run
 * that finds the lock already there is refused: either another publish or
 * prune is running over the folder, or an earlier run died and left the
 * file behind, and once no step is running it can be removed by hand. The
 * script never removes the lock by itself. When the lock cannot be removed
 * after a run that succeeded, the CLI still prints the run's summary line,
 * then reports the lock file that is left and exits non-zero: the next
 * publish or prune is blocked until the file is removed. When the lock is
 * already gone at removal, the CLI reports that it vanished during the run
 * and that the release folder needs checking, and exits non-zero. A dry run takes
 * no lock and writes nothing. The publish step creates the state file's
 * folder when it is missing before it takes the lock; a prune whose state
 * file's folder is missing is refused as a prune without a state file, and
 * creates no folder.
 *
 * A first publish over a folder that already holds an earlier build may take
 * `--adopt-existing`: every file already there is recorded as one earlier
 * release, so a later prune removes the ones the newer releases do not name
 * once the keep window has passed. The flag is only allowed while no state
 * file exists yet; without it the files already there are unknown: one at a
 * path the release does not carry is never written, never deleted and never
 * recorded, one at a path the release carries is replaced when its bytes
 * differ and is then recorded. The run is refused outright when an incoming
 * content-hashed name is already in the folder with different bytes: a hashed
 * name must never change content.
 *
 * Usage:
 *   node scripts/publish-release.mjs --from <built dist> --to <published folder>
 *        [--keep-days 14] [--state <file>] [--adopt-existing] [--dry-run] [--now <ISO time, for tests>]
 *   node scripts/publish-release.mjs --prune --to <published folder>
 *        [--keep-days 14] [--state <file>] [--dry-run] [--now <ISO time, for tests>]
 *
 * The steps refuse (exit 1, one clear line, nothing written) when `--from`
 * lacks `index.html` or `generated-packages.json`, when `--from` and
 * `--to` are the same folder or one contains the other, when `--keep-days`
 * is not a non-negative integer, when the state file exists but was not
 * written by this script, when `--adopt-existing` meets a state file that is
 * already there, when the lock file of another publish or prune is still
 * there, when `--prune` runs without a state file (nothing was published by
 * this script), or when `--prune` is combined with `--from`.
 */

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The fixed-name page every release rewrites, and the last file the step writes. */
export const INDEX_FILE = 'index.html';

/** The fixed-name package list the shell fetches, written just before the page. */
export const PACKAGE_LIST_FILE = 'generated-packages.json';

/** The name of a package's served manifest: `mfe-manifest.<hash>.json`, the hash being that of its bytes. */
const SERVED_MANIFEST_NAME = /^mfe-manifest\.[0-9a-f]+\.json$/;

/** How long a superseded release keeps its files when `--keep-days` is not given. */
export const DEFAULT_KEEP_DAYS = 14;

/** The default state file sits next to the published folder, named after it. */
export const STATE_SUFFIX = '.releases.json';

/** The marker a state file carries, so a foreign file is never adopted. */
export const STATE_KIND = 'publish-release-state';

/** The state shape version this script writes and accepts. */
export const STATE_VERSION = 1;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A run that must not touch anything: the message is the one clear line the
 * CLI prints before exit 1, and no caller of this script may catch it into a
 * partial publish.
 */
class PublishError extends Error {}

/**
 * A run that landed but whose lock file could not be removed afterwards:
 * the operation's result is carried in `result`, so the CLI can still print
 * the operation's summary before it reports the lock that is still there and
 * exits non-zero. `removalError` is the error the removal threw;
 * `lockVanished` is true when it was ENOENT, a lock that another process
 * removed during the run, which the message reports instead of a block.
 */
export class LockRemovalError extends Error {
  /**
   * @param {string} lockPath
   * @param {unknown} removalError
   * @param {PublishResult | PruneResult} result
   */
  constructor(lockPath, removalError, result) {
    const removalMessage = removalError instanceof Error ? removalError.message : String(removalError);
    // ENOENT: the lock was gone before the removal, so nothing blocks the
    // next run, but something else removed it while this run held it.
    const lockVanished = /** @type {{ code?: unknown } | null} */ (removalError)?.code === 'ENOENT';
    super(
      lockVanished
        ? `The lock file ${lockPath} vanished during the run: ${removalMessage}. ` +
            'Another process removed it while this run held it, so another publish or prune may have ' +
            'run over the same folder: check the release folder and its state file before the next run.'
        : `The lock file ${lockPath} could not be removed: ${removalMessage}. ` +
            'The next publish or prune is blocked until it is removed.',
    );
    this.name = 'LockRemovalError';
    this.lockVanished = lockVanished;
    this.lockPath = lockPath;
    this.removalError = removalError;
    this.result = result;
  }
}

/**
 * @typedef {Object} FsEntry
 * @property {string} name
 * @property {'file' | 'directory' | 'symlink' | 'other'} kind
 */

/**
 * The file-system surface the publish runs through. Every call is absolute;
 * the step never builds a path the facade did not hand it first, so a test
 * can wrap one method (a failing `rename`, say) and watch the run stop
 * between two writes.
 *
 * @typedef {Object} FsFacade
 * @property {(path: string) => boolean} exists
 * @property {(path: string) => boolean} isFile
 * @property {(path: string) => Uint8Array} readFile
 * @property {(path: string, data: Uint8Array) => void} writeFile
 * @property {(path: string, data: Uint8Array) => void} writeFileExclusive Creates the file, refusing one that exists.
 * @property {(from: string, to: string) => void} rename
 * @property {(path: string) => void} mkdirRecursive
 * @property {(path: string) => FsEntry[]} listDir
 * @property {(path: string) => void} removeFile
 * @property {(path: string) => void} removeEmptyDir
 * @property {(path: string) => string} realpath
 */

/** The facade the CLI runs over: the real file system, one method per call above. */
export const nodeFs = {
  exists: (path) => existsSync(path),
  isFile: (path) => statSync(path).isFile(),
  readFile: (path) => readFileSync(path),
  writeFile: (path, data) => writeFileSync(path, data),
  writeFileExclusive: (path, data) => writeFileSync(path, data, { flag: 'wx' }),
  rename: (from, to) => renameSync(from, to),
  mkdirRecursive: (path) => mkdirSync(path, { recursive: true }),
  listDir: (path) =>
    readdirSync(path, { withFileTypes: true }).map((dirent) => ({
      name: dirent.name,
      kind: dirent.isSymbolicLink() ? 'symlink' : dirent.isDirectory() ? 'directory' : dirent.isFile() ? 'file' : 'other',
    })),
  removeFile: (path) => unlinkSync(path),
  removeEmptyDir: (path) => rmdirSync(path),
  realpath: (path) => realpathSync(path),
};

/**
 * Whether a file's name is content-addressed, by the rule the publish step
 * and its tests share: the path holds a folder named `assets` or `shared`
 * and the file name carries, after a `-` or a `.` before its extension, a
 * run of at least 8 characters of `[A-Za-z0-9_-]` with at least one digit or
 * mixed case, OR the file name carries a run of 16 or more hexadecimal
 * characters. Everything else is a fixed-name file and is simply replaced.
 *
 * The digit-or-mixed-case guard is what keeps the fixed names out:
 * `generated-packages.json` carries an 8-letter run after a `-`, but it
 * is all lowercase with no digit, and `assets/logo.svg` carries no run at
 * all after a separator.
 *
 * The rule answers the refusal only, not the write order. A real Rollup hash
 * can be all one case with no digit (`assets/index-abcdefgh.js`) and this
 * rule does miss it, so the write order goes by folder instead: everything
 * under a hashed folder (`inHashedFolderPath`) is written before the pointers,
 * recognised hash or not. The refusal stays on the name rule because a
 * fixed-name file an app ships through `public/assets/` (say
 * `assets/logo.svg`) is legitimate: it may change content between releases
 * and must stay replaceable, where a hashed name whose bytes changed means
 * a broken build.
 *
 * @param {string} relativePath A POSIX-style relative path (`assets/index-oFrN8pMp.js`).
 * @returns {boolean}
 */
export function isHashedName(relativePath) {
  const segments = relativePath.split('/');
  const base = segments[segments.length - 1];
  const inHashedFolder = inHashedFolderPath(relativePath);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  let carriesHashRun = false;
  for (const match of stem.matchAll(/[-.]([A-Za-z0-9_-]+)/g)) {
    const run = match[1];
    if (run.length < 8) continue;
    const hasDigit = /[0-9]/.test(run);
    const mixedCase = /[a-z]/.test(run) && /[A-Z]/.test(run);
    if (hasDigit || mixedCase) {
      carriesHashRun = true;
      break;
    }
  }
  const carriesHexRun = /[0-9a-fA-F]{16,}/.test(base);
  return (inHashedFolder && carriesHashRun) || carriesHexRun;
}

/**
 * Whether the path lies under a folder the build fills with content-addressed
 * names: any segment but the last is `assets` or `shared`. The write order
 * leans on this rule, not on the name rule (`isHashedName`): a hash the name
 * rule does not recognise (all one case, no digit) still belongs to the
 * hashed files and must be written before every pointer that names it, and
 * the same is true of a fixed-name file an app ships through `public/assets/`.
 *
 * @param {string} relativePath A POSIX-style relative path (`assets/index-oFrN8pMp.js`).
 * @returns {boolean}
 */
export function inHashedFolderPath(relativePath) {
  const segments = relativePath.split('/');
  return segments.slice(0, -1).some((segment) => segment === 'assets' || segment === 'shared');
}

/**
 * The id of a release: the SHA-256 of its sorted `path sha256` lines, cut to
 * the first 16 hex characters. Two folders with the same files in the same
 * places share an id, which is what makes republishing the same build a
 * no-op in the state.
 *
 * @param {Array<{ path: string, sha256: string }>} files Sorted by path.
 * @returns {string}
 */
export function computeReleaseId(files) {
  const digest = createHash('sha256');
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    digest.update(`${file.path} ${file.sha256}\n`);
  }
  return digest.digest('hex').slice(0, 16);
}

/**
 * @typedef {Object} ReleaseRecord
 * @property {string} id First 16 hex of the SHA-256 of the release's sorted `path sha256` lines.
 * @property {string} publishedAt ISO time the release was published.
 * @property {string | null} supersededAt ISO time a newer release replaced it, null for the current one.
 * @property {Array<{ path: string, sha256: string }>} files Every file of the release.
 */

/**
 * @typedef {Object} PublishResult
 * @property {string} releaseId The id the new release got.
 * @property {number} written Files the run put into the published folder.
 * @property {number} unchanged Files already there with the same bytes (left untouched, mtime kept).
 * @property {number} kept Files of superseded releases still inside the keep window.
 * @property {number} prunable Files a prune step run now with the same `--keep-days` would delete; the publish run leaves them.
 * @property {number} unknown Files the state knows nothing about, left alone.
 * @property {boolean} dryRun
 * @property {string} statePath Where the state lives (never inside the published folder).
 */

/**
 * @typedef {Object} PublishRun
 * @property {FsFacade} fs
 * @property {string} from
 * @property {string} to
 * @property {string} statePath
 * @property {boolean} dryRun
 * @property {boolean} adoptExisting
 * @property {number} keepDays
 * @property {Date} now
 */

/**
 * Lay one built dist over a published folder, keeping the earlier releases'
 * files and deleting nothing. Pure with respect to the facade it runs
 * through: the CLI passes the real file system, tests pass a wrapper around
 * it.
 *
 * @param {{
 *   from: string,
 *   to: string,
 *   keepDays?: number | string,
 *   statePath?: string,
 *   adoptExisting?: boolean,
 *   now?: string | Date,
 *   dryRun?: boolean,
 *   fs?: FsFacade,
 * }} options
 * @returns {PublishResult}
 */
export function publishRelease(options) {
  const fs = options.fs ?? nodeFs;
  const dryRun = options.dryRun === true;
  const adoptExisting = options.adoptExisting === true;
  const keepDays = normalizeKeepDays(options.keepDays);
  const now = normalizeNow(options.now);

  // Every refusal below happens before the first write, so a refused run
  // leaves the published folder's content and the state file's content as
  // they were. The lock below lives in the state file's folder and the run
  // creates that folder before it takes the lock, so a refused run can
  // still leave that folder behind; the lock file itself is removed again.
  const from = resolveExistingDir(fs, options.from, '--from');
  const to = resolveTarget(fs, options.to, '--to');
  ensureSeparate(from, to);
  requireBuiltDist(fs, from);
  const statePath = resolveStatePath(fs, options.statePath, to, from);

  // One publish or prune per target folder at a time: the lock goes up
  // before the state is read and comes down after the run, on success and
  // on any thrown error alike. A dry run takes no lock and writes nothing.
  if (dryRun) return runPublish({ fs, from, to, statePath, dryRun, adoptExisting, keepDays, now });
  const lockPath = releaseLockPath(statePath);
  // A first publish may name a state file whose folder does not exist yet;
  // the run creates it, as it did before the lock existed.
  fs.mkdirRecursive(dirname(lockPath));
  acquireReleaseLock(fs, lockPath, now);
  return withReleaseLock(fs, lockPath, () =>
    runPublish({ fs, from, to, statePath, dryRun, adoptExisting, keepDays, now }),
  );
}

/**
 * The publish run itself, over a target whose folders are resolved and whose
 * lock, when the run is real, is already held.
 *
 * @param {PublishRun} run
 * @returns {PublishResult}
 */
function runPublish(run) {
  const { fs, from, to, statePath, dryRun, adoptExisting, keepDays, now } = run;

  const stateExists = fs.exists(statePath);
  if (adoptExisting && stateExists) {
    throw new PublishError(
      `The state file ${statePath} already exists; --adopt-existing is only for a first run over a folder ` +
        'no publish of this script has recorded yet.',
    );
  }
  const state = readState(fs, statePath);

  const fromFiles = listReleaseFiles(fs, from);
  requireReleaseFiles(fromFiles, from);
  const releaseId = computeReleaseId(fromFiles.map((file) => ({ path: file.rel, sha256: file.sha256 })));
  const toBefore = fs.exists(to) ? collectTree(fs, to) : { files: [], dirs: [] };
  // The run compares only the files the new release carries against the
  // folder (the refusal, the pending set), so only those are hashed here; a
  // file the release does not carry is never read. An adopt run is the one
  // exception: it records every file already in the folder as one earlier
  // release, and that record needs every file's hash.
  const adoptApplies = adoptExisting && !stateExists;
  const releaseRels = new Set(fromFiles.map((file) => file.rel));
  const toShas = new Map(
    toBefore.files
      .filter((file) => adoptApplies || releaseRels.has(file.rel))
      .map((file) => [file.rel, sha256Of(fs, file.abs)]),
  );

  // A content-addressed name must never change content: refuse the whole run
  // and name the path, before anything is written.
  for (const file of fromFiles) {
    if (!isHashedName(file.rel)) continue;
    const there = toShas.get(file.rel);
    if (there !== undefined && there !== file.sha256) {
      throw new PublishError(
        `The content-addressed name ${file.rel} already exists in the published folder with different bytes; ` +
          'a hashed name must never change content. Rebuild, or fix the published folder by hand.',
      );
    }
  }

  // A first run over a folder that already holds an earlier build may record
  // what is there as one earlier release, so a later prune removes the files
  // the newer releases do not name once the keep window has passed. The
  // record is superseded at this run's time: the new release replaces it
  // immediately. Symlinks are invisible to the walk, so only plain files are
  // adopted.
  const adoptRecords = [];
  if (adoptExisting && !stateExists && toBefore.files.length > 0) {
    const files = toBefore.files
      .map((file) => ({ path: file.rel, sha256: toShas.get(file.rel) ?? sha256Of(fs, file.abs) }))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    adoptRecords.push({
      id: computeReleaseId(files),
      publishedAt: now.toISOString(),
      supersededAt: now.toISOString(),
      files,
    });
  }

  const releasePaths = new Set(fromFiles.map((file) => file.rel));
  const knownPaths = new Set();
  for (const record of [...state.releases, ...adoptRecords]) {
    for (const file of record.files) knownPaths.add(file.path);
  }
  const unknownCount = toBefore.files.filter((file) => !releasePaths.has(file.rel) && !knownPaths.has(file.rel)).length;

  // Files the folder already holds with the same bytes are not rewritten, so
  // their mtime stays and caches keep validating them.
  const pending = fromFiles.filter((file) => toShas.get(file.rel) !== file.sha256);
  const unchanged = fromFiles.length - pending.length;
  // Five ranks, by folder rather than by the name rule: everything under a
  // hashed folder goes first (the targets: a recognised hash, a hash the name
  // rule misses, and a fixed-name file the app ships there alike), then every
  // other file of the release (the remaining fixed-name pointers among them),
  // then every `mf-manifest.json` (each names its own `remoteEntry.js`, which
  // is a fixed-name file of the rank before) and every `mfe-manifest.<hash>.json`
  // (the bare manifest a record of the package list addresses; within the rank
  // the paths sort), then the package list, then the page last. The refusal of a
  // changing hashed name stays on the name rule alone, so a fixed-name file
  // under `assets/` stays replaceable.
  const writeRank = (rel) => {
    if (rel === INDEX_FILE) return 4;
    if (rel === PACKAGE_LIST_FILE) return 3;
    if (basename(rel) === 'mf-manifest.json' || SERVED_MANIFEST_NAME.test(basename(rel))) return 2;
    return isHashedName(rel) || inHashedFolderPath(rel) ? 0 : 1;
  };
  pending.sort((a, b) => writeRank(a.rel) - writeRank(b.rel) || (a.rel < b.rel ? -1 : 1));

  // The state after this run: every earlier release stays in it, releases
  // past the keep window included, until the prune step drops them.
  const nextRecords = planRecords([...state.releases, ...adoptRecords], fromFiles, releaseId, now.toISOString());
  // What a prune step run now, with the same `--keep-days`, would delete:
  // the files of releases superseded at least this long ago, minus the ones
  // the current release or a release still inside the window also names.
  const keepMs = keepDays * DAY_MS;
  const keptPaths = new Set();
  for (const record of nextRecords) {
    const insideWindow = record.supersededAt === null || now.getTime() - Date.parse(record.supersededAt) < keepMs;
    if (!insideWindow) continue;
    for (const file of record.files) keptPaths.add(file.path);
  }

  if (!dryRun) {
    if (!fs.exists(to)) fs.mkdirRecursive(to);
    const ownDirs = new Set(toBefore.dirs.map((dir) => dir.abs));
    ownDirs.add(to);
    const createdDirs = new Set();
    // The order is the contract: the hashed files first, then every other
    // file, then every `mf-manifest.json` and `mfe-manifest.<hash>.json`, then the package list, then
    // the page, so a reader never sees a pointer before its target.
    for (const file of pending) writeIntoPlace(fs, from, to, file, ownDirs, createdDirs);
    writeState(fs, statePath, { kind: STATE_KIND, version: STATE_VERSION, releases: nextRecords });
  }

  const afterFiles = dryRun ? toBefore.files : collectTree(fs, to).files;
  const keptRels = [];
  const prunableRels = [];
  for (const file of afterFiles) {
    if (releasePaths.has(file.rel) || !knownPaths.has(file.rel)) continue;
    if (keptPaths.has(file.rel)) keptRels.push(file.rel);
    else prunableRels.push(file.rel);
  }

  return {
    releaseId,
    written: pending.length,
    unchanged,
    kept: keptRels.length,
    prunable: prunableRels.length,
    unknown: unknownCount,
    dryRun,
    statePath,
  };
}

/** The one summary line the CLI prints for a publish run, real or dry. */
export function formatSummary(result) {
  const label = result.dryRun ? 'dry run' : 'published';
  return (
    `${label} release ${result.releaseId}: written ${result.written}, unchanged ${result.unchanged}, ` +
    `kept from earlier releases ${result.kept}, prunable ${result.prunable}, unknown ${result.unknown} ` +
    `(state ${result.statePath})`
  );
}

/**
 * @typedef {Object} PruneResult
 * @property {number} pruned Files deleted because they belong only to releases past the keep window.
 * @property {number} releasesDropped Releases the state lost.
 * @property {number} kept Files of the current release and of releases still inside the window.
 * @property {number} unknown Files the state knows nothing about, left alone.
 * @property {boolean} dryRun
 * @property {string} statePath Where the state lives (never inside the published folder).
 */

/**
 * The second step, run after a publish: delete the files that belong only to
 * releases superseded at least `--keep-days` ago, drop those releases from
 * the state, and remove the folders the deletion emptied. A file is deleted
 * only when its path is known, no kept release names it, and its current
 * bytes are the bytes one of the dropped releases recorded for that path:
 * a file whose bytes no dropped record holds was put there by something
 * else, so it stays and is reported as unknown. Only the files that pass the
 * path test are hashed, never the whole tree. Pure with respect
 * to the facade it runs through, like `publishRelease`.
 *
 * Like the publish step, the prune takes the target's lock file (next to the
 * state file) before it reads the state and releases it after the run, so a
 * publish and a prune never work one folder over at the same time: the two
 * steps writing the last-writer-wins record alongside each other would leave
 * the folder and the record disagreeing. A dry run takes no lock and writes
 * nothing.
 *
 * @param {{
 *   to: string,
 *   keepDays?: number | string,
 *   statePath?: string,
 *   now?: string | Date,
 *   dryRun?: boolean,
 *   fs?: FsFacade,
 * }} options
 * @returns {PruneResult}
 */
export function pruneReleases(options) {
  if (options.from !== undefined) {
    throw new PublishError('--prune takes only --to; --from belongs to the publish step.');
  }
  const fs = options.fs ?? nodeFs;
  const dryRun = options.dryRun === true;
  const keepDays = normalizeKeepDays(options.keepDays);
  const now = normalizeNow(options.now);

  // The refusals happen before the first deletion, so a refused run leaves
  // the published folder and the state exactly as they were.
  const to = resolveExistingDir(fs, options.to, '--to');
  const statePath = resolveStatePath(fs, options.statePath, to);

  // The lock comes up before the state is read and comes down after the
  // run, on success and on any thrown error alike. A dry run takes no lock
  // and writes nothing.
  if (dryRun) return runPrune({ fs, to, statePath, dryRun, keepDays, now });
  const lockPath = releaseLockPath(statePath);
  // With the state file's folder missing, the state file cannot exist
  // either, so the prune is refused here, before any read, and without the
  // lock, so nothing runs unlocked.
  if (!fs.exists(dirname(lockPath))) throw missingStateRefusal(statePath);
  acquireReleaseLock(fs, lockPath, now);
  return withReleaseLock(fs, lockPath, () => runPrune({ fs, to, statePath, dryRun, keepDays, now }));
}

/**
 * The refusal a prune meets when the state file is not there: this script has
 * published nothing yet, so there is nothing to prune.
 *
 * @param {string} statePath
 * @returns {PublishError}
 */
function missingStateRefusal(statePath) {
  return new PublishError(
    `The state file ${statePath} does not exist, so nothing was published by this script yet and there is nothing to prune.`,
  );
}

/**
 * The prune run itself, over a target whose folder is resolved and whose
 * lock, when the run is real, is already held.
 *
 * @param {{ fs: FsFacade, to: string, statePath: string, dryRun: boolean, keepDays: number, now: Date }} run
 * @returns {PruneResult}
 */
function runPrune(run) {
  const { fs, to, statePath, dryRun, keepDays, now } = run;

  if (!fs.exists(statePath)) {
    throw missingStateRefusal(statePath);
  }
  const state = readState(fs, statePath);

  const keepMs = keepDays * DAY_MS;
  const keptRecords = [];
  const droppedRecords = [];
  for (const record of state.releases) {
    const age = record.supersededAt === null ? -1 : now.getTime() - Date.parse(record.supersededAt);
    (record.supersededAt === null || age < keepMs ? keptRecords : droppedRecords).push(record);
  }
  const keptPaths = new Set();
  const knownPaths = new Set();
  for (const record of state.releases) {
    for (const file of record.files) knownPaths.add(file.path);
  }
  for (const record of keptRecords) {
    for (const file of record.files) keptPaths.add(file.path);
  }

  const tree = collectTree(fs, to);
  const emptyBefore = new Set(tree.dirs.filter((dir) => fs.listDir(dir.abs).length === 0).map((dir) => dir.abs));
  // A file the state does not know stays, and so does one a kept release
  // (the current one included) still names. What is left after that is only
  // a candidate: it is deleted when its bytes are the bytes one of the
  // dropped releases recorded for its path, and stays - counted as unknown -
  // when they are not, because then something else put it there after the
  // publish. Only the candidates are hashed, never the whole tree, so a dry
  // run reports the same numbers a real run would.
  const droppedShas = new Map();
  for (const record of droppedRecords) {
    for (const file of record.files) {
      const shas = droppedShas.get(file.path) ?? new Set();
      shas.add(file.sha256);
      droppedShas.set(file.path, shas);
    }
  }
  const candidates = tree.files.filter((file) => knownPaths.has(file.rel) && !keptPaths.has(file.rel));
  const doomed = [];
  let strayCandidates = 0;
  for (const file of candidates) {
    const recorded = droppedShas.get(file.rel);
    if (recorded !== undefined && recorded.has(sha256Of(fs, file.abs))) doomed.push(file);
    else strayCandidates += 1;
  }

  if (!dryRun) {
    for (const file of doomed) fs.removeFile(file.abs);
    removeEmptiedDirs(fs, to, doomed, emptyBefore);
    writeState(fs, statePath, { kind: STATE_KIND, version: STATE_VERSION, releases: keptRecords });
  }

  return {
    pruned: doomed.length,
    releasesDropped: droppedRecords.length,
    kept: tree.files.filter((file) => keptPaths.has(file.rel)).length,
    unknown: tree.files.filter((file) => !knownPaths.has(file.rel)).length + strayCandidates,
    dryRun,
    statePath,
  };
}

/** The one summary line the CLI prints for a prune run, real or dry. */
export function formatPruneSummary(result) {
  const label = result.dryRun ? 'dry run, ' : '';
  return (
    `${label}pruned release files ${result.pruned}, releases dropped ${result.releasesDropped}, ` +
    `kept ${result.kept}, unknown ${result.unknown} (state ${result.statePath})`
  );
}

/** The folder a release file lands in, built from the POSIX-style relative path. */
function underRoot(root, rel) {
  return join(root, ...rel.split('/'));
}

/** A path with symlinks resolved, or the path itself when it cannot be resolved. */
function realPathOrSelf(fs, target) {
  try {
    return fs.realpath(target);
  } catch {
    return target;
  }
}

function resolveExistingDir(fs, path, label) {
  if (typeof path !== 'string' || path.length === 0) {
    throw new PublishError(`${label} is required: the folder to publish from or into.`);
  }
  if (!fs.exists(path)) {
    throw new PublishError(`${label} ${path} does not exist.`);
  }
  return fs.realpath(path);
}

/**
 * The published folder may be created by the run, so it is resolved without
 * requiring it to exist. A folder that is there gets its real path; one that
 * is not gets its nearest existing ancestor's real path plus the missing
 * tail, so the containment checks below compare the same spellings a later
 * run would resolve to (a parent behind a symlink, say `/var` for
 * `/private/var`).
 */
function resolveTarget(fs, path, label) {
  if (typeof path !== 'string' || path.length === 0) {
    throw new PublishError(`${label} is required: the folder to publish from or into.`);
  }
  return resolveThroughExistingAncestor(fs, resolve(path));
}

/** Resolve a path through its nearest existing ancestor; anything else comes back as resolved. */
function resolveThroughExistingAncestor(fs, absolute) {
  if (fs.exists(absolute)) return fs.realpath(absolute);
  const segments = absolute.split(sep).filter(Boolean);
  for (let count = segments.length - 1; count >= 1; count--) {
    const candidate = join(sep, ...segments.slice(0, count));
    if (fs.exists(candidate)) return join(fs.realpath(candidate), ...segments.slice(count));
  }
  return absolute;
}

/** Neither folder may be the other or live inside it: a publish would eat its own source. */
function ensureSeparate(from, to) {
  const inside = (a, b) => a === b || a.startsWith(b + sep);
  if (inside(from, to) || inside(to, from)) {
    throw new PublishError(`--from and --to must be different folders, and neither may contain the other (${from}, ${to}).`);
  }
}

/** A folder without the page or the package list is not a built dist. */
function requireBuiltDist(fs, from) {
  for (const name of [INDEX_FILE, PACKAGE_LIST_FILE]) {
    const file = join(from, name);
    if (!fs.exists(file) || !fs.isFile(file)) {
      throw new PublishError(`--from ${from} lacks ${name}; publish a folder the build step produced.`);
    }
  }
}

/**
 * The page and the package list must be plain files of the release the
 * walk brought back, before anything is written. The check above stats, and a
 * stat follows a symlink, while the walk skips symlinks: a `--from` whose
 * `index.html` is a link to a regular file would pass there and publish
 * without the file at all, so the walk's list is the one that decides.
 */
function requireReleaseFiles(fromFiles, from) {
  for (const name of [INDEX_FILE, PACKAGE_LIST_FILE]) {
    if (!fromFiles.some((file) => file.rel === name)) {
      throw new PublishError(
        `--from ${from} holds ${name} only as a symlink, and a symlink does not count as a release file; ` +
          'publishing would leave the site without it. Publish a folder the build step produced.',
      );
    }
  }
}

/**
 * Where the state file lives. The path is refused inside the published folder
 * (a static server would serve it) and, when the caller publishes (passes
 * `--from`), inside that folder too: the publish walk would list the record
 * as a release file and publish it over itself. The prune step passes no
 * `--from`, so its check stays conditional on the argument.
 */
function resolveStatePath(fs, statePath, to, from) {
  const resolved =
    typeof statePath === 'string' && statePath.length > 0
      ? resolveThroughExistingAncestor(fs, resolve(statePath))
      : join(dirname(to), `${basename(to)}${STATE_SUFFIX}`);
  const finalPath = realPathOrSelf(fs, resolved);
  if (finalPath === to || finalPath.startsWith(to + sep)) {
    throw new PublishError(`The state file ${finalPath} must live outside the published folder: a static server would serve it.`);
  }
  if (from !== undefined && (finalPath === from || finalPath.startsWith(from + sep))) {
    throw new PublishError(`The state file ${finalPath} must live outside the built dist: the publish walk would record it as a release file.`);
  }
  return finalPath;
}

/** `--keep-days` takes a non-negative integer; anything else refuses the run. */
function normalizeKeepDays(raw) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_KEEP_DAYS;
  const text = String(raw);
  if (!/^\d+$/.test(text)) {
    throw new PublishError(`--keep-days must be a non-negative integer, got "${text}".`);
  }
  return Number(text);
}

/** `--now` pins the clock for tests; an unparsable time refuses the run. */
function normalizeNow(raw) {
  if (raw === undefined || raw === null || raw === '') return new Date();
  const parsed = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new PublishError(`--now must be an ISO time, got "${String(raw)}".`);
  }
  return parsed;
}

/** Every file of the release, hashed, sorted by relative path; the release id comes from this list. */
function listReleaseFiles(fs, from) {
  const files = collectTree(fs, from).files.map((file) => ({ ...file, sha256: sha256Of(fs, file.abs) }));
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return files;
}

function sha256Of(fs, path) {
  return createHash('sha256').update(fs.readFile(path)).digest('hex');
}

/**
 * Walk a folder depth-first. Symlinks are neither followed nor reported: the
 * step must never read, write or delete through one, so a link inside the
 * published folder is simply invisible to it.
 *
 * @returns {{ files: Array<{ rel: string, abs: string }>, dirs: Array<{ rel: string, abs: string }> }}
 */
function collectTree(fs, root) {
  const files = [];
  const dirs = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.listDir(dir)) {
      const abs = join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.kind === 'directory') {
        dirs.push({ rel, abs });
        walk(abs, rel);
      } else if (entry.kind === 'file') {
        files.push({ rel, abs });
      }
    }
  };
  walk(root, '');
  return { files, dirs };
}

/**
 * The state after the run: the previously current release superseded at this
 * run's time, the new release current. A record of the same release id (the
 * same build published again) is dropped and re-entered with the fresh
 * publish time, so the state never lists an id twice.
 *
 * @param {ReleaseRecord[]} previous
 * @param {Array<{ rel: string, sha256: string }>} fromFiles Sorted by rel.
 * @param {string} releaseId
 * @param {string} publishedAt
 * @returns {ReleaseRecord[]}
 */
function planRecords(previous, fromFiles, releaseId, publishedAt) {
  const rest = previous.filter((record) => record.id !== releaseId);
  const history = rest.filter((record) => record.supersededAt !== null);
  const current = rest.find((record) => record.supersededAt === null);
  const superseded = current ? { ...current, supersededAt: publishedAt } : null;
  const files = fromFiles.map((file) => ({ path: file.rel, sha256: file.sha256 }));
  return [
    ...history,
    ...(superseded ? [superseded] : []),
    { id: releaseId, publishedAt, supersededAt: null, files },
  ];
}

/**
 * Write one release file into the published folder: a temporary name in the
 * destination folder, then a same-folder rename into place.
 */
function writeIntoPlace(fs, from, to, file, ownDirs, createdDirs) {
  const dest = underRoot(to, file.rel);
  const dir = dirname(dest);
  const bytes = fs.readFile(underRoot(from, file.rel));
  ensureOwnDirectory(fs, to, dir, ownDirs, createdDirs);
  // The temporary name sits in the destination folder, so the rename is a
  // same-folder atomic move and never leaves a half-written file in place.
  const temp = join(dir, `.${basename(dest)}.publish-${process.pid}-${writeSequence++}.tmp`);
  fs.writeFile(temp, bytes);
  try {
    fs.rename(temp, dest);
  } catch (err) {
    try {
      fs.removeFile(temp);
    } catch {
      // The rename failure is the one worth reporting.
    }
    throw err;
  }
}

/**
 * Make sure the folder a file lands in is a plain directory under the
 * published folder: one the walk saw, one this run created, or one it creates
 * now. A symlink standing where a folder should be would carry the write
 * outside `--to`, so the run refuses instead of following it.
 */
function ensureOwnDirectory(fs, to, dir, ownDirs, createdDirs) {
  const parts = relative(to, dir).split(sep).filter(Boolean);
  let current = to;
  for (const part of parts) {
    current = join(current, part);
    if (ownDirs.has(current) || createdDirs.has(current)) continue;
    const entry = fs.listDir(dirname(current)).find((candidate) => candidate.name === part);
    if (entry && entry.kind !== 'directory') {
      throw new PublishError(
        `The published folder holds ${current} where a folder is needed, and it is not a plain directory; ` +
          'the run refuses to write through it.',
      );
    }
    if (!entry) {
      fs.mkdirRecursive(current);
      createdDirs.add(current);
    } else {
      ownDirs.add(current);
    }
  }
}

let writeSequence = 0;

/**
 * Remove the folders the prune emptied: only folders that held a file the
 * prune deleted, walking up while they are empty, and never the published
 * folder itself. A folder that was already empty before the prune stays, and
 * so does one that still holds something (an unknown file, say) or that
 * cannot be removed.
 *
 * @param {FsFacade} fs
 * @param {string} root The published folder.
 * @param {Array<{ abs: string }>} deletedFiles The files this prune removed.
 * @param {Set<string>} emptyBefore Absolute folders that were empty before the prune ran.
 */
function removeEmptiedDirs(fs, root, deletedFiles, emptyBefore) {
  const candidates = new Set();
  for (const file of deletedFiles) {
    let dir = dirname(file.abs);
    while (dir.startsWith(root + sep)) {
      candidates.add(dir);
      dir = dirname(dir);
    }
  }
  const ordered = [...candidates].sort((a, b) => b.split(sep).length - a.split(sep).length);
  for (const dir of ordered) {
    if (emptyBefore.has(dir)) continue;
    let entries;
    try {
      entries = fs.listDir(dir);
    } catch {
      continue;
    }
    if (entries.length > 0) continue;
    try {
      fs.removeEmptyDir(dir);
    } catch {
      // Not removable: keeping it is always safe.
    }
  }
}

/** The lock file sits beside the state file, which it names. */
function releaseLockPath(statePath) {
  return `${statePath}.lock`;
}

/**
 * Takes the target's lock: the file is created exclusively, so a second run
 * over the same target fails the create and is refused with the lock file's
 * own content in the message. There is no automatic stale-lock removal: a
 * lock left by a run that died is removed by hand, once nothing is running.
 *
 * @param {FsFacade} fs
 * @param {string} lockPath
 * @param {Date} now The run's pinned time, which the lock line carries.
 */
function acquireReleaseLock(fs, lockPath, now) {
  try {
    fs.writeFileExclusive(lockPath, new TextEncoder().encode(`${process.pid} ${now.toISOString()}\n`));
  } catch (error) {
    // Only a lock that is there means another run; any other failure of the
    // create (a missing folder, no permission) surfaces as it is.
    if (!fs.exists(lockPath)) throw error;
    let content = '';
    try {
      content = new TextDecoder().decode(fs.readFile(lockPath)).trim();
    } catch {
      // The lock's content stays unknown; the refusal does not need it.
    }
    throw new PublishError(
      `The lock file ${lockPath} already exists` +
        (content ? ` ("${content}")` : '') +
        ': another publish or prune is running over this folder, or an earlier run died and left the file ' +
        'behind. Once you are certain no publish or prune is running, remove the file by hand and run again.',
    );
  }
}

/**
 * Runs one step under the target's lock and removes the lock after the run,
 * successful or failed, always. The run's own outcome wins: when the removal
 * fails too, its error is raised only over a run that succeeded, as a
 * `LockRemovalError` that carries the run's result, and is dropped when the
 * run itself threw, whose error the caller sees instead.
 *
 * @param {FsFacade} fs
 * @param {string} lockPath
 * @param {() => PublishResult | PruneResult} run
 * @returns {PublishResult | PruneResult}
 * @throws {LockRemovalError} Over a run that succeeded but whose lock could not be removed.
 */
function withReleaseLock(fs, lockPath, run) {
  let result;
  let runError;
  let runFailed = false;
  try {
    result = run();
  } catch (error) {
    runFailed = true;
    runError = error;
  }
  try {
    fs.removeFile(lockPath);
  } catch (removalError) {
    // A failed removal is reported only when the run itself succeeded: its
    // error must not bury the error the run threw. The flag and not the
    // error value answers, since a run may throw a falsy one (`undefined`).
    // The error carries the run's result so the caller can report what the
    // operation did before it reports the lock that is still there.
    if (!runFailed) throw new LockRemovalError(lockPath, removalError, result);
  }
  if (runFailed) throw runError;
  return result;
}

function readState(fs, statePath) {
  if (!fs.exists(statePath)) {
    return { kind: STATE_KIND, version: STATE_VERSION, releases: [] };
  }
  let parsed;
  try {
    // The facade hands back bytes, and a plain Uint8Array has no utf-8
    // decoding, so the text is decoded here, for a Buffer and for any other
    // Uint8Array alike.
    parsed = JSON.parse(new TextDecoder().decode(fs.readFile(statePath)));
  } catch {
    throw new PublishError(
      `The state file ${statePath} is not valid JSON, so it was not written by this script. Move it away and run again.`,
    );
  }
  if (!isStateShape(parsed)) {
    throw new PublishError(
      `The state file ${statePath} was not written by this script (expected kind "${STATE_KIND}", ` +
        `version ${STATE_VERSION} and a list of releases). Move it away and run again.`,
    );
  }
  return parsed;
}

/**
 * Whether the parsed file is a state this script wrote: the marker kind and
 * version, and one well-formed record per release with paths that stay under
 * the published folder. Anything else refuses the run, because appending to
 * a foreign file would let the next run delete files it does not understand.
 */
function isStateShape(parsed) {
  if (typeof parsed !== 'object' || parsed === null) return false;
  if (parsed.kind !== STATE_KIND || parsed.version !== STATE_VERSION) return false;
  if (!Array.isArray(parsed.releases)) return false;
  return parsed.releases.every(
    (record) =>
      typeof record === 'object' &&
      record !== null &&
      typeof record.id === 'string' &&
      /^[0-9a-f]{16}$/.test(record.id) &&
      isIsoTime(record.publishedAt) &&
      (record.supersededAt === null || isIsoTime(record.supersededAt)) &&
      Array.isArray(record.files) &&
      record.files.every(
        (file) =>
          typeof file === 'object' &&
          file !== null &&
          typeof file.path === 'string' &&
          file.path.length > 0 &&
          !file.path.startsWith('/') &&
          !file.path.split('/').includes('..') &&
          typeof file.sha256 === 'string' &&
          /^[0-9a-f]{64}$/.test(file.sha256),
      ),
  );
}

function isIsoTime(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function writeState(fs, statePath, state) {
  fs.mkdirRecursive(dirname(statePath));
  const temp = `${statePath}.${process.pid}.tmp`;
  fs.writeFile(temp, new TextEncoder().encode(`${JSON.stringify(state, null, 2)}\n`));
  try {
    fs.rename(temp, statePath);
  } catch (err) {
    try {
      fs.removeFile(temp);
    } catch {
      // The rename failure is the one worth reporting.
    }
    throw err;
  }
}

/**
 * Whether this module is the file node was told to run: the same rule as
 * `scripts/lib/entry-point.ts`, restated here because a plain `.mjs` run by
 * bare node cannot import that TypeScript helper.
 */
function isEntryPoint(moduleUrl) {
  const invokedPath = process.argv[1];
  if (invokedPath === undefined) return false;
  const realOrSelf = (target) => {
    try {
      return realpathSync(target);
    } catch {
      return target;
    }
  };
  return realOrSelf(resolve(invokedPath)) === realOrSelf(fileURLToPath(moduleUrl));
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = {};
  const takeValue = (flag, values, index) => {
    const value = values[index + 1];
    if (value === undefined || value === '') {
      throw new PublishError(`${flag} needs a value; see the header of scripts/publish-release.mjs for the usage.`);
    }
    // A forgotten value would otherwise swallow the next flag as its file
    // name (`--state --dry-run` would publish for real into a file called
    // `--dry-run`). A real file whose name starts with `--` is still
    // reachable through a `./` prefix.
    if (value.startsWith('--')) {
      throw new PublishError(
        `${flag} needs a value, and "${value}" looks like another option instead. ` +
          'A file whose name starts with "--" can be passed with a "./" prefix.',
      );
    }
    return value;
  };
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    switch (flag) {
      case '--from':
        args.from = takeValue(flag, argv, index++);
        break;
      case '--to':
        args.to = takeValue(flag, argv, index++);
        break;
      case '--keep-days':
        args.keepDays = takeValue(flag, argv, index++);
        break;
      case '--state':
        args.statePath = takeValue(flag, argv, index++);
        break;
      case '--now':
        args.now = takeValue(flag, argv, index++);
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--prune':
        args.prune = true;
        break;
      case '--adopt-existing':
        args.adoptExisting = true;
        break;
      case '--help':
        args.help = true;
        break;
      default:
        throw new PublishError(`Unknown argument ${flag}; see the header of scripts/publish-release.mjs for the usage.`);
    }
  }
  if (args.help) return args;
  if (args.prune) {
    if (args.from !== undefined) {
      throw new PublishError('--prune takes only --to; --from belongs to the publish step.');
    }
    if (args.to === undefined) {
      throw new PublishError('--prune needs --to <published folder>.');
    }
    if (args.adoptExisting) {
      throw new PublishError('--adopt-existing belongs to the publish step; --prune takes only --to.');
    }
    return args;
  }
  if (args.from === undefined || args.to === undefined) {
    throw new PublishError('Both --from <built dist> and --to <published folder> are required.');
  }
  return args;
}

if (isEntryPoint(import.meta.url)) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log(
        'Usage:\n' +
          '  node scripts/publish-release.mjs --from <built dist> --to <published folder>\n' +
          '       [--keep-days 14] [--state <file>] [--adopt-existing] [--dry-run] [--now <ISO time, for tests>]\n' +
          '  node scripts/publish-release.mjs --prune --to <published folder>\n' +
          '       [--keep-days 14] [--state <file>] [--dry-run] [--now <ISO time, for tests>]',
      );
    } else if (args.prune) {
      console.log(formatPruneSummary(pruneReleases(args)));
    } else {
      console.log(formatSummary(publishRelease(args)));
    }
  } catch (err) {
    if (err instanceof LockRemovalError) {
      // The operation landed: the operator sees its summary first, then the
      // warning about the lock that is still there. The exit code stays
      // non-zero: the retained lock is an operational failure to fix by hand.
      console.log(args.prune ? formatPruneSummary(err.result) : formatSummary(err.result));
      console.error(`publish-release: ${err.message}`);
    } else {
      console.error(`publish-release: ${err instanceof Error ? err.message : String(err)}`);
    }
    process.exit(1);
  }
}
