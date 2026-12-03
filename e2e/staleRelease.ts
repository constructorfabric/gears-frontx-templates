/**
 * The two-release stand of the stale-release spec (issue 134): a built
 * release A a visitor holds, a changed release B published over or in place
 * of it, and the release B derived from A when no real second build is given.
 *
 * The derivation never builds the template. It copies release A into a temp
 * folder and renames three picked files (the host entry chunk, one screen's
 * lifecycle chunk, one boot shared unit) under fresh hashed names of the same
 * form, appending one harmless statement to each picked file first. Every
 * text file that named an old base name is rewritten, every content-hashed
 * file whose bytes the rewrite changed is renamed too, and the pass repeats
 * until no hashed file keeps changed bytes under an old name. Fixed-name
 * files (`index.html`, the manifest aggregate, `.vite/manifest.json`, the
 * screen packages' fixed files) are only rewritten, never renamed.
 *
 * Names of the form `<name>.<64 hex>.js` are NOT verified against their
 * content at load time (the shell and the MFE runtime admit fetched unit text
 * under the content hash the manifest declares and compute none), so the
 * digest a renamed unit carries in its name is computed here only to keep the
 * content-addressed shape honest.
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isHashedName } from '../template-shell/scripts/publish-release.mjs';
import { startStaleReleaseServer } from './staleReleaseServer.mjs';

/** The real publish script the `over` mode runs, unchanged. */
const PUBLISH_SCRIPT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../template-shell/scripts/publish-release.mjs');

/** The statement appended to each picked file: an empty statement and a comment. */
const PROBE_STATEMENT = '\n;// stale-release probe\n';

/** The folders the existing e2e server serves its dists from (e2e/server.mjs). */
function serveRoot(): string {
  return process.env.E2E_SERVE_ROOT
    ? resolve(process.env.E2E_SERVE_ROOT)
    : resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
}

/** Release A: the dist the existing e2e server serves, unless the env names one. */
export function defaultReleaseA(): string {
  // Real path: a dist reached through a symlink is copied as the folder it
  // is, never as the link.
  return realpathSync(process.env.STALE_RELEASE_A ?? join(serveRoot(), 'template-shell', 'dist'));
}

const TEXT_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.json', '.css']);

const isTextFile = (rel: string) => TEXT_EXTENSIONS.has(extname(rel));

/** Every file of a folder, as POSIX-style relative paths. */
function walk(root: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walk(join(root, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

const bytesEqual = (a: Buffer, b: Buffer) => a.length === b.length && a.equals(b);

/**
 * Replaces a file's bytes without opening the old file for writing: the new
 * bytes go to a fresh sibling, the old file is removed, the sibling moves
 * into place. A process that inherited a folder copied by another one can be
 * denied the in-place write of a file it does not own the create of, while a
 * fresh create and a rename stay allowed.
 */
export function rewriteFile(abs: string, bytes: Buffer): void {
  const temp = `${abs}.stale-release-rewrite`;
  writeFileSync(temp, bytes);
  rmSync(abs);
  renameSync(temp, abs);
}

/**
 * A new base name of the same form as the old one: the old hash run is
 * replaced by a digest of the new bytes, full 64 hex where the old run was a
 * full digest, its own length of hex where it was a shorter hex run (the fill
 * chunk), and a base64 token of its own length otherwise (the Vite chunk
 * hashes, mixed case or a digit, which the hashed-name rule asks for).
 */
/**
 * The hash run a chunk name carries: the last segment after a separator, long
 * enough to be one. The segments to the left (`shell-fill` in the fill
 * chunk's name) are the chunk's own name, not the hash.
 */
function lastHashRun(stem: string): string | undefined {
  const parts = stem.split(/[-.]/);
  for (let count = 1; count <= parts.length; count++) {
    const run = parts.slice(parts.length - count).join('-');
    if (run.length >= 8) return run;
  }
  return undefined;
}

function hashedBaseName(rel: string, bytes: Buffer): string {
  const base = basename(rel);
  const ext = extname(base);
  const stem = base.slice(0, base.length - ext.length);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const fullHex = /\.([0-9a-f]{64})$/.exec(stem);
  if (fullHex) return `${stem.slice(0, stem.length - fullHex[1].length)}${digest}${ext}`;
  const runMatch = lastHashRun(stem);
  if (!runMatch) throw new Error(`no hash run to rename in ${rel}`);
  const run = runMatch;
  const head = stem.slice(0, stem.length - run.length);
  if (/^[0-9a-f]+$/.test(run)) return `${head}${digest.slice(0, run.length)}${ext}`;
  for (let attempt = 0; ; attempt++) {
    const seed = attempt === 0 ? bytes : Buffer.concat([bytes, Buffer.from(`:${attempt}`)]);
    const token = createHash('sha256').update(seed).digest('base64url').slice(0, run.length);
    const mixedCase = /[a-z]/.test(token) && /[A-Z]/.test(token);
    if (/[0-9]/.test(token) || mixedCase) return `${head}${token}${ext}`;
  }
}

/**
 * Replaces one base name by another, but only where it stands alone as a file
 * name: a letter, digit, dot, dash or underscore on either side means the text
 * holds a longer name, not this one. The base names travel with their
 * extension (a rewrite renames `chunk-<hash>.js`, extension included), so the
 * dot in the lookahead never cuts a legitimate rewrite: in real references a
 * full base name is followed by a quote, a slash or the line's end, and the
 * one case where a dot does follow (`chunk-<hash>.js.map`, a source map's own
 * reference) names the map file, which the derivation never renames and which
 * must keep the old name it carries.
 */
function replaceBaseName(text: string, oldBase: string, newBase: string): string {
  const escaped = oldBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?<![A-Za-z0-9_.-])${escaped}(?![A-Za-z0-9_.-])`, 'g'), newBase);
}

/** A screen extension the built aggregate declares, with its menu order and address token. */
export interface ScreenPick {
  /** The extension id the host stamps on the menu item (`menu-item-<id>`). */
  extensionId: string;
  /** The token the address carries (`?screen=<token>`): the route without its slash. */
  token: string;
  /** The screen's lifecycle chunk, as a release-relative path. */
  chunkRel: string;
  /** The menu order the aggregate declares (the boot screen is the first item). */
  order: number;
}

interface AggregateEntry {
  id: string;
  exposeAssets?: { js?: { sync?: string[] } };
}

/**
 * The screens the built aggregate lists, in menu order: only screen-domain
 * extensions that carry `presentation`, lowest order first.
 */
export function screenPicks(releaseDir: string): ScreenPick[] {
  const aggregate = JSON.parse(readFileSync(join(releaseDir, 'generated-mfe-manifests.json'), 'utf-8')) as Array<{
    manifest: { metaData: { publicPath: string } };
    entries: AggregateEntry[];
    extensions: Array<{ id: string; domain: string; entry: string; route?: string; presentation?: { order?: number } }>;
  }>;
  const picks: ScreenPick[] = [];
  for (const pkg of aggregate) {
    const entries = new Map(pkg.entries.map((entry) => [entry.id, entry]));
    for (const extension of pkg.extensions) {
      if (!extension.domain.includes('layout.screen') || !extension.presentation) continue;
      const entry = entries.get(extension.entry);
      const chunk = entry?.exposeAssets?.js?.sync?.[0];
      if (!chunk) continue;
      picks.push({
        extensionId: extension.id,
        token: (extension.route ?? '').replace(/^\//, ''),
        chunkRel: join(pkg.manifest.metaData.publicPath, chunk),
        order: extension.presentation.order ?? 999,
      });
    }
  }
  return picks.sort((a, b) => a.order - b.order);
}

/** The host entry chunk index.html names with its high-priority module script. */
export function hostEntryChunk(releaseDir: string): string {
  const html = readFileSync(join(releaseDir, 'index.html'), 'utf-8');
  const scripts = [...html.matchAll(/<script[^>]*type="module"[^>]*>/g)].map((m) => m[0]);
  for (const tag of scripts) {
    if (!tag.includes('fetchpriority="high"')) continue;
    const src = /src="\.\/([^"]+)"/.exec(tag);
    if (src && !/frontx-shell-fill-/.test(src[1])) return src[1];
  }
  throw new Error('index.html names no host entry chunk');
}

/**
 * One boot shared unit from index.html's modulepreload list: the first whose
 * base name no other file in the release shares, so a rename of it can never
 * reach a same-named file of a screen package.
 */
export function bootUnitChunk(releaseDir: string): string {
  const html = readFileSync(join(releaseDir, 'index.html'), 'utf-8');
  const hrefs = [...html.matchAll(/<link rel="modulepreload"[^>]*href="\.\/([^"]+\.js)"/g)].map((m) => m[1]);
  const allBaseNames = walk(releaseDir).map((rel) => basename(rel));
  for (const href of hrefs) {
    if (!href.startsWith('shared/')) continue;
    const base = basename(href);
    if (allBaseNames.filter((name) => name === base).length === 1) return href;
  }
  throw new Error('index.html modulepreloads no boot unit whose base name is unique in the release');
}

/**
 * The helper's own result check: the derivation left no file of the release
 * naming a base name the release lacks. Read against release A, because the
 * built releases carry one specifier of their own that names no file (the
 * `json-schema-library` rolldown runtime path in the aggregate and one unit,
 * which the runtime resolves through the import map, never from disk). Three
 * checks:
 *
 *   1. no old base name of a rename survives in any text file;
 *   2. every hash-formed base name that resolved in release A still resolves
 *      in the release under test;
 *   3. every path token that suffix-matched a release A path still
 *      suffix-matches one (this is what keeps a same-named copy in a screen
 *      package from standing in for a renamed host unit).
 *
 * @returns {string[]} one line per problem, empty when the release is closed.
 */
export function danglingReferences(releaseA: string, releaseDir: string, renamedOldBases: string[]): string[] {
  /** Base name to the full paths that carry it, for the suffix match below. */
  const byBase = (root: string) => {
    const map = new Map<string, string[]>();
    for (const rel of walk(root)) {
      const base = basename(rel);
      const held = map.get(base);
      if (held) held.push(rel);
      else map.set(base, [rel]);
    }
    return map;
  };
  const byBaseA = byBase(releaseA);
  const byBaseB = byBase(releaseDir);
  const problems: string[] = [];
  for (const rel of walk(releaseDir)) {
    if (!isTextFile(rel)) continue;
    const text = readFileSync(join(releaseDir, rel), 'utf-8');
    for (const oldBase of renamedOldBases) {
      if (text.includes(oldBase)) problems.push(`${rel} still names ${oldBase}`);
    }
    for (const match of text.matchAll(/[\w@.\-/]+\.(?:js|mjs|css|json)/g)) {
      const token = match[0];
      if (!token.includes('/')) continue;
      const base = token.split('/').pop() as string;
      if (!byBaseB.has(base) && byBaseA.has(base)) problems.push(`${rel} names ${token}, which the release lacks`);
      const matchedA = (byBaseA.get(base) ?? []).some((candidate) => candidate.endsWith(token));
      if (matchedA && !(byBaseB.get(base) ?? []).some((candidate) => candidate.endsWith(token))) {
        problems.push(`${rel} names ${token}, which resolved in release A and does not now`);
      }
    }
  }
  return problems;
}

/**
 * Builds release B. When `releaseB` is given (a real second build) it is used
 * as it is; otherwise B is derived from A in a temp folder. Returns both
 * folders, the picks and the list of files the derivation renamed, plus the
 * `cleanup` function that removes the derived folder once every test is done
 * (a real `STALE_RELEASE_B` is never touched).
 */
export async function prepareStaleRelease(): Promise<{
  releaseA: string;
  releaseB: string;
  derived: boolean;
  renamed: string[];
  picks: { hostEntry: string; screenChunk: string; bootUnit: string };
  /** The screen whose chunk the release change renamed (never the boot screen). */
  screen: ScreenPick;
  /** The picked screen's lifecycle chunk in release B, as a release-relative path. */
  screenChunkRelB: string;
  /** Two further screens a tab mounts after it (T1 walks three screens). */
  moreScreens: ScreenPick[];
  /** The screen the shell mounts at boot: the menu's first item. */
  bootScreen: ScreenPick;
  /** Removes the derived release B's temp folder; a real release B is kept. */
  cleanup: () => void;
}> {
  const releaseA = defaultReleaseA();
  const picks = {
    hostEntry: hostEntryChunk(releaseA),
    screenChunk: '',
    bootUnit: bootUnitChunk(releaseA),
  };
  const screens = screenPicks(releaseA);
  if (screens.length < 4) throw new Error('the built aggregate lists fewer than four screens');
  const bootScreen = screens[0];
  // The renamed screen is the menu's second item: the first is the screen the
  // shell mounts at boot, which the brief leaves alone. With a real release B
  // the first whose lifecycle chunk the release actually changed is taken.
  let screen = screens[1];

  const envB = process.env.STALE_RELEASE_B;
  let releaseB = envB ? realpathSync(resolve(envB)) : '';
  /** The temp folder the derived release B was copied into, when it was. */
  let derivedDir: string | undefined;
  /**
   * Removes the derived release B's folder: only ever the copy this helper
   * made, never a real `STALE_RELEASE_B`. A preparation that throws removes
   * the partial copy before rethrowing; a finished one leaves the folder in
   * place, so release B stays servable until every test is done.
   */
  const cleanup = (): void => {
    if (derivedDir === undefined) return;
    rmSync(derivedDir, { recursive: true, force: true });
    derivedDir = undefined;
  };
  const renamed: string[] = [];
  const renamedOldBases: string[] = [];
  /** Where each renamed release-A file went, relative path to relative path. */
  const renameMap = new Map<string, string>();
  try {
    if (envB) {
      // A real second build: take the first screen (in menu order past the boot
      // screen) whose lifecycle chunk the two aggregates name differently.
      const screenA = new Map(screens.map((candidate) => [candidate.extensionId, basename(candidate.chunkRel)]));
      const changed = screenPicks(releaseB).find(
        (candidate) =>
          candidate.extensionId !== bootScreen.extensionId &&
          screenA.get(candidate.extensionId) !== undefined &&
          screenA.get(candidate.extensionId) !== basename(candidate.chunkRel),
      );
      if (!changed) throw new Error('no screen lifecycle chunk differs between release A and the given release B');
      screen = changed;
    } else {
      const dirB = mkdtempSync(join(tmpdir(), 'stale-release-b-'));
      derivedDir = dirB;
      releaseB = join(dirB, 'release-b');
      cpSync(releaseA, releaseB, { recursive: true });
      const probed = new Set<string>();
      let queue = [picks.hostEntry, screen.chunkRel, picks.bootUnit];
      for (let round = 0; queue.length > 0; round++) {
        if (round > 40) throw new Error('rename propagation did not settle in 40 rounds');
        const renames: Array<{ oldBase: string; newBase: string }> = [];
        for (const rel of queue) {
          const abs = join(releaseB, rel);
          let bytes = readFileSync(abs);
          if (!probed.has(rel)) {
            bytes = Buffer.concat([bytes, Buffer.from(PROBE_STATEMENT)]);
            probed.add(rel);
          }
          // The file is never opened for writing under its old name: the bytes
          // go to the new hashed name as a fresh create, the old file is gone.
          const newBase = hashedBaseName(rel, bytes);
          const newAbs = join(dirname(abs), newBase);
          writeFileSync(newAbs, bytes);
          rmSync(abs);
          renames.push({ oldBase: basename(rel), newBase });
          renamed.push(rel);
          renamedOldBases.push(basename(rel));
          renameMap.set(rel, join(dirname(rel), newBase));
        }
        for (const rel of walk(releaseB)) {
          if (!isTextFile(rel)) continue;
          const abs = join(releaseB, rel);
          const text = readFileSync(abs, 'utf-8');
          let next = text;
          for (const rename of renames) next = replaceBaseName(next, rename.oldBase, rename.newBase);
          if (next !== text) rewriteFile(abs, Buffer.from(next, 'utf-8'));
        }
        queue = [];
        for (const rel of walk(releaseB)) {
          if (!isHashedName(rel)) continue;
          const absA = join(releaseA, rel);
          const absB = join(releaseB, rel);
          if (!existsSync(absA) || !existsSync(absB)) continue;
          if (!bytesEqual(readFileSync(absB), readFileSync(absA))) queue.push(rel);
        }
      }
    }

    // The two screens a tab mounts after the picked one: the two after it in
    // menu order, wrapping past the end. Computed here, once `screen` is final
    // (a real release B may have moved it to a later menu position), so the
    // picked screen can never name itself in this list. The setup check above
    // already refused an aggregate with fewer than four screens, so the two
    // wrapped positions always name two other screens.
    const screenIndex = screens.findIndex((candidate) => candidate.extensionId === screen.extensionId);
    if (screenIndex < 0) throw new Error('the picked screen is not in the aggregate the release declares');
    const moreScreens = [screens[(screenIndex + 1) % screens.length], screens[(screenIndex + 2) % screens.length]];

    picks.screenChunk = screen.chunkRel;

    const problems = danglingReferences(releaseA, releaseB, renamedOldBases);
    if (problems.length > 0) throw new Error(`release B is not closed:\n${problems.join('\n')}`);
    const screenChunkRelB = renameMap.get(screen.chunkRel) ?? screen.chunkRel;
    if (!existsSync(join(releaseB, screenChunkRelB))) {
      throw new Error(`release B lacks the picked screen chunk ${screenChunkRelB}`);
    }

    return {
      releaseA,
      releaseB,
      derived: !envB,
      renamed,
      picks,
      screen,
      screenChunkRelB,
      moreScreens,
      bootScreen,
      cleanup,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

/** A stand the test replaces between steps: the published folder and its server. */
export interface Stand {
  published: string;
  origin: string;
  server: Awaited<ReturnType<typeof startStaleReleaseServer>>;
  /** The published folder becomes exactly release B: A's own files are gone. */
  publishReplace: () => void;
  /** The real publish script lays release B over the published folder. */
  publishOver: () => void;
  dispose: () => Promise<void>;
}

/**
 * Starts a stand on `port` serving a fresh copy of release A.
 *
 * @param options.releaseA the folder copied into the published one
 * @param options.releaseB the folder the publish steps lay into it
 * @param options.port the port the published folder is served on
 * @param options.mode the header mode the server starts in (`strict` by default)
 */
export async function startStand({
  releaseA,
  releaseB,
  port,
  mode = 'strict',
}: {
  releaseA: string;
  releaseB: string;
  port: number;
  mode?: 'strict' | 'naive';
}): Promise<Stand> {
  const dir = mkdtempSync(join(tmpdir(), 'stale-release-stand-'));
  const published = join(dir, 'published');
  cpSync(realpathSync(releaseA), published, { recursive: true });
  const server = await startStaleReleaseServer({ root: published, port, mode });
  const stateFile = join(dir, 'published.releases.json');
  return {
    published,
    origin: server.origin,
    server,
    publishReplace: () => {
      rmSync(published, { recursive: true, force: true });
      cpSync(realpathSync(releaseB), published, { recursive: true });
    },
    publishOver: () => {
      execFileSync(process.execPath, [PUBLISH_SCRIPT, '--from', realpathSync(releaseB), '--to', published, '--state', stateFile], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    },
    dispose: async () => {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

