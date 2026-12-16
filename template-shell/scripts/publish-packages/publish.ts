/**
 * The publish step: the package list `generated-packages.json` and the bare
 * manifest each package serves at `mfe/<package>/mfe-manifest.<hash>.json`,
 * named by the content hash of its bytes.
 *
 * Every package is read and validated first, so a refusal happens before
 * anything is written. A refused run on a shell `dist/` leaves that `dist/`
 * exactly as it was: its package list and `mfe/` still describe the packages
 * it served. A refused development run removes the package list of an earlier
 * run, because a reader that finds an old list mounts the last good packages
 * and nothing points at the failed run.
 *
 * Two targets share that path and differ only in addresses:
 *   - development (`public/`): each package is addressed at its preview
 *     server, so its manifest carries that address as `metaData.publicPath` and
 *     its label dictionaries are addressed there too;
 *   - a shell `dist/`: `mfe/` and the package list are replaced by the packages
 *     present and built in this checkout; each package is copied into
 *     `dist/mfe/<package>/` first,
 *     then its bare manifest is written beside the copy as
 *     `mfe/<package>/mfe-manifest.<hash>.json`, so the served file is the bare
 *     manifest whatever the copy brought; its `publicPath` is `mfe/<package>/`
 *     and its label dictionaries are served from the copy at
 *     `mfe/<package>/<file>`.
 *
 * A record carries `manifestUrl`, relative to the package list, and never a
 * manifest; the shell derives no address by convention. The name carries the
 * hash of the manifest's bytes, so a manifest is never replaced in place: a
 * tab that booted with a package list fetches the manifest that list names.
 * Every manifest is written before the package list, so the list never names a
 * file that is not there.
 */

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative, sep } from 'node:path';

import { discoverPackages, readPackageSource, buildEntries, buildManifest, type PackageSource } from './read-package.js';
import { atPreviewPort, resolvePublicPath } from './preview-address.js';
import type { BareManifest, LabelDictionaryLocation, PackageRecord } from './types.js';

/** The package list the shell reads at runtime. */
export const BOOT_FILE = 'generated-packages.json';

/** The folder holding one sub-folder per package, next to the package list. */
export const MFE_DIR = 'mfe';

/** The length of the content hash in the name of a served manifest, as in the name of an own chunk. */
export const MANIFEST_HASH_LENGTH = 8;

/** The file name of a package's own enriched manifest, written by its build into its `dist/`. */
export const ENRICHED_MANIFEST_FILE = 'mfe-manifest.json';

/** The build output folder of a package that the copy takes its files from. */
export const PACKAGE_DIST = 'dist';

/**
 * Top-level entries of a package's `dist/` the shell never reads: the
 * standalone preview page, the build statistics, and the package's enriched
 * manifest, whose content the record and the bare manifest already carry. Every
 * federation type bundle (a top-level name starting with `@mf-types`) is left
 * out as well.
 */
const LEFT_OUT = new Set(['index.html', 'mf-stats.json', ENRICHED_MANIFEST_FILE]);

/** Development: write `public/generated-packages.json` and `public/mfe/<package>/mfe-manifest.<hash>.json`. */
export interface DevTarget {
  mode: 'dev';
  publicDir: string;
  /** `--base-url`: the address every package is served at, when given. */
  baseUrl: string | null;
  /**
   * The port a package's preview was moved to, keyed by package directory name
   * (`--preview-port`, passed by `dev:all` only for a preview it moved). A
   * package named here is addressed at its resolved publicPath with only the
   * port replaced; every other package is addressed exactly as without it.
   */
  previewPorts: ReadonlyMap<string, number>;
}

/** A built shell `dist/`: lay the packages out in it and write its package list. */
export interface DistTarget {
  mode: 'dist';
  distDir: string;
}

export interface PublishOptions {
  /** The directory holding the MFE packages. */
  mfePackagesDir: string;
  /** Each package's enriched manifest, relative to the package (`dist/mfe-manifest.json`). */
  mfeManifestPath: string;
  target: DevTarget | DistTarget;
}

interface PlannedPackage {
  source: PackageSource;
  record: PackageRecord;
  manifest: BareManifest;
  /** The exact bytes of the served manifest. */
  manifestText: string;
  /** The file name of the served manifest inside its folder `mfe/<package>/`. */
  manifestFile: string;
}

/** The bytes a bare manifest is written as. */
export function manifestTextOf(manifest: BareManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The file a served manifest is named: `mfe-manifest.<hash>.json`, the hash being that of its exact bytes. */
export function servedManifestFile(manifestText: string): string {
  const hash = createHash('sha256').update(manifestText).digest('hex').slice(0, MANIFEST_HASH_LENGTH);
  return `mfe-manifest.${hash}.json`;
}

/** `mfe/<package>/<manifest file>`, relative to the package list, in every target. */
export function manifestUrlFor(packageDir: string, manifestFile: string): string {
  return `${MFE_DIR}/${packageDir}/${manifestFile}`;
}

/** The `publicPath` a package gets in a shell `dist/`: its folder, relative to the package list. */
export function distPublicPath(packageDir: string): string {
  return `${MFE_DIR}/${packageDir}/`;
}

function outputDirOf(target: PublishOptions['target']): string {
  return target.mode === 'dev' ? target.publicDir : target.distDir;
}

/** Remove the package list at `bootFile` after a failed run. */
export function discardPackageList(bootFile: string): void {
  try {
    // `force` makes a missing file a no-op, which is the common case: most
    // failures happen on a tree that never published successfully.
    rmSync(bootFile, { force: true });
  } catch (err) {
    // A failure to unlink (a read-only mount, a directory in the file's place)
    // must not replace the error that is already on its way to the operator -
    // that one names the id or the package to fix, this one would only name
    // the path. Reported as a warning and swallowed so the original throws.
    console.error(
      `Warning: could not remove ${bootFile} after a failed run ` +
        `(${err instanceof Error ? err.message : String(err)}). ` +
        `It may hold the output of an earlier run - delete it before trusting it.`
    );
  }
}

/**
 * Publish every package of `options.mfePackagesDir` to the target.
 *
 * @returns The package directory names published, in package list order
 */
export function publishPackages(options: PublishOptions): string[] {
  const { mfePackagesDir, mfeManifestPath, target } = options;
  const bootFile = join(outputDirOf(target), BOOT_FILE);

  // A shell-only seed (no `add mfe` applied yet, or every MFE removed) never
  // creates `src-app/mfe_packages/`. That is a valid, working topology - not
  // an error - so this degrades to an empty package list instead of throwing
  // ENOENT.
  if (!existsSync(mfePackagesDir)) {
    console.log(`No MFE packages directory found at ${mfePackagesDir} — writing empty package list.`);
  }

  let packageDirs: string[];
  try {
    packageDirs = discoverPackages(mfePackagesDir);
    console.log(`Found ${packageDirs.length} MFE package(s):`);
    packageDirs.forEach((p) => console.log(`  - ${p}`));
    if (target.mode === 'dev') {
      assertPreviewPortsNameKnownPackages(target.previewPorts, packageDirs);
    } else if (!existsSync(target.distDir)) {
      throw new Error(`${target.distDir} does not exist. Pass the dist/ of the built shell.`);
    }

    const planned = packageDirs
      .map((dir) => readPackageSource(mfePackagesDir, dir, mfeManifestPath))
      .map((source) => planPackage(source, target, mfeManifestPath));
    assertManifestIdsAreUnique(planned);
    if (target.mode === 'dist') {
      // Every check is made here, on the packages' own `dist/` folders, before
      // anything in the shell's `dist/` is removed or written.
      planned.forEach((plan) => assertDictionariesBuilt(plan.source, plan.manifestFile));
    }

    if (target.mode === 'dev') {
      writeDev(target, planned, bootFile);
    } else {
      writeDist(target, planned, bootFile);
    }
  } catch (err) {
    // A refused run on a shell `dist/` has written nothing there, and a failed
    // write has already removed the list (`writeDist`).
    if (target.mode === 'dev') discardPackageList(bootFile);
    throw err;
  }

  console.log(`\nGenerated ${bootFile}`);
  return packageDirs;
}

function assertPreviewPortsNameKnownPackages(previewPorts: ReadonlyMap<string, number>, packageDirs: string[]): void {
  // A moved port for a package this run does not publish would leave that
  // package's preview unreachable from its manifest without a word.
  const unknown = [...previewPorts.keys()].filter((name) => !packageDirs.includes(name));
  if (unknown.length > 0) {
    throw new Error(`--preview-port names no published MFE package: ${unknown.join(', ')}`);
  }
}

function planPackage(source: PackageSource, target: PublishOptions['target'], mfeManifestPath: string): PlannedPackage {
  const { packageDir, pkgPath, enriched } = source;
  const publicPath =
    target.mode === 'dev'
      ? atPreviewPort(
          resolvePublicPath(enriched, pkgPath, packageDir, target.baseUrl),
          packageDir,
          target.previewPorts,
          target.baseUrl,
          mfeManifestPath,
        )
      : distPublicPath(packageDir);

  // The declared `{ language, file }` becomes the explicit address where that
  // file is served; no address is derived from the manifest or the MFE's
  // location by the reader.
  const labelDictionaries: LabelDictionaryLocation[] | undefined = source.labelDictionaries?.map(
    ({ language, file }) => ({ language, url: dictionaryUrl(target, packageDir, publicPath, file) }),
  );

  const manifest = buildManifest(enriched.manifest, publicPath);
  const manifestText = manifestTextOf(manifest);
  const manifestFile = servedManifestFile(manifestText);

  const record: PackageRecord = {
    ...(enriched.domains !== undefined && { domains: enriched.domains }),
    entries: buildEntries(enriched.entries),
    extensions: enriched.extensions,
    ...(enriched.schemas !== undefined && { schemas: enriched.schemas }),
    ...(labelDictionaries !== undefined && { labelDictionaries }),
    manifestUrl: manifestUrlFor(packageDir, manifestFile),
  };
  return { source, record, manifest, manifestText, manifestFile };
}

/**
 * Where a label dictionary file is served: in a shell `dist/`, from the package
 * copy, relative to the package list; in development, on the package's preview
 * server, which serves the file at its `publicPath`.
 */
function dictionaryUrl(target: PublishOptions['target'], packageDir: string, publicPath: string, file: string): string {
  if (target.mode === 'dist') {
    return `${distPublicPath(packageDir)}${file}`;
  }
  try {
    return new URL(file, publicPath).href;
  } catch {
    throw new Error(
      `[${packageDir}] its label dictionary ${file} is served by the preview server, but the package's publicPath ` +
        `"${publicPath}" is not an absolute URL. Give its package.json preview script a --port, or set ` +
        `manifest.remoteEntry in its mfe.json to the address of its preview server.`
    );
  }
}

/**
 * Refuse a manifest id that two packages declare, naming both, before anything
 * is written: the id names one manifest, and two packages serving it would
 * leave the one a host registers to chance.
 */
function assertManifestIdsAreUnique(planned: PlannedPackage[]): void {
  const byId = new Map<string, string[]>();
  for (const { source, manifest } of planned) {
    byId.set(manifest.id, [...(byId.get(manifest.id) ?? []), source.packageDir]);
  }
  for (const [id, packageDirs] of byId) {
    if (packageDirs.length > 1) {
      throw new Error(
        `Manifest ${id} is declared by more than one package: ${packageDirs.join(', ')}. ` +
          `Give each package its own manifest id in its mfe.json and rebuild.`
      );
    }
  }
}

function writeText(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf-8');
}

function writeJson(file: string, value: unknown): void {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

function writeDev(target: DevTarget, planned: PlannedPackage[], bootFile: string): void {
  // Before anything is removed: a hard stop part-way must not leave an old
  // list pointing at removed manifests. Removing `public/mfe/` also removes the
  // manifests an earlier run named, so `public/` never accumulates them; the
  // history of a release lives in `publish:release`, never here.
  discardPackageList(bootFile);
  const mfeDir = join(target.publicDir, MFE_DIR);
  rmSync(mfeDir, { recursive: true, force: true });
  // Every manifest before the package list that names it.
  for (const { source, manifestText, manifestFile } of planned) {
    writeText(join(mfeDir, source.packageDir, manifestFile), manifestText);
  }
  writeJson(bootFile, planned.map(({ record }) => record));
}

function writeDist(target: DistTarget, planned: PlannedPackage[], bootFile: string): void {
  // Before anything is removed: a hard stop part-way must not leave an old
  // list pointing at removed or half-copied manifests.
  discardPackageList(bootFile);
  const mfeDir = join(target.distDir, MFE_DIR);
  rmSync(mfeDir, { recursive: true, force: true });
  // Every manifest before the package list that names it.
  for (const { source, manifestText, manifestFile } of planned) {
    const packageFolder = join(mfeDir, source.packageDir);
    copyPackageDist(join(source.pkgPath, PACKAGE_DIST), packageFolder);
    // After the copy, so the served file is the bare manifest whatever the copy brought.
    writeText(join(packageFolder, manifestFile), manifestText);
  }
  writeJson(bootFile, planned.map(({ record }) => record));
}

/** Whether the copy of a package's `dist/` brings the entry named by its first path segment. */
function isCopied(topLevel: string): boolean {
  return !topLevel.startsWith('@mf-types') && !LEFT_OUT.has(topLevel);
}

/**
 * Every label dictionary the record addresses must be in the package's own
 * `dist/` as a regular file the copy brings, other than the served manifest; a
 * dictionary the build left out of `dist/` would be recorded at an address that
 * serves nothing. Read from the package's `dist/`, so the check needs nothing
 * written in the shell's `dist/`.
 */
function assertDictionariesBuilt(source: PackageSource, manifestFile: string): void {
  for (const { file } of source.labelDictionaries ?? []) {
    const built = join(source.pkgPath, PACKAGE_DIST, file);
    const isRegularFile = existsSync(built) && statSync(built).isFile();
    const copied = isCopied(normalize(file).split(sep)[0]);
    if (!isRegularFile || !copied || normalize(file) === manifestFile) {
      throw new Error(
        `[${source.packageDir}] label dictionary ${file} is declared in its mfe.json but is not in its ` +
          `${PACKAGE_DIST}/ as a file of its own. Build the package so ${file} is copied from public/ into ${PACKAGE_DIST}/.`
      );
    }
  }
}

function copyPackageDist(from: string, to: string): void {
  cpSync(from, to, {
    recursive: true,
    filter: (source) => {
      if (source === from) return true;
      const topLevel = relative(from, source).split(sep)[0];
      return isCopied(topLevel);
    },
  });
}
