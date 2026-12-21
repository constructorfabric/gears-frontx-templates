/**
 * Discovery and reading of the MFE packages the publish step covers.
 *
 * Every package goes through the same path: found by the `scripts/lib/mfe-tools.ts`
 * rules, its enriched `dist/mfe-manifest.json` read and refused when incomplete,
 * its GTS ids and label dictionaries validated. What is written from it, and
 * where, is decided by the publish target.
 *
 * A package whose `mfe.json` declares `"templateExample": true` is left out
 * entirely: it is content the template ships to be read and copied, and an
 * applied project that registered it would offer screens its developer never
 * asked for. `FRONTX_INCLUDE_TEMPLATE_EXAMPLES=1` puts them back, for a run
 * that means to watch the shipped examples rather than read them.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  isNonPackageDirectory,
  isTemplateExamplePackage,
  listPackageDirectories,
  templateExamplesIncluded,
  templateExamplesSkippedNotice,
} from '../lib/mfe-tools.js';
import { assertGtsIdsAreValid } from './gts-ids.js';
import { validateLabelDictionaries } from './label-dictionaries.js';
import type {
  BareManifest,
  DeclaredLabelDictionary,
  PackageEntry,
  RawEnrichedMfeJson,
  RawEntry,
  RawManifest,
} from './types.js';

/** A package read and validated, ready for a target to publish. */
export interface PackageSource {
  packageDir: string;
  /** The package's directory under the packages directory. */
  pkgPath: string;
  enriched: RawEnrichedMfeJson;
  labelDictionaries: DeclaredLabelDictionary[] | undefined;
}

/** The package directories to publish, in directory order. */
export function discoverPackages(mfePackagesDir: string): string[] {
  const includeExamples = templateExamplesIncluded();
  const discovered: string[] = [];
  const skippedExamples: string[] = [];

  for (const dir of listPackageDirectories(mfePackagesDir)) {
    // The same non-package rule the other scanners apply, so `shared` and
    // dot-directories are out of all of them.
    if (isNonPackageDirectory(dir)) continue;

    const pkgPath = join(mfePackagesDir, dir);
    if (!existsSync(join(pkgPath, 'mfe.json'))) continue;

    // A package the template ships as an example or as the copy-from scaffold
    // contributes no extension to the package list, so nothing of it reaches
    // the registry the host's navigation menu is built from. Excluding it here
    // rather than in the menu covers every consumer of the list at once.
    if (!includeExamples && isTemplateExamplePackage(pkgPath)) {
      skippedExamples.push(dir);
      continue;
    }

    discovered.push(dir);
  }

  if (skippedExamples.length > 0) {
    console.log(templateExamplesSkippedNotice(skippedExamples));
  }

  return discovered;
}

/** Read and validate one package; throws, naming the package, when it cannot be published. */
export function readPackageSource(
  mfePackagesDir: string,
  packageDir: string,
  mfeManifestPath: string,
): PackageSource {
  const pkgPath = join(mfePackagesDir, packageDir);
  const enriched = readEnrichedMfeJson(pkgPath, packageDir, mfeManifestPath);
  assertRequiredCollectionsArePresent(enriched, packageDir, mfeManifestPath);
  assertManifestExposesEntries(enriched, packageDir, mfeManifestPath);
  assertGtsIdsAreValid(enriched, pkgPath, packageDir, mfeManifestPath);
  const labelDictionaries = validateLabelDictionaries(enriched, pkgPath, packageDir, mfeManifestPath);
  return { packageDir, pkgPath, enriched, labelDictionaries };
}

function readEnrichedMfeJson(pkgPath: string, packageDir: string, mfeManifestPath: string): RawEnrichedMfeJson {
  const manifestFilePath = join(pkgPath, mfeManifestPath);
  if (!existsSync(manifestFilePath)) {
    throw new Error(
      `[${packageDir}] ${mfeManifestPath} not found. ` +
        `Build the MFE package first and ensure the vitePluginMfeGts plugin (@gears-frontx/vite-plugin-mfe-gts) is configured in vite.config.ts.`
    );
  }
  let mfeJson: RawEnrichedMfeJson;
  try {
    mfeJson = JSON.parse(readFileSync(manifestFilePath, 'utf-8')) as RawEnrichedMfeJson;
  } catch (err) {
    throw new Error(`[${packageDir}] Cannot parse ${mfeManifestPath}: ${String(err)}`);
  }
  if (!mfeJson.manifest?.metaData) {
    throw new Error(
      `[${packageDir}] ${mfeManifestPath} is missing manifest.metaData. ` +
        `Build the MFE package first and ensure the vitePluginMfeGts plugin (@gears-frontx/vite-plugin-mfe-gts) is configured in vite.config.ts.`
    );
  }
  return mfeJson;
}

/**
 * Refuse a manifest that does not carry both collections the package list is
 * built from.
 *
 * `entries` and `extensions` are required by the contract, and the vitePluginMfeGts
 * plugin writes both, so an absent one means an incomplete build rather than a
 * package that chose to have none - an MFE with no extensions writes
 * `"extensions": []`.
 *
 * Treating absence as "nothing to check" is worse than it sounds in either
 * direction. Without `entries`, validation passed and `buildEntries` then died
 * on `Cannot read properties of undefined (reading 'map')`, a stack pointing
 * at this script rather than at the package. Without `extensions`, the run
 * stayed green: the package list was written with the key silently dropped, which
 * is the empty navigation menu the GTS id gate exists to prevent, arrived at
 * by a different road. Both are named here, before anything reads them.
 */
function assertRequiredCollectionsArePresent(
  mfeJson: RawEnrichedMfeJson,
  packageDir: string,
  mfeManifestPath: string,
): void {
  const missing = (['entries', 'extensions'] as const).filter(
    (field) => !Array.isArray(mfeJson[field])
  );

  if (missing.length === 0) {
    return;
  }

  const named = missing.map((field) => `'${field}'`).join(' and ');
  throw new Error(
    `[${packageDir}] ${mfeManifestPath} carries no ${named} ` +
      `${missing.length === 1 ? 'array' : 'arrays'}.\n` +
      `Both are required, and the vitePluginMfeGts plugin writes them, so this is an ` +
      `incomplete build rather than a package without any: an MFE that contributes ` +
      `nothing still writes an empty array. Rebuild the package.`
  );
}

/**
 * Refuse a manifest that names no exposed module. `exposes` is how the
 * served manifest says which entries it serves; a build that wrote none is
 * an older producer's, and the host could never bind its entries.
 */
function assertManifestExposesEntries(
  mfeJson: RawEnrichedMfeJson,
  packageDir: string,
  mfeManifestPath: string,
): void {
  const exposes = mfeJson.manifest.exposes;
  if (exposes === null || typeof exposes !== 'object' || Object.keys(exposes).length === 0) {
    throw new Error(
      `[${packageDir}] ${mfeManifestPath} manifest carries no 'exposes'. ` +
        `A manifest names the entries each exposed module serves; rebuild the package with a ` +
        `current vitePluginMfeGts plugin (@gears-frontx/vite-plugin-mfe-gts).`
    );
  }
}

/**
 * The bare manifest a package serves: `id`, `metaData` and the expose records,
 * unit table and fetch lists, with `publicPath` as the target resolves it for
 * the package.
 */
export function buildManifest(rawManifest: RawManifest, publicPath: string): BareManifest {
  return {
    id: rawManifest.id,
    metaData: {
      // Inject resolved publicPath — overrides the "/" placeholder from the build
      publicPath,
      // The shared-file base the producer recorded, when it did: unit
      // locations resolve against
      // it instead of publicPath. Copied through unchanged — the runtime
      // applies the same resolution rules as for any unit location.
      ...(rawManifest.metaData.sharedBase !== undefined
        ? { sharedBase: rawManifest.metaData.sharedBase }
        : {}),
    },
    // The expose records, the unit table and the fetch lists pass through
    // unchanged: the served manifest names the entries each exposed module
    // serves, and the runtime reads the list, requests its missing units
    // together with the entry module in one round and mints them in order.
    exposes: rawManifest.exposes,
    units: rawManifest.units,
    lists: rawManifest.lists,
  };
}

/** The entries of a record: pure GTS entity instances, with no manifest, module or asset fields. */
export function buildEntries(entries: RawEntry[]): PackageEntry[] {
  return entries.map((entry) => {
    const out: PackageEntry = {
      id: entry.id,
      requiredProperties: entry.requiredProperties,
      actions: entry.actions,
      domainActions: entry.domainActions,
    };

    if (entry.optionalProperties !== undefined) {
      out.optionalProperties = entry.optionalProperties;
    }

    return out;
  });
}
