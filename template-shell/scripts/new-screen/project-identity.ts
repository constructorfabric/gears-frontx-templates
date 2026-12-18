/**
 * The project identity behind every GTS instance id: `vendor.package`, held
 * in `src-app/mfe_packages/project.json` and owned by the project.
 *
 * A screen's ids chain onto one pair (`<vendor>.<package>.mfe....`), so every
 * screen of a project has to agree on it. The file is written by the first
 * screen a project adds - after the preconditions pass, never before - and
 * read (never rewritten) by every screen after that. A project that already
 * has own packages and no file yet derives the pair from those packages'
 * manifest ids; when they disagree, the command refuses rather than picking
 * a side, because either choice would silently rewrite nothing but leave two
 * screens under different vendors.
 *
 * Existing packages' ids are never touched by this module.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { isNonPackageDirectory } from '../lib/mfe-tools.js';

import { derivedVendorToken, type ProjectIdentity } from './values.js';

/** Where the identity file lives, relative to the project root. */
export const PROJECT_IDENTITY_RELATIVE = 'src-app/mfe_packages/project.json';

/** The shape each token of the pair must have. */
export const IDENTITY_TOKEN_PATTERN = /^[a-z][a-z0-9_]*$/;

export type ResolvedIdentity =
  | { ok: true; identity: ProjectIdentity; /** Whether the file already existed on disk. */ existed: boolean }
  | { ok: false; reason: string };

/**
 * Reads the tokens the project's own packages agree on from their manifest
 * ids: the part of `manifest.id` after the last `~` is the instance segment,
 * and its first two dot-tokens are the pair. An id without a `~` is a type id
 * that names no instance segment, so it yields no pair.
 */
export function manifestInstancePair(manifestId: string): string[] | undefined {
  if (typeof manifestId !== 'string' || manifestId === '') return undefined;
  // No `~` means no instance segment: a type id names no vendor and package
  // pair, so the package gives no identity here.
  if (!manifestId.includes('~')) return undefined;
  const instanceSegment = manifestId.split('~').filter((segment) => segment !== '').at(-1);
  if (instanceSegment === undefined) return undefined;
  const tokens = instanceSegment.split('.');
  if (tokens.length < 2 || tokens[0] === '' || tokens[1] === '') return undefined;
  return [tokens[0], tokens[1]];
}

/**
 * The project root folder's base name as a `package` token: lowercased, every
 * run of characters outside `[a-z0-9]` turned into `_`, leading digits and
 * underscores trimmed, trailing underscores trimmed; `app` when nothing is
 * left.
 */
export function packageTokenFromDirectoryName(directoryName: string): string {
  const token = directoryName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[0-9_]+/, '')
    .replace(/_+$/, '');
  return token === '' ? 'app' : token;
}

/**
 * Validates an already-present identity file's content, naming the file in
 * every refusal.
 */
function validateIdentityFile(content: unknown, identityPath: string): ProjectIdentity | string {
  if (typeof content !== 'object' || content === null) {
    return `${identityPath} does not hold an object with "vendor" and "package" tokens.`;
  }
  const body = content as Record<string, unknown>;
  const invalid = (token: unknown): boolean =>
    typeof token !== 'string' || !IDENTITY_TOKEN_PATTERN.test(token);
  if (invalid(body.vendor) || invalid(body.package)) {
    return (
      `${identityPath} carries an invalid identity: both "vendor" and "package" must be ` +
      `lowercase tokens matching ${IDENTITY_TOKEN_PATTERN.source}.`
    );
  }
  return { vendor: body.vendor as string, package: body.package as string };
}

/**
 * Resolves the project identity, without writing anything: the file is
 * written as part of a successful creation, after every precondition passes.
 */
export function resolveProjectIdentity(
  projectRoot: string,
  mfePackagesDir: string
): ResolvedIdentity {
  const identityPath = join(projectRoot, PROJECT_IDENTITY_RELATIVE);

  if (existsSync(identityPath)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(identityPath, 'utf8'));
    } catch (error) {
      return {
        ok: false,
        reason: `${identityPath} does not parse as JSON: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
    const identity = validateIdentityFile(parsed, identityPath);
    if (typeof identity === 'string') return { ok: false, reason: identity };
    return { ok: true, identity, existed: true };
  }

  const ownPackages = collectOwnPackages(mfePackagesDir);
  if (ownPackages.length === 0) {
    return {
      ok: true,
      identity: { vendor: derivedVendorToken(), package: packageTokenFromDirectoryName(basename(projectRoot)) },
      existed: false,
    };
  }

  const pairs = new Map<string, string[]>();
  for (const own of ownPackages) {
    const pair = manifestInstancePair(own.manifestId);
    if (pair === undefined) continue;
    const key = pair.join('.');
    pairs.set(key, [...(pairs.get(key) ?? []), own.name]);
  }

  if (pairs.size === 0) {
    return {
      ok: false,
      reason:
        `The project has own packages (${ownPackages.map((own) => own.name).join(', ')}), but none of ` +
        `their manifest ids names a vendor and package pair this command can read. Create ` +
        `${PROJECT_IDENTITY_RELATIVE} by hand as { "vendor": "...", "package": "..." } and run the command again.`,
    };
  }

  if (pairs.size > 1) {
    const found = [...pairs.entries()]
      .map(([pair, names]) => `  - ${pair} (${names.join(', ')})`)
      .join('\n');
    return {
      ok: false,
      reason:
        `The project's own packages disagree about the GTS vendor and package pair:\n${found}\n` +
        `Create ${PROJECT_IDENTITY_RELATIVE} by hand with the pair the new screen should chain onto, ` +
        `as { "vendor": "...", "package": "..." }, and run the command again.`,
    };
  }

  const [pair] = [...pairs.keys()];
  const [vendor, pkg] = pair.split('.');
  if (!IDENTITY_TOKEN_PATTERN.test(vendor) || !IDENTITY_TOKEN_PATTERN.test(pkg)) {
    return {
      ok: false,
      reason:
        `The project's own packages derive the GTS vendor and package pair "${pair}", which does not ` +
        `match the token pattern ${IDENTITY_TOKEN_PATTERN.source}. Create ${PROJECT_IDENTITY_RELATIVE} ` +
        `by hand as { "vendor": "...", "package": "..." } with the pair the new screen should chain ` +
        `onto, and run the command again.`,
    };
  }
  return { ok: true, identity: { vendor, package: pkg }, existed: false };
}

/** One own package: its directory name and the manifest id its `mfe.json` carries. */
interface OwnPackage {
  name: string;
  manifestId: string;
}

/**
 * The packages of the project that are not template example content: an own
 * package's `mfe.json` does not carry `"templateExample": true`. The scaffold
 * and the shipped examples carry the flag; a package without an `mfe.json`,
 * or with one that does not parse, is not an own package here.
 */
function collectOwnPackages(mfePackagesDir: string): OwnPackage[] {
  if (!existsSync(mfePackagesDir)) return [];
  const own: OwnPackage[] = [];
  for (const entry of readdirSync(mfePackagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || isNonPackageDirectory(entry.name)) continue;
    const mfeJsonPath = join(mfePackagesDir, entry.name, 'mfe.json');
    if (!existsSync(mfeJsonPath)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(mfeJsonPath, 'utf8'));
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) continue;
    if (
      'templateExample' in parsed &&
      (parsed as Record<string, unknown>).templateExample === true
    ) {
      continue;
    }
    const manifestId = (parsed as Record<string, unknown>).manifest;
    const id =
      typeof manifestId === 'object' && manifestId !== null
        ? (manifestId as Record<string, unknown>).id
        : undefined;
    if (typeof id !== 'string') continue;
    own.push({ name: entry.name, manifestId: id });
  }
  return own;
}
