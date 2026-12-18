/**
 * Creating a screen package from the scaffold: the preconditions, the staged
 * copy, the substitutions, and the rename that makes the package appear.
 *
 * The order is the safety story. Every precondition (the scaffold, the
 * arguments' consequences, the port, the identity, the conflicts with the
 * packages the project already has) is checked before the first byte is
 * staged; the copy is staged under `node_modules/.cache/frontx-new-screen/`
 * (outside every workspace glob) and verified there; only a verified copy is
 * renamed into `src-app/mfe_packages/<slug>-mfe`. A failure anywhere before
 * the rename leaves the project exactly as it was, and the staging folder is
 * removed in every outcome.
 */

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, extname } from 'node:path';

import { NODE_BIN_DIR } from '../lib/mfe-tools.js';

import { invalidArgumentsReason, type NewScreenArguments } from './arguments.js';
import {
  firstMissingFind,
  loadScreenScaffold,
  resolveScaffoldEntry,
  scaffoldOmittedPaths,
  type ScreenScaffold,
} from './scaffold.js';
import { resolveProjectIdentity, PROJECT_IDENTITY_RELATIVE } from './project-identity.js';
import { chooseScreenPreviewPort } from './port.js';
import { computeScreenValues, gtsInstanceIds, substitutionValue, type ScreenValues } from './values.js';

/** The scaffold package a new screen is copied from, inside the packages dir. */
export const SCAFFOLD_PACKAGE_NAME = '_blank-mfe';

/** Where copies are staged, relative to the project root. */
export const STAGING_ROOT_RELATIVE = 'node_modules/.cache/frontx-new-screen';

/** Why the run stopped, and which exit code that maps to. */
export type ScreenErrorKind = 'arguments' | 'precondition' | 'install';

/** An error with a message meant for the operator and an exit-code kind. */
export class ScreenError extends Error {
  readonly kind: ScreenErrorKind;

  constructor(kind: ScreenErrorKind, message: string) {
    super(message);
    this.name = 'ScreenError';
    this.kind = kind;
  }
}

/** The result of a successful creation: everything the success output names. */
export interface CreatedScreen {
  arguments: NewScreenArguments;
  packageName: string;
  /** The package directory, relative to the project root. */
  directoryRelative: string;
  route: string;
  menuLabel: string;
  port: number;
  identity: { vendor: string; package: string };
  /** The source file to edit first, relative to the project root. */
  editPathRelative: string;
  /** The exact success lines the CLI prints to stdout. */
  lines: string[];
}

export interface CreateScreenOptions extends NewScreenArguments {
  /** The project root (the directory `npm run new:screen` runs in). */
  projectRoot: string;
  /** Injectable install step; the real one spawns `npm install` with inherited stdio. */
  runInstall?: (projectRoot: string) => void;
}

/**
 * Creates the screen package. Throws a `ScreenError` for every refusal; the
 * CLI maps the error's kind to an exit code.
 */
export async function createScreen(options: CreateScreenOptions): Promise<CreatedScreen> {
  const { projectRoot, slug, title, install } = options;

  // The same validation the CLI applies, so the programmatic entry cannot
  // create a package the command line would have refused.
  const invalidArguments = invalidArgumentsReason({ slug, title });
  if (invalidArguments !== undefined) {
    throw new ScreenError('arguments', invalidArguments);
  }

  const mfePackagesDir = join(projectRoot, 'src-app/mfe_packages');
  const scaffoldDir = join(mfePackagesDir, SCAFFOLD_PACKAGE_NAME);
  const scaffoldPath = join(scaffoldDir, 'scaffold.json');
  const targetDir = join(mfePackagesDir, `${slug}-mfe`);

  const loaded = loadScreenScaffold(scaffoldPath);
  if (!loaded.ok) throw new ScreenError('precondition', loaded.reason);
  const scaffold = loaded.scaffold;

  const missingFind = firstMissingFind(scaffoldDir, scaffold);
  if (missingFind !== undefined) {
    throw new ScreenError(
      'precondition',
      `The screen scaffold is inconsistent: the string "${missingFind.find}" is not present in ` +
        `${relative(projectRoot, missingFind.file)}, which scaffold.json lists it for. ` +
        `Update the scaffold and its scaffold.json together.`
    );
  }

  if (existsSync(targetDir)) {
    throw new ScreenError(
      'precondition',
      `The package directory src-app/mfe_packages/${slug}-mfe already exists. ` +
        `Choose another slug, or remove the directory.`
    );
  }

  const identity = resolveProjectIdentity(projectRoot, mfePackagesDir);
  if (!identity.ok) throw new ScreenError('precondition', identity.reason);

  const hostPort = await resolveHostDevPort(projectRoot);
  const portChoice = await chooseScreenPreviewPort({ mfePackagesDir, hostPort });
  if (!portChoice.ok) throw new ScreenError('precondition', portChoice.reason);

  const values = computeScreenValues(slug, title, portChoice.port, identity.identity);
  assertNoConflicts(mfePackagesDir, values);

  const stagingRoot = join(projectRoot, STAGING_ROOT_RELATIVE);
  const stagingDir = join(stagingRoot, `${slug}-mfe`);
  try {
    mkdirSync(stagingRoot, { recursive: true });
    rmSync(stagingDir, { recursive: true, force: true });
    stageScaffoldCopy(scaffoldDir, scaffold, stagingDir);
    applySubstitutions(stagingDir, scaffold, values, title);
    removeJsonKeys(stagingDir, scaffold);
    verifyStagedCopy(stagingDir, scaffold, values);

    renameSync(stagingDir, targetDir);
  } finally {
    // The staging root is this command's own cache territory, so removing it
    // whole in every outcome (success, refusal, install failure) leaves no
    // half-copied package anywhere.
    rmSync(stagingRoot, { recursive: true, force: true });
  }

  if (!identity.existed) {
    writeFileSync(
      join(projectRoot, PROJECT_IDENTITY_RELATIVE),
      `${JSON.stringify(identity.identity)}\n`,
      'utf8'
    );
  }

  if (install) {
    const runInstall = options.runInstall ?? runNpmInstall;
    try {
      runInstall(projectRoot);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new ScreenError(
        'install',
        `Created the package, but npm install failed. Fix the cause and run npm install.${
          detail === '' ? '' : ` (${detail})`
        }`
      );
    }
  }

  const editPathRelative = firstEditPath(projectRoot, targetDir, slug);
  return {
    arguments: { slug, title, install },
    packageName: values.packageName,
    directoryRelative: `src-app/mfe_packages/${slug}-mfe`,
    route: values.route,
    menuLabel: values.menuLabel,
    port: portChoice.port,
    identity: identity.identity,
    editPathRelative,
    lines: successLines({
      packageName: values.packageName,
      directoryRelative: `src-app/mfe_packages/${slug}-mfe`,
      route: values.route,
      menuLabel: values.menuLabel,
      port: portChoice.port,
      identity: identity.identity,
      editPathRelative,
      install,
    }),
  };
}

/** The exact lines a successful run prints to stdout, in order. */
export function successLines(summary: {
  packageName: string;
  directoryRelative: string;
  route: string;
  menuLabel: string;
  port: number;
  identity: { vendor: string; package: string };
  editPathRelative: string;
  install: boolean;
}): string[] {
  return [
    `Created ${summary.packageName}`,
    `Directory: ${summary.directoryRelative}`,
    `Route: ${summary.route}`,
    `Menu: ${summary.menuLabel}`,
    `Preview port: ${summary.port}`,
    `GTS vendor and package: ${summary.identity.vendor}.${summary.identity.package} (${PROJECT_IDENTITY_RELATIVE})`,
    '',
    ...(summary.install ? [] : ['Next: npm install']),
    `Edit: ${summary.editPathRelative}`,
    'Run: npm run dev:all (restart it if it is running)',
  ];
}

/**
 * The port the host dev server serves on, resolved the way `dev:all` resolves
 * it: the FRONTX_VERIFY_HOST_PORT variable, then the project's Vite config,
 * then Vite's own default. A screen never takes this port.
 */
async function resolveHostDevPort(projectRoot: string): Promise<number> {
  const { resolveEnvHostPort, resolveHostPort, viteConfigPort } = await import('../verify-preflight.js');
  return resolveHostPort({
    flagPort: undefined,
    envPort: resolveEnvHostPort(process.env).port,
    configRoot: projectRoot,
    resolveConfigPort: viteConfigPort,
    scriptName: 'new-screen',
  }).then((resolution) => resolution.port);
}

/**
 * Refuses a slug whose identifiers a package of the project already carries:
 * the package name, the route, or one of the three GTS instance ids. The
 * shipped examples and the scaffold are scanned with everything else, so a
 * slug that would collide with template content is refused too.
 */
function assertNoConflicts(
  mfePackagesDir: string,
  values: ScreenValues
): void {
  const packageName = values.packageName;
  const route = values.route;
  const ids = gtsInstanceIds(values);

  let names: string[];
  try {
    names = readdirSync(mfePackagesDir).sort();
  } catch {
    return;
  }

  for (const name of names) {
    const packagePath = join(mfePackagesDir, name);
    if (!statSync(packagePath).isDirectory()) continue;
    if (name.startsWith('.')) continue;

    const packageJsonPath = join(packagePath, 'package.json');
    if (existsSync(packageJsonPath)) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          (parsed as Record<string, unknown>).name === packageName
        ) {
          throw new ScreenError(
            'precondition',
            `The package name ${packageName} is already taken by src-app/mfe_packages/${name}/package.json. Choose another slug.`
          );
        }
      } catch (error) {
        if (error instanceof ScreenError) throw error;
        // An unparseable package.json carries a name nobody can match; the
        // build scanners report it on their own terms.
      }
    }

    const mfeJsonPath = join(packagePath, 'mfe.json');
    if (!existsSync(mfeJsonPath)) continue;
    let mfeJson: unknown;
    try {
      mfeJson = JSON.parse(readFileSync(mfeJsonPath, 'utf8'));
    } catch {
      continue;
    }
    if (collectStringValues(mfeJson).includes(route)) {
      throw new ScreenError(
        'precondition',
        `The route ${route} is already taken by src-app/mfe_packages/${name}/mfe.json. Choose another slug.`
      );
    }
    const text = JSON.stringify(mfeJson);
    for (const id of ids) {
      if (text.includes(id)) {
        throw new ScreenError(
          'precondition',
          `The GTS id ${id} is already present in src-app/mfe_packages/${name}/mfe.json. Choose another slug.`
        );
      }
    }
  }
}

/**
 * Copies the scaffold into `stagingDir` without the omitted paths and without
 * `node_modules` or `dist` directories at any depth.
 */
function stageScaffoldCopy(scaffoldDir: string, scaffold: ScreenScaffold, stagingDir: string): void {
  const omitted = scaffoldOmittedPaths(scaffoldDir, scaffold);
  mkdirSync(stagingDir, { recursive: true });
  copyTree(scaffoldDir, stagingDir, omitted);
}

function copyTree(sourceDir: string, targetDir: string, omitted: ReadonlySet<string>): void {
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    const source = join(sourceDir, entry.name);
    if (omitted.has(source)) continue;
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const target = join(targetDir, entry.name);
      mkdirSync(target, { recursive: true });
      copyTree(source, target, omitted);
      continue;
    }
    copyFileSync(source, join(targetDir, entry.name));
  }
}

/** How an inserted value is escaped, by the kind of file it lands in. */
function escapedForFile(file: string, value: string): string {
  const extension = extname(file).toLowerCase();
  if (extension === '.json') return JSON.stringify(value).slice(1, -1);
  if (extension === '.html' || extension === '.htm') return escapeHtml(value);
  return value;
}

/**
 * HTML-escapes a value for `index.html`: a title with a quote, an ampersand
 * or an angle bracket must not break the markup or invite one into it.
 */
function escapeHtml(value: string): string {
  return value
    .split('&')
    .join('&amp;')
    .split('<')
    .join('&lt;')
    .split('>')
    .join('&gt;')
    .split('"')
    .join('&quot;')
    .split("'")
    .join('&#39;');
}

/**
 * Applies every substitution to the staged copy. Literal kinds replace every
 * occurrence of `find` in each listed file; the value is escaped for the file
 * type it lands in (JSON-escaped for `.json`, HTML-escaped for `.html`), so a
 * hostile title cannot break the file it is written into. The keyed
 * `screen-title` kind parses each matched JSON file, sets the key, and writes
 * the document back as one line plus a newline.
 */
function applySubstitutions(
  stagingDir: string,
  scaffold: ScreenScaffold,
  values: ScreenValues,
  title: string
): void {
  for (const substitution of scaffold.substitutions) {
    if (substitution.find === undefined) {
      // The keyed kind: parse, set, write back as one line plus a newline.
      for (const entry of substitution.files) {
        for (const file of resolveScaffoldEntry(stagingDir, entry)) {
          const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
          if (typeof parsed !== 'object' || parsed === null) {
            throw new ScreenError(
              'precondition',
              `The screen scaffold lists ${file} for the "${substitution.kind}" substitution, but it does not hold a JSON object.`
            );
          }
          (parsed as Record<string, unknown>)[substitution.jsonKey ?? ''] = title;
          writeFileSync(file, `${JSON.stringify(parsed)}\n`, 'utf8');
        }
      }
      continue;
    }

    const value = substitutionValue(substitution.kind, values);
    if (value === undefined) {
      // loadScreenScaffold refuses an unknown kind before this point.
      throw new ScreenError('precondition', `No value for the substitution kind "${substitution.kind}".`);
    }
    for (const entry of substitution.files) {
      for (const file of resolveScaffoldEntry(stagingDir, entry)) {
        const text = readFileSync(file, 'utf8');
        const replaced = text.split(substitution.find).join(escapedForFile(file, value));
        writeFileSync(file, replaced, 'utf8');
      }
    }
  }
}

/** Drops the manifest keys the scaffold lists for removal. */
function removeJsonKeys(stagingDir: string, scaffold: ScreenScaffold): void {
  for (const { file: entry, key } of scaffold.removeJsonKeys) {
    for (const file of resolveScaffoldEntry(stagingDir, entry)) {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (typeof parsed !== 'object' || parsed === null) continue;
      delete (parsed as Record<string, unknown>)[key];
      writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
    }
  }
}

/**
 * Checks the staged copy before it becomes a package: no `find` string is
 * left anywhere, the manifests parse and are consistent, and the three GTS
 * instance ids are distinct. Any refusal here happens before the rename, so
 * the project is unchanged.
 */
function verifyStagedCopy(stagingDir: string, scaffold: ScreenScaffold, values: ScreenValues): void {
  const files = listFilesRecursively(stagingDir);

  const finds = scaffold.substitutions
    .map((substitution) => substitution.find)
    .filter((find): find is string => find !== undefined);
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const find of finds) {
      if (text.includes(find)) {
        throw new ScreenError(
          'precondition',
          `The staged copy still contains "${find}" in ${relative(stagingDir, file)}; ` +
            `the scaffold's substitution for it did not cover this occurrence. ` +
            `Update the scaffold and its scaffold.json together.`
        );
      }
    }
  }

  const packageJsonPath = join(stagingDir, 'package.json');
  const mfeJsonPath = join(stagingDir, 'mfe.json');
  let packageJson: unknown;
  let mfeJson: unknown;
  try {
    packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
    mfeJson = JSON.parse(readFileSync(mfeJsonPath, 'utf8'));
  } catch (error) {
    throw new ScreenError(
      'precondition',
      `The staged copy does not hold a parseable package.json or mfe.json: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  if (
    typeof mfeJson !== 'object' ||
    mfeJson === null ||
    typeof packageJson !== 'object' ||
    packageJson === null
  ) {
    throw new ScreenError('precondition', 'The staged copy holds no package.json or mfe.json object.');
  }
  const manifest = mfeJson as Record<string, unknown>;
  if ('templateExample' in manifest) {
    throw new ScreenError(
      'precondition',
      'The staged mfe.json still carries "templateExample"; scaffold.json lists it for removal, but it is still there.'
    );
  }

  const entryIds = collectEntryIds(manifest);
  const exposedIds = collectExposedIds(manifest);
  for (const exposed of exposedIds) {
    if (!entryIds.has(exposed)) {
      throw new ScreenError(
        'precondition',
        `The staged mfe.json exposes the entry id ${exposed}, which its "entries" do not declare.`
      );
    }
  }
  const extensions = Array.isArray(manifest.extensions) ? manifest.extensions : [];
  for (const raw of extensions) {
    const entry = (raw as Record<string, unknown> | null)?.entry;
    if (typeof entry === 'string' && !entryIds.has(entry)) {
      throw new ScreenError(
        'precondition',
        `The staged mfe.json has an extension whose entry ${entry} its "entries" do not declare.`
      );
    }
  }

  const ids = gtsInstanceIds(values);
  if (new Set(ids).size !== ids.length) {
    throw new ScreenError(
      'precondition',
      `The three GTS instance ids of the new screen are not distinct: ${ids.join(', ')}.`
    );
  }
}

/** Every string value anywhere in a parsed JSON document, in document order. */
function collectStringValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((entry) => collectStringValues(entry));
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap((entry) => collectStringValues(entry));
  }
  return [];
}

/** The entry ids the staged manifest declares. */
function collectEntryIds(manifest: Record<string, unknown>): Set<string> {
  const ids = new Set<string>();
  const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
  for (const raw of entries) {
    const id = (raw as Record<string, unknown> | null)?.id;
    if (typeof id === 'string') ids.add(id);
  }
  return ids;
}

/**
 * The entry ids the staged manifest exposes, in either shape an `exposes`
 * value takes: an array of ids, or the enriched shape with an `entries` array.
 */
function collectExposedIds(manifest: Record<string, unknown>): string[] {
  const exposes = manifest.exposes;
  if (typeof exposes !== 'object' || exposes === null) return [];
  const exposed: string[] = [];
  for (const value of Object.values(exposes as Record<string, unknown>)) {
    const list = Array.isArray(value)
      ? value
      : Array.isArray((value as Record<string, unknown> | null)?.entries)
        ? ((value as Record<string, unknown>).entries as unknown[])
        : [];
    for (const id of list) {
      if (typeof id === 'string') exposed.push(id);
    }
  }
  return exposed;
}

function listFilesRecursively(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFilesRecursively(absolute));
    } else {
      files.push(absolute);
    }
  }
  return files.sort();
}

/** The source file the success output names as the first one to edit. */
function firstEditPath(projectRoot: string, targetDir: string, slug: string): string {
  const homeScreen = join(targetDir, 'src/screens/home/HomeScreen.tsx');
  if (existsSync(homeScreen)) return relative(projectRoot, homeScreen);
  return `src-app/mfe_packages/${slug}-mfe`;
}

/**
 * The install step the CLI runs: `npm install` in the project root, stdio
 * inherited, resolved from node's own bin directory the way the other
 * scripts resolve sibling CLIs. Throws when npm exits non-zero.
 */
function runNpmInstall(projectRoot: string): void {
  const npm = join(NODE_BIN_DIR, process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const result = spawnSync(npm, ['install'], { stdio: 'inherit', cwd: projectRoot });
  if (result.error !== undefined) {
    throw new Error(result.error.message);
  }
  if (result.status !== 0) {
    throw new Error(`npm install exited with code ${result.status}.`);
  }
}
