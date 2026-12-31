/**
 * Root Rules File CI Guard.
 *
 * A project's root rules files, `AGENTS.md` and `CLAUDE.md`, belong to the
 * project. `AGENTS.md` carries the block `frontx init` writes: a pointer to
 * the installed FrontX rules and the list of each applied template's bundle
 * folder, `.frontx/ai/<template-identity>/`. `init` writes no `CLAUDE.md`. A
 * template's guidance for coding agents lives in that bundle only, so no
 * template may ship or claim either file. The FrontX CLI refuses such a
 * manifest at `frontx validate`, `seed` and `add`; this guard holds the same
 * rule in this repository whatever CLI version the root `package.json` pins.
 *
 * Two failures, each named with the template and the offending entry or file:
 * - a manifest whose `ownershipBoundaries` declares a root rules file: an
 *   `exclusiveSubtrees` entry that is one (with or without a trailing slash),
 *   or a `sharedFiles` entry whose path is one. As in the CLI the names are
 *   compared without regard to letter case (`agents.md` is `AGENTS.md` on a
 *   case-insensitive file system) and by whole path segments, so
 *   `docs/AGENTS.md` and `AGENTS.md.bak` are ordinary template ground. A
 *   leading `./` is read as the same root-level path.
 * - a file of either name, in any letter case, at a template directory's top
 *   level, declared or not: it is the shape of a root rules file in a template.
 *
 * Templates are found the way every policy guard finds them
 * (`findGuardedTemplateDirs`): the directories carrying a manifest plus the
 * listed pre-manifest ones, whose top level is checked for the file and which
 * have no manifest to read yet. Zero templates found is a hard failure, never
 * a vacuous pass. The repository's own root `AGENTS.md` and `CLAUDE.md` are
 * instructions for working on this repository and are not template ground.
 *
 * CLI entry: `node scripts/root-rules-file-check.mjs` (exit 0 on success).
 * Wired into `npm run policy:root-rules-files` and
 * `.github/workflows/main.yml`. Core logic is exported for unit tests in
 * `scripts/root-rules-file-check.test.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { MANIFEST_FILENAME, findGuardedTemplateDirs } from './template-discovery.mjs';

/** The root rules files that belong to the project; `frontx init` writes only `AGENTS.md`. */
export const ROOT_RULES_FILE_NAMES = Object.freeze(['AGENTS.md', 'CLAUDE.md']);

const LOWERCASE_NAMES = new Set(ROOT_RULES_FILE_NAMES.map((name) => name.toLowerCase()));

/**
 * Whether a declared boundary path is a root rules file or contains one. Both
 * files sit at the project root, so a path contains one only by naming it.
 *
 * @param {string} declaredPath
 * @returns {boolean}
 */
export function isRootRulesFilePath(declaredPath) {
  let value = declaredPath.replace(/\\/g, '/');
  while (value.startsWith('./')) value = value.slice(2);
  if (value.endsWith('/')) value = value.slice(0, -1);
  return LOWERCASE_NAMES.has(value.toLowerCase());
}

/**
 * The declared paths of one manifest that are root rules files, each with
 * the field it sits in. A boundary list that is not an array, or an entry
 * that names no path, declares nothing here; `frontx validate` reports it.
 *
 * @param {unknown} manifest the parsed `frontx-template.json`
 * @returns {Array<{ field: string; value: string }>}
 */
export function findDeclaredRootRulesFiles(manifest) {
  /** @type {Array<{ field: string; value: string }>} */
  const hits = [];
  const boundaries =
    typeof manifest === 'object' && manifest !== null ? /** @type {Record<string, unknown>} */ (manifest).ownershipBoundaries : undefined;
  if (typeof boundaries !== 'object' || boundaries === null) return hits;
  const { exclusiveSubtrees, sharedFiles } = /** @type {Record<string, unknown>} */ (boundaries);

  if (Array.isArray(exclusiveSubtrees)) {
    exclusiveSubtrees.forEach((entry, index) => {
      if (typeof entry === 'string' && isRootRulesFilePath(entry)) {
        hits.push({ field: `ownershipBoundaries.exclusiveSubtrees[${index}]`, value: entry });
      }
    });
  }
  if (Array.isArray(sharedFiles)) {
    sharedFiles.forEach((entry, index) => {
      const value = typeof entry === 'string' ? entry : typeof entry === 'object' && entry !== null ? entry.path : undefined;
      if (typeof value === 'string' && isRootRulesFilePath(value)) {
        hits.push({ field: `ownershipBoundaries.sharedFiles[${index}]`, value });
      }
    });
  }
  return hits;
}

/**
 * The names of the root rules files present at a template directory's top
 * level, in whatever letter case they are spelled.
 *
 * @param {string} templateDir
 * @returns {string[]}
 */
export function findRootRulesFilesOnDisk(templateDir) {
  return fs
    .readdirSync(templateDir)
    .filter((name) => LOWERCASE_NAMES.has(name.toLowerCase()))
    .sort();
}

/**
 * Core check.
 *
 * @param {{
 *   rootDir: string;
 *   log: (line: string) => void;
 *   logError: (line: string) => void;
 * }} options
 * @returns {number} 0 on success, 1 on failure.
 */
export function check({ rootDir, log, logError }) {
  const templateDirs = findGuardedTemplateDirs(rootDir);
  if (templateDirs.length === 0) {
    logError(
      `[root-rules-file-check] FAIL: no template directories found under ${rootDir} ` +
        `(a template is a top-level directory carrying ${MANIFEST_FILENAME}). ` +
        'Zero templates is a discovery bug, not a pass.',
    );
    return 1;
  }

  /** @type {string[]} */
  const violations = [];
  let manifestsRead = 0;

  for (const templateDir of templateDirs) {
    const templateName = path.relative(rootDir, templateDir);
    const manifestPath = path.join(templateDir, MANIFEST_FILENAME);
    if (fs.existsSync(manifestPath)) {
      let manifest;
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      } catch (error) {
        throw new Error(`${templateName}/${MANIFEST_FILENAME} cannot be read as JSON: ${error instanceof Error ? error.message : String(error)}`);
      }
      manifestsRead++;
      for (const hit of findDeclaredRootRulesFiles(manifest)) {
        violations.push(`${templateName}/${MANIFEST_FILENAME}: ${hit.field} "${hit.value}" is a root rules file`);
      }
    }
    for (const name of findRootRulesFilesOnDisk(templateDir)) {
      violations.push(`${templateName}/${name}: a root rules file at the template's top level`);
    }
  }

  if (violations.length > 0) {
    logError(
      `[root-rules-file-check] FAIL: ${violations.length} root rules file(s) in template ground. ` +
        'AGENTS.md carries the block `frontx init` writes and CLAUDE.md belongs to the project, so a template has neither: ' +
        "move the template's guidance for agents into its .frontx/ai/<template-identity>/ bundle and drop the file " +
        'and its boundary entry.',
    );
    for (const violation of violations) logError(`  ${violation}`);
    return 1;
  }

  log(
    `Root rules file check passed: no template declares or ships ${ROOT_RULES_FILE_NAMES.join(' or ')} ` +
      `(${manifestsRead} manifest(s) read, ${templateDirs.length} template directories checked).`,
  );
  return 0;
}

/**
 * CI entry point. Wired into `npm run policy:root-rules-files` and
 * `.github/workflows/main.yml`.
 *
 * @param {{
 *   rootDir?: string;
 *   log?: (line: string) => void;
 *   logError?: (line: string) => void;
 * }} [options]
 * @returns {number} 0 on success, 1 on failure.
 */
export function runCli(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const log = options.log ?? console.log;
  const logError = options.logError ?? console.error;

  try {
    return check({ rootDir, log, logError });
  } catch (error) {
    logError(`[root-rules-file-check] FAIL: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

const isEntryPoint = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  process.exitCode = runCli();
}
