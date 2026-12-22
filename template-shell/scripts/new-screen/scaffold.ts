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
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

/** The only manifest format this command drives. */
export const SUPPORTED_FORMAT_VERSION = 1;

/**
 * What no copy takes from the scaffold, at any depth, a file or a folder:
 * installed packages, build output, caches and settings of one machine. The
 * same entries as the scaffold's own `.gitignore`; a `*` stands for the start
 * of the name. Case does not matter: a checkout whose file system ignores case
 * ignores such names too.
 */
export const NEVER_COPIED: readonly string[] = ['node_modules', 'dist', 'dist-ssr', '.vite', '*.local'];

/** Whether the copy leaves out every file and folder of this name. */
export function isNeverCopied(name: string): boolean {
  const lowerCase = name.toLowerCase();
  return NEVER_COPIED.some((entry) => (entry.startsWith('*') ? lowerCase.endsWith(entry.slice(1)) : lowerCase === entry));
}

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
 * Why the command cannot drive one path entry of the manifest, or undefined
 * when it can: an absolute path, a path that leaves the scaffold folder, a
 * glob with a star outside the last segment or two stars in it, or an entry
 * that resolves to no existing file or folder at all (a typo or a drift
 * between the manifest and the scaffold would otherwise be skipped silently).
 * The entry is resolved against the scaffold folder exactly the way the
 * command resolves it later, so an entry accepted here is one the copy, the
 * omissions and the substitutions can all use.
 */
function scaffoldEntryProblem(scaffoldDir: string, entry: string): string | undefined {
  if (isAbsolute(entry)) return 'it is an absolute path';
  const relativeEntry = relative(scaffoldDir, join(scaffoldDir, entry));
  if (relativeEntry === '..' || relativeEntry.startsWith(`..${sep}`)) {
    return 'it leaves the scaffold folder';
  }
  const segments = entry.split('/');
  const lastSegment = segments.at(-1) ?? '';
  if (segments.slice(0, -1).some((segment) => segment.includes('*'))) {
    return 'it uses "*" outside the last path segment';
  }
  if ((lastSegment.match(/\*/g) ?? []).length > 1) {
    return 'it uses "*" more than once in the last path segment';
  }
  if (resolveScaffoldEntry(scaffoldDir, entry).length === 0) {
    return 'it names no existing file or folder';
  }
  return undefined;
}

/**
 * Reads and validates the manifest at `scaffoldPath`. Every refusal is a
 * precondition failure: the run stops before anything is written. The
 * validation covers every path entry the manifest lists (`files`, `omit` and
 * `removeJsonKeys[].file`), so an entry this command cannot resolve is
 * refused with its name before the copy starts. A folder without the manifest
 * comes from a template version that has none, so its refusal asks for matching
 * versions and not for a template the project already has.
 */
export function loadScreenScaffold(scaffoldPath: string): LoadedScaffold {
  const scaffoldDir = dirname(scaffoldPath);

  if (!existsSync(scaffoldPath)) {
    if (existsSync(scaffoldDir)) {
      return {
        ok: false,
        reason: `${formatMismatchReason('unknown')} The folder ${basename(scaffoldDir)} has no ${basename(scaffoldPath)}.`,
      };
    }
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

  const listedEntries: Array<{ entry: string; where: string }> = [
    ...omit.map((entry) => ({ entry, where: 'the omit list' })),
    ...removeJsonKeys.map(({ file }) => ({ entry: file, where: 'removeJsonKeys' })),
    ...substitutions.flatMap((substitution) =>
      substitution.files.map((entry) => ({ entry, where: `the "${substitution.kind}" substitution` }))
    ),
  ];
  for (const { entry, where } of listedEntries) {
    const problem = scaffoldEntryProblem(scaffoldDir, entry);
    if (problem !== undefined) {
      return {
        ok: false,
        reason:
          `The screen scaffold lists "${entry}" in ${where}, which this command refuses: ` +
          `${problem}. Fix the scaffold's scaffold.json.`,
      };
    }
  }

  const scaffold: ScreenScaffold = {
    formatVersion: SUPPORTED_FORMAT_VERSION,
    omit,
    removeJsonKeys,
    substitutions,
  };

  // A file a substitution has to rewrite must survive the copy: when the omit
  // list covers it (the file itself, or a folder it lies under), the copy
  // leaves it out and the substitution would fail on a missing file. Refused
  // here, before anything is staged.
  const omittedPaths = scaffoldOmittedPaths(scaffoldDir, scaffold);
  const readEntries = [
    ...removeJsonKeys.map(({ file }) => ({ entry: file, where: 'removeJsonKeys' })),
    ...substitutions.flatMap((substitution) =>
      substitution.files.map((entry) => ({ entry, where: `the "${substitution.kind}" substitution` }))
    ),
  ];
  for (const { entry, where } of readEntries) {
    for (const file of resolveScaffoldEntry(scaffoldDir, entry)) {
      const skipped = relative(scaffoldDir, file)
        .split(sep)
        .find(isNeverCopied);
      if (skipped !== undefined) {
        return {
          ok: false,
          reason:
            `The screen scaffold lists "${entry}" in ${where}, but ` +
            `the copy never takes ${skipped}. Fix the scaffold's scaffold.json.`,
        };
      }
      const omitted = [...omittedPaths].find(
        (omittedPath) => file === omittedPath || file.startsWith(`${omittedPath}${sep}`)
      );
      if (omitted !== undefined) {
        return {
          ok: false,
          reason:
            `The screen scaffold lists "${entry}" in ${where}, which the omit list also covers ` +
            `(${relative(scaffoldDir, omitted)} is omitted), so the copy would leave the file out ` +
            `and the substitution could not run. Fix the scaffold's scaffold.json.`,
        };
      }
    }
  }

  return { ok: true, scaffold };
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
