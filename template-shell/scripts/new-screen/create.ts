/**
 * Creating a screen package from the scaffold: the preconditions, the staged
 * copy, the substitutions, and the rename that makes the package appear.
 *
 * The order is the safety story. Every precondition (the scaffold, the
 * arguments' consequences, the port, the identity, the conflicts with the
 * packages the project already has) is checked before the first byte is
 * staged; the copy is staged in its own `mkdtempSync` folder under
 * `node_modules/.cache/frontx-new-screen/` (outside every workspace glob, and
 * never shared with another run) and verified there; a verified copy is then
 * completed by the identity file, which is created first (as a temporary file
 * hard-linked into place, so a half-written file is never the project's
 * identity; a file system without hard links is a refusal), and only then is
 * the staged copy renamed into `src-app/mfe_packages/<slug>-mfe`. The run
 * deletes only what it created itself. A failure anywhere before
 * the rename leaves the project as it was, except that on a project without
 * an identity file `src-app/mfe_packages/project.json` may already be
 * written, and the next run reuses it; the run's own staging folder is
 * removed in every outcome, and the folder that holds it stays, as does the
 * `node_modules/.vite-temp` that Vite creates when the port is read. An identity
 * file without the new package is a consistent state on its own: the next run
 * reads the pair from it and reuses it.
 *
 * What the command promises: "The contract of the command" in the `add-mfe-package` skill.
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, extname, join, relative, sep } from 'node:path';

import { FRONTX_SCREEN_DOMAIN } from '../../src/gts/constants.js';
import { collectGtsIds, collectInstanceReferences, type LocatedGtsId } from '../lib/manifest-gts-ids.js';
import { declaredPreviewPort, listPackageDirectories, NODE_BIN_DIR } from '../lib/mfe-tools.js';

import { invalidArgumentsReason, type NewScreenArguments } from './arguments.js';
import {
  firstMissingFind,
  isNeverCopied,
  loadScreenScaffold,
  resolveScaffoldEntry,
  scaffoldOmittedPaths,
  type ScreenScaffold,
} from './scaffold.js';
import { PROJECT_IDENTITY_RELATIVE, readIdentityFile, resolveProjectIdentity } from './project-identity.js';
import { chooseScreenPreviewPort } from './port.js';
import {
  computeScreenValues,
  gtsInstanceIds,
  gtsInstanceSegment,
  substitutionValue,
  type ProjectIdentity,
  type ScreenValues,
} from './values.js';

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
  const { projectRoot, slug, install } = options;
  // The same trim the CLI applies, so the programmatic entry writes the same
  // label a command-line run with the same words would write.
  const title = options.title.trim();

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
        `${displayPath(relative(projectRoot, missingFind.file))}, which scaffold.json lists it for. ` +
        `Update the scaffold and its scaffold.json together.`
    );
  }

  assertKeyedFilesHoldObjects(scaffoldDir, scaffold);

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
  assertNoReservedValues(slug, scaffold, values, title);
  assertNoConflicts(mfePackagesDir, values);
  assertNoWorkspaceNameConflict(projectRoot, values.packageName);

  const stagingRoot = join(projectRoot, STAGING_ROOT_RELATIVE);
  // One folder per run: two runs of the command never share a staging folder,
  // so one run's cleanup cannot remove another run's half-copied package.
  let stagingDir: string | undefined;
  try {
    mkdirSync(stagingRoot, { recursive: true });
    stagingDir = mkdtempSync(join(stagingRoot, `${slug}-mfe-`));
    stageScaffoldCopy(scaffoldDir, scaffold, stagingDir);
    applySubstitutions(stagingDir, scaffold, values, title);
    removeJsonKeys(stagingDir, scaffold);
    verifyStagedCopy(stagingDir, scaffold, values);
    const readOnlyFolders = applyScaffoldModes(scaffoldDir, stagingDir);

    // The identity file before the package: a run that dies between the two
    // leaves a project whose identity exists and whose new package does not,
    // which the next run picks up from (it reads the pair from the file). The
    // other order would leave a package whose ids chain onto a pair no file
    // names.
    createIdentityFile(mfePackagesDir, identity.identity);
    moveStagedCopy(stagingDir, targetDir);
    for (const { path, mode } of readOnlyFolders) chmodSync(join(targetDir, path), mode);
  } finally {
    // Only this run's staging folder is removed: the folder was created by
    // mkdtempSync for this run alone.
    if (stagingDir !== undefined) rmSync(stagingDir, { recursive: true, force: true });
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
    // The address that opens the screen in the shell: the query takes the
    // route without its leading slash, so `/files` opens at `/?screen=files`.
    `Address: /?screen=${summary.route.replace(/^\/+/, '')}`,
    `Menu: ${summary.menuLabel}`,
    `Preview port: ${summary.port}`,
    `GTS vendor and package: ${summary.identity.vendor}.${summary.identity.package} (${PROJECT_IDENTITY_RELATIVE})`,
    '',
    ...(summary.install ? [] : ['Next: npm install']),
    `Edit: ${summary.editPathRelative}`,
    'Run: npm run dev:all (restart it if it is running)',
  ];
}

/** The `code` property of a Node.js system error, when it carries one. */
function errnoCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

/**
 * Paths in messages and output use forward slashes on every platform: a path
 * built with `relative()` or `join()` carries the platform separator, so
 * everything this command prints goes through this one helper.
 */
function displayPath(path: string): string {
  return path.split(sep).join('/');
}

/**
 * A value the substitutions write that carries a `find` string would be
 * written back into the copy and then read by the staged-copy check as a
 * leftover the scaffold failed to substitute, blaming a scaffold that is
 * fine. Refuse such a value instead, before anything is staged: the title
 * (which the keyed kind also writes) as the title's, every other value as
 * the slug's.
 */
function assertNoReservedValues(
  slug: string,
  scaffold: ScreenScaffold,
  values: ScreenValues,
  title: string
): void {
  const finds = scaffold.substitutions
    .map((substitution) => substitution.find)
    .filter((find): find is string => find !== undefined);
  for (const find of finds) {
    if (title.includes(find)) {
      throw new ScreenError(
        'precondition',
        `The title "${title}" contains "${find}", a value the scaffold reserves. ` +
          `Choose another title.`
      );
    }
  }
  for (const substitution of scaffold.substitutions) {
    // The keyed kind writes the title itself, which the loop above covers;
    // a value equal to the title (the labels, the html title) is covered by
    // it too, so the title's message names those.
    if (substitution.find === undefined) continue;
    const value = substitutionValue(substitution.kind, values);
    if (value === undefined || value === title) continue;
    for (const find of finds) {
      if (value.includes(find)) {
        throw new ScreenError(
          'precondition',
          `The slug "${slug}" produces "${value}", which contains "${find}", ` +
            `a value the scaffold reserves. Choose another slug.`
        );
      }
    }
  }
}

/**
 * Every file a keyed substitution lists must hold a JSON object: the kind
 * writes its value into a key of that object, and an array or another
 * non-object cannot carry one. Checked in the precondition phase, before the
 * copy is staged, so a file that fails it leaves the project untouched.
 */
function assertKeyedFilesHoldObjects(scaffoldDir: string, scaffold: ScreenScaffold): void {
  for (const substitution of scaffold.substitutions) {
    if (substitution.find !== undefined) continue;
    for (const entry of substitution.files) {
      for (const file of resolveScaffoldEntry(scaffoldDir, entry)) {
        const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          throw new ScreenError(
            'precondition',
            `The screen scaffold lists ${displayPath(relative(scaffoldDir, file))} for the ` +
              `"${substitution.kind}" substitution, but it does not hold a JSON object.`
          );
        }
      }
    }
  }
}

/**
 * Runs `fill` on a scratch path in `parentDir` that this run alone holds, and
 * removes the path afterwards. `create` has to be an exclusive creation: when
 * the path exists already it throws, and the path, someone else's, stays as it
 * is. The name starts with a dot, so the package scanners skip it
 * (`isNonPackageDirectory` in `scripts/lib/mfe-tools.ts`).
 */
function withOwnScratchPath(
  parentDir: string,
  name: string,
  create: (path: string) => void,
  fill: (path: string) => void
): void {
  const path = join(parentDir, `.${name}.${randomBytes(8).toString('hex')}`);
  create(path);
  try {
    fill(path);
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
}

/**
 * Creates the project identity file before the package is moved into place.
 * The JSON is written to a scratch file next to it and hard-linked onto
 * `project.json`: a link appears whole or not at all, and never replaces a
 * file. Node has no other call that does both, so a file system without hard
 * links (exFAT, FAT, some network shares) is a refusal that prints the file to
 * create by hand; a direct write could be interrupted and leave half a file.
 *
 * When the file exists by then (another run created it after this run resolved
 * the identity), it is read: the pair this run built on continues, any other
 * content is a refusal.
 */
function createIdentityFile(mfePackagesDir: string, identity: ProjectIdentity): void {
  const fileName = basename(PROJECT_IDENTITY_RELATIVE);
  const identityPath = join(mfePackagesDir, fileName);
  if (!existsSync(identityPath)) {
    const content = JSON.stringify(identity);
    try {
      withOwnScratchPath(
        mfePackagesDir,
        fileName,
        (path) => closeSync(openSync(path, 'wx')),
        (path) => {
          writeFileSync(path, `${content}\n`, 'utf8');
          linkSync(path, identityPath);
        }
      );
      return;
    } catch (error) {
      if (!existsSync(identityPath)) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new ScreenError(
          'precondition',
          `Could not create ${PROJECT_IDENTITY_RELATIVE}: ${reason}\n` +
            `Create ${PROJECT_IDENTITY_RELATIVE} by hand with this content and run the command again:\n${content}`
        );
      }
    }
  }

  const existing = readIdentityFile(identityPath);
  if (typeof existing === 'string') throw new ScreenError('precondition', existing);
  if (existing.vendor !== identity.vendor || existing.package !== identity.package) {
    throw new ScreenError(
      'precondition',
      `${PROJECT_IDENTITY_RELATIVE} was created by another run with a different vendor and package. ` +
        `Run the command again.`
    );
  }
}

/**
 * Moves the verified staged copy into `src-app/mfe_packages`. A plain rename
 * covers the normal case. When the staging root and the target live on
 * different mounts (a Docker volume, a dev container) the rename throws
 * `EXDEV`, and the copy then goes through a scratch folder next to the target,
 * which is renamed onto it from the target's own file system. The rename fails
 * when a non-empty folder appeared at the target meanwhile; that failure is a
 * refusal, and the folder stays. On POSIX a rename replaces an empty folder, so
 * an empty one that appeared there is replaced without a refusal.
 */
function moveStagedCopy(stagingDir: string, targetDir: string): void {
  try {
    try {
      renameSync(stagingDir, targetDir);
    } catch (error) {
      if (errnoCode(error) !== 'EXDEV') throw error;
      withOwnScratchPath(
        dirname(targetDir),
        basename(targetDir),
        (path) => mkdirSync(path),
        (path) => {
          cpSync(stagingDir, path, { recursive: true });
          applyScaffoldModes(stagingDir, path);
          renameSync(path, targetDir);
        }
      );
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ScreenError(
      'precondition',
      `Could not move the staged copy into src-app/mfe_packages/${basename(targetDir)}: ${reason}`
    );
  }
}

/**
 * The port the host dev server serves on, resolved the way `dev:all` resolves
 * it: the FRONTX_VERIFY_HOST_PORT variable, then the project's Vite config,
 * then Vite's own default. A screen never takes this port. A variable the
 * preflight refuses is refused here too: the run would otherwise pick a port
 * `dev:all` does not agree with. A Vite config that cannot be loaded is no
 * reason to stop: in a project whose packages are not built yet it never can
 * be, so one line says which port was assumed and why.
 */
async function resolveHostDevPort(projectRoot: string): Promise<number> {
  const { resolveEnvHostPort, resolveHostPort, viteConfigPort } = await import('../verify-preflight.js');
  const env = resolveEnvHostPort(process.env);
  if (env.error !== undefined) throw new ScreenError('precondition', env.error);
  return resolveHostPort({
    flagPort: undefined,
    envPort: env.port,
    configRoot: projectRoot,
    resolveConfigPort: viteConfigPort,
    scriptName: 'new-screen',
    configFailureLine: (cause, port) =>
      `[new-screen] the project's Vite config could not be loaded, so port ${port} was assumed for the host: ` +
      `${cause.replace(/\.$/, '')}. If the project's packages are not built yet, \`npm run build:packages\` fixes this.`,
  }).then((resolution) => resolution.port);
}

/**
 * The form two route strings are compared in: leading and trailing `/`
 * stripped, lowercased. An existing package may declare its route without the
 * leading slash (`"route": "files"` for the address `/files`), and the scan
 * has to refuse both spellings of the same address.
 */
function normalizedRoute(route: string): string {
  return route.replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();
}

/**
 * Refuses a slug whose identifiers a package of the project already carries:
 * the package name, the route, or one of the three GTS instance ids, as an id
 * the package defines or one it refers to. A type id reserves nothing. The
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

  for (const name of listPackageDirectories(mfePackagesDir).sort()) {
    // `shared` is scanned too: it is no package, but its names are still taken.
    if (name.startsWith('.')) continue;
    const packagePath = join(mfePackagesDir, name);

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
    if (screenRoutes(mfeJson).some((value) => normalizedRoute(value) === normalizedRoute(route))) {
      throw new ScreenError(
        'precondition',
        `The route ${route} is already taken by src-app/mfe_packages/${name}/mfe.json. Choose another slug.`
      );
    }
    const instances = instanceFields([...collectGtsIds(mfeJson), ...collectInstanceReferences(mfeJson)]);
    for (const id of ids) {
      const field = instances.get(id);
      if (field !== undefined) {
        throw new ScreenError(
          'precondition',
          `The GTS id ${id} is already present in src-app/mfe_packages/${name}/mfe.json, in the field ${field}. Choose another slug.`
        );
      }
    }
  }
}

/**
 * Refuses a package name the project already uses in a workspace folder
 * outside `src-app/mfe_packages`: every entry of the root `package.json`'s
 * `workspaces` is scanned for a package.json whose `name` the new screen
 * would take, so a collision surfaces as a refusal instead of as a failed
 * `npm install` after the package is already in place. The field is read in
 * both forms npm accepts, the array and the object `{ "packages": [...] }`.
 * Literal paths and `<dir>/*` entries are scanned: a literal entry is one
 * package folder, a `<dir>/*` entry is scanned through every package folder
 * under `dir`. Other glob shapes (for example `tools/**`) are not expanded by
 * this scan, and for those a duplicate name is reported by `npm install`
 * after the package is created. The route and GTS id checks stay on
 * `src-app/mfe_packages`, whose manifests carry them.
 */
function assertNoWorkspaceNameConflict(projectRoot: string, packageName: string): void {
  const rootPackageJsonPath = join(projectRoot, 'package.json');
  if (!existsSync(rootPackageJsonPath)) return;
  let workspaces: unknown;
  try {
    const parsed: unknown = JSON.parse(readFileSync(rootPackageJsonPath, 'utf8'));
    workspaces =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>).workspaces
        : undefined;
  } catch {
    // A root package.json that does not parse is not this command's refusal
    // to make; npm install reports it on its own terms.
    return;
  }
  const entries = workspaceEntries(workspaces);
  if (entries === undefined) return;

  for (const raw of entries) {
    if (typeof raw !== 'string' || raw === '') continue;
    if (raw.endsWith('/*')) {
      const directory = raw.slice(0, -2);
      if (directory === '') continue;
      let names: string[];
      try {
        names = readdirSync(join(projectRoot, directory)).sort();
      } catch {
        // A workspace glob with no folder on disk holds no package either.
        continue;
      }
      for (const name of names) {
        // npm's workspace globs do not match dot folders.
        if (name.startsWith('.')) continue;
        refuseTakenWorkspaceName(
          join(projectRoot, directory, name, 'package.json'),
          `${directory}/${name}/package.json`,
          packageName
        );
      }
      continue;
    }
    if (!raw.includes('*')) {
      // A plain entry is one package folder, not a glob.
      refuseTakenWorkspaceName(
        join(projectRoot, raw, 'package.json'),
        `${raw}/package.json`,
        packageName
      );
    }
    // Any other glob shape stays unscanned.
  }
}

/**
 * The workspace glob entries a root `package.json` declares, in both forms
 * npm accepts: the plain array, and the object `{ "packages": [...] }`. Any
 * other shape (an object without a `packages` array, a string) declares
 * nothing this scan can read.
 */
function workspaceEntries(workspaces: unknown): string[] | undefined {
  if (Array.isArray(workspaces)) return workspaces.filter((raw): raw is string => typeof raw === 'string');
  if (typeof workspaces !== 'object' || workspaces === null) return undefined;
  const packages = (workspaces as Record<string, unknown>).packages;
  if (!Array.isArray(packages)) return undefined;
  return packages.filter((raw): raw is string => typeof raw === 'string');
}

/** Refuses when one workspace `package.json` already carries the new name. */
function refuseTakenWorkspaceName(
  packageJsonPath: string,
  displayPath: string,
  packageName: string
): void {
  if (!existsSync(packageJsonPath)) return;
  try {
    const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as Record<string, unknown>).name === packageName
    ) {
      throw new ScreenError(
        'precondition',
        `The package name ${packageName} is already taken by ${displayPath}. Choose another slug.`
      );
    }
  } catch (error) {
    if (error instanceof ScreenError) throw error;
    // An unparseable package.json carries a name nobody can match; the
    // build scanners report it on their own terms.
  }
}

/**
 * Copies the scaffold into `stagingDir` without the omitted paths and without
 * what no copy takes (`NEVER_COPIED`).
 */
function stageScaffoldCopy(scaffoldDir: string, scaffold: ScreenScaffold, stagingDir: string): void {
  const omitted = scaffoldOmittedPaths(scaffoldDir, scaffold);
  mkdirSync(stagingDir, { recursive: true });
  copyTree(scaffoldDir, scaffoldDir, stagingDir, omitted);
}

function copyTree(
  sourceDir: string,
  scaffoldRoot: string,
  targetDir: string,
  omitted: ReadonlySet<string>
): void {
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    const source = join(sourceDir, entry.name);
    if (omitted.has(source) || isNeverCopied(entry.name)) continue;
    // A link in the scaffold would be copied as the content of whatever it
    // names (or fail on a dangling one); the scaffold is a plain file tree.
    if (entry.isSymbolicLink()) {
      throw new ScreenError(
        'precondition',
        `The screen scaffold contains a symbolic link at ${displayPath(relative(scaffoldRoot, source))}. ` +
          `Replace it with a real file in the scaffold and its scaffold.json.`
      );
    }
    if (entry.isDirectory()) {
      const target = join(targetDir, entry.name);
      mkdirSync(target, { recursive: true });
      copyTree(source, scaffoldRoot, target, omitted);
      continue;
    }
    // The content only: a read-only file could not take its substitutions.
    writeFileSync(join(targetDir, entry.name), readFileSync(source));
  }
}

/**
 * Gives the finished copy the permissions of the scaffold it was made from.
 * Its folders stay writable for their owner, because both the move into place
 * and the removal of a failed copy write into them; the folders the scaffold
 * keeps read-only are returned, deepest first, to be closed after the move.
 * Only the read, write and execute bits are taken over, setgid is not.
 */
function applyScaffoldModes(scaffoldDir: string, copyDir: string): Array<{ path: string; mode: number }> {
  const readOnlyFolders: Array<{ path: string; mode: number }> = [];
  const apply = (path: string): void => {
    const copy = join(copyDir, path);
    const mode = statSync(join(scaffoldDir, path)).mode & 0o777;
    if (!statSync(copy).isDirectory()) {
      chmodSync(copy, mode);
      return;
    }
    for (const name of readdirSync(copy)) apply(join(path, name));
    chmodSync(copy, mode | 0o700);
    if ((mode & 0o700) !== 0o700) readOnlyFolders.push({ path, mode });
  };
  apply('');
  return readOnlyFolders;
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
          // The precondition phase already refused a non-object; the guard
          // stays so the write below only ever touches a real object.
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new ScreenError(
              'precondition',
              `The screen scaffold lists ${displayPath(relative(stagingDir, file))} for the "${substitution.kind}" substitution, but it does not hold a JSON object.`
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
 * left anywhere, the manifests parse, are consistent and hold the new
 * screen's values, its id, domain and route on one extension, and the three
 * GTS instance ids are distinct. Any refusal
 * here happens before the rename, so the project is unchanged.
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
          `The staged copy still contains "${find}" in ${displayPath(relative(stagingDir, file))}; ` +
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
  const stagedName = (packageJson as Record<string, unknown>).name;
  if (stagedName !== values.packageName) {
    throw new ScreenError(
      'precondition',
      `The staged copy's package.json holds the name ${JSON.stringify(stagedName ?? null)} instead of ` +
        `${values.packageName}: the scaffold's scaffold.json does not substitute the package name. ` +
        `Update the scaffold and its scaffold.json together.`
    );
  }
  const stagedPort = declaredPreviewPort(stagingDir);
  if (`--port ${stagedPort}` !== values.previewPort) {
    throw new ScreenError(
      'precondition',
      `The staged copy's package.json declares ` +
        `${stagedPort === undefined ? 'no preview port' : `the preview port ${stagedPort}`} instead of ` +
        `"${values.previewPort}": the scaffold's scaffold.json does not substitute the preview port. ` +
        `Update the scaffold and its scaffold.json together.`
    );
  }
  // Each id in the field that defines it: the same id elsewhere only refers to it.
  const definingFields: Array<[id: string, field: RegExp]> = [
    [values.gtsManifestInstance, /^manifest\.id$/],
    [values.gtsEntryInstance, /^entries\[\d+\]\.id$/],
    [values.gtsExtensionInstance, /^extensions\[\d+\]\.id$/],
  ];
  const located = collectGtsIds(mfeJson);
  const missing = definingFields
    .filter(([id, field]) => !instanceFields(located.filter((at) => field.test(at.field))).has(id))
    .map(([id]) => `the GTS id ${id}`);
  const manifest = mfeJson as Record<string, unknown>;
  const extensions: unknown[] = Array.isArray(manifest.extensions) ? manifest.extensions : [];
  // What each extension has of the new screen: its id, the screen domain, its route.
  const screens = extensions.map((raw, index) => {
    const extension = raw as { id?: unknown; domain?: unknown; route?: unknown } | null;
    const field = `extensions[${index}]`;
    return {
      field,
      hasId: instanceFields([{ field, id: extension?.id }]).has(values.gtsExtensionInstance),
      inScreenDomain: extension?.domain === FRONTX_SCREEN_DOMAIN,
      // The two spellings the router reads as the slug (`deriveExtensionToken()` in
      // @gears-frontx/routing): one leading slash or none. It takes no upper case, no
      // trailing slash and no second slash, and the host disables a screen it cannot take.
      hasRoute: extension?.route === values.route || extension?.route === values.route.slice(1),
    };
  });
  if (!screens.some((screen) => screen.hasRoute)) missing.push(`the screen route ${values.route}`);
  if (missing.length > 0) {
    throw new ScreenError(
      'precondition',
      `The staged copy's mfe.json does not hold ${missing.join(', ')}: ` +
        `the scaffold's scaffold.json does not substitute it. ` +
        `Update the scaffold and its scaffold.json together.`
    );
  }
  // All three on one extension: apart, the new screen has no route of its own.
  const own = screens.filter((screen) => screen.hasId);
  if (!own.some((screen) => screen.inScreenDomain && screen.hasRoute)) {
    const [{ field, inScreenDomain, hasRoute }] = own;
    const lacking = [
      ...(inScreenDomain ? [] : [`the domain ${FRONTX_SCREEN_DOMAIN}`]),
      ...(hasRoute ? [] : [`the screen route ${values.route}`]),
    ];
    throw new ScreenError(
      'precondition',
      `${field} of the staged copy's mfe.json has the GTS id ${values.gtsExtensionInstance} ` +
        `but not ${lacking.join(', ')}: the new screen needs the id, the domain and the route on one extension. ` +
        `Update the scaffold and its scaffold.json together.`
    );
  }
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

/**
 * The instance segments of the GTS ids among these values, each with the first
 * field that holds it. The segments are for exact comparison: a substring test
 * would take an existing `.v10` instance for the new `.v1`, and any other
 * string that merely contains the id as well.
 */
function instanceFields(located: LocatedGtsId[]): Map<string, string> {
  const fields = new Map<string, string>();
  for (const { field, id } of located) {
    const segment = typeof id === 'string' ? gtsInstanceSegment(id)?.segment : undefined;
    if (segment !== undefined && !fields.has(segment)) fields.set(segment, field);
  }
  return fields;
}

/**
 * The routes a manifest's screens open at: the `route` of every extension of
 * the screen domain. A `route` elsewhere is no screen address; a domain's, for
 * one, names the query parameter the domain reads.
 */
function screenRoutes(mfeJson: unknown): string[] {
  const extensions = (mfeJson as { extensions?: unknown } | null)?.extensions;
  if (!Array.isArray(extensions)) return [];
  return extensions.flatMap((extension: { domain?: unknown; route?: unknown } | null) =>
    extension?.domain === FRONTX_SCREEN_DOMAIN && typeof extension.route === 'string' ? [extension.route] : []
  );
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
  if (existsSync(homeScreen)) return displayPath(relative(projectRoot, homeScreen));
  return `src-app/mfe_packages/${slug}-mfe`;
}

/**
 * The install step the CLI runs: `npm install` in the project root, stdio
 * inherited, resolved from node's own bin directory the way the other
 * scripts resolve sibling CLIs. Throws when npm exits non-zero.
 */
function runNpmInstall(projectRoot: string): void {
  const npm = join(NODE_BIN_DIR, process.platform === 'win32' ? 'npm.cmd' : 'npm');
  // On Windows npm is a .cmd shim, which Node can only spawn through a shell;
  // elsewhere the fixed argument list is kept exact. The shell splits an
  // unquoted command at spaces, and Node usually lives under a path with one
  // (`C:\Program Files\nodejs`), so the command is quoted there. A literal
  // `%NAME%` in that path stays unsupported: cmd.exe expands it inside quotes,
  // and npm.cmd expands its own path once more through CALL, so escaping it
  // here would not be enough. The package is created; run npm install by hand.
  const onWindows = process.platform === 'win32';
  const result = spawnSync(onWindows ? `"${npm}"` : npm, ['install'], {
    stdio: 'inherit',
    cwd: projectRoot,
    shell: onWindows,
  });
  if (result.error !== undefined) {
    throw new Error(result.error.message);
  }
  if (result.status !== 0) {
    throw new Error(`npm install exited with code ${result.status}.`);
  }
}
