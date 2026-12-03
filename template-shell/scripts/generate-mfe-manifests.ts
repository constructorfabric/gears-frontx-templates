#!/usr/bin/env node

/**
 * MFE Manifest Generation Script
 *
 * Reads the enriched mfe-manifest.json (produced by the vitePluginMfeGts Vite
 * plugin (`@gears-frontx/vite-plugin-mfe-gts`) into each MFE's dist directory) and writes the aggregated manifest
 * to a public asset (`public/generated-mfe-manifests.json`) served by Vite next
 * to the shell's `index.html`. Every FrontX app instance (root host AND any
 * nested app) reads it at runtime. This is the dev aggregate: it addresses each
 * package at its preview server. `npm run build` copies it into `dist/` and
 * `scripts/layout-dist.ts` rewrites that copy with addresses relative to it.
 *
 * The enriched mfe-manifest.json already contains all required data, in the
 * closed served contract:
 * - manifest.id, manifest.metaData (publicPath, sharedBase?)
 * - manifest.exposes: each exposed module K → { entries, module, css? }
 * - manifest.units and manifest.lists
 * - entries: pure GTS entity instances (no manifest, module or asset fields)
 *
 * Pipeline per MFE package:
 *   1. Read dist/mfe-manifest.json — enriched by the build plugin
 *   2. Refuse the run when any identifier in it is not a parseable GTS id, so a
 *      typo fails the build instead of the host's bootstrap
 *   3. Inject resolved publicPath (overrides build-time placeholder)
 *   4. Copy the expose records, unit table and fetch lists unchanged from the enriched manifest
 *   5. Pass entries through as pure GTS entities; the manifest that serves
 *      them travels beside them and is registered on demand by the host
 *
 * A package whose `mfe.json` declares `"templateExample": true` is left out of
 * the aggregate entirely: it is content the template ships to be read and
 * copied, and an applied project that registered it would offer screens its
 * developer never asked for. `FRONTX_INCLUDE_TEMPLATE_EXAMPLES=1` puts them
 * back, for a run that means to watch the shipped examples rather than read
 * them.
 *
 * Usage:
 *   npx tsx scripts/generate-mfe-manifests.ts [--base-url <url>] [--preview-port <package>=<port> ...]
 *
 * When --base-url is omitted, publicPath comes from manifest.metaData.publicPath
 * in the enriched mfe-manifest.json (set by the build plugin from mf-manifest.json).
 * When that is Module Federation's "auto" placeholder, the package is addressed
 * at the origin of the authored `manifest.remoteEntry` in its own mfe.json (an
 * authoring input; the served manifest never carries it), else at "/".
 * Either way this sets the dev aggregate only: `npm run build` lays the screens
 * out next to the shell and readdresses them there (`scripts/layout-dist.ts`).
 */

import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Gts } from '@globaltypesystem/gts-ts';
import type { SharedDepFetchList, SharedDepUnit } from '@gears-frontx/mfes/unit-format';
import languageCodeSchema from '../src/gts/schemas/language_code.v1.json';
import screenLabelsSchema from '../src/gts/schemas/screen_labels.v1.json';

import {
  isNonPackageDirectory,
  isTemplateExamplePackage,
  templateExamplesIncluded,
  templateExamplesSkippedNotice,
} from './lib/mfe-tools.js';
import { MenuIconsGenerator, MENU_ICONS_OUTPUT_RELATIVE } from './generate-menu-icons.js';

const screenExtensionRef = screenLabelsSchema.properties.labels.items.properties.extension['x-gts-instance-ref'];
if (!screenExtensionRef.endsWith('~*')) {
  throw new Error(`screen_labels.v1 extension x-gts-instance-ref must end with "~*", got: ${screenExtensionRef}`);
}
const screenExtensionPrefix = screenExtensionRef.slice(0, -1);
const screenLabelsType = screenLabelsSchema.$id.replace(/^gts:\/\//, '');

// ---------------------------------------------------------------------------
// Raw JSON shape types (what we read from the enriched mfe-manifest.json on disk)
// ---------------------------------------------------------------------------

interface RawMetaData {
  publicPath: string;
  sharedBase?: string;
}

// The contract shapes of the unit table and the per-expose fetch lists are
// taken from the manifest contract itself (type-only import, erased at run
// time, so the script still has no runtime dependency on @gears-frontx
// packages).
type RawUnits = SharedDepUnit[];
type RawLists = Record<string, SharedDepFetchList>;

interface RawExpose {
  entries: string[];
  module: string;
  css?: string[];
}

interface RawEntry {
  id: string;
  requiredProperties: string[];
  optionalProperties?: string[];
  actions: string[];
  domainActions: string[];
}

interface RawExtension {
  id: string;
  domain: string;
  entry: string;
  presentation?: Record<string, unknown>;
  [key: string]: unknown;
}

interface RawSchema {
  $id?: string;
  [key: string]: unknown;
}

interface RawDomain {
  id: string;
  sharedProperties: string[];
  actions: string[];
  extensionsActions: string[];
  defaultActionTimeout: number;
  lifecycleStages: string[];
  extensionsLifecycleStages: string[];
}

interface RawManifest {
  id: string;
  metaData: RawMetaData;
  exposes: Record<string, RawExpose>;
  units: RawUnits;
  lists: RawLists;
}

/** Enriched mfe-manifest.json shape produced by the vitePluginMfeGts Vite plugin (`@gears-frontx/vite-plugin-mfe-gts`). */
interface RawEnrichedMfeJson {
  manifest: RawManifest;
  domains?: RawDomain[];
  entries: RawEntry[];
  extensions: RawExtension[];
  schemas?: RawSchema[];
  labelDictionaries?: unknown;
}

// ---------------------------------------------------------------------------
// Output shape types (mirror the SDK MfManifest / MfeEntryMF types; kept
// local so the script has no dependency on @gears-frontx packages at run time)
// ---------------------------------------------------------------------------

interface OutMfManifest {
  id: string;
  metaData: {
    publicPath: string;
    sharedBase?: string;
  };
  exposes: Record<string, RawExpose>;
  units: RawUnits;
  lists: RawLists;
}

interface OutMfeEntryMF {
  id: string;
  requiredProperties: string[];
  optionalProperties?: string[];
  actions: string[];
  domainActions: string[];
}

interface OutMfeManifestConfig {
  manifest: OutMfManifest;
  domains?: RawDomain[];
  entries: OutMfeEntryMF[];
  extensions: RawExtension[];
  schemas?: RawSchema[];
  labelDictionaries?: Array<{ language: string; file: string }>;
}

/** Remove the aggregate at `outputFile` after a failed run (see `ManifestGenerator.discardAggregate`). */
function discardAggregate(outputFile: string): void {
  try {
    // `force` makes a missing file a no-op, which is the common case: most
    // failures happen on a tree that never generated successfully.
    rmSync(outputFile, { force: true });
  } catch (err) {
    // A failure to unlink (a read-only mount, a directory in the file's place)
    // must not replace the error that is already on its way to the operator -
    // that one names the id or the package to fix, this one would only name
    // the path. Reported as a warning and swallowed so the original throws.
    console.error(
      `Warning: could not remove ${outputFile} after a failed run ` +
        `(${err instanceof Error ? err.message : String(err)}). ` +
        `It may hold the output of an earlier run - delete it before trusting it.`
    );
  }
}

// ---------------------------------------------------------------------------
// ManifestGenerator — class-based implementation
// ---------------------------------------------------------------------------

/**
 * Exported for `__tests__/template-example-packages.test.ts` and
 * `__tests__/mfe-manifest-gts-ids.test.ts`, which drive the real generator over
 * fixture trees rather than a copy of its rules. The CLI entry at the foot of
 * this file guards on being the process entry point so that import writes no
 * manifest of its own.
 */
export class ManifestGenerator {
  private readonly mfePackagesDir: string;
  private readonly outputFile: string;
  private readonly globalBaseUrl: string | null;
  private readonly mfeManifestPath: string;
  private readonly previewPorts: ReadonlyMap<string, number>;

  /**
   * @param previewPorts - The port a package's preview was moved to, keyed by
   *   package directory name (`--preview-port`, passed by `dev:all` only for a
   *   preview it moved). A package named here is addressed at its resolved
   *   publicPath with only the port replaced; every other package, and every
   *   run without the map, is addressed exactly as without it.
   */
  constructor(
    mfePackagesDir: string,
    outputFile: string,
    mfeManifestPath: string,
    globalBaseUrl: string | null,
    previewPorts: ReadonlyMap<string, number> = new Map()
  ) {
    this.mfePackagesDir = mfePackagesDir;
    this.outputFile = outputFile;
    this.mfeManifestPath = mfeManifestPath;
    this.globalBaseUrl = globalBaseUrl;
    this.previewPorts = previewPorts;
  }

  run(): void {
    // A shell-only seed (no `add mfe` applied yet, or every MFE removed)
    // never creates `src-app/mfe_packages/`. That is a valid, working
    // topology — not an error — so this degrades to an empty manifest set
    // instead of throwing ENOENT, matching the guard convention already used
    // by the sibling scanner in scripts/lib/mfe-tools.ts (getMFEPackages).
    if (!existsSync(this.mfePackagesDir)) {
      console.log(
        `No MFE packages directory found at ${this.mfePackagesDir} — writing empty manifest set.`,
      );
    }

    try {
      const packageDirs = this.discoverPackages();
      console.log(`Found ${packageDirs.length} MFE package(s):`);
      packageDirs.forEach((p) => console.log(`  - ${p}`));
      // A moved port for a package this run does not aggregate would leave that
      // package's preview unreachable from the manifest without a word.
      const unknown = [...this.previewPorts.keys()].filter((name) => !packageDirs.includes(name));
      if (unknown.length > 0) {
        throw new Error(`--preview-port names no aggregated MFE package: ${unknown.join(', ')}`);
      }

      const configs = packageDirs.map((dir) => this.processPackage(dir));
      const output = this.renderOutputFile(configs);
      writeFileSync(this.outputFile, output, 'utf-8');
    } catch (err) {
      this.discardAggregate();
      throw err;
    }

    console.log(`\nGenerated ${this.outputFile}`);
  }

  /**
   * Drop the aggregate, so that a run which fails leaves none behind.
   *
   * The invariant matters because the file outlives the run that wrote it. Every
   * refusal in `processPackage` - an unparseable GTS id, an unbuilt package, a
   * manifest missing metaData - would otherwise leave the previous run's
   * `generated-mfe-manifests.json` in place, and the host reads that file at
   * bootstrap without knowing which run produced it. A red build followed by a
   * dev server that mounts the last good manifest shows working screens, so
   * nothing points at the failed generation.
   *
   * The guarded block spans discovery through the write rather than just the
   * validation, because the boundary belongs to the run and not to one gate: an
   * unreadable packages directory leaves the aggregate as stale as a rejected id
   * does, a future check added anywhere in `processPackage` inherits the guard,
   * and a `writeFileSync` that dies partway through cannot leave a truncated
   * aggregate either.
   */
  private discardAggregate(): void {
    discardAggregate(this.outputFile);
  }

  private discoverPackages(): string[] {
    if (!existsSync(this.mfePackagesDir)) {
      return [];
    }

    const includeExamples = templateExamplesIncluded();
    const discovered: string[] = [];
    const skippedExamples: string[] = [];

    for (const dir of readdirSync(this.mfePackagesDir)) {
      // The same non-package rule the other two scanners apply, so `shared` and
      // dot-directories are out of all three. A local set here answered only
      // for dot-prefixed names and let a `shared/` carrying an `mfe.json` reach
      // the aggregate that the other two had already dropped.
      if (isNonPackageDirectory(dir)) continue;

      const pkgPath = join(this.mfePackagesDir, dir);
      if (!existsSync(join(pkgPath, 'mfe.json'))) continue;

      // A package the template ships as an example or as the copy-from scaffold
      // contributes no extension to the aggregated manifest, so nothing of it
      // reaches the registry the host's navigation menu is built from. Excluding
      // it here rather than in the menu covers every consumer of the generated
      // file at once, and spares the build and the dev orchestrator the work of
      // producing something no product asked for.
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

  private processPackage(packageDir: string): OutMfeManifestConfig {
    const pkgPath = join(this.mfePackagesDir, packageDir);

    const mfeJson = this.readEnrichedMfeJson(pkgPath, packageDir);
    this.assertRequiredCollectionsArePresent(mfeJson, packageDir);
    this.assertManifestExposesEntries(mfeJson, packageDir);
    this.assertGtsIdsAreValid(mfeJson, pkgPath, packageDir);
    const labelDictionaries = this.validateLabelDictionaries(mfeJson, pkgPath, packageDir);
    const publicPath = this.resolvePublicPath(mfeJson, pkgPath, packageDir);

    const outManifest = this.buildManifest(mfeJson.manifest, this.atPreviewPort(publicPath, packageDir));
    const outEntries = this.buildEntries(mfeJson.entries);

    return {
      manifest: outManifest,
      ...(mfeJson.domains !== undefined && { domains: mfeJson.domains }),
      entries: outEntries,
      extensions: mfeJson.extensions,
      ...(mfeJson.schemas !== undefined && { schemas: mfeJson.schemas }),
      ...(labelDictionaries !== undefined && { labelDictionaries }),
    };
  }

  private validateLabelDictionaries(
    mfeJson: RawEnrichedMfeJson,
    pkgPath: string,
    packageDir: string
  ): Array<{ language: string; file: string }> | undefined {
    const declared = mfeJson.labelDictionaries;
    if (declared === undefined) return undefined;
    const fail = (detail: string): never => {
      throw new Error(`[${packageDir}] ${this.mfeManifestPath} labelDictionaries ${detail}`);
    };
    if (!Array.isArray(declared)) return fail('must be an array');
    if (declared.length === 0) return [];
    const languages = new Set<string>();
    const owned = new Set(mfeJson.extensions.map(({ id }) => id));
    const publicDir = join(pkgPath, 'public');
    if (!existsSync(publicDir)) return fail('requires a public/ directory, which is missing');
    const publicRoot = realpathSync(publicDir);
    if (!publicRoot.startsWith(`${realpathSync(pkgPath)}${sep}`)) return fail('public/ must be inside the package');
    return declared.map((item: unknown, index: number) => {
      const field = `[${index}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) return fail(`${field} must be an object`);
      const { language, file } = item as Record<string, unknown>;
      if (typeof language !== 'string' || typeof file !== 'string' || Object.keys(item).length !== 2) {
        return fail(`${field} requires only string language and file`);
      }
      if (!languageCodeSchema.enum.includes(language)) return fail(`${field} has unsupported language ${language}`);
      if (languages.has(language)) return fail(`${field} repeats language ${language}`);
      languages.add(language);
      if (!/^[A-Za-z0-9._\-/]+$/.test(file) || file.startsWith('/') || file.split('/').some((segment) => segment === '.' || segment === '..')) {
        return fail(`${field} file must be a relative path inside public/`);
      }
      const path = join(publicRoot, file);
      if (!existsSync(path) || !realpathSync(path).startsWith(`${publicRoot}${sep}`) || !statSync(path).isFile()) {
        return fail(`${field} file not found under public/: ${file}`);
      }
      let dictionary: unknown;
      try {
        dictionary = JSON.parse(readFileSync(path, 'utf-8'));
      } catch {
        return fail(`${field} file is not valid JSON: ${file}`);
      }
      if (!dictionary || typeof dictionary !== 'object' || Array.isArray(dictionary)) {
        return fail(`${field} file is not a screen labels dictionary: ${file}`);
      }
      const content = dictionary as Record<string, unknown>;
      if (content.type !== screenLabelsType) return fail(`${field} file has wrong type: ${file}`);
      if (content.language !== language) return fail(`${field} file language does not match ${language}: ${file}`);
      if (!Array.isArray(content.labels)) return fail(`${field} file labels must be an array: ${file}`);
      const extensions = new Set<string>();
      for (const [labelIndex, entry] of content.labels.entries()) {
        const at = `${field} file labels[${labelIndex}]`;
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return fail(`${at} must be an object`);
        const { extension, label } = entry as Record<string, unknown>;
        if (typeof extension !== 'string') return fail(`${at}.extension must be a string`);
        if (typeof label !== 'string' || !label) return fail(`${at}.label must be a non-empty string`);
        if (!extension.startsWith(screenExtensionPrefix)) return fail(`${at}.extension is not a screen extension`);
        if (!owned.has(extension)) return fail(`${at}.extension is not owned by this package`);
        if (extensions.has(extension)) return fail(`${at} repeats extension ${extension}`);
        extensions.add(extension);
      }
      return { language, file };
    });
  }

  private readEnrichedMfeJson(pkgPath: string, packageDir: string): RawEnrichedMfeJson {
    const manifestFilePath = join(pkgPath, this.mfeManifestPath);
    if (!existsSync(manifestFilePath)) {
      throw new Error(
        `[${packageDir}] ${this.mfeManifestPath} not found. ` +
          `Build the MFE package first and ensure the vitePluginMfeGts plugin (@gears-frontx/vite-plugin-mfe-gts) is configured in vite.config.ts.`
      );
    }
    let mfeJson: RawEnrichedMfeJson;
    try {
      mfeJson = JSON.parse(readFileSync(manifestFilePath, 'utf-8')) as RawEnrichedMfeJson;
    } catch (err) {
      throw new Error(`[${packageDir}] Cannot parse ${this.mfeManifestPath}: ${String(err)}`);
    }
    if (!mfeJson.manifest?.metaData) {
      throw new Error(
        `[${packageDir}] ${this.mfeManifestPath} is missing manifest.metaData. ` +
          `Build the MFE package first and ensure the vitePluginMfeGts plugin (@gears-frontx/vite-plugin-mfe-gts) is configured in vite.config.ts.`
      );
    }
    return mfeJson;
  }

  /**
   * Refuse a manifest that does not carry both collections the aggregate is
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
   * stayed green: the aggregate was written with the key silently dropped, which
   * is the empty navigation menu the id gate above exists to prevent, arrived at
   * by a different road. Both are named here, before anything reads them.
   */
  private assertRequiredCollectionsArePresent(
    mfeJson: RawEnrichedMfeJson,
    packageDir: string
  ): void {
    const missing = (['entries', 'extensions'] as const).filter(
      (field) => !Array.isArray(mfeJson[field])
    );

    if (missing.length === 0) {
      return;
    }

    const named = missing.map((field) => `'${field}'`).join(' and ');
    throw new Error(
      `[${packageDir}] ${this.mfeManifestPath} carries no ${named} ` +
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
  private assertManifestExposesEntries(mfeJson: RawEnrichedMfeJson, packageDir: string): void {
    const exposes = mfeJson.manifest.exposes;
    if (exposes === null || typeof exposes !== 'object' || Object.keys(exposes).length === 0) {
      throw new Error(
        `[${packageDir}] ${this.mfeManifestPath} manifest carries no 'exposes'. ` +
          `A manifest names the entries each exposed module serves; rebuild the package with a ` +
          `current vitePluginMfeGts plugin (@gears-frontx/vite-plugin-mfe-gts).`
      );
    }
  }

  /**
   * Refuse a package whose enriched manifest carries an identifier GTS cannot
   * parse.
   *
   * Without this gate every command stays green: an id one dot-token short of
   * the grammar compiles, type-checks, builds and lands in the aggregate, and
   * the only thing that rejects it is the host's bootstrap, which reports it as
   * a console error and leaves an empty navigation menu behind. Nothing then
   * names the file to edit, so the cost of the typo is a runtime hunt rather
   * than a failed build.
   *
   * The check runs through the same parser the runtime registry parses ids
   * with, so this gate cannot come to disagree with the runtime about what a
   * valid id is: a grammar restated here would start rejecting ids GTS accepts
   * the first time the id grammar moves.
   *
   * Validating here does not widen anyone's ownership of id syntax
   * (ADR 0005 keeps that in GTS): the plugin exposes no id-syntax surface to
   * call instead, this aggregator is the last point that sees every package's
   * ids at once, and it is a build script rather than runtime, so the
   * confinement holds.
   *
   * Every invalid id in the package is reported together. Stopping at the first
   * would turn a manifest that carries several into one rebuild per typo.
   */
  private assertGtsIdsAreValid(
    mfeJson: RawEnrichedMfeJson,
    pkgPath: string,
    packageDir: string
  ): void {
    const invalid = collectGtsIds(mfeJson)
      .map(({ field, id }) => ({ field, id, result: Gts.validateGtsID(id) }))
      .filter(({ result }) => !result.ok);

    if (invalid.length === 0) {
      return;
    }

    const detail = invalid
      .map(({ field, id, result }) => `  - ${field}: "${id}"\n      ${result.error}`)
      .join('\n');

    throw new Error(
      `[${packageDir}] ${invalid.length} invalid GTS identifier(s) in ${this.mfeManifestPath}:\n` +
        `${detail}\n` +
        `An id chains at least two '~'-delimited segments. The first carries the ` +
        `'gts.' prefix ahead of its five dot-tokens ` +
        `(gts.vendor.package.namespace.type.vN), every later segment carries the ` +
        `five alone, and any segment may end in a minor version. For example: ` +
        `gts.frontx.mfes.ext.extension.v1~my_org.my_app.screens.home.v1\n` +
        `Fix the ids in ${join(pkgPath, 'mfe.json')} and rebuild the package.`
    );
  }

  /**
   * Resolve publicPath for this MFE.
   * Priority:
   *   1. --base-url CLI flag (global override for all packages)
   *   2. publicPath from enriched mfe-manifest.json manifest.metaData (set by plugin) —
   *      ONLY when it is a concrete, already-resolved value
   *   3. Origin of the package's authored mfe.json manifest.remoteEntry (the
   *      authoring input; the served manifest never carries it)
   *   4. "/" as final fallback
   */
  private resolvePublicPath(
    mfeJson: RawEnrichedMfeJson,
    pkgPath: string,
    packageDir: string
  ): string {
    if (this.globalBaseUrl !== null) {
      return this.globalBaseUrl.endsWith('/')
        ? this.globalBaseUrl
        : `${this.globalBaseUrl}/`;
    }

    // Use publicPath from enriched manifest (set by the plugin from mfe-manifest.json).
    //
    // "auto" (and its normalized "auto/" form) is Module Federation's own
    // build-time placeholder meaning "resolve at runtime from wherever the
    // remoteEntry/manifest was actually served" — it is NEVER a usable base
    // URL on its own. This is the DEFAULT publicPath value MF emits whenever
    // an MFE's vite.config.ts does not set `federation({ ... publicPath })`
    // explicitly (true for every MFE in src-app/mfe_packages/ today). Treating
    // it as already-resolved (as a naive `!== '/'` truthy check would) writes
    // the literal string "auto/" into generated-mfe-manifests.json, which the
    // runtime handler (MfeHandlerMF) then concatenates onto every chunk
    // filename — producing a same-origin relative URL that Vite's SPA
    // fallback answers with a 200 index.html instead of a 404, masking the
    // failure as a silent no-op mount.
    const manifestPublicPath = mfeJson.manifest.metaData.publicPath;
    const isUnresolvedAutoPlaceholder =
      manifestPublicPath === 'auto' || manifestPublicPath === 'auto/';
    if (
      manifestPublicPath &&
      manifestPublicPath !== '/' &&
      !isUnresolvedAutoPlaceholder
    ) {
      return manifestPublicPath.endsWith('/')
        ? manifestPublicPath
        : `${manifestPublicPath}/`;
    }

    // Fall back to the origin of the authored mfe.json manifest.remoteEntry.
    const remoteEntry = this.readAuthoredRemoteEntry(pkgPath);
    if (remoteEntry) {
      try {
        return `${new URL(remoteEntry).origin}/`;
      } catch {
        console.warn(
          `[${packageDir}] Cannot parse remoteEntry URL "${remoteEntry}", defaulting publicPath to "/"`
        );
      }
    }

    return '/';
  }

  /** The authored `manifest.remoteEntry` of the package's mfe.json, when it has one. */
  private readAuthoredRemoteEntry(pkgPath: string): string | undefined {
    try {
      const authored = JSON.parse(readFileSync(join(pkgPath, 'mfe.json'), 'utf-8')) as {
        manifest?: { remoteEntry?: unknown };
      };
      const value = authored.manifest?.remoteEntry;
      return typeof value === 'string' ? value : undefined;
    } catch {
      return undefined;
    }
  }

  private buildManifest(rawManifest: RawManifest, publicPath: string): OutMfManifest {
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

  private buildEntries(entries: RawEntry[]): OutMfeEntryMF[] {
    return entries.map((entry) => {
      const out: OutMfeEntryMF = {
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

  /**
   * The resolved publicPath of a package whose preview `dev:all` moved, with
   * the moved port in place of the declared one; any other package's publicPath
   * unchanged. Applied after `resolvePublicPath`, so where the address comes
   * from stays decided there.
   */
  private atPreviewPort(publicPath: string, packageDir: string): string {
    const port = this.previewPorts.get(packageDir);
    if (port === undefined) {
      return publicPath;
    }
    let url: URL;
    try {
      url = new URL(publicPath);
    } catch {
      // Name the field resolvePublicPath took the address from: only "/" is
      // its fallback for a package without a usable manifest.remoteEntry.
      const fix =
        this.globalBaseUrl !== null
          ? 'It comes from --base-url: pass the absolute address of the preview server there.'
          : publicPath === '/'
            ? 'Set manifest.remoteEntry in its mfe.json to the address of its preview server.'
            : `It comes from metaData.publicPath in its built ${this.mfeManifestPath}, which wins over ` +
              `manifest.remoteEntry: make it the absolute address of the preview server, or leave it "auto" ` +
              `so the origin of manifest.remoteEntry in its mfe.json is used.`;
      throw new Error(
        `[${packageDir}] --preview-port ${port} was given, but the package's publicPath "${publicPath}" ` +
          `is not an absolute URL, so it names no port to move. ${fix}`
      );
    }
    url.port = String(port);
    return url.href;
  }

  private renderOutputFile(configs: OutMfeManifestConfig[]): string {
    return JSON.stringify(configs, null, 2) + '\n';
  }
}

// ---------------------------------------------------------------------------
// GTS identifier collection
// ---------------------------------------------------------------------------

/** One identifier from the enriched manifest, with the path that produced it. */
interface LocatedGtsId {
  field: string;
  id: string;
}

/**
 * Collect every GTS identifier the aggregate carries, each paired with its
 * position in the enriched manifest.
 *
 * The position travels with the id because the value alone does not say where
 * to edit: the same manifest id is repeated on every entry, so reporting only
 * the string sends a reader looking through the whole file for it.
 *
 * The `schemas` documents are deliberately left out. Their `$id` and
 * `x-gts-type-ref` and `x-gts-instance-ref` values are URI-prefixed and nested at arbitrary depth, and the
 * schema loader in @gears-frontx/gts-plugin already parses them on its own
 * terms; a second traversal here would be a second opinion about a document
 * this script otherwise copies through untouched.
 */
function collectGtsIds(mfeJson: RawEnrichedMfeJson): LocatedGtsId[] {
  const ids: LocatedGtsId[] = [];

  const add = (field: string, id: string): void => {
    ids.push({ field, id });
  };
  const addEach = (field: string, values: string[] | undefined): void => {
    values?.forEach((id, index) => add(`${field}[${index}]`, id));
  };

  add('manifest.id', mfeJson.manifest.id);
  Object.entries(mfeJson.manifest.exposes ?? {}).forEach(([key, expose]) => {
    addEach(`manifest.exposes[${key}].entries`, expose.entries);
  });

  mfeJson.domains?.forEach((domain, index) => {
    const at = `domains[${index}]`;
    add(`${at}.id`, domain.id);
    addEach(`${at}.sharedProperties`, domain.sharedProperties);
    addEach(`${at}.actions`, domain.actions);
    addEach(`${at}.extensionsActions`, domain.extensionsActions);
    addEach(`${at}.lifecycleStages`, domain.lifecycleStages);
    addEach(`${at}.extensionsLifecycleStages`, domain.extensionsLifecycleStages);
  });

  // `entries` and `extensions` are read without a guard because
  // `assertRequiredCollectionsArePresent` has already refused a manifest missing
  // either. Optional-chaining them here would turn absence into a silent pass
  // and hand the aggregate back with a collection quietly unvalidated, which is
  // the failure that check exists to make loud. `domains` is genuinely optional.
  mfeJson.entries.forEach((entry, index) => {
    const at = `entries[${index}]`;
    add(`${at}.id`, entry.id);
    addEach(`${at}.requiredProperties`, entry.requiredProperties);
    addEach(`${at}.optionalProperties`, entry.optionalProperties);
    addEach(`${at}.actions`, entry.actions);
    addEach(`${at}.domainActions`, entry.domainActions);
  });

  mfeJson.extensions.forEach((extension, index) => {
    const at = `extensions[${index}]`;
    add(`${at}.id`, extension.id);
    add(`${at}.domain`, extension.domain);
    add(`${at}.entry`, extension.entry);
  });

  return ids;
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

function parseArgs(argv: string[]): { baseUrl: string | null; previewPorts: Map<string, number> } {
  const idx = argv.indexOf('--base-url');
  const baseUrl = (idx !== -1 && idx + 1 < argv.length) ? argv[idx + 1] : null;
  // `--preview-port <package>=<port>`, once per moved preview (dev:all).
  const previewPorts = new Map<string, number>();
  argv.forEach((arg, i) => {
    if (arg !== '--preview-port') return;
    const value = argv[i + 1] ?? '';
    // The port follows the last "=": a package directory name may hold one.
    const match = /^(.+)=(\d+)$/.exec(value);
    const port = match ? Number(match[2]) : 0;
    if (!match || port < 1 || port > 65535) {
      throw new Error(`--preview-port expects <package>=<port> with a port between 1 and 65535, got "${value}"`);
    }
    previewPorts.set(match[1], port);
  });
  return { baseUrl, previewPorts };
}

const MFE_MANIFEST_PATH = 'dist/mfe-manifest.json';

/**
 * A path with symlinks resolved, or the path itself when it cannot be resolved.
 *
 * Node resolves the main module to its realpath, so a comparison against
 * `import.meta.url` has to resolve both sides or a symlinked checkout leaves the
 * two spellings different. `realpathSync` throws when the path does not exist,
 * which is not a reason to fail: fall back to the input and let the comparison
 * decide.
 */
function realPathOrSelf(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return target;
  }
}

// Generating is what running this file does, and only running it: a test that
// imports `ManifestGenerator` must not also rewrite the real project's
// `public/generated-mfe-manifests.json` as a side effect of the import. The
// comparison is against the real path of the file node was told to run, so it
// holds under `tsx scripts/generate-mfe-manifests.ts` as well as under node, and
// on a symlinked checkout - where comparing unresolved paths would make this
// script exit 0 having generated nothing.
const invokedPath = process.argv[1];
const isProcessEntryPoint =
  invokedPath !== undefined &&
  realPathOrSelf(resolve(invokedPath)) === realPathOrSelf(fileURLToPath(import.meta.url));

if (isProcessEntryPoint) {
  const mfePackagesDir = join(process.cwd(), 'src-app/mfe_packages');
  const outputFile = join(process.cwd(), 'public/generated-mfe-manifests.json');

  try {
    let args: ReturnType<typeof parseArgs>;
    try {
      args = parseArgs(process.argv.slice(2));
    } catch (err) {
      // A refused command line fails the run like a refusal inside `run()`:
      // the aggregate of an earlier run does not stay behind either.
      discardAggregate(outputFile);
      throw err;
    }
    new ManifestGenerator(mfePackagesDir, outputFile, MFE_MANIFEST_PATH, args.baseUrl, args.previewPorts).run();
  } catch (err) {
    console.error('Error generating MFE manifests:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  // The icons step carries its own label: when it fails, the manifest
  // aggregate is already written and stays on disk, so a shared catch would
  // point the operator at the wrong step.
  try {
    new MenuIconsGenerator(mfePackagesDir, join(process.cwd(), MENU_ICONS_OUTPUT_RELATIVE)).run();
  } catch (err) {
    console.error('Error generating menu icons:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
