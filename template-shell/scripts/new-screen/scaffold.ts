/**
 * Reading and validating the screen scaffold manifest (`scaffold.json`).
 *
 * The manifest lives in the copy-from package (`src-app/mfe_packages/_blank-mfe/`)
 * and is owned by template-mfe: it lists the literal strings a copy has to
 * replace to become another package, the JSON keys a copy drops, and the files
 * a copy leaves behind. This module is the command's side of that contract:
 * it refuses a manifest it cannot drive (a format version or a substitution
 * kind it does not know) before anything is written, and it resolves every
 * listed path to the files it names.
 *
 * The single-star path rule is the same `scripts/blank-mfe-scaffold.test.mjs`
 * applies to the manifest from the template side, so both readers accept
 * exactly the same manifests.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The only manifest format this command drives. */
export const SUPPORTED_FORMAT_VERSION = 1;

/** The substitution kinds this command knows how to compute a value for. */
export const KNOWN_SUBSTITUTION_KINDS = [
  'package-name',
  'preview-port',
  'gts-manifest-instance',
  'gts-entry-instance',
  'gts-extension-instance',
  'route',
  'menu-label',
  'html-title',
  'slice-name',
  'app-id',
  'screen-title',
] as const;

export type SubstitutionKind = (typeof KNOWN_SUBSTITUTION_KINDS)[number];

/** The only kind that writes into a JSON key instead of replacing a literal. */
const KEYED_KINDS: readonly string[] = ['screen-title'];

export interface ScaffoldSubstitution {
  kind: string;
  /** The literal a copy replaces; absent for the keyed kinds. */
  find?: string;
  /** The JSON key the kind writes; present for the keyed kinds. */
  jsonKey?: string;
  files: string[];
}

export interface ScaffoldRemoveJsonKey {
  file: string;
  key: string;
}

export interface ScreenScaffold {
  formatVersion: number;
  omit: string[];
  removeJsonKeys: ScaffoldRemoveJsonKey[];
  substitutions: ScaffoldSubstitution[];
}

export type LoadedScaffold =
  | { ok: true; scaffold: ScreenScaffold }
  | { ok: false; reason: string };

/** The message for a manifest this command cannot drive, format named. */
function formatMismatchReason(formatVersion: string): string {
  return (
    `The screen scaffold (format ${formatVersion}) and this command do not match. ` +
    `Update both templates to matching versions.`
  );
}

/**
 * Reads and validates the manifest at `scaffoldPath`. Every refusal is a
 * precondition failure: the run stops before anything is written.
 */
export function loadScreenScaffold(scaffoldPath: string): LoadedScaffold {
  if (!existsSync(scaffoldPath)) {
    return {
      ok: false,
      reason:
        'No screen scaffold in this project. Add the screen template first: ' +
        'frontx add @gears-frontx/frontx-template-mfe . (then npm install).',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(scaffoldPath, 'utf8'));
  } catch {
    return { ok: false, reason: formatMismatchReason('unknown') };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, reason: formatMismatchReason('unknown') };
  }

  const body = parsed as Record<string, unknown>;
  if (body.formatVersion !== SUPPORTED_FORMAT_VERSION) {
    const shown = typeof body.formatVersion === 'number' ? String(body.formatVersion) : 'unknown';
    return { ok: false, reason: formatMismatchReason(shown) };
  }

  const substitutions: ScaffoldSubstitution[] = [];
  if (body.substitutions !== undefined && !Array.isArray(body.substitutions)) {
    return { ok: false, reason: formatMismatchReason(String(body.formatVersion)) };
  }
  for (const raw of (body.substitutions ?? []) as unknown[]) {
    if (typeof raw !== 'object' || raw === null) {
      return { ok: false, reason: formatMismatchReason(String(body.formatVersion)) };
    }
    const entry = raw as Record<string, unknown>;
    const kind = typeof entry.kind === 'string' ? entry.kind : '';
    if (!(KNOWN_SUBSTITUTION_KINDS as readonly string[]).includes(kind)) {
      return {
        ok: false,
        reason: `${formatMismatchReason(String(body.formatVersion))} Unknown substitution kind: "${kind}".`,
      };
    }
    if (KEYED_KINDS.includes(kind)) {
      if (typeof entry.jsonKey !== 'string' || entry.jsonKey === '') {
        return {
          ok: false,
          reason: `${formatMismatchReason(String(body.formatVersion))} The "${kind}" substitution carries no "jsonKey".`,
        };
      }
    } else {
      if (typeof entry.find !== 'string' || entry.find === '') {
        return {
          ok: false,
          reason: `${formatMismatchReason(String(body.formatVersion))} The "${kind}" substitution carries no "find" string.`,
        };
      }
      if (typeof entry.jsonKey === 'string') {
        return {
          ok: false,
          reason: `${formatMismatchReason(String(body.formatVersion))} The "${kind}" substitution carries a "jsonKey", which only the keyed kinds take.`,
        };
      }
    }
    if (!Array.isArray(entry.files) || entry.files.length === 0) {
      return {
        ok: false,
        reason: `${formatMismatchReason(String(body.formatVersion))} The "${kind}" substitution lists no files.`,
      };
    }
    substitutions.push({
      kind,
      ...(typeof entry.find === 'string' ? { find: entry.find } : {}),
      ...(typeof entry.jsonKey === 'string' ? { jsonKey: entry.jsonKey } : {}),
      files: entry.files.map((file) => String(file)),
    });
  }

  const removeJsonKeys: ScaffoldRemoveJsonKey[] = [];
  if (body.removeJsonKeys !== undefined && !Array.isArray(body.removeJsonKeys)) {
    return { ok: false, reason: formatMismatchReason(String(body.formatVersion)) };
  }
  for (const raw of (body.removeJsonKeys ?? []) as unknown[]) {
    if (typeof raw !== 'object' || raw === null) {
      return { ok: false, reason: formatMismatchReason(String(body.formatVersion)) };
    }
    const entry = raw as Record<string, unknown>;
    if (typeof entry.file !== 'string' || typeof entry.key !== 'string') {
      return { ok: false, reason: formatMismatchReason(String(body.formatVersion)) };
    }
    removeJsonKeys.push({ file: entry.file, key: entry.key });
  }

  const omit = Array.isArray(body.omit) ? body.omit.map((entry) => String(entry)) : [];

  return {
    ok: true,
    scaffold: { formatVersion: SUPPORTED_FORMAT_VERSION, omit, removeJsonKeys, substitutions },
  };
}

/**
 * Resolves one scaffold-relative path entry to the files it names. A `*` in
 * the last path segment is the only glob allowed; it expands against the
 * directory's own entries. The same rule the template-side guard applies.
 */
export function resolveScaffoldEntry(scaffoldDir: string, entry: string): string[] {
  const absolute = join(scaffoldDir, entry);
  const lastSegment = entry.split('/').at(-1) ?? '';
  if (lastSegment.includes('*')) {
    if ((lastSegment.match(/\*/g) ?? []).length !== 1) {
      return [];
    }
    const directory = join(scaffoldDir, entry.slice(0, entry.length - lastSegment.length));
    const pattern = new RegExp(
      `^${lastSegment
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('(.*)')}$`
    );
    let names: string[];
    try {
      names = readdirSync(directory);
    } catch {
      return [];
    }
    return names
      .filter((name) => pattern.test(name))
      .map((name) => join(directory, name))
      .sort();
  }
  return existsSync(absolute) ? [absolute] : [];
}

/**
 * The paths a copy leaves behind, resolved to absolute paths inside the
 * scaffold directory (the same glob expansion the template-side guard uses).
 */
export function scaffoldOmittedPaths(scaffoldDir: string, scaffold: ScreenScaffold): Set<string> {
  return new Set(scaffold.omit.flatMap((entry) => resolveScaffoldEntry(scaffoldDir, entry)));
}

/**
 * Every literal `find` string must occur in each file the manifest lists it
 * for; the copy is mechanical, and a literal that has drifted from the file
 * it names would otherwise leave a silent leftover behind. Returns the first
 * miss, naming the file and the string.
 */
export function firstMissingFind(
  scaffoldDir: string,
  scaffold: ScreenScaffold
): { file: string; find: string } | undefined {
  for (const substitution of scaffold.substitutions) {
    if (substitution.find === undefined) continue;
    for (const entry of substitution.files) {
      for (const file of resolveScaffoldEntry(scaffoldDir, entry)) {
        const text = readFileSync(file, 'utf8');
        if (!text.includes(substitution.find)) {
          return { file: file, find: substitution.find };
        }
      }
    }
  }
  return undefined;
}
